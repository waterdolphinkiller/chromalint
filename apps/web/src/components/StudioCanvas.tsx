import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Columns2,
  Eye,
  ImagePlus,
  Move,
  RotateCcw,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ChromaRenderer,
  renderBuffersCpu,
  type OverlayMode,
  type ProofingCvdMode,
  type SplitMode,
} from '@/gl/ChromaRenderer';
import {
  createMaskAtlas,
  magicWandFloodFill,
  paintMaskStroke,
  pickSoftSelectionAt,
} from '@/lib/segmentation';
import { registerActiveRenderer, uploadMaskDirtyRect } from '@/labs/canvasBridge';
import {
  decodeImageBlobToBuffer,
  decodeUploadFile,
  formatNonSrgbWarning,
} from '@/labs/imageLoader';
import { useI18n } from '@/i18n';
import { useStudioStore } from '@/store/studioStore';

export interface StudioCanvasProps {
  spaceHeld: boolean;
  spriteDragToolActive: boolean;
  onCanvasClickRipple?: (clientX: number, clientY: number) => void;
  onPinFocused?: (issueId: string) => void;
}

export const StudioCanvas: React.FC<StudioCanvasProps> = ({
  spaceHeld,
  spriteDragToolActive,
  onCanvasClickRipple,
  onPinFocused,
}) => {
  const { t } = useI18n();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<ChromaRenderer | null>(null);
  const cvdMiniRef = useRef<HTMLCanvasElement | null>(null);
  const squintMiniRef = useRef<HTMLCanvasElement | null>(null);
  const bgFileRef = useRef<HTMLInputElement | null>(null);
  const fgFileRef = useRef<HTMLInputElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragOver, setIsDragOver] = useState(false);
  const [quickMenuPos, setQuickMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [sceneSize, setSceneSize] = useState({ width: 512, height: 512 });

  const panDragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });
  const spriteDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origOffX: number;
    origOffY: number;
  }>({ active: false, startX: 0, startY: 0, origOffX: 0, origOffY: 0 });
  const brushStrokeRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const longPressTimerRef = useRef<number | null>(null);

  const mainImage = useStudioStore((s) => s.mainImage);
  const backgroundImage = useStudioStore((s) => s.backgroundImage);
  const maskAtlas = useStudioStore((s) => s.maskAtlas);
  const maskVersion = useStudioStore((s) => s.maskVersion);
  const activeLab = useStudioStore((s) => s.activeLab);
  const canvasMatte = useStudioStore((s) => s.canvasMatte);
  const overlayMode = useStudioStore((s) => s.overlayMode);
  const setOverlayMode = useStudioStore((s) => s.setOverlayMode);
  const squintEnabled = useStudioStore((s) => s.squintEnabled);
  const toggleSquint = useStudioStore((s) => s.toggleSquint);
  const cvdMode = useStudioStore((s) => s.cvdMode);
  const setCvdMode = useStudioStore((s) => s.setCvdMode);
  const splitMode = useStudioStore((s) => s.splitMode);
  const setSplitMode = useStudioStore((s) => s.setSplitMode);
  const splitRatio = useStudioStore((s) => s.splitRatio);
  const setSplitRatio = useStudioStore((s) => s.setSplitRatio);
  const flashOriginal = useStudioStore((s) => s.flashOriginal);
  const activeMaskTool = useStudioStore((s) => s.activeMaskTool);
  const diagnosticResult = useStudioStore((s) => s.diagnosticResult);
  const diagnosticLoading = useStudioStore((s) => s.diagnosticLoading);
  const selectedPinIssueId = useStudioStore((s) => s.selectedPinIssueId);
  const setSelectedPinIssueId = useStudioStore((s) => s.setSelectedPinIssueId);
  const liveSilhouette = useStudioStore((s) => s.liveSilhouette);
  const spriteTransform = useStudioStore((s) => s.spriteTransform);
  const setSpriteTransform = useStudioStore((s) => s.setSpriteTransform);
  const resetSpriteTransform = useStudioStore((s) => s.resetSpriteTransform);
  const rationaleText = useStudioStore((s) => s.rationaleText);
  const colorProfileWarning = useStudioStore((s) => s.colorProfileWarning);
  const setColorProfileWarning = useStudioStore((s) => s.setColorProfileWarning);
  const toggleCanvasMatte = useStudioStore((s) => s.toggleCanvasMatte);
  const grading = useStudioStore((s) => s.grading);
  const haloPoints = useStudioStore((s) => s.haloPoints);

  // Initialize WebGL2 ChromaRenderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new ChromaRenderer(canvas);
    rendererRef.current = renderer;
    registerActiveRenderer(renderer);
    return () => {
      registerActiveRenderer(null);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Upload Main Image texture
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !mainImage) return;
    renderer.setMainImage(mainImage.data, mainImage.width, mainImage.height);
    const dims = renderer.getSceneDimensions();
    if (dims.width > 0 && dims.height > 0) {
      setSceneSize(dims);
      if (canvasRef.current) {
        canvasRef.current.width = dims.width;
        canvasRef.current.height = dims.height;
      }
    }
  }, [mainImage]);

  // Upload Background texture
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (backgroundImage) {
      renderer.setBackgroundImage(backgroundImage.data, backgroundImage.width, backgroundImage.height);
    } else {
      renderer.setBackgroundImage(null);
    }
    const dims = renderer.getSceneDimensions();
    if (dims.width > 0 && dims.height > 0) {
      setSceneSize(dims);
      if (canvasRef.current) {
        canvasRef.current.width = dims.width;
        canvasRef.current.height = dims.height;
      }
    }
  }, [backgroundImage]);

  // Upload Mask Atlas texture on full replacement
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (maskAtlas) {
      renderer.setMaskAtlas(maskAtlas.data, maskAtlas.width, maskAtlas.height);
    } else {
      renderer.setMaskAtlas(null);
    }
  }, [maskAtlas]);

  // 60fps reactive render loop (animates when outlier blinking or contour merge active)
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !mainImage) return;

    const needsAnimation =
      (grading.gamutMask.enabled && grading.gamutMask.highlightOutliers) ||
      overlayMode === 'contour-merge';

    let rafId = 0;
    const drawFrame = (nowMs: number) => {
      const params = useStudioStore.getState().getRenderParams(nowMs * 0.001);
      renderer.render(params);
      if (needsAnimation) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    mainImage,
    backgroundImage,
    maskAtlas,
    maskVersion,
    grading,
    overlayMode,
    squintEnabled,
    cvdMode,
    splitMode,
    splitRatio,
    flashOriginal,
    canvasMatte,
    spriteTransform,
    haloPoints,
    diagnosticResult,
  ]);

  // Synchronized Corner Mini-Monitors (Game Art Lab: CVD Deuteranopia/Protanopia + 15% Squint Thumbnail)
  useEffect(() => {
    if (activeLab !== 'game' || !mainImage) return;
    const timer = window.setTimeout(() => {
      const s = useStudioStore.getState();
      if (!s.mainImage) return;

      const miniW = 128;
      const aspect = sceneSize.height / Math.max(1, sceneSize.width);
      const miniH = Math.max(48, Math.round(miniW * aspect));
      const baseParams = s.getRenderParams(0);

      // 1. Live CVD Mini-Monitor
      const cvdCanvas = cvdMiniRef.current;
      if (cvdCanvas) {
        cvdCanvas.width = miniW;
        cvdCanvas.height = miniH;
        const ctx = cvdCanvas.getContext('2d');
        if (ctx) {
          const worstCvd =
            s.liveSilhouette?.metrics.worstCvdMode === 'protanopia'
              ? 'protanopia'
              : 'deuteranopia';
          const buf = renderBuffersCpu(
            s.mainImage,
            s.backgroundImage,
            s.maskAtlas,
            {
              ...baseParams,
              overlayMode: 'normal',
              squintEnabled: false,
              splitMode: 'off',
              cvdMode: worstCvd,
            },
            miniW,
            miniH,
          );
          const imgData = ctx.createImageData(miniW, miniH);
          imgData.data.set(buf.data);
          ctx.putImageData(imgData, 0, 0);
        }
      }

      // 2. Live 15% Squint Thumbnail Mini-Monitor
      const sqCanvas = squintMiniRef.current;
      if (sqCanvas) {
        const sqW = 48;
        const sqH = Math.max(24, Math.round(sqW * aspect));
        sqCanvas.width = miniW;
        sqCanvas.height = miniH;
        const ctx = sqCanvas.getContext('2d');
        if (ctx) {
          const buf = renderBuffersCpu(
            s.mainImage,
            s.backgroundImage,
            s.maskAtlas,
            {
              ...baseParams,
              overlayMode: 'normal',
              squintEnabled: true,
              splitMode: 'off',
              cvdMode: 'none',
            },
            sqW,
            sqH,
          );
          const tmp = document.createElement('canvas');
          tmp.width = sqW;
          tmp.height = sqH;
          const tCtx = tmp.getContext('2d');
          if (tCtx) {
            const imgData = tCtx.createImageData(sqW, sqH);
            imgData.data.set(buf.data);
            tCtx.putImageData(imgData, 0, 0);
            ctx.imageSmoothingEnabled = true;
            ctx.filter = 'blur(1.5px)';
            ctx.drawImage(tmp, 0, 0, miniW, miniH);
            ctx.filter = 'none';
          }
        }
      }
    }, 90);

    return () => window.clearTimeout(timer);
  }, [activeLab, mainImage, backgroundImage, grading, spriteTransform, sceneSize, canvasMatte]);

  // Clipboard Ctrl+V image paste
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          try {
            const buf = await decodeImageBlobToBuffer(blob);
            useStudioStore.getState().setMainImage(buf, 'Clipboard Paste');
            useStudioStore
              .getState()
              .showRationale(`Pasted from clipboard locally (${buf.width}×${buf.height})`);
          } catch {
            // ignore
          }
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  // Coordinate converter: clientX/Y -> artwork pixel coords & normalized UV
  const clientToCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const u = (clientX - rect.left) / rect.width;
      const v = (clientY - rect.top) / rect.height;
      return {
        u,
        v,
        px: u * sceneSize.width,
        py: v * sceneSize.height,
        rect,
      };
    },
    [sceneSize],
  );

  // Ensure a mask atlas + active region exist for L2 painting/wand
  const ensureMaskAtlasAndRegion = useCallback((): {
    atlasData: Uint8ClampedArray;
    width: number;
    height: number;
    regionId: number;
  } | null => {
    const s = useStudioStore.getState();
    if (!s.mainImage) return null;
    let atlas = s.maskAtlas;
    if (!atlas || atlas.width !== s.mainImage.width || atlas.height !== s.mainImage.height) {
      atlas = createMaskAtlas(s.mainImage.width, s.mainImage.height);
      const regions =
        s.maskRegions.length > 0
          ? s.maskRegions
          : [
              {
                id: 1,
                slug: 'region-1',
                name: 'Region 1',
                category: 'other' as const,
                areaRatio: 0,
                sampleHex: '#9A9A9A',
                locked: false,
              },
            ];
      s.setMaskAtlas(atlas, regions);
      if (rendererRef.current) {
        rendererRef.current.setMaskAtlas(atlas.data, atlas.width, atlas.height);
      }
      if (!s.activeMaskRegionId) {
        s.setActiveMaskRegionId(regions[0].id);
      }
    }
    const regionId = useStudioStore.getState().activeMaskRegionId ?? 1;
    if (!useStudioStore.getState().activeMaskRegionId) {
      useStudioStore.getState().setActiveMaskRegionId(regionId);
    }
    return { atlasData: atlas.data, width: atlas.width, height: atlas.height, regionId };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setQuickMenuPos(null);

    if (e.button === 0) {
      onCanvasClickRipple?.(e.clientX, e.clientY);
    }

    // Touch long-press for Radial QuickMenu (container-relative clamped coords)
    if (e.pointerType === 'touch') {
      const cx = e.clientX;
      const cy = e.clientY;
      longPressTimerRef.current = window.setTimeout(() => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        setQuickMenuPos({
          x: Math.max(88, Math.min(rect.width - 88, cx - rect.left)),
          y: Math.max(88, Math.min(rect.height - 88, cy - rect.top)),
        });
      }, 460);
    }

    // Pan with Space+drag or middle-mouse
    if (spaceHeld || e.button === 1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      panDragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y,
      };
      return;
    }

    if (e.button !== 0 || !mainImage) return;

    const coords = clientToCanvasCoords(e.clientX, e.clientY);
    if (!coords) return;

    // Game Art Dual-Layer Foreground Sprite Drag
    const isGameSpriteMode =
      activeLab === 'game' &&
      Boolean(backgroundImage) &&
      (spriteDragToolActive || activeMaskTool === 'none');

    if (isGameSpriteMode) {
      e.currentTarget.setPointerCapture(e.pointerId);
      spriteDragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origOffX: spriteTransform.offsetX,
        origOffY: spriteTransform.offsetY,
      };
      return;
    }

    // Inside artwork bounds for L1/L2 segmentation tools
    if (coords.u < 0 || coords.u > 1 || coords.v < 0 || coords.v > 1) return;

    const s = useStudioStore.getState();

    // Map canvas pixel coords into foreground sprite space when Game Art dual-layer BG is active
    const targetPx = s.backgroundImage
      ? (coords.px - s.spriteTransform.offsetX) / Math.max(0.05, s.spriteTransform.scale)
      : coords.px;
    const targetPy = s.backgroundImage
      ? (coords.py - s.spriteTransform.offsetY) / Math.max(0.05, s.spriteTransform.scale)
      : coords.py;

    if (
      targetPx < 0 ||
      targetPx >= mainImage.width ||
      targetPy < 0 ||
      targetPy >= mainImage.height
    ) {
      return;
    }

    if (activeMaskTool === 'eyedropper') {
      const picked = pickSoftSelectionAt(
        mainImage.data,
        mainImage.width,
        mainImage.height,
        targetPx,
        targetPy,
        3,
      );
      s.setSoftSelection(picked.selection, true);
      s.showRationale(`L1 Soft OKLab seed picked (${picked.sampleHex}) — adjust sliders to isolate this region`);
      return;
    }

    if (activeMaskTool === 'wand') {
      const ctx = ensureMaskAtlasAndRegion();
      if (!ctx) return;
      const res = magicWandFloodFill(
        mainImage.data,
        mainImage.width,
        mainImage.height,
        ctx.atlasData,
        targetPx,
        targetPy,
        ctx.regionId,
        { tolerance: s.wandTolerance, contiguous: true },
      );
      if (res.affectedPixels > 0) {
        uploadMaskDirtyRect(res.dirtyRect, res.patchRgba);
        s.bumpMaskVersion();
        s.showRationale(`Magic Wand selected ${res.affectedPixels.toLocaleString()} px into Region #${ctx.regionId}`);
      }
      return;
    }

    if (activeMaskTool === 'brush' || activeMaskTool === 'eraser') {
      const ctx = ensureMaskAtlasAndRegion();
      if (!ctx) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      brushStrokeRef.current = { active: true, lastX: targetPx, lastY: targetPy };
      const res = paintMaskStroke(
        ctx.atlasData,
        ctx.width,
        ctx.height,
        targetPx,
        targetPy,
        targetPx,
        targetPy,
        s.brushRadiusPx,
        ctx.regionId,
        { hardness: s.brushHardness, erase: activeMaskTool === 'eraser' },
      );
      if (res.affectedPixels > 0) {
        uploadMaskDirtyRect(res.dirtyRect, res.patchRgba);
        s.bumpMaskVersion();
      }
      return;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    if (draggingSplit) {
      const coords = clientToCanvasCoords(e.clientX, e.clientY);
      if (coords) {
        const nextRatio =
          splitMode === 'horizontal'
            ? coords.v
            : splitMode === 'diagonal'
              ? 0.5 * (coords.u + coords.v)
              : coords.u;
        setSplitRatio(Math.max(0.05, Math.min(0.95, nextRatio)));
      }
      return;
    }

    if (panDragRef.current.active) {
      const dx = e.clientX - panDragRef.current.startX;
      const dy = e.clientY - panDragRef.current.startY;
      setPan({ x: panDragRef.current.origX + dx, y: panDragRef.current.origY + dy });
      return;
    }

    if (spriteDragRef.current.active && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const scaleX = sceneSize.width / Math.max(1, rect.width);
      const scaleY = sceneSize.height / Math.max(1, rect.height);
      const dx = (e.clientX - spriteDragRef.current.startX) * scaleX;
      const dy = (e.clientY - spriteDragRef.current.startY) * scaleY;
      setSpriteTransform({
        offsetX: Math.round(spriteDragRef.current.origOffX + dx),
        offsetY: Math.round(spriteDragRef.current.origOffY + dy),
      });
      return;
    }

    if (brushStrokeRef.current.active) {
      const coords = clientToCanvasCoords(e.clientX, e.clientY);
      const s = useStudioStore.getState();
      if (!coords || !s.maskAtlas) return;
      const targetPx = s.backgroundImage
        ? (coords.px - s.spriteTransform.offsetX) / Math.max(0.05, s.spriteTransform.scale)
        : coords.px;
      const targetPy = s.backgroundImage
        ? (coords.py - s.spriteTransform.offsetY) / Math.max(0.05, s.spriteTransform.scale)
        : coords.py;
      const regionId = s.activeMaskRegionId ?? 1;
      const res = paintMaskStroke(
        s.maskAtlas.data,
        s.maskAtlas.width,
        s.maskAtlas.height,
        brushStrokeRef.current.lastX,
        brushStrokeRef.current.lastY,
        targetPx,
        targetPy,
        s.brushRadiusPx,
        regionId,
        { hardness: s.brushHardness, erase: s.activeMaskTool === 'eraser' },
      );
      brushStrokeRef.current.lastX = targetPx;
      brushStrokeRef.current.lastY = targetPy;
      if (res.affectedPixels > 0) {
        uploadMaskDirtyRect(res.dirtyRect, res.patchRgba);
        s.bumpMaskVersion();
      }
    }
  };

  const handlePointerUp = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    panDragRef.current.active = false;
    spriteDragRef.current.active = false;
    brushStrokeRef.current.active = false;
    setDraggingSplit(false);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.25, Math.min(8, Number((z * factor).toFixed(3)))));
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    try {
      const decoded = await decodeUploadFile(file);
      const s = useStudioStore.getState();
      s.setMainImage(decoded.image, decoded.label);
      if (decoded.isPsd && decoded.maskAtlas) {
        s.setMaskAtlas(decoded.maskAtlas, decoded.regions ?? []);
      }
      const profileMsg = formatNonSrgbWarning(decoded.colorProfile);
      s.setColorProfileWarning(profileMsg);
      s.showRationale(
        profileMsg ??
          `Loaded "${decoded.label}" locally (${decoded.image.width}×${decoded.image.height})`,
      );
    } catch {
      // ignore unsupported drop
    }
  };

  const handleBgUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const decoded = await decodeUploadFile(file);
    const s = useStudioStore.getState();
    s.setBackgroundImage(decoded.image);
    const profileMsg = formatNonSrgbWarning(decoded.colorProfile);
    if (profileMsg) s.setColorProfileWarning(profileMsg);
    s.showRationale(profileMsg ?? `Loaded background "${decoded.label}" locally`);
  };

  const handleFgUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const decoded = await decodeUploadFile(file);
    const s = useStudioStore.getState();
    s.setMainImage(decoded.image, decoded.label);
    const profileMsg = formatNonSrgbWarning(decoded.colorProfile);
    s.setColorProfileWarning(profileMsg);
    s.showRationale(profileMsg ?? `Loaded foreground sprite "${decoded.label}" locally`);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setQuickMenuPos({
      x: Math.max(88, Math.min(rect.width - 88, e.clientX - rect.left)),
      y: Math.max(88, Math.min(rect.height - 88, e.clientY - rect.top)),
    });
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const cycleSplitMode = () => {
    const order: SplitMode[] = ['off', 'vertical', 'horizontal', 'diagonal'];
    const next = order[(order.indexOf(splitMode) + 1) % order.length];
    setSplitMode(next);
  };

  // Top Strip metrics
  const balance = diagnosticResult?.report.metrics.balance;
  const balanceRatios = balance?.ratios ?? [0.6, 0.3, 0.1];
  const is5050Risk = balance ? Math.abs(balanceRatios[0] - balanceRatios[1]) < 0.14 : false;
  const topSwatches = diagnosticResult?.report.palette.slice(0, 3) ?? [];

  const silMetrics = liveSilhouette?.metrics ?? diagnosticResult?.report.metrics.silhouette;
  const silStatus =
    liveSilhouette?.status ??
    (silMetrics
      ? silMetrics.meltPerimeterRatio > 0.28 || silMetrics.deltaLSilhouette < 0.12
        ? 'melting'
        : silMetrics.meltPerimeterRatio > 0.12 || silMetrics.deltaLSilhouette < 0.2
          ? 'warning'
          : 'clear'
      : 'clear');

  const diagnosticPins = (diagnosticResult?.report.issues ?? []).flatMap((issue) =>
    issue.pins.slice(0, 2).map((pin, idx) => ({
      key: `${issue.id}-${idx}`,
      issueId: issue.id,
      severity: issue.severity,
      title: issue.title,
      x: pin.x,
      y: pin.y,
    })),
  );

  const cursorClass = spaceHeld
    ? 'cursor-grab active:cursor-grabbing'
    : activeLab === 'game' && backgroundImage && (spriteDragToolActive || activeMaskTool === 'none')
      ? 'cursor-move'
      : activeMaskTool !== 'none'
        ? 'cursor-crosshair'
        : 'cursor-default';

  const overlayButtons: Array<{ id: OverlayMode; label: string }> = [
    { id: 'normal', label: t.canvas.overlayNormal },
    { id: 'value-3', label: t.canvas.overlayValue3 },
    { id: 'value-5', label: t.canvas.overlayValue5 },
    { id: 'contour-merge', label: t.canvas.overlayContour },
    { id: 'saliency-heatmap', label: t.canvas.overlaySaliency },
  ];

  const proofingOptions: Array<{ id: ProofingCvdMode; label: string }> = [
    { id: 'none', label: t.canvas.proofingNone },
    { id: 'protanopia', label: t.canvas.proofingProtan },
    { id: 'deuteranopia', label: t.canvas.proofingDeutan },
    { id: 'tritanopia', label: t.canvas.proofingTritan },
    { id: 'tn65srgb', label: t.canvas.proofingTn65 },
    { id: 'sunlight', label: t.canvas.proofingSunlight },
  ];

  const quickMenuItems = [
    {
      label: t.canvas.qmSquint,
      angleDeg: -90,
      active: squintEnabled,
      action: () => toggleSquint(),
    },
    {
      label: t.canvas.qmValue3,
      angleDeg: -30,
      active: overlayMode === 'value-3',
      action: () => setOverlayMode(overlayMode === 'value-3' ? 'normal' : 'value-3'),
    },
    {
      label: t.canvas.qmSaliency,
      angleDeg: 30,
      active: overlayMode === 'saliency-heatmap',
      action: () =>
        setOverlayMode(overlayMode === 'saliency-heatmap' ? 'normal' : 'saliency-heatmap'),
    },
    {
      label: t.canvas.qmSplit,
      angleDeg: 90,
      active: splitMode !== 'off',
      action: () => setSplitMode(splitMode === 'off' ? 'vertical' : 'off'),
    },
    {
      label: t.canvas.qmGray18,
      angleDeg: 150,
      active: canvasMatte === '#808080',
      action: () => toggleCanvasMatte(),
    },
    {
      label: t.canvas.qmResetView,
      angleDeg: 210,
      active: false,
      action: () => resetView(),
    },
  ];

  return (
    <section
      ref={containerRef}
      className={`relative flex flex-1 flex-col overflow-hidden transition-colors duration-150 ${cursorClass}`}
      style={{ backgroundColor: canvasMatte }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      onContextMenu={handleContextMenu}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      aria-label="Interactive Color Triage Canvas"
    >
      {/* Top Canvas Telemetry Strip */}
      <div className="pointer-events-none absolute left-3 right-3 top-2.5 z-20 flex flex-wrap items-center justify-between gap-2">
        {activeLab === 'character' ? (
          /* Character Lab: 60-30-10 Proportional Balance Bar */
          <div className="pointer-events-auto flex items-center gap-2 rounded border border-[#444444] bg-[#2B2B2B]/92 px-2.5 py-1.5 backdrop-blur-sm">
            <span className="text-[10px] font-medium text-[#9A9A9A]">
              {t.canvas.balanceBarTitle}
            </span>
            <div className="flex h-3 w-36 overflow-hidden rounded-sm border border-[#444444] bg-[#333333]">
              <div
                style={{
                  width: `${Math.round(balanceRatios[0] * 100)}%`,
                  backgroundColor: topSwatches[0]?.hex ?? '#6E6E6E',
                }}
                title={`${t.canvas.balanceMain}: ${Math.round(balanceRatios[0] * 100)}%`}
              />
              <div
                style={{
                  width: `${Math.round(balanceRatios[1] * 100)}%`,
                  backgroundColor: topSwatches[1]?.hex ?? '#8C8C8C',
                }}
                title={`${t.canvas.balanceSec}: ${Math.round(balanceRatios[1] * 100)}%`}
              />
              <div
                style={{
                  width: `${Math.round(balanceRatios[2] * 100)}%`,
                  backgroundColor: topSwatches[2]?.hex ?? '#B0B0B0',
                }}
                title={`${t.canvas.balanceAcc}: ${Math.round(balanceRatios[2] * 100)}%`}
              />
            </div>
            <span className="font-mono text-[10px] text-[#D8D8D8]">
              {Math.round(balanceRatios[0] * 100)}/{Math.round(balanceRatios[1] * 100)}/
              {Math.round(balanceRatios[2] * 100)}
            </span>
            {is5050Risk && (
              <span
                className="flex items-center gap-1 rounded bg-[#D99B26]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#D99B26]"
                role="status"
              >
                <AlertTriangle className="h-3 w-3" />
                {t.canvas.balance5050Warn}
              </span>
            )}
          </div>
        ) : (
          /* Game Art Lab: Live Silhouette Separation HUD + Dual-Layer Upload Controls */
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded border border-[#444444] bg-[#2B2B2B]/92 px-2.5 py-1.5 backdrop-blur-sm">
            <span className="text-[10px] font-medium text-[#9A9A9A]">
              {t.canvas.silhouetteHud}
            </span>
            <span
              className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                silStatus === 'clear'
                  ? 'bg-[#4CAF7D]/20 text-[#4CAF7D]'
                  : silStatus === 'warning'
                    ? 'bg-[#D99B26]/20 text-[#D99B26]'
                    : 'bg-[#D9534F]/20 text-[#D9534F]'
              }`}
              role="status"
            >
              {silStatus === 'clear' ? (
                <Check className="h-3 w-3" />
              ) : silStatus === 'warning' ? (
                <AlertTriangle className="h-3 w-3" />
              ) : (
                <X className="h-3 w-3" />
              )}
              {silStatus === 'clear'
                ? t.canvas.statusClear
                : silStatus === 'warning'
                  ? t.canvas.statusWarn
                  : t.canvas.statusMelt}
            </span>
            {silMetrics && (
              <div className="flex items-center gap-2 font-mono text-[10px] text-[#D8D8D8]">
                <span>
                  {t.canvas.silhouetteDeltaL} {silMetrics.deltaLSilhouette.toFixed(2)}
                </span>
                <span>
                  {t.canvas.silhouetteMelt} {Math.round(silMetrics.meltPerimeterRatio * 100)}%
                </span>
                <span>
                  {t.canvas.silhouetteCvd} {silMetrics.minCvdDeltaE.toFixed(2)}
                </span>
              </div>
            )}
            <div className="ml-1 flex items-center gap-1 border-l border-[#444444] pl-2">
              <button
                type="button"
                className="studio-btn flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
                onClick={() => bgFileRef.current?.click()}
              >
                <ImagePlus className="h-3 w-3 text-[#9A9A9A]" />
                {t.canvas.uploadBg}
              </button>
              <button
                type="button"
                className="studio-btn flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
                onClick={() => fgFileRef.current?.click()}
              >
                <Move className="h-3 w-3 text-[#9A9A9A]" />
                {t.canvas.uploadFg}
              </button>
              <label className="flex items-center gap-1 text-[10px] text-[#9A9A9A]">
                <span>×{spriteTransform.scale.toFixed(1)}</span>
                <input
                  type="range"
                  className="studio-range w-14"
                  min={0.3}
                  max={2.5}
                  step={0.05}
                  value={spriteTransform.scale}
                  aria-label={t.canvas.spriteScale}
                  onChange={(e) => setSpriteTransform({ scale: Number(e.target.value) })}
                />
              </label>
              <button
                type="button"
                className="studio-btn rounded px-1 py-0.5 text-[10px]"
                onClick={resetSpriteTransform}
                title={t.canvas.resetSprite}
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
            <input
              ref={bgFileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,.psd"
              className="hidden"
              onChange={handleBgUpload}
            />
            <input
              ref={fgFileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,.psd"
              className="hidden"
              onChange={handleFgUpload}
            />
          </div>
        )}

        {/* Right top subtle status pill (Analyzing / Flash Original / Zoom) */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {colorProfileWarning && (
            <div
              className="flex max-w-[360px] items-center gap-1.5 rounded border border-[#D99B26]/60 bg-[#2B2B2B]/95 px-2 py-0.5 text-[10px] text-[#E6B75A] shadow-sm"
              role="status"
            >
              <AlertTriangle className="h-3 w-3 shrink-0 text-[#D99B26]" />
              <span className="truncate" title={colorProfileWarning}>
                {colorProfileWarning}
              </span>
              <button
                type="button"
                className="ml-0.5 rounded p-0.5 text-[#9A9A9A] hover:text-[#ECECEC]"
                onClick={() => setColorProfileWarning(null)}
                aria-label="Dismiss color profile notice"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
          {flashOriginal && (
            <span className="rounded border border-[#D99B26] bg-[#2B2B2B] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#D99B26]">
              {t.canvas.flashOriginal}
            </span>
          )}
          {diagnosticLoading && (
            <span className="rounded border border-[#444444] bg-[#2B2B2B]/90 px-2 py-0.5 text-[10px] text-[#9A9A9A]">
              {t.canvas.analyzing}
            </span>
          )}
          <div className="flex items-center gap-0.5 rounded border border-[#444444] bg-[#2B2B2B]/90 px-1 py-0.5">
            <button
              type="button"
              className="rounded p-0.5 text-[#9A9A9A] hover:text-[#D8D8D8]"
              onClick={() => setZoom((z) => Math.max(0.25, Number((z * 0.85).toFixed(2))))}
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className="px-1 font-mono text-[10px] text-[#D8D8D8] hover:text-[#ECECEC]"
              onClick={resetView}
              title={t.canvas.zoomFit}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="rounded p-0.5 text-[#9A9A9A] hover:text-[#D8D8D8]"
              onClick={() => setZoom((z) => Math.min(8, Number((z * 1.18).toFixed(2))))}
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Ephemeral Floating Live Rationale Pill (top-center, fades out after 1.5s, never blocks artwork) */}
      {rationaleText && (
        <div
          className="pointer-events-none absolute left-1/2 top-12 z-30 -translate-x-1/2 rounded-full border border-[#555555] bg-[#242424]/92 px-3 py-1 text-[11px] text-[#E2E2E2] shadow-lg backdrop-blur-sm"
          role="status"
          aria-live="polite"
        >
          <span className="mr-1.5 text-[#4CAF7D]">●</span>
          {rationaleText}
        </div>
      )}

      {/* Center Stage: WebGL2 Canvas + Diagnostic Pins + Split Wiper */}
      <div className="flex flex-1 items-center justify-center overflow-hidden p-8">
        <div
          className="relative flex items-center justify-center"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: 'center center',
          }}
        >
          <canvas
            ref={canvasRef}
            width={sceneSize.width}
            height={sceneSize.height}
            className="block max-h-[calc(100vh-190px)] max-w-[calc(100vw-380px)] rounded-sm shadow-2xl"
            style={{
              width: 'auto',
              height: 'auto',
              maxHeight: '72vh',
              maxWidth: '72vw',
              objectFit: 'contain',
            }}
          />

          {/* Interactive Pulsing Diagnostic Pins directly over artwork */}
          {mainImage &&
            diagnosticPins.map((pin) => {
              const isSelected = selectedPinIssueId === pin.issueId;
              const isError = pin.severity === 'error';
              const accent = isError ? '#D9534F' : '#D99B26';
              return (
                <button
                  key={pin.key}
                  type="button"
                  className={`diagnostic-pin-pulse absolute z-20 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-[11px] font-bold shadow-md transition-transform hover:scale-[1.15] ${
                    isSelected ? 'scale-125 ring-2 ring-[#ECECEC]' : ''
                  }`}
                  style={{
                    left: `${pin.x * 100}%`,
                    top: `${pin.y * 100}%`,
                    backgroundColor: '#2B2B2B',
                    borderColor: accent,
                    color: accent,
                  }}
                  title={pin.title}
                  aria-label={`Diagnostic pin: ${pin.title}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedPinIssueId(pin.issueId);
                    onPinFocused?.(pin.issueId);
                  }}
                >
                  {isError ? '×' : '!'}
                </button>
              );
            })}

          {/* Before / After Draggable Split-Screen Wiper Handle */}
          {splitMode !== 'off' && mainImage && (
            <>
              <div
                className="pointer-events-none absolute left-2 top-2 rounded bg-[#242424]/85 px-1.5 py-0.5 font-mono text-[10px] text-[#D8D8D8]"
              >
                {t.canvas.splitBefore}
              </div>
              <div
                className="pointer-events-none absolute right-2 top-2 rounded bg-[#242424]/85 px-1.5 py-0.5 font-mono text-[10px] text-[#D8D8D8]"
              >
                {t.canvas.splitAfter}
              </div>
              {splitMode === 'vertical' && (
                <div
                  className="absolute bottom-0 top-0 z-20 w-0.5 cursor-ew-resize bg-[#D8D8D8]/85"
                  style={{ left: `${splitRatio * 100}%` }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDraggingSplit(true);
                  }}
                >
                  <div className="absolute left-1/2 top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#555555] bg-[#2B2B2B] text-[#D8D8D8] shadow">
                    <Columns2 className="h-3.5 w-3.5" />
                  </div>
                </div>
              )}
              {splitMode === 'horizontal' && (
                <div
                  className="absolute left-0 right-0 z-20 h-0.5 cursor-ns-resize bg-[#D8D8D8]/85"
                  style={{ top: `${splitRatio * 100}%` }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDraggingSplit(true);
                  }}
                />
              )}
              {splitMode === 'diagonal' && (
                <div
                  className="absolute z-20 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize items-center justify-center rounded-full border border-[#555555] bg-[#2B2B2B]/95 text-[#D8D8D8] shadow"
                  style={{
                    left: `${splitRatio * 100}%`,
                    top: `${splitRatio * 100}%`,
                  }}
                  title={t.canvas.splitDiagonal}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDraggingSplit(true);
                  }}
                >
                  <Columns2 className="h-3.5 w-3.5 -rotate-45" />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Subtle 10-Second Aha Hint (when pins present & no pin clicked yet) */}
      {diagnosticPins.length > 0 && !selectedPinIssueId && !rationaleText && (
        <div className="pointer-events-none absolute bottom-14 left-1/2 z-10 -translate-x-1/2 rounded border border-[#444444] bg-[#2B2B2B]/88 px-2.5 py-1 text-[10px] text-[#9A9A9A]">
          <Sparkles className="mr-1 inline h-3 w-3 text-[#D99B26]" />
          {activeLab === 'game' ? t.canvas.dragSpriteHint : t.canvas.pinAhaHint}
        </div>
      )}

      {/* Bottom-Left Floating Overlay & Proofing Pill Bar */}
      <div className="pointer-events-auto absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-1 rounded border border-[#444444] bg-[#2B2B2B]/94 p-1 shadow-lg backdrop-blur-sm">
        {overlayButtons.map((btn) => (
          <button
            key={btn.id}
            type="button"
            className={`rounded px-2 py-1 text-[11px] transition-colors ${
              overlayMode === btn.id
                ? 'bg-[#434343] font-medium text-[#ECECEC]'
                : 'text-[#9A9A9A] hover:bg-[#353535] hover:text-[#D8D8D8]'
            }`}
            onClick={() => setOverlayMode(btn.id)}
            aria-pressed={overlayMode === btn.id}
          >
            {btn.label}
          </button>
        ))}

        {/* Squint Toggle */}
        <button
          type="button"
          className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] transition-colors ${
            squintEnabled
              ? 'bg-[#434343] font-medium text-[#ECECEC]'
              : 'text-[#9A9A9A] hover:bg-[#353535] hover:text-[#D8D8D8]'
          }`}
          onClick={toggleSquint}
          aria-pressed={squintEnabled}
        >
          <Eye className="h-3 w-3" />
          {t.canvas.overlaySquint}
        </button>

        {/* Split Wiper Mode */}
        <button
          type="button"
          className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] transition-colors ${
            splitMode !== 'off'
              ? 'bg-[#434343] font-medium text-[#ECECEC]'
              : 'text-[#9A9A9A] hover:bg-[#353535] hover:text-[#D8D8D8]'
          }`}
          onClick={cycleSplitMode}
          title={t.canvas.splitVertical}
          aria-pressed={splitMode !== 'off'}
        >
          <Columns2 className="h-3 w-3" />
          <span>
            {splitMode === 'off'
              ? t.canvas.splitOff
              : splitMode === 'vertical'
                ? t.canvas.splitVertical
                : splitMode === 'horizontal'
                  ? t.canvas.splitHorizontal
                  : t.canvas.splitDiagonal}
          </span>
        </button>

        {/* CVD & Display Proofing Dropdown */}
        <select
          className="studio-slot rounded px-1.5 py-1 text-[11px] outline-none"
          value={cvdMode}
          aria-label="CVD and Display Proofing Mode"
          onChange={(e) => setCvdMode(e.target.value as ProofingCvdMode)}
        >
          {proofingOptions.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Synchronized Corner Mini-Monitors (Game Art Lab: Live CVD + 15% Squint) */}
      {activeLab === 'game' && mainImage && (
        <div className="pointer-events-auto absolute bottom-3 right-3 z-20 flex items-end gap-2">
          <div className="rounded border border-[#444444] bg-[#2B2B2B]/94 p-1 shadow-lg">
            <div className="mb-0.5 flex items-center justify-between px-0.5 text-[9px] font-medium text-[#9A9A9A]">
              <span>{t.canvas.miniCvd}</span>
              <span className="font-mono uppercase">
                {liveSilhouette?.metrics.worstCvdMode === 'protanopia' ? 'P' : 'D'}
              </span>
            </div>
            <canvas
              ref={cvdMiniRef}
              className="block h-[64px] w-[104px] rounded-sm bg-[#3A3A3A] object-contain"
            />
          </div>
          <div className="rounded border border-[#444444] bg-[#2B2B2B]/94 p-1 shadow-lg">
            <div className="mb-0.5 px-0.5 text-[9px] font-medium text-[#9A9A9A]">
              {t.canvas.miniSquint}
            </div>
            <canvas
              ref={squintMiniRef}
              className="block h-[64px] w-[104px] rounded-sm bg-[#3A3A3A] object-contain"
            />
          </div>
        </div>
      )}

      {/* Pen & Touch 6-Way Radial QuickMenu (Right-click or long-press) */}
      {quickMenuPos && (
        <div
          className="absolute z-40"
          style={{ left: quickMenuPos.x, top: quickMenuPos.y }}
          role="menu"
          aria-label={t.canvas.quickMenuTitle}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="relative h-0 w-0">
            <button
              type="button"
              className="absolute left-0 top-0 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#555555] bg-[#242424] text-[#9A9A9A] hover:text-[#ECECEC]"
              onClick={() => setQuickMenuPos(null)}
              aria-label="Close QuickMenu"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            {quickMenuItems.map((item) => {
              const rad = (item.angleDeg * Math.PI) / 180;
              const rx = Math.cos(rad) * 66;
              const ry = Math.sin(rad) * 56;
              return (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  className={`absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium shadow-lg transition-colors ${
                    item.active
                      ? 'border-[#4CAF7D] bg-[#383838] text-[#ECECEC]'
                      : 'border-[#444444] bg-[#2B2B2B] text-[#D8D8D8] hover:bg-[#3B3B3B]'
                  }`}
                  style={{ left: rx, top: ry }}
                  onClick={() => {
                    item.action();
                    setQuickMenuPos(null);
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Drag & Drop Highlight Overlay */}
      {isDragOver && (
        <div className="pointer-events-none absolute inset-3 z-50 flex flex-col items-center justify-center rounded border-2 border-dashed border-[#D8D8D8] bg-[#242424]/85 backdrop-blur-sm">
          <p className="text-sm font-semibold text-[#ECECEC]">{t.canvas.dropHint}</p>
          <p className="mt-1 text-xs text-[#9A9A9A]">{t.canvas.dropSubhint}</p>
        </div>
      )}
    </section>
  );
};
