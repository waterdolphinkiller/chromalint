import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, Save, Sparkles, X } from 'lucide-react';
import { validatePack, type StyleRulePack } from '@chromalint/pack-schema';
import { STYLE_PACKS, getLocalizedPackText } from '@/lib/registry';
import { saveCustomPack } from '@/lib/db';
import { downloadText } from '@/lib/export-helpers';
import { useI18n } from '@/i18n';
import { useStudioStore } from '@/store/studioStore';
import { ScrubSlider } from './ScrubSlider';

export interface PackStudioModalProps {
  open: boolean;
  onClose: () => void;
}

function clonePackForEditing(base: StyleRulePack): StyleRulePack {
  const copy: StyleRulePack = structuredClone(base);
  copy.id = `${base.id}-custom`.slice(0, 60);
  copy.name = `${base.name} (Custom)`;
  copy.version = '1.0.0';
  copy.license = 'CC-BY-4.0';
  return copy;
}

export const PackStudioModal: React.FC<PackStudioModalProps> = ({ open, onClose }) => {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState<StyleRulePack>(() => clonePackForEditing(STYLE_PACKS[0]));
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const upsertCustomPack = useStudioStore((s) => s.upsertCustomPack);
  const setActiveStylePack = useStudioStore((s) => s.setActiveStylePack);
  const showRationale = useStudioStore((s) => s.showRationale);

  const validation = useMemo(() => validatePack('style', draft), [draft]);
  const prettyJson = useMemo(() => JSON.stringify(draft, null, 2), [draft]);

  if (!open) return null;

  const updateThreshold = <K extends keyof StyleRulePack['thresholds']>(
    key: K,
    value: StyleRulePack['thresholds'][K],
  ) => {
    setDraft((prev) => ({
      ...prev,
      thresholds: {
        ...prev.thresholds,
        [key]: value,
      },
    }));
  };

  const handleCloneTemplate = (packId: string) => {
    const found = STYLE_PACKS.find((p) => p.id === packId);
    if (found) {
      setDraft(clonePackForEditing(found));
    }
  };

  const handleApplyLive = () => {
    if (!validation.ok) return;
    upsertCustomPack(validation.data);
    setActiveStylePack(validation.data.id, true);
    showRationale(`Applied custom Style Pack "${validation.data.name}" live`);
  };

  const handleSaveLocal = async () => {
    if (!validation.ok) return;
    upsertCustomPack(validation.data);
    await saveCustomPack(validation.data);
    setActiveStylePack(validation.data.id, false);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard?.writeText(prettyJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // ignore
    }
  };

  const handleDownloadJson = () => {
    if (!validation.ok) return;
    downloadText(prettyJson, `${validation.data.id}.pack.json`, 'application/json;charset=utf-8');
    showRationale(`Downloaded ${validation.data.id}.pack.json (CC-BY-4.0 submission ready)`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t.packStudio.title}
      onClick={onClose}
    >
      <div
        className="studio-panel flex max-h-[90vh] w-full max-w-4xl flex-col rounded border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#444444] px-4 py-2.5">
          <div>
            <h2 className="text-sm font-semibold text-[#ECECEC]">{t.packStudio.title}</h2>
            <p className="text-[11px] text-[#9A9A9A]">{t.packStudio.subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            {validation.ok ? (
              <span className="flex items-center gap-1 rounded bg-[#4CAF7D]/20 px-2 py-0.5 text-[10px] font-medium text-[#4CAF7D]">
                <Check className="h-3 w-3" />
                {t.packStudio.validBadge}
              </span>
            ) : (
              <span className="flex items-center gap-1 rounded bg-[#D9534F]/20 px-2 py-0.5 text-[10px] font-medium text-[#D9534F]">
                <AlertTriangle className="h-3 w-3" />
                {t.packStudio.invalidBadge} ({validation.errors.length})
              </span>
            )}
            <button
              type="button"
              className="studio-btn rounded p-1"
              onClick={onClose}
              aria-label={t.packStudio.close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="studio-scroll grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
          {/* Left: Metadata & Threshold Sliders */}
          <div className="space-y-3">
            <label className="block space-y-1 text-[11px]">
              <span className="text-[#9A9A9A]">{t.packStudio.cloneFrom}</span>
              <select
                className="studio-slot w-full rounded px-2 py-1.5 text-xs"
                onChange={(e) => handleCloneTemplate(e.target.value)}
                defaultValue={STYLE_PACKS[0].id}
              >
                {STYLE_PACKS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {getLocalizedPackText(p, locale).name}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1 text-[11px]">
                <span className="text-[#9A9A9A]">{t.packStudio.packId}</span>
                <input
                  type="text"
                  className="studio-slot w-full rounded px-2 py-1 font-mono text-xs"
                  value={draft.id}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'),
                    }))
                  }
                />
              </label>

              <label className="block space-y-1 text-[11px]">
                <span className="text-[#9A9A9A]">{t.packStudio.mode}</span>
                <select
                  className="studio-slot w-full rounded px-2 py-1 text-xs"
                  value={draft.mode}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      mode: e.target.value as StyleRulePack['mode'],
                    }))
                  }
                >
                  <option value="both">both</option>
                  <option value="character">character</option>
                  <option value="game">game</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1 text-[11px]">
                <span className="text-[#9A9A9A]">{t.packStudio.packName}</span>
                <input
                  type="text"
                  className="studio-slot w-full rounded px-2 py-1 text-xs"
                  value={draft.name}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      name: e.target.value,
                      i18n: {
                        ...prev.i18n,
                        en: { ...prev.i18n.en, name: e.target.value },
                      },
                    }))
                  }
                />
              </label>

              <label className="block space-y-1 text-[11px]">
                <span className="text-[#9A9A9A]">{t.packStudio.authorName}</span>
                <input
                  type="text"
                  className="studio-slot w-full rounded px-2 py-1 text-xs"
                  value={draft.author.name}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      author: { ...prev.author, name: e.target.value },
                    }))
                  }
                />
              </label>
            </div>

            <label className="block space-y-1 text-[11px]">
              <span className="text-[#9A9A9A]">{t.packStudio.packDesc}</span>
              <textarea
                rows={2}
                className="studio-slot w-full rounded px-2 py-1 text-xs"
                value={draft.description}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    description: e.target.value,
                    i18n: {
                      ...prev.i18n,
                      en: { ...prev.i18n.en, description: e.target.value },
                    },
                  }))
                }
              />
            </label>

            {/* Threshold Sliders */}
            <div className="space-y-1.5 border-t border-[#444444] pt-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                {t.packStudio.thresholdsTitle}
              </div>
              <ScrubSlider
                label="Value Grouping Min η"
                value={draft.thresholds.valueGroupingMinEta}
                min={0.3}
                max={0.95}
                step={0.01}
                defaultValue={0.68}
                onChange={(v) => updateThreshold('valueGroupingMinEta', v)}
              />
              <ScrubSlider
                label="Contour Merge Max Ratio"
                value={draft.thresholds.contourMergeMaxRatio}
                min={0.01}
                max={0.5}
                step={0.01}
                defaultValue={0.08}
                onChange={(v) => updateThreshold('contourMergeMaxRatio', v)}
              />
              <ScrubSlider
                label="60-30-10 Max Deviation"
                value={draft.thresholds.balance603010MaxDeviation}
                min={0.05}
                max={0.5}
                step={0.01}
                defaultValue={0.18}
                onChange={(v) => updateThreshold('balance603010MaxDeviation', v)}
              />
              <ScrubSlider
                label="Shadow Min Hue Shift (°/L)"
                value={draft.thresholds.shadowMinHueShiftDegPerL}
                min={0}
                max={120}
                step={1}
                unit="°"
                defaultValue={15}
                onChange={(v) => updateThreshold('shadowMinHueShiftDegPerL', v)}
              />
              <ScrubSlider
                label="Game Silhouette Min ΔL"
                value={draft.thresholds.gameSilhouetteMinDeltaL}
                min={0.05}
                max={0.5}
                step={0.01}
                defaultValue={0.18}
                onChange={(v) => updateThreshold('gameSilhouetteMinDeltaL', v)}
              />
              <ScrubSlider
                label="Game CVD Min ΔE"
                value={draft.thresholds.gameCvdMinDeltaE}
                min={0.03}
                max={0.4}
                step={0.01}
                defaultValue={0.1}
                onChange={(v) => updateThreshold('gameCvdMinDeltaE', v)}
              />
            </div>
          </div>

          {/* Right: Live Schema Validation + JSON Preview */}
          <div className="flex flex-col space-y-2.5">
            {!validation.ok && (
              <div className="space-y-1 rounded border border-[#D9534F] bg-[#D9534F]/10 p-2 text-[11px] text-[#D9534F]">
                {validation.errors.slice(0, 5).map((err, i) => (
                  <div key={i} className="font-mono text-[10px]">
                    {err.path}: {err.message}
                  </div>
                ))}
              </div>
            )}

            {savedNotice && (
              <div className="rounded border border-[#4CAF7D] bg-[#4CAF7D]/15 px-2.5 py-1.5 text-[11px] text-[#4CAF7D]">
                ✓ {t.packStudio.savedNotice}
              </div>
            )}

            <pre className="studio-scroll flex-1 overflow-auto rounded border border-[#444444] bg-[#242424] p-3 font-mono text-[10px] leading-relaxed text-[#D8D8D8]">
              {prettyJson}
            </pre>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="studio-btn flex items-center justify-center gap-1.5 rounded py-1.5 text-[11px] font-medium"
                disabled={!validation.ok}
                onClick={handleApplyLive}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {t.packStudio.applyLive}
              </button>
              <button
                type="button"
                className="studio-btn flex items-center justify-center gap-1.5 rounded border-[#4CAF7D] py-1.5 text-[11px] font-medium"
                disabled={!validation.ok}
                onClick={handleSaveLocal}
              >
                <Save className="h-3.5 w-3.5 text-[#4CAF7D]" />
                {t.packStudio.saveLocal}
              </button>
              <button
                type="button"
                className="studio-btn flex items-center justify-center gap-1.5 rounded py-1.5 text-[11px]"
                onClick={handleCopyJson}
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#4CAF7D]" /> : <Copy className="h-3.5 w-3.5" />}
                {t.packStudio.copyJson}
              </button>
              <button
                type="button"
                className="studio-btn flex items-center justify-center gap-1.5 rounded py-1.5 text-[11px]"
                disabled={!validation.ok}
                onClick={handleDownloadJson}
              >
                <Download className="h-3.5 w-3.5" />
                {t.packStudio.downloadJson}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
