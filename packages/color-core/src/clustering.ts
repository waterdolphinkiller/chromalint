/**
 * @module clustering
 * Background-removed 60-30-10 color balance analysis via 3-tier foreground masking,
 * fast 16^3 OKLab voxel quantization, chroma-weighted K-means++, perceptual cluster
 * merging, and true unweighted pixel area recomputation.
 */

import {
  type Oklab,
  type OklabField,
  type Oklch,
  type Rgb,
  deltaEOK,
  getRelativeChroma,
  oklabToOklch,
  oklabToSrgb,
} from './oklab.js';

export interface ColorCluster {
  /** Cluster centroid in OKLab. */
  oklab: Oklab;
  /** Cluster centroid in OKLCH. */
  oklch: Oklch;
  /** Cluster centroid in sRGB `[0, 1]`. */
  srgb: Rgb;
  /** Hex string `#rrggbb`. */
  hex: string;
  /** True unweighted foreground pixel area percentage in `[0, 1]`. */
  percentage: number;
  /** Exact unweighted foreground pixel count assigned to this cluster. */
  pixelCount: number;
}

export interface ClusteringOptions {
  /** Mode preset: `'character'` enables border background flood-fill by default. */
  mode?: 'character' | 'game';
  /** Optional explicit foreground mask (`non-zero = foreground`). Overrides alpha/border removal. */
  mask?: Uint8Array;
  /** Alpha threshold for foreground pixels when `mask` is omitted (default `0.5`). */
  alphaThreshold?: number;
  /** Enable 8px border Gaussian model + border flood-fill (default `true` in `'character'` mode). */
  removeBorderBackground?: boolean;
  /** Width in pixels of border strip sampled for background Gaussian model (default `8`). */
  borderWidth?: number;
  /** Mahalanobis distance threshold for border background flood-fill (default `2.8`). */
  bgMahalanobisThreshold?: number;
  /** Initial number of K-means++ centroids before perceptual merging (default `6`). */
  k?: number;
  /** Perceptual OKLab distance threshold below which clusters are merged (default `0.045`). */
  mergeDeltaE?: number;
  /** Deterministic PRNG seed for reproducible K-means++ initialization (default `0xC01051`). */
  seed?: number;
}

export interface ClusteringResult {
  /** Clusters sorted descending by true unweighted pixel area percentage. */
  clusters: ColorCluster[];
  /** Total variation deviation `D_603010 = 0.5 * (|p1-0.60| + |p2-0.30| + |p3-0.10|)`. */
  deviation603010: number;
  /** Top-2 dominance gap `|p1 - p2|`. */
  top2DominanceGap: number;
  /** Number of foreground pixels included in final area statistics. */
  foregroundPixelCount: number;
  /** Number of opaque pixels removed by border flood-fill background removal. */
  backgroundRemovedCount: number;
  /** Resolved binary foreground mask (`1 = foreground, 0 = background`). */
  foregroundMask: Uint8Array;
}

/** Fast deterministic Mulberry32 PRNG. */
function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rgbToHex(rgb: Rgb): string {
  const r = Math.round(rgb.r * 255).toString(16).padStart(2, '0');
  const g = Math.round(rgb.g * 255).toString(16).padStart(2, '0');
  const b = Math.round(rgb.b * 255).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

/** Invert a 3x3 symmetric positive-definite matrix; returns null if ill-conditioned. */
function invertSymmetric3x3(
  c00: number,
  c01: number,
  c02: number,
  c11: number,
  c12: number,
  c22: number,
): [number, number, number, number, number, number] | null {
  const a00 = c11 * c22 - c12 * c12;
  const a01 = -(c01 * c22 - c12 * c02);
  const a02 = c01 * c12 - c11 * c02;
  const a11 = c00 * c22 - c02 * c02;
  const a12 = -(c00 * c12 - c01 * c02);
  const a22 = c00 * c11 - c01 * c01;

  const det = c00 * a00 + c01 * a01 + c02 * a02;
  if (Math.abs(det) < 1e-18) return null;
  const invDet = 1 / det;
  return [
    a00 * invDet,
    a01 * invDet,
    a02 * invDet,
    a11 * invDet,
    a12 * invDet,
    a22 * invDet,
  ];
}

/**
 * Resolve foreground mask using 3-tier strategy:
 * (a) Explicit mask or alpha channel cutout,
 * (b) Optional 8px border Gaussian model `(mu_bg, cov_bg)` + 4-connected border flood-fill.
 */
function buildForegroundMask(
  field: OklabField,
  options: ClusteringOptions,
): { mask: Uint8Array; foregroundCount: number; bgRemovedCount: number } {
  const { width, height, L, a, b, alpha } = field;
  const count = width * height;
  const mask = new Uint8Array(count);

  if (options.mask) {
    let fgCount = 0;
    for (let i = 0; i < count; i++) {
      if (options.mask[i] !== 0) {
        mask[i] = 1;
        fgCount++;
      }
    }
    return { mask, foregroundCount: fgCount, bgRemovedCount: 0 };
  }

  const alphaThreshold = options.alphaThreshold ?? 0.5;
  let opaqueCount = 0;
  for (let i = 0; i < count; i++) {
    if (alpha[i] >= alphaThreshold) {
      mask[i] = 1;
      opaqueCount++;
    }
  }

  const shouldRemoveBorder =
    options.removeBorderBackground ?? (options.mode ?? 'character') === 'character';
  if (!shouldRemoveBorder || opaqueCount === 0 || width < 4 || height < 4) {
    return { mask, foregroundCount: opaqueCount, bgRemovedCount: 0 };
  }

  // Check if border is already predominantly transparent (existing alpha cutout)
  const bw = Math.max(1, Math.min(options.borderWidth ?? 8, Math.floor(Math.min(width, height) / 4)));
  let borderTotal = 0;
  let borderOpaque = 0;
  let sumL = 0;
  let sumA = 0;
  let sumB = 0;

  for (let y = 0; y < height; y++) {
    const isRowBorder = y < bw || y >= height - bw;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (!isRowBorder && x >= bw && x < width - bw) {
        x = width - bw - 1;
        continue;
      }
      borderTotal++;
      const idx = row + x;
      if (mask[idx]) {
        borderOpaque++;
        sumL += L[idx];
        sumA += a[idx];
        sumB += b[idx];
      }
    }
  }

  // If >15% of the border is already transparent, respect the existing alpha cutout
  if (borderTotal === 0 || borderOpaque / borderTotal < 0.85) {
    return { mask, foregroundCount: opaqueCount, bgRemovedCount: 0 };
  }

  const muL = sumL / borderOpaque;
  const muA = sumA / borderOpaque;
  const muB = sumB / borderOpaque;

  // Compute 3x3 border covariance matrix
  let c00 = 0, c01 = 0, c02 = 0, c11 = 0, c12 = 0, c22 = 0;
  for (let y = 0; y < height; y++) {
    const isRowBorder = y < bw || y >= height - bw;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (!isRowBorder && x >= bw && x < width - bw) {
        x = width - bw - 1;
        continue;
      }
      const idx = row + x;
      if (!mask[idx]) continue;
      const dL = L[idx] - muL;
      const da = a[idx] - muA;
      const db = b[idx] - muB;
      c00 += dL * dL;
      c01 += dL * da;
      c02 += dL * db;
      c11 += da * da;
      c12 += da * db;
      c22 += db * db;
    }
  }

  const invN = 1 / Math.max(1, borderOpaque);
  const reg = 2e-4; // Tikhonov regularization for solid backdrops
  c00 = c00 * invN + reg;
  c01 = c01 * invN;
  c02 = c02 * invN;
  c11 = c11 * invN + reg;
  c12 = c12 * invN;
  c22 = c22 * invN + reg;

  const invCov = invertSymmetric3x3(c00, c01, c02, c11, c12, c22);
  if (!invCov) {
    return { mask, foregroundCount: opaqueCount, bgRemovedCount: 0 };
  }

  const [i00, i01, i02, i11, i12, i22] = invCov;
  const mThreshSq = (options.bgMahalanobisThreshold ?? 2.8) ** 2;
  const euclidThreshSq = 0.045 * 0.045;

  const isBgColor = (idx: number): boolean => {
    const dL = L[idx] - muL;
    const da = a[idx] - muA;
    const db = b[idx] - muB;
    const eSq = dL * dL + da * da + db * db;
    if (eSq <= euclidThreshSq) return true;
    const mSq =
      dL * (i00 * dL + i01 * da + i02 * db) +
      da * (i01 * dL + i11 * da + i12 * db) +
      db * (i02 * dL + i12 * da + i22 * db);
    return mSq <= mThreshSq;
  };

  // Verify border coherence (avoid stripping borders of full-bleed heterogeneous scenes)
  let edgePixels = 0;
  let edgeMatches = 0;
  const seeds: number[] = [];
  const visited = new Uint8Array(count);

  const trySeed = (idx: number) => {
    if (!mask[idx] || visited[idx]) return;
    edgePixels++;
    if (isBgColor(idx)) {
      edgeMatches++;
      visited[idx] = 1;
      seeds.push(idx);
    }
  };

  for (let x = 0; x < width; x++) {
    trySeed(x);
    trySeed((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    trySeed(y * width);
    trySeed(y * width + (width - 1));
  }

  if (edgePixels === 0 || edgeMatches / edgePixels < 0.4) {
    return { mask, foregroundCount: opaqueCount, bgRemovedCount: 0 };
  }

  // 4-connected BFS flood-fill from matching outer-edge seeds
  const queue = new Int32Array(count);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < seeds.length; i++) {
    queue[tail++] = seeds[i];
  }

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % width;
    const cy = (cur - cx) / width;

    if (cx > 0) {
      const ni = cur - 1;
      if (mask[ni] && !visited[ni] && isBgColor(ni)) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (cx < width - 1) {
      const ni = cur + 1;
      if (mask[ni] && !visited[ni] && isBgColor(ni)) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (cy > 0) {
      const ni = cur - width;
      if (mask[ni] && !visited[ni] && isBgColor(ni)) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (cy < height - 1) {
      const ni = cur + width;
      if (mask[ni] && !visited[ni] && isBgColor(ni)) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
  }

  // Safety guard: never wipe out >95% of the image
  if (tail / opaqueCount > 0.95) {
    return { mask, foregroundCount: opaqueCount, bgRemovedCount: 0 };
  }

  for (let i = 0; i < tail; i++) {
    mask[queue[i]] = 0;
  }

  return {
    mask,
    foregroundCount: opaqueCount - tail,
    bgRemovedCount: tail,
  };
}

/**
 * Extract dominant color clusters with background removal, 16^3 OKLab voxel
 * quantization, chroma-weighted K-means++, perceptual cluster merging, and
 * true unweighted pixel area percentages for 60-30-10 balance scoring.
 */
export function analyzeColorBalance(
  field: OklabField,
  options: ClusteringOptions = {},
): ClusteringResult {
  const { width, height, L, a, b } = field;
  const count = width * height;
  const kTarget = Math.max(1, options.k ?? 6);
  const mergeDeltaE = options.mergeDeltaE ?? 0.045;
  const seed = options.seed ?? 0xc01051;

  const { mask, foregroundCount, bgRemovedCount } = buildForegroundMask(field, options);

  if (foregroundCount === 0) {
    return {
      clusters: [],
      deviation603010: 0.5,
      top2DominanceGap: 0,
      foregroundPixelCount: 0,
      backgroundRemovedCount: bgRemovedCount,
      foregroundMask: mask,
    };
  }

  // Step 1: Fast 16^3 OKLab voxel quantization (4096 bins)
  const VOXELS = 4096;
  const voxCount = new Int32Array(VOXELS);
  const voxSumL = new Float64Array(VOXELS);
  const voxSumA = new Float64Array(VOXELS);
  const voxSumB = new Float64Array(VOXELS);

  for (let i = 0; i < count; i++) {
    if (!mask[i]) continue;
    const lv = L[i];
    const av = a[i];
    const bv = b[i];

    const biL = Math.min(15, Math.max(0, Math.floor(lv * 16)));
    const biA = Math.min(15, Math.max(0, Math.floor(((av + 0.4) / 0.8) * 16)));
    const biB = Math.min(15, Math.max(0, Math.floor(((bv + 0.4) / 0.8) * 16)));
    const vid = (biL << 8) | (biA << 4) | biB;

    voxCount[vid]++;
    voxSumL[vid] += lv;
    voxSumA[vid] += av;
    voxSumB[vid] += bv;
  }

  // Compact active voxels into flat typed arrays
  let activeVoxels = 0;
  for (let v = 0; v < VOXELS; v++) {
    if (voxCount[v] > 0) activeVoxels++;
  }

  const vL = new Float32Array(activeVoxels);
  const vA = new Float32Array(activeVoxels);
  const vB = new Float32Array(activeVoxels);
  const vW = new Float64Array(activeVoxels);
  const vN = new Int32Array(activeVoxels);

  for (let v = 0, idx = 0; v < VOXELS; v++) {
    const n = voxCount[v];
    if (n === 0) continue;
    const invN = 1 / n;
    const mL = voxSumL[v] * invN;
    const mA = voxSumA[v] * invN;
    const mB = voxSumB[v] * invN;
    const c = Math.sqrt(mA * mA + mB * mB);
    let h = c < 1e-7 ? 0 : Math.atan2(mB, mA) * (180 / Math.PI);
    if (h < 0) h += 360;
    const cRel = getRelativeChroma(mL, c, h);

    vL[idx] = mL;
    vA[idx] = mA;
    vB[idx] = mB;
    vN[idx] = n;
    // Chroma-weighted K-means++ voxel weight: w_i = n_i * (1 + 1.2 * C_rel^2)
    vW[idx] = n * (1 + 1.2 * cRel * cRel);
    idx++;
  }

  const k = Math.min(kTarget, activeVoxels);
  const rand = createMulberry32(seed);

  // Step 2: Chroma-weighted K-means++ initialization
  const cL = new Float64Array(k);
  const cA = new Float64Array(k);
  const cB = new Float64Array(k);

  // Pick first centroid weighted by vW
  let totalW = 0;
  for (let i = 0; i < activeVoxels; i++) totalW += vW[i];
  let rTarget = rand() * totalW;
  let firstIdx = 0;
  for (let i = 0; i < activeVoxels; i++) {
    rTarget -= vW[i];
    if (rTarget <= 0) {
      firstIdx = i;
      break;
    }
  }
  cL[0] = vL[firstIdx];
  cA[0] = vA[firstIdx];
  cB[0] = vB[firstIdx];

  const minDistSq = new Float64Array(activeVoxels);
  minDistSq.fill(Infinity);

  for (let cIdx = 1; cIdx < k; cIdx++) {
    const prevL = cL[cIdx - 1];
    const prevA = cA[cIdx - 1];
    const prevB = cB[cIdx - 1];
    let sumWeightedD2 = 0;

    for (let i = 0; i < activeVoxels; i++) {
      const dL = vL[i] - prevL;
      const dA = vA[i] - prevA;
      const dB = vB[i] - prevB;
      const d2 = dL * dL + dA * dA + dB * dB;
      if (d2 < minDistSq[i]) minDistSq[i] = d2;
      sumWeightedD2 += vW[i] * minDistSq[i];
    }

    let chosen = cIdx % activeVoxels;
    if (sumWeightedD2 > 1e-12) {
      let pick = rand() * sumWeightedD2;
      for (let i = 0; i < activeVoxels; i++) {
        pick -= vW[i] * minDistSq[i];
        if (pick <= 0) {
          chosen = i;
          break;
        }
      }
    }
    cL[cIdx] = vL[chosen];
    cA[cIdx] = vA[chosen];
    cB[cIdx] = vB[chosen];
  }

  // Step 3: Weighted Lloyd iterations on voxels
  const assign = new Int32Array(activeVoxels);
  const accL = new Float64Array(k);
  const accA = new Float64Array(k);
  const accB = new Float64Array(k);
  const accW = new Float64Array(k);

  for (let iter = 0; iter < 30; iter++) {
    accL.fill(0);
    accA.fill(0);
    accB.fill(0);
    accW.fill(0);

    for (let i = 0; i < activeVoxels; i++) {
      let bestC = 0;
      let bestD2 = Infinity;
      const lv = vL[i];
      const av = vA[i];
      const bv = vB[i];
      for (let cIdx = 0; cIdx < k; cIdx++) {
        const dL = lv - cL[cIdx];
        const dA = av - cA[cIdx];
        const dB = bv - cB[cIdx];
        const d2 = dL * dL + dA * dA + dB * dB;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestC = cIdx;
        }
      }
      assign[i] = bestC;
      const w = vW[i];
      accL[bestC] += lv * w;
      accA[bestC] += av * w;
      accB[bestC] += bv * w;
      accW[bestC] += w;
    }

    let maxShiftSq = 0;
    for (let cIdx = 0; cIdx < k; cIdx++) {
      if (accW[cIdx] <= 0) continue;
      const nL = accL[cIdx] / accW[cIdx];
      const nA = accA[cIdx] / accW[cIdx];
      const nB = accB[cIdx] / accW[cIdx];
      const shiftSq =
        (nL - cL[cIdx]) ** 2 + (nA - cA[cIdx]) ** 2 + (nB - cB[cIdx]) ** 2;
      if (shiftSq > maxShiftSq) maxShiftSq = shiftSq;
      cL[cIdx] = nL;
      cA[cIdx] = nA;
      cB[cIdx] = nB;
    }

    if (maxShiftSq < 1e-10) break;
  }

  // Step 4: Collect non-empty raw clusters and merge pairs with deltaEOK < mergeDeltaE
  const rawCounts = new Int32Array(k);
  for (let i = 0; i < activeVoxels; i++) {
    rawCounts[assign[i]] += vN[i];
  }

  interface RawCluster {
    L: number;
    a: number;
    b: number;
    count: number;
  }
  const merged: RawCluster[] = [];
  for (let cIdx = 0; cIdx < k; cIdx++) {
    if (rawCounts[cIdx] > 0) {
      merged.push({ L: cL[cIdx], a: cA[cIdx], b: cB[cIdx], count: rawCounts[cIdx] });
    }
  }

  while (merged.length > 1) {
    let bestI = -1;
    let bestJ = -1;
    let bestD = mergeDeltaE;
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const d = deltaEOK(merged[i], merged[j]);
        if (d < bestD) {
          bestD = d;
          bestI = i;
          bestJ = j;
        }
      }
    }
    if (bestI < 0) break;
    const u = merged[bestI];
    const v = merged[bestJ];
    const total = u.count + v.count;
    u.L = (u.L * u.count + v.L * v.count) / total;
    u.a = (u.a * u.count + v.a * v.count) / total;
    u.b = (u.b * u.count + v.b * v.count) / total;
    u.count = total;
    merged.splice(bestJ, 1);
  }

  // Step 5: Recompute TRUE unweighted pixel area percentages over all foreground pixels
  const mCount = merged.length;
  const fL = new Float64Array(mCount);
  const fA = new Float64Array(mCount);
  const fB = new Float64Array(mCount);
  const trueSumL = new Float64Array(mCount);
  const trueSumA = new Float64Array(mCount);
  const trueSumB = new Float64Array(mCount);
  const truePix = new Int32Array(mCount);

  for (let cIdx = 0; cIdx < mCount; cIdx++) {
    fL[cIdx] = merged[cIdx].L;
    fA[cIdx] = merged[cIdx].a;
    fB[cIdx] = merged[cIdx].b;
  }

  for (let i = 0; i < count; i++) {
    if (!mask[i]) continue;
    const lv = L[i];
    const av = a[i];
    const bv = b[i];
    let bestC = 0;
    let bestD2 = Infinity;
    for (let cIdx = 0; cIdx < mCount; cIdx++) {
      const dL = lv - fL[cIdx];
      const dA = av - fA[cIdx];
      const dB = bv - fB[cIdx];
      const d2 = dL * dL + dA * dA + dB * dB;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestC = cIdx;
      }
    }
    trueSumL[bestC] += lv;
    trueSumA[bestC] += av;
    trueSumB[bestC] += bv;
    truePix[bestC]++;
  }

  const clusters: ColorCluster[] = [];
  const invFg = 1 / foregroundCount;

  for (let cIdx = 0; cIdx < mCount; cIdx++) {
    const px = truePix[cIdx];
    if (px === 0) continue;
    const invPx = 1 / px;
    const oklab: Oklab = {
      L: trueSumL[cIdx] * invPx,
      a: trueSumA[cIdx] * invPx,
      b: trueSumB[cIdx] * invPx,
    };
    const oklch = oklabToOklch(oklab.L, oklab.a, oklab.b);
    const srgb = oklabToSrgb(oklab.L, oklab.a, oklab.b, true);
    clusters.push({
      oklab,
      oklch,
      srgb,
      hex: rgbToHex(srgb),
      percentage: px * invFg,
      pixelCount: px,
    });
  }

  clusters.sort((u, v) => v.percentage - u.percentage);

  const p1 = clusters[0]?.percentage ?? 0;
  const p2 = clusters[1]?.percentage ?? 0;
  const p3 = clusters[2]?.percentage ?? 0;

  const deviation603010 =
    0.5 * (Math.abs(p1 - 0.6) + Math.abs(p2 - 0.3) + Math.abs(p3 - 0.1));
  const top2DominanceGap = Math.abs(p1 - p2);

  return {
    clusters,
    deviation603010,
    top2DominanceGap,
    foregroundPixelCount: foregroundCount,
    backgroundRemovedCount: bgRemovedCount,
    foregroundMask: mask,
  };
}
