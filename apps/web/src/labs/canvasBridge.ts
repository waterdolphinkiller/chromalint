import {
  renderBuffersCpu,
  type ChromaRenderer,
  type DirtyRect,
  type ImageBuffer,
  type RenderParams,
} from '@/gl/ChromaRenderer';
import { rgbaBufferToDataUrl } from '@/lib/export-helpers';
import { useStudioStore, type GradingSnapshot } from '@/store/studioStore';

let activeRenderer: ChromaRenderer | null = null;

export function registerActiveRenderer(renderer: ChromaRenderer | null): void {
  activeRenderer = renderer;
}

export function getActiveRenderer(): ChromaRenderer | null {
  return activeRenderer;
}

export function uploadMaskDirtyRect(dirtyRect: DirtyRect, patchRgba: Uint8ClampedArray): void {
  if (!activeRenderer || dirtyRect.width <= 0 || dirtyRect.height <= 0) return;
  activeRenderer.updateMaskRegion(dirtyRect, patchRgba);
}

/** Render current live artwork (with grading) to an ImageBuffer. */
export function captureGradedBuffer(maxEdge?: number): ImageBuffer | null {
  const s = useStudioStore.getState();
  if (!s.mainImage) return null;

  const baseW = s.backgroundImage ? s.backgroundImage.width : s.mainImage.width;
  const baseH = s.backgroundImage ? s.backgroundImage.height : s.mainImage.height;
  const scale = maxEdge ? Math.min(1, maxEdge / Math.max(baseW, baseH)) : 1;
  const outW = Math.max(1, Math.round(baseW * scale));
  const outH = Math.max(1, Math.round(baseH * scale));

  const params: RenderParams = {
    ...s.getRenderParams(0),
    overlayMode: 'normal',
    squintEnabled: false,
    cvdMode: 'none',
    splitMode: 'off',
    flashOriginal: false,
    haloPoints: [],
  };

  if (activeRenderer && !maxEdge) {
    try {
      return activeRenderer.renderToRgba(params, outW, outH);
    } catch {
      // Fallback to CPU path
    }
  }

  return renderBuffersCpu(s.mainImage, s.backgroundImage, s.maskAtlas, params, outW, outH);
}

/** Render original ungraded artwork (composited with BG if in Game Art Lab). */
export function captureOriginalBuffer(maxEdge?: number): ImageBuffer | null {
  const s = useStudioStore.getState();
  if (!s.mainImage) return null;

  const baseW = s.backgroundImage ? s.backgroundImage.width : s.mainImage.width;
  const baseH = s.backgroundImage ? s.backgroundImage.height : s.mainImage.height;
  const scale = maxEdge ? Math.min(1, maxEdge / Math.max(baseW, baseH)) : 1;
  const outW = Math.max(1, Math.round(baseW * scale));
  const outH = Math.max(1, Math.round(baseH * scale));

  const params: RenderParams = {
    ...s.getRenderParams(0),
    overlayMode: 'normal',
    squintEnabled: false,
    cvdMode: 'none',
    splitMode: 'off',
    flashOriginal: true,
    haloPoints: [],
  };

  return renderBuffersCpu(s.mainImage, s.backgroundImage, s.maskAtlas, params, outW, outH);
}

/** Fast PNG dataUrl thumbnail of the current live graded view. */
export function captureCurrentThumbnail(maxEdge = 240): string | undefined {
  const buf = captureGradedBuffer(maxEdge);
  if (!buf) return undefined;
  return rgbaBufferToDataUrl(buf);
}

/** Render a specific GradingSnapshot to a PNG thumbnail (for Matrix Compare & Blind Tournament). */
export function renderSnapshotThumbnail(
  grading: GradingSnapshot,
  maxEdge = 240,
): string | undefined {
  const s = useStudioStore.getState();
  if (!s.mainImage) return undefined;

  const baseW = s.backgroundImage ? s.backgroundImage.width : s.mainImage.width;
  const baseH = s.backgroundImage ? s.backgroundImage.height : s.mainImage.height;
  const scale = Math.min(1, maxEdge / Math.max(baseW, baseH));
  const outW = Math.max(1, Math.round(baseW * scale));
  const outH = Math.max(1, Math.round(baseH * scale));

  const params: RenderParams = {
    ...s.getRenderParams(0),
    global: grading.global,
    softSelection: grading.softSelection,
    regions: grading.regions,
    threeWay: grading.threeWay,
    gamutMask: grading.gamutMask,
    overlayMode: 'normal',
    squintEnabled: false,
    cvdMode: 'none',
    splitMode: 'off',
    flashOriginal: false,
    haloPoints: [],
  };

  const buf = renderBuffersCpu(s.mainImage, s.backgroundImage, s.maskAtlas, params, outW, outH);
  return rgbaBufferToDataUrl(buf);
}
