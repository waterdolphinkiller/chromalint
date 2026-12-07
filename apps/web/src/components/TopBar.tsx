import React, { useRef, useState } from 'react';
import {
  Bot,
  Download,
  FolderOpen,
  Layers,
  Radio,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Upload,
} from 'lucide-react';
import { DEMO_CASE_IDS, type DemoCaseId } from '@chromalint/rule-engine';
import type { StudioLocale } from '@/lib/byo-ai';
import { decodeUploadFile, formatNonSrgbWarning } from '@/labs/imageLoader';
import { useI18n } from '@/i18n';
import { useStudioStore, type DisclosureTier } from '@/store/studioStore';

export interface TopBarProps {
  onOpenExportHub: () => void;
  onOpenPackStudio: () => void;
  onOpenByoAi: () => void;
}

const LOCALE_LABELS: Record<StudioLocale, string> = {
  en: 'EN',
  zh: '中文',
  ja: '日本語',
};

export const TopBar: React.FC<TopBarProps> = ({
  onOpenExportHub,
  onOpenPackStudio,
  onOpenByoAi,
}) => {
  const { t, locale, setLocale } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [casesOpen, setCasesOpen] = useState(false);

  const activeLab = useStudioStore((s) => s.activeLab);
  const setActiveLab = useStudioStore((s) => s.setActiveLab);
  const projectName = useStudioStore((s) => s.projectName);
  const historyPast = useStudioStore((s) => s.historyPast);
  const historyFuture = useStudioStore((s) => s.historyFuture);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const resetGrading = useStudioStore((s) => s.resetGrading);
  const canvasMatte = useStudioStore((s) => s.canvasMatte);
  const toggleCanvasMatte = useStudioStore((s) => s.toggleCanvasMatte);
  const disclosureTier = useStudioStore((s) => s.disclosureTier);
  const setDisclosureTier = useStudioStore((s) => s.setDisclosureTier);
  const streamerMode = useStudioStore((s) => s.streamerMode);
  const setStreamerMode = useStudioStore((s) => s.setStreamerMode);
  const loadDemoCase = useStudioStore((s) => s.loadDemoCase);
  const activeCasePackId = useStudioStore((s) => s.activeCasePackId);
  const showRationale = useStudioStore((s) => s.showRationale);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const decoded = await decodeUploadFile(file);
      const store = useStudioStore.getState();
      store.setMainImage(decoded.image, decoded.label);
      if (decoded.isPsd && decoded.maskAtlas) {
        store.setMaskAtlas(decoded.maskAtlas, decoded.regions ?? []);
      }
      const profileMsg = formatNonSrgbWarning(decoded.colorProfile);
      store.setColorProfileWarning(profileMsg);
      if (profileMsg) {
        store.showRationale(profileMsg);
      } else if (decoded.isPsd && decoded.maskAtlas) {
        store.showRationale(
          `PSD imported locally: ${decoded.regions?.length ?? 0} flatting layers extracted`,
        );
      } else {
        store.showRationale(`Loaded "${decoded.label}" locally (${decoded.image.width}×${decoded.image.height})`);
      }
    } catch (err) {
      showRationale(err instanceof Error ? err.message : 'Failed to decode image');
    }
  };

  const handleSelectLab = (lab: 'character' | 'game') => {
    setActiveLab(lab);
    const s = useStudioStore.getState();
    if (lab === 'game' && !s.backgroundImage) {
      // Automatically load the interactive dual-layer Game Art case so the stage is immediately live!
      loadDemoCase('case-sprite-background-melt');
    } else if (lab === 'character' && s.activeCasePackId === 'case-sprite-background-melt') {
      loadDemoCase('case-merged-hair-collar');
    }
  };

  const handleSelectCase = (caseId: DemoCaseId) => {
    loadDemoCase(caseId);
    setCasesOpen(false);
    showRationale(t.cases[caseId]);
  };

  const cycleLocale = () => {
    const order: StudioLocale[] = ['en', 'zh', 'ja'];
    const next = order[(order.indexOf(locale) + 1) % order.length];
    setLocale(next);
  };

  const tiers: Array<{ id: DisclosureTier; label: string }> = [
    { id: 'L1', label: t.app.tierL1 },
    { id: 'L2', label: t.app.tierL2 },
    { id: 'L3', label: t.app.tierL3 },
  ];

  return (
    <header
      className="studio-panel relative z-30 flex h-9 shrink-0 items-center justify-between gap-2 border-b px-2 select-none"
      role="banner"
    >
      {/* Left: Brand, Mode Switch, Local-First Dot, Cases & Upload */}
      <div className="flex min-w-0 items-center gap-1.5">
        <div className="flex items-center gap-1.5 pr-1">
          <span
            className="inline-block h-2 w-2 rounded-full bg-[#4CAF7D]"
            title={t.app.offlineTooltip}
            aria-label={t.app.offlineTooltip}
          />
          <a
            href="./"
            className="font-semibold tracking-tight text-[#D8D8D8] transition-colors hover:text-[#FFFFFF]"
            title="ChromaLint Home"
          >
            {t.app.brand}
          </a>
          <span
            className="hidden rounded border border-[#444444] bg-[#333333] px-1 py-0.5 text-[10px] text-[#9A9A9A] xl:inline"
            title={t.app.offlineTooltip}
          >
            {t.app.offlineBadge}
          </span>
        </div>

        {/* Mode Switch Capsule */}
        <div
          className="flex items-center rounded border border-[#444444] bg-[#242424] p-0.5"
          role="tablist"
          aria-label="Studio Workspace Mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeLab === 'character'}
            className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
              activeLab === 'character'
                ? 'bg-[#434343] text-[#ECECEC]'
                : 'text-[#9A9A9A] hover:text-[#D8D8D8]'
            }`}
            onClick={() => handleSelectLab('character')}
          >
            {t.app.characterLab}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeLab === 'game'}
            className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
              activeLab === 'game'
                ? 'bg-[#434343] text-[#ECECEC]'
                : 'text-[#9A9A9A] hover:text-[#D8D8D8]'
            }`}
            onClick={() => handleSelectLab('game')}
          >
            {t.app.gameArtLab}
          </button>
        </div>

        {/* Quick Demo Cases Dropdown */}
        <div className="relative">
          <button
            type="button"
            className="studio-btn flex items-center gap-1 rounded px-2 py-1 text-[11px]"
            onClick={() => setCasesOpen((v) => !v)}
            aria-expanded={casesOpen}
            aria-haspopup="menu"
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#9A9A9A]" />
            <span className="hidden md:inline">{t.app.loadDemoCase}</span>
          </button>
          {casesOpen && (
            <div
              className="studio-panel absolute left-0 top-full z-50 mt-1 w-72 rounded border p-1 shadow-xl"
              role="menu"
            >
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                {t.cases.title}
              </div>
              {DEMO_CASE_IDS.map((cid) => (
                <button
                  key={cid}
                  type="button"
                  role="menuitem"
                  className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[11px] hover:bg-[#3B3B3B] ${
                    activeCasePackId === cid ? 'bg-[#383838] text-[#ECECEC]' : 'text-[#D8D8D8]'
                  }`}
                  onClick={() => handleSelectCase(cid)}
                >
                  <span className="truncate">{t.cases[cid]}</span>
                  {activeCasePackId === cid && <span className="text-[#4CAF7D]">✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Upload Image / PSD */}
        <button
          type="button"
          className="studio-btn flex items-center gap-1 rounded px-2 py-1 text-[11px]"
          onClick={() => fileInputRef.current?.click()}
          title={t.app.uploadImage}
        >
          <Upload className="h-3.5 w-3.5 text-[#9A9A9A]" />
          <span className="hidden lg:inline">{t.app.uploadImage}</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,.psd"
          className="hidden"
          onChange={handleFileChange}
        />
      </div>

      {/* Center: Project Name + 20-step Undo/Redo + Reset */}
      <div className="hidden min-w-0 items-center gap-1.5 md:flex">
        <span
          className="max-w-[180px] truncate text-[11px] font-medium text-[#D8D8D8] lg:max-w-[240px]"
          title={streamerMode ? t.streamer.privacyMask : projectName}
        >
          {streamerMode ? 'Active Artwork' : projectName}
        </span>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            className="studio-btn flex items-center gap-1 rounded px-1.5 py-1 text-[11px]"
            disabled={historyPast.length === 0}
            onClick={() => undo()}
            title={`${t.app.undo} (Ctrl+Z · ${historyPast.length}/20)`}
            aria-label={t.app.undo}
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span className="font-mono text-[10px] text-[#9A9A9A]">{historyPast.length}</span>
          </button>
          <button
            type="button"
            className="studio-btn flex items-center gap-1 rounded px-1.5 py-1 text-[11px]"
            disabled={historyFuture.length === 0}
            onClick={() => redo()}
            title={`${t.app.redo} (Ctrl+Shift+Z · ${historyFuture.length})`}
            aria-label={t.app.redo}
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="studio-btn rounded px-1.5 py-1 text-[11px]"
            onClick={() => {
              resetGrading();
              showRationale('Reset all non-destructive color grading to neutral');
            }}
            title={t.app.resetGrading}
            aria-label={t.app.resetGrading}
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#9A9A9A]" />
          </button>
        </div>
      </div>

      {/* Right: 18% Gray, Disclosure L1/L2/L3, Streamer, Pack Studio, BYO AI, Language, Export */}
      <div className="flex items-center gap-1">
        {/* 18% Gray Matte Toggle */}
        <button
          type="button"
          className={`studio-btn flex items-center gap-1 rounded px-1.5 py-1 text-[11px] ${
            canvasMatte === '#808080' ? 'studio-btn-active' : ''
          }`}
          onClick={toggleCanvasMatte}
          title={canvasMatte === '#808080' ? t.app.gray18Active : t.app.darkMatte}
          aria-pressed={canvasMatte === '#808080'}
        >
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm border border-[#555555]"
            style={{ backgroundColor: canvasMatte }}
          />
          <span className="hidden xl:inline">{t.app.gray18Toggle}</span>
        </button>

        {/* Disclosure Tier L1 / L2 / L3 */}
        <div
          className="flex items-center rounded border border-[#444444] bg-[#242424] p-0.5"
          role="group"
          aria-label="Progressive Disclosure Tier"
        >
          {tiers.map((tier) => (
            <button
              key={tier.id}
              type="button"
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                disclosureTier === tier.id
                  ? 'bg-[#434343] text-[#ECECEC]'
                  : 'text-[#9A9A9A] hover:text-[#D8D8D8]'
              }`}
              onClick={() => setDisclosureTier(tier.id)}
              title={tier.label}
              aria-pressed={disclosureTier === tier.id}
            >
              {tier.id}
            </button>
          ))}
        </div>

        {/* Streamer Mode */}
        <button
          type="button"
          className={`studio-btn flex items-center gap-1 rounded px-1.5 py-1 text-[11px] ${
            streamerMode ? 'border-[#D9534F] bg-[#3A2B2B] text-[#ECECEC]' : ''
          }`}
          onClick={() => setStreamerMode(!streamerMode)}
          title={t.app.streamerMode}
          aria-pressed={streamerMode}
        >
          <Radio className={`h-3.5 w-3.5 ${streamerMode ? 'text-[#D9534F]' : 'text-[#9A9A9A]'}`} />
          <span className="hidden 2xl:inline">{t.app.streamerMode}</span>
        </button>

        {/* Pack Studio */}
        <button
          type="button"
          className="studio-btn flex items-center gap-1 rounded px-1.5 py-1 text-[11px]"
          onClick={onOpenPackStudio}
          title={t.app.packStudio}
        >
          <Layers className="h-3.5 w-3.5 text-[#9A9A9A]" />
          <span className="hidden xl:inline">{t.app.packStudio}</span>
        </button>

        {/* BYO AI Coach */}
        <button
          type="button"
          className="studio-btn flex items-center gap-1 rounded px-1.5 py-1 text-[11px]"
          onClick={onOpenByoAi}
          title={t.app.byoAi}
        >
          <Bot className="h-3.5 w-3.5 text-[#9A9A9A]" />
          <span className="hidden xl:inline">{t.app.byoAi}</span>
        </button>

        {/* Language Switcher */}
        <button
          type="button"
          className="studio-btn flex items-center gap-1 rounded px-1.5 py-1 font-mono text-[10px]"
          onClick={cycleLocale}
          title="Switch Language (EN / 中文 / 日本語)"
        >
          <SlidersHorizontal className="hidden h-3 w-3 text-[#9A9A9A]" />
          {LOCALE_LABELS[locale]}
        </button>

        {/* Export Hub */}
        <button
          type="button"
          className="studio-btn flex items-center gap-1 rounded border-[#5A5A5A] bg-[#3B3B3B] px-2 py-1 text-[11px] font-medium text-[#ECECEC] hover:bg-[#464646]"
          onClick={onOpenExportHub}
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t.app.exportHub}</span>
          <Sparkles className="hidden h-3 w-3 text-[#9A9A9A]" />
        </button>
      </div>
    </header>
  );
};
