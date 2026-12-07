import { useEffect, useRef } from 'react';
import type { StyleRulePack } from '@chromalint/pack-schema';
import type { DemoCaseId } from '@chromalint/rule-engine';
import {
  gradeSrgbCpu,
  type ImageBuffer,
  type RenderParams,
} from '@/gl/ChromaRenderer';
import { DiagnosticCancelledError, getDiagnosticClient } from '@/lib/diagnosticClient';
import { listCustomPacks } from '@/lib/db';
import { getStylePackById } from '@/lib/registry';
import { loadPublicCaseImage } from '@/labs/imageLoader';
import { detectBrowserLocale } from '@/i18n';
import { useStudioStore, type GradingSnapshot } from '@/store/studioStore';

const PUBLIC_CASE_ASSETS: Record<
  DemoCaseId,
  { mainUrl: string; backgroundUrl?: string }
> = {
  'case-merged-hair-collar': {
    mainUrl: './cases/case-merged-hair-collar.png',
  },
  'case-neon-accessory-hijack': {
    mainUrl: './cases/case-neon-accessory-hijack.png',
  },
  'case-muddy-greyscale-shadow': {
    mainUrl: './cases/case-muddy-greyscale-shadow.png',
  },
  'case-sprite-background-melt': {
    mainUrl: './cases/case-sprite-hero.png',
    backgroundUrl: './cases/case-sprite-bg.png',
  },
};

function isGradingNeutral(g: GradingSnapshot): boolean {
  const gl = g.global;
  const globalNeutral =
    Math.abs(gl.deltaL) < 1e-4 &&
    Math.abs(gl.deltaC) < 1e-4 &&
    Math.abs(gl.deltaH) < 1e-3 &&
    Math.abs(gl.contrast) < 1e-4 &&
    Math.abs(gl.shadowLift) < 1e-4 &&
    Math.abs(gl.highlightPull) < 1e-4;
  if (!globalNeutral) return false;
  if (g.softSelection.enabled) return false;
  if (g.threeWay.strength > 1e-4) return false;
  if (g.gamutMask.enabled && g.gamutMask.polygon.length >= 3 && g.gamutMask.snapStrength > 1e-3) {
    return false;
  }
  for (const reg of Object.values(g.regions)) {
    if (
      reg.enabled &&
      !reg.locked &&
      (Math.abs(reg.deltaL) > 1e-4 ||
        Math.abs(reg.deltaC) > 1e-4 ||
        Math.abs(reg.deltaH) > 1e-3 ||
        Math.abs(reg.contrast) > 1e-4 ||
        Math.abs(reg.shadowLift) > 1e-4 ||
        Math.abs(reg.highlightPull) > 1e-4)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Alpha-preserving CPU grading & optional downsampling for off-thread diagnostics.
 * Never bakes studio matte into transparent borders and skips alpha === 0 pixels.
 */
function gradeBufferForDiagnostics(
  src: ImageBuffer,
  maskAtlas: ImageBuffer | null,
  params: RenderParams,
  maxEdge?: number,
  skipGrading = false,
): ImageBuffer {
  const scale = maxEdge ? Math.min(1, maxEdge / Math.max(src.width, src.height)) : 1;
  const outW = Math.max(1, Math.round(src.width * scale));
  const outH = Math.max(1, Math.round(src.height * scale));

  if (skipGrading && outW === src.width && outH === src.height) {
    return src;
  }

  const out = new Uint8ClampedArray(outW * outH * 4);

  for (let y = 0; y < outH; y++) {
    const sy = Math.min(src.height - 1, Math.floor(((y + 0.5) / outH) * src.height));
    const my = maskAtlas
      ? Math.min(maskAtlas.height - 1, Math.floor(((y + 0.5) / outH) * maskAtlas.height))
      : 0;
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(src.width - 1, Math.floor(((x + 0.5) / outW) * src.width));
      const sIdx = (sy * src.width + sx) * 4;
      const oIdx = (y * outW + x) * 4;
      const alpha = src.data[sIdx + 3];

      if (alpha === 0) {
        out[oIdx] = 0;
        out[oIdx + 1] = 0;
        out[oIdx + 2] = 0;
        out[oIdx + 3] = 0;
        continue;
      }

      if (skipGrading) {
        out[oIdx] = src.data[sIdx];
        out[oIdx + 1] = src.data[sIdx + 1];
        out[oIdx + 2] = src.data[sIdx + 2];
        out[oIdx + 3] = alpha;
        continue;
      }

      let regionId = 0;
      let regionWeight = 0;
      if (maskAtlas) {
        const mx = Math.min(maskAtlas.width - 1, Math.floor(((x + 0.5) / outW) * maskAtlas.width));
        const mIdx = (my * maskAtlas.width + mx) * 4;
        regionId = maskAtlas.data[mIdx];
        regionWeight = maskAtlas.data[mIdx + 1] / 255;
      }

      const [gr, gg, gb] = gradeSrgbCpu(
        src.data[sIdx] / 255,
        src.data[sIdx + 1] / 255,
        src.data[sIdx + 2] / 255,
        params,
        regionId,
        regionWeight,
      );
      out[oIdx] = Math.round(gr * 255);
      out[oIdx + 1] = Math.round(gg * 255);
      out[oIdx + 2] = Math.round(gb * 255);
      out[oIdx + 3] = alpha;
    }
  }

  return { data: out, width: outW, height: outH };
}

function makeCleanGradeParams(s: ReturnType<typeof useStudioStore.getState>): RenderParams {
  return {
    ...s.getRenderParams(0),
    overlayMode: 'normal',
    squintEnabled: false,
    cvdMode: 'none',
    splitMode: 'off',
    flashOriginal: false,
    haloPoints: [],
  };
}

/**
 * Bootstraps ChromaLint Studio on mount:
 * 1. Auto-detects browser locale (`zh` / `ja` / `en`).
 * 2. Hydrates user-authored packs from local IndexedDB.
 * 3. Immediately loads `case-merged-hair-collar` for the 10-Second Aha Moment!
 * 4. Runs debounced off-thread Web Worker diagnostics on live graded output (both
 *    Character Lab and Game Art Lab, preserving alpha), and fast-path `<8ms` live
 *    silhouette evaluation during Game Art sprite drags.
 */
export function useStudioEngine(): void {
  const mainImage = useStudioStore((s) => s.mainImage);
  const backgroundImage = useStudioStore((s) => s.backgroundImage);
  const maskAtlas = useStudioStore((s) => s.maskAtlas);
  const maskVersion = useStudioStore((s) => s.maskVersion);
  const activeLab = useStudioStore((s) => s.activeLab);
  const activeStylePackId = useStudioStore((s) => s.activeStylePackId);
  const customPacks = useStudioStore((s) => s.customPacks);
  const grading = useStudioStore((s) => s.grading);
  const spriteTransform = useStudioStore((s) => s.spriteTransform);
  const projectName = useStudioStore((s) => s.projectName);
  const rationaleSeq = useStudioStore((s) => s.rationaleSeq);
  const activeCasePackId = useStudioStore((s) => s.activeCasePackId);
  const demoCaseRequestSeq = useStudioStore((s) => s.demoCaseRequestSeq);

  const initializedRef = useRef(false);
  const bgCacheVersionRef = useRef(0);
  const gradedBgReadyRef = useRef(false);

  // 1. Initial 10-second Aha Moment boot & IndexedDB hydration
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const store = useStudioStore.getState();
    store.setLocale(detectBrowserLocale());

    void listCustomPacks()
      .then((records) => {
        for (const rec of records) {
          useStudioStore.getState().upsertCustomPack(rec.pack);
        }
      })
      .catch(() => {
        // IndexedDB optional in private/sandbox contexts
      });

    if (!store.mainImage) {
      const params =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const requestedLab = params?.get('lab');
      if (requestedLab === 'game') {
        store.loadDemoCase('case-sprite-background-melt');
      } else {
        store.loadDemoCase('case-merged-hair-collar');
      }
    }
  }, []);

  // 1b. Upgrade built-in demo cases with real 2D artwork PNGs from `/cases/` (automatic fallback to procedural `generateDemoCase`)
  useEffect(() => {
    if (!activeCasePackId || !(activeCasePackId in PUBLIC_CASE_ASSETS)) return;
    const caseId = activeCasePackId as DemoCaseId;
    const asset = PUBLIC_CASE_ASSETS[caseId];
    const reqSeq = demoCaseRequestSeq;
    let cancelled = false;

    const hydrateArtwork = async () => {
      try {
        if (asset.backgroundUrl) {
          const [bgImg, heroImg] = await Promise.all([
            loadPublicCaseImage(asset.backgroundUrl),
            loadPublicCaseImage(asset.mainUrl),
          ]);
          if (cancelled) return;
          useStudioStore.getState().applyDemoCaseArtwork(
            caseId,
            reqSeq,
            heroImg,
            bgImg,
            {
              offsetX: Math.round(0.56 * bgImg.width),
              offsetY: Math.round(0.42 * bgImg.height),
              scale: 1.0,
            },
          );
        } else {
          const mainImg = await loadPublicCaseImage(asset.mainUrl);
          if (cancelled) return;
          useStudioStore.getState().applyDemoCaseArtwork(caseId, reqSeq, mainImg, null, {
            offsetX: 0,
            offsetY: 0,
            scale: 1,
          });
        }
      } catch {
        // Offline / Node / Vitest environment: keep the procedural `generateDemoCase(id)` fallback silently
      }
    };

    void hydrateArtwork();
    return () => {
      cancelled = true;
    };
  }, [activeCasePackId, demoCaseRequestSeq]);

  // 2. Auto-fade live rationale pill after 1.5s
  useEffect(() => {
    if (rationaleSeq === 0) return;
    const timer = window.setTimeout(() => {
      useStudioStore.getState().clearRationale();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [rationaleSeq]);

  // 3. Cache graded Game Art background OklabField inside Worker when background or grading changes
  useEffect(() => {
    if (!backgroundImage) {
      gradedBgReadyRef.current = false;
      return;
    }

    const neutral = isGradingNeutral(grading);
    const delay = neutral ? 0 : 90;

    const timer = window.setTimeout(() => {
      const s = useStudioStore.getState();
      if (!s.backgroundImage) return;
      const cleanParams = makeCleanGradeParams(s);
      const gradedBg = gradeBufferForDiagnostics(
        s.backgroundImage,
        null,
        cleanParams,
        undefined,
        isGradingNeutral(s.grading),
      );
      const version = ++bgCacheVersionRef.current;
      const client = getDiagnosticClient();
      void client
        .setBackground(gradedBg.data, gradedBg.width, gradedBg.height)
        .then(() => {
          if (version === bgCacheVersionRef.current) {
            gradedBgReadyRef.current = true;
          }
        })
        .catch(() => {
          // ignore cancellation
        });
    }, delay);

    return () => window.clearTimeout(timer);
  }, [backgroundImage, grading]);

  // 4. Fast-path `<8ms` live silhouette evaluation while dragging Game Art sprite (uses graded fg!)
  useEffect(() => {
    if (activeLab !== 'game' || !mainImage || !backgroundImage) return;
    if (!gradedBgReadyRef.current) return;

    const s = useStudioStore.getState();
    const client = getDiagnosticClient();
    const customStyles = customPacks.filter((p): p is StyleRulePack => p.kind === 'style');
    const stylePack = getStylePackById(activeStylePackId, customStyles);

    const cleanParams = makeCleanGradeParams(s);
    const gradedFg = gradeBufferForDiagnostics(
      mainImage,
      maskAtlas,
      cleanParams,
      undefined,
      isGradingNeutral(s.grading),
    );

    let active = true;
    void client
      .evaluateLiveSilhouette(
        gradedFg.data,
        gradedFg.width,
        gradedFg.height,
        {
          offsetX: spriteTransform.offsetX,
          offsetY: spriteTransform.offsetY,
          scale: spriteTransform.scale,
        },
        stylePack,
      )
      .then((evalRes) => {
        if (active) {
          useStudioStore.getState().setLiveSilhouette(evalRes);
        }
      })
      .catch((err) => {
        if (!(err instanceof DiagnosticCancelledError)) {
          // keep previous silhouette state silently
        }
      });

    return () => {
      active = false;
    };
  }, [
    activeLab,
    mainImage,
    backgroundImage,
    maskAtlas,
    maskVersion,
    grading,
    spriteTransform,
    activeStylePackId,
    customPacks,
  ]);

  // 5. Full debounced off-thread Worker diagnostics on live graded output (Character + Game Art)
  useEffect(() => {
    if (!mainImage) return;

    const timer = window.setTimeout(() => {
      const s = useStudioStore.getState();
      if (!s.mainImage) return;

      const customStyles = s.customPacks.filter((p): p is StyleRulePack => p.kind === 'style');
      const stylePack = getStylePackById(s.activeStylePackId, customStyles);
      const neutral = isGradingNeutral(s.grading);
      const cleanParams = makeCleanGradeParams(s);

      s.setDiagnosticLoading(true);

      const isDualLayerGame = s.activeLab === 'game' && Boolean(s.backgroundImage);

      // Alpha-preserving graded foreground (downsampled <= 384px in Character Lab; native-proportional in Game Art Lab)
      const gradedFg = gradeBufferForDiagnostics(
        s.mainImage,
        s.maskAtlas,
        cleanParams,
        isDualLayerGame ? 512 : 384,
        neutral,
      );

      let gradedBg: ImageBuffer | undefined;
      let scaledPlacement: { offsetX: number; offsetY: number; scale: number } | undefined;

      if (isDualLayerGame && s.backgroundImage) {
        gradedBg = gradeBufferForDiagnostics(
          s.backgroundImage,
          null,
          cleanParams,
          512,
          neutral,
        );
        const bgScale = gradedBg.width / Math.max(1, s.backgroundImage.width);
        const fgScale = gradedFg.width / Math.max(1, s.mainImage.width);
        scaledPlacement = {
          offsetX: s.spriteTransform.offsetX * bgScale,
          offsetY: s.spriteTransform.offsetY * bgScale,
          scale: s.spriteTransform.scale * (bgScale / Math.max(1e-5, fgScale)),
        };
      }

      const client = getDiagnosticClient();
      void client
        .analyze({
          mode: s.activeLab,
          rgba: gradedFg.data,
          width: gradedFg.width,
          height: gradedFg.height,
          label: s.projectName || 'Artwork',
          background: gradedBg
            ? {
                rgba: gradedBg.data,
                width: gradedBg.width,
                height: gradedBg.height,
              }
            : undefined,
          placement: scaledPlacement,
          stylePack,
        })
        .then((res) => {
          const cur = useStudioStore.getState();
          cur.setDiagnosticResult(res);
          cur.setDiagnosticLoading(false);
        })
        .catch((err) => {
          if (!(err instanceof DiagnosticCancelledError)) {
            useStudioStore.getState().setDiagnosticLoading(false);
          }
        });
    }, 150);

    return () => window.clearTimeout(timer);
  }, [
    mainImage,
    backgroundImage,
    maskAtlas,
    maskVersion,
    activeLab,
    activeStylePackId,
    customPacks,
    grading,
    spriteTransform,
    projectName,
  ]);
}
