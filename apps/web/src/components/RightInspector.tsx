import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brush,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  Image as ImageIcon,
  Layers,
  Lock,
  Pipette,
  Plus,
  Sparkles,
  Unlock,
  Wand2,
  X,
} from 'lucide-react';
import type { DiagnosticIssue, StyleRulePack } from '@chromalint/pack-schema';
import type { FixPrescription } from '@chromalint/rule-engine';
import { oklabToSrgb } from '@chromalint/color-core';
import { getLocalizedPackText, getStylePackById, STYLE_PACKS } from '@/lib/registry';
import { createMaskAtlas } from '@/lib/segmentation';
import { export3DLutForGradeParams } from '@/lib/export-helpers';
import { decodeUploadFile, formatNonSrgbWarning } from '@/labs/imageLoader';
import { useI18n } from '@/i18n';
import { useStudioStore, type MaskTool } from '@/store/studioStore';
import { GamutMaskWheel } from './GamutMaskWheel';
import { OklabSolid3DPanel } from './OklabSolid3DPanel';
import { ScrubSlider } from './ScrubSlider';

export interface RightInspectorProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeTab: 'checkup' | 'tune' | 'subview';
  onTabChange: (tab: 'checkup' | 'tune' | 'subview') => void;
  onOpenExportHub: () => void;
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  collapsed,
  onToggleCollapse,
  activeTab,
  onTabChange,
  onOpenExportHub,
}) => {
  const { t, locale } = useI18n();
  const psdInputRef = useRef<HTMLInputElement | null>(null);
  const subViewInputRef = useRef<HTMLInputElement | null>(null);

  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [gamutViewMode, setGamutViewMode] = useState<'2d' | '3d'>('2d');

  const disclosureTier = useStudioStore((s) => s.disclosureTier);
  const activeStylePackId = useStudioStore((s) => s.activeStylePackId);
  const setActiveStylePack = useStudioStore((s) => s.setActiveStylePack);
  const customPacks = useStudioStore((s) => s.customPacks);
  const diagnosticResult = useStudioStore((s) => s.diagnosticResult);
  const selectedPinIssueId = useStudioStore((s) => s.selectedPinIssueId);
  const setSelectedPinIssueId = useStudioStore((s) => s.setSelectedPinIssueId);

  const grading = useStudioStore((s) => s.grading);
  const pushHistoryCheckpoint = useStudioStore((s) => s.pushHistoryCheckpoint);
  const setGlobalGrade = useStudioStore((s) => s.setGlobalGrade);
  const setSoftSelection = useStudioStore((s) => s.setSoftSelection);
  const setRegionGrade = useStudioStore((s) => s.setRegionGrade);
  const toggleRegionLock = useStudioStore((s) => s.toggleRegionLock);
  const setThreeWayLighting = useStudioStore((s) => s.setThreeWayLighting);
  const showRationale = useStudioStore((s) => s.showRationale);

  const activeMaskTool = useStudioStore((s) => s.activeMaskTool);
  const setActiveMaskTool = useStudioStore((s) => s.setActiveMaskTool);
  const wandTolerance = useStudioStore((s) => s.wandTolerance);
  const setWandTolerance = useStudioStore((s) => s.setWandTolerance);
  const brushRadiusPx = useStudioStore((s) => s.brushRadiusPx);
  const brushHardness = useStudioStore((s) => s.brushHardness);
  const setBrushSettings = useStudioStore((s) => s.setBrushSettings);
  const maskRegions = useStudioStore((s) => s.maskRegions);
  const activeMaskRegionId = useStudioStore((s) => s.activeMaskRegionId);
  const setActiveMaskRegionId = useStudioStore((s) => s.setActiveMaskRegionId);

  const mainImage = useStudioStore((s) => s.mainImage);
  const subViewImage = useStudioStore((s) => s.subViewImage);
  const subViewPalette = useStudioStore((s) => s.subViewPalette);
  const setSubViewImage = useStudioStore((s) => s.setSubViewImage);

  const allStylePacks = useMemo(() => {
    const customStyles = customPacks.filter((p): p is StyleRulePack => p.kind === 'style');
    const merged = [...STYLE_PACKS];
    for (const cp of customStyles) {
      const idx = merged.findIndex((p) => p.id === cp.id);
      if (idx >= 0) merged[idx] = cp;
      else merged.push(cp);
    }
    return merged;
  }, [customPacks]);

  const activePack = useMemo(
    () =>
      getStylePackById(
        activeStylePackId,
        customPacks.filter((p): p is StyleRulePack => p.kind === 'style'),
      ) ?? STYLE_PACKS[0],
    [activeStylePackId, customPacks],
  );

  const softSeedHex = useMemo(() => {
    const c = grading.softSelection.color;
    const rgb = oklabToSrgb(c.L, c.a, c.b, true);
    const hex = (v: number) =>
      Math.max(0, Math.min(255, Math.round(v * 255)))
        .toString(16)
        .padStart(2, '0');
    return `#${hex(rgb.r)}${hex(rgb.g)}${hex(rgb.b)}`.toUpperCase();
  }, [grading.softSelection.color]);

  // Apply an individual diagnostic prescription directly to the store
  const applyPrescription = (issue: DiagnosticIssue, rx?: FixPrescription) => {
    const delta = rx?.recommendedDelta ?? 0.16;
    switch (issue.flawType) {
      case 'contour-merge':
      case 'value-flatness':
      case 'silhouette-melt':
        setGlobalGrade(
          {
            contrast: Math.min(0.65, grading.global.contrast + Math.max(0.14, Math.abs(delta))),
            deltaL:
              issue.flawType === 'silhouette-melt'
                ? grading.global.deltaL + (delta >= 0 ? 0.08 : -0.08)
                : grading.global.deltaL,
          },
          true,
        );
        showRationale(
          rx?.rationale || 'Increased OKLab value separation to resolve equal-luminance contour merging',
        );
        break;
      case 'chroma-hijack':
      case 'focus-competition':
      case 'gamut-outlier':
        setGlobalGrade(
          {
            deltaC: Math.max(-0.55, grading.global.deltaC - Math.max(0.18, Math.abs(delta))),
          },
          true,
        );
        showRationale(
          rx?.rationale || 'Attenuated competing high-chroma areas to restore clear visual focal hierarchy',
        );
        break;
      case 'shadow-dead-black':
      case 'shadow-muddy':
      case 'lighting-incoherence':
        setGlobalGrade({ shadowLift: Math.min(0.35, grading.global.shadowLift + 0.12) }, true);
        setThreeWayLighting(
          {
            strength: Math.max(0.55, grading.threeWay.strength),
            shadowHueShiftDeg: Math.max(18, grading.threeWay.shadowHueShiftDeg || 22),
            shadowTint: { L: 0.01, a: -0.008, b: -0.038 },
          },
          false,
        );
        showRationale(
          rx?.rationale || 'Lifted neutral black shadows and shifted shadow hue cool to eliminate muddiness',
        );
        break;
      case 'balance-603010':
        setGlobalGrade({ deltaC: grading.global.deltaC - 0.14, contrast: grading.global.contrast + 0.08 }, true);
        showRationale(
          rx?.rationale || 'Softened secondary chroma so the dominant mass leads the 60-30-10 hierarchy',
        );
        break;
      default:
        setGlobalGrade({ contrast: grading.global.contrast + 0.12 }, true);
        showRationale(rx?.rationale || 'Applied optical contrast correction');
        break;
    }
  };

  // Render an inline L1 fix slider tailored to the specific flaw inside each Checkup card
  const renderIssueFixSlider = (issue: DiagnosticIssue, rx?: FixPrescription) => {
    const isFocused = selectedPinIssueId === issue.id;
    switch (issue.flawType) {
      case 'contour-merge':
      case 'value-flatness':
      case 'silhouette-melt':
        return (
          <ScrubSlider
            label={t.inspector.l1SeparateContour}
            value={grading.global.contrast}
            min={-0.4}
            max={0.75}
            step={0.01}
            defaultValue={0}
            highlighted={isFocused}
            onStart={pushHistoryCheckpoint}
            onChange={(v) => {
              setGlobalGrade({ contrast: v }, false);
              showRationale(
                rx?.rationale ||
                  `Value contrast ${v >= 0 ? '+' : ''}${v.toFixed(2)}: separates adjacent equal-luminance contours`,
              );
            }}
          />
        );
      case 'chroma-hijack':
      case 'focus-competition':
      case 'gamut-outlier':
      case 'balance-603010':
        return (
          <ScrubSlider
            label={t.inspector.l1CalmChroma}
            value={grading.global.deltaC}
            min={-0.8}
            max={0.8}
            step={0.01}
            defaultValue={0}
            highlighted={isFocused}
            onStart={pushHistoryCheckpoint}
            onChange={(v) => {
              setGlobalGrade({ deltaC: v }, false);
              showRationale(
                rx?.rationale ||
                  `Chroma ΔC ${v >= 0 ? '+' : ''}${v.toFixed(2)}: calms peripheral saturation so eyes land on focus`,
              );
            }}
          />
        );
      case 'shadow-dead-black':
      case 'shadow-muddy':
      case 'lighting-incoherence':
        return (
          <ScrubSlider
            label={t.inspector.l1ShadowTemp}
            value={grading.threeWay.shadowHueShiftDeg}
            min={-45}
            max={45}
            step={1}
            unit="°"
            defaultValue={0}
            highlighted={isFocused}
            onStart={pushHistoryCheckpoint}
            onChange={(deg) => {
              const bTint = deg >= 0 ? -(deg / 45) * 0.045 : (-deg / 45) * 0.038;
              setThreeWayLighting(
                {
                  shadowHueShiftDeg: deg,
                  strength: Math.max(0.6, Math.abs(deg) / 35),
                  shadowTint: { L: 0.01, a: deg >= 0 ? -0.008 : 0.014, b: bTint },
                },
                false,
              );
              showRationale(
                rx?.rationale ||
                  `Shadow hue shift ${deg > 0 ? '+' : ''}${deg}°: replaces muddy greyscale shadows with chromatic ambient bounce`,
              );
            }}
          />
        );
      default:
        return (
          <ScrubSlider
            label={t.inspector.deltaL}
            value={grading.global.deltaL}
            min={-0.35}
            max={0.35}
            step={0.01}
            defaultValue={0}
            highlighted={isFocused}
            onStart={pushHistoryCheckpoint}
            onChange={(v) => {
              setGlobalGrade({ deltaL: v }, false);
              showRationale(`Global OKLab lightness ΔL ${v >= 0 ? '+' : ''}${v.toFixed(2)}`);
            }}
          />
        );
    }
  };

  const handlePsdImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const decoded = await decodeUploadFile(file);
      const s = useStudioStore.getState();
      s.setMainImage(decoded.image, decoded.label);
      if (decoded.maskAtlas) {
        s.setMaskAtlas(decoded.maskAtlas, decoded.regions ?? []);
        if (decoded.regions && decoded.regions.length > 0) {
          s.setActiveMaskRegionId(decoded.regions[0].id);
        }
      }
      const profileMsg = formatNonSrgbWarning(decoded.colorProfile);
      s.setColorProfileWarning(profileMsg);
      if (profileMsg) {
        s.showRationale(profileMsg);
      } else if (decoded.maskAtlas) {
        s.showRationale(`Extracted ${decoded.regions?.length ?? 0} PSD flatting layers into Mask Atlas`);
      }
    } catch (err) {
      showRationale(err instanceof Error ? err.message : 'PSD import failed');
    }
  };

  const handleAddRegion = () => {
    const s = useStudioStore.getState();
    if (!s.mainImage || s.maskRegions.length >= 16) return;
    const atlas = s.maskAtlas ?? createMaskAtlas(s.mainImage.width, s.mainImage.height);
    const nextId =
      s.maskRegions.reduce((max, r) => Math.max(max, r.id), 0) + 1;
    if (nextId > 16) return;
    const newRegion = {
      id: nextId,
      slug: `region-${nextId}`,
      name: `Region ${nextId}`,
      category: 'other' as const,
      areaRatio: 0,
      sampleHex: '#8C8C8C',
      locked: false,
    };
    s.setMaskAtlas(atlas, [...s.maskRegions, newRegion]);
    s.setActiveMaskRegionId(nextId);
  };

  const handleSubViewUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const decoded = await decodeUploadFile(file);
    setSubViewImage(decoded.image);
    const profileMsg = formatNonSrgbWarning(decoded.colorProfile);
    showRationale(profileMsg ?? `Extracted reference swatches from "${decoded.label}"`);
  };

  if (collapsed) {
    return (
      <div className="pointer-events-auto fixed right-3 top-12 z-30">
        <button
          type="button"
          className="studio-panel flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-medium shadow-lg hover:bg-[#363636]"
          onClick={onToggleCollapse}
          aria-label={t.inspector.expand}
        >
          <ChevronLeft className="h-3.5 w-3.5 text-[#9A9A9A]" />
          <span>{t.inspector.tabCheckup}</span>
          {diagnosticResult && diagnosticResult.report.issues.length > 0 && (
            <span className="rounded-full bg-[#D99B26]/25 px-1.5 py-0.5 font-mono text-[10px] text-[#D99B26]">
              {diagnosticResult.report.issues.length}
            </span>
          )}
        </button>
      </div>
    );
  }

  const report = diagnosticResult?.report;
  const prescriptions = diagnosticResult?.prescriptions ?? [];
  const activeRegionGrade =
    activeMaskRegionId !== null ? grading.regions[activeMaskRegionId] : undefined;

  const maskTools: Array<{ id: MaskTool; label: string; icon: React.ReactNode }> = [
    { id: 'none', label: t.inspector.toolNone, icon: <ChevronRight className="h-3 w-3" /> },
    { id: 'eyedropper', label: t.inspector.toolEyedropper, icon: <Pipette className="h-3 w-3" /> },
    { id: 'wand', label: t.inspector.toolWand, icon: <Wand2 className="h-3 w-3" /> },
    { id: 'brush', label: t.inspector.toolBrush, icon: <Brush className="h-3 w-3" /> },
    { id: 'eraser', label: t.inspector.toolEraser, icon: <Eraser className="h-3 w-3" /> },
  ];

  const minRefL =
    subViewPalette.length > 0 ? Math.min(...subViewPalette.map((s) => s.L)) : 0.2;
  const maxRefL =
    subViewPalette.length > 0 ? Math.max(...subViewPalette.map((s) => s.L)) : 0.85;

  return (
    <aside
      className="studio-panel relative z-20 flex w-[300px] shrink-0 flex-col border-l select-none"
      aria-label="Diagnostic & Grading Inspector"
    >
      {/* Inspector Header Tabs + Collapse */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#444444] px-2">
        <div className="flex items-center gap-0.5" role="tablist">
          {(
            [
              ['checkup', t.inspector.tabCheckup],
              ['tune', t.inspector.tabTune],
              ['subview', t.inspector.tabSubView],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                activeTab === id
                  ? 'bg-[#3D3D3D] text-[#ECECEC]'
                  : 'text-[#9A9A9A] hover:text-[#D8D8D8]'
              }`}
              onClick={() => onTabChange(id)}
            >
              {label}
              {id === 'checkup' && report && report.issues.length > 0 && (
                <span className="ml-1 rounded bg-[#D99B26]/20 px-1 font-mono text-[9px] text-[#D99B26]">
                  {report.issues.length}
                </span>
              )}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="rounded p-1 text-[#9A9A9A] hover:bg-[#383838] hover:text-[#D8D8D8]"
          onClick={onToggleCollapse}
          title={t.inspector.collapse}
          aria-label={t.inspector.collapse}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="studio-scroll flex-1 space-y-3 overflow-y-auto p-2.5">
        {/* ======================== CHECKUP TAB ======================== */}
        {activeTab === 'checkup' && (
          <>
            {/* Style Pack Selector */}
            <div className="space-y-1.5 rounded border border-[#444444] bg-[#303030] p-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="style-pack-select"
                  className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]"
                >
                  {t.inspector.stylePack}
                </label>
                <span className="font-mono text-[10px] text-[#9A9A9A]">{activePack.mode}</span>
              </div>
              <select
                id="style-pack-select"
                className="studio-slot w-full rounded px-2 py-1 text-[11px] outline-none"
                value={activeStylePackId}
                onChange={(e) => setActiveStylePack(e.target.value, false)}
              >
                {allStylePacks.map((pack) => {
                  const loc = getLocalizedPackText(pack, locale);
                  return (
                    <option key={pack.id} value={pack.id}>
                      {loc.name}
                    </option>
                  );
                })}
              </select>
              <p className="text-[10px] leading-snug text-[#9A9A9A]">
                {getLocalizedPackText(activePack, locale).description}
              </p>
              <button
                type="button"
                className="studio-btn w-full rounded py-1 text-[11px] font-medium"
                onClick={() => {
                  setActiveStylePack(activePack.id, true);
                  showRationale(
                    `Applied ${getLocalizedPackText(activePack, locale).name} 3-way atmospheric tint`,
                  );
                }}
              >
                <Sparkles className="mr-1 inline h-3 w-3 text-[#9A9A9A]" />
                {t.inspector.applyStyleTint}
              </button>
            </div>

            {/* Objective Optical Readings vs Active Style Pack Target Range (NO arbitrary pass/fail grade!) */}
            {report && (
              <div className="space-y-1.5 rounded border border-[#444444] bg-[#2F2F2F] p-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                  {t.inspector.opticalSummary}
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                  <div className="rounded bg-[#333333] p-1.5">
                    <div className="text-[#9A9A9A]">Value η</div>
                    <div className="text-[12px] font-semibold text-[#D8D8D8]">
                      {report.metrics.value.eta.toFixed(2)}
                    </div>
                    <div className="text-[9px] text-[#9A9A9A]">
                      ≥ {activePack.thresholds.valueGroupingMinEta.toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded bg-[#333333] p-1.5">
                    <div className="text-[#9A9A9A]">Merge %</div>
                    <div className="text-[12px] font-semibold text-[#D8D8D8]">
                      {(report.metrics.value.contourMergeRatio * 100).toFixed(1)}%
                    </div>
                    <div className="text-[9px] text-[#9A9A9A]">
                      ≤ {(activePack.thresholds.contourMergeMaxRatio * 100).toFixed(0)}%
                    </div>
                  </div>
                  <div className="rounded bg-[#333333] p-1.5">
                    <div className="text-[#9A9A9A]">Focus FCI</div>
                    <div className="text-[12px] font-semibold text-[#D8D8D8]">
                      {report.metrics.saliency.fci.toFixed(2)}
                    </div>
                    <div className="text-[9px] text-[#9A9A9A]">
                      C {Math.round(activePack.thresholds.highChromaRange[0] * 100)}–
                      {Math.round(activePack.thresholds.highChromaRange[1] * 100)}%
                    </div>
                  </div>
                  <div className="rounded bg-[#333333] p-1.5">
                    <div className="text-[#9A9A9A]">Shadow °/L</div>
                    <div className="text-[12px] font-semibold text-[#D8D8D8]">
                      {report.metrics.shadows.avgHueShiftDegPerL.toFixed(0)}°
                    </div>
                    <div className="text-[9px] text-[#9A9A9A]">
                      ≥ {activePack.thresholds.shadowMinHueShiftDegPerL}°/L
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Live Interactive 3D OKLab Gamut Solid (expanded by default) */}
            <OklabSolid3DPanel collapsible defaultExpanded />

            {/* Optical Deviation Cards with Embedded Direct L1 Fix Sliders */}
            <div className="space-y-2">
              {report && report.issues.length === 0 && (
                <div className="rounded border border-[#4CAF7D]/40 bg-[#4CAF7D]/10 p-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#4CAF7D]">
                    <Check className="h-3.5 w-3.5" />
                    <span>{t.inspector.noIssuesTitle}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#D8D8D8]">{t.inspector.noIssuesDesc}</p>
                </div>
              )}

              {report?.issues.map((issue) => {
                const rx = prescriptions.find((p) => p.issueId === issue.id);
                const isSelected = selectedPinIssueId === issue.id;
                const isError = issue.severity === 'error';
                const accent = isError ? '#D9534F' : '#D99B26';

                return (
                  <div
                    key={issue.id}
                    className={`space-y-2 rounded border p-2 transition-colors ${
                      isSelected
                        ? 'border-[#D99B26] bg-[#363636]'
                        : 'border-[#444444] bg-[#303030] hover:border-[#555555]'
                    }`}
                    onClick={() => setSelectedPinIssueId(issue.id)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                          style={{
                            backgroundColor: `${accent}26`,
                            color: accent,
                          }}
                          aria-label={issue.severity}
                        >
                          {isError ? <X className="h-3 w-3" /> : <AlertTriangle className="h-2.5 w-2.5" />}
                        </span>
                        <span className="text-[11px] font-semibold text-[#E2E2E2]">
                          {issue.title}
                        </span>
                      </div>
                      {issue.pins.length > 0 && (
                        <span className="shrink-0 font-mono text-[9px] text-[#9A9A9A]">
                          {issue.pins.length} {t.inspector.pinCount}
                        </span>
                      )}
                    </div>

                    <p className="text-[10px] leading-relaxed text-[#9A9A9A]">{issue.message}</p>

                    <div className="flex items-center justify-between font-mono text-[10px] text-[#9A9A9A]">
                      <span>
                        {t.inspector.measured}: <strong className="text-[#D8D8D8]">{issue.metricValue.toFixed(2)}</strong>
                      </span>
                      <span>
                        {t.inspector.targetRange}: <strong className="text-[#D8D8D8]">{issue.threshold.toFixed(2)}</strong>
                      </span>
                    </div>

                    {/* Direct L1 Natural-Language Fix Slider embedded in issue card */}
                    <div onClick={(e) => e.stopPropagation()}>
                      {renderIssueFixSlider(issue, rx)}
                    </div>

                    <button
                      type="button"
                      className="studio-btn w-full rounded py-1 text-[11px] font-medium"
                      onClick={(e) => {
                        e.stopPropagation();
                        applyPrescription(issue, rx);
                      }}
                    >
                      {rx?.label || t.inspector.applyFix}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* ======================== TUNE TAB (L1 -> L2 -> L3) ======================== */}
        {activeTab === 'tune' && (
          <>
            {/* L1 Natural-Language Triage Sliders */}
            <section className="space-y-1.5">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                {t.inspector.l1Section}
              </h3>
              <ScrubSlider
                label={t.inspector.l1SeparateContour}
                value={grading.global.contrast}
                min={-0.6}
                max={0.8}
                step={0.01}
                defaultValue={0}
                onStart={pushHistoryCheckpoint}
                onChange={(v) => {
                  setGlobalGrade({ contrast: v }, false);
                  showRationale(
                    `Contour Value Separation ${v >= 0 ? '+' : ''}${v.toFixed(2)} — widens OKLab lightness gaps`,
                  );
                }}
              />
              <ScrubSlider
                label={t.inspector.l1CalmChroma}
                value={grading.global.deltaC}
                min={-1}
                max={1}
                step={0.01}
                defaultValue={0}
                onStart={pushHistoryCheckpoint}
                onChange={(v) => {
                  setGlobalGrade({ deltaC: v }, false);
                  showRationale(
                    `Chroma Taming ${v >= 0 ? '+' : ''}${v.toFixed(2)} — balances focal vs ambient saturation`,
                  );
                }}
              />
              <ScrubSlider
                label={t.inspector.l1ShadowTemp}
                value={grading.threeWay.shadowHueShiftDeg}
                min={-45}
                max={45}
                step={1}
                unit="°"
                defaultValue={0}
                onStart={pushHistoryCheckpoint}
                onChange={(deg) => {
                  const bTint = deg >= 0 ? -(deg / 45) * 0.045 : (-deg / 45) * 0.038;
                  setThreeWayLighting(
                    {
                      shadowHueShiftDeg: deg,
                      strength: Math.max(grading.threeWay.strength, Math.min(1, Math.abs(deg) / 30)),
                      shadowTint: { L: 0.01, a: deg >= 0 ? -0.008 : 0.012, b: bTint },
                    },
                    false,
                  );
                  showRationale(
                    `Shadow Hue Shift ${deg > 0 ? '+' : ''}${deg}° — cools or warms shadow ambient bounce`,
                  );
                }}
              />
            </section>

            {/* L2 Full OKLCH + Segmentation + Gamut Mask Wheel */}
            {(disclosureTier === 'L2' || disclosureTier === 'L3') && (
              <>
                <section className="space-y-1.5 border-t border-[#444444] pt-2.5">
                  <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                    {t.inspector.l2GlobalSection}
                  </h3>
                  <ScrubSlider
                    label={t.inspector.deltaL}
                    value={grading.global.deltaL}
                    min={-0.45}
                    max={0.45}
                    step={0.01}
                    defaultValue={0}
                    onStart={pushHistoryCheckpoint}
                    onChange={(v) => setGlobalGrade({ deltaL: v }, false)}
                  />
                  <ScrubSlider
                    label={t.inspector.deltaH}
                    value={grading.global.deltaH}
                    min={-180}
                    max={180}
                    step={1}
                    unit="°"
                    defaultValue={0}
                    onStart={pushHistoryCheckpoint}
                    onChange={(v) => setGlobalGrade({ deltaH: v }, false)}
                  />
                  <ScrubSlider
                    label={t.inspector.shadowLift}
                    value={grading.global.shadowLift}
                    min={-0.5}
                    max={0.5}
                    step={0.01}
                    defaultValue={0}
                    onStart={pushHistoryCheckpoint}
                    onChange={(v) => setGlobalGrade({ shadowLift: v }, false)}
                  />
                  <ScrubSlider
                    label={t.inspector.highlightPull}
                    value={grading.global.highlightPull}
                    min={-0.5}
                    max={0.5}
                    step={0.01}
                    defaultValue={0}
                    onStart={pushHistoryCheckpoint}
                    onChange={(v) => setGlobalGrade({ highlightPull: v }, false)}
                  />
                </section>

                {/* Segmentation & Local Masking Toolbar */}
                <section className="space-y-2 border-t border-[#444444] pt-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                      {t.inspector.segmentationSection}
                    </h3>
                    <button
                      type="button"
                      className="studio-btn flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
                      onClick={() => psdInputRef.current?.click()}
                    >
                      <Layers className="h-3 w-3 text-[#9A9A9A]" />
                      {t.inspector.importPsd}
                    </button>
                    <input
                      ref={psdInputRef}
                      type="file"
                      accept=".psd"
                      className="hidden"
                      onChange={handlePsdImport}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    {maskTools.map((tool) => (
                      <button
                        key={tool.id}
                        type="button"
                        className={`studio-btn flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[10px] ${
                          activeMaskTool === tool.id ? 'studio-btn-active' : ''
                        }`}
                        onClick={() => setActiveMaskTool(tool.id)}
                        aria-pressed={activeMaskTool === tool.id}
                      >
                        {tool.icon}
                        <span className="truncate">{tool.label}</span>
                      </button>
                    ))}
                  </div>

                  {/* Tool-specific controls */}
                  {activeMaskTool === 'eyedropper' && (
                    <p className="text-[10px] text-[#9A9A9A]">{t.inspector.softPickHint}</p>
                  )}

                  {grading.softSelection.enabled && (
                    <div className="space-y-1.5 rounded border border-[#444444] bg-[#303030] p-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-[10px] font-medium text-[#D8D8D8]">
                          <span
                            className="inline-block h-3 w-3 rounded-sm border border-[#555555]"
                            style={{ backgroundColor: softSeedHex }}
                          />
                          <span>{t.inspector.softPickActive}</span>
                        </div>
                        <button
                          type="button"
                          className="text-[10px] text-[#9A9A9A] hover:text-[#D8D8D8]"
                          onClick={() => setSoftSelection({ enabled: false }, true)}
                        >
                          {t.inspector.clearSoftPick}
                        </button>
                      </div>
                      <ScrubSlider
                        label={t.inspector.deltaL}
                        value={grading.softSelection.deltaL}
                        min={-0.4}
                        max={0.4}
                        step={0.01}
                        defaultValue={0}
                        onStart={pushHistoryCheckpoint}
                        onChange={(v) => setSoftSelection({ deltaL: v }, false)}
                      />
                      <ScrubSlider
                        label={t.inspector.deltaC}
                        value={grading.softSelection.deltaC}
                        min={-0.8}
                        max={0.8}
                        step={0.01}
                        defaultValue={0}
                        onStart={pushHistoryCheckpoint}
                        onChange={(v) => setSoftSelection({ deltaC: v }, false)}
                      />
                      <ScrubSlider
                        label={t.inspector.deltaH}
                        value={grading.softSelection.deltaH}
                        min={-180}
                        max={180}
                        step={1}
                        unit="°"
                        defaultValue={0}
                        onStart={pushHistoryCheckpoint}
                        onChange={(v) => setSoftSelection({ deltaH: v }, false)}
                      />
                    </div>
                  )}

                  {activeMaskTool === 'wand' && (
                    <ScrubSlider
                      label={t.inspector.wandTolerance}
                      value={wandTolerance}
                      min={0.01}
                      max={0.3}
                      step={0.005}
                      defaultValue={0.075}
                      onChange={setWandTolerance}
                    />
                  )}

                  {(activeMaskTool === 'brush' || activeMaskTool === 'eraser') && (
                    <div className="space-y-1">
                      <ScrubSlider
                        label={t.inspector.brushRadius}
                        value={brushRadiusPx}
                        min={4}
                        max={120}
                        step={1}
                        unit="px"
                        defaultValue={18}
                        onChange={(r) => setBrushSettings(r)}
                      />
                      <ScrubSlider
                        label={t.inspector.brushHardness}
                        value={brushHardness}
                        min={0}
                        max={1}
                        step={0.05}
                        defaultValue={0.7}
                        onChange={(h) => setBrushSettings(brushRadiusPx, h)}
                      />
                    </div>
                  )}

                  {/* Mask Regions List (PSD Flatting Layers or Painted Regions) */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-[#9A9A9A]">
                      <span>{t.inspector.psdLayersTitle}</span>
                      <button
                        type="button"
                        className="flex items-center gap-0.5 text-[#D8D8D8] hover:underline"
                        onClick={handleAddRegion}
                      >
                        <Plus className="h-3 w-3" />
                        {t.inspector.addRegion}
                      </button>
                    </div>
                    {maskRegions.length > 0 && (
                      <div className="max-h-32 space-y-1 overflow-y-auto pr-0.5">
                        {maskRegions.map((reg) => {
                          const isActive = activeMaskRegionId === reg.id;
                          return (
                            <div
                              key={reg.id}
                              className={`flex items-center justify-between rounded border px-1.5 py-1 text-[10px] ${
                                isActive
                                  ? 'border-[#707070] bg-[#3B3B3B]'
                                  : 'border-[#444444] bg-[#303030]'
                              }`}
                            >
                              <button
                                type="button"
                                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                                onClick={() => setActiveMaskRegionId(reg.id)}
                              >
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-sm border border-[#555555]"
                                  style={{ backgroundColor: reg.sampleHex }}
                                />
                                <span className="truncate text-[#D8D8D8]">
                                  #{reg.id} {reg.name}
                                </span>
                              </button>
                              <button
                                type="button"
                                className="ml-1 rounded p-0.5 text-[#9A9A9A] hover:text-[#ECECEC]"
                                onClick={() => toggleRegionLock(reg.id)}
                                title={reg.locked ? t.inspector.unlockRegion : t.inspector.lockRegion}
                              >
                                {reg.locked ? (
                                  <Lock className="h-3 w-3 text-[#D99B26]" />
                                ) : (
                                  <Unlock className="h-3 w-3" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Per-region grade sliders */}
                    {activeMaskRegionId !== null && (
                      <div className="space-y-1 rounded border border-[#444444] bg-[#2F2F2F] p-1.5">
                        <div className="text-[10px] font-medium text-[#9A9A9A]">
                          {t.inspector.activeRegionGrade} #{activeMaskRegionId}
                        </div>
                        <ScrubSlider
                          label={t.inspector.deltaL}
                          value={activeRegionGrade?.deltaL ?? 0}
                          min={-0.4}
                          max={0.4}
                          step={0.01}
                          onStart={pushHistoryCheckpoint}
                          onChange={(v) => setRegionGrade(activeMaskRegionId, { deltaL: v }, false)}
                        />
                        <ScrubSlider
                          label={t.inspector.deltaC}
                          value={activeRegionGrade?.deltaC ?? 0}
                          min={-0.8}
                          max={0.8}
                          step={0.01}
                          onStart={pushHistoryCheckpoint}
                          onChange={(v) => setRegionGrade(activeMaskRegionId, { deltaC: v }, false)}
                        />
                        <ScrubSlider
                          label={t.inspector.deltaH}
                          value={activeRegionGrade?.deltaH ?? 0}
                          min={-180}
                          max={180}
                          step={1}
                          unit="°"
                          onStart={pushHistoryCheckpoint}
                          onChange={(v) => setRegionGrade(activeMaskRegionId, { deltaH: v }, false)}
                        />
                      </div>
                    )}
                  </div>
                </section>

                {/* Interactive Gamut Section: 2D Gamut Mask | 3D OKLab Solid Switcher */}
                <section className="space-y-1.5 border-t border-[#444444] pt-2.5">
                  <div className="grid grid-cols-2 gap-1 rounded border border-[#444444] bg-[#2B2B2B] p-0.5">
                    <button
                      type="button"
                      className={`rounded px-2 py-1 text-[10px] font-medium transition-colors ${
                        gamutViewMode === '2d'
                          ? 'bg-[#3D3D3D] text-[#D8D8D8]'
                          : 'text-[#9A9A9A] hover:text-[#D8D8D8]'
                      }`}
                      onClick={() => setGamutViewMode('2d')}
                      aria-pressed={gamutViewMode === '2d'}
                    >
                      {t.inspector.solid3dMode2d}
                    </button>
                    <button
                      type="button"
                      className={`rounded px-2 py-1 text-[10px] font-medium transition-colors ${
                        gamutViewMode === '3d'
                          ? 'bg-[#3D3D3D] text-[#D8D8D8]'
                          : 'text-[#9A9A9A] hover:text-[#D8D8D8]'
                      }`}
                      onClick={() => setGamutViewMode('3d')}
                      aria-pressed={gamutViewMode === '3d'}
                    >
                      {t.inspector.solid3dMode3d}
                    </button>
                  </div>
                  {gamutViewMode === '2d' ? (
                    <GamutMaskWheel />
                  ) : (
                    <OklabSolid3DPanel collapsible={false} />
                  )}
                </section>
              </>
            )}

            {/* L3 3-Way Environmental Lighting & TA Quick Exports */}
            {disclosureTier === 'L3' && (
              <section className="space-y-1.5 border-t border-[#444444] pt-2.5">
                <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                  {t.inspector.l3LightingSection}
                </h3>
                <ScrubSlider
                  label={t.inspector.threeWayStrength}
                  value={grading.threeWay.strength}
                  min={0}
                  max={1}
                  step={0.02}
                  formatValue={(v) => `${Math.round(v * 100)}%`}
                  onStart={pushHistoryCheckpoint}
                  onChange={(v) => setThreeWayLighting({ strength: v }, false)}
                />
                <ScrubSlider
                  label={`${t.inspector.shadowTint} a`}
                  value={grading.threeWay.shadowTint.a}
                  min={-0.12}
                  max={0.12}
                  step={0.004}
                  onStart={pushHistoryCheckpoint}
                  onChange={(a) =>
                    setThreeWayLighting(
                      { shadowTint: { ...grading.threeWay.shadowTint, a } },
                      false,
                    )
                  }
                />
                <ScrubSlider
                  label={`${t.inspector.shadowTint} b`}
                  value={grading.threeWay.shadowTint.b}
                  min={-0.12}
                  max={0.12}
                  step={0.004}
                  onStart={pushHistoryCheckpoint}
                  onChange={(b) =>
                    setThreeWayLighting(
                      { shadowTint: { ...grading.threeWay.shadowTint, b } },
                      false,
                    )
                  }
                />
                <ScrubSlider
                  label={`${t.inspector.midTint} a`}
                  value={grading.threeWay.midTint.a}
                  min={-0.12}
                  max={0.12}
                  step={0.004}
                  onStart={pushHistoryCheckpoint}
                  onChange={(a) =>
                    setThreeWayLighting({ midTint: { ...grading.threeWay.midTint, a } }, false)
                  }
                />
                <ScrubSlider
                  label={`${t.inspector.highlightTint} b`}
                  value={grading.threeWay.highlightTint.b}
                  min={-0.12}
                  max={0.12}
                  step={0.004}
                  onStart={pushHistoryCheckpoint}
                  onChange={(b) =>
                    setThreeWayLighting(
                      { highlightTint: { ...grading.threeWay.highlightTint, b } },
                      false,
                    )
                  }
                />
                <ScrubSlider
                  label={t.inspector.shadowHueShift}
                  value={grading.threeWay.shadowHueShiftDeg}
                  min={-45}
                  max={45}
                  step={1}
                  unit="°"
                  onStart={pushHistoryCheckpoint}
                  onChange={(deg) => setThreeWayLighting({ shadowHueShiftDeg: deg }, false)}
                />

                {/* TA Quick Export Shortcuts */}
                <div className="space-y-1 pt-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                    {t.inspector.quickExports}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      className="studio-btn flex items-center justify-center gap-1 rounded py-1 text-[10px]"
                      onClick={() => {
                        export3DLutForGradeParams(
                          useStudioStore.getState().getRenderParams(0),
                          'cube',
                        );
                        showRationale('Exported 33-pt .cube 3D LUT');
                      }}
                    >
                      <Download className="h-3 w-3" />
                      .CUBE 33-pt
                    </button>
                    <button
                      type="button"
                      className="studio-btn flex items-center justify-center gap-1 rounded py-1 text-[10px]"
                      onClick={onOpenExportHub}
                    >
                      <Download className="h-3 w-3" />
                      {t.app.exportHub}
                    </button>
                  </div>
                </div>
              </section>
            )}
          </>
        )}

        {/* ======================== SUB-VIEW / REFERENCE TAB ======================== */}
        {activeTab === 'subview' && (
          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold text-[#D8D8D8]">{t.inspector.subViewTitle}</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                className="studio-btn flex items-center justify-center gap-1 rounded py-1.5 text-[11px]"
                onClick={() => subViewInputRef.current?.click()}
              >
                <ImageIcon className="h-3.5 w-3.5 text-[#9A9A9A]" />
                {t.inspector.subViewUpload}
              </button>
              <button
                type="button"
                className="studio-btn rounded py-1.5 text-[11px]"
                disabled={!mainImage}
                onClick={() => {
                  if (mainImage) {
                    setSubViewImage(mainImage);
                    showRationale('Extracted 6 dominant mood swatches from current canvas');
                  }
                }}
              >
                {t.inspector.subViewSample}
              </button>
              <input
                ref={subViewInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,.psd"
                className="hidden"
                onChange={handleSubViewUpload}
              />
            </div>

            {!subViewImage ? (
              <div className="rounded border border-dashed border-[#444444] bg-[#2F2F2F] p-4 text-center text-[11px] text-[#9A9A9A]">
                {t.inspector.subViewEmpty}
              </div>
            ) : (
              <>
                <div className="space-y-1.5 rounded border border-[#444444] bg-[#303030] p-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                    {t.inspector.subViewSwatches}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {subViewPalette.slice(0, 6).map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        className="flex items-center gap-1.5 rounded border border-[#444444] bg-[#2B2B2B] p-1 text-left hover:border-[#666666]"
                        onClick={() => {
                          void navigator.clipboard?.writeText(sw.hex);
                          setCopiedHex(sw.hex);
                          window.setTimeout(() => setCopiedHex(null), 1000);
                        }}
                      >
                        <span
                          className="h-6 w-6 shrink-0 rounded-sm border border-[#444444]"
                          style={{ backgroundColor: sw.hex }}
                        />
                        <div className="min-w-0 font-mono text-[10px]">
                          <div className="truncate text-[#D8D8D8]">
                            {copiedHex === sw.hex ? t.inspector.subViewCopied : sw.hex}
                          </div>
                          <div className="text-[9px] text-[#9A9A9A]">
                            L:{sw.L.toFixed(2)} C:{sw.C.toFixed(2)}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Value Range Span Bar */}
                <div className="space-y-1 rounded border border-[#444444] bg-[#303030] p-2">
                  <div className="flex justify-between text-[10px] text-[#9A9A9A]">
                    <span>{t.inspector.subViewValueRange}</span>
                    <span className="font-mono text-[#D8D8D8]">
                      {minRefL.toFixed(2)} – {maxRefL.toFixed(2)}
                    </span>
                  </div>
                  <div className="relative h-3 rounded bg-[#222222]">
                    <div
                      className="absolute bottom-0 top-0 rounded bg-[#9A9A9A]"
                      style={{
                        left: `${Math.round(minRefL * 100)}%`,
                        width: `${Math.max(4, Math.round((maxRefL - minRefL) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
