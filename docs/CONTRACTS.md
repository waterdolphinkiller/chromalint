# ChromaLint Monorepo Contracts (Compaction Anchor)

> Concise single source of truth for package names, workspace commands, shared data contracts, and ownership boundaries across Wave 1 & Wave 2 packages.

## 1. Workspace & Package Map

| Directory | Package Name | Runtime Target | Responsibility |
| :--- | :--- | :--- | :--- |
| `packages/pack-schema` | `@chromalint/pack-schema` | Node / Worker / Browser (DOM-free) | Strict Zod schemas & `validatePack` / `parsePack` for Style Packs, Case Packs, Faction Packs, Sanitized Diagnostic Reports, Mask Atlases, Project Snapshots, and Registry Index |
| `packages/color-core` | `@chromalint/color-core` | Node / Worker / Browser (DOM-free) | Pure-TS OKLab/OKLCH conversions, `gamutClipPreserveL`, CVD simulation, Multi-Otsu value grouping, Scharr contour merging, saliency, 60-30-10 K-means++, shadow hue-shift/muddiness/coherence, gamut hull & harmony fitting, dual-layer sprite silhouette separation |
| `packages/palette-io` | `@chromalint/palette-io` | Node / Worker / Browser (DOM-free) | Pure-TS RGBA/Indexed PNG codec, `.ase`/`.aco`/`.gpl`/`.tres`/CSS/tokens codecs, 1D Palette Swap LUTs + Godot 4 / Unity URP shaders, 3D `.cube` / Godot Strip / Unity URP Flipped-Green-Axis Strip LUTs |
| `packages/rule-engine` | `@chromalint/rule-engine` | Node / Worker / Browser (DOM-free) | Evaluates `@chromalint/color-core` metrics against a `StyleRulePack` and emits a schema-valid `DiagnosticReport` (`privacyMode: "sanitized-json-only"`, `containsRawPixels: false`) |
| `packages/cli` | `@chromalint/cli` | Node `>= 20` | Headless local CLI for image linting, CI exit codes, batch triage, pack validation, and palette/LUT export |
| `apps/web` | `@chromalint/web` | Browser (Vite + Web Worker) | Local-first interactive 2D character & game art triage workbench |
| `registry/` | _(CC-BY-4.0 JSON packs)_ | Static JSON | `style-packs/` (7+), `case-packs/` (4+), `faction-packs/` (4+), and `index.json` |

## 2. Standard Commands

All scripts run from the repository root (pnpm workspace):

```bash
pnpm install                                  # Install all workspace dependencies
pnpm build                                    # Build every package (tsc / bundler)
pnpm typecheck                                # Strict TS check across workspace
pnpm test                                     # Run Vitest suites in every package
pnpm test:workspace                           # Run unified vitest.workspace.ts
pnpm --filter @chromalint/pack-schema test    # Targeted package tests
pnpm --filter @chromalint/pack-schema typecheck
pnpm dev                                      # Start @chromalint/web dev server
pnpm cli                                      # Invoke @chromalint/cli
```

**TypeScript Base (`tsconfig.base.json`)**:
- `target: "ES2022"`, `module: "ESNext"`, `moduleResolution: "Bundler"`, `strict: true`, `declaration: true`, `isolatedModules: true`.
- Relative ESM imports inside `packages/*/src` SHOULD include `.js` extensions so compiled `dist/` outputs run natively in Node.js without a bundler.

## 3. Core Shared Contracts (`@chromalint/pack-schema`)

Import from `@chromalint/pack-schema`:

- **Schemas**: `StyleRulePackSchema`, `DiagnosticCasePackSchema`, `FactionBiomePackSchema`, `DiagnosticReportSchema`, `MaskAtlasMetadataSchema`, `ProjectSnapshotSchema`, `RegistryIndexSchema`.
- **Validators**:
  - `validatePack(kind, json)` -> `{ ok: true, kind, data }` | `{ ok: false, kind, errors: ValidationIssue[] }`
  - `parsePack(kind, json)` -> typed pack or throws `Error`
  - Supported `kind` literals: `"style" | "case" | "faction" | "report" | "mask-atlas" | "snapshot" | "registry-index"`.
- **Shared Primitive Types**:
  - `OklchColor`: `{ L: number; C: number; h: number }` (`L ∈ [0,1]`, `C ∈ [0,0.5]`, `h ∈ [0,360)`)
  - `GamutVertex`: `{ a: number; b: number }` (OKLab chromaticity plane)
  - `NormalizedPin`: `{ x: number; y: number; radius?: number; label?: string }` (`x, y ∈ [0,1]`)
  - `PackMode`: `"character" | "game" | "both"` | `AnalysisMode`: `"character" | "game"`
  - `HarmonyType`: `"monochromatic" | "analogous" | "complementary" | "split-complementary" | "triadic" | "any"`
  - `FlawType`: `"contour-merge" | "value-flatness" | "chroma-hijack" | "focus-competition" | "balance-603010" | "shadow-dead-black" | "shadow-muddy" | "gamut-outlier" | "silhouette-melt" | "cvd-collision" | "lighting-incoherence"`
  - `Severity`: `"error" | "warning" | "info"`

## 4. Rule-Engine & CLI Output Contract (`DiagnosticReport`)

Every diagnostic run produced by `@chromalint/rule-engine` and emitted by `@chromalint/cli` MUST validate against `DiagnosticReportSchema`:

- `schemaVersion: "1.0.0"`
- `privacyMode: "sanitized-json-only"`
- `containsRawPixels: false` (enforced literal — raw pixels/base64 artwork MUST NEVER be embedded in reports or sent to optional BYO AI endpoints)
- `metrics` aligns 1:1 with `@chromalint/color-core`:
  - `value`: `{ eta, thresholds: [t1, t2], bandAreas: [dark, mid, light], contourMergeRatio }`
  - `saliency`: `{ fci, highChromaRatio, focalHotspotCount }`
  - `balance`: `{ ratios: [p1, p2, p3], deviation603010, dominanceGap, clusterCount }`
  - `shadows`: `{ avgHueShiftDegPerL, chromaDropRatio, muddyRatio, lightingCoherence? }`
  - `gamut`: `{ gamutAreaRatio, bestHarmony, primaryHueDeg, harmonyFitScore, outlierRatio }`
  - `silhouette?`: `{ deltaLSilhouette, meltPerimeterRatio, minCvdDeltaE }` (populated in `"game"` mode when background layer is present)
- `issues`: array of `DiagnosticIssue` carrying normalized `[0..1]` pins for UI overlays and CLI summaries.

## 5. Licensing & Hygiene Rules

- **Source code**: `Apache-2.0` (root `LICENSE`).
- **Registry packs** (`registry/**`): `CC-BY-4.0` (`registry/LICENSE-CONTENT`). Every `.pack.json` MUST declare `"license": "CC-BY-4.0"` and `author` attribution, and MUST be indexed in `registry/index.json`.
- **Portability & Privacy**: Zero hardcoded OS-specific absolute paths, zero committed secrets (`.env.example` documents optional BYO AI variables only).
