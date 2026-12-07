import { z } from "zod";
import {
  AnalysisModeSchema,
  HexColorSchema,
  PackIdSchema,
  ThreeWayTintPresetSchema,
  UnitIntervalSchema,
} from "./primitives.js";
import { DiagnosticReportSchema } from "./report.js";

/** Semantic region entry inside a character or sprite mask atlas. */
export const MaskRegionSchema = z
  .object({
    id: PackIdSchema,
    label: z.string().min(1).max(80),
    category: z.enum([
      "hair",
      "skin",
      "outfit-primary",
      "outfit-secondary",
      "accent",
      "accessory",
      "weapon",
      "vfx",
      "background",
      "ui",
      "other",
    ]),
    /** Region identifier encoded in the atlas: integer index (0..255) or #RRGGBB color key. */
    maskValue: z.union([z.number().int().min(0).max(255), HexColorSchema]),
    areaRatio: UnitIntervalSchema.optional(),
    locked: z.boolean().default(false),
  })
  .strict();

export type MaskRegion = z.infer<typeof MaskRegionSchema>;

/** Metadata describing a semantic region mask atlas paired with an artwork layer. */
export const MaskAtlasMetadataSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    id: PackIdSchema,
    name: z.string().min(1).max(120),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    encoding: z.enum(["indexed-id", "rgba-color-key", "alpha-channels"]),
    regions: z.array(MaskRegionSchema).min(1).max(64),
  })
  .strict()
  .refine(
    (atlas) => {
      const ids = new Set(atlas.regions.map((r) => r.id));
      return ids.size === atlas.regions.length;
    },
    { message: "Mask atlas region IDs must be unique" }
  );

export type MaskAtlasMetadata = z.infer<typeof MaskAtlasMetadataSchema>;

/** Non-destructive OKLCH color adjustment parameters (global or per-region). */
export const ColorAdjustmentSchema = z
  .object({
    lightnessOffset: z.number().min(-0.5).max(0.5),
    chromaScale: z.number().min(0).max(2.5),
    hueShiftDeg: z.number().min(-180).max(180),
    locked: z.boolean().optional(),
  })
  .strict();

export type ColorAdjustment = z.infer<typeof ColorAdjustmentSchema>;

/** Dual-layer Game Art sprite placement transform over background. */
export const SpritePlacementSchema = z
  .object({
    offsetX: z.number(),
    offsetY: z.number(),
    scale: z.number().positive().max(16),
  })
  .strict();

export type SpritePlacement = z.infer<typeof SpritePlacementSchema>;

/** Palette variant row stored in a project snapshot for 1D swap LUT export. */
export const PaletteVariantSchema = z
  .object({
    id: PackIdSchema,
    name: z.string().min(1).max(80),
    colors: z.array(HexColorSchema).min(1).max(64),
  })
  .strict();

export type PaletteVariant = z.infer<typeof PaletteVariantSchema>;

/** Serializable local-first workbench project snapshot. */
export const ProjectSnapshotSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    id: PackIdSchema,
    name: z.string().min(1).max(120),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    mode: AnalysisModeSchema,
    activeStylePackId: PackIdSchema,
    activeCasePackId: PackIdSchema.optional(),
    activeFactionPackId: PackIdSchema.optional(),
    maskAtlas: MaskAtlasMetadataSchema.optional(),
    adjustments: z
      .object({
        global: ColorAdjustmentSchema,
        threeWayTint: ThreeWayTintPresetSchema.optional(),
        regionOverrides: z.record(PackIdSchema, ColorAdjustmentSchema),
      })
      .strict(),
    spritePlacement: SpritePlacementSchema.optional(),
    paletteVariants: z.array(PaletteVariantSchema).max(32).optional(),
    lastReport: DiagnosticReportSchema.optional(),
  })
  .strict();

export type ProjectSnapshot = z.infer<typeof ProjectSnapshotSchema>;
