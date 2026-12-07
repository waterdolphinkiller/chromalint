import { describe, expect, it } from 'vitest';
import {
  computeCloudGamutCoveragePercent,
  sampleImageBufferToOklabCloud,
} from '../oklab-solid-3d';

describe('oklab-solid-3d sampling helpers', () => {
  it('skips transparent pixels (alpha < 128) and caps output at maxPoints', () => {
    const width = 64;
    const height = 64;
    const rgba = new Uint8ClampedArray(width * height * 4);

    // Top half transparent (alpha = 60), bottom half opaque warm red/gold gradient
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = Math.round((x / width) * 255);
        rgba[idx + 1] = Math.round((y / height) * 200);
        rgba[idx + 2] = 90;
        rgba[idx + 3] = y < height / 2 ? 60 : 255;
      }
    }

    const samples = sampleImageBufferToOklabCloud(rgba, width, height, 200);
    expect(samples.length).toBeGreaterThan(0);
    expect(samples.length).toBeLessThanOrEqual(200);

    // Every sampled pixel must come from opaque bottom half (g >= 100)
    for (const s of samples) {
      expect(s.g).toBeGreaterThanOrEqual(95);
      expect(s.L).toBeGreaterThanOrEqual(0);
      expect(s.L).toBeLessThanOrEqual(1);
    }
  });

  it('applies optional gradeFn transform to move OKLab coordinates live', () => {
    const width = 32;
    const height = 32;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const idx = i * 4;
      rgba[idx] = 180;
      rgba[idx + 1] = 80;
      rgba[idx + 2] = 60;
      rgba[idx + 3] = 255;
    }

    const rawCloud = sampleImageBufferToOklabCloud(rgba, width, height, 100);
    const desatCloud = sampleImageBufferToOklabCloud(rgba, width, height, 100, (r, g, b) => {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      return [lum, lum, lum];
    });

    expect(rawCloud.length).toBe(100);
    expect(desatCloud.length).toBe(100);
    const rawChroma = Math.hypot(rawCloud[0]!.a, rawCloud[0]!.b);
    const desatChroma = Math.hypot(desatCloud[0]!.a, desatCloud[0]!.b);
    expect(rawChroma).toBeGreaterThan(0.05);
    expect(desatChroma).toBeLessThan(0.01);
  });

  it('computes gamut coverage percentage cleanly for varied chromatic clouds', () => {
    const width = 40;
    const height = 40;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = Math.round((x / (width - 1)) * 255);
        rgba[idx + 1] = Math.round((y / (height - 1)) * 255);
        rgba[idx + 2] = Math.round(((width - 1 - x) / (width - 1)) * 255);
        rgba[idx + 3] = 255;
      }
    }

    const cloud = sampleImageBufferToOklabCloud(rgba, width, height, 450);
    const pct = computeCloudGamutCoveragePercent(cloud);
    expect(pct).toBeGreaterThan(15);
    expect(pct).toBeLessThanOrEqual(100);
  });
});
