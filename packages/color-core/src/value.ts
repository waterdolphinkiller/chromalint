/**
 * @module value
 * 3-level Multi-Otsu value grouping, 3x3 Scharr luminance/chrominance gradients,
 * and equal-luminance contour merging hotspot detection.
 */

import { type OklabField, clamp01 } from './oklab.js';

export interface ValueBandAreas {
  dark: number;
  mid: number;
  light: number;
}

export interface ContourMergeHotspot {
  /** Normalized centroid X in `[0, 1]`. */
  x: number;
  /** Normalized centroid Y in `[0, 1]`. */
  y: number;
  /** Normalized bounding box in `[0, 1]`. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  /** Sum of `M_merge` response over pixels in this hotspot. */
  energy: number;
  /** Peak `M_merge` response within this hotspot. */
  peak: number;
  /** Number of pixels in this hotspot cluster. */
  pixelCount: number;
}

export interface ValueAnalysisOptions {
  /** Minimum alpha for a pixel to be included in analysis (default `0.5`). */
  alphaThreshold?: number;
  /** Mode shortcut for default `tauL`: `'character'` uses `0.045`, `'game'` uses `0.032`. */
  mode?: 'character' | 'game';
  /** Luminance gradient threshold `tauL` (overrides mode default). */
  tauL?: number;
  /** Chromatic gradient threshold `tauC` (default `0.035`). */
  tauC?: number;
  /** Threshold on `M_merge` for hotspot cluster extraction (default `0.35`). */
  hotspotThreshold?: number;
  /** Maximum number of diagnostic hotspot pins to return (default `5`). */
  maxHotspots?: number;
}

export interface ValueGroupingResult {
  /** Multi-Otsu thresholds `[t1, t2]` in `[0, 1]`. */
  thresholds: [number, number];
  /** Between-class variance ratio `eta = sigmaB^2 / sigmaT^2` in `[0, 1]`. */
  eta: number;
  /** Fractional area of dark / mid / light value bands summing to `1`. */
  bandAreas: ValueBandAreas;
  /** 3-level quantized value map (`0 = dark, 1 = mid, 2 = light, 255 = transparent`). */
  valueMap3: Uint8Array;
  /** 5-level quantized value map (`0..4`, `255 = transparent`). */
  valueMap5: Uint8Array;
  /** Normalized 256-bin luminance histogram over valid pixels. */
  histogram: Float32Array;
  /** Total valid foreground pixel count. */
  validPixelCount: number;
}

export interface ContourMergeResult {
  /** Scale-invariant fraction of chromatic contour energy lacking luminance separation `[0, 1]`. */
  mergeRatio: number;
  /** Fraction of all valid pixels with `M_merge >= hotspotThreshold`. */
  mergePixelRatio: number;
  /** Per-pixel contour merging response `M_merge(x, y)` in `[0, 1]`. */
  mergeMap: Float32Array;
  /** Total chromatic edge weight (`sum(smoothstep(tauC, 2*tauC, G_ab))`). */
  chromaticEdgeWeight: number;
  /** Top merged contour hotspot clusters sorted descending by energy. */
  hotspots: ContourMergeHotspot[];
}

export interface ValueAnalysisResult extends ValueGroupingResult, ContourMergeResult {}

/** Smooth Hermite interpolation between `edge0` and `edge1`. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Perform 3-level Multi-Otsu thresholding on the valid-alpha luminance `L` histogram
 * and generate 3-level and 5-level quantized value maps.
 */
export function analyzeValueGrouping(
  field: OklabField,
  options: Pick<ValueAnalysisOptions, 'alphaThreshold'> = {},
): ValueGroupingResult {
  const alphaThreshold = options.alphaThreshold ?? 0.5;
  const { width, height, L, alpha } = field;
  const count = width * height;

  const counts = new Uint32Array(256);
  let validPixelCount = 0;

  for (let i = 0; i < count; i++) {
    if (alpha[i] >= alphaThreshold) {
      const bin = Math.min(255, Math.max(0, Math.round(L[i] * 255)));
      counts[bin]++;
      validPixelCount++;
    }
  }

  const histogram = new Float32Array(256);
  const valueMap3 = new Uint8Array(count);
  const valueMap5 = new Uint8Array(count);
  valueMap3.fill(255);
  valueMap5.fill(255);

  if (validPixelCount === 0) {
    return {
      thresholds: [0.33, 0.66],
      eta: 0,
      bandAreas: { dark: 0, mid: 0, light: 0 },
      valueMap3,
      valueMap5,
      histogram,
      validPixelCount: 0,
    };
  }

  const invValid = 1 / validPixelCount;
  const omega = new Float64Array(256);
  const mu = new Float64Array(256);

  let nonEmptyBins = 0;
  let accW = 0;
  let accM = 0;
  for (let i = 0; i < 256; i++) {
    const p = counts[i] * invValid;
    histogram[i] = p;
    if (counts[i] > 0) nonEmptyBins++;
    accW += p;
    accM += i * p;
    omega[i] = accW;
    mu[i] = accM;
  }

  const muT = accM;
  let sigmaT2 = 0;
  for (let i = 0; i < 256; i++) {
    const p = histogram[i];
    if (p > 0) {
      const diff = i - muT;
      sigmaT2 += diff * diff * p;
    }
  }

  let bestT1 = 85;
  let bestT2 = 170;
  let bestSigmaB2 = 0;

  if (sigmaT2 > 1e-10) {
    if (nonEmptyBins >= 3) {
      // Exact 3-class Multi-Otsu search over all 0 <= t1 < t2 < 255
      for (let t1 = 0; t1 < 254; t1++) {
        const w0 = omega[t1];
        if (w0 <= 1e-12) continue;
        const m0 = mu[t1] / w0;
        const term0 = w0 * (m0 - muT) * (m0 - muT);

        for (let t2 = t1 + 1; t2 < 255; t2++) {
          const w1 = omega[t2] - w0;
          if (w1 <= 1e-12) continue;
          const w2 = 1 - omega[t2];
          if (w2 <= 1e-12) break;

          const m1 = (mu[t2] - mu[t1]) / w1;
          const m2 = (muT - mu[t2]) / w2;
          const sigmaB2 =
            term0 +
            w1 * (m1 - muT) * (m1 - muT) +
            w2 * (m2 - muT) * (m2 - muT);

          if (sigmaB2 > bestSigmaB2) {
            bestSigmaB2 = sigmaB2;
            bestT1 = t1;
            bestT2 = t2;
          }
        }
      }
    } else if (nonEmptyBins === 2) {
      // Degenerate 2-tone image: fall back to exact 2-class Otsu so eta accurately reflects contrast
      for (let t = 0; t < 255; t++) {
        const w0 = omega[t];
        const w1 = 1 - w0;
        if (w0 <= 1e-12 || w1 <= 1e-12) continue;
        const m0 = mu[t] / w0;
        const m1 = (muT - mu[t]) / w1;
        const sigmaB2 = w0 * (m0 - muT) * (m0 - muT) + w1 * (m1 - muT) * (m1 - muT);
        if (sigmaB2 > bestSigmaB2) {
          bestSigmaB2 = sigmaB2;
          bestT1 = t;
          bestT2 = Math.min(254, t + 1);
        }
      }
    }
  }

  const eta = sigmaT2 > 1e-10 ? clamp01(bestSigmaB2 / sigmaT2) : 0;

  // Center each threshold inside any empty histogram valley between adjacent classes
  let t1Norm = (bestT1 + 0.5) / 255;
  let t2Norm = (bestT2 + 0.5) / 255;
  if (sigmaT2 > 1e-10) {
    let hi0 = bestT1;
    while (hi0 > 0 && counts[hi0] === 0) hi0--;
    let lo1 = bestT1 + 1;
    while (lo1 < 255 && counts[lo1] === 0) lo1++;
    if (counts[hi0] > 0 && counts[lo1] > 0) {
      t1Norm = (0.5 * (hi0 + lo1)) / 255;
    }

    let hi1 = bestT2;
    while (hi1 > bestT1 && counts[hi1] === 0) hi1--;
    let lo2 = bestT2 + 1;
    while (lo2 < 255 && counts[lo2] === 0) lo2++;
    if (counts[hi1] > 0 && counts[lo2] > 0) {
      t2Norm = (0.5 * (hi1 + lo2)) / 255;
    }
    if (t2Norm < t1Norm) {
      t2Norm = t1Norm;
    }
  }

  // 5-level thresholds bisecting the 3 Otsu bands
  const q1 = t1Norm * 0.5;
  const q2 = t1Norm;
  const q3 = 0.5 * (t1Norm + t2Norm);
  const q4 = t2Norm;

  let darkCount = 0;
  let midCount = 0;
  let lightCount = 0;

  for (let i = 0; i < count; i++) {
    if (alpha[i] < alphaThreshold) continue;
    const lv = L[i];
    if (lv <= t1Norm) {
      valueMap3[i] = 0;
      darkCount++;
    } else if (lv <= t2Norm) {
      valueMap3[i] = 1;
      midCount++;
    } else {
      valueMap3[i] = 2;
      lightCount++;
    }

    if (lv <= q1) valueMap5[i] = 0;
    else if (lv <= q2) valueMap5[i] = 1;
    else if (lv <= q3) valueMap5[i] = 2;
    else if (lv <= q4) valueMap5[i] = 3;
    else valueMap5[i] = 4;
  }

  return {
    thresholds: [t1Norm, t2Norm],
    eta,
    bandAreas: {
      dark: darkCount * invValid,
      mid: midCount * invValid,
      light: lightCount * invValid,
    },
    valueMap3,
    valueMap5,
    histogram,
    validPixelCount,
  };
}

/**
 * Compute 3x3 Scharr gradients `G_L` and `G_ab`, equal-luminance contour merging
 * response map `M_merge`, and ranked normalized hotspot bounding clusters.
 */
export function analyzeContourMerging(
  field: OklabField,
  options: ValueAnalysisOptions = {},
): ContourMergeResult {
  const alphaThreshold = options.alphaThreshold ?? 0.5;
  const tauL = options.tauL ?? (options.mode === 'game' ? 0.032 : 0.045);
  const tauC = options.tauC ?? 0.035;
  const hotspotThreshold = options.hotspotThreshold ?? 0.35;
  const maxHotspots = options.maxHotspots ?? 5;

  const { width, height, L, a, b, alpha } = field;
  const count = width * height;
  const mergeMap = new Float32Array(count);

  if (width < 3 || height < 3) {
    return {
      mergeRatio: 0,
      mergePixelRatio: 0,
      mergeMap,
      chromaticEdgeWeight: 0,
      hotspots: [],
    };
  }

  const inv32 = 1 / 32;
  let sumMerge = 0;
  let sumChromaEdge = 0;
  let mergedPixels = 0;
  let validInteriorPixels = 0;

  for (let y = 1; y < height - 1; y++) {
    const rowPrev = (y - 1) * width;
    const rowCurr = y * width;
    const rowNext = (y + 1) * width;

    for (let x = 1; x < width - 1; x++) {
      const idx = rowCurr + x;
      if (alpha[idx] < alphaThreshold) continue;

      // Require opaque 3x3 neighborhood so alpha silhouettes do not trigger fake edges
      const i00 = rowPrev + x - 1;
      const i01 = rowPrev + x;
      const i02 = rowPrev + x + 1;
      const i10 = rowCurr + x - 1;
      const i12 = rowCurr + x + 1;
      const i20 = rowNext + x - 1;
      const i21 = rowNext + x;
      const i22 = rowNext + x + 1;

      if (
        alpha[i00] < alphaThreshold ||
        alpha[i01] < alphaThreshold ||
        alpha[i02] < alphaThreshold ||
        alpha[i10] < alphaThreshold ||
        alpha[i12] < alphaThreshold ||
        alpha[i20] < alphaThreshold ||
        alpha[i21] < alphaThreshold ||
        alpha[i22] < alphaThreshold
      ) {
        continue;
      }

      validInteriorPixels++;

      // 3x3 Scharr derivatives normalized by 1/32
      const gxL =
        (3 * (L[i02] - L[i00]) + 10 * (L[i12] - L[i10]) + 3 * (L[i22] - L[i20])) * inv32;
      const gyL =
        (3 * (L[i20] - L[i00]) + 10 * (L[i21] - L[i01]) + 3 * (L[i22] - L[i02])) * inv32;

      const gxa =
        (3 * (a[i02] - a[i00]) + 10 * (a[i12] - a[i10]) + 3 * (a[i22] - a[i20])) * inv32;
      const gya =
        (3 * (a[i20] - a[i00]) + 10 * (a[i21] - a[i01]) + 3 * (a[i22] - a[i02])) * inv32;

      const gxb =
        (3 * (b[i02] - b[i00]) + 10 * (b[i12] - b[i10]) + 3 * (b[i22] - b[i20])) * inv32;
      const gyb =
        (3 * (b[i20] - b[i00]) + 10 * (b[i21] - b[i01]) + 3 * (b[i22] - b[i02])) * inv32;

      const gL = Math.sqrt(gxL * gxL + gyL * gyL);
      const gAb = Math.sqrt(gxa * gxa + gya * gya + gxb * gxb + gyb * gyb);

      const chromaEdge = smoothstep(tauC, 2 * tauC, gAb);
      if (chromaEdge <= 0) continue;

      const lumSuppress = 1 - smoothstep(0.5 * tauL, tauL, gL);
      const mVal = chromaEdge * lumSuppress;

      mergeMap[idx] = mVal;
      sumChromaEdge += chromaEdge;
      sumMerge += mVal;
      if (mVal >= hotspotThreshold) {
        mergedPixels++;
      }
    }
  }

  const mergeRatio = sumChromaEdge > 1e-6 ? clamp01(sumMerge / sumChromaEdge) : 0;
  const mergePixelRatio = validInteriorPixels > 0 ? mergedPixels / validInteriorPixels : 0;

  // Extract 8-connected hotspot clusters via flat Int32Array BFS
  const visited = new Uint8Array(count);
  const queue = new Int32Array(Math.max(1, mergedPixels));
  const hotspots: ContourMergeHotspot[] = [];
  const invW = 1 / width;
  const invH = 1 / height;

  for (let y = 1; y < height - 1; y++) {
    const rowOffset = y * width;
    for (let x = 1; x < width - 1; x++) {
      const start = rowOffset + x;
      if (visited[start] || mergeMap[start] < hotspotThreshold) continue;

      let head = 0;
      let tail = 0;
      visited[start] = 1;
      queue[tail++] = start;

      let energy = 0;
      let peak = 0;
      let sumX = 0;
      let sumY = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let pixelCount = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % width;
        const cy = (cur - cx) / width;
        const mv = mergeMap[cur];

        energy += mv;
        if (mv > peak) peak = mv;
        sumX += cx * mv;
        sumY += cy * mv;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        pixelCount++;

        const nyMin = cy > 1 ? cy - 1 : 1;
        const nyMax = cy < height - 2 ? cy + 1 : height - 2;
        const nxMin = cx > 1 ? cx - 1 : 1;
        const nxMax = cx < width - 2 ? cx + 1 : width - 2;

        for (let ny = nyMin; ny <= nyMax; ny++) {
          const nRow = ny * width;
          for (let nx = nxMin; nx <= nxMax; nx++) {
            const ni = nRow + nx;
            if (!visited[ni] && mergeMap[ni] >= hotspotThreshold) {
              visited[ni] = 1;
              queue[tail++] = ni;
            }
          }
        }
      }

      hotspots.push({
        x: (sumX / energy + 0.5) * invW,
        y: (sumY / energy + 0.5) * invH,
        minX: minX * invW,
        minY: minY * invH,
        maxX: (maxX + 1) * invW,
        maxY: (maxY + 1) * invH,
        width: (maxX - minX + 1) * invW,
        height: (maxY - minY + 1) * invH,
        energy,
        peak,
        pixelCount,
      });
    }
  }

  hotspots.sort((u, v) => v.energy - u.energy);
  if (hotspots.length > maxHotspots) {
    hotspots.length = maxHotspots;
  }

  return {
    mergeRatio,
    mergePixelRatio,
    mergeMap,
    chromaticEdgeWeight: sumChromaEdge,
    hotspots,
  };
}

/**
 * Convenience entry point running both 3-level Multi-Otsu value grouping and
 * Scharr equal-luminance contour merging analysis.
 */
export function analyzeValueAndContours(
  field: OklabField,
  options: ValueAnalysisOptions = {},
): ValueAnalysisResult {
  const grouping = analyzeValueGrouping(field, options);
  const contours = analyzeContourMerging(field, options);
  return {
    ...grouping,
    ...contours,
  };
}
