import type { ColorCluster } from '@chromalint/color-core';
import { clamp01, wrapAngleDeg } from '@chromalint/color-core';
import type {
  AnalysisMode,
  DiagnosticIssue,
  DiagnosticSummary,
  NormalizedPin,
  ReportPaletteSwatch,
  StyleRulePack,
  StyleThresholds,
} from '@chromalint/pack-schema';

export const RULE_ENGINE_VERSION = '0.1.0';

/** Default optical reference thresholds for Character Color mode when no StyleRulePack is supplied. */
export const DEFAULT_CHARACTER_THRESHOLDS: StyleThresholds = {
  valueGroupingMinEta: 0.72,
  contourMergeMaxRatio: 0.055,
  highChromaRange: [0.03, 0.2],
  balance603010MaxDeviation: 0.16,
  shadowMinHueShiftDegPerL: 22,
  shadowMaxMuddinessRatio: 0.12,
  gamutAreaRange: [0.1, 0.42],
  preferredHarmony: 'any',
  gameSilhouetteMinDeltaL: 0.15,
  gameSilhouetteMaxMeltRatio: 0.15,
  gameCvdMinDeltaE: 0.1,
  gameLightingCoherenceMin: 0.7,
};

/** Default optical reference thresholds for Game Art Readability mode when no StyleRulePack is supplied. */
export const DEFAULT_GAME_THRESHOLDS: StyleThresholds = {
  valueGroupingMinEta: 0.68,
  contourMergeMaxRatio: 0.06,
  highChromaRange: [0.02, 0.22],
  balance603010MaxDeviation: 0.18,
  shadowMinHueShiftDegPerL: 16,
  shadowMaxMuddinessRatio: 0.16,
  gamutAreaRange: [0.12, 0.48],
  preferredHarmony: 'any',
  gameSilhouetteMinDeltaL: 0.18,
  gameSilhouetteMaxMeltRatio: 0.14,
  gameCvdMinDeltaE: 0.12,
  gameLightingCoherenceMin: 0.72,
};

export function resolveThresholds(
  mode: AnalysisMode,
  stylePack?: StyleRulePack,
): StyleThresholds {
  if (stylePack) return stylePack.thresholds;
  return mode === 'game' ? DEFAULT_GAME_THRESHOLDS : DEFAULT_CHARACTER_THRESHOLDS;
}

export function resolveStylePackId(
  mode: AnalysisMode,
  stylePack?: StyleRulePack,
): string {
  if (stylePack) return stylePack.id;
  return mode === 'game' ? 'default-game-readability' : 'default-character-balance';
}

/** High-resolution monotonic timer with zero DOM/Node type requirements. */
export function nowMs(): number {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  if (perf && typeof perf.now === 'function') {
    return perf.now();
  }
  return Date.now();
}

/** Sanitize source labels so local filesystem paths are never leaked in reports. */
export function sanitizeSourceLabel(label?: string): string {
  if (!label || label.trim().length === 0) {
    return 'untitled-artwork';
  }
  const normalized = label.replace(/\\/g, '/').trim();
  const base = normalized.split('/').pop() ?? 'untitled-artwork';
  const cleaned = base.replace(/[\r\n\t]+/g, ' ').trim();
  if (cleaned.length === 0) return 'untitled-artwork';
  return cleaned.length > 120 ? cleaned.slice(0, 120) : cleaned;
}

/** Nearest-neighbor downsample for an optional binary Uint8Array foreground mask. */
export function resampleBinaryMask(
  mask: Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Uint8Array {
  if (srcW === dstW && srcH === dstH) {
    return mask.subarray(0, dstW * dstH);
  }
  const out = new Uint8Array(dstW * dstH);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y + 0.5) * scaleY));
    const srcRow = sy * srcW;
    const dstRow = y * dstW;
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x + 0.5) * scaleX));
      out[dstRow + x] = mask[srcRow + sx] ? 1 : 0;
    }
  }
  return out;
}

/** Nearest-neighbor downsample for an optional Int32Array region ID mask. */
export function resampleRegionMask(
  mask: Int32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Int32Array {
  if (srcW === dstW && srcH === dstH) {
    return mask.subarray(0, dstW * dstH);
  }
  const out = new Int32Array(dstW * dstH);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y + 0.5) * scaleY));
    const srcRow = sy * srcW;
    const dstRow = y * dstW;
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x + 0.5) * scaleX));
      out[dstRow + x] = mask[srcRow + sx];
    }
  }
  return out;
}

/** Clamp a pin strictly into NormalizedPinSchema `[0, 1]` bounds. */
export function makePin(
  x: number,
  y: number,
  radius?: number,
  label?: string,
): NormalizedPin {
  const pin: NormalizedPin = {
    x: clamp01(Number.isFinite(x) ? x : 0.5),
    y: clamp01(Number.isFinite(y) ? y : 0.5),
  };
  if (radius !== undefined && Number.isFinite(radius)) {
    pin.radius = clamp01(radius);
  }
  if (label && label.trim().length > 0) {
    pin.label = label.trim().slice(0, 80);
  }
  return pin;
}

/** Extract top spatial hotspot pins from a binary mask using a coarse grid accumulation. */
export function extractMaskPins(
  mask: Uint8Array,
  width: number,
  height: number,
  label: string,
  maxPins = 4,
): NormalizedPin[] {
  const cols = 8;
  const rows = 8;
  const cellCounts = new Int32Array(cols * rows);
  const cellSumX = new Float64Array(cols * rows);
  const cellSumY = new Float64Array(cols * rows);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    const gy = Math.min(rows - 1, Math.floor((y / height) * rows));
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue;
      const gx = Math.min(cols - 1, Math.floor((x / width) * cols));
      const ci = gy * cols + gx;
      cellCounts[ci]++;
      cellSumX[ci] += x;
      cellSumY[ci] += y;
    }
  }

  const cells: Array<{ count: number; x: number; y: number }> = [];
  for (let i = 0; i < cellCounts.length; i++) {
    const n = cellCounts[i];
    if (n > 0) {
      cells.push({
        count: n,
        x: (cellSumX[i] / n + 0.5) / width,
        y: (cellSumY[i] / n + 0.5) / height,
      });
    }
  }

  cells.sort((u, v) => v.count - u.count);
  const totalPixels = Math.max(1, width * height);
  return cells.slice(0, maxPins).map((c) => {
    const r = clamp01(Math.max(0.04, Math.min(0.16, Math.sqrt(c.count / totalPixels) * 1.4)));
    return makePin(c.x, c.y, r, label);
  });
}

/** Convert `@chromalint/color-core` clusters into schema-valid `ReportPaletteSwatch[]`. */
export function clustersToReportPalette(
  clusters: readonly ColorCluster[],
): ReportPaletteSwatch[] {
  const roles: Array<'dominant' | 'secondary' | 'accent' | 'other'> = [
    'dominant',
    'secondary',
    'accent',
  ];

  return clusters.slice(0, 32).map((cluster, idx) => {
    const rawHue = wrapAngleDeg(cluster.oklch.h);
    const safeHue = rawHue >= 360 || !Number.isFinite(rawHue) ? 0 : rawHue;
    const hexUpper = /^#[0-9A-Fa-f]{6}$/.test(cluster.hex)
      ? cluster.hex.toUpperCase()
      : '#000000';
    return {
      hex: hexUpper,
      oklch: {
        L: clamp01(cluster.oklch.L),
        C: Math.min(0.5, Math.max(0, cluster.oklch.C)),
        h: safeHue,
      },
      areaRatio: clamp01(cluster.percentage),
      role: roles[idx] ?? 'other',
    };
  });
}

/**
 * Compute style-reference alignment score and summary from emitted issues.
 * Framed strictly as alignment with the selected style pack's optical targets.
 */
export function buildDiagnosticSummary(
  issues: readonly DiagnosticIssue[],
): DiagnosticSummary {
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  let penalty = 0;

  for (const issue of issues) {
    if (issue.severity === 'error') {
      errorCount++;
      penalty += 18;
    } else if (issue.severity === 'warning') {
      warningCount++;
      penalty += 8;
    } else {
      infoCount++;
      penalty += 2;
    }
  }

  const overallScore = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  let grade: DiagnosticSummary['grade'] = 'F';
  if (overallScore >= 94) grade = 'S';
  else if (overallScore >= 84) grade = 'A';
  else if (overallScore >= 72) grade = 'B';
  else if (overallScore >= 58) grade = 'C';
  else if (overallScore >= 42) grade = 'D';

  return {
    overallScore,
    grade,
    passed: errorCount === 0,
    errorCount,
    warningCount,
    infoCount,
  };
}

/** Format a number concisely to fixed decimal places for human-readable reports. */
export function fmt(n: number, digits = 2): string {
  return Number.isFinite(n) ? n.toFixed(digits) : '0';
}

/** Ensure hue lies strictly in `[0, 360)` as required by `DiagnosticMetricsSchema`. */
export function safeHueDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = wrapAngleDeg(deg);
  return wrapped >= 360 ? 0 : wrapped;
}
