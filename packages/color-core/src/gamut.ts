/**
 * @module gamut
 * Inverse Gamut Wheel polar density projection (`72 x 24`), 2D Monotone Chain
 * convex hull in OKLab `(a, b)` space, sRGB footprint area ratio, and 5-template
 * color harmony fitting with outlier detection.
 */

import {
  type OklabField,
  absAngleDiffDeg,
  clamp01,
  getRelativeChroma,
  srgbToOklab,
  wrapAngleDeg,
} from './oklab.js';

export const GAMUT_HUE_BINS = 72;
export const GAMUT_CHROMA_RINGS = 24;

export type HarmonyType =
  | 'monochromatic'
  | 'analogous'
  | 'complementary'
  | 'split-complementary'
  | 'triadic';

export interface Point2D {
  a: number;
  b: number;
}

export interface HarmonyCandidate {
  harmony: HarmonyType;
  primaryHue: number;
  score: number;
  spokes: number[];
}

export interface GamutAnalysisOptions {
  /** Minimum alpha for valid pixels (default `0.5`). */
  alphaThreshold?: number;
  /** Fraction of top-density pixels included in the 2D convex hull (default `0.95`). */
  hullCoverage?: number;
  /** Minimum chroma `C` for a pixel to contribute to hue harmony fitting (default `0.025`). */
  chromaticThreshold?: number;
  /** Angular residual threshold in degrees to classify a pixel as a harmony outlier (default `28`). */
  outlierAngleDeg?: number;
}

export interface GamutAnalysisResult {
  /** Normalized `72 x 24` polar density grid (`hueBin * 24 + chromaRing`, sums to `1`). */
  densityGrid: Float32Array;
  /** Maximum bin density value in `densityGrid` (useful for shader/canvas normalization). */
  maxDensity: number;
  /** 2D CCW convex hull of top-95% density points in OKLab `(a, b)` coordinates. */
  hull: Point2D[];
  /** Reference 2D CCW convex hull of the full sRGB gamut projected onto `(a, b)`. */
  srgbMaxHull: Point2D[];
  /** Area of `hull` in OKLab `(a, b)` plane. */
  hullArea: number;
  /** Ratio `hullArea / srgbMaxHullArea` in `[0, 1]`. */
  gamutAreaRatio: number;
  /** Best-fitting classical harmony type. */
  bestHarmony: HarmonyType;
  /** Primary anchor hue in `[0, 360)` for `bestHarmony`. */
  primaryHue: number;
  /** Harmony fit score in `[0, 1]`. */
  fitScore: number;
  /** All 5 fitted harmony candidates sorted descending by score. */
  candidates: HarmonyCandidate[];
  /** Fraction of chromatic pixels whose angular residual exceeds `outlierAngleDeg` (default `28°`). */
  outlierRatio: number;
  /** Count of chromatic outlier pixels. */
  outlierPixelCount: number;
  /** Per-pixel binary mask (`1 = chromatic harmony outlier, 0 = in-harmony or neutral`). */
  outlierMask: Uint8Array;
}

const HARMONY_TEMPLATES: ReadonlyArray<{ type: HarmonyType; offsets: readonly number[] }> = [
  { type: 'monochromatic', offsets: [0] },
  { type: 'analogous', offsets: [-30, 0, 30] },
  { type: 'complementary', offsets: [0, 180] },
  { type: 'split-complementary', offsets: [0, 150, 210] },
  { type: 'triadic', offsets: [0, 120, 240] },
];

/** Cross product `(O -> A) x (O -> B)` in `(a, b)` plane. */
function cross2D(o: Point2D, p1: Point2D, p2: Point2D): number {
  return (p1.a - o.a) * (p2.b - o.b) - (p1.b - o.b) * (p2.a - o.a);
}

/**
 * Andrew's Monotone Chain 2D convex hull in `(a, b)` coordinates.
 * Returns vertices in counter-clockwise order without duplicating the start vertex.
 */
export function computeConvexHull2D(points: readonly Point2D[]): Point2D[] {
  if (points.length <= 2) {
    return points.map((p) => ({ a: p.a, b: p.b }));
  }

  const sorted = points
    .map((p) => ({ a: p.a, b: p.b }))
    .sort((p1, p2) => (p1.a !== p2.a ? p1.a - p2.a : p1.b - p2.b));

  const lower: Point2D[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i];
    while (lower.length >= 2 && cross2D(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross2D(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/** Compute polygon area via the Shoelace formula. */
export function computePolygonArea2D(polygon: readonly Point2D[]): number {
  const n = polygon.length;
  if (n < 3) return 0;
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % n];
    area2 += p1.a * p2.b - p2.a * p1.b;
  }
  return Math.abs(area2) * 0.5;
}

let cachedSrgbMaxHull: Point2D[] | null = null;
let cachedSrgbMaxArea = 0;

/** Lazily compute the exact 2D `(a, b)` convex hull of the sRGB cube boundary. */
export function getSrgbMaxAbHull(): { hull: Point2D[]; area: number } {
  if (cachedSrgbMaxHull !== null) {
    return { hull: cachedSrgbMaxHull, area: cachedSrgbMaxArea };
  }

  // The 6 saturated chromatic edges of the sRGB cube form the outer (a, b) envelope:
  // Red -> Yellow -> Green -> Cyan -> Blue -> Magenta -> Red
  const vertices: ReadonlyArray<readonly [number, number, number]> = [
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
    [0, 1, 1],
    [0, 0, 1],
    [1, 0, 1],
  ];

  const samples: Point2D[] = [];
  const steps = 64;
  for (let e = 0; e < vertices.length; e++) {
    const v0 = vertices[e];
    const v1 = vertices[(e + 1) % vertices.length];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const lab = srgbToOklab(
        v0[0] + (v1[0] - v0[0]) * t,
        v0[1] + (v1[1] - v0[1]) * t,
        v0[2] + (v1[2] - v0[2]) * t,
      );
      samples.push({ a: lab.a, b: lab.b });
    }
  }

  cachedSrgbMaxHull = computeConvexHull2D(samples);
  cachedSrgbMaxArea = computePolygonArea2D(cachedSrgbMaxHull);
  return { hull: cachedSrgbMaxHull, area: cachedSrgbMaxArea };
}

/**
 * Project valid pixels onto a `72 x 24` polar gamut wheel, compute the top-95%
 * 2D convex hull & sRGB gamut area ratio, fit 5 classic harmonies, and detect
 * angular harmony outliers (`> 28 deg`).
 */
export function analyzeGamutAndHarmony(
  field: OklabField,
  options: GamutAnalysisOptions = {},
): GamutAnalysisResult {
  const { width, height, L, a, b, C, h, alpha } = field;
  const count = width * height;

  const alphaThreshold = options.alphaThreshold ?? 0.5;
  const hullCoverage = clamp01(options.hullCoverage ?? 0.95);
  const chromaticThreshold = options.chromaticThreshold ?? 0.025;
  const outlierAngleDeg = options.outlierAngleDeg ?? 28;

  const totalCells = GAMUT_HUE_BINS * GAMUT_CHROMA_RINGS;
  const cellCount = new Int32Array(totalCells);
  const cellSumA = new Float64Array(totalCells);
  const cellSumB = new Float64Array(totalCells);

  const hueHist = new Float64Array(GAMUT_HUE_BINS);
  let totalHueWeight = 0;
  let validCount = 0;

  for (let i = 0; i < count; i++) {
    if (alpha[i] < alphaThreshold) continue;
    validCount++;

    const lv = L[i];
    const av = a[i];
    const bv = b[i];
    const cv = C[i];
    const hv = h[i];
    const cRel = getRelativeChroma(lv, cv, hv);

    const hBin = Math.floor(wrapAngleDeg(hv) / 5) % GAMUT_HUE_BINS;
    const rBin = Math.min(GAMUT_CHROMA_RINGS - 1, Math.floor(cRel * GAMUT_CHROMA_RINGS));
    const cellIdx = hBin * GAMUT_CHROMA_RINGS + rBin;

    cellCount[cellIdx]++;
    cellSumA[cellIdx] += av;
    cellSumB[cellIdx] += bv;

    if (cv >= chromaticThreshold) {
      const w = cv;
      hueHist[hBin] += w;
      totalHueWeight += w;
    }
  }

  const densityGrid = new Float32Array(totalCells);
  const outlierMask = new Uint8Array(count);
  const srgbRef = getSrgbMaxAbHull();

  if (validCount === 0) {
    return {
      densityGrid,
      maxDensity: 0,
      hull: [],
      srgbMaxHull: srgbRef.hull.slice(),
      hullArea: 0,
      gamutAreaRatio: 0,
      bestHarmony: 'monochromatic',
      primaryHue: 0,
      fitScore: 1,
      candidates: HARMONY_TEMPLATES.map((t) => ({
        harmony: t.type,
        primaryHue: 0,
        score: t.type === 'monochromatic' ? 1 : 0,
        spokes: t.offsets.map((o) => wrapAngleDeg(o)),
      })),
      outlierRatio: 0,
      outlierPixelCount: 0,
      outlierMask,
    };
  }

  const invValid = 1 / validCount;
  let maxDensity = 0;

  interface OccupiedCell {
    count: number;
    a: number;
    b: number;
  }
  const occupied: OccupiedCell[] = [];

  for (let c = 0; c < totalCells; c++) {
    const n = cellCount[c];
    if (n === 0) continue;
    const d = n * invValid;
    densityGrid[c] = d;
    if (d > maxDensity) maxDensity = d;
    occupied.push({
      count: n,
      a: cellSumA[c] / n,
      b: cellSumB[c] / n,
    });
  }

  // Top-95% density cells -> 2D Monotone Chain convex hull in (a, b)
  occupied.sort((u, v) => v.count - u.count);
  const targetPixels = validCount * hullCoverage;
  const hullPoints: Point2D[] = [];
  let accPixels = 0;

  for (let i = 0; i < occupied.length; i++) {
    hullPoints.push({ a: occupied[i].a, b: occupied[i].b });
    accPixels += occupied[i].count;
    if (accPixels >= targetPixels) break;
  }

  const hull = computeConvexHull2D(hullPoints);
  const hullArea = computePolygonArea2D(hull);
  const gamutAreaRatio = srgbRef.area > 1e-9 ? clamp01(hullArea / srgbRef.area) : 0;

  // Normalize 72-bin hue histogram for harmony fitting
  const normHue = new Float64Array(GAMUT_HUE_BINS);
  if (totalHueWeight > 1e-9) {
    const invHW = 1 / totalHueWeight;
    for (let i = 0; i < GAMUT_HUE_BINS; i++) {
      normHue[i] = hueHist[i] * invHW;
    }
  }

  // Fit all 5 classic harmonies across all 72 candidate anchor hues (5-deg resolution)
  const candidates: HarmonyCandidate[] = [];
  const binAngles = new Float64Array(GAMUT_HUE_BINS);
  for (let bIdx = 0; bIdx < GAMUT_HUE_BINS; bIdx++) {
    binAngles[bIdx] = bIdx * 5 + 2.5;
  }

  if (totalHueWeight <= 1e-9) {
    // Pure achromatic image defaults cleanly to monochromatic
    for (const tpl of HARMONY_TEMPLATES) {
      candidates.push({
        harmony: tpl.type,
        primaryHue: 0,
        score: tpl.type === 'monochromatic' ? 1 : 0,
        spokes: tpl.offsets.map((o) => wrapAngleDeg(o)),
      });
    }
  } else {
    const spokeMass = new Float64Array(4);

    for (const tpl of HARMONY_TEMPLATES) {
      const m = tpl.offsets.length;
      let bestScore = -1;
      let bestAnchor = 0;

      for (let hIdx = 0; hIdx < GAMUT_HUE_BINS; hIdx++) {
        const anchor = hIdx * 5;
        for (let s = 0; s < m; s++) spokeMass[s] = 0;

        let weightedErr = 0;
        for (let bIdx = 0; bIdx < GAMUT_HUE_BINS; bIdx++) {
          const w = normHue[bIdx];
          if (w <= 0) continue;
          const theta = binAngles[bIdx];

          let bestDist = 180;
          let nearestSpoke = 0;
          for (let s = 0; s < m; s++) {
            const d = absAngleDiffDeg(theta, anchor + tpl.offsets[s]);
            if (d < bestDist) {
              bestDist = d;
              nearestSpoke = s;
            }
          }
          // Normalized angular error relative to 45 deg
          weightedErr += w * Math.min(1, bestDist / 45);
          spokeMass[nearestSpoke] += w;
        }

        const alignment = clamp01(1 - weightedErr);

        // Spoke utilization prevents multi-spoke templates from trivially outscoring simpler ones
        let coverage = 1;
        if (m > 1) {
          let sumCov = 0;
          for (let s = 0; s < m; s++) {
            sumCov += Math.min(1, spokeMass[s] / 0.08);
          }
          coverage = sumCov / m;
        }

        const parsimonyPenalty = 0.005 * (m - 1);
        const score = clamp01(alignment * (0.7 + 0.3 * coverage) - parsimonyPenalty);

        if (score > bestScore) {
          bestScore = score;
          bestAnchor = anchor;
        }
      }

      candidates.push({
        harmony: tpl.type,
        primaryHue: bestAnchor,
        score: bestScore,
        spokes: tpl.offsets.map((o) => wrapAngleDeg(bestAnchor + o)),
      });
    }
  }

  candidates.sort((u, v) => v.score - u.score);
  const best = candidates[0];

  // Detect chromatic outlier pixels with angular residual > outlierAngleDeg (28°)
  let chromaticPixels = 0;
  let outlierPixelCount = 0;
  const bestSpokes = best.spokes;

  for (let i = 0; i < count; i++) {
    if (alpha[i] < alphaThreshold) continue;
    if (C[i] < chromaticThreshold) continue;
    chromaticPixels++;

    const hv = h[i];
    let minDiff = 180;
    for (let s = 0; s < bestSpokes.length; s++) {
      const d = absAngleDiffDeg(hv, bestSpokes[s]);
      if (d < minDiff) minDiff = d;
    }

    if (minDiff > outlierAngleDeg) {
      outlierMask[i] = 1;
      outlierPixelCount++;
    }
  }

  const outlierRatio = chromaticPixels > 0 ? outlierPixelCount / chromaticPixels : 0;

  return {
    densityGrid,
    maxDensity,
    hull,
    srgbMaxHull: srgbRef.hull.slice(),
    hullArea,
    gamutAreaRatio,
    bestHarmony: best.harmony,
    primaryHue: best.primaryHue,
    fitScore: best.score,
    candidates,
    outlierRatio,
    outlierPixelCount,
    outlierMask,
  };
}
