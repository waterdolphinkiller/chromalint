import React, { useMemo } from 'react';
import { Copy, X } from 'lucide-react';
import { renderSnapshotThumbnail } from '@/labs/canvasBridge';
import { useI18n } from '@/i18n';
import { useStudioStore } from '@/store/studioStore';

export interface MatrixCompareModalProps {
  open: boolean;
  onClose: () => void;
}

export const MatrixCompareModal: React.FC<MatrixCompareModalProps> = ({ open, onClose }) => {
  const { t } = useI18n();
  const variants = useStudioStore((s) => s.variants);
  const compareVariantIds = useStudioStore((s) => s.compareVariantIds);
  const activeVariantId = useStudioStore((s) => s.activeVariantId);
  const selectVariant = useStudioStore((s) => s.selectVariant);
  const forkVariant = useStudioStore((s) => s.forkVariant);
  const canvasMatte = useStudioStore((s) => s.canvasMatte);

  const displayVariants = useMemo(() => {
    const selected =
      compareVariantIds.length >= 2
        ? variants.filter((v) => compareVariantIds.includes(v.id))
        : variants.slice(0, 8);
    return selected.map((v) => ({
      ...v,
      thumb: v.thumbnailDataUrl || renderSnapshotThumbnail(v.grading, 260),
    }));
  }, [variants, compareVariantIds]);

  if (!open) return null;

  const gridCols = displayVariants.length <= 4 ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t.matrix.title}
      onClick={onClose}
    >
      <div
        className="studio-panel flex max-h-[88vh] w-full max-w-5xl flex-col rounded border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#444444] px-4 py-2.5">
          <div>
            <h2 className="text-sm font-semibold text-[#ECECEC]">{t.matrix.title}</h2>
            <p className="text-[11px] text-[#9A9A9A]">{t.matrix.subtitle}</p>
          </div>
          <button
            type="button"
            className="studio-btn rounded p-1"
            onClick={onClose}
            aria-label={t.matrix.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="studio-scroll flex-1 overflow-y-auto p-4">
          {displayVariants.length < 2 ? (
            <div className="rounded border border-dashed border-[#444444] p-8 text-center text-xs text-[#9A9A9A]">
              {t.matrix.emptyHint}
            </div>
          ) : (
            <div className={`grid gap-3 ${gridCols}`}>
              {displayVariants.map((v) => {
                const isActive = v.id === activeVariantId;
                return (
                  <div
                    key={v.id}
                    className={`flex flex-col overflow-hidden rounded border ${
                      isActive ? 'border-[#4CAF7D]' : 'border-[#444444]'
                    } bg-[#303030]`}
                  >
                    <div
                      className="relative flex aspect-[4/3] items-center justify-center p-2"
                      style={{ backgroundColor: canvasMatte }}
                    >
                      {v.thumb && (
                        <img
                          src={v.thumb}
                          alt={v.label}
                          className="max-h-full max-w-full object-contain"
                        />
                      )}
                      <span className="absolute left-2 top-2 rounded bg-[#242424]/90 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#ECECEC]">
                        {v.slot}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-[#444444] px-2.5 py-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[#ECECEC]">{v.label}</div>
                        <div className="font-mono text-[10px] text-[#9A9A9A]">
                          ΔL:{v.grading.global.deltaL.toFixed(2)} · ΔC:
                          {v.grading.global.deltaC.toFixed(2)} · Δh:
                          {Math.round(v.grading.global.deltaH)}°
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          className="studio-btn rounded px-2 py-1 text-[10px]"
                          onClick={() => {
                            selectVariant(v.id);
                            onClose();
                          }}
                        >
                          {t.matrix.selectActive}
                        </button>
                        <button
                          type="button"
                          className="studio-btn rounded p-1"
                          disabled={variants.length >= 8}
                          onClick={() => forkVariant(v.id)}
                          title={t.matrix.fork}
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
