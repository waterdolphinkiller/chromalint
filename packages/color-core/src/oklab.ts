/**
 * @module oklab
 * Exact sRGB EOTF, Björn Ottosson OKLab / OKLCH conversions, luminance-preserving
 * gamut clipping, precomputed 64x360 sRGB max-chroma LUT, and zero-allocation
 * TypedArray batch field conversion.
 */

/** Linear or gamma-encoded RGB triple with nominal channels in `[0, 1]`. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Perceptual OKLab coordinates (`L` in `[0, 1]`, `a` and `b` unbounded chroma axes). */
export interface Oklab {
  L: number;
  a: number;
  b: number;
}

/** Cylindrical OKLCH coordinates (`L` in `[0, 1]`, `C >= 0`, `h` in `[0, 360)`). */
export interface Oklch {
  L: number;
  C: number;
  h: number;
}

/**
 * Structure-of-Arrays (SoA) flat Float32Array representation of an image in OKLab/OKLCH.
 * Eliminates per-pixel object allocations for fast analysis in Web Workers and Node CLI.
 */
export interface OklabField {
  width: number;
  height: number;
  /** Perceptual lightness in `[0, 1]`. */
  L: Float32Array;
  /** Green-red chromaticity axis. */
  a: Float32Array;
  /** Blue-yellow chromaticity axis. */
  b: Float32Array;
  /** Chroma `sqrt(a^2 + b^2)`. */
  C: Float32Array;
  /** Hue angle in degrees `[0, 360)`. */
  h: Float32Array;
  /** Normalized opacity in `[0, 1]`. */
  alpha: Float32Array;
}

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

/** Lookup table mapping 8-bit sRGB `[0..255]` directly to linear light `[0, 1]`. */
const SRGB_U8_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_U8_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Exact IEC 61966-2-1 sRGB EOTF (sRGB -> Linear RGB).
 * Preserves sign for extended-range / out-of-gamut values.
 */
export function srgbToLinear(c: number): number {
  const abs = c < 0 ? -c : c;
  const lin = abs <= 0.04045 ? abs / 12.92 : Math.pow((abs + 0.055) / 1.055, 2.4);
  return c < 0 ? -lin : lin;
}

/**
 * Exact IEC 61966-2-1 inverse sRGB OETF (Linear RGB -> sRGB).
 * Preserves sign for extended-range / out-of-gamut values.
 */
export function linearToSrgb(c: number): number {
  const abs = c < 0 ? -c : c;
  const srgb = abs <= 0.0031308 ? 12.92 * abs : 1.055 * Math.pow(abs, 1 / 2.4) - 0.055;
  return c < 0 ? -srgb : srgb;
}

/** Clamp a numeric value to `[0, 1]`. */
export function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/** Wrap an angle in degrees into `[0, 360)`. */
export function wrapAngleDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m === 0 ? 0 : m;
}

/**
 * Shortest signed angular difference `h2 - h1` in degrees within `(-180, 180]`.
 * Example: `angleDiffDeg(350, 10) === 20`, `angleDiffDeg(10, 350) === -20`.
 */
export function angleDiffDeg(h1: number, h2: number): number {
  let d = wrapAngleDeg(h2 - h1);
  if (d > 180) d -= 360;
  return d;
}

/** Unsigned shortest angular distance between two hues in `[0, 180]`. */
export function absAngleDiffDeg(h1: number, h2: number): number {
  const d = angleDiffDeg(h1, h2);
  return d < 0 ? -d : d;
}

/**
 * Exact Björn Ottosson Linear sRGB -> OKLab conversion.
 */
export function linearRgbToOklab(r: number, g: number, b: number): Oklab {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return {
    L: 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_,
  };
}

/**
 * Exact Björn Ottosson OKLab -> Linear sRGB conversion.
 */
export function oklabToLinearRgb(L: number, a: number, b: number): Rgb {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  };
}

/** Convert sRGB `[0, 1]` to OKLab. */
export function srgbToOklab(r: number, g: number, b: number): Oklab {
  return linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
}

/** Convert OKLab to clamped sRGB `[0, 1]`, optionally applying luminance-preserving gamut clipping. */
export function oklabToSrgb(L: number, a: number, b: number, clipGamut = true): Rgb {
  const lab = clipGamut ? gamutClipPreserveL(L, a, b) : { L, a, b };
  const lin = oklabToLinearRgb(lab.L, lab.a, lab.b);
  return {
    r: clamp01(linearToSrgb(lin.r)),
    g: clamp01(linearToSrgb(lin.g)),
    b: clamp01(linearToSrgb(lin.b)),
  };
}

/** Convert OKLab `(L, a, b)` to cylindrical OKLCH `(L, C, h)` with `h` in `[0, 360)`. */
export function oklabToOklch(L: number, a: number, b: number): Oklch {
  const C = Math.hypot(a, b);
  const h = C < 1e-7 ? 0 : wrapAngleDeg(Math.atan2(b, a) * RAD_TO_DEG);
  return { L, C, h };
}

/** Convert cylindrical OKLCH `(L, C, h)` to OKLab `(L, a, b)`. */
export function oklchToOklab(L: number, C: number, h: number): Oklab {
  const rad = h * DEG_TO_RAD;
  return {
    L,
    a: C * Math.cos(rad),
    b: C * Math.sin(rad),
  };
}

/** Perceptual Euclidean distance in OKLab space (`Delta E OK`). */
export function deltaEOK(lab1: Oklab, lab2: Oklab): number {
  const dL = lab1.L - lab2.L;
  const da = lab1.a - lab2.a;
  const db = lab1.b - lab2.b;
  return Math.sqrt(dL * dL + da * da + db * db);
}

/** Fast zero-allocation in-gamut check for OKLab in linear sRGB `[0, 1]^3`. */
export function isOklabInGamut(L: number, a: number, b: number, eps = 1e-6): boolean {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  if (r < -eps || r > 1 + eps) return false;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  if (g < -eps || g > 1 + eps) return false;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
  return bl >= -eps && bl <= 1 + eps;
}

/**
 * 6-step binary search chroma soft-clip toward neutral `(L, 0, 0)`.
 * Guarantees the resulting OKLab color lies inside the sRGB gamut while
 * preserving exact perceptual lightness `L` and hue angle `h`.
 */
export function gamutClipPreserveL(L: number, a: number, b: number): Oklab {
  const clampedL = clamp01(L);
  if (clampedL <= 0) return { L: 0, a: 0, b: 0 };
  if (clampedL >= 1) return { L: 1, a: 0, b: 0 };
  if (isOklabInGamut(clampedL, a, b, 1e-7)) {
    return { L: clampedL, a, b };
  }

  // Bound the initial search ceiling near the sRGB chroma envelope (~0.36) so
  // 6 binary-search steps achieve tight precision even for extreme input chroma.
  const c = Math.hypot(a, b);
  let lo = 0;
  let hi = c > 0.38 ? 0.38 / c : 1;

  for (let i = 0; i < 6; i++) {
    const mid = 0.5 * (lo + hi);
    if (isOklabInGamut(clampedL, a * mid, b * mid, 0)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return {
    L: clampedL,
    a: a * lo,
    b: b * lo,
  };
}

/** Dimensions of the precomputed sRGB max-chroma lookup table. */
export const CMAX_L_STEPS = 64;
export const CMAX_H_STEPS = 360;

let cmaxLut: Float32Array | null = null;

function buildCmaxLut(): Float32Array {
  const lut = new Float32Array(CMAX_L_STEPS * CMAX_H_STEPS);
  const cosTable = new Float32Array(CMAX_H_STEPS);
  const sinTable = new Float32Array(CMAX_H_STEPS);

  for (let hi = 0; hi < CMAX_H_STEPS; hi++) {
    const rad = hi * DEG_TO_RAD;
    cosTable[hi] = Math.cos(rad);
    sinTable[hi] = Math.sin(rad);
  }

  // li = 0 (L=0) and li = 63 (L=1) remain 0 because only achromatic black/white exist there.
  for (let li = 1; li < CMAX_L_STEPS - 1; li++) {
    const L = li / (CMAX_L_STEPS - 1);
    const rowOffset = li * CMAX_H_STEPS;
    for (let hi = 0; hi < CMAX_H_STEPS; hi++) {
      const ca = cosTable[hi];
      const sb = sinTable[hi];
      let lo = 0;
      let hiC = 0.38;
      // 14-step binary search -> accuracy < 2.4e-5 in OKLab chroma
      for (let iter = 0; iter < 14; iter++) {
        const mid = 0.5 * (lo + hiC);
        if (isOklabInGamut(L, ca * mid, sb * mid, 0)) {
          lo = mid;
        } else {
          hiC = mid;
        }
      }
      lut[rowOffset + hi] = lo;
    }
  }

  return lut;
}

function getCmaxLut(): Float32Array {
  if (cmaxLut === null) {
    cmaxLut = buildCmaxLut();
  }
  return cmaxLut;
}

/**
 * Look up the maximum in-gamut sRGB chroma `C_max(L, h)` using the precomputed
 * `64 x 360` LUT with bilinear interpolation across lightness and hue.
 */
export function getCmax(L: number, h: number): number {
  if (L <= 0 || L >= 1) return 0;
  const lut = getCmaxLut();

  const u = L * (CMAX_L_STEPS - 1);
  const l0 = Math.floor(u);
  const l1 = l0 + 1 < CMAX_L_STEPS ? l0 + 1 : CMAX_L_STEPS - 1;
  const fl = u - l0;

  const hw = wrapAngleDeg(h);
  const h0 = Math.floor(hw) % CMAX_H_STEPS;
  const h1 = (h0 + 1) % CMAX_H_STEPS;
  const fh = hw - Math.floor(hw);

  const row0 = l0 * CMAX_H_STEPS;
  const row1 = l1 * CMAX_H_STEPS;

  const c00 = lut[row0 + h0];
  const c01 = lut[row0 + h1];
  const c10 = lut[row1 + h0];
  const c11 = lut[row1 + h1];

  const c0 = c00 + (c01 - c00) * fh;
  const c1 = c10 + (c11 - c10) * fh;
  return c0 + (c1 - c0) * fl;
}

/**
 * Relative chroma `C_rel = clamp01(C / C_max(L, h))` in `[0, 1]`.
 * Measures how saturated a color is relative to the maximum possible sRGB chroma
 * at its exact lightness `L` and hue `h`.
 */
export function getRelativeChroma(L: number, C: number, h: number): number {
  if (C <= 0 || L <= 0 || L >= 1) return 0;
  const cMax = getCmax(L, h);
  if (cMax < 1e-5) return 0;
  return clamp01(C / cMax);
}

/**
 * Convert a packed 8-bit RGBA image buffer into a flat SoA `OklabField`.
 * Performs zero per-pixel object allocations for high throughput.
 */
export function rgbaToOklabField(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): OklabField {
  const count = width * height;
  if (rgba.length < count * 4) {
    throw new RangeError(
      `RGBA buffer length (${rgba.length}) is smaller than width*height*4 (${count * 4}).`,
    );
  }

  const L = new Float32Array(count);
  const a = new Float32Array(count);
  const b = new Float32Array(count);
  const C = new Float32Array(count);
  const h = new Float32Array(count);
  const alpha = new Float32Array(count);

  for (let i = 0, p = 0; i < count; i++, p += 4) {
    const rLin = SRGB_U8_TO_LINEAR[rgba[p]];
    const gLin = SRGB_U8_TO_LINEAR[rgba[p + 1]];
    const bLin = SRGB_U8_TO_LINEAR[rgba[p + 2]];

    const l = 0.4122214708 * rLin + 0.5363325363 * gLin + 0.0514459929 * bLin;
    const m = 0.2119034982 * rLin + 0.6806995451 * gLin + 0.1073969566 * bLin;
    const s = 0.0883024619 * rLin + 0.2817188376 * gLin + 0.6299787005 * bLin;

    const l_ = Math.cbrt(l);
    const m_ = Math.cbrt(m);
    const s_ = Math.cbrt(s);

    const Lv = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
    const av = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
    const bv = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;

    const Cv = Math.sqrt(av * av + bv * bv);
    let hv = Cv < 1e-7 ? 0 : Math.atan2(bv, av) * RAD_TO_DEG;
    if (hv < 0) hv += 360;

    L[i] = Lv;
    a[i] = av;
    b[i] = bv;
    C[i] = Cv;
    h[i] = hv;
    alpha[i] = rgba[p + 3] * (1 / 255);
  }

  return { width, height, L, a, b, C, h, alpha };
}

/**
 * Convert an `OklabField` back into an 8-bit `Uint8ClampedArray` RGBA buffer
 * using luminance-preserving gamut clipping with zero per-pixel allocations.
 */
export function oklabFieldToRgba(field: OklabField): Uint8ClampedArray {
  const count = field.width * field.height;
  const rgba = new Uint8ClampedArray(count * 4);
  const { L, a, b, alpha } = field;

  for (let i = 0, p = 0; i < count; i++, p += 4) {
    const Lv = clamp01(L[i]);
    let av = a[i];
    let bv = b[i];

    if (Lv <= 0 || Lv >= 1) {
      av = 0;
      bv = 0;
    } else if (!isOklabInGamut(Lv, av, bv, 1e-7)) {
      const c = Math.sqrt(av * av + bv * bv);
      let lo = 0;
      let hi = c > 0.38 ? 0.38 / c : 1;
      for (let step = 0; step < 6; step++) {
        const mid = 0.5 * (lo + hi);
        if (isOklabInGamut(Lv, av * mid, bv * mid, 0)) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      av *= lo;
      bv *= lo;
    }

    const l_ = Lv + 0.3963377774 * av + 0.2158037573 * bv;
    const m_ = Lv - 0.1055613458 * av - 0.0638541728 * bv;
    const s_ = Lv - 0.0894841775 * av - 1.2914855480 * bv;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;

    rgba[p] = Math.round(clamp01(linearToSrgb(rLin)) * 255);
    rgba[p + 1] = Math.round(clamp01(linearToSrgb(gLin)) * 255);
    rgba[p + 2] = Math.round(clamp01(linearToSrgb(bLin)) * 255);
    rgba[p + 3] = Math.round(clamp01(alpha[i]) * 255);
  }

  return rgba;
}
