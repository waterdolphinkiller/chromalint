import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import {
  type HarmonyType,
  analyzeGamutAndHarmony,
  analyzeSilhouetteSeparation,
  computeConvexHull2D,
  computePolygonArea2D,
  oklabToSrgb,
  oklchToOklab,
  rgbaToOklabField,
} from '../src/index.js';

function oklchBytes(L: number, C: number, h: number): [number, number, number] {
  const lab = oklchToOklab(L, C, h);
  const rgb = oklabToSrgb(lab.L, lab.a, lab.b, true);
  return [Math.round(rgb.r * 255), Math.round(rgb.g * 255), Math.round(rgb.b * 255)];
}

function makeStripeImage(
  colors: Array<[number, number, number]>,
  stripeWidth = 20,
  height = 20,
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const width = colors.length * stripeWidth;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = colors[Math.floor(x / stripeWidth)];
      const p = (y * width + x) * 4;
      rgba[p] = c[0];
      rgba[p + 1] = c[1];
      rgba[p + 2] = c[2];
      rgba[p + 3] = 255;
    }
  }
  return { rgba, width, height };
}

describe('inverse gamut wheel, convex hull & harmony fitting', () => {
  it('computes 2D Monotone Chain convex hull and Shoelace area accurately', () => {
    const pts = [
      { a: 0, b: 0 },
      { a: 2, b: 0 },
      { a: 2, b: 2 },
      { a: 0, b: 2 },
      { a: 1, b: 1 },
      { a: 0.5, b: 1.5 },
    ];
    const hull = computeConvexHull2D(pts);
    expect(hull.length).toBe(4);
    expect(computePolygonArea2D(hull)).toBeCloseTo(4, 6);
  });

  it('distinguishes narrow gamut footprint from wide rainbow gamut footprint', () => {
    const narrow = makeStripeImage([
      oklchBytes(0.55, 0.04, 210),
      oklchBytes(0.62, 0.05, 225),
      oklchBytes(0.48, 0.03, 195),
    ]);
    const narrowRes = analyzeGamutAndHarmony(
      rgbaToOklabField(narrow.rgba, narrow.width, narrow.height),
    );
    expect(narrowRes.gamutAreaRatio).toBeLessThan(0.1);

    const wide = makeStripeImage([
      [255, 0, 0],
      [255, 255, 0],
      [0, 255, 0],
      [0, 255, 255],
      [0, 0, 255],
      [255, 0, 255],
    ]);
    const wideRes = analyzeGamutAndHarmony(rgbaToOklabField(wide.rgba, wide.width, wide.height));
    expect(wideRes.gamutAreaRatio).toBeGreaterThan(0.75);
    expect(wideRes.densityGrid.length).toBe(72 * 24);
  });

  it('fits all 5 classic harmonies and flags >28 deg outliers', () => {
    const cases: Array<{ expected: HarmonyType; hues: number[] }> = [
      { expected: 'monochromatic', hues: [40] },
      { expected: 'analogous', hues: [10, 40, 70] },
      { expected: 'complementary', hues: [30, 210] },
      { expected: 'split-complementary', hues: [20, 170, 230] },
      { expected: 'triadic', hues: [15, 135, 255] },
    ];

    for (const tc of cases) {
      const stripes = tc.hues.map((hue) => oklchBytes(0.62, 0.12, hue));
      const img = makeStripeImage(stripes, 20, 20);
      const res = analyzeGamutAndHarmony(rgbaToOklabField(img.rgba, img.width, img.height));
      expect(res.bestHarmony).toBe(tc.expected);
      expect(res.fitScore).toBeGreaterThan(0.85);
      expect(res.outlierRatio).toBeLessThan(0.05);
    }

    // Add a small off-harmony outlier stripe (120° away from monochromatic hue 30°)
    const withOutlier = makeStripeImage(
      [
        oklchBytes(0.62, 0.12, 30),
        oklchBytes(0.62, 0.12, 30),
        oklchBytes(0.62, 0.12, 30),
        oklchBytes(0.62, 0.12, 30),
        oklchBytes(0.62, 0.12, 30),
        oklchBytes(0.62, 0.12, 30),
        oklchBytes(0.62, 0.12, 30),
        oklchBytes(0.62, 0.12, 30),
        oklchBytes(0.62, 0.12, 30),
        oklchBytes(0.62, 0.12, 150), // 10% outlier
      ],
      10,
      20,
    );
    const outRes = analyzeGamutAndHarmony(
      rgbaToOklabField(withOutlier.rgba, withOutlier.width, withOutlier.height),
    );
    expect(outRes.outlierRatio).toBeGreaterThan(0.05);
    expect(outRes.outlierPixelCount).toBeGreaterThan(0);
  });
});

describe('dual-layer Game Art silhouette separation & performance', () => {
  function makeCircleSprite(
    size: number,
    rgb: [number, number, number],
  ): { rgba: Uint8ClampedArray; width: number; height: number } {
    const rgba = new Uint8ClampedArray(size * size * 4);
    const cx = size * 0.5;
    const cy = size * 0.5;
    const r2 = (size * 0.36) ** 2;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) {
          const p = (y * size + x) * 4;
          rgba[p] = rgb[0];
          rgba[p + 1] = rgb[1];
          rgba[p + 2] = rgb[2];
          rgba[p + 3] = 255;
        }
      }
    }
    return { rgba, width: size, height: size };
  }

  function makeBackgroundField(
    width: number,
    height: number,
    rgb: [number, number, number],
  ) {
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < rgba.length; p += 4) {
      rgba[p] = rgb[0];
      rgba[p + 1] = rgb[1];
      rgba[p + 2] = rgb[2];
      rgba[p + 3] = 255;
    }
    return rgbaToOklabField(rgba, width, height);
  }

  it('flags dark sprite melting into dark background as danger and passes light sprite as safe', () => {
    const bgDark = makeBackgroundField(256, 256, oklchBytes(0.22, 0.04, 250));
    const spriteDark = makeCircleSprite(96, oklchBytes(0.24, 0.05, 240));
    const spriteLight = makeCircleSprite(96, oklchBytes(0.86, 0.08, 70));

    const meltRes = analyzeSilhouetteSeparation(bgDark, spriteDark, {
      offsetX: 80,
      offsetY: 80,
      scale: 1,
    });
    expect(meltRes.deltaLSilhouette).toBeLessThan(0.05);
    expect(meltRes.meltPerimeterRatio).toBeGreaterThan(0.9);
    const dangerCount = meltRes.riskPoints.filter((pt) => pt.risk === 'danger').length;
    expect(dangerCount).toBe(meltRes.riskPoints.length);

    const passRes = analyzeSilhouetteSeparation(bgDark, spriteLight, {
      offsetX: 80,
      offsetY: 80,
      scale: 1,
    });
    expect(passRes.deltaLSilhouette).toBeGreaterThan(0.55);
    expect(passRes.meltPerimeterRatio).toBe(0);
    const safeCount = passRes.riskPoints.filter((pt) => pt.risk === 'safe').length;
    expect(safeCount).toBe(passRes.riskPoints.length);
  });

  it('catches CVD-unsafe equal-luminance red sprite on green background', () => {
    const bgGreen = makeBackgroundField(200, 200, oklchBytes(0.62, 0.14, 142));
    const spriteRed = makeCircleSprite(80, oklchBytes(0.62, 0.16, 28));

    const res = analyzeSilhouetteSeparation(bgGreen, spriteRed, {
      offsetX: 60,
      offsetY: 60,
      scale: 1,
    });
    expect(res.deltaLSilhouette).toBeLessThan(0.05);
    expect(res.minCvdDeltaE).toBeLessThan(0.1);
    expect(['protanopia', 'deuteranopia']).toContain(res.worstCvdMode);
  });

  it('runs in < 8ms for a 128x128 sprite over a 1024x576 background', () => {
    const bg = makeBackgroundField(1024, 576, oklchBytes(0.26, 0.05, 245));
    const sprite = makeCircleSprite(128, oklchBytes(0.82, 0.1, 65));

    // Warm up JIT
    for (let i = 0; i < 3; i++) {
      analyzeSilhouetteSeparation(bg, sprite, { offsetX: 400 + i * 5, offsetY: 200, scale: 1 });
    }

    const runs = 10;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) {
      analyzeSilhouetteSeparation(bg, sprite, { offsetX: 400 + i * 4, offsetY: 220, scale: 1 });
    }
    const avgMs = (performance.now() - t0) / runs;

    expect(avgMs).toBeLessThan(8);
  });
});
