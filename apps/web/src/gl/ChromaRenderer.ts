/**
 * @module gl/ChromaRenderer
 * 60fps WebGL2 perceptual OKLab/OKLCH renderer with automatic Canvas2D/CPU
 * fallback, dirty-rect mask atlas updates (`texSubImage2D`), dual-layer Game Art
 * sprite compositing, silhouette halo visualization, and `renderToRgba` readout.
 */

import {
  clamp01,
  gamutClipPreserveL,
  linearRgbToOklab,
  linearToSrgb,
  oklabToLinearRgb,
  simulateCvdLinearRgb,
  srgbToLinear,
  type CvdMode,
} from '@chromalint/color-core';
import { CHROMA_FRAGMENT_SHADER, FULLSCREEN_VERTEX_SHADER } from './shaders';

export type OverlayMode =
  | 'normal'
  | 'value-3'
  | 'value-5'
  | 'contour-merge'
  | 'saliency-heatmap'
  | 'squint';

export type ProofingCvdMode =
  | 'none'
  | 'protanopia'
  | 'deuteranopia'
  | 'tritanopia'
  | 'tn65srgb'
  | 'sunlight';

export type SplitMode = 'off' | 'vertical' | 'horizontal' | 'diagonal';

export interface GradeParams {
  deltaL: number;        // [-0.5, 0.5]
  deltaC: number;        // [-1.0, 1.5] relative multiplier offset (0 = unchanged)
  deltaH: number;        // [-180, 180] degrees
  contrast: number;      // [-0.6, 0.8]
  shadowLift: number;    // [-0.5, 0.5]
  highlightPull: number; // [-0.5, 0.5]
}

export interface RegionGradeParams extends GradeParams {
  locked: boolean;
  enabled: boolean;
}

export interface SoftSelectionParams {
  enabled: boolean;
  color: { L: number; a: number; b: number };
  radius: { L: number; a: number; b: number };
  feather: number;
  deltaL: number;
  deltaC: number;
  deltaH: number;
  shadowLift: number;
  highlightPull: number;
}

export interface ThreeWayLightingParams {
  shadowTint: { L: number; a: number; b: number };
  midTint: { L: number; a: number; b: number };
  highlightTint: { L: number; a: number; b: number };
  shadowHueShiftDeg: number;
  strength: number; // [0, 1]
}

export interface GamutMaskState {
  enabled: boolean;
  polygon: Array<{ a: number; b: number }>;
  snapStrength: number; // [0, 1]
  highlightOutliers: boolean;
}

export interface SpriteTransform {
  offsetX: number;
  offsetY: number;
  scale: number;
}

export interface HaloPoint {
  /** Normalized canvas X in [0, 1]. */
  x: number;
  /** Normalized canvas Y in [0, 1]. */
  y: number;
  risk: 'safe' | 'warn' | 'melt';
  /** Optional UV radius (default ~0.008). */
  radius?: number;
}

export interface ImageBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface DirtyRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderParams {
  global: GradeParams;
  softSelection: SoftSelectionParams;
  /** Up to 16 regions indexed by regionId 1..16 (Record key "1".."16" or numeric index). */
  regions: Record<number, RegionGradeParams>;
  threeWay: ThreeWayLightingParams;
  gamutMask: GamutMaskState;
  overlayMode: OverlayMode;
  squintEnabled: boolean;
  valueThresholds: [number, number];
  cvdMode: ProofingCvdMode;
  splitMode: SplitMode;
  splitRatio: number;
  flashOriginal: boolean;
  matteHex: '#3A3A3A' | '#808080' | string;
  spriteTransform: SpriteTransform;
  haloPoints: HaloPoint[];
  timeSec?: number;
}

export const DEFAULT_GRADE_PARAMS: GradeParams = {
  deltaL: 0,
  deltaC: 0,
  deltaH: 0,
  contrast: 0,
  shadowLift: 0,
  highlightPull: 0,
};

export const DEFAULT_SOFT_SELECTION: SoftSelectionParams = {
  enabled: false,
  color: { L: 0.5, a: 0, b: 0 },
  radius: { L: 0.14, a: 0.08, b: 0.08 },
  feather: 0.35,
  deltaL: 0,
  deltaC: 0,
  deltaH: 0,
  shadowLift: 0,
  highlightPull: 0,
};

export const DEFAULT_THREE_WAY_LIGHTING: ThreeWayLightingParams = {
  shadowTint: { L: 0, a: 0, b: 0 },
  midTint: { L: 0, a: 0, b: 0 },
  highlightTint: { L: 0, a: 0, b: 0 },
  shadowHueShiftDeg: 0,
  strength: 0,
};

export const DEFAULT_GAMUT_MASK: GamutMaskState = {
  enabled: false,
  polygon: [],
  snapStrength: 0.65,
  highlightOutliers: false,
};

export const DEFAULT_RENDER_PARAMS: RenderParams = {
  global: { ...DEFAULT_GRADE_PARAMS },
  softSelection: {
    ...DEFAULT_SOFT_SELECTION,
    color: { ...DEFAULT_SOFT_SELECTION.color },
    radius: { ...DEFAULT_SOFT_SELECTION.radius },
  },
  regions: {},
  threeWay: {
    shadowTint: { L: 0, a: 0, b: 0 },
    midTint: { L: 0, a: 0, b: 0 },
    highlightTint: { L: 0, a: 0, b: 0 },
    shadowHueShiftDeg: 0,
    strength: 0,
  },
  gamutMask: { ...DEFAULT_GAMUT_MASK, polygon: [] },
  overlayMode: 'normal',
  squintEnabled: false,
  valueThresholds: [0.33, 0.66],
  cvdMode: 'none',
  splitMode: 'off',
  splitRatio: 0.5,
  flashOriginal: false,
  matteHex: '#3A3A3A',
  spriteTransform: { offsetX: 0, offsetY: 0, scale: 1 },
  haloPoints: [],
  timeSec: 0,
};

const DEG_TO_RAD = Math.PI / 180;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-8) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / denom);
  return t * t * (3 - 2 * t);
}

function hexToUnitRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0x3a / 255, 0x3a / 255, 0x3a / 255];
  const n = Number.parseInt(clean, 16);
  if (Number.isNaN(n)) return [0x3a / 255, 0x3a / 255, 0x3a / 255];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function overlayModeToInt(mode: OverlayMode): number {
  switch (mode) {
    case 'value-3':
      return 1;
    case 'value-5':
      return 2;
    case 'contour-merge':
      return 3;
    case 'saliency-heatmap':
      return 4;
    case 'squint':
      return 5;
    default:
      return 0;
  }
}

function cvdModeToInt(mode: ProofingCvdMode): number {
  switch (mode) {
    case 'protanopia':
      return 1;
    case 'deuteranopia':
      return 2;
    case 'tritanopia':
      return 3;
    case 'tn65srgb':
      return 4;
    case 'sunlight':
      return 5;
    default:
      return 0;
  }
}

function splitModeToInt(mode: SplitMode): number {
  switch (mode) {
    case 'vertical':
      return 1;
    case 'horizontal':
      return 2;
    case 'diagonal':
      return 3;
    default:
      return 0;
  }
}

function pointInPoly2D(a: number, b: number, poly: Array<{ a: number; b: number }>): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const vi = poly[i];
    const vj = poly[j];
    const cond =
      vi.b > b !== vj.b > b &&
      a < ((vj.a - vi.a) * (b - vi.b)) / (vj.b - vi.b + 1e-7) + vi.a;
    if (cond) inside = !inside;
  }
  return inside;
}

function closestPointOnPoly2D(
  a: number,
  b: number,
  poly: Array<{ a: number; b: number }>,
): { a: number; b: number } {
  let bestA = a;
  let bestB = b;
  let bestDist2 = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p1 = poly[i];
    const p2 = poly[(i + 1) % n];
    const abA = p2.a - p1.a;
    const abB = p2.b - p1.b;
    const len2 = abA * abA + abB * abB;
    const t = len2 > 1e-8 ? clamp01(((a - p1.a) * abA + (b - p1.b) * abB) / len2) : 0;
    const qA = p1.a + abA * t;
    const qB = p1.b + abB * t;
    const d2 = (a - qA) * (a - qA) + (b - qB) * (b - qB);
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestA = qA;
      bestB = qB;
    }
  }
  return { a: bestA, b: bestB };
}

function applyOklchGradeCpu(
  L: number,
  a: number,
  b: number,
  g: GradeParams,
  weight: number,
): [number, number, number] {
  if (weight <= 1e-4) return [L, a, b];
  const Lc = clamp01((L - 0.55) * (1 + g.contrast) + 0.55);
  const shadowMask = 1 - smoothstep(0, 0.48, Lc);
  const hiMask = smoothstep(0.52, 1, Lc);
  const newL = clamp01(
    Lc + g.deltaL + g.shadowLift * shadowMask * 0.35 - g.highlightPull * hiMask * 0.35,
  );
  const C = Math.hypot(a, b);
  const h = Math.atan2(b, a);
  const newC = Math.max(0, C * Math.max(0, 1 + g.deltaC));
  const newH = h + g.deltaH * DEG_TO_RAD;
  const gA = newC * Math.cos(newH);
  const gB = newC * Math.sin(newH);
  const w = clamp01(weight);
  return [L + (newL - L) * w, a + (gA - a) * w, b + (gB - b) * w];
}

/**
 * Exact CPU twin of the GLSL `gradeSrgbPixel` pipeline.
 * Used by Canvas2D software fallback, headless tests, and 3D LUT export.
 */
export function gradeSrgbCpu(
  r: number,
  g: number,
  b: number,
  params: RenderParams,
  maskRegionId = 0,
  maskWeight = 0,
): [number, number, number, boolean] {
  let outOfGamutMask = false;
  const lab0 = linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
  let L = lab0.L;
  let a = lab0.a;
  let bCh = lab0.b;

  // 1. L2 Per-region grading
  let regionLocked = false;
  if (maskRegionId >= 1 && maskRegionId <= 16) {
    const reg = params.regions[maskRegionId];
    if (reg) {
      regionLocked = reg.locked;
      if (reg.enabled && !regionLocked) {
        [L, a, bCh] = applyOklchGradeCpu(L, a, bCh, reg, maskWeight);
      }
    }
  }

  // 2. L1 Soft selection
  if (params.softSelection.enabled && !regionLocked) {
    const sel = params.softSelection;
    const dL = (L - sel.color.L) / Math.max(0.005, sel.radius.L);
    const dA = (a - sel.color.a) / Math.max(0.005, sel.radius.a);
    const dB = (bCh - sel.color.b) / Math.max(0.005, sel.radius.b);
    const dist = Math.hypot(dL, dA, dB);
    const feather = Math.max(0.05, sel.feather);
    const selWeight = 1 - smoothstep(1 - feather, 1 + feather, dist);
    [L, a, bCh] = applyOklchGradeCpu(
      L,
      a,
      bCh,
      {
        deltaL: sel.deltaL,
        deltaC: sel.deltaC,
        deltaH: sel.deltaH,
        contrast: 0,
        shadowLift: sel.shadowLift,
        highlightPull: sel.highlightPull,
      },
      selWeight,
    );
  }

  // 3. Global OKLCH grade
  if (!regionLocked) {
    [L, a, bCh] = applyOklchGradeCpu(L, a, bCh, params.global, 1);
  }

  // 4. 3-Way Environmental Lighting
  const tw = params.threeWay;
  if (tw.strength > 1e-4) {
    const Lcl = clamp01(L);
    const wShadow = 1 - smoothstep(0.08, 0.5, Lcl);
    const wHi = smoothstep(0.5, 0.92, Lcl);
    const wMid = Math.max(0, 1 - wShadow - wHi);
    L = clamp01(
      L + (tw.shadowTint.L * wShadow + tw.midTint.L * wMid + tw.highlightTint.L * wHi) * tw.strength,
    );
    a += (tw.shadowTint.a * wShadow + tw.midTint.a * wMid + tw.highlightTint.a * wHi) * tw.strength;
    bCh += (tw.shadowTint.b * wShadow + tw.midTint.b * wMid + tw.highlightTint.b * wHi) * tw.strength;

    if (Math.abs(tw.shadowHueShiftDeg) > 0.01 && wShadow > 0.001) {
      const ang = tw.shadowHueShiftDeg * DEG_TO_RAD * wShadow * tw.strength;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);
      const na = a * cs - bCh * sn;
      const nb = a * sn + bCh * cs;
      a = na;
      bCh = nb;
    }
  }

  // 5. Gamut mask soft-snap
  if (params.gamutMask.enabled && params.gamutMask.polygon.length >= 3) {
    const inside = pointInPoly2D(a, bCh, params.gamutMask.polygon);
    if (!inside) {
      outOfGamutMask = true;
      if (params.gamutMask.snapStrength > 1e-3) {
        const proj = closestPointOnPoly2D(a, bCh, params.gamutMask.polygon);
        const s = clamp01(params.gamutMask.snapStrength);
        a = a + (proj.a - a) * s;
        bCh = bCh + (proj.b - bCh) * s;
      }
    }
  }

  // 6. Luminance-preserving sRGB gamut clip
  const clipped = gamutClipPreserveL(L, a, bCh);
  const lin = oklabToLinearRgb(clipped.L, clipped.a, clipped.b);
  return [
    clamp01(linearToSrgb(lin.r)),
    clamp01(linearToSrgb(lin.g)),
    clamp01(linearToSrgb(lin.b)),
    outOfGamutMask,
  ];
}

/**
 * Returns a pure `(r, g, b) => [r, g, b]` color transform function matching the
 * global grading, 3-way lighting, and gamut mask state — ready for 3D LUT export
 * via `@chromalint/palette-io`.
 */
export function createGradingTransformFn(
  params: RenderParams,
): (r: number, g: number, b: number) => [number, number, number] {
  const globalOnlyParams: RenderParams = {
    ...params,
    softSelection: { ...params.softSelection, enabled: false },
    regions: {},
    overlayMode: 'normal',
    squintEnabled: false,
    cvdMode: 'none',
    splitMode: 'off',
    flashOriginal: false,
  };
  return (r: number, g: number, b: number): [number, number, number] => {
    const [or, og, ob] = gradeSrgbCpu(r, g, b, globalOnlyParams, 0, 0);
    return [or, og, ob];
  };
}

/**
 * Pure CPU software renderer matching the WebGL2 shader pipeline.
 * Used as automatic fallback when WebGL2 is unavailable or for off-thread rendering.
 */
export function renderBuffersCpu(
  main: ImageBuffer,
  bg: ImageBuffer | null,
  mask: ImageBuffer | null,
  params: RenderParams,
  outWidth?: number,
  outHeight?: number,
): ImageBuffer {
  const canvasW = outWidth ?? (bg ? bg.width : main.width);
  const canvasH = outHeight ?? (bg ? bg.height : main.height);
  const out = new Uint8ClampedArray(canvasW * canvasH * 4);
  const matte = hexToUnitRgb(params.matteHex);
  const cvdModeCore: CvdMode = params.cvdMode === 'none' ? 'normal' : params.cvdMode;

  const scale = Math.max(0.05, params.spriteTransform.scale);
  const offX = params.spriteTransform.offsetX;
  const offY = params.spriteTransform.offsetY;
  const t1 = params.valueThresholds[0];
  const t2 = params.valueThresholds[1];
  const squintActive = params.overlayMode === 'squint' || params.squintEnabled;
  const contourMergeActive = params.overlayMode === 'contour-merge';

  const sampleRawAtUv = (
    u: number,
    v: number,
  ): [number, number, number, number, number, number] => {
    const cu = clamp01(u);
    const cv = clamp01(v);
    let rawR = 0;
    let rawG = 0;
    let rawB = 0;
    let rawA = 0;
    let regionId = 0;
    let regionWeight = 0;

    if (!bg) {
      const sx = Math.min(main.width - 1, Math.max(0, Math.floor(cu * main.width)));
      const sy = Math.min(main.height - 1, Math.max(0, Math.floor(cv * main.height)));
      const idx = (sy * main.width + sx) * 4;
      rawR = main.data[idx] / 255;
      rawG = main.data[idx + 1] / 255;
      rawB = main.data[idx + 2] / 255;
      rawA = main.data[idx + 3] / 255;

      if (mask) {
        const mx = Math.min(mask.width - 1, Math.max(0, Math.floor(cu * mask.width)));
        const my = Math.min(mask.height - 1, Math.max(0, Math.floor(cv * mask.height)));
        const mIdx = (my * mask.width + mx) * 4;
        regionId = mask.data[mIdx];
        regionWeight = mask.data[mIdx + 1] / 255;
      }
    } else {
      const bx = Math.min(bg.width - 1, Math.max(0, Math.floor(cu * bg.width)));
      const by = Math.min(bg.height - 1, Math.max(0, Math.floor(cv * bg.height)));
      const bIdx = (by * bg.width + bx) * 4;
      const bgR = bg.data[bIdx] / 255;
      const bgG = bg.data[bIdx + 1] / 255;
      const bgB = bg.data[bIdx + 2] / 255;
      const bgA = bg.data[bIdx + 3] / 255;

      const px = cu * bg.width;
      const py = cv * bg.height;
      const spX = (px - offX) / scale;
      const spY = (py - offY) / scale;
      let fgR = 0;
      let fgG = 0;
      let fgB = 0;
      let fgA = 0;

      if (spX >= 0 && spX < main.width && spY >= 0 && spY < main.height) {
        const fx = Math.floor(spX);
        const fy = Math.floor(spY);
        const fIdx = (fy * main.width + fx) * 4;
        fgR = main.data[fIdx] / 255;
        fgG = main.data[fIdx + 1] / 255;
        fgB = main.data[fIdx + 2] / 255;
        fgA = main.data[fIdx + 3] / 255;
        if (mask && fx < mask.width && fy < mask.height) {
          const mIdx = (fy * mask.width + fx) * 4;
          regionId = mask.data[mIdx];
          regionWeight = mask.data[mIdx + 1] / 255;
        }
      }

      rawR = bgR * (1 - fgA) + fgR * fgA;
      rawG = bgG * (1 - fgA) + fgG * fgA;
      rawB = bgB * (1 - fgA) + fgB * fgA;
      rawA = fgA + bgA * (1 - fgA);
    }

    return [rawR, rawG, rawB, rawA, regionId, regionWeight];
  };

  // Same 13-tap squint Gaussian kernel as GLSL `sampleSquint`
  const SQUINT_OFFSETS: ReadonlyArray<[number, number, number]> = [
    [1.0, 0.0, 0.09],
    [-1.0, 0.0, 0.09],
    [0.0, 1.0, 0.09],
    [0.0, -1.0, 0.09],
    [0.707, 0.707, 0.075],
    [-0.707, 0.707, 0.075],
    [0.707, -0.707, 0.075],
    [-0.707, -0.707, 0.075],
    [2.0, 0.0, 0.03],
    [-2.0, 0.0, 0.03],
    [0.0, 2.0, 0.03],
    [0.0, -2.0, 0.03],
  ];

  // For contour-merge overlay we first grade pixels into OKLab so 4-neighbor gradients
  // match the WebGL2 shader accurately without redundant per-neighbor grading.
  let gradedLabL: Float32Array | null = null;
  let gradedLabA: Float32Array | null = null;
  let gradedLabB: Float32Array | null = null;
  let alphaCache: Float32Array | null = null;
  let showBeforeCache: Uint8Array | null = null;
  let rawCache: Float32Array | null = null;

  if (contourMergeActive) {
    const n = canvasW * canvasH;
    gradedLabL = new Float32Array(n);
    gradedLabA = new Float32Array(n);
    gradedLabB = new Float32Array(n);
    alphaCache = new Float32Array(n);
    showBeforeCache = new Uint8Array(n);
    rawCache = new Float32Array(n * 3);
  }

  const texelU = 1 / Math.max(1, canvasW);
  const texelV = 1 / Math.max(1, canvasH);

  for (let y = 0; y < canvasH; y++) {
    const v = (y + 0.5) / canvasH;
    for (let x = 0; x < canvasW; x++) {
      const u = (x + 0.5) / canvasW;
      let [rawR, rawG, rawB, rawA, regionId, regionWeight] = sampleRawAtUv(u, v);

      if (squintActive) {
        let accR = rawR * 0.22;
        let accG = rawG * 0.22;
        let accB = rawB * 0.22;
        let accA = rawA * 0.22;
        const radius = 6.0;
        for (let k = 0; k < SQUINT_OFFSETS.length; k++) {
          const [ox, oy, w] = SQUINT_OFFSETS[k];
          const [sr, sg, sb, sa] = sampleRawAtUv(u + ox * texelU * radius, v + oy * texelV * radius);
          accR += sr * w;
          accG += sg * w;
          accB += sb * w;
          accA += sa * w;
        }
        rawR = accR;
        rawG = accG;
        rawB = accB;
        rawA = accA;
      }

      let showBefore = params.flashOriginal;
      if (!showBefore && params.splitMode !== 'off') {
        const coord =
          params.splitMode === 'horizontal'
            ? v
            : params.splitMode === 'diagonal'
              ? 0.5 * (u + v)
              : u;
        showBefore = coord < params.splitRatio;
      }

      let r = rawR;
      let g = rawG;
      let b = rawB;
      let outOfGamut = false;
      if (!showBefore) {
        [r, g, b, outOfGamut] = gradeSrgbCpu(rawR, rawG, rawB, params, regionId, regionWeight);
        if (outOfGamut && params.gamutMask.highlightOutliers && rawA > 0.05) {
          r = r * 0.5 + 0.5;
          g = g * 0.5 + 0.11;
          b = b * 0.5 + 0.225;
        }
      }

      if (contourMergeActive && gradedLabL && gradedLabA && gradedLabB && alphaCache && showBeforeCache && rawCache) {
        const pIdx = y * canvasW + x;
        const lab = linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
        gradedLabL[pIdx] = lab.L;
        gradedLabA[pIdx] = lab.a;
        gradedLabB[pIdx] = lab.b;
        alphaCache[pIdx] = rawA;
        showBeforeCache[pIdx] = showBefore ? 1 : 0;
        rawCache[pIdx * 3] = r;
        rawCache[pIdx * 3 + 1] = g;
        rawCache[pIdx * 3 + 2] = b;
        continue;
      }

      if (!showBefore) {
        if (params.overlayMode === 'value-3') {
          const lab = linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
          const val = lab.L < t1 ? 0.16 : lab.L < t2 ? 0.52 : 0.88;
          r = val;
          g = val;
          b = val;
        } else if (params.overlayMode === 'value-5') {
          const lab = linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
          const stepVal = Math.floor(clamp01(lab.L) * 4.999) / 4;
          const val = 0.1 + stepVal * 0.82;
          r = val;
          g = val;
          b = val;
        } else if (params.overlayMode === 'saliency-heatmap') {
          const lab = linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
          const sal = clamp01(Math.hypot(lab.a, lab.b) * 3.0);
          r = clamp01(0.05 + sal * 0.94);
          g = clamp01(0.04 + Math.max(0, sal - 0.35) * 1.2);
          b = clamp01(0.18 + (1 - Math.abs(sal - 0.35) * 2) * 0.4);
        }
      }

      if (cvdModeCore !== 'normal') {
        const sim = simulateCvdLinearRgb(
          srgbToLinear(r),
          srgbToLinear(g),
          srgbToLinear(b),
          cvdModeCore,
          1,
        );
        r = clamp01(linearToSrgb(sim.r));
        g = clamp01(linearToSrgb(sim.g));
        b = clamp01(linearToSrgb(sim.b));
      }

      const fR = matte[0] * (1 - rawA) + r * rawA;
      const fG = matte[1] * (1 - rawA) + g * rawA;
      const fB = matte[2] * (1 - rawA) + b * rawA;

      const oIdx = (y * canvasW + x) * 4;
      out[oIdx] = Math.round(clamp01(fR) * 255);
      out[oIdx + 1] = Math.round(clamp01(fG) * 255);
      out[oIdx + 2] = Math.round(clamp01(fB) * 255);
      out[oIdx + 3] = 255;
    }
  }

  // Second pass for CPU `contour-merge` overlay (matches GLSL gradL vs gradAB logic)
  if (contourMergeActive && gradedLabL && gradedLabA && gradedLabB && alphaCache && showBeforeCache && rawCache) {
    for (let y = 0; y < canvasH; y++) {
      const yU = Math.max(0, y - 1);
      const yD = Math.min(canvasH - 1, y + 1);
      for (let x = 0; x < canvasW; x++) {
        const xL = Math.max(0, x - 1);
        const xR = Math.min(canvasW - 1, x + 1);
        const pIdx = y * canvasW + x;
        const rawA = alphaCache[pIdx];
        let r = rawCache[pIdx * 3];
        let g = rawCache[pIdx * 3 + 1];
        let b = rawCache[pIdx * 3 + 2];

        if (showBeforeCache[pIdx] === 0) {
          const iR = y * canvasW + xR;
          const iL = y * canvasW + xL;
          const iU = yU * canvasW + x;
          const iD = yD * canvasW + x;

          const gradL = Math.hypot(
            gradedLabL[iR] - gradedLabL[iL],
            gradedLabL[iD] - gradedLabL[iU],
          );
          const gradAB = Math.hypot(
            Math.hypot(gradedLabA[iR] - gradedLabA[iL], gradedLabB[iR] - gradedLabB[iL]),
            Math.hypot(gradedLabA[iD] - gradedLabA[iU], gradedLabB[iD] - gradedLabB[iU]),
          );
          const mergeScore =
            smoothstep(0.03, 0.11, gradAB) * (1 - smoothstep(0.02, 0.055, gradL));
          const mixAmt = clamp01(mergeScore * 1.4);
          const gray = gradedLabL[pIdx] * 0.75;
          r = gray * (1 - mixAmt) + 1.0 * mixAmt;
          g = gray * (1 - mixAmt) + 0.18 * mixAmt;
          b = gray * (1 - mixAmt) + 0.30 * mixAmt;
        }

        if (cvdModeCore !== 'normal') {
          const sim = simulateCvdLinearRgb(
            srgbToLinear(r),
            srgbToLinear(g),
            srgbToLinear(b),
            cvdModeCore,
            1,
          );
          r = clamp01(linearToSrgb(sim.r));
          g = clamp01(linearToSrgb(sim.g));
          b = clamp01(linearToSrgb(sim.b));
        }

        const fR = matte[0] * (1 - rawA) + r * rawA;
        const fG = matte[1] * (1 - rawA) + g * rawA;
        const fB = matte[2] * (1 - rawA) + b * rawA;
        const oIdx = pIdx * 4;
        out[oIdx] = Math.round(clamp01(fR) * 255);
        out[oIdx + 1] = Math.round(clamp01(fG) * 255);
        out[oIdx + 2] = Math.round(clamp01(fB) * 255);
        out[oIdx + 3] = 255;
      }
    }
  }

  return { data: out, width: canvasW, height: canvasH };
}

interface UniformLocations {
  uMainTex: WebGLUniformLocation | null;
  uBgTex: WebGLUniformLocation | null;
  uMaskTex: WebGLUniformLocation | null;
  uCanvasSize: WebGLUniformLocation | null;
  uMainSize: WebGLUniformLocation | null;
  uBgSize: WebGLUniformLocation | null;
  uHasBg: WebGLUniformLocation | null;
  uHasMask: WebGLUniformLocation | null;
  uSpriteTransform: WebGLUniformLocation | null;
  uMatteColor: WebGLUniformLocation | null;
  uGlobalLCH: WebGLUniformLocation | null;
  uGlobalTone: WebGLUniformLocation | null;
  uSelectEnabled: WebGLUniformLocation | null;
  uSelectColor: WebGLUniformLocation | null;
  uSelectRadius: WebGLUniformLocation | null;
  uSelectLCH: WebGLUniformLocation | null;
  uSelectTone: WebGLUniformLocation | null;
  uRegionLCH: WebGLUniformLocation | null;
  uRegionTone: WebGLUniformLocation | null;
  uShadowTint: WebGLUniformLocation | null;
  uMidTint: WebGLUniformLocation | null;
  uHighlightTint: WebGLUniformLocation | null;
  uShadowHueShift: WebGLUniformLocation | null;
  uThreeWayStrength: WebGLUniformLocation | null;
  uGamutPolyCount: WebGLUniformLocation | null;
  uGamutPoly: WebGLUniformLocation | null;
  uGamutSnapStrength: WebGLUniformLocation | null;
  uGamutHighlightOutliers: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uOverlayMode: WebGLUniformLocation | null;
  uSquintEnabled: WebGLUniformLocation | null;
  uValueThresholds: WebGLUniformLocation | null;
  uCvdMode: WebGLUniformLocation | null;
  uSplitMode: WebGLUniformLocation | null;
  uSplitRatio: WebGLUniformLocation | null;
  uFlashOriginal: WebGLUniformLocation | null;
  uHaloCount: WebGLUniformLocation | null;
  uHaloPoints: WebGLUniformLocation | null;
}

export class ChromaRenderer {
  public readonly backend: 'webgl2' | 'canvas2d' | 'headless';

  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private uniforms: UniformLocations | null = null;

  private mainTex: WebGLTexture | null = null;
  private bgTex: WebGLTexture | null = null;
  private maskTex: WebGLTexture | null = null;

  private mainBuf: ImageBuffer | null = null;
  private bgBuf: ImageBuffer | null = null;
  private maskBuf: ImageBuffer | null = null;

  // Reusable typed arrays to avoid per-frame GC allocations
  private regionLchData = new Float32Array(16 * 4);
  private regionToneData = new Float32Array(16 * 4);
  private gamutPolyData = new Float32Array(16 * 2);
  private haloData = new Float32Array(64 * 4);

  constructor(canvas?: HTMLCanvasElement | null) {
    this.canvas = canvas ?? null;
    if (!this.canvas) {
      this.backend = 'headless';
      return;
    }

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = this.canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch {
      gl = null;
    }

    if (gl && this.initWebGL2(gl)) {
      this.gl = gl;
      this.backend = 'webgl2';
    } else {
      try {
        this.ctx2d = this.canvas.getContext('2d');
      } catch {
        this.ctx2d = null;
      }
      this.backend = this.ctx2d ? 'canvas2d' : 'headless';
    }
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('[ChromaRenderer] Shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  private initWebGL2(gl: WebGL2RenderingContext): boolean {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, FULLSCREEN_VERTEX_SHADER);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, CHROMA_FRAGMENT_SHADER);
    if (!vs || !fs) return false;

    const program = gl.createProgram();
    if (!program) return false;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('[ChromaRenderer] Program link error:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return false;
    }

    this.program = program;
    this.vao = gl.createVertexArray();
    this.mainTex = this.createTexture(gl, gl.LINEAR);
    this.bgTex = this.createTexture(gl, gl.LINEAR);
    this.maskTex = this.createTexture(gl, gl.NEAREST);

    this.uniforms = {
      uMainTex: gl.getUniformLocation(program, 'uMainTex'),
      uBgTex: gl.getUniformLocation(program, 'uBgTex'),
      uMaskTex: gl.getUniformLocation(program, 'uMaskTex'),
      uCanvasSize: gl.getUniformLocation(program, 'uCanvasSize'),
      uMainSize: gl.getUniformLocation(program, 'uMainSize'),
      uBgSize: gl.getUniformLocation(program, 'uBgSize'),
      uHasBg: gl.getUniformLocation(program, 'uHasBg'),
      uHasMask: gl.getUniformLocation(program, 'uHasMask'),
      uSpriteTransform: gl.getUniformLocation(program, 'uSpriteTransform'),
      uMatteColor: gl.getUniformLocation(program, 'uMatteColor'),
      uGlobalLCH: gl.getUniformLocation(program, 'uGlobalLCH'),
      uGlobalTone: gl.getUniformLocation(program, 'uGlobalTone'),
      uSelectEnabled: gl.getUniformLocation(program, 'uSelectEnabled'),
      uSelectColor: gl.getUniformLocation(program, 'uSelectColor'),
      uSelectRadius: gl.getUniformLocation(program, 'uSelectRadius'),
      uSelectLCH: gl.getUniformLocation(program, 'uSelectLCH'),
      uSelectTone: gl.getUniformLocation(program, 'uSelectTone'),
      uRegionLCH: gl.getUniformLocation(program, 'uRegionLCH[0]'),
      uRegionTone: gl.getUniformLocation(program, 'uRegionTone[0]'),
      uShadowTint: gl.getUniformLocation(program, 'uShadowTint'),
      uMidTint: gl.getUniformLocation(program, 'uMidTint'),
      uHighlightTint: gl.getUniformLocation(program, 'uHighlightTint'),
      uShadowHueShift: gl.getUniformLocation(program, 'uShadowHueShift'),
      uThreeWayStrength: gl.getUniformLocation(program, 'uThreeWayStrength'),
      uGamutPolyCount: gl.getUniformLocation(program, 'uGamutPolyCount'),
      uGamutPoly: gl.getUniformLocation(program, 'uGamutPoly[0]'),
      uGamutSnapStrength: gl.getUniformLocation(program, 'uGamutSnapStrength'),
      uGamutHighlightOutliers: gl.getUniformLocation(program, 'uGamutHighlightOutliers'),
      uTime: gl.getUniformLocation(program, 'uTime'),
      uOverlayMode: gl.getUniformLocation(program, 'uOverlayMode'),
      uSquintEnabled: gl.getUniformLocation(program, 'uSquintEnabled'),
      uValueThresholds: gl.getUniformLocation(program, 'uValueThresholds'),
      uCvdMode: gl.getUniformLocation(program, 'uCvdMode'),
      uSplitMode: gl.getUniformLocation(program, 'uSplitMode'),
      uSplitRatio: gl.getUniformLocation(program, 'uSplitRatio'),
      uFlashOriginal: gl.getUniformLocation(program, 'uFlashOriginal'),
      uHaloCount: gl.getUniformLocation(program, 'uHaloCount'),
      uHaloPoints: gl.getUniformLocation(program, 'uHaloPoints[0]'),
    };
    return true;
  }

  private createTexture(gl: WebGL2RenderingContext, filter: number): WebGLTexture | null {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    // Initialize 1x1 transparent pixel so sampler is always complete
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 0]),
    );
    return tex;
  }

  private uploadTexture(
    tex: WebGLTexture | null,
    data: Uint8ClampedArray | Uint8Array,
    width: number,
    height: number,
  ): void {
    const gl = this.gl;
    if (!gl || !tex) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  }

  public setMainImage(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): void {
    const clamped =
      rgba instanceof Uint8ClampedArray
        ? rgba
        : new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength);
    this.mainBuf = { data: clamped, width, height };
    this.uploadTexture(this.mainTex, clamped, width, height);
  }

  public setBackgroundImage(
    rgba: Uint8ClampedArray | Uint8Array | null,
    width = 0,
    height = 0,
  ): void {
    if (!rgba || width <= 0 || height <= 0) {
      this.bgBuf = null;
      return;
    }
    const clamped =
      rgba instanceof Uint8ClampedArray
        ? rgba
        : new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength);
    this.bgBuf = { data: clamped, width, height };
    this.uploadTexture(this.bgTex, clamped, width, height);
  }

  public setMaskAtlas(
    rgba: Uint8ClampedArray | Uint8Array | null,
    width = 0,
    height = 0,
  ): void {
    if (!rgba || width <= 0 || height <= 0) {
      this.maskBuf = null;
      return;
    }
    const clamped =
      rgba instanceof Uint8ClampedArray
        ? rgba
        : new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength);
    this.maskBuf = { data: clamped, width, height };
    this.uploadTexture(this.maskTex, clamped, width, height);
  }

  /**
   * Fast `<2ms` dirty-rect upload for L2 Brush Mask painting via `gl.texSubImage2D`.
   * Also keeps CPU fallback mask buffer synchronized.
   */
  public updateMaskRegion(dirty: DirtyRect, patchRgba: Uint8ClampedArray | Uint8Array): void {
    if (!this.maskBuf || dirty.width <= 0 || dirty.height <= 0) return;

    // Synchronize CPU copy
    const dst = this.maskBuf.data;
    const dstW = this.maskBuf.width;
    for (let row = 0; row < dirty.height; row++) {
      const dstOff = ((dirty.y + row) * dstW + dirty.x) * 4;
      const srcOff = row * dirty.width * 4;
      dst.set(patchRgba.subarray(srcOff, srcOff + dirty.width * 4), dstOff);
    }

    const gl = this.gl;
    if (gl && this.maskTex) {
      gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const bytes =
        patchRgba instanceof Uint8Array
          ? patchRgba
          : new Uint8Array(patchRgba.buffer, patchRgba.byteOffset, patchRgba.byteLength);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        dirty.x,
        dirty.y,
        dirty.width,
        dirty.height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        bytes,
      );
    }
  }

  public getSceneDimensions(): { width: number; height: number } {
    if (this.bgBuf) return { width: this.bgBuf.width, height: this.bgBuf.height };
    if (this.mainBuf) return { width: this.mainBuf.width, height: this.mainBuf.height };
    return { width: this.canvas?.width ?? 512, height: this.canvas?.height ?? 512 };
  }

  private bindUniforms(params: RenderParams, canvasW: number, canvasH: number): void {
    const gl = this.gl;
    const u = this.uniforms;
    if (!gl || !u || !this.program) return;

    gl.useProgram(this.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.mainTex);
    gl.uniform1i(u.uMainTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.uniform1i(u.uBgTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.uniform1i(u.uMaskTex, 2);

    const mainW = this.mainBuf?.width ?? 1;
    const mainH = this.mainBuf?.height ?? 1;
    const bgW = this.bgBuf?.width ?? 1;
    const bgH = this.bgBuf?.height ?? 1;

    gl.uniform2f(u.uCanvasSize, canvasW, canvasH);
    gl.uniform2f(u.uMainSize, mainW, mainH);
    gl.uniform2f(u.uBgSize, bgW, bgH);
    gl.uniform1i(u.uHasBg, this.bgBuf ? 1 : 0);
    gl.uniform1i(u.uHasMask, this.maskBuf ? 1 : 0);
    gl.uniform4f(
      u.uSpriteTransform,
      params.spriteTransform.offsetX,
      params.spriteTransform.offsetY,
      params.spriteTransform.scale,
      1.0,
    );

    const matte = hexToUnitRgb(params.matteHex);
    gl.uniform3f(u.uMatteColor, matte[0], matte[1], matte[2]);

    const g = params.global;
    gl.uniform4f(u.uGlobalLCH, g.deltaL, g.deltaC, g.deltaH, g.contrast);
    gl.uniform2f(u.uGlobalTone, g.shadowLift, g.highlightPull);

    const sel = params.softSelection;
    gl.uniform1i(u.uSelectEnabled, sel.enabled ? 1 : 0);
    gl.uniform3f(u.uSelectColor, sel.color.L, sel.color.a, sel.color.b);
    gl.uniform3f(u.uSelectRadius, sel.radius.L, sel.radius.a, sel.radius.b);
    gl.uniform4f(u.uSelectLCH, sel.deltaL, sel.deltaC, sel.deltaH, sel.feather);
    gl.uniform2f(u.uSelectTone, sel.shadowLift, sel.highlightPull);

    this.regionLchData.fill(0);
    this.regionToneData.fill(0);
    for (let id = 1; id <= 16; id++) {
      const reg = params.regions[id];
      if (!reg) continue;
      const base = (id - 1) * 4;
      this.regionLchData[base] = reg.deltaL;
      this.regionLchData[base + 1] = reg.deltaC;
      this.regionLchData[base + 2] = reg.deltaH;
      this.regionLchData[base + 3] = reg.contrast;
      this.regionToneData[base] = reg.shadowLift;
      this.regionToneData[base + 1] = reg.highlightPull;
      this.regionToneData[base + 2] = reg.locked ? 1 : 0;
      this.regionToneData[base + 3] = reg.enabled ? 1 : 0;
    }
    gl.uniform4fv(u.uRegionLCH, this.regionLchData);
    gl.uniform4fv(u.uRegionTone, this.regionToneData);

    const tw = params.threeWay;
    gl.uniform3f(u.uShadowTint, tw.shadowTint.L, tw.shadowTint.a, tw.shadowTint.b);
    gl.uniform3f(u.uMidTint, tw.midTint.L, tw.midTint.a, tw.midTint.b);
    gl.uniform3f(u.uHighlightTint, tw.highlightTint.L, tw.highlightTint.a, tw.highlightTint.b);
    gl.uniform1f(u.uShadowHueShift, tw.shadowHueShiftDeg);
    gl.uniform1f(u.uThreeWayStrength, tw.strength);

    const polyCount = params.gamutMask.enabled ? Math.min(16, params.gamutMask.polygon.length) : 0;
    gl.uniform1i(u.uGamutPolyCount, polyCount);
    this.gamutPolyData.fill(0);
    for (let i = 0; i < polyCount; i++) {
      this.gamutPolyData[i * 2] = params.gamutMask.polygon[i].a;
      this.gamutPolyData[i * 2 + 1] = params.gamutMask.polygon[i].b;
    }
    gl.uniform2fv(u.uGamutPoly, this.gamutPolyData);
    gl.uniform1f(u.uGamutSnapStrength, params.gamutMask.snapStrength);
    gl.uniform1i(u.uGamutHighlightOutliers, params.gamutMask.highlightOutliers ? 1 : 0);
    gl.uniform1f(u.uTime, params.timeSec ?? 0);

    gl.uniform1i(u.uOverlayMode, overlayModeToInt(params.overlayMode));
    gl.uniform1i(u.uSquintEnabled, params.squintEnabled ? 1 : 0);
    gl.uniform2f(u.uValueThresholds, params.valueThresholds[0], params.valueThresholds[1]);
    gl.uniform1i(u.uCvdMode, cvdModeToInt(params.cvdMode));

    gl.uniform1i(u.uSplitMode, splitModeToInt(params.splitMode));
    gl.uniform1f(u.uSplitRatio, clamp01(params.splitRatio));
    gl.uniform1i(u.uFlashOriginal, params.flashOriginal ? 1 : 0);

    const haloCount = Math.min(64, params.haloPoints.length);
    gl.uniform1i(u.uHaloCount, haloCount);
    this.haloData.fill(0);
    for (let i = 0; i < haloCount; i++) {
      const hp = params.haloPoints[i];
      this.haloData[i * 4] = hp.x;
      this.haloData[i * 4 + 1] = hp.y;
      this.haloData[i * 4 + 2] = hp.risk === 'safe' ? 0 : hp.risk === 'warn' ? 1 : 2;
      this.haloData[i * 4 + 3] = hp.radius ?? 0.0085;
    }
    gl.uniform4fv(u.uHaloPoints, this.haloData);
  }

  public render(params: RenderParams): void {
    if (!this.mainBuf || !this.canvas) return;
    const { width: sceneW, height: sceneH } = this.getSceneDimensions();

    if (this.canvas.width !== sceneW || this.canvas.height !== sceneH) {
      this.canvas.width = sceneW;
      this.canvas.height = sceneH;
    }

    if (this.backend === 'webgl2' && this.gl && this.program && this.vao) {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, sceneW, sceneH);
      this.bindUniforms(params, sceneW, sceneH);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }

    if (this.backend === 'canvas2d' && this.ctx2d) {
      const rendered = renderBuffersCpu(this.mainBuf, this.bgBuf, this.maskBuf, params, sceneW, sceneH);
      const imgData = this.ctx2d.createImageData(rendered.width, rendered.height);
      imgData.data.set(rendered.data);
      this.ctx2d.putImageData(imgData, 0, 0);

      // Draw silhouette halo points in Canvas2D fallback
      for (const hp of params.haloPoints) {
        const cx = hp.x * sceneW;
        const cy = hp.y * sceneH;
        const r = Math.max(3, (hp.radius ?? 0.0085) * Math.min(sceneW, sceneH));
        this.ctx2d.beginPath();
        this.ctx2d.arc(cx, cy, r, 0, Math.PI * 2);
        this.ctx2d.fillStyle =
          hp.risk === 'safe' ? '#22C55E' : hp.risk === 'warn' ? '#F59E0B' : '#EF4444';
        this.ctx2d.fill();
      }
    }
  }

  /**
   * Renders the current scene with `params` into an RGBA pixel buffer (top-down row order).
   * Uses GPU FBO `readPixels` when on WebGL2, or exact CPU pipeline in fallback/headless mode.
   */
  public renderToRgba(
    params: RenderParams,
    targetWidth?: number,
    targetHeight?: number,
  ): ImageBuffer {
    if (!this.mainBuf) {
      return { data: new Uint8ClampedArray(0), width: 0, height: 0 };
    }
    const scene = this.getSceneDimensions();
    const w = Math.max(1, Math.round(targetWidth ?? scene.width));
    const h = Math.max(1, Math.round(targetHeight ?? scene.height));

    if (this.backend === 'webgl2' && this.gl && this.program && this.vao) {
      const gl = this.gl;
      const fbo = gl.createFramebuffer();
      const targetTex = gl.createTexture();
      if (fbo && targetTex) {
        try {
          gl.bindTexture(gl.TEXTURE_2D, targetTex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

          gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
          gl.framebufferTexture2D(
            gl.FRAMEBUFFER,
            gl.COLOR_ATTACHMENT0,
            gl.TEXTURE_2D,
            targetTex,
            0,
          );

          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
            gl.viewport(0, 0, w, h);
            this.bindUniforms(params, scene.width, scene.height);
            gl.bindVertexArray(this.vao);
            gl.drawArrays(gl.TRIANGLES, 0, 3);

            const rawPixels = new Uint8Array(w * h * 4);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rawPixels);

            // Flip Y from WebGL bottom-up origin back to standard top-down RGBA
            const flipped = new Uint8ClampedArray(w * h * 4);
            const rowBytes = w * 4;
            for (let y = 0; y < h; y++) {
              const srcOff = (h - 1 - y) * rowBytes;
              flipped.set(rawPixels.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
            }
            return { data: flipped, width: w, height: h };
          }
        } finally {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.deleteTexture(targetTex);
          gl.deleteFramebuffer(fbo);
        }
      } else {
        if (targetTex) gl.deleteTexture(targetTex);
        if (fbo) gl.deleteFramebuffer(fbo);
      }
    }

    return renderBuffersCpu(this.mainBuf, this.bgBuf, this.maskBuf, params, w, h);
  }

  public dispose(): void {
    const gl = this.gl;
    if (gl) {
      if (this.mainTex) gl.deleteTexture(this.mainTex);
      if (this.bgTex) gl.deleteTexture(this.bgTex);
      if (this.maskTex) gl.deleteTexture(this.maskTex);
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.program) gl.deleteProgram(this.program);
    }
    this.mainTex = null;
    this.bgTex = null;
    this.maskTex = null;
    this.vao = null;
    this.program = null;
    this.gl = null;
    this.ctx2d = null;
  }
}
