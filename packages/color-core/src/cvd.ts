/**
 * @module cvd
 * Color Vision Deficiency (Machado 2009 linear-RGB simulation) and low-end display /
 * outdoor readability simulation (`tn65srgb`, `sunlight`).
 */

import {
  type Oklab,
  type Rgb,
  clamp01,
  deltaEOK,
  linearRgbToOklab,
  linearToSrgb,
  oklabToLinearRgb,
  srgbToLinear,
} from './oklab.js';

export type CvdMode =
  | 'normal'
  | 'protanopia'
  | 'deuteranopia'
  | 'tritanopia'
  | 'tn65srgb'
  | 'sunlight';

/** 3x3 row-major matrix in linear sRGB space. */
type Mat3 = readonly [
  number, number, number,
  number, number, number,
  number, number, number,
];

/**
 * Machado, Oliveira & Fernandes (2009) IEEE TVCG physiologically-based
 * dichromacy simulation matrices (severity = 1.0) in linear sRGB.
 * Every row sums to 1.0 to preserve the D65 white point.
 */
const MACHADO_PROTANOPIA: Mat3 = [
  0.152286, 1.052583, -0.204868,
  0.114503, 0.786281, 0.099216,
  -0.003882, -0.048116, 1.051998,
];

const MACHADO_DEUTERANOPIA: Mat3 = [
  0.367322, 0.860646, -0.227968,
  0.280085, 0.672501, 0.047413,
  -0.011820, 0.042940, 0.968881,
];

const MACHADO_TRITANOPIA: Mat3 = [
  1.255528, -0.076749, -0.178779,
  -0.078411, 0.930809, 0.147602,
  0.004733, 0.691367, 0.303900,
];

const IDENTITY_MAT3: Mat3 = [
  1, 0, 0,
  0, 1, 0,
  0, 0, 1,
];

/** Lookup table mapping 8-bit sRGB `[0..255]` directly to linear light `[0, 1]`. */
const SRGB_U8_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  SRGB_U8_TO_LINEAR[i] = srgbToLinear(i / 255);
}

/**
 * Return the 3x3 linear-RGB matrix for a dichromacy mode interpolated at `severity in [0, 1]`.
 */
export function getCvdMatrix(
  mode: 'normal' | 'protanopia' | 'deuteranopia' | 'tritanopia',
  severity = 1,
): Mat3 {
  const s = clamp01(severity);
  if (mode === 'normal' || s <= 0) return IDENTITY_MAT3;

  const base =
    mode === 'protanopia'
      ? MACHADO_PROTANOPIA
      : mode === 'deuteranopia'
        ? MACHADO_DEUTERANOPIA
        : MACHADO_TRITANOPIA;

  if (s >= 1) return base;
  const inv = 1 - s;
  return [
    inv + s * base[0], s * base[1], s * base[2],
    s * base[3], inv + s * base[4], s * base[5],
    s * base[6], s * base[7], inv + s * base[8],
  ];
}

/**
 * Simulate CVD or display degradation in **linear sRGB** `[0, 1]`.
 */
export function simulateCvdLinearRgb(
  r: number,
  g: number,
  b: number,
  mode: CvdMode,
  severity = 1,
): Rgb {
  const s = clamp01(severity);
  const rl = clamp01(r);
  const gl = clamp01(g);
  const bl = clamp01(b);

  if (mode === 'normal' || s <= 0) {
    return { r: rl, g: gl, b: bl };
  }

  if (mode === 'protanopia' || mode === 'deuteranopia' || mode === 'tritanopia') {
    const m = getCvdMatrix(mode, s);
    return {
      r: clamp01(m[0] * rl + m[1] * gl + m[2] * bl),
      g: clamp01(m[3] * rl + m[4] * gl + m[5] * bl),
      b: clamp01(m[6] * rl + m[7] * gl + m[8] * bl),
    };
  }

  if (mode === 'tn65srgb') {
    // 65% sRGB low-end TN monitor: ~35% linear gamut compression toward Rec.709 luma,
    // slight black-floor lift, and midtone gamma washout.
    const y = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
    const satScale = 1 - 0.35 * s;
    const floorLift = 0.015 * s;
    const gain = 1 - 0.04 * s;
    const r1 = clamp01(floorLift + gain * (y + satScale * (rl - y)));
    const g1 = clamp01(floorLift + gain * (y + satScale * (gl - y)));
    const b1 = clamp01(floorLift + gain * (y + satScale * (bl - y)));
    const gammaExp = 1 - 0.12 * s;
    return {
      r: srgbToLinear(Math.pow(clamp01(linearToSrgb(r1)), gammaExp)),
      g: srgbToLinear(Math.pow(clamp01(linearToSrgb(g1)), gammaExp)),
      b: srgbToLinear(Math.pow(clamp01(linearToSrgb(b1)), gammaExp)),
    };
  }

  // 'sunlight': mobile outdoor ambient glare veiling reflection & contrast compression.
  const y = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
  const satScale = 1 - 0.22 * s;
  const glare = 0.18 * s;
  const range = (1 - glare) * (1 - 0.14 * s);
  return {
    r: clamp01(glare + range * (y + satScale * (rl - y))),
    g: clamp01(glare + range * (y + satScale * (gl - y))),
    b: clamp01(glare + range * (y + satScale * (bl - y))),
  };
}

/**
 * Simulate CVD or display degradation on gamma-encoded **sRGB** `[0, 1]`.
 */
export function simulateCvdRgb(
  r: number,
  g: number,
  b: number,
  mode: CvdMode,
  severity = 1,
): Rgb {
  if (mode === 'normal' || severity <= 0) {
    return { r: clamp01(r), g: clamp01(g), b: clamp01(b) };
  }
  const lin = simulateCvdLinearRgb(
    srgbToLinear(clamp01(r)),
    srgbToLinear(clamp01(g)),
    srgbToLinear(clamp01(b)),
    mode,
    severity,
  );
  return {
    r: clamp01(linearToSrgb(lin.r)),
    g: clamp01(linearToSrgb(lin.g)),
    b: clamp01(linearToSrgb(lin.b)),
  };
}

/**
 * Simulate an OKLab color under the given CVD / display mode and return its
 * perceived OKLab coordinates.
 */
export function simulateCvdOklab(lab: Oklab, mode: CvdMode, severity = 1): Oklab {
  if (mode === 'normal' || severity <= 0) return { L: lab.L, a: lab.a, b: lab.b };
  const lin = oklabToLinearRgb(lab.L, lab.a, lab.b);
  const sim = simulateCvdLinearRgb(lin.r, lin.g, lin.b, mode, severity);
  return linearRgbToOklab(sim.r, sim.g, sim.b);
}

/**
 * Perceptual OKLab distance `Delta E OK` between two colors as perceived under a
 * given CVD / low-end screen simulation mode.
 */
export function deltaEOKCvd(
  lab1: Oklab,
  lab2: Oklab,
  mode: CvdMode,
  severity = 1,
): number {
  if (mode === 'normal' || severity <= 0) {
    return deltaEOK(lab1, lab2);
  }
  const sim1 = simulateCvdOklab(lab1, mode, severity);
  const sim2 = simulateCvdOklab(lab2, mode, severity);
  return deltaEOK(sim1, sim2);
}

/**
 * Batch-simulate CVD or display degradation on an RGBA image buffer with zero
 * per-pixel heap allocations.
 */
export function simulateCvdRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  mode: CvdMode,
  severity = 1,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  const s = clamp01(severity);
  if (mode === 'normal' || s <= 0) {
    out.set(rgba);
    return out;
  }

  if (mode === 'protanopia' || mode === 'deuteranopia' || mode === 'tritanopia') {
    const m = getCvdMatrix(mode, s);
    const m0 = m[0], m1 = m[1], m2 = m[2];
    const m3 = m[3], m4 = m[4], m5 = m[5];
    const m6 = m[6], m7 = m[7], m8 = m[8];

    for (let p = 0; p < rgba.length; p += 4) {
      const rl = SRGB_U8_TO_LINEAR[rgba[p]];
      const gl = SRGB_U8_TO_LINEAR[rgba[p + 1]];
      const bl = SRGB_U8_TO_LINEAR[rgba[p + 2]];

      const sr = clamp01(m0 * rl + m1 * gl + m2 * bl);
      const sg = clamp01(m3 * rl + m4 * gl + m5 * bl);
      const sb = clamp01(m6 * rl + m7 * gl + m8 * bl);

      out[p] = Math.round(clamp01(linearToSrgb(sr)) * 255);
      out[p + 1] = Math.round(clamp01(linearToSrgb(sg)) * 255);
      out[p + 2] = Math.round(clamp01(linearToSrgb(sb)) * 255);
      out[p + 3] = rgba[p + 3];
    }
    return out;
  }

  if (mode === 'tn65srgb') {
    const satScale = 1 - 0.35 * s;
    const floorLift = 0.015 * s;
    const gain = 1 - 0.04 * s;
    const gammaExp = 1 - 0.12 * s;
    for (let p = 0; p < rgba.length; p += 4) {
      const rl = SRGB_U8_TO_LINEAR[rgba[p]];
      const gl = SRGB_U8_TO_LINEAR[rgba[p + 1]];
      const bl = SRGB_U8_TO_LINEAR[rgba[p + 2]];
      const y = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;

      const r1 = clamp01(floorLift + gain * (y + satScale * (rl - y)));
      const g1 = clamp01(floorLift + gain * (y + satScale * (gl - y)));
      const b1 = clamp01(floorLift + gain * (y + satScale * (bl - y)));

      out[p] = Math.round(Math.pow(clamp01(linearToSrgb(r1)), gammaExp) * 255);
      out[p + 1] = Math.round(Math.pow(clamp01(linearToSrgb(g1)), gammaExp) * 255);
      out[p + 2] = Math.round(Math.pow(clamp01(linearToSrgb(b1)), gammaExp) * 255);
      out[p + 3] = rgba[p + 3];
    }
    return out;
  }

  // 'sunlight'
  const satScale = 1 - 0.22 * s;
  const glare = 0.18 * s;
  const range = (1 - glare) * (1 - 0.14 * s);
  for (let p = 0; p < rgba.length; p += 4) {
    const rl = SRGB_U8_TO_LINEAR[rgba[p]];
    const gl = SRGB_U8_TO_LINEAR[rgba[p + 1]];
    const bl = SRGB_U8_TO_LINEAR[rgba[p + 2]];
    const y = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;

    const sr = clamp01(glare + range * (y + satScale * (rl - y)));
    const sg = clamp01(glare + range * (y + satScale * (gl - y)));
    const sb = clamp01(glare + range * (y + satScale * (bl - y)));

    out[p] = Math.round(clamp01(linearToSrgb(sr)) * 255);
    out[p + 1] = Math.round(clamp01(linearToSrgb(sg)) * 255);
    out[p + 2] = Math.round(clamp01(linearToSrgb(sb)) * 255);
    out[p + 3] = rgba[p + 3];
  }
  return out;
}
