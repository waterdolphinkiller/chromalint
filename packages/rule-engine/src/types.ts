import type {
  Point2D,
  SilhouetteRiskPoint,
  SpritePlacement,
} from '@chromalint/color-core';
import type {
  AnalysisMode,
  DiagnosticIssue,
  DiagnosticReport,
  FlawType,
  StyleRulePack,
} from '@chromalint/pack-schema';

/** Raw RGBA image buffer accepted by ChromaLint diagnostic engines (DOM-free). */
export interface DiagnosticImageBuffer {
  rgba: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** Input payload for running Character or Game Art diagnostics. */
export interface DiagnosticInput {
  /** Target analysis mode. Defaults to `'game'` if `background` is present, otherwise `'character'`. */
  mode?: AnalysisMode;
  /** Primary artwork or foreground sprite RGBA buffer. */
  rgba: Uint8ClampedArray | Uint8Array;
  /** Primary image width in pixels. */
  width: number;
  /** Primary image height in pixels. */
  height: number;
  /** Sanitized display label for the report (never include absolute local paths). */
  label?: string;
  /** Optional background scene buffer for Game Art dual-layer silhouette readability checks. */
  background?: DiagnosticImageBuffer;
  /** Optional placement of foreground sprite over `background` (defaults to centered). */
  placement?: SpritePlacement;
  /** Optional style reference pack defining objective optical target ranges. */
  stylePack?: StyleRulePack;
  /** Optional explicit binary foreground mask (`non-zero = foreground`) matching primary image size. */
  mask?: Uint8Array;
  /** Optional explicit region ID mask (`> 0 = region ID`) for per-region shadow hue-shift analysis. */
  regionMask?: Int32Array;
  /** Minimum normalized alpha `[0, 1]` for valid pixel inclusion (default `0.5`). */
  alphaThreshold?: number;
  /** Deterministic PRNG seed for clustering reproducibility. */
  seed?: number;
}

/** Interactive remediation prescription mapping a diagnostic finding to a workbench control. */
export interface FixPrescription {
  /** ID of the corresponding `DiagnosticIssue` in `DiagnosticReport.issues`. */
  issueId: string;
  /** Logical workbench slider / control path (e.g. `threeWayTint.shadow`, `region.collar.lightnessOffset`). */
  targetSlider: string;
  /** Suggested numeric adjustment delta in the slider's native unit. */
  recommendedDelta: number;
  /** Concise action label for one-click preview / coaching pills. */
  label: string;
  /** Objective optical explanation of why this adjustment reduces deviation from the style reference. */
  rationale: string;
}

/** Spatial maps and geometry retained in memory for UI overlays (never serialized into reports). */
export interface DiagnosticOverlays {
  /** Width of primary analysis track (<= 1024px). */
  width: number;
  /** Height of primary analysis track (<= 1024px). */
  height: number;
  /** 3-level Multi-Otsu value map (`0=dark, 1=mid, 2=light, 255=transparent`). */
  valueMap3: Uint8Array;
  /** 5-level value map (`0..4`, `255=transparent`). */
  valueMap5: Uint8Array;
  /** Equal-luminance contour merge response map in `[0, 1]`. */
  mergeMap: Float32Array;
  /** Multi-scale chroma saliency map in `[0, 1]`. */
  saliencyMap: Float32Array;
  /** Width of secondary analysis track (<= 512px). */
  secondaryWidth: number;
  /** Height of secondary analysis track (<= 512px). */
  secondaryHeight: number;
  /** Binary muddy-shadow pixel mask at secondary track resolution. */
  muddyMap: Uint8Array;
  /** Binary gamut-harmony outlier mask at secondary track resolution. */
  outlierMask: Uint8Array;
  /** Normalized 72x24 polar gamut density grid. */
  gamutDensityGrid: Float32Array;
  /** Top-95% OKLab (a, b) convex hull vertices. */
  gamutHull: Point2D[];
  /** Reference sRGB OKLab (a, b) boundary hull. */
  srgbMaxHull: Point2D[];
  /** Per-segment Game Art silhouette halo risk points when dual-layer check runs. */
  silhouetteRiskPoints?: SilhouetteRiskPoint[];
}

/** Complete output from an `IDiagnosticEngine` run. */
export interface DiagnosticRunResult {
  /** Strictly schema-valid sanitized JSON report (`containsRawPixels: false`). */
  report: DiagnosticReport;
  /** Actionable non-destructive fix prescriptions aligned to report issues. */
  prescriptions: FixPrescription[];
  /** In-memory spatial overlay buffers for interactive canvas rendering. */
  overlays: DiagnosticOverlays;
}

/** Contract implemented by both the Character Color Engine and Game Art Readability Engine. */
export interface IDiagnosticEngine {
  readonly mode: AnalysisMode;
  analyze(input: DiagnosticInput): DiagnosticRunResult;
}

/** Fast-path live drag inspection output for Game Art Lab (`< 8ms` target). */
export interface LiveSilhouetteEvaluation {
  metrics: {
    deltaLSilhouette: number;
    meltPerimeterRatio: number;
    minCvdDeltaE: number;
    worstCvdMode: 'protanopia' | 'deuteranopia' | 'tritanopia';
    meanLIn: number;
    meanLOut: number;
  };
  riskPoints: SilhouetteRiskPoint[];
  status: 'clear' | 'warning' | 'melting';
  issues: DiagnosticIssue[];
  prescriptions: FixPrescription[];
  elapsedMs: number;
}

/** Identifier for the 6 built-in Game Art atmospheric Mood Keys. */
export type MoodKeyId =
  | 'morning-cool'
  | 'noon-hard'
  | 'dusk-warm-gold'
  | 'rainy-neon'
  | 'snow-diffuse'
  | 'eerie-blood-moon';

/** OKLab additive tint vector applied to a tonal band (shadow / midtone / highlight). */
export interface OklabTintVector {
  dL: number;
  da: number;
  db: number;
}

/** Deterministic 3-Way OKLab Game Art Mood Key preset shared by preview and 3D LUT export. */
export interface MoodKeyPreset {
  id: MoodKeyId;
  name: string;
  description: string;
  i18n: {
    en: { name: string; description: string };
    'zh-CN': { name: string; description: string };
    ja: { name: string; description: string };
  };
  /** 3-way OKLab tonal band tint vectors. */
  shadowTint: OklabTintVector;
  midtoneTint: OklabTintVector;
  highlightTint: OklabTintVector;
  /** Global OKLab lightness offset (exposure). */
  exposure: number;
  /** Lightness contrast slope around midtone pivot (`1.0` = neutral). */
  contrast: number;
  /** Global chroma multiplier (`1.0` = neutral). */
  chromaScale: number;
  /** Shadow band pivot lightness in `[0, 1]`. */
  shadowPivot: number;
  /** Highlight band pivot lightness in `[0, 1]`. */
  highlightPivot: number;
  /** Representative [shadow, midtone, highlight] hex preview swatches. */
  previewHex: [string, string, string];
}

/** Identifier for the 4 built-in procedural 10-second triage demo cases. */
export type DemoCaseId =
  | 'case-merged-hair-collar'
  | 'case-neon-accessory-hijack'
  | 'case-muddy-greyscale-shadow'
  | 'case-sprite-background-melt';

/** Generated procedural RGBA assets for a built-in triage demo case. */
export interface DemoCaseAssets {
  id: DemoCaseId;
  name: string;
  description: string;
  mode: AnalysisMode;
  stylePackId: string;
  expectedFlaws: FlawType[];
  foreground: {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  };
  background?: {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  };
  defaultPlacement?: SpritePlacement;
  uiOverlay?: {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
    placement: SpritePlacement;
  };
}
