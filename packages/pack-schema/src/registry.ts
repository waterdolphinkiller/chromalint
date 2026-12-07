import { z } from "zod";
import {
  ContentLicenseSchema,
  PackIdSchema,
  PackModeSchema,
  SemverSchema,
} from "./primitives.js";

/** Single pack entry inside `registry/index.json`. */
export const RegistryEntrySchema = z
  .object({
    id: PackIdSchema,
    kind: z.enum(["style", "case", "faction"]),
    name: z.string().min(2).max(120),
    path: z
      .string()
      .min(5)
      .regex(/^(style-packs|case-packs|faction-packs)\/[a-z0-9-]+\.pack\.json$/, {
        message: "Registry path must be relative like style-packs/<id>.pack.json",
      }),
    version: SemverSchema,
    license: ContentLicenseSchema,
    authorHandle: z.string().min(2).max(60),
    mode: PackModeSchema.optional(),
    tags: z.array(z.string().min(1).max(40)).optional(),
  })
  .strict();

export type RegistryEntry = z.infer<typeof RegistryEntrySchema>;

/** Catalog index schema for `registry/index.json`. */
export const RegistryIndexSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    generatedAt: z.string().datetime(),
    license: ContentLicenseSchema,
    packs: z.array(RegistryEntrySchema).min(1),
  })
  .strict()
  .refine(
    (index) => {
      const keys = new Set(index.packs.map((p) => `${p.kind}:${p.id}`));
      return keys.size === index.packs.length;
    },
    { message: "Registry index entries must have unique (kind, id) pairs" }
  );

export type RegistryIndex = z.infer<typeof RegistryIndexSchema>;
