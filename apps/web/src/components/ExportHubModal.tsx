import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode, Image as ImageIcon, Palette, Sparkles, X } from 'lucide-react';
import { hexToRgb, type RgbColor, type SwapLutVariant } from '@chromalint/palette-io';
import { MOOD_KEY_LIST, type MoodKeyId } from '@chromalint/rule-engine';
import { gradeSrgbCpu, type RenderParams } from '@/gl/ChromaRenderer';
import {
  build1DPaletteSwapBundle,
  downloadBlob,
  export1DPaletteSwapBundle,
  export3DLutForGradeParams,
  export3DLutForMoodKey,
  exportFactionSwapLut,
  exportImagePng,
  exportIndexedPaletteRemap,
  exportPaletteAco,
  exportPaletteAse,
  exportPaletteCss,
  exportPaletteDesignTokensJson,
  exportPaletteGodotTres,
  exportPaletteGpl,
  paletteDocumentFromFactionPack,
  paletteDocumentFromReport,
  rgbaBufferToDataUrl,
} from '@/lib/export-helpers';
import { FACTION_PACKS, getLocalizedPackText, getStylePackById } from '@/lib/registry';
import { generateTriageCard, type TriageCardAspect } from '@/lib/triage-card';
import { captureGradedBuffer, captureOriginalBuffer } from '@/labs/canvasBridge';
import { useI18n } from '@/i18n';
import { useStudioStore } from '@/store/studioStore';

export interface ExportHubModalProps {
  open: boolean;
  onClose: () => void;
}

type ExportTab = 'swatches' | 'swap-lut' | '3d-lut' | 'triage-card';

export const ExportHubModal: React.FC<ExportHubModalProps> = ({ open, onClose }) => {
  const { t, locale } = useI18n();

  const [tab, setTab] = useState<ExportTab>('swatches');
  const [swapSource, setSwapSource] = useState<'report' | 'faction'>('faction');
  const [selectedFactionId, setSelectedFactionId] = useState<string>(FACTION_PACKS[0].id);
  const [shaderTab, setShaderTab] = useState<'godot' | 'unity'>('godot');
  const [copiedShader, setCopiedShader] = useState(false);

  const [lut3dSource, setLut3dSource] = useState<'live' | MoodKeyId>('live');

  const [cardAspect, setCardAspect] = useState<TriageCardAspect>('9:16');
  const [cardTitle, setCardTitle] = useState('');
  const [authorHandle, setAuthorHandle] = useState('');
  const [cardPreviewUrl, setCardPreviewUrl] = useState<string | null>(null);
  const [cardBlob, setCardBlob] = useState<Blob | null>(null);
  const [cardRendering, setCardRendering] = useState(false);

  const diagnosticResult = useStudioStore((s) => s.diagnosticResult);
  const variants = useStudioStore((s) => s.variants);
  const projectName = useStudioStore((s) => s.projectName);
  const activeStylePackId = useStudioStore((s) => s.activeStylePackId);
  const showRationale = useStudioStore((s) => s.showRationale);

  const selectedFaction = useMemo(
    () => FACTION_PACKS.find((f) => f.id === selectedFactionId) ?? FACTION_PACKS[0],
    [selectedFactionId],
  );

  const paletteDoc = useMemo(() => {
    if (diagnosticResult?.report && diagnosticResult.report.palette.length > 0) {
      return paletteDocumentFromReport(diagnosticResult.report, projectName || 'ChromaLint Palette');
    }
    return paletteDocumentFromFactionPack(selectedFaction);
  }, [diagnosticResult, projectName, selectedFaction]);

  // Build live 1D Palette Swap LUT bundle + PNG preview data URL
  const swapBundle = useMemo(() => {
    if (swapSource === 'faction') {
      const minCount = Math.min(...selectedFaction.factions.map((f) => f.baseColors.length));
      const baseColors = selectedFaction.factions[0].baseColors
        .slice(0, minCount)
        .map((c) => hexToRgb(c.hex));
      const factionVariants: SwapLutVariant[] = selectedFaction.factions.slice(1).map((f) => ({
        name: f.name,
        colors: f.baseColors.slice(0, minCount).map((c) => hexToRgb(c.hex)),
      }));
      return {
        baseColors,
        variants: factionVariants,
        bundle: build1DPaletteSwapBundle(baseColors, factionVariants),
      };
    }

    const baseColors: RgbColor[] = paletteDoc.swatches.slice(0, 8).map((s) => s.color);

    // When user has captured A–H variants, grade baseColors through each variant via gradeSrgbCpu!
    if (variants.length > 0) {
      const baseParams = useStudioStore.getState().getRenderParams(0);
      const gradedVariants: SwapLutVariant[] = variants.map((v) => {
        const variantParams: RenderParams = {
          ...baseParams,
          global: v.grading.global,
          softSelection: v.grading.softSelection,
          regions: v.grading.regions,
          threeWay: v.grading.threeWay,
          gamutMask: v.grading.gamutMask,
          overlayMode: 'normal',
          squintEnabled: false,
          cvdMode: 'none',
          splitMode: 'off',
          flashOriginal: false,
        };
        return {
          name: `${v.slot} — ${v.label}`,
          colors: baseColors.map((c) => {
            const [r, g, b] = gradeSrgbCpu(c.r / 255, c.g / 255, c.b / 255, variantParams, 0, 0);
            return {
              r: Math.max(0, Math.min(255, Math.round(r * 255))),
              g: Math.max(0, Math.min(255, Math.round(g * 255))),
              b: Math.max(0, Math.min(255, Math.round(b * 255))),
            };
          }),
        };
      });
      return {
        baseColors,
        variants: gradedVariants,
        bundle: build1DPaletteSwapBundle(baseColors, gradedVariants),
      };
    }

    // Fallback sample rows only when no A–H variants have been captured yet
    const coolShift: RgbColor[] = baseColors.map((c) => ({
      r: Math.max(0, Math.round(c.r * 0.86)),
      g: Math.min(255, Math.round(c.g * 1.02)),
      b: Math.min(255, Math.round(c.b * 1.15)),
    }));
    const warmShift: RgbColor[] = baseColors.map((c) => ({
      r: Math.min(255, Math.round(c.r * 1.12)),
      g: Math.min(255, Math.round(c.g * 1.03)),
      b: Math.max(0, Math.round(c.b * 0.85)),
    }));
    const fallbackVariants: SwapLutVariant[] = [
      { name: 'Cool Variant', colors: coolShift },
      { name: 'Warm Variant', colors: warmShift },
    ];
    return {
      baseColors,
      variants: fallbackVariants,
      bundle: build1DPaletteSwapBundle(baseColors, fallbackVariants),
    };
  }, [swapSource, selectedFaction, paletteDoc, variants]);

  const swapPreviewUrl = useMemo(() => {
    const lut = swapBundle.bundle.lut;
    return rgbaBufferToDataUrl({
      data: new Uint8ClampedArray(lut.rgba),
      width: lut.width,
      height: lut.height,
    });
  }, [swapBundle]);

  if (!open) return null;

  const activeShaderCode =
    shaderTab === 'godot'
      ? swapBundle.bundle.shaders.godot4
      : swapBundle.bundle.shaders.unityUrp;

  const handleCopyShader = async () => {
    try {
      await navigator.clipboard?.writeText(activeShaderCode);
      setCopiedShader(true);
      window.setTimeout(() => setCopiedShader(false), 1200);
    } catch {
      // ignore
    }
  };

  const handleRenderTriageCard = async (aspect: TriageCardAspect) => {
    const report = diagnosticResult?.report;
    if (!report) return;
    setCardRendering(true);
    try {
      const before = captureOriginalBuffer(960);
      const after = captureGradedBuffer(960);
      if (!before || !after) return;
      const pack = getStylePackById(activeStylePackId);
      const res = await generateTriageCard({
        aspect,
        before,
        after,
        report,
        title: cardTitle.trim() || projectName,
        stylePackName: pack ? getLocalizedPackText(pack, locale).name : activeStylePackId,
        authorHandle: authorHandle.trim() || undefined,
        locale,
      });
      setCardPreviewUrl(res.dataUrl);
      setCardBlob(res.blob);
    } finally {
      setCardRendering(false);
    }
  };

  const handleIndexedRemap = () => {
    const graded = captureGradedBuffer();
    if (!graded) return;
    const src = swapBundle.baseColors;
    const dst = swapBundle.variants[0]?.colors ?? src;
    exportIndexedPaletteRemap(graded, src, dst, 'chromalint-indexed-remap', undefined, true);
    showRationale('Exported Indexed Palette Remap PNG + JSON table');
  };

  const handleExportGradedPng = () => {
    const graded = captureGradedBuffer();
    if (!graded) return;
    exportImagePng(graded, `${(projectName || 'chromalint').toLowerCase().replace(/\s+/g, '-')}-graded.png`);
    showRationale('Exported graded artwork PNG locally');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t.exportHub.title}
      onClick={onClose}
    >
      <div
        className="studio-panel flex max-h-[88vh] w-full max-w-4xl flex-col rounded border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#444444] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-[#9A9A9A]" />
            <h2 className="text-sm font-semibold text-[#ECECEC]">{t.exportHub.title}</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="studio-btn flex items-center gap-1 rounded px-2.5 py-1 text-[11px]"
              onClick={handleExportGradedPng}
            >
              <ImageIcon className="h-3.5 w-3.5 text-[#9A9A9A]" />
              {t.exportHub.exportGradedPng}
            </button>
            <button
              type="button"
              className="studio-btn rounded p-1"
              onClick={onClose}
              aria-label={t.exportHub.close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="flex items-center gap-1 border-b border-[#444444] bg-[#262626] px-4 py-1.5">
          {(
            [
              ['swatches', t.exportHub.tabSwatches, <Palette key="p" className="h-3.5 w-3.5" />],
              ['swap-lut', t.exportHub.tabSwapLut, <FileCode key="s" className="h-3.5 w-3.5" />],
              ['3d-lut', t.exportHub.tab3dLut, <Sparkles key="l" className="h-3.5 w-3.5" />],
              ['triage-card', t.exportHub.tabTriageCard, <ImageIcon key="c" className="h-3.5 w-3.5" />],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                tab === id
                  ? 'bg-[#3D3D3D] text-[#ECECEC]'
                  : 'text-[#9A9A9A] hover:bg-[#323232] hover:text-[#D8D8D8]'
              }`}
              onClick={() => setTab(id)}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="studio-scroll flex-1 overflow-y-auto p-4">
          {/* TAB 1: Traditional Swatches & Design Tokens */}
          {tab === 'swatches' && (
            <div className="space-y-4">
              <p className="text-xs text-[#9A9A9A]">{t.exportHub.swatchesDesc}</p>

              {/* Swatch Preview Bar */}
              <div className="flex flex-wrap gap-1.5 rounded border border-[#444444] bg-[#303030] p-2.5">
                {paletteDoc.swatches.map((sw, idx) => {
                  const hex = `#${sw.color.r.toString(16).padStart(2, '0')}${sw.color.g
                    .toString(16)
                    .padStart(2, '0')}${sw.color.b.toString(16).padStart(2, '0')}`.toUpperCase();
                  return (
                    <div
                      key={`${sw.name}-${idx}`}
                      className="flex items-center gap-1.5 rounded border border-[#444444] bg-[#2B2B2B] px-2 py-1"
                    >
                      <span
                        className="h-4 w-4 rounded-sm border border-[#555555]"
                        style={{ backgroundColor: hex }}
                      />
                      <span className="font-mono text-[10px] text-[#D8D8D8]">{hex}</span>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  className="studio-btn flex items-center justify-center gap-1.5 rounded py-2.5 text-xs font-medium"
                  onClick={() => exportPaletteAse(paletteDoc)}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.exportHub.downloadAse}
                </button>
                <button
                  type="button"
                  className="studio-btn flex items-center justify-center gap-1.5 rounded py-2.5 text-xs font-medium"
                  onClick={() => exportPaletteAco(paletteDoc)}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.exportHub.downloadAco}
                </button>
                <button
                  type="button"
                  className="studio-btn flex items-center justify-center gap-1.5 rounded py-2.5 text-xs font-medium"
                  onClick={() => exportPaletteGpl(paletteDoc)}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.exportHub.downloadGpl}
                </button>
                <button
                  type="button"
                  className="studio-btn flex items-center justify-center gap-1.5 rounded py-2.5 text-xs font-medium"
                  onClick={() => exportPaletteGodotTres(paletteDoc)}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.exportHub.downloadGodotTres}
                </button>
                <button
                  type="button"
                  className="studio-btn flex items-center justify-center gap-1.5 rounded py-2.5 text-xs font-medium"
                  onClick={() => exportPaletteCss(paletteDoc)}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.exportHub.downloadCss}
                </button>
                <button
                  type="button"
                  className="studio-btn flex items-center justify-center gap-1.5 rounded py-2.5 text-xs font-medium"
                  onClick={() => exportPaletteDesignTokensJson(paletteDoc)}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.exportHub.downloadTokensJson}
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: 1D Palette Swap LUT & Godot 4 / Unity URP Shaders + Indexed Remap */}
          {tab === 'swap-lut' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className={`studio-btn rounded px-2.5 py-1 text-[11px] ${
                      swapSource === 'faction' ? 'studio-btn-active' : ''
                    }`}
                    onClick={() => setSwapSource('faction')}
                  >
                    {t.exportHub.swapSourceFaction}
                  </button>
                  <button
                    type="button"
                    className={`studio-btn rounded px-2.5 py-1 text-[11px] ${
                      swapSource === 'report' ? 'studio-btn-active' : ''
                    }`}
                    onClick={() => setSwapSource('report')}
                  >
                    {t.exportHub.swapSourceVariants}
                  </button>
                </div>

                {swapSource === 'faction' && (
                  <select
                    className="studio-slot rounded px-2 py-1 text-[11px]"
                    value={selectedFactionId}
                    onChange={(e) => setSelectedFactionId(e.target.value)}
                  >
                    {FACTION_PACKS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {getLocalizedPackText(p, locale).name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* N×M LUT Preview & Downloads */}
              <div className="space-y-2 rounded border border-[#444444] bg-[#303030] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#D8D8D8]">{t.exportHub.swapPreviewTitle}</span>
                  <span className="font-mono text-[10px] text-[#9A9A9A]">
                    {swapBundle.bundle.lut.width}×{swapBundle.bundle.lut.height} px (Nearest)
                  </span>
                </div>
                <img
                  src={swapPreviewUrl}
                  alt="1D Palette Swap LUT Texture"
                  className="h-14 w-full rounded-sm border border-[#444444] bg-[#242424]"
                  style={{ imageRendering: 'pixelated' }}
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="studio-btn flex items-center gap-1 rounded px-2.5 py-1.5 text-[11px]"
                    onClick={() =>
                      swapSource === 'faction'
                        ? exportFactionSwapLut(selectedFaction, 'png')
                        : export1DPaletteSwapBundle(
                            swapBundle.baseColors,
                            swapBundle.variants,
                            'chromalint-swap-lut',
                            'png',
                          )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t.exportHub.downloadSwapPng}
                  </button>
                  <button
                    type="button"
                    className="studio-btn flex items-center gap-1 rounded px-2.5 py-1.5 text-[11px]"
                    onClick={() =>
                      swapSource === 'faction'
                        ? exportFactionSwapLut(selectedFaction, 'json')
                        : export1DPaletteSwapBundle(
                            swapBundle.baseColors,
                            swapBundle.variants,
                            'chromalint-swap-lut',
                            'json',
                          )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t.exportHub.downloadSwapMeta}
                  </button>
                  <button
                    type="button"
                    className="studio-btn flex items-center gap-1 rounded px-2.5 py-1.5 text-[11px]"
                    onClick={() =>
                      swapSource === 'faction'
                        ? exportFactionSwapLut(selectedFaction, 'godot')
                        : export1DPaletteSwapBundle(
                            swapBundle.baseColors,
                            swapBundle.variants,
                            'chromalint-swap-lut',
                            'godot',
                          )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t.exportHub.downloadGodotShader}
                  </button>
                  <button
                    type="button"
                    className="studio-btn flex items-center gap-1 rounded px-2.5 py-1.5 text-[11px]"
                    onClick={() =>
                      swapSource === 'faction'
                        ? exportFactionSwapLut(selectedFaction, 'unity')
                        : export1DPaletteSwapBundle(
                            swapBundle.baseColors,
                            swapBundle.variants,
                            'chromalint-swap-lut',
                            'unity',
                          )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t.exportHub.downloadUnityShader}
                  </button>
                </div>
              </div>

              {/* Copyable Godot 4 / Unity URP Shader Preview */}
              <div className="overflow-hidden rounded border border-[#444444] bg-[#242424]">
                <div className="flex items-center justify-between border-b border-[#444444] px-3 py-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className={`rounded px-2 py-0.5 text-[11px] ${
                        shaderTab === 'godot'
                          ? 'bg-[#3D3D3D] text-[#ECECEC]'
                          : 'text-[#9A9A9A] hover:text-[#D8D8D8]'
                      }`}
                      onClick={() => setShaderTab('godot')}
                    >
                      Godot 4 (.gdshader)
                    </button>
                    <button
                      type="button"
                      className={`rounded px-2 py-0.5 text-[11px] ${
                        shaderTab === 'unity'
                          ? 'bg-[#3D3D3D] text-[#ECECEC]'
                          : 'text-[#9A9A9A] hover:text-[#D8D8D8]'
                      }`}
                      onClick={() => setShaderTab('unity')}
                    >
                      Unity URP HLSL (.shader)
                    </button>
                  </div>
                  <button
                    type="button"
                    className="studio-btn flex items-center gap-1 rounded px-2 py-0.5 text-[10px]"
                    onClick={handleCopyShader}
                  >
                    {copiedShader ? (
                      <>
                        <Check className="h-3 w-3 text-[#4CAF7D]" />
                        {t.exportHub.copied}
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        {t.exportHub.copyCode}
                      </>
                    )}
                  </button>
                </div>
                <pre className="studio-scroll max-h-48 overflow-auto p-3 font-mono text-[10px] leading-relaxed text-[#D8D8D8]">
                  {activeShaderCode}
                </pre>
              </div>

              {/* Indexed Palette Remap PNG + JSON */}
              <div className="flex items-center justify-between rounded border border-[#444444] bg-[#303030] px-3 py-2">
                <span className="text-xs font-medium text-[#D8D8D8]">
                  {t.exportHub.indexedRemapTitle}
                </span>
                <button
                  type="button"
                  className="studio-btn flex items-center gap-1 rounded px-3 py-1.5 text-[11px]"
                  onClick={handleIndexedRemap}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.exportHub.indexedRemapBtn}
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: 3D Atmospheric LUT (.cube, Godot 4 Strip, Unity URP Flipped-Green Strip) */}
          {tab === '3d-lut' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs text-[#9A9A9A]" htmlFor="lut3d-source">
                  {t.exportHub.lut3dSourceMood}:
                </label>
                <select
                  id="lut3d-source"
                  className="studio-slot rounded px-2.5 py-1 text-xs"
                  value={lut3dSource}
                  onChange={(e) => setLut3dSource(e.target.value as 'live' | MoodKeyId)}
                >
                  <option value="live">{t.exportHub.lut3dSourceLive}</option>
                  {MOOD_KEY_LIST.map((m) => (
                    <option key={m.id} value={m.id}>
                      {locale === 'zh'
                        ? m.i18n['zh-CN'].name
                        : locale === 'ja'
                          ? m.i18n.ja.name
                          : m.i18n.en.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex flex-col justify-between space-y-3 rounded border border-[#444444] bg-[#303030] p-3">
                  <div>
                    <div className="text-xs font-semibold text-[#ECECEC]">
                      {t.exportHub.downloadCube}
                    </div>
                    <p className="mt-1 text-[11px] text-[#9A9A9A]">
                      Standard 33×33×33 Iridas .CUBE for DaVinci Resolve, Photoshop, Unreal, and Blender.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="studio-btn flex items-center justify-center gap-1.5 rounded py-2 text-xs font-medium"
                    onClick={() => {
                      if (lut3dSource === 'live') {
                        export3DLutForGradeParams(
                          useStudioStore.getState().getRenderParams(0),
                          'cube',
                          'live-grade',
                        );
                      } else {
                        export3DLutForMoodKey(lut3dSource, 'cube');
                      }
                      showRationale('Exported 33-pt .cube 3D LUT');
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    .CUBE
                  </button>
                </div>

                <div className="flex flex-col justify-between space-y-3 rounded border border-[#444444] bg-[#303030] p-3">
                  <div>
                    <div className="text-xs font-semibold text-[#ECECEC]">
                      {t.exportHub.downloadGodotStrip}
                    </div>
                    <p className="mt-1 text-[11px] text-[#9A9A9A]">
                      1024×32 lossless PNG strip ready for Godot 4 WorldEnvironment Color Correction.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="studio-btn flex items-center justify-center gap-1.5 rounded py-2 text-xs font-medium"
                    onClick={() => {
                      if (lut3dSource === 'live') {
                        export3DLutForGradeParams(
                          useStudioStore.getState().getRenderParams(0),
                          'godot',
                          'live-grade',
                        );
                      } else {
                        export3DLutForMoodKey(lut3dSource, 'godot');
                      }
                      showRationale('Exported Godot 4 3D LUT Strip PNG');
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Godot 4 PNG
                  </button>
                </div>

                <div className="flex flex-col justify-between space-y-3 rounded border border-[#444444] bg-[#303030] p-3">
                  <div>
                    <div className="text-xs font-semibold text-[#ECECEC]">
                      {t.exportHub.downloadUnityStrip}
                    </div>
                    <span className="mt-1.5 inline-flex items-center gap-1 rounded bg-[#4CAF7D]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#4CAF7D]">
                      ✓ {t.exportHub.unityGreenFlipBadge}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="studio-btn flex items-center justify-center gap-1.5 rounded py-2 text-xs font-medium"
                    onClick={() => {
                      if (lut3dSource === 'live') {
                        export3DLutForGradeParams(
                          useStudioStore.getState().getRenderParams(0),
                          'unity',
                          'live-grade',
                        );
                      } else {
                        export3DLutForMoodKey(lut3dSource, 'unity');
                      }
                      showRationale('Exported Unity URP Flipped-Green-Axis 3D LUT Strip PNG');
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Unity URP PNG
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: 9:16 & 16:9 Color Triage Card PNG */}
          {tab === 'triage-card' && (
            <div className="space-y-4">
              <p className="text-xs text-[#9A9A9A]">{t.exportHub.triageCardDesc}</p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2.5">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={`studio-btn flex-1 rounded py-1.5 text-[11px] ${
                        cardAspect === '9:16' ? 'studio-btn-active' : ''
                      }`}
                      onClick={() => {
                        setCardAspect('9:16');
                        void handleRenderTriageCard('9:16');
                      }}
                    >
                      {t.exportHub.aspect916}
                    </button>
                    <button
                      type="button"
                      className={`studio-btn flex-1 rounded py-1.5 text-[11px] ${
                        cardAspect === '16:9' ? 'studio-btn-active' : ''
                      }`}
                      onClick={() => {
                        setCardAspect('16:9');
                        void handleRenderTriageCard('16:9');
                      }}
                    >
                      {t.exportHub.aspect169}
                    </button>
                  </div>

                  <label className="block space-y-1 text-[11px]">
                    <span className="text-[#9A9A9A]">{t.exportHub.cardTitleLabel}</span>
                    <input
                      type="text"
                      className="studio-slot w-full rounded px-2 py-1.5 text-xs outline-none"
                      placeholder={projectName}
                      value={cardTitle}
                      onChange={(e) => setCardTitle(e.target.value)}
                    />
                  </label>

                  <label className="block space-y-1 text-[11px]">
                    <span className="text-[#9A9A9A]">{t.exportHub.authorHandleLabel}</span>
                    <input
                      type="text"
                      className="studio-slot w-full rounded px-2 py-1.5 text-xs outline-none"
                      placeholder="@artist"
                      value={authorHandle}
                      onChange={(e) => setAuthorHandle(e.target.value)}
                    />
                  </label>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="studio-btn flex-1 rounded py-2 text-xs font-medium"
                      disabled={cardRendering || !diagnosticResult}
                      onClick={() => handleRenderTriageCard(cardAspect)}
                    >
                      {t.exportHub.renderPreview}
                    </button>
                    <button
                      type="button"
                      className="studio-btn flex flex-1 items-center justify-center gap-1.5 rounded border-[#4CAF7D] py-2 text-xs font-medium text-[#ECECEC]"
                      disabled={!cardBlob}
                      onClick={() => {
                        if (!cardBlob) return;
                        downloadBlob(
                          cardBlob,
                          `chromalint-triage-${cardAspect.replace(':', 'x')}.png`,
                        );
                        showRationale(`Downloaded ${cardAspect} Color Triage Card PNG`);
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t.exportHub.downloadCardPng}
                    </button>
                  </div>
                </div>

                {/* Live Preview Box */}
                <div className="flex min-h-[240px] items-center justify-center rounded border border-[#444444] bg-[#242424] p-3">
                  {cardPreviewUrl ? (
                    <img
                      src={cardPreviewUrl}
                      alt="Color Triage Card Preview"
                      className="max-h-[320px] max-w-full rounded object-contain shadow-lg"
                    />
                  ) : (
                    <button
                      type="button"
                      className="studio-btn rounded px-3 py-2 text-xs"
                      disabled={!diagnosticResult || cardRendering}
                      onClick={() => handleRenderTriageCard(cardAspect)}
                    >
                      {t.exportHub.renderPreview}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
