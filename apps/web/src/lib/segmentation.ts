/**
 * @module lib/segmentation
 * Two-tier local-first segmentation engine:
 * - L1: OKLab anisotropic soft-selection eyedropper (`pickSoftSelectionAt`)
 * - L2: OKLab Magic Wand flood-fill (`magicWandFloodFill`), circular Brush/Eraser Mask Painter
 *       (`paintMaskBrush`, `paintMaskStroke` / `paintMaskLine`, returning dirty-rect patches for
 *       `<2ms` WebGL2 `texSubImage2D` uploads), and `ag-psd` Flatting Layer Extractor
 *       (`extractPsdFlattingLayers` / `extractPsdLayers`, up to 16 visible non-empty layers).
 */

import { clamp01, deltaEOK, srgbToOklab } from '@chromalint/color-core';
import { initializeCanvas, readPsd, type Layer, type Psd } from 'ag-psd';
import type { DirtyRect, ImageBuffer, SoftSelectionParams } from '../gl/ChromaRenderer';

let psdCanvasInitialized = false;

function ensurePsdImageDataSupport(): void {
  if (psdCanvasInitialized || typeof document !== 'undefined') return;
  psdCanvasInitialized = true;
  initializeCanvas((width: number, height: number) => {
    const stub = {
      width,
      height,
      getContext: () => ({
        createImageData: (w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
          colorSpace: 'srgb',
        }),
      }),
    };
    return stub as unknown as HTMLCanvasElement;
  });
}

export interface MaskRegionMeta {
  /** Numeric mask ID in `1..16` stored in Mask Atlas R channel. */
  id: number;
  /** Kebab-case slug identifier compatible with `MaskAtlasMetadataSchema`. */
  slug: string;
  /** Human-readable layer or region name. */
  name: string;
  category:
    | 'hair'
    | 'skin'
    | 'outfit-primary'
    | 'outfit-secondary'
    | 'accent'
    | 'accessory'
    | 'weapon'
    | 'vfx'
    | 'background'
    | 'ui'
    | 'other';
  /** Fraction of image area covered by this region in `[0, 1]`. */
  areaRatio: number;
  /** Representative sRGB hex swatch for UI chips. */
  sampleHex: string;
  locked: boolean;
}

export interface MaskMutationResult {
  dirtyRect: DirtyRect;
  patchRgba: Uint8ClampedArray;
  affectedPixels: number;
}

export interface MagicWandOptions {
  /** OKLab Delta-E tolerance (default `0.075`). */
  tolerance?: number;
  /** When true, only fills pixels connected to `(startX, startY)`. Default `true`. */
  contiguous?: boolean;
  /** Edge feathering width in OKLab Delta-E units (default `0.02`). */
  feather?: number;
  /** Use 8-connected neighbors instead of 4-connected (default `false`). */
  eightConnected?: boolean;
  /** Minimum alpha [0..255] required for inclusion (default `16`). */
  minAlpha?: number;
}

export interface BrushOptions {
  /** Edge hardness in `[0, 1]` where `1` is hard circle and `0` is soft radial falloff (default `0.7`). */
  hardness?: number;
  /** Stamp strength in `[0, 1]` (default `1.0`). */
  opacity?: number;
  /** When true, clears mask weight back to 0 (region 0). */
  erase?: boolean;
}

export interface PsdExtractionResult {
  composite: ImageBuffer;
  maskAtlas: ImageBuffer;
  regions: MaskRegionMeta[];
  layerCountTotal: number;
}

function byteToHex(v: number): string {
  return Math.max(0, Math.min(255, Math.round(v)))
    .toString(16)
    .padStart(2, '0');
}

function rgbToHexStr(r: number, g: number, b: number): string {
  return `#${byteToHex(r)}${byteToHex(g)}${byteToHex(b)}`.toUpperCase();
}

function slugifyRegionName(name: string, index: number): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned.length >= 2 ? cleaned : `region-${index}`;
}

function inferRegionCategory(name: string): MaskRegionMeta['category'] {
  const n = name.toLowerCase();
  if (/(hair|bang|ponytail|发|髪)/.test(n)) return 'hair';
  if (/(skin|face|body|肌|肤)/.test(n)) return 'skin';
  if (/(coat|dress|shirt|armor|cloth|outfit|jacket|服|衣)/.test(n)) return 'outfit-primary';
  if (/(collar|cape|skirt|pants|trouser|sleeve|领|裙)/.test(n)) return 'outfit-secondary';
  if (/(gem|brooch|ribbon|jewel|acc|earring|配饰|饰)/.test(n)) return 'accent';
  if (/(weapon|sword|gun|staff|shield|武器)/.test(n)) return 'weapon';
  if (/(fx|vfx|glow|magic|spark|特效)/.test(n)) return 'vfx';
  if (/(bg|back|sky|ground|env|背景)/.test(n)) return 'background';
  if (/(ui|hud|icon|bar|button)/.test(n)) return 'ui';
  return 'other';
}

/** Create an empty RGBA Mask Atlas buffer (`R = regionId 0..16`, `G = weight 0..255`). */
export function createMaskAtlas(width: number, height: number): ImageBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 3; i < data.length; i += 4) {
    data[i] = 255;
  }
  return { data, width, height };
}

/** Clear all region assignments and weights in an existing Mask Atlas buffer in-place. */
export function clearMaskAtlas(maskData: Uint8ClampedArray): void {
  for (let i = 0; i < maskData.length; i += 4) {
    maskData[i] = 0;
    maskData[i + 1] = 0;
    maskData[i + 2] = 0;
    maskData[i + 3] = 255;
  }
}

/** Extract a contiguous dirty-rect RGBA patch from a full mask buffer for `gl.texSubImage2D`. */
export function extractDirtyPatch(
  maskData: Uint8ClampedArray,
  width: number,
  rect: DirtyRect,
): Uint8ClampedArray {
  const patch = new Uint8ClampedArray(rect.width * rect.height * 4);
  for (let row = 0; row < rect.height; row++) {
    const srcOff = ((rect.y + row) * width + rect.x) * 4;
    const dstOff = row * rect.width * 4;
    patch.set(maskData.subarray(srcOff, srcOff + rect.width * 4), dstOff);
  }
  return patch;
}

/**
 * L1 Soft Selection Eyedropper: averages a small pixel neighborhood around `(x, y)`
 * in OKLab space and returns anisotropic selection parameters ready for the WebGL2 shader.
 */
export function pickSoftSelectionAt(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  sampleRadiusPx = 2,
): { selection: SoftSelectionParams; sampleHex: string } {
  const cx = Math.max(0, Math.min(width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(height - 1, Math.round(y)));
  const r = Math.max(0, Math.floor(sampleRadiusPx));

  let sumL = 0;
  let sumA = 0;
  let sumB = 0;
  let sumR = 0;
  let sumG = 0;
  let sumBl = 0;
  let count = 0;

  for (let dy = -r; dy <= r; dy++) {
    const py = cy + dy;
    if (py < 0 || py >= height) continue;
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r + 0.5) continue;
      const px = cx + dx;
      if (px < 0 || px >= width) continue;
      const idx = (py * width + px) * 4;
      if (rgba[idx + 3] < 8) continue;
      const sr = rgba[idx] / 255;
      const sg = rgba[idx + 1] / 255;
      const sb = rgba[idx + 2] / 255;
      const lab = srgbToOklab(sr, sg, sb);
      sumL += lab.L;
      sumA += lab.a;
      sumB += lab.b;
      sumR += rgba[idx];
      sumG += rgba[idx + 1];
      sumBl += rgba[idx + 2];
      count++;
    }
  }

  if (count === 0) {
    const idx = (cy * width + cx) * 4;
    const lab = srgbToOklab(rgba[idx] / 255, rgba[idx + 1] / 255, rgba[idx + 2] / 255);
    sumL = lab.L;
    sumA = lab.a;
    sumB = lab.b;
    sumR = rgba[idx];
    sumG = rgba[idx + 1];
    sumBl = rgba[idx + 2];
    count = 1;
  }

  const L = sumL / count;
  const a = sumA / count;
  const b = sumB / count;

  return {
    sampleHex: rgbToHexStr(sumR / count, sumG / count, sumBl / count),
    selection: {
      enabled: true,
      color: { L, a, b },
      radius: { L: 0.14, a: 0.085, b: 0.085 },
      feather: 0.35,
      deltaL: 0,
      deltaC: 0,
      deltaH: 0,
      shadowLift: 0,
      highlightPull: 0,
    },
  };
}

/**
 * L2 OKLab Magic Wand: flood-fills (or globally selects) pixels within perceptual
 * OKLab `tolerance` of the seed pixel into `maskData` under `regionId` (`1..16`),
 * returning the minimal dirty-rect patch for instant WebGL2 upload.
 */
export function magicWandFloodFill(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  maskData: Uint8ClampedArray,
  startX: number,
  startY: number,
  regionId: number,
  options: MagicWandOptions = {},
): MaskMutationResult {
  const clampedRegion = Math.max(0, Math.min(16, Math.round(regionId)));
  const sx = Math.max(0, Math.min(width - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(height - 1, Math.round(startY)));

  const tolerance = Math.max(0.002, options.tolerance ?? 0.075);
  const feather = Math.max(0, options.feather ?? 0.02);
  const maxDist = tolerance + feather;
  const contiguous = options.contiguous ?? true;
  const eightConnected = options.eightConnected ?? false;
  const minAlpha = options.minAlpha ?? 16;

  const seedIdx = (sy * width + sx) * 4;
  const seedLab = srgbToOklab(rgba[seedIdx] / 255, rgba[seedIdx + 1] / 255, rgba[seedIdx + 2] / 255);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let affectedPixels = 0;

  const writePixel = (px: number, py: number, dist: number): void => {
    const weight =
      dist <= tolerance
        ? 1
        : feather > 1e-5
          ? clamp01(1 - (dist - tolerance) / feather)
          : 0;
    if (weight <= 0) return;

    const mIdx = (py * width + px) * 4;
    maskData[mIdx] = clampedRegion;
    maskData[mIdx + 1] = Math.round(weight * 255);
    maskData[mIdx + 2] = 0;
    maskData[mIdx + 3] = 255;

    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
    affectedPixels++;
  };

  if (!contiguous) {
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const idx = (py * width + px) * 4;
        if (rgba[idx + 3] < minAlpha) continue;
        const lab = srgbToOklab(rgba[idx] / 255, rgba[idx + 1] / 255, rgba[idx + 2] / 255);
        const dist = deltaEOK(seedLab, lab);
        if (dist <= maxDist) {
          writePixel(px, py, dist);
        }
      }
    }
  } else {
    const visited = new Uint8Array(width * height);
    const queueX = new Int32Array(width * height);
    const queueY = new Int32Array(width * height);
    let head = 0;
    let tail = 0;

    const seedPos = sy * width + sx;
    visited[seedPos] = 1;
    queueX[tail] = sx;
    queueY[tail] = sy;
    tail++;

    const dx4 = [1, -1, 0, 0];
    const dy4 = [0, 0, 1, -1];
    const dx8 = [1, -1, 0, 0, 1, -1, 1, -1];
    const dy8 = [0, 0, 1, -1, 1, 1, -1, -1];
    const dxs = eightConnected ? dx8 : dx4;
    const dys = eightConnected ? dy8 : dy4;

    while (head < tail) {
      const px = queueX[head];
      const py = queueY[head];
      head++;

      const idx = (py * width + px) * 4;
      if (rgba[idx + 3] < minAlpha) continue;
      const lab = srgbToOklab(rgba[idx] / 255, rgba[idx + 1] / 255, rgba[idx + 2] / 255);
      const dist = deltaEOK(seedLab, lab);
      if (dist > maxDist) continue;

      writePixel(px, py, dist);

      // Only expand neighbors from core pixels inside `tolerance`
      if (dist <= tolerance) {
        for (let k = 0; k < dxs.length; k++) {
          const nx = px + dxs[k];
          const ny = py + dys[k];
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const nPos = ny * width + nx;
          if (visited[nPos]) continue;
          visited[nPos] = 1;
          queueX[tail] = nx;
          queueY[tail] = ny;
          tail++;
        }
      }
    }
  }

  if (affectedPixels === 0 || maxX < minX || maxY < minY) {
    return {
      dirtyRect: { x: 0, y: 0, width: 0, height: 0 },
      patchRgba: new Uint8ClampedArray(0),
      affectedPixels: 0,
    };
  }

  const dirtyRect: DirtyRect = {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
  return {
    dirtyRect,
    patchRgba: extractDirtyPatch(maskData, width, dirtyRect),
    affectedPixels,
  };
}

/**
 * L2 Brush Mask Painter: stamps a circular brush onto `maskData` and returns the
 * minimal dirty-rect bounding box + RGBA patch for `<2ms` `gl.texSubImage2D`.
 */
export function paintMaskBrush(
  maskData: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radiusPx: number,
  regionId: number,
  options: BrushOptions = {},
): MaskMutationResult {
  const r = Math.max(0.5, radiusPx);
  const hardness = clamp01(options.hardness ?? 0.7);
  const opacity = clamp01(options.opacity ?? 1.0);
  const erase = options.erase ?? false;
  const clampedRegion = erase ? 0 : Math.max(1, Math.min(16, Math.round(regionId)));

  const minX = Math.max(0, Math.floor(cx - r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxX = Math.min(width - 1, Math.ceil(cx + r));
  const maxY = Math.min(height - 1, Math.ceil(cy + r));

  if (maxX < minX || maxY < minY) {
    return {
      dirtyRect: { x: 0, y: 0, width: 0, height: 0 },
      patchRgba: new Uint8ClampedArray(0),
      affectedPixels: 0,
    };
  }

  const innerR = r * hardness;
  const featherSpan = Math.max(1e-4, r - innerR);
  let affectedPixels = 0;

  for (let py = minY; py <= maxY; py++) {
    const dy = py - cy;
    for (let px = minX; px <= maxX; px++) {
      const dx = px - cx;
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;

      const falloff =
        dist <= innerR ? 1 : clamp01(1 - (dist - innerR) / featherSpan);
      const strength = falloff * falloff * (3 - 2 * falloff) * opacity;
      if (strength <= 0.001) continue;

      const mIdx = (py * width + px) * 4;
      const prevWeight = maskData[mIdx + 1] / 255;

      if (erase) {
        const nextWeight = Math.max(0, prevWeight - strength);
        maskData[mIdx] = nextWeight <= 0.004 ? 0 : maskData[mIdx];
        maskData[mIdx + 1] = Math.round(nextWeight * 255);
      } else {
        const nextWeight =
          maskData[mIdx] === clampedRegion
            ? Math.min(1, Math.max(prevWeight, strength))
            : strength;
        maskData[mIdx] = clampedRegion;
        maskData[mIdx + 1] = Math.round(nextWeight * 255);
      }
      maskData[mIdx + 2] = 0;
      maskData[mIdx + 3] = 255;
      affectedPixels++;
    }
  }

  const dirtyRect: DirtyRect = {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
  return {
    dirtyRect,
    patchRgba: extractDirtyPatch(maskData, width, dirtyRect),
    affectedPixels,
  };
}

/**
 * Interpolates a brush stroke from `(x0, y0)` to `(x1, y1)` and returns the unified
 * dirty-rect patch covering the entire stroke segment.
 */
export function paintMaskStroke(
  maskData: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radiusPx: number,
  regionId: number,
  options: BrushOptions = {},
): MaskMutationResult {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const step = Math.max(1, radiusPx * 0.35);
  const steps = Math.max(1, Math.ceil(dist / step));

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let totalAffected = 0;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    const res = paintMaskBrush(maskData, width, height, cx, cy, radiusPx, regionId, options);
    if (res.dirtyRect.width > 0 && res.dirtyRect.height > 0) {
      minX = Math.min(minX, res.dirtyRect.x);
      minY = Math.min(minY, res.dirtyRect.y);
      maxX = Math.max(maxX, res.dirtyRect.x + res.dirtyRect.width - 1);
      maxY = Math.max(maxY, res.dirtyRect.y + res.dirtyRect.height - 1);
      totalAffected += res.affectedPixels;
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      dirtyRect: { x: 0, y: 0, width: 0, height: 0 },
      patchRgba: new Uint8ClampedArray(0),
      affectedPixels: 0,
    };
  }

  const dirtyRect: DirtyRect = {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
  return {
    dirtyRect,
    patchRgba: extractDirtyPatch(maskData, width, dirtyRect),
    affectedPixels: totalAffected,
  };
}

function getLayerRgba(layer: Layer | Psd): { data: Uint8ClampedArray; width: number; height: number } | null {
  if (layer.imageData && layer.imageData.data && layer.imageData.width > 0 && layer.imageData.height > 0) {
    const d = layer.imageData.data;
    const clamped =
      d instanceof Uint8ClampedArray
        ? d
        : new Uint8ClampedArray(d.buffer, d.byteOffset, d.byteLength);
    return { data: clamped, width: layer.imageData.width, height: layer.imageData.height };
  }
  const maybeCanvas = layer.canvas as HTMLCanvasElement | undefined;
  if (maybeCanvas && maybeCanvas.width > 0 && maybeCanvas.height > 0) {
    const ctx = maybeCanvas.getContext('2d');
    if (ctx) {
      const img = ctx.getImageData(0, 0, maybeCanvas.width, maybeCanvas.height);
      return { data: img.data, width: img.width, height: img.height };
    }
  }
  return null;
}

function flattenLeafLayers(children: Layer[] | undefined, out: Layer[] = []): Layer[] {
  if (!children) return out;
  for (const layer of children) {
    if (layer.hidden) continue;
    if (layer.children && layer.children.length > 0) {
      flattenLeafLayers(layer.children, out);
    } else {
      out.push(layer);
    }
  }
  return out;
}

/**
 * `ag-psd` Flatting Layer Extractor:
 * Parses a Photoshop `.psd` `ArrayBuffer` / `Uint8Array` entirely client-side,
 * extracts the composite RGBA image and up to 16 non-empty visible flatting layers
 * into a unified ChromaLint Mask Atlas.
 */
export function extractPsdFlattingLayers(input: ArrayBuffer | Uint8Array): PsdExtractionResult {
  ensurePsdImageDataSupport();
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const psd = readPsd(bytes, {
    useImageData: true,
    skipThumbnail: true,
  });

  const width = Math.max(1, psd.width);
  const height = Math.max(1, psd.height);
  const totalPixels = width * height;

  const compositeData = new Uint8ClampedArray(totalPixels * 4);
  const directComposite = getLayerRgba(psd);
  if (directComposite && directComposite.width === width && directComposite.height === height) {
    compositeData.set(directComposite.data);
  }

  const maskAtlas = createMaskAtlas(width, height);
  const leafLayers = flattenLeafLayers(psd.children);
  const regions: MaskRegionMeta[] = [];

  // Process layers bottom-to-top (ag-psd stores layers bottom-to-top)
  let nextRegionId = 1;
  const usedSlugs = new Set<string>();

  for (const layer of leafLayers) {
    const layerImg = getLayerRgba(layer);
    if (!layerImg) continue;

    const left = Math.round(layer.left ?? 0);
    const top = Math.round(layer.top ?? 0);
    const layerOpacity = layer.opacity ?? 1;
    if (layerOpacity <= 0.01) continue;

    let opaqueCount = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;

    // Composite into fallback composite if PSD lacked merged image, and count non-empty pixels
    for (let ly = 0; ly < layerImg.height; ly++) {
      const cy = top + ly;
      if (cy < 0 || cy >= height) continue;
      for (let lx = 0; lx < layerImg.width; lx++) {
        const cx = left + lx;
        if (cx < 0 || cx >= width) continue;
        const sIdx = (ly * layerImg.width + lx) * 4;
        const a = (layerImg.data[sIdx + 3] / 255) * layerOpacity;
        if (a < 0.08) continue;

        opaqueCount++;
        sumR += layerImg.data[sIdx];
        sumG += layerImg.data[sIdx + 1];
        sumB += layerImg.data[sIdx + 2];

        if (!directComposite) {
          const dIdx = (cy * width + cx) * 4;
          const dstA = compositeData[dIdx + 3] / 255;
          const outA = a + dstA * (1 - a);
          if (outA > 1e-5) {
            compositeData[dIdx] = Math.round(
              (layerImg.data[sIdx] * a + compositeData[dIdx] * dstA * (1 - a)) / outA,
            );
            compositeData[dIdx + 1] = Math.round(
              (layerImg.data[sIdx + 1] * a + compositeData[dIdx + 1] * dstA * (1 - a)) / outA,
            );
            compositeData[dIdx + 2] = Math.round(
              (layerImg.data[sIdx + 2] * a + compositeData[dIdx + 2] * dstA * (1 - a)) / outA,
            );
            compositeData[dIdx + 3] = Math.round(outA * 255);
          }
        }
      }
    }

    if (opaqueCount === 0 || nextRegionId > 16) continue;

    const regionId = nextRegionId++;
    for (let ly = 0; ly < layerImg.height; ly++) {
      const cy = top + ly;
      if (cy < 0 || cy >= height) continue;
      for (let lx = 0; lx < layerImg.width; lx++) {
        const cx = left + lx;
        if (cx < 0 || cx >= width) continue;
        const sIdx = (ly * layerImg.width + lx) * 4;
        const alphaByte = Math.round(layerImg.data[sIdx + 3] * layerOpacity);
        if (alphaByte < 20) continue;

        const mIdx = (cy * width + cx) * 4;
        maskAtlas.data[mIdx] = regionId;
        maskAtlas.data[mIdx + 1] = alphaByte;
        maskAtlas.data[mIdx + 2] = 0;
        maskAtlas.data[mIdx + 3] = 255;
      }
    }

    const rawName = (layer.name ?? `Layer ${regionId}`).trim() || `Layer ${regionId}`;
    let slug = slugifyRegionName(rawName, regionId);
    if (usedSlugs.has(slug)) {
      slug = `${slug}-${regionId}`;
    }
    usedSlugs.add(slug);

    regions.push({
      id: regionId,
      slug,
      name: rawName,
      category: inferRegionCategory(rawName),
      areaRatio: clamp01(opaqueCount / totalPixels),
      sampleHex: rgbToHexStr(sumR / opaqueCount, sumG / opaqueCount, sumB / opaqueCount),
      locked: false,
    });
  }

  return {
    composite: { data: compositeData, width, height },
    maskAtlas,
    regions,
    layerCountTotal: leafLayers.length,
  };
}

/** Alias for `paintMaskStroke` (interpolates a circular brush stroke from `(x0, y0)` to `(x1, y1)`). */
export const paintMaskLine = paintMaskStroke;

/** Alias for `extractPsdFlattingLayers` (extracts up to 16 visible flatting layers via `ag-psd`). */
export const extractPsdLayers = extractPsdFlattingLayers;
