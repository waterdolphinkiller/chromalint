import { z } from "zod";
import {
  AnalysisModeSchema,
  FlawTypeSchema,
  HarmonyTypeSchema,
  HexColorSchema,
  NormalizedPinSchema,
  OklchColorSchema,
  PackIdSchema,
  SemverSchema,
  SeveritySchema,
  UnitIntervalSchema,
} from "./primitives.js";

/** Anonymized metadata about the analyzed source image (no raw pixels or local FS paths). */
export const SanitizedSourceInfoSchema = z
  .object({
    label: z.string().min(1).max(120),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    analysisWidth: z.number().int().positive(),
    analysisHeight: z.number().int().positive(),
    hasBackgroundLayer: z.boolean(),
    hasMaskAtlas: z.boolean(),
  })
  .strict();

export type SanitizedSourceInfo = z.infer<typeof SanitizedSourceInfoSchema>;

/** High-level pass/fail and score summary of a diagnostic run. */
export const DiagnosticSummarySchema = z
  .object({
    overallScore: z.number().min(0).max(100),
    grade: z.enum(["S", "A", "B", "C", "D", "F"]),
    passed: z.boolean(),
    errorCount: z.number().int().min(0),
    warningCount: z.number().int().min(0),
    infoCount: z.number().int().min(0),
  })
  .strict();

export type DiagnosticSummary = z.infer<typeof DiagnosticSummarySchema>;

/** Aggregated numerical metrics emitted by @chromalint/color-core & @chromalint/rule-engine. */
export const DiagnosticMetricsSchema = z
  .object({
    value: z
      .object({
        eta: UnitIntervalSchema,
        thresholds: z.tuple([UnitIntervalSchema, UnitIntervalSchema]),
        bandAreas: z.tuple([UnitIntervalSchema, UnitIntervalSchema, UnitIntervalSchema]),
        contourMergeRatio: UnitIntervalSchema,
      })
      .strict(),
    saliency: z
      .object({
        fci: UnitIntervalSchema,
        highChromaRatio: UnitIntervalSchema,
        focalHotspotCount: z.number().int().min(0),
      })
      .strict(),
    balance: z
      .object({
        ratios: z.tuple([UnitIntervalSchema, UnitIntervalSchema, UnitIntervalSchema]),
        deviation603010: UnitIntervalSchema,
        dominanceGap: UnitIntervalSchema,
        clusterCount: z.number().int().min(0),
      })
      .strict(),
    shadows: z
      .object({
        avgHueShiftDegPerL: z.number().min(0),
        chromaDropRatio: UnitIntervalSchema,
        muddyRatio: UnitIntervalSchema,
        lightingCoherence: UnitIntervalSchema.optional(),
      })
      .strict(),
    gamut: z
      .object({
        gamutAreaRatio: UnitIntervalSchema,
        bestHarmony: HarmonyTypeSchema,
        primaryHueDeg: z.number().min(0).lt(360),
        harmonyFitScore: UnitIntervalSchema,
        outlierRatio: UnitIntervalSchema,
      })
      .strict(),
    silhouette: z
      .object({
        deltaLSilhouette: UnitIntervalSchema,
        meltPerimeterRatio: UnitIntervalSchema,
        minCvdDeltaE: UnitIntervalSchema,
      })
      .strict()
      .optional(),
  })
  .strict();

export type DiagnosticMetrics = z.infer<typeof DiagnosticMetricsSchema>;

/** Single actionable diagnostic finding with normalized pins for overlay rendering. */
export const DiagnosticIssueSchema = z
  .object({
    id: z.string().min(1).max(80),
    ruleId: z.string().min(1).max(80),
    flawType: FlawTypeSchema,
    severity: SeveritySchema,
    title: z.string().min(2).max(140),
    message: z.string().min(5).max(500),
    suggestion: z.string().min(5).max(500),
    metricValue: z.number(),
    threshold: z.number(),
    pins: z.array(NormalizedPinSchema).max(32),
    regionLabel: z.string().min(1).max(80).optional(),
  })
  .strict();

export type DiagnosticIssue = z.infer<typeof DiagnosticIssueSchema>;

/** Sanitized dominant swatch entry for CLI tables and BYO AI coaching context. */
export const ReportPaletteSwatchSchema = z
  .object({
    hex: HexColorSchema,
    oklch: OklchColorSchema,
    areaRatio: UnitIntervalSchema,
    role: z.enum(["dominant", "secondary", "accent", "other"]).optional(),
  })
  .strict();

export type ReportPaletteSwatch = z.infer<typeof ReportPaletteSwatchSchema>;

/**
 * Sanitized Diagnostic Report Schema.
 * Compatible with headless CLI output and BYO AI `sanitized-json-only` privacy mode
 * (explicitly forbids raw pixel payloads via `containsRawPixels: false`).
 */
export const DiagnosticReportSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    generatedAt: z.string().datetime(),
    toolVersion: SemverSchema,
    privacyMode: z.literal("sanitized-json-only"),
    containsRawPixels: z.literal(false),
    mode: AnalysisModeSchema,
    stylePackId: PackIdSchema,
    source: SanitizedSourceInfoSchema,
    summary: DiagnosticSummarySchema,
    metrics: DiagnosticMetricsSchema,
    issues: z.array(DiagnosticIssueSchema),
    palette: z.array(ReportPaletteSwatchSchema).max(32),
    timingsMs: z
      .object({
        total: z.number().min(0),
        analysis: z.number().min(0).optional(),
        rules: z.number().min(0).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type DiagnosticReport = z.infer<typeof DiagnosticReportSchema>;
