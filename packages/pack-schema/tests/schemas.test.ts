import { describe, expect, it } from "vitest";
import {
  DiagnosticReportSchema,
  MaskAtlasMetadataSchema,
  ProjectSnapshotSchema,
  parsePack,
  validatePack,
} from "../src/index.js";

const VALID_REPORT = {
  schemaVersion: "1.0.0" as const,
  generatedAt: "2026-12-07T04:15:00.000Z",
  toolVersion: "0.1.0",
  privacyMode: "sanitized-json-only" as const,
  containsRawPixels: false as const,
  mode: "character" as const,
  stylePackId: "ghibli-daylight",
  source: {
    label: "hero-sheet",
    width: 1024,
    height: 1024,
    analysisWidth: 512,
    analysisHeight: 512,
    hasBackgroundLayer: false,
    hasMaskAtlas: true,
  },
  summary: {
    overallScore: 86,
    grade: "A" as const,
    passed: true,
    errorCount: 0,
    warningCount: 1,
    infoCount: 0,
  },
  metrics: {
    value: {
      eta: 0.81,
      thresholds: [0.34, 0.72] as [number, number],
      bandAreas: [0.28, 0.44, 0.28] as [number, number, number],
      contourMergeRatio: 0.025,
    },
    saliency: {
      fci: 0.32,
      highChromaRatio: 0.11,
      focalHotspotCount: 1,
    },
    balance: {
      ratios: [0.58, 0.31, 0.11] as [number, number, number],
      deviation603010: 0.02,
      dominanceGap: 0.27,
      clusterCount: 5,
    },
    shadows: {
      avgHueShiftDegPerL: 28,
      chromaDropRatio: 0.22,
      muddyRatio: 0.06,
      lightingCoherence: 0.81,
    },
    gamut: {
      gamutAreaRatio: 0.29,
      bestHarmony: "analogous" as const,
      primaryHueDeg: 132,
      harmonyFitScore: 0.87,
      outlierRatio: 0.03,
    },
  },
  issues: [
    {
      id: "issue-1",
      ruleId: "shadow-muddiness",
      flawType: "shadow-muddy" as const,
      severity: "warning" as const,
      title: "Slightly warm tunic shadow",
      message: "Shadow muddiness ratio is approaching threshold.",
      suggestion: "Shift shadow hue 12 degrees cooler toward sky blue.",
      metricValue: 0.11,
      threshold: 0.12,
      pins: [{ x: 0.52, y: 0.61, radius: 0.06, label: "Tunic Fold" }],
      regionLabel: "outfit-primary",
    },
  ],
  palette: [
    {
      hex: "#7FA46B",
      oklch: { L: 0.67, C: 0.09, h: 135 },
      areaRatio: 0.58,
      role: "dominant" as const,
    },
  ],
  timingsMs: { total: 14.2, analysis: 11.4, rules: 2.8 },
};

describe("@chromalint/pack-schema validators", () => {
  it("validates a sanitized DiagnosticReport and rejects raw pixel leakage", () => {
    const okResult = validatePack("report", VALID_REPORT);
    expect(okResult.ok).toBe(true);
    if (okResult.ok) {
      expect(okResult.data.containsRawPixels).toBe(false);
      expect(okResult.data.privacyMode).toBe("sanitized-json-only");
    }

    const leaked = { ...VALID_REPORT, containsRawPixels: true };
    const badResult = validatePack("report", leaked);
    expect(badResult.ok).toBe(false);
    if (!badResult.ok) {
      expect(badResult.errors.some((e) => e.path === "containsRawPixels")).toBe(true);
    }

    const extraPixels = { ...VALID_REPORT, rawBase64Image: "data:image/png;base64,AAA" };
    expect(DiagnosticReportSchema.safeParse(extraPixels).success).toBe(false);
  });

  it("validates MaskAtlasMetadata and rejects duplicate region IDs", () => {
    const validAtlas = {
      schemaVersion: "1.0.0",
      id: "hero-mask-atlas",
      name: "Hero Semantic Regions",
      width: 512,
      height: 512,
      encoding: "indexed-id",
      regions: [
        { id: "hair", label: "Hair", category: "hair", maskValue: 1, areaRatio: 0.22 },
        { id: "collar", label: "Collar", category: "outfit-secondary", maskValue: 2, areaRatio: 0.14 },
      ],
    };

    const ok = validatePack("mask-atlas", validAtlas);
    expect(ok.ok).toBe(true);

    const dupAtlas = {
      ...validAtlas,
      regions: [
        { id: "hair", label: "Hair A", category: "hair", maskValue: 1 },
        { id: "hair", label: "Hair B", category: "hair", maskValue: 2 },
      ],
    };
    expect(MaskAtlasMetadataSchema.safeParse(dupAtlas).success).toBe(false);
  });

  it("validates ProjectSnapshot including nested atlas and lastReport", () => {
    const snapshot = {
      schemaVersion: "1.0.0",
      id: "demo-character-session",
      name: "Hero Triage Session",
      createdAt: "2026-12-07T04:10:00.000Z",
      updatedAt: "2026-12-07T04:15:00.000Z",
      mode: "character",
      activeStylePackId: "ghibli-daylight",
      activeCasePackId: "case-merged-hair-collar",
      adjustments: {
        global: { lightnessOffset: 0, chromaScale: 1, hueShiftDeg: 0 },
        regionOverrides: {
          collar: { lightnessOffset: -0.14, chromaScale: 0.9, hueShiftDeg: -8 },
        },
      },
      paletteVariants: [
        { id: "variant-a", name: "Default", colors: ["#7FA46B", "#3B5B82", "#F7E5B1"] },
      ],
      lastReport: VALID_REPORT,
    };

    const parsed = ProjectSnapshotSchema.safeParse(snapshot);
    expect(parsed.success).toBe(true);

    const validated = validatePack("snapshot", snapshot);
    expect(validated.ok).toBe(true);
  });

  it("rejects malformed style packs with inverted ranges or non-CC-BY-4.0 licenses", () => {
    const badStyle = {
      kind: "style",
      id: "Bad_ID",
      name: "Broken",
      description: "Too short",
      i18n: {},
      author: { name: "Anon", handle: "@anon" },
      license: "MIT",
      version: "1.0",
      mode: "character",
      thresholds: {
        valueGroupingMinEta: 0.8,
        contourMergeMaxRatio: 0.05,
        highChromaRange: [0.4, 0.1],
        balance603010MaxDeviation: 0.15,
        shadowMinHueShiftDegPerL: 20,
        shadowMaxMuddinessRatio: 0.1,
        gamutAreaRange: [0.5, 0.2],
        preferredHarmony: "analogous",
        gameSilhouetteMinDeltaL: 0.18,
        gameSilhouetteMaxMeltRatio: 0.1,
        gameCvdMinDeltaE: 0.12,
        gameLightingCoherenceMin: 0.7,
      },
      presets: {
        threeWayTint: {
          shadow: { hex: "#112233", oklch: { L: 0.2, C: 0.05, h: 240 } },
          midtone: { hex: "#445566", oklch: { L: 0.45, C: 0.05, h: 240 } },
          highlight: { hex: "#DDEEFF", oklch: { L: 0.92, C: 0.03, h: 240 } },
          strength: 0.3,
        },
        gamutMask: { shape: "polygon" },
      },
    };

    const res = validatePack("style", badStyle);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const paths = res.errors.map((e) => e.path);
      expect(paths).toContain("id");
      expect(paths).toContain("license");
      expect(paths).toContain("thresholds.highChromaRange");
      expect(paths).toContain("thresholds.gamutAreaRange");
    }

    expect(() => parsePack("style", badStyle)).toThrow(/Invalid style pack/);
  });

  it("rejects case packs missing both proceduralCaseId and assetRef or using path traversal", () => {
    const missingSource = {
      kind: "case",
      id: "broken-case",
      name: "Broken Case",
      description: "Missing both proceduralCaseId and assetRef.",
      author: { name: "Tester", handle: "@tester" },
      license: "CC-BY-4.0",
      version: "1.0.0",
      mode: "character",
      intentionalFlaws: [
        {
          id: "flaw-one",
          pin: { x: 0.5, y: 0.5 },
          flawType: "contour-merge",
          title: "Merge",
          rationale: "Detailed explanation of the flaw for the artist.",
          targetSlider: "region.collar.lightnessOffset",
          targetPassScore: 80,
        },
      ],
      passCriteria: {
        minOverallScore: 80,
        maxErrorCount: 0,
        requiredChecks: ["contour-merge"],
      },
    };

    expect(validatePack("case", missingSource).ok).toBe(false);

    const traversalCase = {
      ...missingSource,
      assetRef: {
        foregroundPath: "../secret/image.png",
        width: 512,
        height: 512,
      },
    };
    expect(validatePack("case", traversalCase).ok).toBe(false);
  });

  it("rejects faction packs with duplicate swapPaletteRow or non-monotonic shadow curve", () => {
    const badFaction = {
      kind: "faction",
      id: "bad-faction",
      name: "Bad Faction Pack",
      description: "Duplicate swap row and unsorted shadow hue shift curve.",
      author: { name: "Tester", handle: "@tester" },
      license: "CC-BY-4.0",
      version: "1.0.0",
      biomeMood: {
        name: "Test Biome",
        ambientHex: "#445566",
        ambientOklch: { L: 0.45, C: 0.04, h: 240 },
        lightTemperatureK: 5500,
        contrastProfile: "medium",
        description: "Neutral test arena mood.",
      },
      factions: [
        {
          id: "team-a",
          name: "Team A",
          role: "ally",
          baseColors: [
            { name: "A1", role: "primary", hex: "#AA2233", oklch: { L: 0.5, C: 0.16, h: 20 } },
            { name: "A2", role: "shadow", hex: "#551118", oklch: { L: 0.25, C: 0.08, h: 20 } },
            { name: "A3", role: "accent", hex: "#FFCC44", oklch: { L: 0.85, C: 0.14, h: 85 } },
          ],
          swapPaletteRow: 0,
          cvdSafeNotes: "Distinct hue and brightness.",
        },
        {
          id: "team-b",
          name: "Team B",
          role: "enemy",
          baseColors: [
            { name: "B1", role: "primary", hex: "#2255CC", oklch: { L: 0.5, C: 0.16, h: 255 } },
            { name: "B2", role: "shadow", hex: "#112266", oklch: { L: 0.25, C: 0.09, h: 260 } },
            { name: "B3", role: "accent", hex: "#55EEFF", oklch: { L: 0.88, C: 0.12, h: 200 } },
          ],
          swapPaletteRow: 0,
          cvdSafeNotes: "Colliding swap row should fail.",
        },
      ],
      shadowHueShiftCurve: [
        { L: 0.6, hueShiftDeg: -10, chromaScale: 1 },
        { L: 0.3, hueShiftDeg: -20, chromaScale: 0.9 },
      ],
      gamutPolygon: [
        { a: -0.1, b: -0.1 },
        { a: 0.1, b: -0.1 },
        { a: 0.0, b: 0.1 },
      ],
    };

    const res = validatePack("faction", badFaction);
    expect(res.ok).toBe(false);
  });
});
