import { z } from "zod";
import {
  ContentLicenseSchema,
  GamutVertexSchema,
  HarmonyTypeSchema,
  I18nMapSchema,
  PackAuthorSchema,
  PackIdSchema,
  PackModeSchema,
  SemverSchema,
  ThreeWayTintPresetSchema,
  UnitIntervalSchema,
  UnitRangeSchema,
} from "./primitives.js";

/** Numeric thresholds governing ChromaLint rule evaluation for a target art style. */
export const StyleThresholdsSchema = z
  .object({
    /** Minimum Multi-Otsu between-class variance ratio eta for crisp value grouping. */
    valueGroupingMinEta: UnitIntervalSchema,
    /** Maximum tolerable equal-luminance contour merging pixel ratio. */
    contourMergeMaxRatio: UnitIntervalSchema,
    /** Target [min, max] ratio of high-chroma (C_rel > 0.65) pixels. */
    highChromaRange: UnitRangeSchema,
    /** Maximum allowed total variation deviation from the 60-30-10 color balance rule. */
    balance603010MaxDeviation: UnitIntervalSchema,
    /** Minimum shadow hue-shift velocity in degrees per unit OKLab lightness drop. */
    shadowMinHueShiftDegPerL: z.number().min(0).max(360),
    /** Maximum allowed fraction of muddy olive/brown shadow pixels. */
    shadowMaxMuddinessRatio: UnitIntervalSchema,
    /** Target [min, max] gamut convex hull area ratio relative to sRGB. */
    gamutAreaRange: UnitRangeSchema,
    /** Primary expected color harmony archetype. */
    preferredHarmony: HarmonyTypeSchema,
    /** Optional additional harmonies considered acceptable without penalty. */
    acceptedHarmonies: z.array(HarmonyTypeSchema).min(1).optional(),
    /** Minimum foreground sprite vs background ring OKLab lightness contrast delta-L. */
    gameSilhouetteMinDeltaL: UnitIntervalSchema,
    /** Maximum fraction of sprite perimeter allowed to melt into background lightness. */
    gameSilhouetteMaxMeltRatio: UnitIntervalSchema,
    /** Minimum worst-case CVD (protan/deutan/tritan) OKLab deltaE separation. */
    gameCvdMinDeltaE: UnitIntervalSchema,
    /** Minimum global lighting coherence R_coh across scene tiles. */
    gameLightingCoherenceMin: UnitIntervalSchema,
  })
  .strict();

export type StyleThresholds = z.infer<typeof StyleThresholdsSchema>;

/** Recommended gamut mask constraint for inverse gamut wheel guidance. */
export const GamutMaskPresetSchema = z
  .object({
    shape: z.enum(["circle", "ellipse", "polygon", "wedge"]),
    centerHueDeg: z.number().min(0).lt(360).optional(),
    radius: z.number().positive().max(0.5).optional(),
    polygon: z.array(GamutVertexSchema).min(3).optional(),
    description: z.string().min(1).max(300).optional(),
  })
  .strict()
  .refine(
    (mask) => mask.shape !== "polygon" || (mask.polygon !== undefined && mask.polygon.length >= 3),
    { message: "Polygon gamut masks must define at least 3 (a, b) vertices" }
  );

export type GamutMaskPreset = z.infer<typeof GamutMaskPresetSchema>;

/** Actionable remediation presets shipped inside a style rule pack. */
export const StylePresetsSchema = z
  .object({
    threeWayTint: ThreeWayTintPresetSchema,
    gamutMask: GamutMaskPresetSchema,
  })
  .strict();

export type StylePresets = z.infer<typeof StylePresetsSchema>;

/** Full schema for a community Style Rule Pack (`registry/style-packs/*.pack.json`). */
export const StyleRulePackSchema = z
  .object({
    kind: z.literal("style").default("style"),
    id: PackIdSchema,
    name: z.string().min(2).max(120),
    description: z.string().min(10).max(600),
    i18n: I18nMapSchema,
    author: PackAuthorSchema,
    license: ContentLicenseSchema,
    version: SemverSchema,
    mode: PackModeSchema,
    tags: z.array(z.string().min(1).max(40)).min(1).max(12).optional(),
    thresholds: StyleThresholdsSchema,
    presets: StylePresetsSchema,
  })
  .strict();

export type StyleRulePack = z.infer<typeof StyleRulePackSchema>;
