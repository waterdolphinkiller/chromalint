import { z } from "zod";
import {
  ContentLicenseSchema,
  FlawTypeSchema,
  I18nMapSchema,
  NormalizedPinSchema,
  PackAuthorSchema,
  PackIdSchema,
  PackModeSchema,
  SemverSchema,
} from "./primitives.js";

/** Relative asset reference for non-procedural diagnostic training cases. */
export const CaseAssetRefSchema = z
  .object({
    foregroundPath: z
      .string()
      .min(1)
      .refine((p) => !p.includes("..") && !/^[A-Za-z]:\\/.test(p) && !p.startsWith("/"), {
        message: "Asset paths must be clean relative paths without traversal or drive letters",
      })
      .optional(),
    backgroundPath: z
      .string()
      .min(1)
      .refine((p) => !p.includes("..") && !/^[A-Za-z]:\\/.test(p) && !p.startsWith("/"), {
        message: "Asset paths must be clean relative paths without traversal or drive letters",
      })
      .optional(),
    maskAtlasPath: z
      .string()
      .min(1)
      .refine((p) => !p.includes("..") && !/^[A-Za-z]:\\/.test(p) && !p.startsWith("/"), {
        message: "Asset paths must be clean relative paths without traversal or drive letters",
      })
      .optional(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .strict();

export type CaseAssetRef = z.infer<typeof CaseAssetRefSchema>;

/** Annotated intentional flaw embedded in a diagnostic triage training case. */
export const IntentionalFlawSchema = z
  .object({
    id: PackIdSchema,
    pin: NormalizedPinSchema,
    flawType: FlawTypeSchema,
    title: z.string().min(3).max(120),
    rationale: z.string().min(10).max(500),
    targetSlider: z.string().min(2).max(80),
    targetPassScore: z.number().min(0).max(100),
  })
  .strict();

export type IntentionalFlaw = z.infer<typeof IntentionalFlawSchema>;

/** Metric bound used in diagnostic case pass criteria. */
export const MetricBoundSchema = z
  .object({
    min: z.number().optional(),
    max: z.number().optional(),
  })
  .strict()
  .refine((b) => b.min !== undefined || b.max !== undefined, {
    message: "Metric bound must specify min, max, or both",
  })
  .refine((b) => b.min === undefined || b.max === undefined || b.min <= b.max, {
    message: "Metric bound min must be <= max",
  });

export type MetricBound = z.infer<typeof MetricBoundSchema>;

/** Criteria required to pass a diagnostic triage exercise. */
export const PassCriteriaSchema = z
  .object({
    minOverallScore: z.number().min(0).max(100),
    maxErrorCount: z.number().int().min(0),
    requiredChecks: z.array(z.string().min(1).max(80)).min(1),
    targetMetrics: z.record(z.string().min(1).max(80), MetricBoundSchema).optional(),
  })
  .strict();

export type PassCriteria = z.infer<typeof PassCriteriaSchema>;

/** Full schema for a Diagnostic Case Pack (`registry/case-packs/*.pack.json`). */
export const DiagnosticCasePackSchema = z
  .object({
    kind: z.literal("case").default("case"),
    id: PackIdSchema,
    name: z.string().min(2).max(120),
    description: z.string().min(10).max(600),
    i18n: I18nMapSchema.optional(),
    author: PackAuthorSchema,
    license: ContentLicenseSchema,
    version: SemverSchema,
    mode: PackModeSchema,
    difficulty: z.enum(["beginner", "intermediate", "advanced"]).default("beginner"),
    stylePackId: PackIdSchema.optional(),
    proceduralCaseId: PackIdSchema.optional(),
    assetRef: CaseAssetRefSchema.optional(),
    intentionalFlaws: z.array(IntentionalFlawSchema).min(1).max(12),
    passCriteria: PassCriteriaSchema,
    tags: z.array(z.string().min(1).max(40)).min(1).max(12).optional(),
  })
  .strict()
  .refine((pack) => pack.proceduralCaseId !== undefined || pack.assetRef !== undefined, {
    message: "Diagnostic case pack must define either proceduralCaseId or assetRef",
  });

export type DiagnosticCasePack = z.infer<typeof DiagnosticCasePackSchema>;
