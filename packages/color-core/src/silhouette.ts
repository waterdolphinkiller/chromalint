/**
 * @module silhouette
 * Game Art dual-layer foreground sprite/UI vs background silhouette separation
 * analyzer. Computes inner (`1..4px`) and outer (`4..12px`) silhouette rings,
 * luminance separation (`deltaLSilhouette`), perimeter melt ratio, worst-case CVD
 * readability (`minCvdDeltaE`), and per-segment risk pins in `< 8ms`.
 */

import { type CvdMode, deltaEOKCvd } from './cvd.js';
import { type Oklab, type OklabField, clamp01 } from './oklab.js';

export interface RgbaBufferInput {
  rgba: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export interface SpritePlacement {
  /** Top-left X coordinate of the sprite on the background canvas (pixels). */
  offsetX: number;
  /** Top-left Y coordinate of the sprite on the background canvas (pixels). */
  offsetY: number;
  /** Uniform scale factor applied to the sprite (default `1`). */
  scale?: number;
}

export type SilhouetteRiskLevel = 'safe' | 'warn' | 'danger';

export interface SilhouetteRiskPoint {
  /** Background X coordinate in pixels. */
  x: number;
  /** Background Y coordinate in pixels. */
  y: number;
  /** Normalized background X in `[0, 1]`. */
  normX: number;
  /** Normalized background Y in `[0, 1]`. */
  normY: number;
  /** Local silhouette luminance contrast `|L_in - L_out|`. */
  localDeltaL: number;
  /** Worst-case CVD Delta E OK across protanopia / deuteranopia / tritanopia. */
  minCvdDeltaE: number;
  /** Segment readability risk level for halo rendering (green/amber/red). */
  risk: SilhouetteRiskLevel;
}

export interface SilhouetteOptions {
  /** Minimum foreground alpha to belong to the sprite silhouette (default `0.1`). */
  alphaThreshold?: number;
  /** Inner silhouette ring minimum distance from edge in background pixels (default `1`). */
  innerRadiusMin?: number;
  /** Inner silhouette ring maximum distance from edge in background pixels (default `4`). */
  innerRadiusMax?: number;
  /** Outer background ring minimum distance outside edge in background pixels (default `4`). */
  outerRadiusMin?: number;
  /** Outer background ring maximum distance outside edge in background pixels (default `12`). */
  outerRadiusMax?: number;
  /** Local `|L_in - L_out|` threshold below which silhouette melts into background (default `0.08`). */
  meltDeltaLThreshold?: number;
  /** Number of angular halo risk segments emitted around the sprite perimeter (default `36`). */
  segmentCount?: number;
}

export interface SilhouetteSeparationResult {
  /** Global inner/outer ring lightness contrast `|mean(L_in) - mean(L_out)|`. */
  deltaLSilhouette: number;
  /** Mean lightness of the inner silhouette ring `R_in`. */
  meanLIn: number;
  /** Mean lightness of the outer background ring `R_out`. */
  meanLOut: number;
  /** Fraction of valid perimeter samples where `|L_in - L_out| < 0.08`. */
  meltPerimeterRatio: number;
  /** Worst-case `Delta E OK` across protanopia, deuteranopia, and tritanopia. */
  minCvdDeltaE: number;
  /** Which CVD mode produced `minCvdDeltaE`. */
  worstCvdMode: Exclude<CvdMode, 'normal' | 'tn65srgb' | 'sunlight'>;
  /** Per-segment halo risk points for rendering green/amber/red overlays. */
  riskPoints: SilhouetteRiskPoint[];
  /** Number of pixels sampled in `R_in`. */
  innerRingPixels: number;
  /** Number of pixels sampled in `R_out`. */
  outerRingPixels: number;
}

const SRGB_U8_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_U8_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

const CVD_MODES: ReadonlyArray<'protanopia' | 'deuteranopia' | 'tritanopia'> = [
  'protanopia',
  'deuteranopia',
  'tritanopia',
];

function isOklabField(input: OklabField | RgbaBufferInput): input is OklabField {
  return 'L' in input && input.L instanceof Float32Array;
}

/**
 * Fast 2-pass Chamfer (3, 4) distance transform in integer third-pixel units.
 * `maskVal === 1` marks target pixels whose distance is initialized to `0`.
 */
function chamferDistance34(
  mask: Uint8Array,
  targetVal: 0 | 1,
  w: number,
  h: number,
): Int16Array {
  const count = w * h;
  const INF = 10000;
  const dist = new Int16Array(count);

  for (let i = 0; i < count; i++) {
    dist[i] = mask[i] === targetVal ? 0 : INF;
  }

  // Forward pass (top-left -> bottom-right)
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const prevRow = row - w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x > 0) {
        const dLeft = dist[idx - 1] + 3;
        if (dLeft < d) d = dLeft;
      }
      if (y > 0) {
        const dUp = dist[prevRow + x] + 3;
        if (dUp < d) d = dUp;
        if (x > 0) {
          const dUL = dist[prevRow + x - 1] + 4;
          if (dUL < d) d = dUL;
        }
        if (x < w - 1) {
          const dUR = dist[prevRow + x + 1] + 4;
          if (dUR < d) d = dUR;
        }
      }
      dist[idx] = d;
    }
  }

  // Backward pass (bottom-right -> top-left)
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    const nextRow = row + w;
    for (let x = w - 1; x >= 0; x--) {
      const idx = row + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x < w - 1) {
        const dRight = dist[idx + 1] + 3;
        if (dRight < d) d = dRight;
      }
      if (y < h - 1) {
        const dDown = dist[nextRow + x] + 3;
        if (dDown < d) d = dDown;
        if (x > 0) {
          const dDL = dist[nextRow + x - 1] + 4;
          if (dDL < d) d = dDL;
        }
        if (x < w - 1) {
          const dDR = dist[nextRow + x + 1] + 4;
          if (dDR < d) d = dDR;
        }
      }
      dist[idx] = d;
    }
  }

  return dist;
}

/**
 * Analyze silhouette separation between a foreground sprite/UI element and a
 * background scene `OklabField` at the given placement.
 *
 * Operates strictly within the sprite's padded bounding box for `< 8ms` real-time
 * drag performance on 128x128+ sprites over 1024x576 backgrounds.
 */
export function analyzeSilhouetteSeparation(
  background: OklabField,
  foreground: OklabField | RgbaBufferInput,
  placement: SpritePlacement,
  options: SilhouetteOptions = {},
): SilhouetteSeparationResult {
  const alphaThreshold = options.alphaThreshold ?? 0.1;
  const innerMin = options.innerRadiusMin ?? 1;
  const innerMax = options.innerRadiusMax ?? 4;
  const outerMin = options.outerRadiusMin ?? 4;
  const outerMax = options.outerRadiusMax ?? 12;
  const meltThresh = options.meltDeltaLThreshold ?? 0.08;
  const segmentCount = Math.max(8, options.segmentCount ?? 36);

  const scale = placement.scale ?? 1;
  if (scale <= 0) {
    throw new RangeError('placement.scale must be positive.');
  }

  const fgW = foreground.width;
  const fgH = foreground.height;
  const projW = Math.max(1, Math.round(fgW * scale));
  const projH = Math.max(1, Math.round(fgH * scale));
  const pad = Math.ceil(outerMax) + 2;

  // Local window in background-pixel coordinates: [winX0..winX0+winW)
  const originX = Math.round(placement.offsetX);
  const originY = Math.round(placement.offsetY);
  const winX0 = originX - pad;
  const winY0 = originY - pad;
  const winW = projW + pad * 2;
  const winH = projH + pad * 2;
  const winCount = winW * winH;

  // Step 1: Project foreground alpha & OKLab onto the compact padded window
  const fgMask = new Uint8Array(winCount);
  const winL = new Float32Array(winCount);
  const winA = new Float32Array(winCount);
  const winB = new Float32Array(winCount);

  const invScale = 1 / scale;
  let fgPixelCount = 0;
  let fgCenterXSum = 0;
  let fgCenterYSum = 0;

  if (isOklabField(foreground)) {
    const { L: fL, a: fA, b: fB, alpha: fAlpha } = foreground;
    for (let py = 0; py < projH; py++) {
      const sy = Math.min(fgH - 1, Math.floor((py + 0.5) * invScale));
      const srcRow = sy * fgW;
      const dstRow = (py + pad) * winW + pad;
      for (let px = 0; px < projW; px++) {
        const sx = Math.min(fgW - 1, Math.floor((px + 0.5) * invScale));
        const sIdx = srcRow + sx;
        if (fAlpha[sIdx] > alphaThreshold) {
          const dIdx = dstRow + px;
          fgMask[dIdx] = 1;
          winL[dIdx] = fL[sIdx];
          winA[dIdx] = fA[sIdx];
          winB[dIdx] = fB[sIdx];
          fgPixelCount++;
          fgCenterXSum += px + pad;
          fgCenterYSum += py + pad;
        }
      }
    }
  } else {
    const rgba = foreground.rgba;
    const alphaU8Thresh = alphaThreshold * 255;
    for (let py = 0; py < projH; py++) {
      const sy = Math.min(fgH - 1, Math.floor((py + 0.5) * invScale));
      const srcRow = sy * fgW;
      const dstRow = (py + pad) * winW + pad;
      for (let px = 0; px < projW; px++) {
        const sx = Math.min(fgW - 1, Math.floor((px + 0.5) * invScale));
        const p = (srcRow + sx) * 4;
        if (rgba[p + 3] > alphaU8Thresh) {
          const rLin = SRGB_U8_TO_LINEAR[rgba[p]];
          const gLin = SRGB_U8_TO_LINEAR[rgba[p + 1]];
          const bLin = SRGB_U8_TO_LINEAR[rgba[p + 2]];

          const l = 0.4122214708 * rLin + 0.5363325363 * gLin + 0.0514459929 * bLin;
          const m = 0.2119034982 * rLin + 0.6806995451 * gLin + 0.1073969566 * bLin;
          const s = 0.0883024619 * rLin + 0.2817188376 * gLin + 0.6299787005 * bLin;

          const l_ = Math.cbrt(l);
          const m_ = Math.cbrt(m);
          const s_ = Math.cbrt(s);

          const dIdx = dstRow + px;
          fgMask[dIdx] = 1;
          winL[dIdx] = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
          winA[dIdx] = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
          winB[dIdx] = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;
          fgPixelCount++;
          fgCenterXSum += px + pad;
          fgCenterYSum += py + pad;
        }
      }
    }
  }

  if (fgPixelCount === 0) {
    return {
      deltaLSilhouette: 0,
      meanLIn: 0,
      meanLOut: 0,
      meltPerimeterRatio: 0,
      minCvdDeltaE: 0,
      worstCvdMode: 'deuteranopia',
      riskPoints: [],
      innerRingPixels: 0,
      outerRingPixels: 0,
    };
  }

  // Step 2: Distance transforms for inner ring R_in (1..4px) and outer ring R_out (4..12px)
  // distIn: distance of foreground pixels to nearest background pixel (targetVal = 0)
  // distOut: distance of background pixels to nearest foreground pixel (targetVal = 1)
  const distIn = chamferDistance34(fgMask, 0, winW, winH);
  const distOut = chamferDistance34(fgMask, 1, winW, winH);

  const inMin3 = Math.round(innerMin * 3);
  const inMax3 = Math.round(innerMax * 3);
  const outMin3 = Math.round(outerMin * 3);
  const outMax3 = Math.round(outerMax * 3);

  const bgW = background.width;
  const bgH = background.height;
  const bgL = background.L;
  const bgA = background.a;
  const bgB = background.b;

  let sumInL = 0, sumInA = 0, sumInB = 0, innerRingPixels = 0;
  let sumOutL = 0, sumOutA = 0, sumOutB = 0, outerRingPixels = 0;

  // Per-angular-segment accumulators around the sprite centroid
  const cx = fgCenterXSum / fgPixelCount;
  const cy = fgCenterYSum / fgPixelCount;
  const invTwoPi = segmentCount / (2 * Math.PI);

  const segInL = new Float64Array(segmentCount);
  const segInA = new Float64Array(segmentCount);
  const segInB = new Float64Array(segmentCount);
  const segInCount = new Int32Array(segmentCount);

  const segOutL = new Float64Array(segmentCount);
  const segOutA = new Float64Array(segmentCount);
  const segOutB = new Float64Array(segmentCount);
  const segOutCount = new Int32Array(segmentCount);

  const segEdgeX = new Float64Array(segmentCount);
  const segEdgeY = new Float64Array(segmentCount);
  const segEdgeCount = new Int32Array(segmentCount);

  // Local perimeter melt counter over 1px boundary samples
  let boundaryValidSamples = 0;
  let boundaryMeltingSamples = 0;

  for (let y = 1; y < winH - 1; y++) {
    const row = y * winW;
    const bgY = winY0 + y;
    const bgYValid = bgY >= 0 && bgY < bgH;
    const bgRow = bgY * bgW;

    for (let x = 1; x < winW - 1; x++) {
      const idx = row + x;
      const bgX = winX0 + x;

      if (fgMask[idx] === 1) {
        const dIn = distIn[idx];
        if (dIn >= inMin3 && dIn <= inMax3) {
          const lv = winL[idx];
          const av = winA[idx];
          const bv = winB[idx];

          sumInL += lv;
          sumInA += av;
          sumInB += bv;
          innerRingPixels++;

          let ang = Math.atan2(y - cy, x - cx);
          if (ang < 0) ang += 2 * Math.PI;
          const seg = Math.min(segmentCount - 1, Math.floor(ang * invTwoPi));
          segInL[seg] += lv;
          segInA[seg] += av;
          segInB[seg] += bv;
          segInCount[seg]++;

          // 1px silhouette boundary pixel (dIn === 3 -> 1px inside boundary)
          if (dIn === 3) {
            segEdgeX[seg] += bgX;
            segEdgeY[seg] += bgY;
            segEdgeCount[seg]++;

            // Estimate outward normal via 3x3 mask gradient pointing fg(1) -> bg(0)
            const gx =
              (fgMask[idx - winW - 1] + 2 * fgMask[idx - 1] + fgMask[idx + winW - 1]) -
              (fgMask[idx - winW + 1] + 2 * fgMask[idx + 1] + fgMask[idx + winW + 1]);
            const gy =
              (fgMask[idx - winW - 1] + 2 * fgMask[idx - winW] + fgMask[idx - winW + 1]) -
              (fgMask[idx + winW - 1] + 2 * fgMask[idx + winW] + fgMask[idx + winW + 1]);
            const nLen = Math.sqrt(gx * gx + gy * gy);
            if (nLen > 1e-4) {
              const nx = gx / nLen;
              const ny = gy / nLen;

              // Sample outer background along outward normal at 5px & 9px
              let outSum = 0;
              let outN = 0;
              for (let step = 0; step < 2; step++) {
                const distPx = step === 0 ? 5 : 9;
                const sbx = Math.round(bgX + nx * distPx);
                const sby = Math.round(bgY + ny * distPx);
                if (sbx >= 0 && sbx < bgW && sby >= 0 && sby < bgH) {
                  outSum += bgL[sby * bgW + sbx];
                  outN++;
                }
              }

              if (outN > 0) {
                // Sample inner foreground at 1px..2px inward along -normal
                const inX = Math.max(0, Math.min(winW - 1, Math.round(x - nx * 1.5)));
                const inY = Math.max(0, Math.min(winH - 1, Math.round(y - ny * 1.5)));
                const inIdx = inY * winW + inX;
                const localInL = fgMask[inIdx] === 1 ? winL[inIdx] : lv;
                const localOutL = outSum / outN;

                boundaryValidSamples++;
                if (Math.abs(localInL - localOutL) < meltThresh) {
                  boundaryMeltingSamples++;
                }
              }
            }
          }
        }
      } else if (bgYValid && bgX >= 0 && bgX < bgW) {
        const dOut = distOut[idx];
        if (dOut >= outMin3 && dOut <= outMax3) {
          const bIdx = bgRow + bgX;
          const lv = bgL[bIdx];
          const av = bgA[bIdx];
          const bv = bgB[bIdx];

          sumOutL += lv;
          sumOutA += av;
          sumOutB += bv;
          outerRingPixels++;

          let ang = Math.atan2(y - cy, x - cx);
          if (ang < 0) ang += 2 * Math.PI;
          const seg = Math.min(segmentCount - 1, Math.floor(ang * invTwoPi));
          segOutL[seg] += lv;
          segOutA[seg] += av;
          segOutB[seg] += bv;
          segOutCount[seg]++;
        }
      }
    }
  }

  const meanLIn = innerRingPixels > 0 ? sumInL / innerRingPixels : 0;
  const meanLOut = outerRingPixels > 0 ? sumOutL / outerRingPixels : 0;
  const deltaLSilhouette = Math.abs(meanLIn - meanLOut);
  const meltPerimeterRatio =
    boundaryValidSamples > 0 ? boundaryMeltingSamples / boundaryValidSamples : 0;

  // Step 3: Per-segment CVD & risk evaluation for halo rendering
  const riskPoints: SilhouetteRiskPoint[] = [];
  const cvdModeSum = [0, 0, 0];
  let validSegments = 0;
  const invBgW = 1 / Math.max(1, bgW);
  const invBgH = 1 / Math.max(1, bgH);

  for (let s = 0; s < segmentCount; s++) {
    const nIn = segInCount[s];
    const nOut = segOutCount[s];
    if (nIn === 0 || nOut === 0) continue;

    const inLab: Oklab = {
      L: segInL[s] / nIn,
      a: segInA[s] / nIn,
      b: segInB[s] / nIn,
    };
    const outLab: Oklab = {
      L: segOutL[s] / nOut,
      a: segOutA[s] / nOut,
      b: segOutB[s] / nOut,
    };

    const localDeltaL = Math.abs(inLab.L - outLab.L);
    let segMinCvd = Infinity;

    for (let m = 0; m < CVD_MODES.length; m++) {
      const dE = deltaEOKCvd(inLab, outLab, CVD_MODES[m], 1);
      cvdModeSum[m] += dE;
      if (dE < segMinCvd) segMinCvd = dE;
    }
    validSegments++;

    let risk: SilhouetteRiskLevel = 'safe';
    if (localDeltaL < meltThresh || segMinCvd < 0.08) {
      risk = 'danger';
    } else if (localDeltaL < meltThresh * 2 || segMinCvd < 0.14) {
      risk = 'warn';
    }

    const px =
      segEdgeCount[s] > 0
        ? segEdgeX[s] / segEdgeCount[s]
        : originX + projW * 0.5;
    const py =
      segEdgeCount[s] > 0
        ? segEdgeY[s] / segEdgeCount[s]
        : originY + projH * 0.5;

    riskPoints.push({
      x: px,
      y: py,
      normX: clamp01(px * invBgW),
      normY: clamp01(py * invBgH),
      localDeltaL,
      minCvdDeltaE: segMinCvd,
      risk,
    });
  }

  let minCvdDeltaE = 0;
  let worstCvdMode: 'protanopia' | 'deuteranopia' | 'tritanopia' = 'deuteranopia';

  if (validSegments > 0) {
    minCvdDeltaE = Infinity;
    for (let m = 0; m < CVD_MODES.length; m++) {
      const avgModeDeltaE = cvdModeSum[m] / validSegments;
      if (avgModeDeltaE < minCvdDeltaE) {
        minCvdDeltaE = avgModeDeltaE;
        worstCvdMode = CVD_MODES[m];
      }
    }
  } else if (innerRingPixels > 0 && outerRingPixels > 0) {
    const globalIn: Oklab = {
      L: meanLIn,
      a: sumInA / innerRingPixels,
      b: sumInB / innerRingPixels,
    };
    const globalOut: Oklab = {
      L: meanLOut,
      a: sumOutA / outerRingPixels,
      b: sumOutB / outerRingPixels,
    };
    minCvdDeltaE = Infinity;
    for (let m = 0; m < CVD_MODES.length; m++) {
      const dE = deltaEOKCvd(globalIn, globalOut, CVD_MODES[m], 1);
      if (dE < minCvdDeltaE) {
        minCvdDeltaE = dE;
        worstCvdMode = CVD_MODES[m];
      }
    }
  }

  return {
    deltaLSilhouette,
    meanLIn,
    meanLOut,
    meltPerimeterRatio,
    minCvdDeltaE,
    worstCvdMode,
    riskPoints,
    innerRingPixels,
    outerRingPixels,
  };
}
