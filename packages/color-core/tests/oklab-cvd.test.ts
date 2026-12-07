import { describe, expect, it } from 'vitest';
import {
  absAngleDiffDeg,
  angleDiffDeg,
  deltaEOK,
  deltaEOKCvd,
  downsampleRgba,
  gamutClipPreserveL,
  getCmax,
  getRelativeChroma,
  isOklabInGamut,
  linearRgbToOklab,
  linearToSrgb,
  oklabFieldToRgba,
  oklabToLinearRgb,
  oklabToOklch,
  oklabToSrgb,
  oklchToOklab,
  resizeRgba,
  rgbaToOklabField,
  simulateCvdRgb,
  simulateCvdRgba,
  srgbToLinear,
  srgbToOklab,
  wrapAngleDeg,
} from '../src/index.js';

describe('oklab conversions & gamut clipping', () => {
  it('roundtrips sRGB EOTF accurately across [0, 1] and preserves sign', () => {
    const samples = [0, 0.01, 0.04045, 0.1, 0.25, 0.5, 0.75, 1];
    for (const c of samples) {
      const lin = srgbToLinear(c);
      const back = linearToSrgb(lin);
      expect(Math.abs(back - c)).toBeLessThan(1e-6);
    }
    expect(srgbToLinear(-0.5)).toBeCloseTo(-srgbToLinear(0.5), 6);
    expect(linearToSrgb(-0.2)).toBeCloseTo(-linearToSrgb(0.2), 6);
  });

  it('roundtrips sRGB <-> OKLab <-> OKLCH with < 1e-4 accuracy', () => {
    // Anchor checks: black and white
    const black = srgbToOklab(0, 0, 0);
    expect(black.L).toBeCloseTo(0, 6);
    expect(black.a).toBeCloseTo(0, 6);
    expect(black.b).toBeCloseTo(0, 6);

    const white = srgbToOklab(1, 1, 1);
    expect(white.L).toBeCloseTo(1, 5);
    expect(Math.abs(white.a)).toBeLessThan(1e-5);
    expect(Math.abs(white.b)).toBeLessThan(1e-5);

    // Exhaustive 9x9x9 sRGB cube roundtrip
    let maxErr = 0;
    for (let ri = 0; ri <= 8; ri++) {
      for (let gi = 0; gi <= 8; gi++) {
        for (let bi = 0; bi <= 8; bi++) {
          const r = ri / 8;
          const g = gi / 8;
          const b = bi / 8;
          const lab = srgbToOklab(r, g, b);
          const lch = oklabToOklch(lab.L, lab.a, lab.b);
          const labBack = oklchToOklab(lch.L, lch.C, lch.h);
          const rgbBack = oklabToSrgb(labBack.L, labBack.a, labBack.b, false);

          maxErr = Math.max(
            maxErr,
            Math.abs(rgbBack.r - r),
            Math.abs(rgbBack.g - g),
            Math.abs(rgbBack.b - b),
          );
        }
      }
    }
    expect(maxErr).toBeLessThan(1e-4);

    // Linear RGB <-> OKLab direct roundtrip
    const linIn = { r: 0.31, g: 0.62, b: 0.19 };
    const lab = linearRgbToOklab(linIn.r, linIn.g, linIn.b);
    const linOut = oklabToLinearRgb(lab.L, lab.a, lab.b);
    expect(Math.abs(linOut.r - linIn.r)).toBeLessThan(1e-5);
    expect(Math.abs(linOut.g - linIn.g)).toBeLessThan(1e-5);
    expect(Math.abs(linOut.b - linIn.b)).toBeLessThan(1e-5);
  });

  it('gamutClipPreserveL preserves lightness |L_out - L_in| < 0.002 and stays in sRGB gamut', () => {
    const LValues = [0.15, 0.35, 0.55, 0.75, 0.9];
    const hues = [0, 30, 60, 110, 145, 195, 250, 315];

    for (const L of LValues) {
      for (const h of hues) {
        // Deliberately push chroma far outside sRGB gamut
        const outOfGamut = oklchToOklab(L, 0.42, h);
        expect(isOklabInGamut(outOfGamut.L, outOfGamut.a, outOfGamut.b)).toBe(false);

        const clipped = gamutClipPreserveL(outOfGamut.L, outOfGamut.a, outOfGamut.b);
        expect(isOklabInGamut(clipped.L, clipped.a, clipped.b, 1e-5)).toBe(true);

        // Convert to sRGB and back to OKLab to verify no luminance jump occurs
        const srgb = oklabToSrgb(clipped.L, clipped.a, clipped.b, false);
        const remeasured = srgbToOklab(srgb.r, srgb.g, srgb.b);
        expect(Math.abs(remeasured.L - L)).toBeLessThan(0.002);

        // Hue direction is preserved
        const lchClipped = oklabToOklch(clipped.L, clipped.a, clipped.b);
        if (lchClipped.C > 1e-3) {
          expect(absAngleDiffDeg(lchClipped.h, h)).toBeLessThan(0.5);
        }
      }
    }
  });

  it('precomputed 64x360 getCmax and getRelativeChroma behave accurately', () => {
    expect(getCmax(0, 45)).toBe(0);
    expect(getCmax(1, 45)).toBe(0);

    // Pure sRGB primaries should have relative chroma very close to 1.0
    const primaries: Array<[number, number, number]> = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 0],
      [0, 1, 1],
      [1, 0, 1],
    ];
    for (const [r, g, b] of primaries) {
      const lab = srgbToOklab(r, g, b);
      const lch = oklabToOklch(lab.L, lab.a, lab.b);
      const cRel = getRelativeChroma(lch.L, lch.C, lch.h);
      expect(cRel).toBeGreaterThan(0.95);
      expect(cRel).toBeLessThanOrEqual(1);
    }

    // Neutral gray has relative chroma 0
    const gray = srgbToOklab(0.5, 0.5, 0.5);
    const grayLch = oklabToOklch(gray.L, gray.a, gray.b);
    expect(getRelativeChroma(grayLch.L, grayLch.C, grayLch.h)).toBeLessThan(1e-3);
  });

  it('wraps angles, computes signed diffs, and batch converts RGBA fields', () => {
    expect(wrapAngleDeg(-30)).toBe(330);
    expect(wrapAngleDeg(390)).toBe(30);
    expect(angleDiffDeg(350, 10)).toBeCloseTo(20, 6);
    expect(angleDiffDeg(10, 350)).toBeCloseTo(-20, 6);
    expect(absAngleDiffDeg(355, 5)).toBeCloseTo(10, 6);

    const rgba = new Uint8ClampedArray([
      255, 64, 32, 255,
      32, 180, 220, 128,
      128, 128, 128, 0,
      240, 230, 50, 255,
    ]);
    const field = rgbaToOklabField(rgba, 2, 2);
    expect(field.width).toBe(2);
    expect(field.height).toBe(2);
    expect(field.alpha[1]).toBeCloseTo(128 / 255, 4);
    expect(field.alpha[2]).toBe(0);

    const ref0 = srgbToOklab(255 / 255, 64 / 255, 32 / 255);
    expect(deltaEOK({ L: field.L[0], a: field.a[0], b: field.b[0] }, ref0)).toBeLessThan(1e-5);

    const back = oklabFieldToRgba(field);
    for (let i = 0; i < rgba.length; i++) {
      expect(Math.abs(back[i] - rgba[i])).toBeLessThanOrEqual(1);
    }
  });
});

describe('cvd & low-end screen simulation', () => {
  it('preserves white/neutral point and collapses red-green under protanopia/deuteranopia', () => {
    const modes = ['protanopia', 'deuteranopia', 'tritanopia'] as const;
    for (const mode of modes) {
      const white = simulateCvdRgb(1, 1, 1, mode, 1);
      expect(white.r).toBeCloseTo(1, 4);
      expect(white.g).toBeCloseTo(1, 4);
      expect(white.b).toBeCloseTo(1, 4);

      const id = simulateCvdRgb(0.8, 0.2, 0.4, mode, 0);
      expect(id.r).toBeCloseTo(0.8, 5);
      expect(id.g).toBeCloseTo(0.2, 5);
      expect(id.b).toBeCloseTo(0.4, 5);
    }

    // Equal-luminance red vs green collapses drastically under deuteranopia
    const red = oklabToSrgb(0.62, 0.16, 0.08);
    const green = oklabToSrgb(0.62, -0.14, 0.08);
    const labRed = srgbToOklab(red.r, red.g, red.b);
    const labGreen = srgbToOklab(green.r, green.g, green.b);

    const normalDE = deltaEOK(labRed, labGreen);
    const deutanDE = deltaEOKCvd(labRed, labGreen, 'deuteranopia', 1);
    expect(normalDE).toBeGreaterThan(0.22);
    expect(deutanDE).toBeLessThan(normalDE * 0.35);

    // Blue vs yellow-green collapses under tritanopia relative to normal vision
    const blue = oklabToSrgb(0.55, -0.02, -0.14);
    const olive = oklabToSrgb(0.55, -0.02, 0.10);
    const labBlue = srgbToOklab(blue.r, blue.g, blue.b);
    const labOlive = srgbToOklab(olive.r, olive.g, olive.b);
    expect(deltaEOKCvd(labBlue, labOlive, 'tritanopia', 1)).toBeLessThan(
      deltaEOK(labBlue, labOlive) * 0.6,
    );
  });

  it('simulates tn65srgb desaturation and sunlight glare compression consistently in batch mode', () => {
    const saturatedRed = srgbToOklab(0.95, 0.1, 0.1);
    const tnRgb = simulateCvdRgb(0.95, 0.1, 0.1, 'tn65srgb', 1);
    const tnLab = srgbToOklab(tnRgb.r, tnRgb.g, tnRgb.b);
    expect(Math.hypot(tnLab.a, tnLab.b)).toBeLessThan(Math.hypot(saturatedRed.a, saturatedRed.b));

    const darkShadow = simulateCvdRgb(0.05, 0.05, 0.05, 'sunlight', 1);
    expect(darkShadow.r).toBeGreaterThan(0.35);

    const buf = new Uint8ClampedArray([242, 26, 26, 255, 13, 13, 13, 200]);
    const simBuf = simulateCvdRgba(buf, 'deuteranopia', 1);
    const single = simulateCvdRgb(242 / 255, 26 / 255, 26 / 255, 'deuteranopia', 1);
    expect(Math.abs(simBuf[0] - Math.round(single.r * 255))).toBeLessThanOrEqual(1);
    expect(Math.abs(simBuf[1] - Math.round(single.g * 255))).toBeLessThanOrEqual(1);
    expect(simBuf[7]).toBe(200);
  });
});

describe('resizeRgba & downsampleRgba', () => {
  it('downsamples without dark alpha fringing and respects maxDimension', () => {
    // 4x4 image: left 2 cols opaque bright red, right 2 cols transparent black
    const w = 4;
    const h = 4;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        if (x < 2) {
          rgba[p] = 250;
          rgba[p + 1] = 20;
          rgba[p + 2] = 20;
          rgba[p + 3] = 255;
        }
      }
    }

    const down = downsampleRgba(rgba, w, h, 2);
    expect(down.width).toBe(2);
    expect(down.height).toBe(2);
    // Left col remains pure red
    expect(down.rgba[0]).toBe(250);
    expect(down.rgba[3]).toBe(255);
    // Right col remains transparent
    expect(down.rgba[7]).toBe(0);

    // Downsample to 1x1: premultiplied averaging keeps RGB = (250, 20, 20) at ~50% alpha, not dark (125, 10, 10)
    const one = resizeRgba(rgba, w, h, 1, 1);
    expect(one.rgba[0]).toBe(250);
    expect(one.rgba[1]).toBe(20);
    expect(one.rgba[2]).toBe(20);
    expect(one.rgba[3]).toBe(128);
  });
});
