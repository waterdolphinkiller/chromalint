/**
 * @module shadows
 * Tile/region-based shadow hue-shift analysis (`rho_h`), dead-black shadow detection,
 * muddy shadow pixel detection, and Game Art global lighting coherence (`R_coh`).
 */

import {
  type OklabField,
  angleDiffDeg,
  clamp01,
  getRelativeChroma,
  wrapAngleDeg,
} from './oklab.js';

export interface ShadowTileMetric {
  /** Region/tile identifier. */
  id: number;
  /** Normalized center X in `[0, 1]`. */
  x: number;
  /** Normalized center Y in `[0, 1]`. */
  y: number;
  /** Mean luminance of top-25% lit pixels. */
  lHi: number;
  /** Mean luminance of bottom-25% shadow pixels. */
  lLo: number;
  /** Luminance span `lHi - lLo`. */
  deltaL: number;
  /** Signed hue shift from highlight to shadow in `(-180, 180]` degrees. */
  deltaH: number;
  /** Hue-shift rate `|deltaH| / deltaL` in degrees per unit L. */
  rhoH: number;
  /** Shadow chroma drop ratio `max(0, (C_hi - C_lo) / C_hi)` in `[0, 1]`. */
  chromaDropRatio: number;
  /** Chromaticity shift vector `(a_lo - a_hi, b_lo - b_hi)`. */
  shiftVector: { da: number; db: number };
}

export interface ShadowAnalysisOptions {
  /** Minimum alpha for valid pixels (default `0.5`). */
  alphaThreshold?: number;
  /** Square tile size in pixels when `regionMask` is not provided (default `32`). */
  tileSize?: number;
  /** Optional integer region ID mask (`> 0` = region ID, `<= 0` = ignore). */
  regionMask?: Int32Array;
  /** Minimum luminance contrast `L_hi - L_lo` for a tile to qualify (default `0.12`). */
  minDeltaL?: number;
  /** Minimum valid pixels inside a tile/region to evaluate (default `16`). */
  minTilePixels?: number;
}

export interface ShadowAnalysisResult {
  /** Average hue-shift rate `rho_h` (deg / unit L) across active chromatic tiles. */
  avgRhoH: number;
  /** Average shadow chroma drop ratio in `[0, 1]` across active chromatic tiles. */
  avgChromaDropRatio: number;
  /** True when `avgRhoH < 18 deg/L` AND `avgChromaDropRatio > 0.45`. */
  isMonotonousShadow: boolean;
  /** Fraction of shadow pixels (`L <= 0.45`) falling in the muddy yellow-olive zone. */
  muddyRatio: number;
  /** Fraction of all valid pixels falling in the muddy shadow zone. */
  muddyTotalRatio: number;
  /** True when `muddyRatio > 0.14`. */
  hasMuddyShadows: boolean;
  /** Binary per-pixel muddy shadow mask (`1 = muddy shadow, 0 = clean`). */
  muddyMap: Uint8Array;
  /** Global lighting coherence `R_coh = ||sum v_k|| / sum ||v_k||` in `[0, 1]`. */
  lightingCoherence: number;
  /** Mean chromatic shift vector `v = (a_lo - a_hi, b_lo - b_hi)` across active tiles. */
  dominantShiftVector: { da: number; db: number };
  /** Direction of `dominantShiftVector` in OKLab `(a, b)` degrees `[0, 360)`. */
  dominantShiftHueDeg: number;
  /** Per-tile metrics for all tiles meeting `deltaL > minDeltaL`. */
  activeTiles: ShadowTileMetric[];
}

const RAD_TO_DEG = 180 / Math.PI;

/**
 * Analyze shadow hue-shift (`rho_h`), dead-black monotony, olive/brown shadow
 * muddiness, and Game Art global shadow lighting coherence (`R_coh`).
 */
export function analyzeShadows(
  field: OklabField,
  options: ShadowAnalysisOptions = {},
): ShadowAnalysisResult {
  const { width, height, L, a, b, C, h, alpha } = field;
  const count = width * height;

  const alphaThreshold = options.alphaThreshold ?? 0.5;
  const tileSize = Math.max(4, options.tileSize ?? 32);
  const minDeltaL = options.minDeltaL ?? 0.12;
  const minTilePixels = Math.max(4, options.minTilePixels ?? 16);
  const regionMask = options.regionMask;

  // Step 1: Muddy shadow pixel detection across all valid pixels
  // Muddy zone: L in [0.18, 0.45], h in [65, 125], C_rel in [0.22, 0.55]
  const muddyMap = new Uint8Array(count);
  let validPixelCount = 0;
  let shadowPixelCount = 0;
  let muddyPixelCount = 0;

  for (let i = 0; i < count; i++) {
    if (alpha[i] < alphaThreshold) continue;
    validPixelCount++;
    const lv = L[i];
    if (lv <= 0.45) {
      shadowPixelCount++;
      if (lv >= 0.18) {
        const hv = h[i];
        if (hv >= 65 && hv <= 125) {
          const cRel = getRelativeChroma(lv, C[i], hv);
          if (cRel >= 0.22 && cRel <= 0.55) {
            muddyMap[i] = 1;
            muddyPixelCount++;
          }
        }
      }
    }
  }

  const minShadowPixels = Math.max(1, validPixelCount * 0.01);
  const muddyRatio =
    shadowPixelCount >= minShadowPixels ? muddyPixelCount / shadowPixelCount : 0;
  const muddyTotalRatio = validPixelCount > 0 ? muddyPixelCount / validPixelCount : 0;
  const hasMuddyShadows = muddyRatio > 0.14;

  // Step 2: Partition into tiles or explicit regions
  const activeTiles: ShadowTileMetric[] = [];
  const invW = 1 / Math.max(1, width);
  const invH = 1 / Math.max(1, height);

  const evaluateIndices = (id: number, indices: number[], cx: number, cy: number) => {
    const n = indices.length;
    if (n < minTilePixels) return;

    indices.sort((i1, i2) => L[i1] - L[i2]);
    const qCount = Math.max(1, Math.floor(n * 0.25));

    let loL = 0, loA = 0, loB = 0;
    for (let i = 0; i < qCount; i++) {
      const idx = indices[i];
      loL += L[idx];
      loA += a[idx];
      loB += b[idx];
    }
    loL /= qCount;
    loA /= qCount;
    loB /= qCount;

    let hiL = 0, hiA = 0, hiB = 0;
    for (let i = n - qCount; i < n; i++) {
      const idx = indices[i];
      hiL += L[idx];
      hiA += a[idx];
      hiB += b[idx];
    }
    hiL /= qCount;
    hiA /= qCount;
    hiB /= qCount;

    const deltaL = hiL - loL;
    if (deltaL <= minDeltaL) return;

    const cLo = Math.sqrt(loA * loA + loB * loB);
    const cHi = Math.sqrt(hiA * hiA + hiB * hiB);

    // Guard against undefined hue noise when either highlight or shadow is pure neutral
    let deltaH = 0;
    if (cHi >= 0.005 && cLo >= 0.005) {
      const hLo = wrapAngleDeg(Math.atan2(loB, loA) * RAD_TO_DEG);
      const hHi = wrapAngleDeg(Math.atan2(hiB, hiA) * RAD_TO_DEG);
      deltaH = angleDiffDeg(hHi, hLo);
    }

    const rhoH = Math.abs(deltaH) / deltaL;
    const chromaDropRatio = cHi > 1e-4 ? clamp01((cHi - cLo) / cHi) : 0;

    activeTiles.push({
      id,
      x: cx * invW,
      y: cy * invH,
      lHi: hiL,
      lLo: loL,
      deltaL,
      deltaH,
      rhoH,
      chromaDropRatio,
      shiftVector: { da: loA - hiA, db: loB - hiB },
    });
  };

  if (regionMask) {
    const regionBuckets = new Map<number, { indices: number[]; sumX: number; sumY: number }>();
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        if (alpha[idx] < alphaThreshold) continue;
        const rid = regionMask[idx];
        if (rid <= 0) continue;
        let bucket = regionBuckets.get(rid);
        if (!bucket) {
          bucket = { indices: [], sumX: 0, sumY: 0 };
          regionBuckets.set(rid, bucket);
        }
        bucket.indices.push(idx);
        bucket.sumX += x;
        bucket.sumY += y;
      }
    }
    for (const [rid, bucket] of regionBuckets) {
      const n = bucket.indices.length;
      if (n >= minTilePixels) {
        evaluateIndices(rid, bucket.indices, bucket.sumX / n + 0.5, bucket.sumY / n + 0.5);
      }
    }
  } else {
    let tileId = 0;
    const tileIndices: number[] = [];
    for (let ty = 0; ty < height; ty += tileSize) {
      const yEnd = Math.min(height, ty + tileSize);
      for (let tx = 0; tx < width; tx += tileSize) {
        const xEnd = Math.min(width, tx + tileSize);
        tileIndices.length = 0;
        for (let y = ty; y < yEnd; y++) {
          const row = y * width;
          for (let x = tx; x < xEnd; x++) {
            const idx = row + x;
            if (alpha[idx] >= alphaThreshold) {
              tileIndices.push(idx);
            }
          }
        }
        if (tileIndices.length >= minTilePixels) {
          evaluateIndices(tileId, tileIndices, 0.5 * (tx + xEnd), 0.5 * (ty + yEnd));
        }
        tileId++;
      }
    }
  }

  // Step 3: Aggregate shadow hue-shift, chroma drop, and lighting coherence R_coh
  let sumRhoH = 0;
  let sumDrop = 0;
  let chromaticTiles = 0;

  let sumDa = 0;
  let sumDb = 0;
  let sumVecMag = 0;
  let coherenceTiles = 0;

  for (let i = 0; i < activeTiles.length; i++) {
    const t = activeTiles[i];
    const { da, db } = t.shiftVector;
    const mag = Math.sqrt(da * da + db * db);

    // Include tile in hue-shift/chroma-drop stats if highlight or shadow carries chroma
    if (mag > 1e-4 || t.rhoH > 0 || t.chromaDropRatio > 0) {
      sumRhoH += t.rhoH;
      sumDrop += t.chromaDropRatio;
      chromaticTiles++;
    }

    if (mag > 1e-4) {
      sumDa += da;
      sumDb += db;
      sumVecMag += mag;
      coherenceTiles++;
    }
  }

  const avgRhoH = chromaticTiles > 0 ? sumRhoH / chromaticTiles : 0;
  const avgChromaDropRatio = chromaticTiles > 0 ? sumDrop / chromaticTiles : 0;
  const isMonotonousShadow =
    chromaticTiles > 0 && avgRhoH < 18 && avgChromaDropRatio > 0.45;

  const resultMag = Math.sqrt(sumDa * sumDa + sumDb * sumDb);
  const lightingCoherence =
    sumVecMag > 1e-6 ? clamp01(resultMag / sumVecMag) : 1;

  const dominantShiftVector =
    coherenceTiles > 0
      ? { da: sumDa / coherenceTiles, db: sumDb / coherenceTiles }
      : { da: 0, db: 0 };

  const dominantShiftHueDeg =
    resultMag > 1e-6
      ? wrapAngleDeg(Math.atan2(sumDb, sumDa) * RAD_TO_DEG)
      : 0;

  return {
    avgRhoH,
    avgChromaDropRatio,
    isMonotonousShadow,
    muddyRatio,
    muddyTotalRatio,
    hasMuddyShadows,
    muddyMap,
    lightingCoherence,
    dominantShiftVector,
    dominantShiftHueDeg,
    activeTiles,
  };
}
