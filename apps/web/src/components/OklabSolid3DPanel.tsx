import React, { useEffect, useRef, useState } from 'react';
import { Box, ChevronDown, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { createGradingTransformFn, gradeSrgbCpu } from '@/gl/ChromaRenderer';
import { useI18n } from '@/i18n';
import {
  computeCloudGamutCoveragePercent,
  OklabSolid3D,
  sampleImageBufferToOklabCloud,
  type SolidSamplePoint,
} from '@/lib/oklab-solid-3d';
import { useStudioStore } from '@/store/studioStore';

export interface OklabSolid3DPanelProps {
  /** Render inside a collapsible card header (Checkup tab) vs embedded body (Tune tab) */
  collapsible?: boolean;
  defaultExpanded?: boolean;
  /** CSS pixel height of the 3D viewport canvas */
  heightPx?: number;
}

const THROTTLE_MS = 60;

export const OklabSolid3DPanel: React.FC<OklabSolid3DPanelProps> = ({
  collapsible = true,
  defaultExpanded = true,
  heightPx = 212,
}) => {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const solidRef = useRef<OklabSolid3D | null>(null);
  const cloudRef = useRef<SolidSamplePoint[]>([]);
  const lastComputeTsRef = useRef<number>(0);
  const pendingTimerRef = useRef<number | null>(null);

  const [expanded, setExpanded] = useState<boolean>(defaultExpanded);
  const [autoOrbit, setAutoOrbit] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [pointCount, setPointCount] = useState<number>(0);
  const [gamutPct, setGamutPct] = useState<number>(0);

  // Subscribe to all relevant Studio state slices so sliders, A-H variants, Mood Keys,
  // Gamut Mask, Lab switches, and custom PNG/PSD uploads move the 3D cloud live.
  const mainImage = useStudioStore((s) => s.mainImage);
  const backgroundImage = useStudioStore((s) => s.backgroundImage);
  const activeLab = useStudioStore((s) => s.activeLab);
  const grading = useStudioStore((s) => s.grading);
  const activeMoodKeyId = useStudioStore((s) => s.activeMoodKeyId);
  const gamutMask = useStudioStore((s) => s.grading.gamutMask);

  const isVisible = !collapsible || expanded;

  // Mount OklabSolid3D & drive 60fps rAF loop whenever canvas is visible
  useEffect(() => {
    if (!isVisible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let solid: OklabSolid3D;
    try {
      solid = new OklabSolid3D(canvas, {
        backgroundHex: '#2B2B2B',
        vignetteInner: 'rgba(66, 66, 66, 0.34)',
        vignetteOuter: 'rgba(43, 43, 43, 0)',
        cornerTickColor: 'rgba(216, 216, 216, 0.16)',
        initialAutoOrbit: autoOrbit,
      });
    } catch {
      return;
    }

    solidRef.current = solid;
    if (cloudRef.current.length > 0) {
      solid.setCloud(cloudRef.current, 0);
    }

    let rafId = 0;
    let active = true;
    const tick = (ts: number) => {
      if (!active) return;
      solid.render(ts);
      rafId = window.requestAnimationFrame(tick);
    };
    // Paint an immediate frame so canvas is crisp on first render
    solid.render(performance.now());
    rafId = window.requestAnimationFrame(tick);

    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
      solid.destroy();
      if (solidRef.current === solid) {
        solidRef.current = null;
      }
    };
    // autoOrbit is synced by a dedicated effect below so toggling orbit never recreates the engine
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible]);

  // Sync Auto-Orbit toggle to live engine without re-mounting
  useEffect(() => {
    solidRef.current?.setAutoOrbit(autoOrbit);
  }, [autoOrbit]);

  // Re-sample 450-point live OKLab cloud smoothly (throttled ~60ms on slider drag)
  useEffect(() => {
    const computeAndPushCloud = () => {
      lastComputeTsRef.current = performance.now();
      const renderParams = useStudioStore.getState().getRenderParams(0);
      const baseGradeFn = createGradingTransformFn(renderParams);
      const gradeFn = renderParams.softSelection.enabled
        ? (r: number, g: number, b: number): [number, number, number] => {
            const [or, og, ob] = gradeSrgbCpu(r, g, b, renderParams, 0, 0);
            return [or, og, ob];
          }
        : baseGradeFn;

      let samples: SolidSamplePoint[] = [];
      if (activeLab === 'game' && backgroundImage && mainImage) {
        const bgPts = sampleImageBufferToOklabCloud(
          backgroundImage.data,
          backgroundImage.width,
          backgroundImage.height,
          310,
          gradeFn,
          false,
        );
        const fgPts = sampleImageBufferToOklabCloud(
          mainImage.data,
          mainImage.width,
          mainImage.height,
          140,
          gradeFn,
          true,
        );
        samples = [...bgPts, ...fgPts];
      } else if (mainImage) {
        samples = sampleImageBufferToOklabCloud(
          mainImage.data,
          mainImage.width,
          mainImage.height,
          450,
          gradeFn,
          false,
        );
      }

      cloudRef.current = samples;
      solidRef.current?.setCloud(samples, 0);
      setPointCount(samples.length);
      setGamutPct(computeCloudGamutCoveragePercent(samples));
    };

    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }

    const elapsed = performance.now() - lastComputeTsRef.current;
    if (elapsed >= THROTTLE_MS || cloudRef.current.length === 0) {
      computeAndPushCloud();
    } else {
      pendingTimerRef.current = window.setTimeout(() => {
        pendingTimerRef.current = null;
        computeAndPushCloud();
      }, THROTTLE_MS - elapsed);
    }

    return () => {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
    };
  }, [mainImage, backgroundImage, activeLab, grading, activeMoodKeyId, gamutMask]);

  const handleToggleOrbit = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setAutoOrbit((prev) => !prev);
  };

  const handleResetCamera = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    solidRef.current?.resetCamera();
  };

  const controlButtons = (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className={`flex h-5 w-5 items-center justify-center rounded border border-[#444444] transition-colors ${
          autoOrbit
            ? 'bg-[#3D3D3D] text-[#D8D8D8]'
            : 'bg-[#2B2B2B] text-[#9A9A9A] hover:text-[#D8D8D8]'
        }`}
        onClick={handleToggleOrbit}
        aria-pressed={autoOrbit}
        aria-label={autoOrbit ? t.inspector.solid3dOrbitPause : t.inspector.solid3dOrbitPlay}
        title={autoOrbit ? t.inspector.solid3dOrbitPause : t.inspector.solid3dOrbitPlay}
      >
        {autoOrbit ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
      </button>
      <button
        type="button"
        className="flex h-5 w-5 items-center justify-center rounded border border-[#444444] bg-[#2B2B2B] text-[#9A9A9A] transition-colors hover:bg-[#383838] hover:text-[#D8D8D8]"
        onClick={handleResetCamera}
        aria-label={t.inspector.solid3dResetCamera}
        title={t.inspector.solid3dResetCamera}
      >
        <RotateCcw className="h-2.5 w-2.5" />
      </button>
    </div>
  );

  const viewportBody = (
    <div className="space-y-1.5">
      <div className="relative overflow-hidden rounded border border-[#444444] bg-[#2B2B2B]">
        <canvas
          ref={canvasRef}
          data-testid="studio-oklab-solid-canvas"
          className="block w-full touch-none select-none"
          style={{ height: `${heightPx}px` }}
          aria-label={t.inspector.solid3dTitle}
        />
        <span className="pointer-events-none absolute bottom-1.5 left-2 rounded bg-[#333333]/85 px-1.5 py-0.5 font-mono text-[9px] text-[#9A9A9A]">
          {t.inspector.solid3dDragHint}
        </span>
      </div>

      {/* Compact ISO 3664 telemetry readout */}
      <div className="flex items-center justify-between rounded border border-[#444444] bg-[#333333] px-2 py-1 font-mono text-[10px] text-[#9A9A9A]">
        <span className="truncate">
          {t.inspector.solid3dReadoutHull} ·{' '}
          <strong className="font-semibold text-[#D8D8D8]">{pointCount}</strong>{' '}
          {t.inspector.solid3dReadoutCloud}
        </span>
        <span className="shrink-0 pl-1.5">
          {t.inspector.solid3dReadoutGamut}{' '}
          <strong className="font-semibold text-[#D8D8D8]">{gamutPct}%</strong>
        </span>
      </div>
    </div>
  );

  if (!collapsible) {
    return (
      <div className="space-y-2 rounded border border-[#444444] bg-[#2B2B2B] p-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#D8D8D8]">
            <Box className="h-3.5 w-3.5 text-[#9A9A9A]" />
            <span>{t.inspector.solid3dTitle}</span>
          </div>
          {controlButtons}
        </div>
        {viewportBody}
      </div>
    );
  }

  return (
    <section
      className="overflow-hidden rounded border border-[#444444] bg-[#2B2B2B]"
      aria-label={t.inspector.solid3dTitle}
    >
      <div
        className={`flex items-center justify-between bg-[#333333] px-2 py-1.5 ${
          expanded ? 'border-b border-[#444444]' : ''
        }`}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-[#D8D8D8] hover:text-[#ECECEC]"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#9A9A9A]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#9A9A9A]" />
          )}
          <Box className="h-3 w-3 shrink-0 text-[#9A9A9A]" />
          <span className="truncate">{t.inspector.solid3dTitle}</span>
        </button>
        {expanded && controlButtons}
      </div>

      {expanded && <div className="p-2">{viewportBody}</div>}
    </section>
  );
};
