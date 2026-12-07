import {
  clamp01,
  getCmax,
  oklabToSrgb,
  oklchToOklab,
} from '@chromalint/color-core';
import type { DemoCaseAssets, DemoCaseId } from './types.js';

interface RgbaTuple {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Convert OKLCH directly to clamped 8-bit RGBA tuple (pure TS, zero DOM). */
function oklchToRgba8(L: number, C: number, h: number, a = 255): RgbaTuple {
  const lab = oklchToOklab(clamp01(L), Math.max(0, C), h);
  const rgb = oklabToSrgb(lab.L, lab.a, lab.b, true);
  return {
    r: Math.round(clamp01(rgb.r) * 255),
    g: Math.round(clamp01(rgb.g) * 255),
    b: Math.round(clamp01(rgb.b) * 255),
    a: Math.round(Math.max(0, Math.min(255, a))),
  };
}

function hexToRgba8(hex: string, a = 255): RgbaTuple {
  const clean = hex.replace('#', '');
  return {
    r: Number.parseInt(clean.slice(0, 2), 16),
    g: Number.parseInt(clean.slice(2, 4), 16),
    b: Number.parseInt(clean.slice(4, 6), 16),
    a,
  };
}

/** Deterministic integer hash in [0, 1] for subtle procedural texture grain. */
function hash2D(x: number, y: number, seed = 1337): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Smooth alpha-over pixel compositor onto a Uint8ClampedArray canvas. */
class ProceduralCanvas {
  public readonly rgba: Uint8ClampedArray;
  public readonly width: number;
  public readonly height: number;

  constructor(width: number, height: number, fill?: RgbaTuple) {
    this.width = width;
    this.height = height;
    this.rgba = new Uint8ClampedArray(width * height * 4);
    if (fill) {
      for (let i = 0; i < width * height; i++) {
        const p = i * 4;
        this.rgba[p] = fill.r;
        this.rgba[p + 1] = fill.g;
        this.rgba[p + 2] = fill.b;
        this.rgba[p + 3] = fill.a;
      }
    }
  }

  public blendPixel(x: number, y: number, color: RgbaTuple, coverage = 1): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height || coverage <= 0) return;
    const sa = (color.a / 255) * Math.min(1, coverage);
    if (sa <= 0) return;
    const p = (y * this.width + x) * 4;
    if (sa >= 0.999) {
      this.rgba[p] = color.r;
      this.rgba[p + 1] = color.g;
      this.rgba[p + 2] = color.b;
      this.rgba[p + 3] = 255;
      return;
    }
    const da = this.rgba[p + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 1e-6) return;
    const invOutA = 1 / outA;
    this.rgba[p] = Math.round((color.r * sa + this.rgba[p] * da * (1 - sa)) * invOutA);
    this.rgba[p + 1] = Math.round((color.g * sa + this.rgba[p + 1] * da * (1 - sa)) * invOutA);
    this.rgba[p + 2] = Math.round((color.b * sa + this.rgba[p + 2] * da * (1 - sa)) * invOutA);
    this.rgba[p + 3] = Math.round(outA * 255);
  }

  /** Draw an anti-aliased ellipse with optional per-pixel color shader. */
  public fillEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    shader: RgbaTuple | ((x: number, y: number, nx: number, ny: number) => RgbaTuple),
    aaPx = 1.25,
  ): void {
    const x0 = Math.max(0, Math.floor(cx - rx - aaPx));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + rx + aaPx));
    const y0 = Math.max(0, Math.floor(cy - ry - aaPx));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + ry + aaPx));
    const invRx = 1 / Math.max(1e-4, rx);
    const invRy = 1 / Math.max(1e-4, ry);
    const avgR = Math.max(1, 0.5 * (rx + ry));
    const aaNorm = aaPx / avgR;

    for (let y = y0; y <= y1; y++) {
      const ny = (y + 0.5 - cy) * invRy;
      for (let x = x0; x <= x1; x++) {
        const nx = (x + 0.5 - cx) * invRx;
        const d = Math.sqrt(nx * nx + ny * ny);
        if (d > 1 + aaNorm) continue;
        const cov = d <= 1 - aaNorm ? 1 : clamp01((1 + aaNorm - d) / (2 * aaNorm));
        const col = typeof shader === 'function' ? shader(x, y, nx, ny) : shader;
        this.blendPixel(x, y, col, cov);
      }
    }
  }

  /** Draw a rounded rectangle with optional shader. */
  public fillRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    shader: RgbaTuple | ((px: number, py: number, u: number, v: number) => RgbaTuple),
  ): void {
    const r = Math.min(radius, w * 0.5, h * 0.5);
    const x0 = Math.max(0, Math.floor(x - 1));
    const x1 = Math.min(this.width - 1, Math.ceil(x + w + 1));
    const y0 = Math.max(0, Math.floor(y - 1));
    const y1 = Math.min(this.height - 1, Math.ceil(y + h + 1));
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const hx = w * 0.5 - r;
    const hy = h * 0.5 - r;

    for (let py = y0; py <= y1; py++) {
      const v = clamp01((py - y) / Math.max(1, h));
      for (let px = x0; px <= x1; px++) {
        const qx = Math.abs(px + 0.5 - cx) - hx;
        const qy = Math.abs(py + 0.5 - cy) - hy;
        const dist =
          Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
        if (dist > 1) continue;
        const cov = clamp01(0.5 - dist);
        const u = clamp01((px - x) / Math.max(1, w));
        const col = typeof shader === 'function' ? shader(px, py, u, v) : shader;
        this.blendPixel(px, py, col, cov);
      }
    }
  }

  /** Draw a thick anti-aliased capsule / line segment. */
  public fillCapsule(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    radius: number,
    shader: RgbaTuple | ((px: number, py: number, t: number) => RgbaTuple),
  ): void {
    const minX = Math.max(0, Math.floor(Math.min(x1, x2) - radius - 2));
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(x1, x2) + radius + 2));
    const minY = Math.max(0, Math.floor(Math.min(y1, y2) - radius - 2));
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(y1, y2) + radius + 2));
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = Math.max(1e-6, dx * dx + dy * dy);

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const t = clamp01(((px + 0.5 - x1) * dx + (py + 0.5 - y1) * dy) / lenSq);
        const projX = x1 + t * dx;
        const projY = y1 + t * dy;
        const dist = Math.hypot(px + 0.5 - projX, py + 0.5 - projY) - radius;
        if (dist > 1) continue;
        const cov = clamp01(0.5 - dist);
        const col = typeof shader === 'function' ? shader(px, py, t) : shader;
        this.blendPixel(px, py, col, cov);
      }
    }
  }
}

/**
 * Case 1: `case-merged-hair-collar` (512x512 Character Bust)
 * - Stylized dark crimson-indigo hair merging into equal-luminance dark cobalt-teal collar (`|ΔL| < 0.01`, strong chromatic boundary)
 * - Fluorescent cyan/magenta brooch on the chest hijacking saliency
 * - Dead-black zero-hue-shift cel-shading folds across cloak, hair & face shadows
 */
function buildMergedHairCollarCase(): DemoCaseAssets {
  const W = 512;
  const H = 512;
  const bg = oklchToRgba8(0.93, 0.012, 75);
  const canvas = new ProceduralCanvas(W, H, bg);

  // Back hair mass — crimson-violet at L ≈ 0.46 with crisp cel-shaded dead-black shadow folds
  canvas.fillEllipse(256, 226, 134, 152, (x, y, nx, ny) => {
    const foldWave = Math.sin(x * 0.14 + y * 0.04) + nx * 0.45 + ny * 0.25;
    if (foldWave > 0.45) {
      // Dead-black shadow step: same hue 342°, L drops 0.46 -> 0.20, chroma drops >80%
      return oklchToRgba8(0.2, 0.014, 342);
    }
    return oklchToRgba8(0.46, 0.082, 342);
  });

  // Equal-L colors along the hair/collar seam (strong chromatic jump delta_ab ≈ 0.135, |delta_L| = 0.003)
  // Moderate C_rel (~0.48) keeps hair/collar natural so the fluorescent brooch stands out as a clear saliency peak!
  const hairSeamColor = oklchToRgba8(0.46, 0.082, 344);
  const collarSeamColor = oklchToRgba8(0.463, 0.08, 232);

  // Shoulders & cape — steel-blue with crisp cel-shaded dead-black drapery folds (same hue 234°, huge chroma drop!)
  canvas.fillEllipse(256, 465, 205, 165, (x, y, nx, ny) => {
    const drapery = Math.sin(x * 0.16 - y * 0.04) + nx * 0.4 + ny * 0.15;
    if (drapery > 0.2) {
      return oklchToRgba8(0.22, 0.012, 234);
    }
    return oklchToRgba8(0.56, 0.072, 234);
  });

  // High structured collar (L ≈ 0.463, hue 232°) meeting hair (L ≈ 0.46, hue 344°)
  canvas.fillRoundedRect(142, 286, 228, 128, 36, (px, py, _u, v) => {
    // Keep upper collar band closely matched in L to hair locks for strong contour merge
    if (v < 0.62) {
      return collarSeamColor;
    }
    // Lower collar folds with dead-black shading
    const fold = Math.sin(px * 0.18 + py * 0.05);
    return fold > 0 ? oklchToRgba8(0.22, 0.012, 232) : oklchToRgba8(0.5, 0.074, 232);
  });

  // Neck with crisp dead-black cast shadow under chin (same hue 46°, chroma drops >70%)
  canvas.fillRoundedRect(228, 250, 56, 70, 18, (_px, _py, _u, v) => {
    if (v < 0.48) {
      return oklchToRgba8(0.46, 0.018, 46);
    }
    return oklchToRgba8(0.82, 0.068, 46);
  });

  // Face oval with crisp dead-black cheek shadow (same hue 46°, chroma drops >70%)
  canvas.fillEllipse(256, 204, 72, 84, (_x, _y, nx, ny) => {
    const inShadow = nx > 0.24 || (nx > 0.06 && ny > 0.35);
    if (inShadow) {
      return oklchToRgba8(0.48, 0.018, 46);
    }
    return oklchToRgba8(0.85, 0.064, 46);
  });

  // Eyes (clean subtle stylized anime eyes — modest chroma so brooch steals focus)
  for (const ex of [226, 286]) {
    canvas.fillEllipse(ex, 206, 15, 11, oklchToRgba8(0.96, 0.005, 60));
    canvas.fillEllipse(ex, 207, 9, 9, oklchToRgba8(0.42, 0.06, 245));
    canvas.fillEllipse(ex, 207, 4.5, 4.5, oklchToRgba8(0.18, 0.02, 245));
    canvas.fillEllipse(ex - 3.5, 203.5, 2.8, 2.8, oklchToRgba8(0.99, 0.002, 60));
    canvas.fillCapsule(ex - 15, 196, ex + 15, 195, 2.6, oklchToRgba8(0.22, 0.03, 340));
  }
  // Mouth hint
  canvas.fillCapsule(246, 252, 266, 252, 1.8, oklchToRgba8(0.56, 0.07, 25));

  // Front hair bangs + long side locks crossing right over the equal-luminance collar!
  canvas.fillEllipse(256, 146, 98, 56, (x, _y, nx) => {
    const shade = Math.sin(x * 0.16) + nx * 0.5;
    return shade > 0.55 ? oklchToRgba8(0.2, 0.025, 344) : hairSeamColor;
  });

  // Side hair tendrils overlapping collar (exact equal-L crimson-violet vs cobalt-blue seams!)
  const strands: Array<[number, number, number, number, number]> = [
    [164, 178, 156, 368, 20],
    [186, 220, 184, 382, 14],
    [206, 272, 204, 366, 11],
    [348, 178, 356, 368, 20],
    [326, 220, 328, 382, 14],
    [306, 272, 308, 366, 11],
    [226, 134, 212, 184, 9],
    [256, 130, 254, 186, 10],
    [286, 134, 300, 184, 9],
  ];
  for (const [x1, y1, x2, y2, rad] of strands) {
    canvas.fillCapsule(x1, y1, x2, y2, rad, hairSeamColor);
  }

  // Fluorescent cyan & electric magenta brooch right on the chest (stealing focal saliency!)
  const neonMagenta = hexToRgba8('#FF00CC');
  const neonCyan = hexToRgba8('#00FFEE');
  canvas.fillEllipse(256, 352, 24, 20, neonMagenta);
  canvas.fillEllipse(256, 352, 14, 11, neonCyan);

  return {
    id: 'case-merged-hair-collar',
    name: 'Merged Hair & Collar Silhouette',
    description:
      'Stylized character bust with dark crimson-indigo hair merging into an equal-luminance dark cobalt collar, a fluorescent cyan/magenta chest brooch stealing focus, and dead-black shading.',
    mode: 'character',
    stylePackId: 'anime-cel-pastel',
    expectedFlaws: ['contour-merge', 'chroma-hijack', 'shadow-dead-black'],
    foreground: {
      rgba: canvas.rgba,
      width: W,
      height: H,
    },
  };
}

/**
 * Case 2: `case-neon-accessory-hijack` (512x512 Character Portrait)
 * - Muted earthy/sage character outfit & gentle face
 * - 5 competing hyper-saturated neon accessories pulling chroma saliency & FCI away from the face
 */
function buildNeonAccessoryHijackCase(): DemoCaseAssets {
  const W = 512;
  const H = 512;
  const bg = oklchToRgba8(0.91, 0.01, 90);
  const canvas = new ProceduralCanvas(W, H, bg);

  // Soft warm hair silhouette (hue-shifted cool shadow so shadows stay healthy!)
  canvas.fillEllipse(256, 132, 66, 74, (_x, _y, nx) => {
    const t = clamp01(0.5 + nx * 0.5);
    return oklchToRgba8(0.48 - t * 0.16, 0.055, 58 - t * 28);
  });

  // Character tunic & legs (calm muted sage-slate palette)
  canvas.fillRoundedRect(178, 206, 156, 178, 44, (_px, _py, u, v) => {
    const shade = clamp01(u * 0.65 + v * 0.25);
    return oklchToRgba8(0.62 - shade * 0.18, 0.045, 162 + shade * 38);
  });
  // Arms
  canvas.fillCapsule(182, 232, 142, 332, 22, oklchToRgba8(0.56, 0.04, 175));
  canvas.fillCapsule(330, 232, 370, 332, 22, oklchToRgba8(0.54, 0.04, 180));
  // Boots / lower silhouette
  canvas.fillRoundedRect(194, 376, 48, 102, 16, oklchToRgba8(0.38, 0.035, 220));
  canvas.fillRoundedRect(270, 376, 48, 102, 16, oklchToRgba8(0.38, 0.035, 220));

  // Belt strap
  canvas.fillRoundedRect(180, 314, 152, 24, 8, oklchToRgba8(0.36, 0.045, 55));

  // Face & eyes (gentle low-chroma portrait center)
  canvas.fillEllipse(256, 136, 44, 52, (_x, _y, nx) => {
    const s = clamp01((nx - 0.1) * 0.9);
    return oklchToRgba8(0.84 - s * 0.15, 0.055, 52 - s * 22);
  });
  for (const ex of [238, 274]) {
    canvas.fillEllipse(ex, 138, 8, 6, oklchToRgba8(0.97, 0.004, 70));
    canvas.fillEllipse(ex, 138, 4.5, 4.5, oklchToRgba8(0.45, 0.06, 240));
  }
  // Hair bangs
  canvas.fillEllipse(256, 98, 52, 28, oklchToRgba8(0.44, 0.055, 52));

  // 5 competing hyper-saturated neon accessories hijacking focus across the body!
  // 1. Electric-magenta shoulder ribbon / tassel
  canvas.fillEllipse(174, 228, 26, 22, hexToRgba8('#FF00D4'));
  // 2. Hyper-cyan right wrist bracer
  canvas.fillRoundedRect(344, 294, 42, 36, 10, hexToRgba8('#00F5FF'));
  // 3. Neon-lime hip belt pouch (classic focal hijack)
  canvas.fillRoundedRect(290, 316, 48, 42, 12, hexToRgba8('#39FF14'));
  // 4. Neon-orange left boot buckle
  canvas.fillRoundedRect(194, 412, 46, 32, 8, hexToRgba8('#FF4800'));
  // 5. Electric-yellow right boot charm
  canvas.fillEllipse(302, 428, 24, 22, hexToRgba8('#FFEE00'));

  return {
    id: 'case-neon-accessory-hijack',
    name: 'Neon Accessory Focus Hijack',
    description:
      'Character design with five competing hyper-saturated neon accessories (belt pouch, bracer, tassel, boot buckles) pulling chroma saliency away from the face.',
    mode: 'character',
    stylePackId: 'ghibli-daylight',
    expectedFlaws: ['chroma-hijack', 'focus-competition'],
    foreground: {
      rgba: canvas.rgba,
      width: W,
      height: H,
    },
  };
}

/**
 * Case 3: `case-muddy-greyscale-shadow` (512x512 Overpainted Character Bust)
 * - Warm yellow-gold tunic & hair shaded straight toward neutral black/grey
 * - Large fraction of shadows land squarely in the muddy olive-brown corridor (`L 0.18..0.45, h 65..125, C_rel 0.22..0.55`)
 * - Zero hue shift + strong chroma collapse (`shadow-dead-black`)
 */
function buildMuddyGreyscaleShadowCase(): DemoCaseAssets {
  const W = 512;
  const H = 512;
  // Transparent cutout background so value & shadow analysis focuses purely on the character
  const canvas = new ProceduralCanvas(W, H, { r: 0, g: 0, b: 0, a: 0 });

  // Helper generating exact relative-chroma muddy shadow tones (C_rel = 0.36 inside [0.22, 0.55])
  const muddyShade = (L: number, h: number): RgbaTuple => {
    const cMax = getCmax(L, h);
    return oklchToRgba8(L, cMax * 0.36, h);
  };
  const litGold = (L: number, h: number): RgbaTuple => {
    const cMax = getCmax(L, h);
    return oklchToRgba8(L, cMax * 0.78, h);
  };

  // Warm golden-ochre bust & cape shaded by neutral black multiply (hue locked at 96° -> muddy olive!)
  canvas.fillEllipse(256, 430, 198, 178, (x, y, nx, ny) => {
    const fold = Math.sin(x * 0.15 + y * 0.04) + nx * 0.35 + ny * 0.2;
    if (fold > 0.05) {
      return muddyShade(0.34, 96);
    }
    return litGold(0.72, 96);
  });

  // Back hair in warm honey-mustard with muddy olive shadow folds (same hue 92°)
  canvas.fillEllipse(256, 206, 122, 134, (x, y, nx) => {
    const fold = Math.sin(x * 0.14 - y * 0.03) + nx * 0.4;
    if (fold > 0.1) {
      return muddyShade(0.32, 92);
    }
    return litGold(0.68, 92);
  });

  // Collar / scarf in muddy khaki-olive shadows (hue 100°)
  canvas.fillRoundedRect(162, 280, 188, 72, 24, (px, _py, u) => {
    const fold = Math.sin(px * 0.18) + (u - 0.5) * 0.7;
    return fold > -0.1 ? muddyShade(0.31, 100) : litGold(0.66, 100);
  });

  // Neck with muddy dark-olive cast shadow
  canvas.fillRoundedRect(230, 242, 52, 62, 16, (_px, _py, _u, v) => {
    return v < 0.55 ? muddyShade(0.35, 86) : litGold(0.74, 86);
  });

  // Face shaded with greyscale-multiply olive-brown cheek shadow (hue 82°)
  canvas.fillEllipse(256, 192, 68, 78, (_x, _y, nx, ny) => {
    const inShadow = nx > 0.15 || (nx > -0.05 && ny > 0.35);
    return inShadow ? muddyShade(0.36, 82) : litGold(0.78, 82);
  });

  // Eyes & facial details
  for (const ex of [230, 282]) {
    canvas.fillEllipse(ex, 192, 12, 9, oklchToRgba8(0.84, 0.01, 88));
    canvas.fillEllipse(ex, 193, 7, 7, muddyShade(0.3, 95));
    canvas.fillEllipse(ex, 193, 3.2, 3.2, oklchToRgba8(0.2, 0.015, 95));
  }
  canvas.fillCapsule(246, 236, 266, 236, 1.8, oklchToRgba8(0.46, 0.05, 78));

  // Front bangs with muddy olive shadows
  canvas.fillEllipse(256, 134, 88, 48, (x, _y, nx) => {
    const fold = Math.sin(x * 0.16) + nx * 0.35;
    return fold > 0.1 ? muddyShade(0.33, 94) : litGold(0.68, 94);
  });

  return {
    id: 'case-muddy-greyscale-shadow',
    name: 'Muddy Greyscale Multiply Shadows',
    description:
      'Warm-lit character bust shaded by multiplying neutral black/grey, creating muddy olive-brown shadow bands (h 65°–125°) and zero-hue-shift dead shadows.',
    mode: 'character',
    stylePackId: 'ghibli-daylight',
    expectedFlaws: ['shadow-muddy', 'shadow-dead-black'],
    foreground: {
      rgba: canvas.rgba,
      width: W,
      height: H,
    },
  };
}

/**
 * Case 4: `case-sprite-background-melt` (Dual-Layer Game Art Lab Case)
 * - Background (`640x360`): multi-zone dungeon-forest tilemap (bright clearing left, dark shadow archway center, noisy foliage right)
 * - Foreground Sprite (`128x128`, transparent alpha): dark-teal hooded hero + crimson trim that melts into the center archway until dragged or value-lifted!
 * - UI Icon (`64x64`, transparent alpha): crisp potion/skill badge for HUD readability inspection
 */
function buildSpriteBackgroundMeltCase(): DemoCaseAssets {
  const BG_W = 640;
  const BG_H = 360;
  const bgCanvas = new ProceduralCanvas(BG_W, BG_H);

  // Paint rich multi-zone tilemap background
  for (let y = 0; y < BG_H; y++) {
    const ny = y / BG_H;
    for (let x = 0; x < BG_W; x++) {
      const nx = x / BG_W;
      const tileX = Math.floor(x / 32);
      const tileY = Math.floor(y / 32);
      const localX = x % 32;
      const localY = y % 32;
      const mortar = localX < 2 || localY < 2;
      const grain = (hash2D(x >> 1, y >> 1, 42) - 0.5) * 0.04;
      const tileRand = hash2D(tileX, tileY, 99);

      let L: number;
      let C: number;
      let h: number;

      if (x < 205) {
        // Left zone: Bright sunlit forest clearing (safe drag-and-test zone!)
        const blend = clamp01((x - 170) / 35);
        const skyFactor = clamp01(1 - ny * 1.15);
        const clearL = 0.78 + skyFactor * 0.08 + (tileRand - 0.5) * 0.04 + grain;
        const clearC = ny > 0.65 ? 0.075 : 0.04;
        const clearH = ny > 0.65 ? 128 : 92;

        const archL = 0.35 + (mortar ? -0.05 : 0) + grain;
        L = clearL * (1 - blend) + archL * blend;
        C = clearC * (1 - blend) + 0.055 * blend;
        h = clearH * (1 - blend) + 142 * blend;
      } else if (x <= 435) {
        // Center zone: Dark mossy dungeon archway (L ≈ 0.34–0.37, mossy green-olive h ≈ 138°)
        // Designed to melt with the dark-teal cloak (L ≈ 0.35) & collide under deuteranopia with crimson trim!
        const archDist = Math.hypot((x - 320) / 110, (y - 190) / 145);
        const inArchway = archDist < 0.88 && y > 65;
        const baseL = inArchway ? 0.35 : 0.37;
        const stoneShade = mortar ? -0.035 : (tileRand - 0.5) * 0.035;
        L = clamp01(baseL + stoneShade + grain * 0.8);
        C = inArchway ? 0.055 : 0.065;
        h = inArchway ? 142 + (tileRand - 0.5) * 18 : 132 + (tileRand - 0.5) * 22;
      } else {
        // Right zone: Noisy dappled foliage & ruined masonry
        const blend = clamp01((x - 435) / 28);
        const leafCluster = Math.sin(x * 0.16) * Math.cos(y * 0.14);
        const noiseL = 0.42 + leafCluster * 0.16 + (tileRand - 0.5) * 0.12 + grain * 1.5;
        const noiseC = 0.09 + Math.abs(leafCluster) * 0.04;
        const noiseH = leafCluster > 0 ? 136 : 162;

        L = 0.36 * (1 - blend) + clamp01(noiseL) * blend;
        C = 0.06 * (1 - blend) + noiseC * blend;
        h = 138 * (1 - blend) + noiseH * blend;
      }

      // Ground stone floor band across bottom
      if (y > 292) {
        const floorBrick = ((x + (tileY % 2) * 16) % 32) < 2 || (y % 20) < 2;
        if (x < 195) {
          L = 0.72 + (floorBrick ? -0.06 : 0) + grain;
          C = 0.055;
          h = 104;
        } else {
          L = 0.34 + (floorBrick ? -0.05 : 0) + grain;
          C = 0.042;
          h = 148;
        }
      }

      const col = oklchToRgba8(L, C, h, 255);
      const p = (y * BG_W + x) * 4;
      bgCanvas.rgba[p] = col.r;
      bgCanvas.rgba[p + 1] = col.g;
      bgCanvas.rgba[p + 2] = col.b;
      bgCanvas.rgba[p + 3] = 255;
    }
  }

  // Add subtle torch sconce on archway pillar & sunlit bushes on left for rich visual storytelling
  bgCanvas.fillEllipse(110, 265, 58, 34, oklchToRgba8(0.74, 0.08, 128));
  bgCanvas.fillEllipse(65, 276, 44, 28, oklchToRgba8(0.8, 0.075, 118));
  bgCanvas.fillEllipse(495, 130, 48, 36, oklchToRgba8(0.32, 0.07, 145));
  bgCanvas.fillEllipse(565, 210, 56, 42, oklchToRgba8(0.56, 0.09, 130));

  // Foreground Hero Sprite (128x128 transparent alpha cutout)
  const FG_W = 128;
  const FG_H = 128;
  const fgCanvas = new ProceduralCanvas(FG_W, FG_H, { r: 0, g: 0, b: 0, a: 0 });

  // Outer silhouette: dark-teal/olive cloak (L ≈ 0.355 — matches dark archway L ≈ 0.35!)
  const cloakMain = oklchToRgba8(0.355, 0.055, 168);
  const cloakShadow = oklchToRgba8(0.335, 0.05, 174);
  // Crimson-rust armor trim at same L ≈ 0.36 -> collapses against mossy dungeon brick under deuteranopia!
  const crimsonTrim = oklchToRgba8(0.36, 0.095, 28);

  // Flowing cloak silhouette
  fgCanvas.fillEllipse(64, 74, 34, 40, (_x, _y, nx) => (nx > 0.15 ? cloakShadow : cloakMain));
  // Hooded head silhouette
  fgCanvas.fillEllipse(64, 34, 22, 24, cloakMain);
  // Boots
  fgCanvas.fillRoundedRect(46, 98, 14, 22, 5, cloakShadow);
  fgCanvas.fillRoundedRect(68, 98, 14, 22, 5, cloakShadow);
  // Pauldrons & crimson armor chest trim along silhouette edges
  fgCanvas.fillEllipse(40, 56, 13, 10, crimsonTrim);
  fgCanvas.fillEllipse(88, 56, 13, 10, crimsonTrim);
  fgCanvas.fillRoundedRect(44, 52, 40, 36, 10, crimsonTrim);
  // Belt & sword hilt
  fgCanvas.fillRoundedRect(42, 78, 44, 8, 3, oklchToRgba8(0.34, 0.06, 42));
  fgCanvas.fillCapsule(88, 66, 112, 42, 3.5, oklchToRgba8(0.38, 0.04, 210));
  fgCanvas.fillCapsule(84, 62, 94, 72, 3, crimsonTrim);
  // Face opening & visor slit
  fgCanvas.fillEllipse(64, 36, 11, 10, oklchToRgba8(0.31, 0.04, 220));
  fgCanvas.fillEllipse(60, 36, 2.4, 2, oklchToRgba8(0.76, 0.09, 70));
  fgCanvas.fillEllipse(68, 36, 2.4, 2, oklchToRgba8(0.76, 0.09, 70));

  // Crisp UI Health / Skill Icon (64x64 transparent alpha cutout)
  const UI_W = 64;
  const UI_H = 64;
  const uiCanvas = new ProceduralCanvas(UI_W, UI_H, { r: 0, g: 0, b: 0, a: 0 });
  uiCanvas.fillEllipse(32, 32, 28, 28, oklchToRgba8(0.24, 0.04, 250));
  uiCanvas.fillEllipse(32, 32, 24, 24, oklchToRgba8(0.72, 0.11, 82));
  uiCanvas.fillEllipse(32, 32, 19, 19, oklchToRgba8(0.22, 0.03, 255));
  uiCanvas.fillEllipse(32, 33, 13, 13, oklchToRgba8(0.56, 0.19, 24));
  uiCanvas.fillEllipse(27, 27, 4.5, 4.5, oklchToRgba8(0.92, 0.04, 40));

  return {
    id: 'case-sprite-background-melt',
    name: 'Dungeon Sprite Background Melt',
    description:
      'Dual-layer Game Art readability case: a dark-teal & crimson knight sprite placed in a dark mossy dungeon archway melts into the background until dragged to the bright clearing or value-lifted.',
    mode: 'game',
    stylePackId: 'tactical-shooter-readability',
    expectedFlaws: ['silhouette-melt', 'cvd-collision'],
    foreground: {
      rgba: fgCanvas.rgba,
      width: FG_W,
      height: FG_H,
    },
    background: {
      rgba: bgCanvas.rgba,
      width: BG_W,
      height: BG_H,
    },
    defaultPlacement: {
      offsetX: 256,
      offsetY: 136,
      scale: 1,
    },
    uiOverlay: {
      rgba: uiCanvas.rgba,
      width: UI_W,
      height: UI_H,
      placement: {
        offsetX: 24,
        offsetY: 20,
        scale: 1,
      },
    },
  };
}

/** Ordered list of all 4 built-in 10-second triage demo case IDs. */
export const DEMO_CASE_IDS: readonly DemoCaseId[] = [
  'case-merged-hair-collar',
  'case-neon-accessory-hijack',
  'case-muddy-greyscale-shadow',
  'case-sprite-background-melt',
];

/**
 * Generate procedural RGBA assets for one of the 4 built-in 10-second triage demo cases.
 * Pure TypeScript — zero DOM, Canvas, or network dependencies.
 */
export function generateDemoCase(id: DemoCaseId): DemoCaseAssets {
  switch (id) {
    case 'case-merged-hair-collar':
      return buildMergedHairCollarCase();
    case 'case-neon-accessory-hijack':
      return buildNeonAccessoryHijackCase();
    case 'case-muddy-greyscale-shadow':
      return buildMuddyGreyscaleShadowCase();
    case 'case-sprite-background-melt':
      return buildSpriteBackgroundMeltCase();
    default: {
      const exhaustive: never = id;
      throw new Error(`Unknown demo case id: "${String(exhaustive)}"`);
    }
  }
}

/** Check whether a string is a recognized built-in demo case ID. */
export function isDemoCaseId(id: string): id is DemoCaseId {
  return (DEMO_CASE_IDS as readonly string[]).includes(id);
}
