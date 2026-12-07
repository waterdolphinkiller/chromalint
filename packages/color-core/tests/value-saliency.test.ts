import { describe, expect, it } from 'vitest';
import {
  analyzeContourMerging,
  analyzeSaliency,
  analyzeValueAndContours,
  analyzeValueGrouping,
  oklabToSrgb,
  oklchToOklab,
  rgbaToOklabField,
} from '../src/index.js';

function oklchToRgbaBytes(L: number, C: number, h: number): [number, number, number] {
  const lab = oklchToOklab(L, C, h);
  const rgb = oklabToSrgb(lab.L, lab.a, lab.b, true);
  return [Math.round(rgb.r * 255), Math.round(rgb.g * 255), Math.round(rgb.b * 255)];
}

function makeSolidRgba(
  width: number,
  height: number,
  rgb: [number, number, number],
  alpha = 255,
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < buf.length; p += 4) {
    buf[p] = rgb[0];
    buf[p + 1] = rgb[1];
    buf[p + 2] = rgb[2];
    buf[p + 3] = alpha;
  }
  return buf;
}

describe('value grouping (3-level Multi-Otsu) & contour merging (Scharr)', () => {
  it('separates clear 3-value bands with high eta >= 0.78 and flags flat midtones with low eta', () => {
    const w = 90;
    const h = 30;
    // Clear 3-band image: L = 0.16, 0.52, 0.88
    const clearBuf = new Uint8ClampedArray(w * h * 4);
    const cDark = oklchToRgbaBytes(0.16, 0.02, 250);
    const cMid = oklchToRgbaBytes(0.52, 0.02, 250);
    const cLight = oklchToRgbaBytes(0.88, 0.02, 60);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const c = x < 30 ? cDark : x < 60 ? cMid : cLight;
        clearBuf[p] = c[0];
        clearBuf[p + 1] = c[1];
        clearBuf[p + 2] = c[2];
        clearBuf[p + 3] = 255;
      }
    }

    const clearRes = analyzeValueGrouping(rgbaToOklabField(clearBuf, w, h));
    expect(clearRes.eta).toBeGreaterThan(0.95);
    expect(clearRes.bandAreas.dark).toBeCloseTo(1 / 3, 2);
    expect(clearRes.bandAreas.mid).toBeCloseTo(1 / 3, 2);
    expect(clearRes.bandAreas.light).toBeCloseTo(1 / 3, 2);
    expect(clearRes.thresholds[0]).toBeGreaterThan(0.16);
    expect(clearRes.thresholds[0]).toBeLessThan(0.52);
    expect(clearRes.thresholds[1]).toBeGreaterThan(0.52);
    expect(clearRes.thresholds[1]).toBeLessThan(0.88);

    // Uniform flat image has eta === 0
    const flatBuf = makeSolidRgba(40, 40, oklchToRgbaBytes(0.5, 0.04, 120));
    const flatRes = analyzeValueGrouping(rgbaToOklabField(flatBuf, 40, 40));
    expect(flatRes.eta).toBeLessThan(0.65);
  });

  it('triggers high mergeRatio & hotspot pin on equal-L red/blue boundary, low mergeRatio when L differs', () => {
    const w = 64;
    const h = 64;

    // Case A: Equal-luminance red (L=0.56) vs equal-luminance blue (L=0.56)
    const eqRed = oklchToRgbaBytes(0.56, 0.16, 28);
    const eqBlue = oklchToRgbaBytes(0.56, 0.16, 255);
    const mergedBuf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const c = x < w / 2 ? eqRed : eqBlue;
        mergedBuf[p] = c[0];
        mergedBuf[p + 1] = c[1];
        mergedBuf[p + 2] = c[2];
        mergedBuf[p + 3] = 255;
      }
    }

    const merged = analyzeContourMerging(rgbaToOklabField(mergedBuf, w, h), { mode: 'character' });
    expect(merged.mergeRatio).toBeGreaterThan(0.85);
    expect(merged.hotspots.length).toBeGreaterThanOrEqual(1);
    expect(merged.hotspots[0].x).toBeGreaterThan(0.45);
    expect(merged.hotspots[0].x).toBeLessThan(0.55);

    // Case B: High luminance separation light red (L=0.78) vs dark blue (L=0.30)
    const lightRed = oklchToRgbaBytes(0.78, 0.12, 28);
    const darkBlue = oklchToRgbaBytes(0.3, 0.12, 255);
    const clearBuf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const c = x < w / 2 ? lightRed : darkBlue;
        clearBuf[p] = c[0];
        clearBuf[p + 1] = c[1];
        clearBuf[p + 2] = c[2];
        clearBuf[p + 3] = 255;
      }
    }

    const combined = analyzeValueAndContours(rgbaToOklabField(clearBuf, w, h));
    expect(combined.mergeRatio).toBeLessThan(0.1);
    expect(combined.hotspots.length).toBe(0);
    expect(combined.eta).toBeGreaterThan(0.95);
  });
});

describe('chroma saliency & focus competition index (FCI)', () => {
  function paintDot(
    buf: Uint8ClampedArray,
    width: number,
    height: number,
    cx: number,
    cy: number,
    radius: number,
    rgb: [number, number, number],
  ) {
    const r2 = radius * radius;
    for (let y = Math.max(0, cy - radius); y <= Math.min(height - 1, cy + radius); y++) {
      for (let x = Math.max(0, cx - radius); x <= Math.min(width - 1, cx + radius); x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) {
          const p = (y * width + x) * 4;
          buf[p] = rgb[0];
          buf[p + 1] = rgb[1];
          buf[p + 2] = rgb[2];
          buf[p + 3] = 255;
        }
      }
    }
  }

  it('distinguishes a single clear neon focal point (fci = 0) from 5 competing neon dots (high fci)', () => {
    const w = 128;
    const h = 128;
    const mutedBg = oklchToRgbaBytes(0.45, 0.02, 230);
    const neonCyan: [number, number, number] = [0, 255, 240];
    const neonMagenta: [number, number, number] = [255, 0, 210];

    // Single neon dot at center
    const singleBuf = makeSolidRgba(w, h, mutedBg);
    paintDot(singleBuf, w, h, 64, 64, 6, neonMagenta);

    const single = analyzeSaliency(rgbaToOklabField(singleBuf, w, h));
    expect(single.peakCount).toBe(1);
    expect(single.fci).toBe(0);
    expect(single.hotspots.length).toBe(1);
    expect(single.hotspots[0].x).toBeCloseTo(0.5, 1);
    expect(single.hotspots[0].y).toBeCloseTo(0.5, 1);

    // 5 widely spaced competing neon dots
    const fiveBuf = makeSolidRgba(w, h, mutedBg);
    const centers: Array<[number, number]> = [
      [24, 24],
      [104, 24],
      [64, 64],
      [24, 104],
      [104, 104],
    ];
    for (let i = 0; i < centers.length; i++) {
      paintDot(fiveBuf, w, h, centers[i][0], centers[i][1], 6, i % 2 === 0 ? neonMagenta : neonCyan);
    }

    const five = analyzeSaliency(rgbaToOklabField(fiveBuf, w, h));
    expect(five.peakCount).toBe(5);
    expect(five.fci).toBeGreaterThan(0.95);
    expect(five.hotspots.length).toBe(5);
    expect(five.highChromaRatio).toBeGreaterThan(single.highChromaRatio);
  });
});
