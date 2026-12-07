import React from 'react';
import { Copy, Download, Grid2x2, Plus, Swords, Trash2 } from 'lucide-react';
import { MOOD_KEY_LIST } from '@chromalint/rule-engine';
import { FACTION_PACKS, getLocalizedPackText } from '@/lib/registry';
import { exportFactionSwapLut } from '@/lib/export-helpers';
import { captureCurrentThumbnail } from '@/labs/canvasBridge';
import { useI18n } from '@/i18n';
import { useStudioStore } from '@/store/studioStore';

export interface BottomFilmstripProps {
  onOpenMatrixCompare: () => void;
  onStartBlindTournament: () => void;
}

export const BottomFilmstrip: React.FC<BottomFilmstripProps> = ({
  onOpenMatrixCompare,
  onStartBlindTournament,
}) => {
  const { t, locale } = useI18n();

  const activeLab = useStudioStore((s) => s.activeLab);
  const variants = useStudioStore((s) => s.variants);
  const activeVariantId = useStudioStore((s) => s.activeVariantId);
  const compareVariantIds = useStudioStore((s) => s.compareVariantIds);
  const createVariant = useStudioStore((s) => s.createVariant);
  const forkVariant = useStudioStore((s) => s.forkVariant);
  const selectVariant = useStudioStore((s) => s.selectVariant);
  const deleteVariant = useStudioStore((s) => s.deleteVariant);
  const toggleCompareVariant = useStudioStore((s) => s.toggleCompareVariant);

  const activeMoodKeyId = useStudioStore((s) => s.activeMoodKeyId);
  const moodKeyIntensity = useStudioStore((s) => s.moodKeyIntensity);
  const applyMoodKey = useStudioStore((s) => s.applyMoodKey);
  const activeFactionPackId = useStudioStore((s) => s.activeFactionPackId);
  const setActiveFactionPack = useStudioStore((s) => s.setActiveFactionPack);
  const showRationale = useStudioStore((s) => s.showRationale);

  const handleCaptureVariant = () => {
    const thumb = captureCurrentThumbnail(180);
    const created = createVariant(undefined, thumb);
    if (created) {
      showRationale(`Captured ${created.label} (Slot ${created.slot}) — press 1-8 to switch`);
    }
  };

  const handleForkActive = () => {
    if (activeVariantId) {
      const forked = forkVariant(activeVariantId);
      if (forked) {
        const thumb = captureCurrentThumbnail(180);
        if (thumb) {
          useStudioStore.getState().updateVariantMeta(forked.id, { thumbnailDataUrl: thumb });
        }
        showRationale(`Forked into ${forked.label} (Slot ${forked.slot})`);
      }
    } else {
      handleCaptureVariant();
    }
  };

  return (
    <footer className="studio-panel z-20 shrink-0 border-t select-none">
      {/* Main Strip: Character Variants OR Game Art 6 Mood Keys + Factions */}
      <div className="flex h-[74px] items-center justify-between gap-2 px-2.5">
        {activeLab === 'character' ? (
          <>
            {/* Left controls */}
            <div className="flex shrink-0 flex-col gap-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                  {t.filmstrip.variantsTitle}
                </span>
                <span className="font-mono text-[10px] text-[#9A9A9A]">{variants.length}/8</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="studio-btn flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium"
                  disabled={variants.length >= 8}
                  onClick={handleCaptureVariant}
                >
                  <Plus className="h-3 w-3" />
                  {t.filmstrip.captureVariant}
                </button>
                <button
                  type="button"
                  className="studio-btn flex items-center gap-1 rounded px-1.5 py-1 text-[10px]"
                  disabled={variants.length >= 8}
                  onClick={handleForkActive}
                  title={t.filmstrip.forkVariant}
                >
                  <Copy className="h-3 w-3 text-[#9A9A9A]" />
                  {t.filmstrip.forkVariant}
                </button>
              </div>
            </div>

            {/* A–H Filmstrip Cards */}
            <div className="studio-scroll flex flex-1 items-center gap-1.5 overflow-x-auto py-1">
              {variants.length === 0 ? (
                <div className="flex items-center gap-2 text-[11px] text-[#9A9A9A]">
                  <span>{t.filmstrip.shiftSelectHint}</span>
                </div>
              ) : (
                variants.map((v, idx) => {
                  const isActive = activeVariantId === v.id;
                  const isCompared = compareVariantIds.includes(v.id);
                  return (
                    <div
                      key={v.id}
                      className={`group relative flex h-[56px] w-[108px] shrink-0 cursor-pointer items-center gap-1.5 rounded border p-1 transition-colors ${
                        isActive
                          ? 'border-[#D8D8D8] bg-[#3B3B3B]'
                          : isCompared
                            ? 'border-[#4CAF7D] bg-[#333333]'
                            : 'border-[#444444] bg-[#303030] hover:border-[#5C5C5C]'
                      }`}
                      onClick={(e) => {
                        if (e.shiftKey) {
                          toggleCompareVariant(v.id);
                        } else {
                          selectVariant(v.id);
                        }
                      }}
                      title={`${v.label} (Press ${idx + 1} · Shift+Click to multi-select)`}
                    >
                      <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-sm bg-[#3A3A3A]">
                        {v.thumbnailDataUrl ? (
                          <img
                            src={v.thumbnailDataUrl}
                            alt={v.label}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center font-mono text-[11px] text-[#9A9A9A]">
                            {v.slot}
                          </div>
                        )}
                        <span className="absolute left-0.5 top-0.5 rounded bg-[#242424]/85 px-1 font-mono text-[9px] font-bold text-[#ECECEC]">
                          {v.slot}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[10px] font-medium text-[#D8D8D8]">
                          {v.label}
                        </div>
                        <div className="font-mono text-[9px] text-[#9A9A9A]">
                          ΔL:{v.grading.global.deltaL.toFixed(2)}
                        </div>
                        {isCompared && (
                          <span className="text-[9px] font-semibold text-[#4CAF7D]">✓ Matrix</span>
                        )}
                      </div>

                      <button
                        type="button"
                        className="absolute right-1 top-1 hidden rounded bg-[#242424]/85 p-0.5 text-[#9A9A9A] hover:text-[#D9534F] group-hover:block"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteVariant(v.id);
                        }}
                        aria-label={`Delete ${v.label}`}
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Right Actions: Matrix Compare & Blind A/B Tournament */}
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                className="studio-btn flex items-center gap-1 rounded px-2 py-1.5 text-[11px]"
                onClick={onOpenMatrixCompare}
              >
                <Grid2x2 className="h-3.5 w-3.5 text-[#9A9A9A]" />
                <span>{t.filmstrip.matrixCompare}</span>
                {compareVariantIds.length > 0 && (
                  <span className="rounded bg-[#4CAF7D]/25 px-1 font-mono text-[10px] text-[#4CAF7D]">
                    {compareVariantIds.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                className="studio-btn flex items-center gap-1 rounded px-2 py-1.5 text-[11px]"
                onClick={onStartBlindTournament}
              >
                <Swords className="h-3.5 w-3.5 text-[#9A9A9A]" />
                <span>{t.filmstrip.blindTournament}</span>
              </button>
            </div>
          </>
        ) : (
          /* Game Art Lab: 6 Mood Keys Strip + Faction Packs Strip */
          <div className="flex w-full items-center gap-3 overflow-x-auto">
            {/* 6 Mood Keys */}
            <div className="flex shrink-0 items-center gap-1.5">
              <div className="flex flex-col gap-1 pr-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                  {t.filmstrip.moodKeysTitle}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className={`studio-btn rounded px-1.5 py-0.5 text-[10px] ${
                      !activeMoodKeyId ? 'studio-btn-active' : ''
                    }`}
                    onClick={() => {
                      applyMoodKey(null);
                      showRationale('Cleared atmospheric mood key to neutral daylight');
                    }}
                  >
                    {t.filmstrip.moodClear}
                  </button>
                  <button
                    type="button"
                    className="studio-btn flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
                    onClick={onStartBlindTournament}
                    title={t.filmstrip.blindTournament}
                  >
                    <Swords className="h-3 w-3 text-[#9A9A9A]" />
                    A/B
                  </button>
                </div>
              </div>

              {MOOD_KEY_LIST.map((preset) => {
                const isActive = activeMoodKeyId === preset.id;
                const locName =
                  locale === 'zh'
                    ? preset.i18n['zh-CN'].name
                    : locale === 'ja'
                      ? preset.i18n.ja.name
                      : preset.i18n.en.name;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`flex h-[54px] w-[104px] shrink-0 flex-col justify-between rounded border p-1.5 text-left transition-colors ${
                      isActive
                        ? 'border-[#D8D8D8] bg-[#3C3C3C]'
                        : 'border-[#444444] bg-[#303030] hover:border-[#5C5C5C]'
                    }`}
                    onClick={() => {
                      applyMoodKey(preset.id, moodKeyIntensity || 1);
                      showRationale(`Applied Mood Key: ${locName} (3-Way OKLab lighting)`);
                    }}
                  >
                    <div className="flex h-3 w-full overflow-hidden rounded-sm border border-[#444444]">
                      {preset.previewHex.map((hex, i) => (
                        <span key={i} className="flex-1" style={{ backgroundColor: hex }} />
                      ))}
                    </div>
                    <span className="truncate text-[10px] font-medium text-[#D8D8D8]">
                      {locName}
                    </span>
                  </button>
                );
              })}

              {/* Mood Intensity */}
              {activeMoodKeyId && (
                <div className="flex w-20 shrink-0 flex-col gap-1 px-1">
                  <span className="text-[9px] text-[#9A9A9A]">
                    {t.filmstrip.moodIntensity} {Math.round(moodKeyIntensity * 100)}%
                  </span>
                  <input
                    type="range"
                    className="studio-range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={moodKeyIntensity}
                    aria-label={t.filmstrip.moodIntensity}
                    onChange={(e) => applyMoodKey(activeMoodKeyId, Number(e.target.value))}
                  />
                </div>
              )}
            </div>

            {/* Faction Packs Quick-Apply Strip */}
            <div className="flex shrink-0 items-center gap-1.5 border-l border-[#444444] pl-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                {t.filmstrip.factionsTitle}
              </span>
              {FACTION_PACKS.map((pack) => {
                const isActive = activeFactionPackId === pack.id;
                const loc = getLocalizedPackText(pack, locale);
                const previewColors = pack.factions
                  .slice(0, 2)
                  .flatMap((f) => f.baseColors.slice(0, 2).map((c) => c.hex));
                return (
                  <div
                    key={pack.id}
                    className={`flex h-[54px] w-[124px] shrink-0 flex-col justify-between rounded border p-1.5 ${
                      isActive
                        ? 'border-[#D8D8D8] bg-[#3C3C3C]'
                        : 'border-[#444444] bg-[#303030]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        className="truncate text-left text-[10px] font-medium text-[#D8D8D8] hover:underline"
                        onClick={() => {
                          setActiveFactionPack(pack.id);
                          showRationale(`Selected Faction Pack: ${loc.name}`);
                        }}
                      >
                        {loc.name}
                      </button>
                      <button
                        type="button"
                        className="rounded p-0.5 text-[#9A9A9A] hover:bg-[#444444] hover:text-[#ECECEC]"
                        title={`${t.filmstrip.factionApply} (.png + Godot/Unity shaders)`}
                        onClick={() => {
                          setActiveFactionPack(pack.id);
                          exportFactionSwapLut(pack, 'png');
                          showRationale(`Exported 1D Swap LUT PNG for ${loc.name}`);
                        }}
                      >
                        <Download className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="flex h-2.5 w-full overflow-hidden rounded-sm border border-[#444444]">
                      {previewColors.map((hex, i) => (
                        <span key={i} className="flex-1" style={{ backgroundColor: hex }} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 22px Compact Keyboard Shortcut Hint Bar */}
      <div
        className="flex h-[22px] items-center justify-center border-t border-[#444444] bg-[#242424] px-2 font-mono text-[10px] text-[#9A9A9A]"
        aria-label="Keyboard Shortcuts"
      >
        <span className="truncate">{t.filmstrip.shortcutBar}</span>
      </div>
    </footer>
  );
};
