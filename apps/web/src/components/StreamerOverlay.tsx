import React from 'react';
import { Camera, Play, Radio, Shield, Trash2 } from 'lucide-react';
import { captureCurrentThumbnail } from '@/labs/canvasBridge';
import { useI18n } from '@/i18n';
import { useStudioStore } from '@/store/studioStore';

export interface StreamerRipple {
  id: number;
  x: number;
  y: number;
}

export interface StreamerOverlayProps {
  ripples: StreamerRipple[];
  pressedKeys: string[];
}

export const StreamerOverlay: React.FC<StreamerOverlayProps> = ({ ripples, pressedKeys }) => {
  const { t } = useI18n();

  const streamerMode = useStudioStore((s) => s.streamerMode);
  const streamerSteps = useStudioStore((s) => s.streamerSteps);
  const activeStreamerStep = useStudioStore((s) => s.activeStreamerStep);
  const captureStreamerStep = useStudioStore((s) => s.captureStreamerStep);
  const applyStreamerStep = useStudioStore((s) => s.applyStreamerStep);
  const clearStreamerSteps = useStudioStore((s) => s.clearStreamerSteps);
  const rationaleText = useStudioStore((s) => s.rationaleText);
  const showRationale = useStudioStore((s) => s.showRationale);

  if (!streamerMode) return null;

  const stepIndices: Array<0 | 1 | 2> = [0, 1, 2];

  return (
    <>
      {/* Click Ripple Rings */}
      <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
        {ripples.map((rip) => (
          <span
            key={rip.id}
            className="streamer-ripple-ring absolute h-10 w-10 rounded-full border-2 border-[#D8D8D8]/85"
            style={{ left: rip.x, top: rip.y }}
          />
        ))}
      </div>

      {/* Top-Left Streamer Privacy & Teaching Step Recorder Strip */}
      <div className="pointer-events-auto fixed left-3 top-[92px] z-30 flex flex-col gap-1.5">
        <div className="flex items-center gap-2 rounded border border-[#D9534F]/60 bg-[#242424]/92 px-2.5 py-1 text-[10px] shadow-lg">
          <Radio className="h-3 w-3 text-[#D9534F]" />
          <span className="font-mono font-bold tracking-wider text-[#ECECEC]">
            {t.streamer.badge}
          </span>
          <span className="flex items-center gap-1 border-l border-[#444444] pl-2 text-[#9A9A9A]">
            <Shield className="h-3 w-3 text-[#4CAF7D]" />
            {t.streamer.privacyMask}
          </span>
        </div>

        {/* Step 1 -> Step 2 -> Step 3 Teaching Snapshot Recorder & Playback */}
        <div className="flex items-center gap-1 rounded border border-[#444444] bg-[#242424]/92 p-1 shadow-lg">
          {stepIndices.map((idx) => {
            const snap = streamerSteps[idx];
            const isActive = activeStreamerStep === idx;
            return (
              <div
                key={idx}
                className={`flex items-center gap-1 rounded border px-1.5 py-1 text-[10px] ${
                  isActive
                    ? 'border-[#4CAF7D] bg-[#333D36]'
                    : 'border-[#444444] bg-[#2B2B2B]'
                }`}
              >
                <span className="font-mono font-semibold text-[#D8D8D8]">
                  {t.streamer.stepLabel} {idx + 1}
                </span>
                <button
                  type="button"
                  className="rounded p-0.5 text-[#9A9A9A] hover:bg-[#3B3B3B] hover:text-[#ECECEC]"
                  title={`${t.streamer.captureStep} ${t.streamer.stepLabel} ${idx + 1}`}
                  onClick={() => {
                    const thumb = captureCurrentThumbnail(140);
                    captureStreamerStep(idx, `Step ${idx + 1}`, rationaleText || undefined, thumb);
                    showRationale(`Recorded Teaching Snapshot Step ${idx + 1}`);
                  }}
                >
                  <Camera className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  className="rounded p-0.5 text-[#9A9A9A] hover:bg-[#3B3B3B] hover:text-[#4CAF7D] disabled:opacity-35"
                  disabled={!snap}
                  title={`${t.streamer.playStep} ${t.streamer.stepLabel} ${idx + 1}`}
                  onClick={() => {
                    applyStreamerStep(idx);
                    showRationale(`Playback → Step ${idx + 1}`);
                  }}
                >
                  <Play className="h-3 w-3" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className="rounded p-1 text-[#9A9A9A] hover:bg-[#3B3B3B] hover:text-[#D9534F]"
            title={t.streamer.clearSteps}
            onClick={clearStreamerSteps}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Bottom-Center Keycap HUD + Cinema Subtitle Bar */}
      <div className="pointer-events-none fixed bottom-[106px] left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-1.5">
        {pressedKeys.length > 0 && (
          <div className="flex items-center gap-1">
            {pressedKeys.map((k, idx) => (
              <kbd
                key={`${k}-${idx}`}
                className="rounded border border-[#666666] bg-[#242424]/95 px-2 py-0.5 font-mono text-xs font-bold text-[#ECECEC] shadow-md"
              >
                {k}
              </kbd>
            ))}
          </div>
        )}

        <div className="max-w-xl rounded border border-[#555555] bg-[#1E1E1E]/92 px-4 py-1.5 text-center text-xs font-medium text-[#ECECEC] shadow-xl backdrop-blur-sm">
          {rationaleText ? (
            <span>
              <span className="mr-2 rounded bg-[#4CAF7D]/25 px-1.5 py-0.5 font-mono text-[10px] text-[#4CAF7D]">
                {t.streamer.activeControl}
              </span>
              {rationaleText}
            </span>
          ) : (
            <span className="text-[#9A9A9A]">{t.streamer.idleHint}</span>
          )}
        </div>
      </div>
    </>
  );
};
