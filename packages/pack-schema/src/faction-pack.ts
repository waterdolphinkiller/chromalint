import { z } from "zod";
import {
  ContentLicenseSchema,
  GamutVertexSchema,
  HexColorSchema,
  I18nMapSchema,
  OklchColorSchema,
  PackAuthorSchema,
  PackIdSchema,
  SemverSchema,
  UnitIntervalSchema,
} from "./primitives.js";

/** Named color swatch carrying both sRGB hex and perceptual OKLCH values. */
export const FactionColorSwatchSchema = z
  .object({
    name: z.string().min(1).max(60),
    role: z.enum(["primary", "secondary", "accent", "neutral", "shadow", "highlight"]),
    hex: HexColorSchema,
    oklch: OklchColorSchema,
  })
  .strict();

export type FactionColorSwatch = z.infer<typeof FactionColorSwatchSchema>;

/** Single faction or team palette definition mapped to a 1D swap LUT row. */
export const FactionDefinitionSchema = z
  .object({
    id: PackIdSchema,
    name: z.string().min(2).max(80),
    role: z.enum([
      "protagonist",
      "antagonist",
      "neutral",
      "ally",
      "enemy",
      "hazard",
      "interactable",
      "player-1",
      "player-2",
      "player-3",
      "player-4",
    ]),
    baseColors: z.array(FactionColorSwatchSchema).min(3).max(16),
    swapPaletteRow: z.number().int().min(0).max(255),
    cvdSafeNotes: z.string().min(5).max(400),
    minCvdDeltaE: UnitIntervalSchema.optional(),
  })
  .strict();

export type FactionDefinition = z.infer<typeof FactionDefinitionSchema>;

/** Ambient biome mood specification. */
export const BiomeMoodSchema = z
  .object({
    name: z.string().min(2).max(100),
    ambientHex: HexColorSchema,
    ambientOklch: OklchColorSchema,
    lightTemperatureK: z.number().min(1500).max(15000),
    contrastProfile: z.enum(["low", "medium", "high"]),
    description: z.string().min(5).max(400),
  })
  .strict();

export type BiomeMood = z.infer<typeof BiomeMoodSchema>;

/** Control point along a lightness-indexed shadow hue-shift curve. */
export const ShadowHueShiftPointSchema = z
  .object({
    L: UnitIntervalSchema,
    hueShiftDeg: z.number().min(-180).max(180),
    chromaScale: z.number().min(0).max(2),
  })
  .strict();

export type ShadowHueShiftPoint = z.infer<typeof ShadowHueShiftPointSchema>;

/** Full schema for a Faction & Biome Pack (`registry/faction-packs/*.pack.json`). */
export const FactionBiomePackSchema = z
  .object({
    kind: z.literal("faction").default("faction"),
    id: PackIdSchema,
    name: z.string().min(2).max(120),
    description: z.string().min(10).max(600),
    i18n: I18nMapSchema.optional(),
    author: PackAuthorSchema,
    license: ContentLicenseSchema,
    version: SemverSchema,
    biomeMood: BiomeMoodSchema,
    factions: z.array(FactionDefinitionSchema).min(2).max(16),
    shadowHueShiftCurve: z
      .array(ShadowHueShiftPointSchema)
      .min(2)
      .max(12)
      .refine(
        (points) => {
          for (let i = 1; i < points.length; i++) {
            if (points[i].L <= points[i - 1].L) return false;
          }
          return true;
        },
        { message: "shadowHueShiftCurve control points must be strictly increasing in L" }
      ),
    gamutPolygon: z.array(GamutVertexSchema).min(3).max(24),
    tags: z.array(z.string().min(1).max(40)).min(1).max(12).optional(),
  })
  .strict()
  .refine(
    (pack) => {
      const rows = new Set(pack.factions.map((f) => f.swapPaletteRow));
      return rows.size === pack.factions.length;
    },
    { message: "Every faction in a pack must use a unique swapPaletteRow index" }
  );

export type FactionBiomePack = z.infer<typeof FactionBiomePackSchema>;
