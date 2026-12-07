import { describe, expect, it } from 'vitest';
import {
  analyzeColorBalance,
  analyzeShadows,
  getCmax,
  oklabToSrgb,
  oklchToOklab,
  rgbaToOklabField,
} from '../src/index.js';

function oklchBytes(L: number, C: number, h: number): [number, number, number] {
  const lab = oklchToOklab(L, C, h);
  const rgb = oklabToSrgb(lab.L, lab.a, lab.b, true);
  return [Math.round(rgb.r * 255), Math.round(rgb.g * 255), Math.round(rgb.b * 255)];
}

function oklchRelBytes(L: number, cRel: number, h: number): [number, number, number] {
  return oklchBytes(L, cRel * getCmax(L, h), h);
}

describe('60-30-10 color balance & background removal', () => {
  it('computes true unweighted 60/30/10 percentages accurately vs competing 48/44/8 split', () => {
    const w = 100;
    const h = 40;
    // 60% muted navy, 30% warm sand, 10% hyper-saturated neon coral accent
    const c60 = oklchBytes(0.32, 0.05, 255);
    const c30 = oklchBytes(0.76, 0.06, 80);
    const c10: [number, number, number] = [255, 30, 80];

    const buf603010 = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const c = x < 60 ? c60 : x < 90 ? c30 : c10;
        buf603010[p] = c[0];
        buf603010[p + 1] = c[1];
        buf603010[p + 2] = c[2];
        buf603010[p + 3] = 255;
      }
    }

    const resGood = analyzeColorBalance(rgbaToOklabField(buf603010, w, h), {
      mode: 'game', // no border removal on full-bleed bands
      removeBorderBackground: false,
    });
    expect(resGood.clusters.length).toBe(3);
    expect(resGood.clusters[0].percentage).toBeCloseTo(0.6, 2);
    expect(resGood.clusters[1].percentage).toBeCloseTo(0.3, 2);
    expect(resGood.clusters[2].percentage).toBeCloseTo(0.1, 2);
    expect(resGood.deviation603010).toBeLessThan(0.01);
    expect(resGood.top2DominanceGap).toBeCloseTo(0.3, 2);

    // Competing 48/44/8 balance
    const buf484408 = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const c = x < 48 ? c60 : x < 92 ? c30 : c10;
        buf484408[p] = c[0];
        buf484408[p + 1] = c[1];
        buf484408[p + 2] = c[2];
        buf484408[p + 3] = 255;
      }
    }

    const resBad = analyzeColorBalance(rgbaToOklabField(buf484408, w, h), {
      removeBorderBackground: false,
    });
    expect(resBad.clusters[0].percentage).toBeCloseTo(0.48, 2);
    expect(resBad.clusters[1].percentage).toBeCloseTo(0.44, 2);
    expect(resBad.clusters[2].percentage).toBeCloseTo(0.08, 2);
    expect(resBad.deviation603010).toBeCloseTo(0.14, 2);
    expect(resBad.top2DominanceGap).toBeCloseTo(0.04, 2);
  });

  it('strips opaque studio backdrop via 8px border Gaussian + flood-fill in character mode', () => {
    const w = 120;
    const h = 120;
    const studioBg: [number, number, number] = [235, 236, 240];
    const c60 = oklchBytes(0.35, 0.09, 250);
    const c30 = oklchBytes(0.74, 0.08, 55);
    const c10 = oklchBytes(0.62, 0.2, 25);

    const buf = new Uint8ClampedArray(w * h * 4);
    // Fill entire canvas with solid studio backdrop
    for (let p = 0; p < buf.length; p += 4) {
      buf[p] = studioBg[0];
      buf[p + 1] = studioBg[1];
      buf[p + 2] = studioBg[2];
      buf[p + 3] = 255;
    }

    // Draw a centered 50x60 character block (3000 px out of 14400 px total) with exact 60/30/10 rows
    const x0 = 35;
    const y0 = 30;
    for (let dy = 0; dy < 60; dy++) {
      const color = dy < 36 ? c60 : dy < 54 ? c30 : c10;
      for (let dx = 0; dx < 50; dx++) {
        const p = ((y0 + dy) * w + (x0 + dx)) * 4;
        buf[p] = color[0];
        buf[p + 1] = color[1];
        buf[p + 2] = color[2];
        buf[p + 3] = 255;
      }
    }

    const res = analyzeColorBalance(rgbaToOklabField(buf, w, h), { mode: 'character' });
    expect(res.backgroundRemovedCount).toBeGreaterThan(10000);
    expect(res.foregroundPixelCount).toBeCloseTo(3000, -1);
    expect(res.clusters[0].percentage).toBeCloseTo(0.6, 2);
    expect(res.clusters[1].percentage).toBeCloseTo(0.3, 2);
    expect(res.clusters[2].percentage).toBeCloseTo(0.1, 2);
    expect(res.deviation603010).toBeLessThan(0.02);
  });
});

describe('shadow hue-shift, muddiness & global lighting coherence', () => {
  it('flags monotonous dead-black shadows and passes hue-shifted shadows', () => {
    const w = 64;
    const h = 64;

    // Dead-black shaded tiles: top half vibrant warm orange (L=0.74, C=0.14, h=55),
    // bottom half same hue crushed toward dead black (L=0.22, C=0.02, h=55)
    const litOrange = oklchBytes(0.74, 0.14, 55);
    const deadShadow = oklchBytes(0.22, 0.02, 55);
    const deadBuf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const inShadow = y % 32 >= 16;
      const c = inShadow ? deadShadow : litOrange;
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        deadBuf[p] = c[0];
        deadBuf[p + 1] = c[1];
        deadBuf[p + 2] = c[2];
        deadBuf[p + 3] = 255;
      }
    }

    const deadRes = analyzeShadows(rgbaToOklabField(deadBuf, w, h), { tileSize: 32 });
    expect(deadRes.activeTiles.length).toBe(4);
    expect(deadRes.avgRhoH).toBeLessThan(18);
    expect(deadRes.avgChromaDropRatio).toBeGreaterThan(0.45);
    expect(deadRes.isMonotonousShadow).toBe(true);

    // Rich hue-shifted shadow: warm orange lit -> cool violet shadow (h=300, C=0.10)
    const richShadow = oklchBytes(0.3, 0.1, 300);
    const richBuf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const inShadow = y % 32 >= 16;
      const c = inShadow ? richShadow : litOrange;
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        richBuf[p] = c[0];
        richBuf[p + 1] = c[1];
        richBuf[p + 2] = c[2];
        richBuf[p + 3] = 255;
      }
    }

    const richRes = analyzeShadows(rgbaToOklabField(richBuf, w, h), { tileSize: 32 });
    expect(richRes.avgRhoH).toBeGreaterThan(100);
    expect(richRes.isMonotonousShadow).toBe(false);
  });

  it('detects muddy olive-yellow shadows vs clean cool shadows', () => {
    const w = 64;
    const h = 64;
    const litSkin = oklchBytes(0.78, 0.07, 60);
    const muddyOlive = oklchRelBytes(0.32, 0.38, 95);
    const cleanCool = oklchRelBytes(0.32, 0.45, 265);

    const makeHalf = (shadowRgb: [number, number, number]) => {
      const buf = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        const c = y < 32 ? litSkin : shadowRgb;
        for (let x = 0; x < w; x++) {
          const p = (y * w + x) * 4;
          buf[p] = c[0];
          buf[p + 1] = c[1];
          buf[p + 2] = c[2];
          buf[p + 3] = 255;
        }
      }
      return buf;
    };

    const muddyRes = analyzeShadows(rgbaToOklabField(makeHalf(muddyOlive), w, h));
    expect(muddyRes.muddyRatio).toBeGreaterThan(0.14);
    expect(muddyRes.hasMuddyShadows).toBe(true);

    const cleanRes = analyzeShadows(rgbaToOklabField(makeHalf(cleanCool), w, h));
    expect(cleanRes.muddyRatio).toBe(0);
    expect(cleanRes.hasMuddyShadows).toBe(false);
  });

  it('measures Game Art global lighting coherence R_coh (coherent vs conflicting shadow shifts)', () => {
    const w = 64;
    const h = 32;
    const litNeutral = oklchBytes(0.78, 0, 0);
    // Equal in-gamut chroma at L=0.38 so opposing vectors cancel cleanly
    const coolShadow = oklchBytes(0.38, 0.06, 250);
    const warmShadow = oklchBytes(0.38, 0.06, 70);

    // Coherent scene: both 32x32 tiles shift toward cool blue shadows
    const cohBuf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const c = y < 16 ? litNeutral : coolShadow;
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        cohBuf[p] = c[0];
        cohBuf[p + 1] = c[1];
        cohBuf[p + 2] = c[2];
        cohBuf[p + 3] = 255;
      }
    }
    const cohRes = analyzeShadows(rgbaToOklabField(cohBuf, w, h), { tileSize: 32 });
    expect(cohRes.lightingCoherence).toBeGreaterThan(0.95);

    // Conflicting scene: left tile shifts cool (250°), right tile shifts opposite warm (70°)
    const clashBuf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = y < 16 ? litNeutral : x < 32 ? coolShadow : warmShadow;
        const p = (y * w + x) * 4;
        clashBuf[p] = c[0];
        clashBuf[p + 1] = c[1];
        clashBuf[p + 2] = c[2];
        clashBuf[p + 3] = 255;
      }
    }
    const clashRes = analyzeShadows(rgbaToOklabField(clashBuf, w, h), { tileSize: 32 });
    expect(clashRes.lightingCoherence).toBeLessThan(0.2);
  });
});
