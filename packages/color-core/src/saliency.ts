/**
 * @module saliency
 * Multi-scale chroma saliency via separable Difference-of-Gaussians on relative
 * chroma `C_rel`, connected-component focal peak extraction, and Focus Competition
 * Index (normalized Shannon entropy).
 */

import { type OklabField, clamp01, getRelativeChroma } from './oklab.js';

export interface SaliencyHotspot {
  /** Normalized centroid X in `[0, 1]`. */
  x: number;
  /** Normalized centroid Y in `[0, 1]`. */
  y: number;
  /** Integrated saliency energy `sum(S(x,y))` across the peak component. */
  energy: number;
  /** Maximum saliency value inside the component. */
  peakValue: number;
  /** Number of pixels in the component. */
  pixelCount: number;
  /** Normalized bounding box in `[0, 1]`. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SaliencyOptions {
  /** Minimum alpha for valid pixels (default `0.5`). */
  alphaThreshold?: number;
  /** Fine Gaussian blur sigma (default scales with image size: `max(1.2, min(w,h) * 0.015)`). */
  sigma1?: number;
  /** Coarse Gaussian blur sigma (default `sigma1 * 3.5`). */
  sigma2?: number;
  /** Saliency threshold for focal peak components (default `0.65`). */
  peakThreshold?: number;
  /** Relative chroma threshold for `highChromaRatio` (default `0.65`). */
  highChromaThreshold?: number;
  /** Minimum connected pixels for a peak to be counted (default `1`). */
  minPeakPixels?: number;
  /** Maximum number of ranked focal hotspots returned (default `10`). */
  maxHotspots?: number;
}

export interface SaliencyResult {
  /** Per-pixel chroma saliency map `S(x, y)` in `[0, 1]`. */
  saliencyMap: Float32Array;
  /** Focus Competition Index (normalized Shannon entropy across competing peaks) in `[0, 1]`. */
  fci: number;
  /** Fraction of valid pixels with `C_rel > highChromaThreshold` (default `0.65`). */
  highChromaRatio: number;
  /** Ranked focal hotspot coordinates sorted descending by energy. */
  hotspots: SaliencyHotspot[];
  /** Total number of detected saliency peak components (`S > peakThreshold`). */
  peakCount: number;
}

/** Build a normalized 1D Gaussian kernel with radius `ceil(sigma * 3)`. */
function buildGaussianKernel(sigma: number): Float32Array {
  const s = Math.max(0.25, sigma);
  const radius = Math.max(1, Math.ceil(s * 3));
  const size = radius * 2 + 1;
  const kernel = new Float32Array(size);
  const inv2s2 = 1 / (2 * s * s);
  let sum = 0;

  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp(-(i * i) * inv2s2);
    kernel[i + radius] = w;
    sum += w;
  }
  const invSum = 1 / sum;
  for (let i = 0; i < size; i++) {
    kernel[i] *= invSum;
  }
  return kernel;
}

/** Separable 2D Gaussian blur on a flat Float32Array using a reusable scratch buffer. */
function separableGaussianBlur(
  src: Float32Array,
  scratch: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  sigma: number,
): void {
  const kernel = buildGaussianKernel(sigma);
  const radius = (kernel.length - 1) >> 1;

  // Horizontal pass: src -> scratch
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        let sx = x + k;
        if (sx < 0) sx = 0;
        else if (sx >= width) sx = width - 1;
        acc += src[row + sx] * kernel[k + radius];
      }
      scratch[row + x] = acc;
    }
  }

  // Vertical pass: scratch -> dst
  for (let y = 0; y < height; y++) {
    const dstRow = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        let sy = y + k;
        if (sy < 0) sy = 0;
        else if (sy >= height) sy = height - 1;
        acc += scratch[sy * width + x] * kernel[k + radius];
      }
      dst[dstRow + x] = acc;
    }
  }
}

/**
 * Compute chroma saliency map, Focus Competition Index (`fci`), `highChromaRatio`,
 * and ranked focal hotspots.
 *
 * Formula:
 * `S(x, y) = 0.55 * C_rel^1.4 + 0.45 * max(0, G_sigma1(C_rel) - G_sigma2(C_rel))`
 */
export function analyzeSaliency(
  field: OklabField,
  options: SaliencyOptions = {},
): SaliencyResult {
  const { width, height, L, C, h, alpha } = field;
  const count = width * height;

  const alphaThreshold = options.alphaThreshold ?? 0.5;
  const minDim = Math.min(width, height);
  const sigma1 = options.sigma1 ?? Math.max(1.2, minDim * 0.015);
  const sigma2 = options.sigma2 ?? Math.max(sigma1 * 3.5, sigma1 + 2.0);
  const peakThreshold = options.peakThreshold ?? 0.65;
  const highChromaThreshold = options.highChromaThreshold ?? 0.65;
  const minPeakPixels = options.minPeakPixels ?? 1;
  const maxHotspots = options.maxHotspots ?? 10;

  const cRel = new Float32Array(count);
  let validCount = 0;
  let highChromaCount = 0;

  for (let i = 0; i < count; i++) {
    if (alpha[i] >= alphaThreshold) {
      validCount++;
      const cr = getRelativeChroma(L[i], C[i], h[i]);
      cRel[i] = cr;
      if (cr > highChromaThreshold) {
        highChromaCount++;
      }
    }
  }

  const saliencyMap = new Float32Array(count);
  if (validCount === 0) {
    return {
      saliencyMap,
      fci: 0,
      highChromaRatio: 0,
      hotspots: [],
      peakCount: 0,
    };
  }

  const scratch = new Float32Array(count);
  const blur1 = new Float32Array(count);
  const blur2 = new Float32Array(count);

  separableGaussianBlur(cRel, scratch, blur1, width, height, sigma1);
  separableGaussianBlur(cRel, scratch, blur2, width, height, sigma2);

  let peakPixelCount = 0;
  for (let i = 0; i < count; i++) {
    if (alpha[i] < alphaThreshold) continue;
    const cr = cRel[i];
    const dog = blur1[i] - blur2[i];
    const s = clamp01(0.55 * Math.pow(cr, 1.4) + 0.45 * (dog > 0 ? dog : 0));
    saliencyMap[i] = s;
    if (s > peakThreshold) {
      peakPixelCount++;
    }
  }

  // Connected-component focal peak finder (8-connected BFS)
  const visited = new Uint8Array(count);
  const queue = new Int32Array(Math.max(1, peakPixelCount));
  const allHotspots: SaliencyHotspot[] = [];
  const invW = 1 / width;
  const invH = 1 / height;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const start = row + x;
      if (visited[start] || saliencyMap[start] <= peakThreshold) continue;

      let head = 0;
      let tail = 0;
      visited[start] = 1;
      queue[tail++] = start;

      let energy = 0;
      let peakValue = 0;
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
        const sv = saliencyMap[cur];

        energy += sv;
        if (sv > peakValue) peakValue = sv;
        sumX += cx * sv;
        sumY += cy * sv;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        pixelCount++;

        const nyMin = cy > 0 ? cy - 1 : 0;
        const nyMax = cy < height - 1 ? cy + 1 : height - 1;
        const nxMin = cx > 0 ? cx - 1 : 0;
        const nxMax = cx < width - 1 ? cx + 1 : width - 1;

        for (let ny = nyMin; ny <= nyMax; ny++) {
          const nRow = ny * width;
          for (let nx = nxMin; nx <= nxMax; nx++) {
            const ni = nRow + nx;
            if (!visited[ni] && saliencyMap[ni] > peakThreshold) {
              visited[ni] = 1;
              queue[tail++] = ni;
            }
          }
        }
      }

      if (pixelCount >= minPeakPixels) {
        allHotspots.push({
          x: (sumX / energy + 0.5) * invW,
          y: (sumY / energy + 0.5) * invH,
          energy,
          peakValue,
          pixelCount,
          minX: minX * invW,
          minY: minY * invH,
          maxX: (maxX + 1) * invW,
          maxY: (maxY + 1) * invH,
        });
      }
    }
  }

  allHotspots.sort((u, v) => v.energy - u.energy);
  const peakCount = allHotspots.length;

  // Normalized Shannon entropy across competing peaks:
  // 0 for 0 or 1 clear focal point; scales monotonically toward 1 for 5+ balanced competing peaks.
  let fci = 0;
  if (peakCount >= 2) {
    let totalEnergy = 0;
    for (let i = 0; i < peakCount; i++) {
      totalEnergy += allHotspots[i].energy;
    }
    if (totalEnergy > 0) {
      let entropy = 0;
      for (let i = 0; i < peakCount; i++) {
        const p = allHotspots[i].energy / totalEnergy;
        if (p > 0) entropy -= p * Math.log(p);
      }
      const normDenom = Math.log(Math.max(peakCount, 5));
      fci = clamp01(entropy / normDenom);
    }
  }

  const hotspots =
    allHotspots.length > maxHotspots ? allHotspots.slice(0, maxHotspots) : allHotspots;

  return {
    saliencyMap,
    fci,
    highChromaRatio: highChromaCount / validCount,
    hotspots,
    peakCount,
  };
}
