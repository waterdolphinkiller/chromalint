/**
 * @module store/studioStore
 * Zustand v5 (`subscribeWithSelector`) single source of truth for ChromaLint Studio.
 * Manages Character Lab & Game Art Lab workspaces, 20-step non-destructive grading
 * Undo/Redo, A–H variants & 2x2/2x4 matrix compare, 6 Mood Keys, dual-layer sprite
 * transforms, live silhouette telemetry, Streamer Mode Step 1→2→3 teaching snapshots,
 * Blind A/B Tournament, Gamut Mask, Proofing/Overlays, Pack Studio, and Rationale Pill.
 */

import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import {
  analyzeColorBalance,
  downsampleRgba,
  rgbaToOklabField,
  type SilhouetteRiskPoint,
} from '@chromalint/color-core';
import type {
  DiagnosticCasePack,
  FactionBiomePack,
  StyleRulePack,
} from '@chromalint/pack-schema';
import {
  generateDemoCase,
  getMoodKeyPreset,
  type DemoCaseId,
  type DiagnosticRunResult,
  type LiveSilhouetteEvaluation,
  type MoodKeyId,
} from '@chromalint/rule-engine';
import {
  DEFAULT_GAMUT_MASK,
  DEFAULT_GRADE_PARAMS,
  DEFAULT_SOFT_SELECTION,
  DEFAULT_THREE_WAY_LIGHTING,
  type GamutMaskState,
  type GradeParams,
  type HaloPoint,
  type ImageBuffer,
  type OverlayMode,
  type ProofingCvdMode,
  type RegionGradeParams,
  type RenderParams,
  type SoftSelectionParams,
  type SplitMode,
  type SpriteTransform,
  type ThreeWayLightingParams,
} from '../gl/ChromaRenderer';
import {
  DEFAULT_BYO_AI_CONFIG,
  type AiCritiqueResult,
  type ByoAiConfig,
  type StudioLocale,
} from '../lib/byo-ai';
import {
  createBlindTournament,
  recordTournamentVote,
  type BlindEntryInput,
  type BlindTournamentState,
} from '../lib/blind-tournament';
import {
  getStylePackById,
  moodKeyToRenderGrading,
  stylePackToThreeWayLighting,
} from '../lib/registry';
import type { MaskRegionMeta } from '../lib/segmentation';

export type ActiveLab = 'character' | 'game';
export type DisclosureTier = 'L1' | 'L2' | 'L3';
export type CanvasMatte = '#3A3A3A' | '#808080';
export type MaskTool = 'none' | 'eyedropper' | 'wand' | 'brush' | 'eraser';
export type SegmentTool = MaskTool;
export type VariantSlot = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';

export const VARIANT_SLOTS: readonly VariantSlot[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export const MAX_UNDO_STEPS = 20;

export interface GradingSnapshot {
  global: GradeParams;
  softSelection: SoftSelectionParams;
  regions: Record<number, RegionGradeParams>;
  threeWay: ThreeWayLightingParams;
  gamutMask: GamutMaskState;
}

export interface CharacterVariant {
  id: string;
  slot: VariantSlot;
  label: string;
  createdAt: string;
  grading: GradingSnapshot;
  thumbnailDataUrl?: string;
  score?: number;
}

export interface StreamerStepSnapshot {
  stepIndex: 0 | 1 | 2;
  label: string;
  note?: string;
  grading: GradingSnapshot;
  overlayMode: OverlayMode;
  thumbnailDataUrl?: string;
  capturedAt: string;
}

export interface SubViewSwatch {
  hex: string;
  L: number;
  C: number;
  h: number;
  areaRatio: number;
}

export function createDefaultGradingSnapshot(): GradingSnapshot {
  return {
    global: { ...DEFAULT_GRADE_PARAMS },
    softSelection: {
      ...DEFAULT_SOFT_SELECTION,
      color: { ...DEFAULT_SOFT_SELECTION.color },
      radius: { ...DEFAULT_SOFT_SELECTION.radius },
    },
    regions: {},
    threeWay: {
      shadowTint: { ...DEFAULT_THREE_WAY_LIGHTING.shadowTint },
      midTint: { ...DEFAULT_THREE_WAY_LIGHTING.midTint },
      highlightTint: { ...DEFAULT_THREE_WAY_LIGHTING.highlightTint },
      shadowHueShiftDeg: 0,
      strength: 0,
    },
    gamutMask: { ...DEFAULT_GAMUT_MASK, polygon: [] },
  };
}

function cloneGrading(g: GradingSnapshot): GradingSnapshot {
  const regionsCopy: Record<number, RegionGradeParams> = {};
  for (const [k, v] of Object.entries(g.regions)) {
    regionsCopy[Number(k)] = { ...v };
  }
  return {
    global: { ...g.global },
    softSelection: {
      ...g.softSelection,
      color: { ...g.softSelection.color },
      radius: { ...g.softSelection.radius },
    },
    regions: regionsCopy,
    threeWay: {
      shadowTint: { ...g.threeWay.shadowTint },
      midTint: { ...g.threeWay.midTint },
      highlightTint: { ...g.threeWay.highlightTint },
      shadowHueShiftDeg: g.threeWay.shadowHueShiftDeg,
      strength: g.threeWay.strength,
    },
    gamutMask: {
      ...g.gamutMask,
      polygon: g.gamutMask.polygon.map((p) => ({ a: p.a, b: p.b })),
    },
  };
}

function pushUndoStack(
  past: GradingSnapshot[],
  current: GradingSnapshot,
): GradingSnapshot[] {
  const next = [...past, cloneGrading(current)];
  if (next.length > MAX_UNDO_STEPS) {
    return next.slice(next.length - MAX_UNDO_STEPS);
  }
  return next;
}

export function riskPointsToHaloPoints(points: readonly SilhouetteRiskPoint[]): HaloPoint[] {
  return points.slice(0, 64).map((p) => ({
    x: p.normX,
    y: p.normY,
    risk: p.risk === 'danger' ? 'melt' : p.risk,
    radius: 0.0085,
  }));
}

function extractSubViewPalette(buf: ImageBuffer): SubViewSwatch[] {
  const small = downsampleRgba(buf.data, buf.width, buf.height, 192);
  const field = rgbaToOklabField(small.rgba, small.width, small.height);
  const balance = analyzeColorBalance(field, { mode: 'game', removeBorderBackground: false });
  return balance.clusters.slice(0, 8).map((c) => ({
    hex: c.hex.toUpperCase(),
    L: c.oklch.L,
    C: c.oklch.C,
    h: c.oklch.h,
    areaRatio: c.percentage,
  }));
}

export interface StudioState {
  // Shell & Preferences
  projectId: string;
  projectName: string;
  activeLab: ActiveLab;
  disclosureTier: DisclosureTier;
  canvasMatte: CanvasMatte;
  locale: StudioLocale;

  // Image & Mask Buffers
  mainImage: ImageBuffer | null;
  backgroundImage: ImageBuffer | null;
  maskAtlas: ImageBuffer | null;
  maskVersion: number;
  maskRegions: MaskRegionMeta[];
  activeMaskRegionId: number | null;
  activeMaskTool: MaskTool;
  brushRadiusPx: number;
  brushHardness: number;
  wandTolerance: number;

  // Game Art Dual-Layer & Sub-View
  spriteTransform: SpriteTransform;
  liveSilhouette: LiveSilhouetteEvaluation | null;
  haloPoints: HaloPoint[];
  subViewImage: ImageBuffer | null;
  subViewPalette: SubViewSwatch[];

  // Non-Destructive Grading & 20-step Undo/Redo
  grading: GradingSnapshot;
  historyPast: GradingSnapshot[];
  historyFuture: GradingSnapshot[];

  // Character Lab A-H Variants & Matrix Compare
  variants: CharacterVariant[];
  activeVariantId: string | null;
  compareVariantIds: string[];
  matrixCompareOpen: boolean;

  // Game Art Mood Keys
  activeMoodKeyId: MoodKeyId | null;
  moodKeyIntensity: number;

  // Blind A/B Tournament
  tournament: BlindTournamentState | null;

  // Overlays, Proofing, Wiper, Streamer Mode
  overlayMode: OverlayMode;
  squintEnabled: boolean;
  cvdMode: ProofingCvdMode;
  splitMode: SplitMode;
  splitRatio: number;
  flashOriginal: boolean;
  streamerMode: boolean;
  streamerSteps: [
    StreamerStepSnapshot | null,
    StreamerStepSnapshot | null,
    StreamerStepSnapshot | null,
  ];
  activeStreamerStep: 0 | 1 | 2 | null;

  // Diagnostics & Packs
  diagnosticResult: DiagnosticRunResult | null;
  diagnosticLoading: boolean;
  selectedPinIssueId: string | null;
  activeStylePackId: string;
  activeCasePackId: string | null;
  activeFactionPackId: string | null;
  customPacks: Array<StyleRulePack | DiagnosticCasePack | FactionBiomePack>;
  packStudioDraft: Partial<StyleRulePack> | null;

  // BYO AI Coach
  byoAiConfig: ByoAiConfig;
  aiCritique: AiCritiqueResult | null;
  aiCritiqueLoading: boolean;

  // Live Rationale Pill & Non-sRGB Color Profile Warning
  rationaleText: string | null;
  rationaleSeq: number;
  colorProfileWarning: string | null;
  demoCaseRequestSeq: number;

  // --- Actions ---
  setActiveLab: (lab: ActiveLab) => void;
  setDisclosureTier: (tier: DisclosureTier) => void;
  setCanvasMatte: (matte: CanvasMatte) => void;
  toggleCanvasMatte: () => void;
  setLocale: (locale: StudioLocale) => void;
  setProjectMeta: (id: string, name: string) => void;

  // Images & Masks
  setMainImage: (img: ImageBuffer | null, label?: string) => void;
  setBackgroundImage: (img: ImageBuffer | null) => void;
  setMaskAtlas: (atlas: ImageBuffer | null, regions?: MaskRegionMeta[]) => void;
  bumpMaskVersion: () => void;
  setActiveMaskRegionId: (id: number | null) => void;
  setActiveMaskTool: (tool: MaskTool) => void;
  setBrushSettings: (radiusPx: number, hardness?: number) => void;
  setWandTolerance: (tol: number) => void;
  loadDemoCase: (caseId: DemoCaseId) => void;
  applyDemoCaseArtwork: (
    caseId: DemoCaseId,
    requestSeq: number,
    mainImage: ImageBuffer,
    backgroundImage?: ImageBuffer | null,
    spriteTransform?: SpriteTransform,
  ) => void;

  // Dual-Layer Sprite & Sub-View
  setSpriteTransform: (patch: Partial<SpriteTransform>) => void;
  resetSpriteTransform: () => void;
  setLiveSilhouette: (evalResult: LiveSilhouetteEvaluation | null) => void;
  setSubViewImage: (img: ImageBuffer | null) => void;

  // Grading + Undo/Redo
  pushHistoryCheckpoint: () => void;
  setGlobalGrade: (patch: Partial<GradeParams>, recordHistory?: boolean) => void;
  setSoftSelection: (patch: Partial<SoftSelectionParams>, recordHistory?: boolean) => void;
  setRegionGrade: (
    regionId: number,
    patch: Partial<RegionGradeParams>,
    recordHistory?: boolean,
  ) => void;
  toggleRegionLock: (regionId: number) => void;
  setThreeWayLighting: (patch: Partial<ThreeWayLightingParams>, recordHistory?: boolean) => void;
  setGamutMask: (patch: Partial<GamutMaskState>, recordHistory?: boolean) => void;
  resetGrading: () => void;
  undo: () => boolean;
  redo: () => boolean;

  // Character Lab A-H Variants
  createVariant: (label?: string, thumbnailDataUrl?: string) => CharacterVariant | null;
  forkVariant: (sourceId: string, label?: string) => CharacterVariant | null;
  duplicateVariant: (sourceId: string) => CharacterVariant | null;
  selectVariant: (id: string) => void;
  updateVariantMeta: (id: string, patch: Partial<Pick<CharacterVariant, 'label' | 'thumbnailDataUrl' | 'score'>>) => void;
  deleteVariant: (id: string) => void;
  toggleCompareVariant: (id: string) => void;
  setMatrixCompareOpen: (open: boolean) => void;

  // Game Art Mood Keys
  applyMoodKey: (id: MoodKeyId | null, intensity?: number) => void;

  // Blind Tournament
  startBlindTournament: (entries: BlindEntryInput[], seed?: number) => void;
  voteBlindTournament: (matchId: string, winnerBlindId: string) => void;
  closeBlindTournament: () => void;

  // Overlays, Proofing, Wiper, Streamer Mode
  setOverlayMode: (mode: OverlayMode) => void;
  setSquintEnabled: (enabled: boolean) => void;
  toggleSquint: () => void;
  setCvdMode: (mode: ProofingCvdMode) => void;
  setSplitMode: (mode: SplitMode) => void;
  setSplitRatio: (ratio: number) => void;
  setFlashOriginal: (flash: boolean) => void;
  setStreamerMode: (enabled: boolean) => void;
  captureStreamerStep: (stepIndex: 0 | 1 | 2, label: string, note?: string, thumbnailDataUrl?: string) => void;
  applyStreamerStep: (stepIndex: 0 | 1 | 2) => void;
  clearStreamerSteps: () => void;

  // Diagnostics, Packs, AI, Rationale
  setDiagnosticResult: (result: DiagnosticRunResult | null) => void;
  setDiagnosticLoading: (loading: boolean) => void;
  setSelectedPinIssueId: (issueId: string | null) => void;
  setActiveStylePack: (packId: string, applyPresetTint?: boolean) => void;
  setActiveCasePack: (packId: string | null) => void;
  setActiveFactionPack: (packId: string | null) => void;
  upsertCustomPack: (pack: StyleRulePack | DiagnosticCasePack | FactionBiomePack) => void;
  setPackStudioDraft: (draft: Partial<StyleRulePack> | null) => void;
  setByoAiConfig: (patch: Partial<ByoAiConfig>) => void;
  setAiCritique: (critique: AiCritiqueResult | null) => void;
  setAiCritiqueLoading: (loading: boolean) => void;
  showRationale: (msg: string) => void;
  clearRationale: () => void;
  setColorProfileWarning: (warning: string | null) => void;

  // Computed Helper
  getRenderParams: (timeSec?: number) => RenderParams;
}

let idCounter = 1;
function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${idCounter++}`;
}

export const useStudioStore = create<StudioState>()(
  subscribeWithSelector((set, get) => ({
    projectId: 'default-project',
    projectName: 'Untitled Triage',
    activeLab: 'character',
    disclosureTier: 'L1',
    canvasMatte: '#3A3A3A',
    locale: 'en',

    mainImage: null,
    backgroundImage: null,
    maskAtlas: null,
    maskVersion: 0,
    maskRegions: [],
    activeMaskRegionId: null,
    activeMaskTool: 'none',
    brushRadiusPx: 18,
    brushHardness: 0.7,
    wandTolerance: 0.075,

    spriteTransform: { offsetX: 0, offsetY: 0, scale: 1 },
    liveSilhouette: null,
    haloPoints: [],
    subViewImage: null,
    subViewPalette: [],

    grading: createDefaultGradingSnapshot(),
    historyPast: [],
    historyFuture: [],

    variants: [],
    activeVariantId: null,
    compareVariantIds: [],
    matrixCompareOpen: false,

    activeMoodKeyId: null,
    moodKeyIntensity: 1,

    tournament: null,

    overlayMode: 'normal',
    squintEnabled: false,
    cvdMode: 'none',
    splitMode: 'off',
    splitRatio: 0.5,
    flashOriginal: false,
    streamerMode: false,
    streamerSteps: [null, null, null],
    activeStreamerStep: null,

    diagnosticResult: null,
    diagnosticLoading: false,
    selectedPinIssueId: null,
    activeStylePackId: 'ghibli-daylight',
    activeCasePackId: null,
    activeFactionPackId: null,
    customPacks: [],
    packStudioDraft: null,

    byoAiConfig: { ...DEFAULT_BYO_AI_CONFIG },
    aiCritique: null,
    aiCritiqueLoading: false,

    rationaleText: null,
    rationaleSeq: 0,
    colorProfileWarning: null,
    demoCaseRequestSeq: 0,

    // --- Shell Actions ---
    setActiveLab: (lab) => set({ activeLab: lab }),
    setDisclosureTier: (tier) => set({ disclosureTier: tier }),
    setCanvasMatte: (matte) => set({ canvasMatte: matte }),
    toggleCanvasMatte: () =>
      set((s) => ({ canvasMatte: s.canvasMatte === '#3A3A3A' ? '#808080' : '#3A3A3A' })),
    setLocale: (locale) =>
      set((s) => ({
        locale,
        byoAiConfig: { ...s.byoAiConfig, locale },
      })),
    setProjectMeta: (id, name) => set({ projectId: id, projectName: name }),

    // --- Images & Masks ---
    setMainImage: (img, label) =>
      set((s) => ({
        mainImage: img,
        projectName: label ?? s.projectName,
        activeCasePackId: null,
        demoCaseRequestSeq: s.demoCaseRequestSeq + 1,
        colorProfileWarning: null,
        diagnosticResult: null,
        selectedPinIssueId: null,
      })),
    setBackgroundImage: (img) => set({ backgroundImage: img, liveSilhouette: null, haloPoints: [] }),
    setMaskAtlas: (atlas, regions) =>
      set((s) => ({
        maskAtlas: atlas,
        maskRegions: regions ?? (atlas ? s.maskRegions : []),
        maskVersion: s.maskVersion + 1,
      })),
    bumpMaskVersion: () => set((s) => ({ maskVersion: s.maskVersion + 1 })),
    setActiveMaskRegionId: (id) => set({ activeMaskRegionId: id }),
    setActiveMaskTool: (tool) => set({ activeMaskTool: tool }),
    setBrushSettings: (radiusPx, hardness) =>
      set((s) => ({
        brushRadiusPx: Math.max(2, Math.min(200, radiusPx)),
        brushHardness: hardness !== undefined ? Math.max(0, Math.min(1, hardness)) : s.brushHardness,
      })),
    setWandTolerance: (tol) => set({ wandTolerance: Math.max(0.01, Math.min(0.4, tol)) }),

    loadDemoCase: (caseId) => {
      const assets = generateDemoCase(caseId);
      const mainImage: ImageBuffer = {
        data: assets.foreground.rgba,
        width: assets.foreground.width,
        height: assets.foreground.height,
      };
      const backgroundImage: ImageBuffer | null = assets.background
        ? {
            data: assets.background.rgba,
            width: assets.background.width,
            height: assets.background.height,
          }
        : null;
      const spriteTransform: SpriteTransform = assets.defaultPlacement
        ? {
            offsetX: assets.defaultPlacement.offsetX,
            offsetY: assets.defaultPlacement.offsetY,
            scale: assets.defaultPlacement.scale ?? 1,
          }
        : { offsetX: 0, offsetY: 0, scale: 1 };

      set((s) => ({
        activeLab: assets.mode,
        projectName: assets.name,
        activeCasePackId: assets.id,
        demoCaseRequestSeq: s.demoCaseRequestSeq + 1,
        colorProfileWarning: null,
        activeStylePackId: assets.stylePackId,
        mainImage,
        backgroundImage,
        spriteTransform,
        maskAtlas: null,
        maskRegions: [],
        grading: createDefaultGradingSnapshot(),
        historyPast: [],
        historyFuture: [],
        activeMoodKeyId: null,
        overlayMode: 'normal',
        squintEnabled: false,
        cvdMode: 'none',
        diagnosticResult: null,
        liveSilhouette: null,
        haloPoints: [],
        selectedPinIssueId: null,
      }));
    },

    applyDemoCaseArtwork: (caseId, requestSeq, mainImage, backgroundImage, spriteTransform) =>
      set((s) => {
        if (s.activeCasePackId !== caseId || s.demoCaseRequestSeq !== requestSeq) {
          return s;
        }
        return {
          mainImage,
          backgroundImage: backgroundImage !== undefined ? backgroundImage : s.backgroundImage,
          spriteTransform: spriteTransform ?? s.spriteTransform,
          diagnosticResult: null,
          liveSilhouette: null,
          haloPoints: [],
          selectedPinIssueId: null,
        };
      }),

    // --- Dual-Layer Sprite & Sub-View ---
    setSpriteTransform: (patch) =>
      set((s) => ({
        spriteTransform: {
          offsetX: patch.offsetX ?? s.spriteTransform.offsetX,
          offsetY: patch.offsetY ?? s.spriteTransform.offsetY,
          scale: Math.max(0.1, Math.min(8, patch.scale ?? s.spriteTransform.scale)),
        },
      })),
    resetSpriteTransform: () =>
      set({ spriteTransform: { offsetX: 0, offsetY: 0, scale: 1 } }),
    setLiveSilhouette: (evalResult) =>
      set({
        liveSilhouette: evalResult,
        haloPoints: evalResult ? riskPointsToHaloPoints(evalResult.riskPoints) : [],
      }),
    setSubViewImage: (img) =>
      set({
        subViewImage: img,
        subViewPalette: img ? extractSubViewPalette(img) : [],
      }),

    // --- Grading & 20-step Undo/Redo ---
    pushHistoryCheckpoint: () =>
      set((s) => ({
        historyPast: pushUndoStack(s.historyPast, s.grading),
        historyFuture: [],
      })),

    setGlobalGrade: (patch, recordHistory = true) =>
      set((s) => ({
        historyPast: recordHistory ? pushUndoStack(s.historyPast, s.grading) : s.historyPast,
        historyFuture: recordHistory ? [] : s.historyFuture,
        grading: {
          ...s.grading,
          global: { ...s.grading.global, ...patch },
        },
      })),

    setSoftSelection: (patch, recordHistory = true) =>
      set((s) => ({
        historyPast: recordHistory ? pushUndoStack(s.historyPast, s.grading) : s.historyPast,
        historyFuture: recordHistory ? [] : s.historyFuture,
        grading: {
          ...s.grading,
          softSelection: {
            ...s.grading.softSelection,
            ...patch,
            color: patch.color ? { ...patch.color } : s.grading.softSelection.color,
            radius: patch.radius ? { ...patch.radius } : s.grading.softSelection.radius,
          },
        },
      })),

    setRegionGrade: (regionId, patch, recordHistory = true) =>
      set((s) => {
        const existing: RegionGradeParams = s.grading.regions[regionId] ?? {
          ...DEFAULT_GRADE_PARAMS,
          locked: false,
          enabled: true,
        };
        return {
          historyPast: recordHistory ? pushUndoStack(s.historyPast, s.grading) : s.historyPast,
          historyFuture: recordHistory ? [] : s.historyFuture,
          grading: {
            ...s.grading,
            regions: {
              ...s.grading.regions,
              [regionId]: { ...existing, ...patch },
            },
          },
        };
      }),

    toggleRegionLock: (regionId) =>
      set((s) => {
        const existing: RegionGradeParams = s.grading.regions[regionId] ?? {
          ...DEFAULT_GRADE_PARAMS,
          locked: false,
          enabled: true,
        };
        const nextLocked = !existing.locked;
        return {
          historyPast: pushUndoStack(s.historyPast, s.grading),
          historyFuture: [],
          maskRegions: s.maskRegions.map((r) =>
            r.id === regionId ? { ...r, locked: nextLocked } : r,
          ),
          grading: {
            ...s.grading,
            regions: {
              ...s.grading.regions,
              [regionId]: { ...existing, locked: nextLocked },
            },
          },
        };
      }),

    setThreeWayLighting: (patch, recordHistory = true) =>
      set((s) => ({
        historyPast: recordHistory ? pushUndoStack(s.historyPast, s.grading) : s.historyPast,
        historyFuture: recordHistory ? [] : s.historyFuture,
        grading: {
          ...s.grading,
          threeWay: {
            ...s.grading.threeWay,
            ...patch,
            shadowTint: patch.shadowTint ? { ...patch.shadowTint } : s.grading.threeWay.shadowTint,
            midTint: patch.midTint ? { ...patch.midTint } : s.grading.threeWay.midTint,
            highlightTint: patch.highlightTint
              ? { ...patch.highlightTint }
              : s.grading.threeWay.highlightTint,
          },
        },
      })),

    setGamutMask: (patch, recordHistory = true) =>
      set((s) => ({
        historyPast: recordHistory ? pushUndoStack(s.historyPast, s.grading) : s.historyPast,
        historyFuture: recordHistory ? [] : s.historyFuture,
        grading: {
          ...s.grading,
          gamutMask: {
            ...s.grading.gamutMask,
            ...patch,
            polygon: patch.polygon
              ? patch.polygon.map((p) => ({ a: p.a, b: p.b }))
              : s.grading.gamutMask.polygon,
          },
        },
      })),

    resetGrading: () =>
      set((s) => ({
        historyPast: pushUndoStack(s.historyPast, s.grading),
        historyFuture: [],
        grading: createDefaultGradingSnapshot(),
        activeMoodKeyId: null,
      })),

    undo: () => {
      const s = get();
      if (s.historyPast.length === 0) return false;
      const previous = s.historyPast[s.historyPast.length - 1];
      const nextPast = s.historyPast.slice(0, -1);
      const nextFuture = [cloneGrading(s.grading), ...s.historyFuture].slice(0, MAX_UNDO_STEPS);
      set({
        grading: cloneGrading(previous),
        historyPast: nextPast,
        historyFuture: nextFuture,
      });
      return true;
    },

    redo: () => {
      const s = get();
      if (s.historyFuture.length === 0) return false;
      const nextState = s.historyFuture[0];
      const nextFuture = s.historyFuture.slice(1);
      const nextPast = pushUndoStack(s.historyPast, s.grading);
      set({
        grading: cloneGrading(nextState),
        historyPast: nextPast,
        historyFuture: nextFuture,
      });
      return true;
    },

    // --- Character Lab A-H Variants ---
    createVariant: (label, thumbnailDataUrl) => {
      const s = get();
      if (s.variants.length >= VARIANT_SLOTS.length) return null;
      const usedSlots = new Set(s.variants.map((v) => v.slot));
      const freeSlot = VARIANT_SLOTS.find((slot) => !usedSlots.has(slot));
      if (!freeSlot) return null;

      const variant: CharacterVariant = {
        id: makeId(`var-${freeSlot.toLowerCase()}`),
        slot: freeSlot,
        label: label || `Variant ${freeSlot}`,
        createdAt: new Date().toISOString(),
        grading: cloneGrading(s.grading),
        thumbnailDataUrl,
        score: s.diagnosticResult?.report.summary.overallScore,
      };
      set({
        variants: [...s.variants, variant],
        activeVariantId: variant.id,
      });
      return variant;
    },

    forkVariant: (sourceId, label) => {
      const s = get();
      const source = s.variants.find((v) => v.id === sourceId);
      if (!source || s.variants.length >= VARIANT_SLOTS.length) return null;
      const usedSlots = new Set(s.variants.map((v) => v.slot));
      const freeSlot = VARIANT_SLOTS.find((slot) => !usedSlots.has(slot));
      if (!freeSlot) return null;

      const forked: CharacterVariant = {
        id: makeId(`var-${freeSlot.toLowerCase()}`),
        slot: freeSlot,
        label: label || `${source.label} (Fork ${freeSlot})`,
        createdAt: new Date().toISOString(),
        grading: cloneGrading(source.grading),
        thumbnailDataUrl: source.thumbnailDataUrl,
        score: source.score,
      };
      set({
        variants: [...s.variants, forked],
        activeVariantId: forked.id,
        grading: cloneGrading(forked.grading),
        historyPast: pushUndoStack(s.historyPast, s.grading),
        historyFuture: [],
      });
      return forked;
    },

    duplicateVariant: (sourceId) => get().forkVariant(sourceId),

    selectVariant: (id) => {
      const s = get();
      const target = s.variants.find((v) => v.id === id);
      if (!target) return;
      set({
        activeVariantId: id,
        grading: cloneGrading(target.grading),
        historyPast: pushUndoStack(s.historyPast, s.grading),
        historyFuture: [],
      });
    },

    updateVariantMeta: (id, patch) =>
      set((s) => ({
        variants: s.variants.map((v) => (v.id === id ? { ...v, ...patch } : v)),
      })),

    deleteVariant: (id) =>
      set((s) => ({
        variants: s.variants.filter((v) => v.id !== id),
        activeVariantId: s.activeVariantId === id ? null : s.activeVariantId,
        compareVariantIds: s.compareVariantIds.filter((cid) => cid !== id),
      })),

    toggleCompareVariant: (id) =>
      set((s) => {
        const exists = s.compareVariantIds.includes(id);
        return {
          compareVariantIds: exists
            ? s.compareVariantIds.filter((cid) => cid !== id)
            : [...s.compareVariantIds, id].slice(0, 8),
        };
      }),

    setMatrixCompareOpen: (open) => set({ matrixCompareOpen: open }),

    // --- Game Art 6 Mood Keys ---
    applyMoodKey: (id, intensity = 1) => {
      const s = get();
      const clampedIntensity = Math.max(0, Math.min(1, intensity));
      if (!id) {
        set({
          activeMoodKeyId: null,
          moodKeyIntensity: 0,
          historyPast: pushUndoStack(s.historyPast, s.grading),
          historyFuture: [],
          grading: {
            ...s.grading,
            global: {
              ...s.grading.global,
              deltaL: 0,
              deltaC: 0,
              contrast: 0,
            },
            threeWay: { ...DEFAULT_THREE_WAY_LIGHTING },
          },
        });
        return;
      }
      const preset = getMoodKeyPreset(id);
      if (!preset) return;
      const mapped = moodKeyToRenderGrading(preset);
      set({
        activeMoodKeyId: id,
        moodKeyIntensity: clampedIntensity,
        historyPast: pushUndoStack(s.historyPast, s.grading),
        historyFuture: [],
        grading: {
          ...s.grading,
          global: {
            ...s.grading.global,
            deltaL: mapped.globalDelta.deltaL * clampedIntensity,
            deltaC: mapped.globalDelta.deltaC * clampedIntensity,
            contrast: mapped.globalDelta.contrast * clampedIntensity,
          },
          threeWay: {
            ...mapped.threeWay,
            strength: clampedIntensity,
          },
        },
      });
    },

    // --- Blind Tournament ---
    startBlindTournament: (entries, seed) =>
      set({ tournament: createBlindTournament(entries, seed) }),
    voteBlindTournament: (matchId, winnerBlindId) =>
      set((s) => ({
        tournament: s.tournament
          ? recordTournamentVote(s.tournament, matchId, winnerBlindId)
          : null,
      })),
    closeBlindTournament: () => set({ tournament: null }),

    // --- Overlays, Proofing, Wiper, Streamer Mode ---
    setOverlayMode: (mode) => set({ overlayMode: mode }),
    setSquintEnabled: (enabled) => set({ squintEnabled: enabled }),
    toggleSquint: () => set((s) => ({ squintEnabled: !s.squintEnabled })),
    setCvdMode: (mode) => set({ cvdMode: mode }),
    setSplitMode: (mode) => set({ splitMode: mode }),
    setSplitRatio: (ratio) => set({ splitRatio: Math.max(0, Math.min(1, ratio)) }),
    setFlashOriginal: (flash) => set({ flashOriginal: flash }),
    setStreamerMode: (enabled) => set({ streamerMode: enabled }),

    captureStreamerStep: (stepIndex, label, note, thumbnailDataUrl) =>
      set((s) => {
        const nextSteps: [
          StreamerStepSnapshot | null,
          StreamerStepSnapshot | null,
          StreamerStepSnapshot | null,
        ] = [...s.streamerSteps];
        nextSteps[stepIndex] = {
          stepIndex,
          label,
          note,
          grading: cloneGrading(s.grading),
          overlayMode: s.overlayMode,
          thumbnailDataUrl,
          capturedAt: new Date().toISOString(),
        };
        return { streamerSteps: nextSteps, activeStreamerStep: stepIndex };
      }),

    applyStreamerStep: (stepIndex) => {
      const s = get();
      const snap = s.streamerSteps[stepIndex];
      if (!snap) return;
      set({
        activeStreamerStep: stepIndex,
        overlayMode: snap.overlayMode,
        grading: cloneGrading(snap.grading),
        historyPast: pushUndoStack(s.historyPast, s.grading),
        historyFuture: [],
      });
    },

    clearStreamerSteps: () =>
      set({ streamerSteps: [null, null, null], activeStreamerStep: null }),

    // --- Diagnostics, Packs, BYO AI, Rationale Pill ---
    setDiagnosticResult: (result) =>
      set((s) => ({
        diagnosticResult: result,
        haloPoints: result?.overlays.silhouetteRiskPoints
          ? riskPointsToHaloPoints(result.overlays.silhouetteRiskPoints)
          : s.haloPoints,
      })),
    setDiagnosticLoading: (loading) => set({ diagnosticLoading: loading }),
    setSelectedPinIssueId: (issueId) => set({ selectedPinIssueId: issueId }),

    setActiveStylePack: (packId, applyPresetTint = false) => {
      const s = get();
      const customStyles = s.customPacks.filter((p): p is StyleRulePack => p.kind === 'style');
      const pack = getStylePackById(packId, customStyles);
      if (!pack) {
        set({ activeStylePackId: packId });
        return;
      }
      if (!applyPresetTint) {
        set({ activeStylePackId: packId });
        return;
      }
      const tint = stylePackToThreeWayLighting(pack);
      const poly = pack.presets.gamutMask.polygon ?? [];
      set({
        activeStylePackId: packId,
        historyPast: pushUndoStack(s.historyPast, s.grading),
        historyFuture: [],
        grading: {
          ...s.grading,
          threeWay: tint,
          gamutMask:
            poly.length >= 3
              ? { ...s.grading.gamutMask, polygon: poly.map((p) => ({ a: p.a, b: p.b })) }
              : s.grading.gamutMask,
        },
      });
    },

    setActiveCasePack: (packId) => set({ activeCasePackId: packId }),
    setActiveFactionPack: (packId) => set({ activeFactionPackId: packId }),
    upsertCustomPack: (pack) =>
      set((s) => ({
        customPacks: [...s.customPacks.filter((p) => p.id !== pack.id), pack],
      })),
    setPackStudioDraft: (draft) => set({ packStudioDraft: draft }),

    setByoAiConfig: (patch) =>
      set((s) => ({
        byoAiConfig: { ...s.byoAiConfig, ...patch, sanitizedJsonOnly: true },
      })),
    setAiCritique: (critique) => set({ aiCritique: critique }),
    setAiCritiqueLoading: (loading) => set({ aiCritiqueLoading: loading }),

    showRationale: (msg) =>
      set((s) => ({ rationaleText: msg, rationaleSeq: s.rationaleSeq + 1 })),
    clearRationale: () => set({ rationaleText: null }),
    setColorProfileWarning: (warning) => set({ colorProfileWarning: warning }),

    getRenderParams: (timeSec = 0) => {
      const s = get();
      const thresholds = s.diagnosticResult?.report.metrics.value.thresholds ?? [0.33, 0.66];
      return {
        global: s.grading.global,
        softSelection: s.grading.softSelection,
        regions: s.grading.regions,
        threeWay: s.grading.threeWay,
        gamutMask: s.grading.gamutMask,
        overlayMode: s.overlayMode,
        squintEnabled: s.squintEnabled,
        valueThresholds: [thresholds[0], thresholds[1]],
        cvdMode: s.cvdMode,
        splitMode: s.splitMode,
        splitRatio: s.splitRatio,
        flashOriginal: s.flashOriginal,
        matteHex: s.canvasMatte,
        spriteTransform: s.spriteTransform,
        haloPoints: s.haloPoints,
        timeSec,
      };
    },
  })),
);
