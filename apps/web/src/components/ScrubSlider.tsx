import React, { useRef } from 'react';

export interface ScrubSliderProps {
  id?: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  formatValue?: (v: number) => string;
  onStart?: () => void;
  onChange: (next: number) => void;
  onEnd?: () => void;
  highlighted?: boolean;
  disabled?: boolean;
}

/**
 * Studio slider with Pen & Touch ergonomics:
 * - Drag horizontally directly on the label to scrub value.
 * - Hold `Shift` while scrubbing for 0.1× fine precision!
 * - Double-click label or value readout to reset to `defaultValue`.
 * - Full ARIA `aria-valuetext` and keyboard arrow support.
 */
export const ScrubSlider: React.FC<ScrubSliderProps> = ({
  id,
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue = 0,
  unit = '',
  formatValue,
  onStart,
  onChange,
  onEnd,
  highlighted = false,
  disabled = false,
}) => {
  const dragStateRef = useRef<{
    startX: number;
    startVal: number;
    active: boolean;
  }>({ startX: 0, startVal: value, active: false });

  const clampAndQuantize = (raw: number): number => {
    const clamped = Math.max(min, Math.min(max, raw));
    const decimals = step < 1 ? Math.min(4, Math.ceil(-Math.log10(step)) + 1) : 0;
    return Number(clamped.toFixed(decimals));
  };

  const formatted = formatValue
    ? formatValue(value)
    : `${value > 0 && min < 0 ? '+' : ''}${step >= 1 ? Math.round(value) : value.toFixed(2)}${unit}`;

  const handleLabelPointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (disabled || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = { startX: e.clientX, startVal: value, active: true };
    onStart?.();
  };

  const handleLabelPointerMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!dragStateRef.current.active || disabled) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const span = max - min;
    const sensitivity = e.shiftKey ? 0.1 : 1.0;
    const next = clampAndQuantize(dragStateRef.current.startVal + (dx / 180) * span * sensitivity);
    onChange(next);
  };

  const handleLabelPointerUp = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    onEnd?.();
  };

  const handleDoubleClick = () => {
    if (disabled) return;
    onStart?.();
    onChange(defaultValue);
    onEnd?.();
  };

  return (
    <div
      className={`rounded px-2 py-1.5 transition-colors ${
        highlighted
          ? 'bg-[#383838] ring-1 ring-[#D99B26]'
          : 'bg-[#303030]/60 hover:bg-[#333333]'
      }`}
    >
      <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
        <span
          className="scrub-label truncate text-[#D8D8D8]"
          title="Drag horizontally to scrub (hold Shift for 0.1× fine precision; double-click to reset)"
          onPointerDown={handleLabelPointerDown}
          onPointerMove={handleLabelPointerMove}
          onPointerUp={handleLabelPointerUp}
          onPointerCancel={handleLabelPointerUp}
          onDoubleClick={handleDoubleClick}
        >
          {label}
        </span>
        <button
          type="button"
          className="font-mono text-[11px] text-[#9A9A9A] hover:text-[#D8D8D8]"
          onDoubleClick={handleDoubleClick}
          title="Double-click to reset"
          tabIndex={-1}
        >
          {formatted}
        </button>
      </div>
      <input
        id={id}
        type="range"
        className="studio-range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={`${label}: ${formatted}`}
        onPointerDown={() => onStart?.()}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={() => onEnd?.()}
      />
    </div>
  );
};
