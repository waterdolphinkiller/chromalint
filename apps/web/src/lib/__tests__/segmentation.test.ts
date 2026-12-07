import { describe, expect, it } from 'vitest';
import { writePsd } from 'ag-psd';
import { ChromaRenderer, DEFAULT_RENDER_PARAMS } from '../../gl/ChromaRenderer';
import {
  clearMaskAtlas,
  createMaskAtlas,
  extractPsdFlattingLayers,
  extractPsdLayers,
  magicWandFloodFill,
  paintMaskBrush,
  paintMaskLine,
  paintMaskStroke,
  pickSoftSelectionAt,
} from '../segmentation';

function makeTwoRegionImage(width: number, height: number): Uint8ClampedArray {
  // Left half = warm orange, Right half = deep indigo, plus a separated warm square at bottom-right
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const isLeft = x < width / 2;
      const isBottomRightPatch = x >= width - 6 && y >= height - 6;
      if (isLeft || isBottomRightPatch) {
        data[idx] = 230;
        data[idx + 1] = 120;
        data[idx + 2] = 45;
      } else {
        data[idx] = 35;
        data[idx + 1] = 50;
        data[idx + 2] = 135;
      }
      data[idx + 3] = 255;
    }
  }
  return data;
}

describe('segmentation: L1 soft-selection, L2 OKLab magic wand, brush dirty-rect, PSD flatting', () => {
  it('picks L1 soft selection color in OKLab space and clamps out-of-bounds coordinates', () => {
    const img = makeTwoRegionImage(32, 32);
    const picked = pickSoftSelectionAt(img, 32, 32, 5, 10, 2);
    expect(picked.selection.enabled).toBe(true);
    expect(picked.selection.color.L).toBeGreaterThan(0.5);
    expect(picked.sampleHex).toBe('#E6782D');

    // Out-of-bounds coordinates clamp cleanly to edges
    const clampedTopLeft = pickSoftSelectionAt(img, 32, 32, -10, -5, 1);
    expect(clampedTopLeft.sampleHex).toBe('#E6782D');
    const clampedRight = pickSoftSelectionAt(img, 32, 32, 999, 5, 1);
    expect(clampedRight.sampleHex).toBe('#233287');

    // Transparent neighborhood falls back to center pixel safely without NaN
    const transparent = new Uint8ClampedArray(8 * 8 * 4);
    transparent[(2 * 8 + 2) * 4] = 100;
    transparent[(2 * 8 + 2) * 4 + 1] = 150;
    transparent[(2 * 8 + 2) * 4 + 2] = 200;
    const pickedTransparent = pickSoftSelectionAt(transparent, 8, 8, 2, 2, 2);
    expect(Number.isFinite(pickedTransparent.selection.color.L)).toBe(true);
    expect(pickedTransparent.sampleHex).toBe('#6496C8');
  });

  it('performs contiguous vs non-contiguous OKLab magic wand flood fill with tolerance & feathering', () => {
    const w = 32;
    const h = 32;
    const img = makeTwoRegionImage(w, h);

    // Contiguous wand on left half should ONLY select x in [0..15]
    const maskContig = createMaskAtlas(w, h);
    const resContig = magicWandFloodFill(img, w, h, maskContig.data, 4, 4, 2, {
      tolerance: 0.05,
      feather: 0.01,
      contiguous: true,
    });
    expect(resContig.affectedPixels).toBe(16 * 32);
    expect(resContig.dirtyRect).toEqual({ x: 0, y: 0, width: 16, height: 32 });
    expect(resContig.patchRgba.length).toBe(16 * 32 * 4);
    // Pixel in bottom-right orange patch was NOT selected in contiguous mode
    const brIdx = ((h - 2) * w + (w - 2)) * 4;
    expect(maskContig.data[brIdx]).toBe(0);

    // Non-contiguous wand selects BOTH left half AND bottom-right orange patch
    const maskGlobal = createMaskAtlas(w, h);
    const resGlobal = magicWandFloodFill(img, w, h, maskGlobal.data, 4, 4, 3, {
      tolerance: 0.05,
      feather: 0.01,
      contiguous: false,
    });
    expect(resGlobal.affectedPixels).toBe(16 * 32 + 6 * 6);
    expect(resGlobal.dirtyRect).toEqual({ x: 0, y: 0, width: 32, height: 32 });
    expect(maskGlobal.data[brIdx]).toBe(3);

    // Tight vs wide tolerance on a horizontal lightness gradient
    const grad = new Uint8ClampedArray(32 * 4 * 4);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 32; x++) {
        const v = Math.round((x / 31) * 255);
        const idx = (y * 32 + x) * 4;
        grad[idx] = v;
        grad[idx + 1] = v;
        grad[idx + 2] = v;
        grad[idx + 3] = 255;
      }
    }
    const maskTight = createMaskAtlas(32, 4);
    const tightRes = magicWandFloodFill(grad, 32, 4, maskTight.data, 0, 1, 1, {
      tolerance: 0.08,
      feather: 0,
      contiguous: true,
    });
    const maskWide = createMaskAtlas(32, 4);
    const wideRes = magicWandFloodFill(grad, 32, 4, maskWide.data, 0, 1, 1, {
      tolerance: 0.35,
      feather: 0,
      contiguous: true,
    });
    expect(tightRes.affectedPixels).toBeGreaterThan(0);
    expect(wideRes.affectedPixels).toBeGreaterThan(tightRes.affectedPixels);
  });

  it('computes exact clamped dirty-rect patches for brush, stroke/line, eraser, and clearMaskAtlas', () => {
    const w = 64;
    const h = 64;
    const mask = createMaskAtlas(w, h);

    const stamp = paintMaskBrush(mask.data, w, h, 20, 25, 5, 4, {
      hardness: 0.8,
      opacity: 1,
    });
    expect(stamp.dirtyRect).toEqual({ x: 15, y: 20, width: 11, height: 11 });
    expect(stamp.patchRgba.length).toBe(11 * 11 * 4);
    expect(stamp.affectedPixels).toBeGreaterThan(50);

    // Edge clamping at (0, 0) and (63, 63) never escapes [0..w-1, 0..h-1]
    const cornerStamp = paintMaskBrush(mask.data, w, h, 1, 1, 6, 4, {
      hardness: 1,
      opacity: 1,
    });
    expect(cornerStamp.dirtyRect.x).toBe(0);
    expect(cornerStamp.dirtyRect.y).toBe(0);
    expect(cornerStamp.dirtyRect.x + cornerStamp.dirtyRect.width).toBeLessThanOrEqual(w);
    expect(cornerStamp.dirtyRect.y + cornerStamp.dirtyRect.height).toBeLessThanOrEqual(h);
    expect(cornerStamp.patchRgba.length).toBe(
      cornerStamp.dirtyRect.width * cornerStamp.dirtyRect.height * 4,
    );

    const outOfBounds = paintMaskBrush(mask.data, w, h, 120, 120, 5, 4);
    expect(outOfBounds.affectedPixels).toBe(0);
    expect(outOfBounds.dirtyRect).toEqual({ x: 0, y: 0, width: 0, height: 0 });

    // Center pixel belongs to region 4 with full weight 255
    const centerIdx = (25 * w + 20) * 4;
    expect(mask.data[centerIdx]).toBe(4);
    expect(mask.data[centerIdx + 1]).toBe(255);

    // Stroke spans from (20,25) to (40,25) — also verify paintMaskLine alias
    const stroke = paintMaskLine(mask.data, w, h, 20, 25, 40, 25, 4, 4);
    expect(paintMaskLine).toBe(paintMaskStroke);
    expect(stroke.dirtyRect.x).toBe(16);
    expect(stroke.dirtyRect.x + stroke.dirtyRect.width - 1).toBe(44);
    expect(stroke.dirtyRect.y).toBe(21);
    expect(stroke.dirtyRect.y + stroke.dirtyRect.height - 1).toBe(29);

    // Renderer dirty-rect update synchronizes cleanly
    const renderer = new ChromaRenderer(null);
    const img = makeTwoRegionImage(w, h);
    renderer.setMainImage(img, w, h);
    renderer.setMaskAtlas(createMaskAtlas(w, h).data, w, h);
    renderer.updateMaskRegion(stroke.dirtyRect, stroke.patchRgba);

    const graded = renderer.renderToRgba({
      ...DEFAULT_RENDER_PARAMS,
      regions: {
        4: {
          deltaL: 0.2,
          deltaC: 0,
          deltaH: 0,
          contrast: 0,
          shadowLift: 0,
          highlightPull: 0,
          locked: false,
          enabled: true,
        },
      },
    });
    // Masked pixel (30,25) got lifted relative to unmasked neighbor (30,5)
    const liftedIdx = (25 * w + 30) * 4;
    const unmaskedIdx = (5 * w + 30) * 4;
    expect(graded.data[liftedIdx]).toBeGreaterThan(graded.data[unmaskedIdx]);

    // Eraser clears center pixel & clamps cleanly near edge
    const eraseRes = paintMaskBrush(mask.data, w, h, 20, 25, 6, 4, {
      erase: true,
      hardness: 1,
      opacity: 1,
    });
    expect(eraseRes.affectedPixels).toBeGreaterThan(0);
    expect(mask.data[centerIdx]).toBe(0);
    expect(mask.data[centerIdx + 1]).toBe(0);

    // clearMaskAtlas resets all regions while keeping alpha=255
    clearMaskAtlas(mask.data);
    for (let i = 0; i < mask.data.length; i += 4) {
      expect(mask.data[i]).toBe(0);
      expect(mask.data[i + 1]).toBe(0);
      expect(mask.data[i + 3]).toBe(255);
    }

    renderer.dispose();
  });

  it('extracts flatting layers from PSD via ag-psd and handles hidden, empty, duplicate, and >16 layer edge cases', () => {
    const makeSolidLayer = (r: number, g: number, b: number, a = 255) => {
      const data = new Uint8ClampedArray(8 * 8 * 4);
      for (let i = 0; i < 64; i++) {
        data[i * 4] = r;
        data[i * 4 + 1] = g;
        data[i * 4 + 2] = b;
        data[i * 4 + 3] = a;
      }
      return data;
    };

    const hairData = new Uint8ClampedArray(8 * 8 * 4);
    const collarData = new Uint8ClampedArray(8 * 8 * 4);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const idx = (y * 8 + x) * 4;
        if (y < 4) {
          hairData[idx] = 40;
          hairData[idx + 1] = 45;
          hairData[idx + 2] = 90;
          hairData[idx + 3] = 255;
        } else {
          collarData[idx] = 200;
          collarData[idx + 1] = 180;
          collarData[idx + 2] = 140;
          collarData[idx + 3] = 255;
        }
      }
    }

    const psdBuffer = writePsd({
      width: 8,
      height: 8,
      children: [
        { name: 'Hidden Sketch', hidden: true, left: 0, top: 0, right: 8, bottom: 8, imageData: { width: 8, height: 8, data: makeSolidLayer(255, 0, 0) } },
        { name: 'Empty Layer', left: 0, top: 0, right: 8, bottom: 8, imageData: { width: 8, height: 8, data: makeSolidLayer(0, 0, 0, 0) } },
        { name: 'Hair Base', left: 0, top: 0, right: 8, bottom: 8, imageData: { width: 8, height: 8, data: hairData } },
        { name: 'Collar Flat', left: 0, top: 0, right: 8, bottom: 8, imageData: { width: 8, height: 8, data: collarData } },
      ],
    });

    const extracted = extractPsdLayers(psdBuffer);
    expect(extractPsdLayers).toBe(extractPsdFlattingLayers);
    expect(extracted.composite.width).toBe(8);
    expect(extracted.composite.height).toBe(8);
    // Hidden and empty layers are excluded
    expect(extracted.regions.length).toBe(2);
    expect(extracted.regions[0].category).toBe('hair');
    expect(extracted.regions[1].category).toBe('outfit-secondary');
    // Top pixel maps to region 1, bottom pixel maps to region 2
    expect(extracted.maskAtlas.data[0]).toBe(1);
    expect(extracted.maskAtlas.data[(6 * 8 + 2) * 4]).toBe(2);

    // >16 layers and duplicate layer names: capped cleanly at 16 with unique slugs
    const manyLayers = Array.from({ length: 19 }, (_, idx) => ({
      name: 'Flat Layer',
      left: 0,
      top: 0,
      right: 8,
      bottom: 8,
      imageData: { width: 8, height: 8, data: makeSolidLayer((idx * 13) % 255, 90, 140) },
    }));
    const bigPsd = writePsd({ width: 8, height: 8, children: manyLayers });
    const bigExtracted = extractPsdFlattingLayers(bigPsd);
    expect(bigExtracted.regions.length).toBe(16);
    const uniqueSlugs = new Set(bigExtracted.regions.map((r) => r.slug));
    expect(uniqueSlugs.size).toBe(16);
  });
});
