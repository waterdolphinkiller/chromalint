import type { z } from "zod";
import { DiagnosticCasePackSchema, type DiagnosticCasePack } from "./case-pack.js";
import { FactionBiomePackSchema, type FactionBiomePack } from "./faction-pack.js";
import {
  MaskAtlasMetadataSchema,
  ProjectSnapshotSchema,
  type MaskAtlasMetadata,
  type ProjectSnapshot,
} from "./project.js";
import { RegistryIndexSchema, type RegistryIndex } from "./registry.js";
import { DiagnosticReportSchema, type DiagnosticReport } from "./report.js";
import { StyleRulePackSchema, type StyleRulePack } from "./style-pack.js";

/** Map of every supported pack/document kind to its Zod schema. */
export const PACK_SCHEMAS = {
  style: StyleRulePackSchema,
  case: DiagnosticCasePackSchema,
  faction: FactionBiomePackSchema,
  report: DiagnosticReportSchema,
  "mask-atlas": MaskAtlasMetadataSchema,
  snapshot: ProjectSnapshotSchema,
  "registry-index": RegistryIndexSchema,
} as const;

export type PackKind = keyof typeof PACK_SCHEMAS;

export interface PackTypeMap {
  style: StyleRulePack;
  case: DiagnosticCasePack;
  faction: FactionBiomePack;
  report: DiagnosticReport;
  "mask-atlas": MaskAtlasMetadata;
  snapshot: ProjectSnapshot;
  "registry-index": RegistryIndex;
}

/** Structured validation error emitted when a pack fails Zod validation. */
export interface ValidationIssue {
  path: string;
  code: string;
  message: string;
}

export type ValidatePackSuccess<K extends PackKind> = {
  ok: true;
  kind: K;
  data: PackTypeMap[K];
};

export type ValidatePackFailure<K extends PackKind> = {
  ok: false;
  kind: K;
  errors: ValidationIssue[];
};

export type ValidatePackResult<K extends PackKind> =
  | ValidatePackSuccess<K>
  | ValidatePackFailure<K>;

/**
 * Validate an arbitrary JSON payload against a strict ChromaLint pack schema.
 * Never throws; returns a typed discriminated union with structured path errors.
 */
export function validatePack<K extends PackKind>(
  kind: K,
  json: unknown
): ValidatePackResult<K> {
  const schema: z.ZodTypeAny = PACK_SCHEMAS[kind];
  const parsed = schema.safeParse(json);
  if (parsed.success) {
    return {
      ok: true,
      kind,
      data: parsed.data as PackTypeMap[K],
    };
  }

  return {
    ok: false,
    kind,
    errors: parsed.error.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join(".") : "$",
      code: issue.code,
      message: issue.message,
    })),
  };
}

/**
 * Parse and return a typed pack or throw an Error summarizing structured schema errors.
 */
export function parsePack<K extends PackKind>(kind: K, json: unknown): PackTypeMap[K] {
  const result = validatePack(kind, json);
  if (result.ok) {
    return result.data;
  }
  const summary = result.errors.map((e) => `${e.path}: ${e.message}`).join("; ");
  throw new Error(`Invalid ${kind} pack: ${summary}`);
}
