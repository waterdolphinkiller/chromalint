import {
  type OklabField,
  type SilhouetteSeparationResult,
  type SpritePlacement,
  analyzeColorBalance,
  analyzeGamutAndHarmony,
  analyzeSaliency,
  analyzeShadows,
  analyzeSilhouetteSeparation,
  analyzeValueAndContours,
  clamp01,
  downsampleRgba,
  rgbaToOklabField,
} from '@chromalint/color-core';
import type {
  DiagnosticIssue,
  DiagnosticReport,
  StyleRulePack,
  StyleThresholds,
} from '@chromalint/pack-schema';
import {
  RULE_ENGINE_VERSION,
  buildDiagnosticSummary,
  clustersToReportPalette,
  extractMaskPins,
  fmt,
  makePin,
  nowMs,
  resampleBinaryMask,
  resampleRegionMask,
  resolveStylePackId,
  resolveThresholds,
  safeHueDeg,
  sanitizeSourceLabel,
} from './shared.js';
import type {
  DiagnosticInput,
  DiagnosticRunResult,
  FixPrescription,
  IDiagnosticEngine,
  LiveSilhouetteEvaluation,
} from './types.js';

const GAME_PRIMARY_MAX_DIM = 1024;
const GAME_SECONDARY_MAX_DIM = 512;
const GAME_TAU_L = 0.032;

function evaluateSilhouetteRules(
  sil: SilhouetteSeparationResult,
  thresholds: StyleThresholds,
  idPrefix: string,
): { issues: DiagnosticIssue[]; prescriptions: FixPrescription[]; status: 'clear' | 'warning' | 'melting' } {
  const issues: DiagnosticIssue[] = [];
  const prescriptions: FixPrescription[] = [];
  let seq = 1;

  const isLowDeltaL = sil.deltaLSilhouette < thresholds.gameSilhouetteMinDeltaL;
  const isHighMelt = sil.meltPerimeterRatio > thresholds.gameSilhouetteMaxMeltRatio;

  if (isLowDeltaL || isHighMelt) {
    const severeMelt =
      sil.deltaLSilhouette < thresholds.gameSilhouetteMinDeltaL * 0.72 ||
      sil.meltPerimeterRatio > Math.max(0.24, thresholds.gameSilhouetteMaxMeltRatio * 1.6);
    const id = `${idPrefix}-melt-${seq++}`;

    const dangerPoints = sil.riskPoints.filter((p) => p.risk === 'danger');
    const warnPoints = sil.riskPoints.filter((p) => p.risk === 'warn');
    const chosenPoints = dangerPoints.length > 0 ? dangerPoints : warnPoints;

    // Sample evenly around perimeter up to 6 pins
    const step = Math.max(1, Math.floor(chosenPoints.length / 6));
    const pins = [];
    for (let i = 0; i < chosenPoints.length && pins.length < 6; i += step) {
      const pt = chosenPoints[i];
      pins.push(makePin(pt.normX, pt.normY, 0.05, 'Melting Silhouette'));
    }
    if (pins.length === 0) {
      pins.push(makePin(0.5, 0.5, 0.1, 'Sprite Silhouette'));
    }

    const liftSprite = sil.meanLOut < 0.5;
    const deltaDir = liftSprite ? 0.16 : -0.16;

    issues.push({
      id,
      ruleId: 'game.silhouette-separation',
      flawType: 'silhouette-melt',
      severity: severeMelt ? 'error' : 'warning',
      title: 'Sprite Silhouette Melting Into Background',
      message: `Foreground-to-background lightness separation is deltaL=${fmt(sil.deltaLSilhouette, 3)} (target >= ${fmt(thresholds.gameSilhouetteMinDeltaL, 2)}) with ${(sil.meltPerimeterRatio * 100).toFixed(1)}% of perimeter melting (cap <= ${(thresholds.gameSilhouetteMaxMeltRatio * 100).toFixed(0)}%).`,
      suggestion: liftSprite
        ? 'Lift sprite silhouette value or add a brighter rim/outline to separate from the dark background zone.'
        : 'Darken sprite outer value or attenuate bright background luminance behind the gameplay plane.',
      metricValue: Number(
        (isHighMelt ? sil.meltPerimeterRatio : sil.deltaLSilhouette).toFixed(4),
      ),
      threshold: isHighMelt
        ? thresholds.gameSilhouetteMaxMeltRatio
        : thresholds.gameSilhouetteMinDeltaL,
      pins,
    });
    prescriptions.push({
      issueId: id,
      targetSlider: 'region.outfit-primary.lightnessOffset',
      recommendedDelta: deltaDir,
      label: liftSprite ? 'Lift Sprite Silhouette Value' : 'Deepen Sprite Silhouette Value',
      rationale:
        'Increasing |L_in - L_out| across the sprite perimeter ring directly improves figure-ground readability during motion.',
    });
  }

  if (sil.minCvdDeltaE < thresholds.gameCvdMinDeltaE) {
    const severeCvd = sil.minCvdDeltaE < thresholds.gameCvdMinDeltaE * 0.72;
    const id = `${idPrefix}-cvd-${seq++}`;

    const worstCvdPoints = [...sil.riskPoints]
      .sort((u, v) => u.minCvdDeltaE - v.minCvdDeltaE)
      .slice(0, 4);
    const pins = worstCvdPoints.map((pt, idx) =>
      makePin(
        pt.normX,
        pt.normY,
        0.06,
        idx === 0 ? `CVD Collision (${sil.worstCvdMode})` : 'CVD Risk Segment',
      ),
    );
    if (pins.length === 0) {
      pins.push(makePin(0.5, 0.5, 0.09, `CVD Risk (${sil.worstCvdMode})`));
    }

    const liftSprite = sil.meanLOut < 0.5;
    issues.push({
      id,
      ruleId: 'game.cvd-readability',
      flawType: 'cvd-collision',
      severity: severeCvd ? 'error' : 'warning',
      title: `CVD Figure-Ground Collision Under ${sil.worstCvdMode}`,
      message: `Worst-case color-vision-deficiency contrast minCvdDeltaE=${fmt(sil.minCvdDeltaE, 3)} (${sil.worstCvdMode}) is below style readability target ${fmt(thresholds.gameCvdMinDeltaE, 2)}.`,
      suggestion:
        'Separate sprite and background in OKLab lightness or shift colliding red-green hues toward blue/gold contrast.',
      metricValue: Number(sil.minCvdDeltaE.toFixed(4)),
      threshold: thresholds.gameCvdMinDeltaE,
      pins,
    });
    prescriptions.push({
      issueId: id,
      targetSlider: 'region.accent.hueShiftDeg',
      recommendedDelta: liftSprite ? 45 : -45,
      label: 'Shift Colliding Hue for CVD Safety',
      rationale:
        'Separating sprite hue and lightness ensures readability across protanopia, deuteranopia, and tritanopia.',
    });
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const status: 'clear' | 'warning' | 'melting' = hasError
    ? 'melting'
    : issues.length > 0
      ? 'warning'
      : 'clear';

  return { issues, prescriptions, status };
}

/**
 * Fast-path live drag silhouette inspector (`< 8ms` target) for Game Art Lab.
 * Reuses a precomputed background `OklabField` so dragging or scaling a foreground
 * sprite/UI layer evaluates silhouette melt, CVD collision, and halo risk points in real time.
 */
export function evaluateLiveSilhouette(
  bgField: OklabField,
  fgRgba: Uint8ClampedArray | Uint8Array | OklabField,
  fgW: number,
  fgH: number,
  placement: SpritePlacement,
  pack?: StyleRulePack,
): LiveSilhouetteEvaluation {
  const t0 = nowMs();
  const thresholds = resolveThresholds('game', pack);
  const meltThresh = Math.min(0.085, Math.max(0.055, thresholds.gameSilhouetteMinDeltaL * 0.5));

  const foreground =
    'L' in fgRgba
      ? fgRgba
      : { rgba: fgRgba, width: fgW, height: fgH };

  const sil = analyzeSilhouetteSeparation(
    bgField,
    foreground,
    placement,
    {
      meltDeltaLThreshold: meltThresh,
      segmentCount: 24,
    },
  );

  const { issues, prescriptions, status } = evaluateSilhouetteRules(sil, thresholds, 'live-sil');
  const elapsedMs = Number((nowMs() - t0).toFixed(3));

  return {
    metrics: {
      deltaLSilhouette: clamp01(sil.deltaLSilhouette),
      meltPerimeterRatio: clamp01(sil.meltPerimeterRatio),
      minCvdDeltaE: clamp01(sil.minCvdDeltaE),
      worstCvdMode: sil.worstCvdMode,
      meanLIn: clamp01(sil.meanLIn),
      meanLOut: clamp01(sil.meanLOut),
    },
    riskPoints: sil.riskPoints,
    status,
    issues,
    prescriptions,
    elapsedMs,
  };
}

/**
 * Dedicated Game Art Lighting & Readability Engine (`mode: "game"`).
 *
 * Strictly decoupled from the Character Color Engine: uses `tauL = 0.032` for
 * environment value grouping, evaluates global shadow lighting coherence `R_coh`,
 * atmospheric gamut control, and dual-layer foreground Sprite/UI vs Background
 * silhouette separation + CVD readability when a background layer is supplied.
 */
export class GameArtDiagnosticEngine implements IDiagnosticEngine {
  public readonly mode = 'game' as const;

  public analyze(input: DiagnosticInput): DiagnosticRunResult {
    const t0 = nowMs();
    const alphaThreshold = input.alphaThreshold ?? 0.5;
    const thresholds = resolveThresholds('game', input.stylePack);
    const stylePackId = resolveStylePackId('game', input.stylePack);

    const hasBackground = Boolean(input.background);
    // In dual-layer Game Art mode, environment metrics inspect the background canvas,
    // while silhouette separation inspects the foreground sprite/UI placed over that canvas.
    const sceneSource = input.background ?? {
      rgba: input.rgba,
      width: input.width,
      height: input.height,
    };

    const trackPrimary = downsampleRgba(
      sceneSource.rgba,
      sceneSource.width,
      sceneSource.height,
      GAME_PRIMARY_MAX_DIM,
    );
    const fieldPrimary = rgbaToOklabField(
      trackPrimary.rgba,
      trackPrimary.width,
      trackPrimary.height,
    );

    const valueRes = analyzeValueAndContours(fieldPrimary, {
      mode: 'game',
      tauL: GAME_TAU_L,
      alphaThreshold,
    });
    const saliencyRes = analyzeSaliency(fieldPrimary, {
      alphaThreshold,
      minPeakPixels: Math.max(4, Math.round(trackPrimary.width * trackPrimary.height * 0.00012)),
    });

    const trackSecondary =
      Math.max(trackPrimary.width, trackPrimary.height) <= GAME_SECONDARY_MAX_DIM
        ? trackPrimary
        : downsampleRgba(
            trackPrimary.rgba,
            trackPrimary.width,
            trackPrimary.height,
            GAME_SECONDARY_MAX_DIM,
          );
    const fieldSecondary =
      trackSecondary === trackPrimary
        ? fieldPrimary
        : rgbaToOklabField(
            trackSecondary.rgba,
            trackSecondary.width,
            trackSecondary.height,
          );

    const mask512 =
      !hasBackground && input.mask
        ? resampleBinaryMask(
            input.mask,
            input.width,
            input.height,
            trackSecondary.width,
            trackSecondary.height,
          )
        : undefined;
    const regionMask512 =
      !hasBackground && input.regionMask
        ? resampleRegionMask(
            input.regionMask,
            input.width,
            input.height,
            trackSecondary.width,
            trackSecondary.height,
          )
        : undefined;

    const balanceRes = analyzeColorBalance(fieldSecondary, {
      mode: 'game',
      mask: mask512,
      removeBorderBackground: false,
      alphaThreshold,
      seed: input.seed,
    });

    const shadowRes = analyzeShadows(fieldSecondary, {
      alphaThreshold,
      regionMask: regionMask512,
    });

    const gamutRes = analyzeGamutAndHarmony(fieldSecondary, {
      alphaThreshold,
    });

    // Dual-layer Sprite / UI vs Background silhouette separation
    let silRes: SilhouetteSeparationResult | undefined;
    if (input.background) {
      const bgScaleX = trackPrimary.width / input.background.width;
      const bgScaleY = trackPrimary.height / input.background.height;
      const baseScale = input.placement?.scale ?? 1;
      const defaultOffsetX = Math.round(
        (input.background.width - input.width * baseScale) * 0.5,
      );
      const defaultOffsetY = Math.round(
        (input.background.height - input.height * baseScale) * 0.5,
      );
      const scaledPlacement: SpritePlacement = {
        offsetX: (input.placement?.offsetX ?? defaultOffsetX) * bgScaleX,
        offsetY: (input.placement?.offsetY ?? defaultOffsetY) * bgScaleY,
        scale: baseScale * bgScaleX,
      };
      const meltThresh = Math.min(
        0.085,
        Math.max(0.055, thresholds.gameSilhouetteMinDeltaL * 0.5),
      );
      silRes = analyzeSilhouetteSeparation(
        fieldPrimary,
        { rgba: input.rgba, width: input.width, height: input.height },
        scaledPlacement,
        {
          meltDeltaLThreshold: meltThresh,
          segmentCount: 36,
        },
      );
    }

    const tAnalysis = nowMs();

    const issues: DiagnosticIssue[] = [];
    const prescriptions: FixPrescription[] = [];
    let issueSeq = 1;
    const nextId = (prefix: string): string => `${prefix}-${issueSeq++}`;

    // 1. Dual-layer Silhouette Separation & CVD Readability (highest priority in Game Art mode)
    if (silRes) {
      const silEval = evaluateSilhouetteRules(silRes, thresholds, 'game-sil');
      issues.push(...silEval.issues);
      prescriptions.push(...silEval.prescriptions);
    }

    // 2. Global Lighting Coherence R_coh
    if (
      shadowRes.activeTiles.length >= 2 &&
      shadowRes.lightingCoherence < thresholds.gameLightingCoherenceMin
    ) {
      const gap = thresholds.gameLightingCoherenceMin - shadowRes.lightingCoherence;
      const severity = gap >= 0.18 ? 'error' : 'warning';
      const id = nextId('game-coherence');

      const domDa = shadowRes.dominantShiftVector.da;
      const domDb = shadowRes.dominantShiftVector.db;
      const domMag = Math.hypot(domDa, domDb);

      const discordantTiles = [...shadowRes.activeTiles]
        .map((tile) => {
          const mag = Math.hypot(tile.shiftVector.da, tile.shiftVector.db);
          const cosSim =
            domMag > 1e-6 && mag > 1e-6
              ? (tile.shiftVector.da * domDa + tile.shiftVector.db * domDb) / (domMag * mag)
              : 1;
          return { tile, cosSim };
        })
        .sort((u, v) => u.cosSim - v.cosSim)
        .slice(0, 4);

      const pins = discordantTiles.map((entry, idx) =>
        makePin(
          entry.tile.x,
          entry.tile.y,
          0.09,
          idx === 0 ? 'Discordant Shadow Hue' : `Lighting Mismatch #${idx + 1}`,
        ),
      );

      issues.push({
        id,
        ruleId: 'game.lighting-coherence',
        flawType: 'lighting-incoherence',
        severity,
        title: 'Incoherent Scene Shadow Lighting Vectors',
        message: `Global lighting coherence R_coh=${fmt(shadowRes.lightingCoherence, 2)} is below style reference ${fmt(thresholds.gameLightingCoherenceMin, 2)} (dominant shadow shift ${Math.round(shadowRes.dominantShiftHueDeg)}°).`,
        suggestion:
          'Apply a unified Game Art Mood Key or 3-Way Shadow Tint so props and tiles share one atmospheric ambient hue.',
        metricValue: Number(shadowRes.lightingCoherence.toFixed(4)),
        threshold: thresholds.gameLightingCoherenceMin,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'moodKey.strength',
        recommendedDelta: 0.35,
        label: 'Unify Atmospheric Lighting Key',
        rationale:
          'Aligning tile shadow tint vectors toward a single ambient bounce direction raises lighting coherence R_coh.',
      });
    }

    // 3. Environment Value Grouping (tauL = 0.032)
    if (valueRes.eta < thresholds.valueGroupingMinEta) {
      const gap = thresholds.valueGroupingMinEta - valueRes.eta;
      const severity = gap >= 0.14 ? 'error' : 'warning';
      const id = nextId('game-value');
      issues.push({
        id,
        ruleId: 'game.value-grouping',
        flawType: 'value-flatness',
        severity,
        title: 'Compressed Environment Value Structure',
        message: `Scene Multi-Otsu value grouping eta=${fmt(valueRes.eta, 3)} is below style target ${fmt(thresholds.valueGroupingMinEta, 2)}.`,
        suggestion:
          'Separate foreground gameplay planes from background depth bands using atmospheric perspective.',
        metricValue: Number(valueRes.eta.toFixed(4)),
        threshold: thresholds.valueGroupingMinEta,
        pins: [makePin(0.5, 0.5, 0.15, 'Scene Value Range')],
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'global.contrast',
        recommendedDelta: 0.12,
        label: 'Clarify Scene Depth Value Bands',
        rationale:
          'Distinct value planes prevent background tiles from flattening gameplay depth cues.',
      });
    }

    // 4. Environment Contour Merging (tauL = 0.032)
    if (valueRes.mergeRatio > thresholds.contourMergeMaxRatio) {
      const severity =
        valueRes.mergeRatio > thresholds.contourMergeMaxRatio * 1.9 ? 'error' : 'warning';
      const id = nextId('game-contour');
      const pins = valueRes.hotspots
        .slice(0, 4)
        .map((hs, idx) =>
          makePin(
            hs.x,
            hs.y,
            Math.max(0.04, Math.min(0.16, Math.hypot(hs.width, hs.height) * 0.5)),
            idx === 0 ? 'Low-Luminance Tile Seam' : `Merged Tile Seam #${idx + 1}`,
          ),
        );
      issues.push({
        id,
        ruleId: 'game.contour-merge',
        flawType: 'contour-merge',
        severity,
        title: 'Equal-Luminance Environment Boundary Merging',
        message: `Scene contour merge ratio ${(valueRes.mergeRatio * 100).toFixed(1)}% (tauL=0.032) exceeds style cap ${(thresholds.contourMergeMaxRatio * 100).toFixed(1)}%.`,
        suggestion:
          'Reduce purely chromatic clutter in background tiles or clarify structural value edges on walkable platforms.',
        metricValue: Number(valueRes.mergeRatio.toFixed(4)),
        threshold: thresholds.contourMergeMaxRatio,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'global.chromaScale',
        recommendedDelta: -0.18,
        label: 'Tame Background Chromatic Clutter',
        rationale:
          'Reducing chromatic noise on equal-luminance background tiles makes playable surfaces and sprites read cleanly.',
      });
    }

    // 5. Atmospheric Perspective / Gamut Budget Control
    const [minGamut, maxGamut] = thresholds.gamutAreaRange;
    const [, maxHighChroma] = thresholds.highChromaRange;
    if (saliencyRes.highChromaRatio > maxHighChroma) {
      const severity =
        saliencyRes.highChromaRatio > maxHighChroma * 1.6 ? 'error' : 'warning';
      const id = nextId('game-bg-chroma');
      const pins = saliencyRes.hotspots
        .slice(0, 4)
        .map((hs, idx) =>
          makePin(hs.x, hs.y, 0.08, idx === 0 ? 'High-Chroma Background Zone' : `Hot Zone #${idx + 1}`),
        );
      issues.push({
        id,
        ruleId: 'game.background-chroma-budget',
        flawType: 'chroma-hijack',
        severity,
        title: 'Background Chroma Budget Exceeds Readability Reference',
        message: `Scene high-chroma pixel coverage is ${(saliencyRes.highChromaRatio * 100).toFixed(1)}% vs style cap ${(maxHighChroma * 100).toFixed(0)}%, risking competition with interactive sprites/VFX.`,
        suggestion:
          'Reserve peak saturation for interactive pickups, hazards, and character VFX by softening environment chroma.',
        metricValue: Number(saliencyRes.highChromaRatio.toFixed(4)),
        threshold: maxHighChroma,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'background.chromaScale',
        recommendedDelta: -0.22,
        label: 'Restrain Background Chroma',
        rationale:
          'Keeping environment chroma below the interactive sprite budget ensures instant combat readability.',
      });
    }

    const outlierCap = 0.16;
    if (gamutRes.gamutAreaRatio > maxGamut || gamutRes.outlierRatio > outlierCap) {
      const isAreaPrimary = gamutRes.gamutAreaRatio > maxGamut;
      const id = nextId('game-gamut');
      const pins = extractMaskPins(
        gamutRes.outlierMask,
        trackSecondary.width,
        trackSecondary.height,
        'Atmospheric Outlier',
        4,
      );
      issues.push({
        id,
        ruleId: 'game.atmospheric-gamut',
        flawType: 'gamut-outlier',
        severity: gamutRes.gamutAreaRatio > maxGamut * 1.4 ? 'error' : 'warning',
        title: 'Atmospheric Gamut Envelope Exceeded',
        message: `Scene gamut footprint ${(gamutRes.gamutAreaRatio * 100).toFixed(1)}% (target ${(minGamut * 100).toFixed(0)}–${(maxGamut * 100).toFixed(0)}%) with ${(gamutRes.outlierRatio * 100).toFixed(1)}% hue outliers against "${gamutRes.bestHarmony}".`,
        suggestion:
          'Apply an atmospheric Mood Key LUT or gamut mask to unify distant props and biome layers.',
        metricValue: Number(
          (isAreaPrimary ? gamutRes.gamutAreaRatio : gamutRes.outlierRatio).toFixed(4),
        ),
        threshold: isAreaPrimary ? maxGamut : outlierCap,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'gamutMask.strength',
        recommendedDelta: 0.3,
        label: 'Unify Biome Gamut Envelope',
        rationale:
          'Pulling outlier prop hues inside the biome gamut mask strengthens atmospheric perspective.',
      });
    }

    // 6. Muddy Environment Shadows
    if (shadowRes.muddyRatio > thresholds.shadowMaxMuddinessRatio) {
      const id = nextId('game-shadow-muddy');
      const pins = extractMaskPins(
        shadowRes.muddyMap,
        trackSecondary.width,
        trackSecondary.height,
        'Muddy Shadow Zone',
        4,
      );
      issues.push({
        id,
        ruleId: 'game.shadow-muddiness',
        flawType: 'shadow-muddy',
        severity: shadowRes.muddyRatio > thresholds.shadowMaxMuddinessRatio * 1.6 ? 'error' : 'warning',
        title: 'Muddy Olive-Brown Environment Shadows',
        message: `${(shadowRes.muddyRatio * 100).toFixed(1)}% of scene shadows fall in the muddy yellow-olive zone (style cap ${(thresholds.shadowMaxMuddinessRatio * 100).toFixed(0)}%).`,
        suggestion:
          'Tint deep shadows toward cool ambient skylight or warm torchlight via a 3-Way Mood Key.',
        metricValue: Number(shadowRes.muddyRatio.toFixed(4)),
        threshold: thresholds.shadowMaxMuddinessRatio,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'threeWayTint.shadow',
        recommendedDelta: 0.25,
        label: 'Shift Shadow Ambient Tint',
        rationale:
          'Adding cool or warm ambient bounce removes muddy grey-olive cast in shaded terrain.',
      });
    }

    const tEnd = nowMs();

    const p1 = clamp01(balanceRes.clusters[0]?.percentage ?? 0);
    const p2 = clamp01(balanceRes.clusters[1]?.percentage ?? 0);
    const p3 = clamp01(balanceRes.clusters[2]?.percentage ?? 0);

    const report: DiagnosticReport = {
      schemaVersion: '1.0.0',
      generatedAt: new Date().toISOString(),
      toolVersion: RULE_ENGINE_VERSION,
      privacyMode: 'sanitized-json-only',
      containsRawPixels: false,
      mode: 'game',
      stylePackId,
      source: {
        label: sanitizeSourceLabel(input.label),
        width: sceneSource.width,
        height: sceneSource.height,
        analysisWidth: trackPrimary.width,
        analysisHeight: trackPrimary.height,
        hasBackgroundLayer: hasBackground,
        hasMaskAtlas: Boolean(input.mask || input.regionMask),
      },
      summary: buildDiagnosticSummary(issues),
      metrics: {
        value: {
          eta: clamp01(valueRes.eta),
          thresholds: [clamp01(valueRes.thresholds[0]), clamp01(valueRes.thresholds[1])],
          bandAreas: [
            clamp01(valueRes.bandAreas.dark),
            clamp01(valueRes.bandAreas.mid),
            clamp01(valueRes.bandAreas.light),
          ],
          contourMergeRatio: clamp01(valueRes.mergeRatio),
        },
        saliency: {
          fci: clamp01(saliencyRes.fci),
          highChromaRatio: clamp01(saliencyRes.highChromaRatio),
          focalHotspotCount: saliencyRes.peakCount,
        },
        balance: {
          ratios: [p1, p2, p3],
          deviation603010: clamp01(balanceRes.deviation603010),
          dominanceGap: clamp01(balanceRes.top2DominanceGap),
          clusterCount: balanceRes.clusters.length,
        },
        shadows: {
          avgHueShiftDegPerL: Math.max(0, shadowRes.avgRhoH),
          chromaDropRatio: clamp01(shadowRes.avgChromaDropRatio),
          muddyRatio: clamp01(shadowRes.muddyRatio),
          lightingCoherence: clamp01(shadowRes.lightingCoherence),
        },
        gamut: {
          gamutAreaRatio: clamp01(gamutRes.gamutAreaRatio),
          bestHarmony: gamutRes.bestHarmony,
          primaryHueDeg: safeHueDeg(gamutRes.primaryHue),
          harmonyFitScore: clamp01(gamutRes.fitScore),
          outlierRatio: clamp01(gamutRes.outlierRatio),
        },
        ...(silRes
          ? {
              silhouette: {
                deltaLSilhouette: clamp01(silRes.deltaLSilhouette),
                meltPerimeterRatio: clamp01(silRes.meltPerimeterRatio),
                minCvdDeltaE: clamp01(silRes.minCvdDeltaE),
              },
            }
          : {}),
      },
      issues,
      palette: clustersToReportPalette(balanceRes.clusters),
      timingsMs: {
        total: Number((tEnd - t0).toFixed(2)),
        analysis: Number((tAnalysis - t0).toFixed(2)),
        rules: Number((tEnd - tAnalysis).toFixed(2)),
      },
    };

    return {
      report,
      prescriptions,
      overlays: {
        width: trackPrimary.width,
        height: trackPrimary.height,
        valueMap3: valueRes.valueMap3,
        valueMap5: valueRes.valueMap5,
        mergeMap: valueRes.mergeMap,
        saliencyMap: saliencyRes.saliencyMap,
        secondaryWidth: trackSecondary.width,
        secondaryHeight: trackSecondary.height,
        muddyMap: shadowRes.muddyMap,
        outlierMask: gamutRes.outlierMask,
        gamutDensityGrid: gamutRes.densityGrid,
        gamutHull: gamutRes.hull,
        srgbMaxHull: gamutRes.srgbMaxHull,
        ...(silRes ? { silhouetteRiskPoints: silRes.riskPoints } : {}),
      },
    };
  }
}
