import { z } from "zod";

/** Kebab-case identifier for packs, rules, factions, and regions. */
export const PackIdSchema = z
  .string()
  .min(2)
  .max(80)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Must be lowercase kebab-case (a-z, 0-9, single hyphens)"
  );

/** Semantic version string (MAJOR.MINOR.PATCH with optional prerelease). */
export const SemverSchema = z
  .string()
  .regex(
    /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/,
    "Must be a valid semantic version (e.g. 1.0.0)"
  );

/** 6-digit sRGB hex color string (e.g. #2E5A88). */
export const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Must be a 6-digit hex color like #2E5A88");

/** OKLCH perceptual color coordinates (L in [0,1], C in [0,0.5], h in [0,360)). */
export const OklchColorSchema = z
  .object({
    L: z.number().min(0).max(1),
    C: z.number().min(0).max(0.5),
    h: z.number().min(0).lt(360),
  })
  .strict();

export type OklchColor = z.infer<typeof OklchColorSchema>;

/** OKLab 2D chromaticity vertex on the (a, b) plane. */
export const GamutVertexSchema = z
  .object({
    a: z.number().min(-0.5).max(0.5),
    b: z.number().min(-0.5).max(0.5),
  })
  .strict();

export type GamutVertex = z.infer<typeof GamutVertexSchema>;

/** Unit interval [0, 1]. */
export const UnitIntervalSchema = z.number().min(0).max(1);

/** Ordered [min, max] range within [0, 1]. */
export const UnitRangeSchema = z
  .tuple([UnitIntervalSchema, UnitIntervalSchema])
  .refine(([min, max]) => min <= max, {
    message: "Range minimum must be less than or equal to maximum",
  });

export type UnitRange = z.infer<typeof UnitRangeSchema>;

/** Normalized 2D diagnostic pin coordinate in [0, 1] x [0, 1]. */
export const NormalizedPinSchema = z
  .object({
    x: UnitIntervalSchema,
    y: UnitIntervalSchema,
    radius: UnitIntervalSchema.optional(),
    label: z.string().min(1).max(80).optional(),
  })
  .strict();

export type NormalizedPin = z.infer<typeof NormalizedPinSchema>;

/** Attribution metadata for community packs (CC-BY-4.0). */
export const PackAuthorSchema = z
  .object({
    name: z.string().min(1).max(100),
    handle: z
      .string()
      .min(2)
      .max(60)
      .regex(/^@?[a-zA-Z0-9._-]+$/, "Handle must contain valid identifier characters"),
    url: z.string().url().optional(),
  })
  .strict();

export type PackAuthor = z.infer<typeof PackAuthorSchema>;

/** Localized display name and description entry. */
export const LocalizedTextSchema = z
  .object({
    name: z.string().min(1).max(120),
    description: z.string().min(1).max(600),
  })
  .strict();

export type LocalizedText = z.infer<typeof LocalizedTextSchema>;

/** Map of BCP-47 locale keys (e.g. "en", "zh-CN", "ja") to localized text. */
export const I18nMapSchema = z
  .record(
    z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/, "Invalid locale tag"),
    LocalizedTextSchema
  )
  .refine((map) => Object.keys(map).length > 0, {
    message: "i18n map must contain at least one locale entry",
  });

export type I18nMap = z.infer<typeof I18nMapSchema>;

/** Content license identifier required for all community registry packs. */
export const ContentLicenseSchema = z.literal("CC-BY-4.0");

/** Target art workflow mode supported by a pack. */
export const PackModeSchema = z.enum(["character", "game", "both"]);
export type PackMode = z.infer<typeof PackModeSchema>;

/** Active analysis mode for runtime diagnostics and snapshots. */
export const AnalysisModeSchema = z.enum(["character", "game"]);
export type AnalysisMode = z.infer<typeof AnalysisModeSchema>;

/** Supported color harmony archetypes. */
export const HarmonyTypeSchema = z.enum([
  "monochromatic",
  "analogous",
  "complementary",
  "split-complementary",
  "triadic",
  "any",
]);
export type HarmonyType = z.infer<typeof HarmonyTypeSchema>;

/** Canonical diagnostic flaw categories shared across rules, cases, and UI pins. */
export const FlawTypeSchema = z.enum([
  "contour-merge",
  "value-flatness",
  "chroma-hijack",
  "focus-competition",
  "balance-603010",
  "shadow-dead-black",
  "shadow-muddy",
  "gamut-outlier",
  "silhouette-melt",
  "cvd-collision",
  "lighting-incoherence",
]);
export type FlawType = z.infer<typeof FlawTypeSchema>;

/** Diagnostic severity level. */
export const SeveritySchema = z.enum(["error", "warning", "info"]);
export type Severity = z.infer<typeof SeveritySchema>;

/** Recommended 3-way color grading stop (shadow, midtone, or highlight). */
export const TintStopSchema = z
  .object({
    hex: HexColorSchema,
    oklch: OklchColorSchema,
    weight: UnitIntervalSchema.optional(),
  })
  .strict();

export type TintStop = z.infer<typeof TintStopSchema>;

/** Three-way tonal tint preset for shadow / midtone / highlight grading. */
export const ThreeWayTintPresetSchema = z
  .object({
    shadow: TintStopSchema,
    midtone: TintStopSchema,
    highlight: TintStopSchema,
    strength: UnitIntervalSchema,
  })
  .strict();

export type ThreeWayTintPreset = z.infer<typeof ThreeWayTintPresetSchema>;
