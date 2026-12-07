import React, { useMemo, useRef, useState } from 'react';
import { oklabToSrgb } from '@chromalint/color-core';
import { useI18n } from '@/i18n';
import { useStudioStore } from '@/store/studioStore';
import { ScrubSlider } from './ScrubSlider';

const WHEEL_SIZE = 216;
const HALF = WHEEL_SIZE / 2;
const MAX_AB = 0.34;
const RADIUS_PX = HALF - 16;

function abToPx(a: number, b: number): { x: number; y: number } {
  return {
    x: HALF + (a / MAX_AB) * RADIUS_PX,
    y: HALF - (b / MAX_AB) * RADIUS_PX,
  };
}

function pxToAb(x: number, y: number): { a: number; b: number } {
  let a = ((x - HALF) / RADIUS_PX) * MAX_AB;
  let b = ((HALF - y) / RADIUS_PX) * MAX_AB;
  const dist = Math.hypot(a, b);
  if (dist > MAX_AB) {
    a = (a / dist) * MAX_AB;
    b = (b / dist) * MAX_AB;
  }
  return { a: Number(a.toFixed(4)), b: Number(b.toFixed(4)) };
}

function makeHarmonyPolygon(
  preset: 'comp' | 'analog' | 'triad' | 'split' | 'atmos',
): Array<{ a: number; b: number }> {
  const pt = (deg: number, r: number) => {
    const rad = (deg * Math.PI) / 180;
    return { a: Number((Math.cos(rad) * r).toFixed(4)), b: Number((Math.sin(rad) * r).toFixed(4)) };
  };
  switch (preset) {
    case 'comp':
      return [pt(28, 0.24), pt(52, 0.14), pt(208, 0.22), pt(232, 0.14)];
    case 'analog':
      return [pt(15, 0.24), pt(58, 0.24), pt(98, 0.21), pt(55, 0.04)];
    case 'triad':
      return [pt(30, 0.23), pt(150, 0.22), pt(270, 0.22)];
    case 'split':
      return [pt(32, 0.24), pt(182, 0.21), pt(242, 0.21), pt(110, 0.04)];
    case 'atmos':
      return [pt(210, 0.19), pt(265, 0.15), pt(48, 0.17), pt(125, 0.08)];
  }
}

export const GamutMaskWheel: React.FC = () => {
  const { t } = useI18n();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const gamutMask = useStudioStore((s) => s.grading.gamutMask);
  const setGamutMask = useStudioStore((s) => s.setGamutMask);
  const pushHistoryCheckpoint = useStudioStore((s) => s.pushHistoryCheckpoint);
  const showRationale = useStudioStore((s) => s.showRationale);
  const overlays = useStudioStore((s) => s.diagnosticResult?.overlays);

  // Build chromatic hue reference ring dots (36 samples around OKLab L=0.68, C=0.14)
  const hueRingDots = useMemo(() => {
    const dots: Array<{ x: number; y: number; color: string }> = [];
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2;
      const a = Math.cos(ang) * 0.26;
      const b = Math.sin(ang) * 0.26;
      const srgb = oklabToSrgb(0.68, Math.cos(ang) * 0.14, Math.sin(ang) * 0.14, true);
      const pos = abToPx(a, b);
      dots.push({
        x: pos.x,
        y: pos.y,
        color: `rgb(${Math.round(srgb.r * 255)}, ${Math.round(srgb.g * 255)}, ${Math.round(srgb.b * 255)})`,
      });
    }
    return dots;
  }, []);

  const polygon =
    gamutMask.polygon.length >= 3 ? gamutMask.polygon : makeHarmonyPolygon('atmos');

  const toSvgPoints = (pts: ReadonlyArray<{ a?: number; b?: number; x?: number; y?: number }>) =>
    pts
      .map((p) => {
        const aVal = p.a ?? p.x ?? 0;
        const bVal = p.b ?? p.y ?? 0;
        const px = abToPx(aVal, bVal);
        return `${px.x.toFixed(1)},${px.y.toFixed(1)}`;
      })
      .join(' ');

  const handleVertexDown = (idx: number, e: React.PointerEvent<SVGCircleElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pushHistoryCheckpoint();
    if (gamutMask.polygon.length < 3) {
      setGamutMask({ polygon, enabled: true }, false);
    }
    setDragIdx(idx);
  };

  const handleSvgMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragIdx === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * WHEEL_SIZE;
    const y = ((e.clientY - rect.top) / rect.height) * WHEEL_SIZE;
    const ab = pxToAb(x, y);
    const nextPoly = polygon.map((p, i) => (i === dragIdx ? ab : p));
    setGamutMask({ polygon: nextPoly, enabled: true }, false);
  };

  const handleSvgUp = () => {
    if (dragIdx !== null) {
      setDragIdx(null);
      showRationale('Gamut mask polygon sculpted — out-of-gamut chroma softly pulled toward harmony boundary');
    }
  };

  const applyPreset = (preset: 'comp' | 'analog' | 'triad' | 'split' | 'atmos') => {
    const nextPoly = makeHarmonyPolygon(preset);
    setGamutMask({ polygon: nextPoly, enabled: true }, true);
    showRationale(`Applied ${preset} gamut mask lens`);
  };

  return (
    <div className="space-y-2 rounded border border-[#444444] bg-[#2F2F2F] p-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-[#D8D8D8]">{t.inspector.gamutSection}</span>
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#D8D8D8]">
          <input
            type="checkbox"
            checked={gamutMask.enabled}
            onChange={(e) => {
              const enabled = e.target.checked;
              setGamutMask(
                {
                  enabled,
                  polygon: gamutMask.polygon.length >= 3 ? gamutMask.polygon : polygon,
                },
                true,
              );
              showRationale(
                enabled
                  ? 'Gamut Mask active: restraining stray chroma into chosen OKLab harmony'
                  : 'Gamut Mask disabled',
              );
            }}
          />
          <span>{t.inspector.gamutEnable}</span>
        </label>
      </div>

      {/* Harmony Presets */}
      <div className="grid grid-cols-5 gap-1">
        {(
          [
            ['comp', t.inspector.gamutPresetComp],
            ['analog', t.inspector.gamutPresetAnalog],
            ['triad', t.inspector.gamutPresetTriad],
            ['split', t.inspector.gamutPresetSplit],
            ['atmos', t.inspector.gamutPresetAtmos],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className="studio-btn rounded px-1 py-0.5 text-[10px]"
            onClick={() => applyPreset(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Interactive OKLab (a, b) Polar Wheel */}
      <div className="flex justify-center">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}`}
          className="h-[196px] w-[196px] select-none rounded-full border border-[#444444] bg-[#252525]"
          onPointerMove={handleSvgMove}
          onPointerUp={handleSvgUp}
          onPointerLeave={handleSvgUp}
          role="img"
          aria-label={t.inspector.gamutSection}
        >
          {/* Polar grid rings */}
          <circle cx={HALF} cy={HALF} r={RADIUS_PX * 0.35} fill="none" stroke="#383838" strokeWidth={1} />
          <circle cx={HALF} cy={HALF} r={RADIUS_PX * 0.7} fill="none" stroke="#383838" strokeWidth={1} />
          <circle cx={HALF} cy={HALF} r={RADIUS_PX} fill="none" stroke="#444444" strokeWidth={1} />
          <line x1={16} y1={HALF} x2={WHEEL_SIZE - 16} y2={HALF} stroke="#363636" strokeWidth={1} />
          <line x1={HALF} y1={16} x2={HALF} y2={WHEEL_SIZE - 16} stroke="#363636" strokeWidth={1} />

          {/* Hue orientation dots */}
          {hueRingDots.map((dot, i) => (
            <circle key={i} cx={dot.x} cy={dot.y} r={2.2} fill={dot.color} opacity={0.78} />
          ))}

          {/* Reference sRGB boundary hull */}
          {overlays?.srgbMaxHull && overlays.srgbMaxHull.length >= 3 && (
            <polygon
              points={toSvgPoints(overlays.srgbMaxHull)}
              fill="none"
              stroke="#5A5A5A"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          )}

          {/* Measured artwork gamut hull */}
          {overlays?.gamutHull && overlays.gamutHull.length >= 3 && (
            <polygon
              points={toSvgPoints(overlays.gamutHull)}
              fill="rgba(216, 216, 216, 0.14)"
              stroke="#9A9A9A"
              strokeWidth={1.2}
            />
          )}

          {/* Active Gamut Mask Polygon */}
          <polygon
            points={toSvgPoints(polygon)}
            fill={gamutMask.enabled ? 'rgba(76, 175, 125, 0.16)' : 'rgba(154, 154, 154, 0.08)'}
            stroke={gamutMask.enabled ? '#4CAF7D' : '#7A7A7A'}
            strokeWidth={1.8}
          />

          {/* Draggable Vertices */}
          {polygon.map((pt, idx) => {
            const px = abToPx(pt.a, pt.b);
            return (
              <circle
                key={idx}
                cx={px.x}
                cy={px.y}
                r={5.5}
                fill={dragIdx === idx ? '#ECECEC' : '#333333'}
                stroke={gamutMask.enabled ? '#4CAF7D' : '#9A9A9A'}
                strokeWidth={2}
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => handleVertexDown(idx, e)}
              />
            );
          })}

          {/* Neutral center dot */}
          <circle cx={HALF} cy={HALF} r={2} fill="#808080" />
        </svg>
      </div>

      <p className="text-center text-[10px] text-[#9A9A9A]">{t.inspector.gamutDragHint}</p>

      <ScrubSlider
        label={t.inspector.gamutSnap}
        value={gamutMask.snapStrength}
        min={0}
        max={1}
        step={0.02}
        defaultValue={0.65}
        formatValue={(v) => `${Math.round(v * 100)}%`}
        onStart={pushHistoryCheckpoint}
        onChange={(v) => setGamutMask({ snapStrength: v }, false)}
      />

      <label className="flex cursor-pointer items-center justify-between px-1 text-[11px] text-[#D8D8D8]">
        <span>{t.inspector.gamutBlinkOutliers}</span>
        <input
          type="checkbox"
          checked={gamutMask.highlightOutliers}
          onChange={(e) => setGamutMask({ highlightOutliers: e.target.checked }, true)}
        />
      </label>
    </div>
  );
};
