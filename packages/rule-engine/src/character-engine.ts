import {
  analyzeColorBalance,
  analyzeGamutAndHarmony,
  analyzeSaliency,
  analyzeShadows,
  analyzeValueAndContours,
  clamp01,
  downsampleRgba,
  rgbaToOklabField,
} from '@chromalint/color-core';
import type { DiagnosticIssue, DiagnosticReport } from '@chromalint/pack-schema';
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
} from './types.js';

const CHAR_PRIMARY_MAX_DIM = 1024;
const CHAR_SECONDARY_MAX_DIM = 512;
const CHAR_TAU_L = 0.045;

/**
 * Dedicated Character Color Engine (`mode: "character"`).
 *
 * Evaluates perceptual value grouping, equal-luminance contour merging (`tauL = 0.045`),
 * chroma saliency / focus competition, background-removed 60-30-10 balance, dead-black &
 * muddy shadow bands, and inverse gamut harmony strictly as objective deviations from the
 * chosen Style Rule Pack.
 */
export class CharacterDiagnosticEngine implements IDiagnosticEngine {
  public readonly mode = 'character' as const;

  public analyze(input: DiagnosticInput): DiagnosticRunResult {
    const t0 = nowMs();
    const alphaThreshold = input.alphaThreshold ?? 0.5;
    const thresholds = resolveThresholds('character', input.stylePack);
    const stylePackId = resolveStylePackId('character', input.stylePack);

    // Track A (<= 1024px): Value grouping, equal-luminance contour merging, chroma saliency
    const trackPrimary = downsampleRgba(
      input.rgba,
      input.width,
      input.height,
      CHAR_PRIMARY_MAX_DIM,
    );
    const fieldPrimary = rgbaToOklabField(
      trackPrimary.rgba,
      trackPrimary.width,
      trackPrimary.height,
    );

    const valueRes = analyzeValueAndContours(fieldPrimary, {
      mode: 'character',
      tauL: CHAR_TAU_L,
      alphaThreshold,
    });
    const saliencyRes = analyzeSaliency(fieldPrimary, {
      alphaThreshold,
      minPeakPixels: Math.max(4, Math.round(trackPrimary.width * trackPrimary.height * 0.00012)),
    });

    // Track B (<= 512px): 60-30-10 balance, shadow hue-shift & muddiness, gamut & harmony
    const trackSecondary =
      Math.max(trackPrimary.width, trackPrimary.height) <= CHAR_SECONDARY_MAX_DIM
        ? trackPrimary
        : downsampleRgba(
            trackPrimary.rgba,
            trackPrimary.width,
            trackPrimary.height,
            CHAR_SECONDARY_MAX_DIM,
          );
    const fieldSecondary =
      trackSecondary === trackPrimary
        ? fieldPrimary
        : rgbaToOklabField(
            trackSecondary.rgba,
            trackSecondary.width,
            trackSecondary.height,
          );

    const mask512 = input.mask
      ? resampleBinaryMask(
          input.mask,
          input.width,
          input.height,
          trackSecondary.width,
          trackSecondary.height,
        )
      : undefined;
    const regionMask512 = input.regionMask
      ? resampleRegionMask(
          input.regionMask,
          input.width,
          input.height,
          trackSecondary.width,
          trackSecondary.height,
        )
      : undefined;

    const balanceRes = analyzeColorBalance(fieldSecondary, {
      mode: 'character',
      mask: mask512,
      alphaThreshold,
      seed: input.seed,
    });

    // Exclude removed studio backdrop pixels from shadow analysis so backdrop-to-hair edges
    // do not masquerade as chromatic shadow hue-shifts.
    const shadowField =
      !regionMask512 && balanceRes.backgroundRemovedCount > 0
        ? {
            ...fieldSecondary,
            alpha: Float32Array.from(fieldSecondary.alpha, (a, i) =>
              balanceRes.foregroundMask[i] ? a : 0,
            ),
          }
        : fieldSecondary;

    const shadowRes = analyzeShadows(shadowField, {
      alphaThreshold,
      regionMask: regionMask512,
    });

    const gamutRes = analyzeGamutAndHarmony(fieldSecondary, {
      alphaThreshold,
    });

    const tAnalysis = nowMs();

    // Evaluate rules against selected style reference thresholds
    const issues: DiagnosticIssue[] = [];
    const prescriptions: FixPrescription[] = [];
    let issueSeq = 1;
    const nextId = (prefix: string): string => `${prefix}-${issueSeq++}`;

    // 1. Value Grouping (Multi-Otsu eta)
    if (valueRes.eta < thresholds.valueGroupingMinEta) {
      const gap = thresholds.valueGroupingMinEta - valueRes.eta;
      const severity = gap >= 0.12 ? 'error' : 'warning';
      const id = nextId('char-value');
      issues.push({
        id,
        ruleId: 'character.value-grouping',
        flawType: 'value-flatness',
        severity,
        title: 'Compressed Value Grouping Relative to Style Reference',
        message: `Multi-Otsu value separation eta=${fmt(valueRes.eta, 3)} is below style target ${fmt(thresholds.valueGroupingMinEta, 2)} (band split ${Math.round(valueRes.bandAreas.dark * 100)}/${Math.round(valueRes.bandAreas.mid * 100)}/${Math.round(valueRes.bandAreas.light * 100)}%).`,
        suggestion:
          'Widen separation between shadow, midtone, and light value bands to match the selected style target.',
        metricValue: Number(valueRes.eta.toFixed(4)),
        threshold: thresholds.valueGroupingMinEta,
        pins: [makePin(0.5, 0.5, 0.14, 'Value Grouping Bands')],
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'global.contrast',
        recommendedDelta: Number(Math.min(0.28, Math.max(0.08, gap * 1.4)).toFixed(2)),
        label: 'Expand Value Band Contrast',
        rationale:
          'Increasing midtone-to-shadow/highlight separation raises Multi-Otsu eta toward the style pack reference.',
      });
    }

    // 2. Equal-Luminance Contour Merging (tauL = 0.045)
    if (valueRes.mergeRatio > thresholds.contourMergeMaxRatio) {
      const severity =
        valueRes.mergeRatio > thresholds.contourMergeMaxRatio * 1.8 || valueRes.mergeRatio > 0.12
          ? 'error'
          : 'warning';
      const id = nextId('char-contour');
      const pins = valueRes.hotspots
        .slice(0, 5)
        .map((hs, idx) =>
          makePin(
            hs.x,
            hs.y,
            Math.max(0.04, Math.min(0.18, Math.hypot(hs.width, hs.height) * 0.5)),
            idx === 0 ? 'Primary Merged Seam' : `Merged Seam #${idx + 1}`,
          ),
        );
      if (pins.length === 0) {
        pins.push(makePin(0.5, 0.48, 0.1, 'Equal-Luminance Boundary'));
      }
      issues.push({
        id,
        ruleId: 'character.contour-merge',
        flawType: 'contour-merge',
        severity,
        title: 'Equal-Luminance Contour Merging Detected',
        message: `Chromatic boundaries sharing near-identical OKLab lightness (tauL=0.045) reached ${(valueRes.mergeRatio * 100).toFixed(1)}%, exceeding the style reference cap of ${(thresholds.contourMergeMaxRatio * 100).toFixed(1)}%.`,
        suggestion:
          'Shift OKLab lightness by +/-0.08 to 0.14 on one side of the merged seam (e.g. collar vs hair) so contours remain legible in grayscale.',
        metricValue: Number(valueRes.mergeRatio.toFixed(4)),
        threshold: thresholds.contourMergeMaxRatio,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'region.collar.lightnessOffset',
        recommendedDelta: 0.12,
        label: 'Lift Adjacent Contour Lightness',
        rationale:
          'Separating OKLab lightness across strong hue boundaries prevents silhouette collapse in value checks and thumbnail views.',
      });
    }

    // 3. Chroma Saliency Hijack & Focus Competition
    const [minHighChroma, maxHighChroma] = thresholds.highChromaRange;
    const peripheralSpikes = saliencyRes.hotspots.filter(
      (hs) =>
        hs.peakValue > 0.65 &&
        (hs.y > 0.48 || hs.x < 0.28 || hs.x > 0.72),
    );
    const highChromaExceeded = saliencyRes.highChromaRatio > maxHighChroma;

    if (highChromaExceeded || peripheralSpikes.length > 0) {
      const topSpike = peripheralSpikes[0] ?? saliencyRes.hotspots[0];
      const severity =
        saliencyRes.highChromaRatio > maxHighChroma * 1.45 ||
        (topSpike !== undefined && topSpike.peakValue >= 0.66)
          ? 'error'
          : 'warning';
      const id = nextId('char-chroma');
      const pinSource = peripheralSpikes.length > 0 ? peripheralSpikes : saliencyRes.hotspots;
      const pins = pinSource
        .slice(0, 5)
        .map((hs, idx) =>
          makePin(
            hs.x,
            hs.y,
            Math.max(
              0.04,
              Math.min(0.15, Math.hypot(hs.maxX - hs.minX, hs.maxY - hs.minY) * 0.55),
            ),
            idx === 0 ? 'Chroma Saliency Peak' : `High-Chroma Spot #${idx + 1}`,
          ),
        );
      issues.push({
        id,
        ruleId: 'character.chroma-saliency',
        flawType: 'chroma-hijack',
        severity,
        title: highChromaExceeded
          ? 'High-Chroma Coverage Exceeds Style Reference'
          : 'Concentrated High-Chroma Accent Pulling Focal Saliency',
        message: highChromaExceeded
          ? `High-chroma pixel ratio is ${(saliencyRes.highChromaRatio * 100).toFixed(1)}% vs style target ${(minHighChroma * 100).toFixed(0)}–${(maxHighChroma * 100).toFixed(0)}%, diluting primary focal hierarchy.`
          : `Detected ${peripheralSpikes.length} high-saliency peripheral chroma peak(s) (peak S=${fmt(topSpike?.peakValue ?? 0, 2)}) competing with the upper focal zone.`,
        suggestion:
          'Scale down relative chroma on secondary accessories or brooches so peak chromatic contrast leads the eye to the face.',
        metricValue: Number(
          (highChromaExceeded ? saliencyRes.highChromaRatio : topSpike?.peakValue ?? 0).toFixed(4),
        ),
        threshold: highChromaExceeded ? maxHighChroma : 0.65,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'region.accessory.chromaScale',
        recommendedDelta: -0.35,
        label: 'Attenuate Competing Accessory Chroma',
        rationale:
          'Lowering relative chroma C_rel on non-focal ornaments restores clear visual reading order toward the character face.',
      });
    }

    const fciThreshold = 0.52;
    if (saliencyRes.fci > fciThreshold || (saliencyRes.peakCount >= 4 && saliencyRes.fci > 0.42)) {
      const severity =
        saliencyRes.fci > 0.68 || saliencyRes.peakCount >= 4 ? 'error' : 'warning';
      const id = nextId('char-fci');
      const pins = saliencyRes.hotspots
        .slice(0, 6)
        .map((hs, idx) =>
          makePin(
            hs.x,
            hs.y,
            Math.max(
              0.04,
              Math.min(0.14, Math.hypot(hs.maxX - hs.minX, hs.maxY - hs.minY) * 0.5),
            ),
            `Competing Peak #${idx + 1}`,
          ),
        );
      issues.push({
        id,
        ruleId: 'character.focus-competition',
        flawType: 'focus-competition',
        severity,
        title: 'Multiple Competing Saliency Hotspots',
        message: `Focus Competition Index FCI=${fmt(saliencyRes.fci, 2)} across ${saliencyRes.peakCount} competing saliency peaks exceeds the single-focus hierarchy target (${fmt(fciThreshold, 2)}).`,
        suggestion:
          'Reserve highest relative chroma for 1–2 primary focal areas and desaturate competing secondary accents.',
        metricValue: Number(saliencyRes.fci.toFixed(4)),
        threshold: fciThreshold,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'region.accent.chromaScale',
        recommendedDelta: -0.3,
        label: 'Consolidate Focal Hierarchy',
        rationale:
          'Reducing entropy across peripheral saliency peaks lowers FCI so the viewer reads one primary focal anchor first.',
      });
    }

    // 4. Background-Removed 60-30-10 Color Balance
    if (balanceRes.deviation603010 > thresholds.balance603010MaxDeviation) {
      const p1 = balanceRes.clusters[0]?.percentage ?? 0;
      const p2 = balanceRes.clusters[1]?.percentage ?? 0;
      const p3 = balanceRes.clusters[2]?.percentage ?? 0;
      const severity =
        balanceRes.deviation603010 > thresholds.balance603010MaxDeviation * 1.55
          ? 'error'
          : 'warning';
      const id = nextId('char-balance');
      issues.push({
        id,
        ruleId: 'character.balance-603010',
        flawType: 'balance-603010',
        severity,
        title: '60-30-10 Color Proportion Deviation',
        message: `Foreground cluster split is ${Math.round(p1 * 100)}/${Math.round(p2 * 100)}/${Math.round(p3 * 100)}% (deviation ${fmt(balanceRes.deviation603010, 3)} vs style cap ${fmt(thresholds.balance603010MaxDeviation, 2)}, top-2 dominance gap ${fmt(balanceRes.top2DominanceGap, 2)}).`,
        suggestion:
          'Unify minor mid-area hues into your dominant mass so primary, secondary, and accent areas establish a clearer hierarchy.',
        metricValue: Number(balanceRes.deviation603010.toFixed(4)),
        threshold: thresholds.balance603010MaxDeviation,
        pins: [makePin(0.5, 0.55, 0.16, 'Color Mass Balance')],
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'region.outfit-primary.chromaScale',
        recommendedDelta: -0.15,
        label: 'Consolidate Dominant Color Mass',
        rationale:
          'Aligning secondary fills closer to the dominant hue group reduces 60-30-10 proportion deviation.',
      });
    }

    // 5. Dead-Black / Monotonous Shadows (Hue-shift rate & chroma drop)
    const deadBlackTiles = shadowRes.activeTiles.filter(
      (t) => t.rhoH < 18 && t.chromaDropRatio > 0.45,
    );
    const deadBlackTileRatio =
      shadowRes.activeTiles.length > 0
        ? deadBlackTiles.length / shadowRes.activeTiles.length
        : 0;
    const lowHueShift =
      shadowRes.activeTiles.length > 0 &&
      shadowRes.avgRhoH < thresholds.shadowMinHueShiftDegPerL &&
      shadowRes.avgChromaDropRatio > 0.35;
    const widespreadDeadBlack =
      shadowRes.activeTiles.length >= 4 && deadBlackTileRatio >= 0.4;

    if (shadowRes.isMonotonousShadow || lowHueShift || widespreadDeadBlack) {
      const severity =
        shadowRes.isMonotonousShadow || deadBlackTileRatio >= 0.5 ? 'error' : 'warning';
      const id = nextId('char-shadow-dead');
      const worstTiles = (deadBlackTiles.length > 0 ? deadBlackTiles : [...shadowRes.activeTiles])
        .sort((u, v) => v.chromaDropRatio - u.chromaDropRatio || u.rhoH - v.rhoH)
        .slice(0, 4);
      const pins = worstTiles.map((tile, idx) =>
        makePin(
          tile.x,
          tile.y,
          0.08,
          idx === 0 ? 'Low Hue-Shift Shadow' : `Flat Shadow #${idx + 1}`,
        ),
      );
      if (pins.length === 0) {
        pins.push(makePin(0.5, 0.5, 0.1, 'Shadow Ramp'));
      }
      const deadTilePct = Math.round(deadBlackTileRatio * 100);
      const shadowMsg =
        shadowRes.avgRhoH < thresholds.shadowMinHueShiftDegPerL
          ? `Average shadow hue-shift rate is ${fmt(shadowRes.avgRhoH, 1)} deg/L (style target >= ${fmt(thresholds.shadowMinHueShiftDegPerL, 0)} deg/L) with ${(shadowRes.avgChromaDropRatio * 100).toFixed(0)}% shadow chroma drop.`
          : `${deadTilePct}% of shaded tiles exhibit dead-black zero-hue-shift ramps (< 18 deg/L local shift, ${(shadowRes.avgChromaDropRatio * 100).toFixed(0)}% mean chroma drop).`;
      issues.push({
        id,
        ruleId: 'character.shadow-hue-shift',
        flawType: 'shadow-dead-black',
        severity,
        title: 'Low-Chroma / Dead-Black Shadow Ramp',
        message: shadowMsg,
        suggestion:
          'Apply a cool-violet or warm-indigo OKLab 3-way shadow tint instead of multiplying neutral black/grey.',
        metricValue: Number(
          (shadowRes.avgRhoH < thresholds.shadowMinHueShiftDegPerL
            ? shadowRes.avgRhoH
            : deadBlackTileRatio
          ).toFixed(2),
        ),
        threshold:
          shadowRes.avgRhoH < thresholds.shadowMinHueShiftDegPerL
            ? thresholds.shadowMinHueShiftDegPerL
            : 0.4,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'threeWayTint.shadow',
        recommendedDelta: 0.28,
        label: 'Inject Chromatic Shadow Hue-Shift',
        rationale:
          'Rotating shadow hue along OKLab (a, b) prevents plastic greyscale shading and raises hue-shift velocity above style reference.',
      });
    }

    // 6. Muddy Olive/Brown Shadows
    if (shadowRes.muddyRatio > thresholds.shadowMaxMuddinessRatio) {
      const severity =
        shadowRes.muddyRatio > Math.max(0.18, thresholds.shadowMaxMuddinessRatio * 1.5)
          ? 'error'
          : 'warning';
      const id = nextId('char-shadow-muddy');
      const pins = extractMaskPins(
        shadowRes.muddyMap,
        trackSecondary.width,
        trackSecondary.height,
        'Muddy Shadow Band',
        4,
      );
      if (pins.length === 0) {
        pins.push(makePin(0.5, 0.6, 0.1, 'Muddy Shadow Corridor'));
      }
      issues.push({
        id,
        ruleId: 'character.shadow-muddiness',
        flawType: 'shadow-muddy',
        severity,
        title: 'Muddy Olive-Brown Shadow Band Detected',
        message: `${(shadowRes.muddyRatio * 100).toFixed(1)}% of shadow pixels fall in the muddy yellow-olive corridor (L 0.18–0.45, h 65°–125°), exceeding style reference cap ${(thresholds.shadowMaxMuddinessRatio * 100).toFixed(1)}%.`,
        suggestion:
          'Shift shadow hue warmer toward terracotta/amber (< 55°) or cooler toward violet/slate (> 230°) via 3-Way Shadow Tint.',
        metricValue: Number(shadowRes.muddyRatio.toFixed(4)),
        threshold: thresholds.shadowMaxMuddinessRatio,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'threeWayTint.shadow',
        recommendedDelta: 0.32,
        label: 'Clean Olive-Mud Shadow Band',
        rationale:
          'Pulling yellow/skin shadows away from h 65°–125° restores clean, luminous shading.',
      });
    }

    // 7. Inverse Gamut Footprint & Harmony Outlier Control
    const [minGamut, maxGamut] = thresholds.gamutAreaRange;
    const outlierCap = 0.14;
    if (gamutRes.outlierRatio > outlierCap || gamutRes.gamutAreaRatio > maxGamut) {
      const isOutlierPrimary = gamutRes.outlierRatio > outlierCap;
      const severity =
        gamutRes.outlierRatio > 0.28 || gamutRes.gamutAreaRatio > maxGamut * 1.45
          ? 'error'
          : 'warning';
      const id = nextId('char-gamut');
      const pins = extractMaskPins(
        gamutRes.outlierMask,
        trackSecondary.width,
        trackSecondary.height,
        'Gamut Outlier',
        4,
      );
      issues.push({
        id,
        ruleId: 'character.gamut-control',
        flawType: 'gamut-outlier',
        severity,
        title: isOutlierPrimary
          ? 'Chromatic Hue Outliers Outside Dominant Harmony'
          : 'Gamut Footprint Wider Than Style Reference',
        message: `Detected best harmony "${gamutRes.bestHarmony}" (fit ${fmt(gamutRes.fitScore, 2)}), gamut footprint ${(gamutRes.gamutAreaRatio * 100).toFixed(1)}% (target ${(minGamut * 100).toFixed(0)}–${(maxGamut * 100).toFixed(0)}%), and ${(gamutRes.outlierRatio * 100).toFixed(1)}% angular hue outliers.`,
        suggestion:
          'Apply the Inverse Gamut Mask to pull stray hues smoothly into the target harmony envelope.',
        metricValue: Number(
          (isOutlierPrimary ? gamutRes.outlierRatio : gamutRes.gamutAreaRatio).toFixed(4),
        ),
        threshold: isOutlierPrimary ? outlierCap : maxGamut,
        pins,
      });
      prescriptions.push({
        issueId: id,
        targetSlider: 'gamutMask.strength',
        recommendedDelta: 0.35,
        label: 'Apply Gamut Mask Envelope',
        rationale:
          'Constraining out-of-envelope chromaticity points aligns the palette with the style pack gamut mask.',
      });
    } else if (gamutRes.gamutAreaRatio < minGamut * 0.65) {
      const id = nextId('char-gamut-narrow');
      issues.push({
        id,
        ruleId: 'character.gamut-footprint-low',
        flawType: 'gamut-outlier',
        severity: 'info',
        title: 'Narrower Gamut Footprint Than Style Reference',
        message: `Gamut footprint is ${(gamutRes.gamutAreaRatio * 100).toFixed(1)}% vs style reference range ${(minGamut * 100).toFixed(0)}–${(maxGamut * 100).toFixed(0)}%.`,
        suggestion:
          'Optionally introduce a controlled accent hue if you want closer alignment to this style pack.',
        metricValue: Number(gamutRes.gamutAreaRatio.toFixed(4)),
        threshold: minGamut,
        pins: [],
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
      mode: 'character',
      stylePackId,
      source: {
        label: sanitizeSourceLabel(input.label),
        width: input.width,
        height: input.height,
        analysisWidth: trackPrimary.width,
        analysisHeight: trackPrimary.height,
        hasBackgroundLayer: false,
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
      },
    };
  }
}
