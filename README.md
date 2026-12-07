# ChromaLint

> **Lint your palette before you render.**  
> *Local-first, NDA-safe 2D character & game art color triage and production workbench.*

<p align="left">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/Code_License-Apache--2.0-blue.svg" alt="Code License: Apache-2.0"></a>
  <a href="./registry/LICENSE-CONTENT"><img src="https://img.shields.io/badge/Registry_Packs-CC--BY--4.0-green.svg" alt="Registry Packs License: CC-BY-4.0"></a>
  <img src="https://img.shields.io/badge/Privacy-Local--First_%7C_Zero_Upload-4CAF7D.svg" alt="Privacy: Local-First Zero Upload">
  <img src="https://img.shields.io/badge/Stack-TypeScript_%7C_WebGL2_%7C_OKLab-7A8F9E.svg" alt="Stack: TypeScript WebGL2 OKLab">
</p>

**[English](./README.md)** · **[简体中文](./README.zh-CN.md)** · **[Pack Authoring Guide](./docs/PACK_AUTHORING.md)** · **[Changelog](./CHANGELOG.md)** · **[Contracts](./docs/CONTRACTS.md)**

---

## Studio Preview

| Character Color Lab — Live OKLab Triage & Pins | Game Art Lab — Dual-Layer Drag & Silhouette Halo |
| :---: | :---: |
| ![Character Color Lab Triage](./docs/screenshots/character-lab-triage.png) | ![Game Art Dual-Layer Silhouette Stage](./docs/screenshots/game-art-dual-layer.png) |

<p align="center">
  <img src="./docs/screenshots/export-hub-lut.png" alt="Production Export Hub — 1D Palette Swap LUT & Godot 4 / Unity URP Shaders" width="82%">
  <br>
  <em>Production Export Hub — 1D Palette Swap LUTs, Godot 4 / Unity URP shaders, and 33-pt 3D LUT exports</em>
</p>

---

## Why ChromaLint Exists

Color mistakes caught after hours of rendering cost illustrators and game art teams days of rework: equal-luminance contours that vanish at thumbnail scale, muddy greyscale-multiply shadows, high-chroma accessories hijacking the focal point, or game sprites melting into busy backgrounds and failing color-vision-deficiency (CVD) checks.

**ChromaLint** solves this at the flatting, color-rough, and production stage without ever uploading your artwork to a cloud server:

- **100% Local-First & NDA-Safe**: All OKLab perceptual math, WebGL2 rendering, segmentation, PSD flatting extraction, and diagnostics run locally in your browser or Node.js CLI—zero cloud uploads, zero accounts, works offline as a PWA.
- **Deterministic Perceptual Diagnostics**: Powered by pure-TypeScript OKLab/OKLCH optics (Multi-Otsu value grouping, Scharr equal-luminance contour merging, chroma saliency, 60-30-10 K-means++ balance, shadow hue-shift & muddiness, gamut hulls, and sprite-vs-background silhouette math).
- **60fps Interactive Repair**: Non-destructive WebGL2 grading (with automatic Canvas2D fallback) paired with off-thread Web Worker diagnostics and `<2ms` dirty-rect mask updates.
- **Direct Production Roundtrip**: Export straight back into **Photoshop**, **Clip Studio Paint**, **Aseprite**, **Godot 4**, and **Unity URP** via `.ase`, `.aco`, `.gpl`, `.tres`, CSS/Design Tokens, Indexed PNG Remaps, 1D Palette Swap LUTs + shaders, and 3D `.cube` / engine strip LUTs.

---

## Feature Highlights

ChromaLint is built around **two decoupled specialist labs** sharing one perceptual color engine:

### 1. Character Color Lab
- **10-Second Triage Cases**: Four zero-upload procedural training cases (`case-merged-hair-collar`, `case-neon-accessory-hijack`, `case-muddy-greyscale-shadow`, `case-sprite-background-melt`) to learn optical diagnosis and repair immediately.
- **OKLab Value Grouping & Equal-L Contour Merge**: Multi-Otsu 3-band and 5-band value views plus Scharr equal-luminance seam detection to catch color boundaries that collapse in grayscale.
- **Saliency Radar & 60-30-10 Balance Bar**: Multi-scale chroma saliency heatmap, Focal Competition Index (FCI), and K-means++ dominant palette ratio bar.
- **Interactive Gamut Mask Lens**: OKLab `(a, b)` chromaticity wheel with live convex hull, sRGB boundary reference, harmony archetype fitting, and interactive gamut mask constraint.
- **A–H Variant Matrix & Blind A/B Tournament**: Fork up to 8 non-destructive color grading variants (`A`–`H`), compare them side-by-side, or run a randomized **Blind A/B Tournament** (and export a self-contained offline HTML voting sheet for clients or art directors).
- **Flatting Mask Tools (L1 + L2)**: OKLab soft-selection eyedropper, OKLab Magic Wand flood-fill, `<2ms` dirty-rect mask brush/eraser, and **PSD layer flatting extraction** (up to 16 visible non-empty layers via `ag-psd`).
- **Production Exports & Triage Cards**: Export `.ase`, `.aco`, `.gpl`, `.tres`, CSS custom properties, Design Tokens JSON, 1D Palette Swap LUTs, Indexed PNG Remap, and crisp **9:16 & 16:9 Before/After Triage Cards** with diagnostic stamps.

### 2. Game Art Color Lab
- **Dual-Layer Draggable Silhouette Stage (`<8ms`)**: Drop a background plate and a character sprite/UI layer, drag/scale the sprite live across the scene, and inspect real-time perimeter `ΔL` silhouette separation and melt-risk halos.
- **Synced CVD & 15% Squint Mini-Monitors**: Simultaneous Protanopia, Deuteranopia, Tritanopia, low-gamut TN 65% sRGB, and sunlight glare proofing alongside a 15% squint-scale readability monitor.
- **6 Atmospheric Mood Keys**: One-click deterministic OKLab mood presets (`morning-cool`, `noon-hard`, `dusk-warm-gold`, `rainy-neon`, `snow-diffuse`, `eerie-blood-moon`) shared identically between live WebGL2 preview and 3D LUT export.
- **3-Way Lighting & Shadow Hue-Shift**: Independent shadow/midtone/highlight OKLab tinting with lightness-preserving gamut clipping (`gamutClipPreserveL`) to banish dead-black or muddy shadows.
- **Engine-Ready 3D LUTs & 1D Swap Shaders**: Export 33-pt Adobe `.cube`, **Godot 4 Horizontal Strip** 3D LUT PNGs, **Unity URP Flipped-Green-Axis Strip** 3D LUT PNGs, and ready-to-paste Godot 4 (`.gdshader`) + Unity URP (`.shader`) 1D palette swap shaders.

### 3. Ecosystem, Workflow & Privacy
- **Optional BYO AI Coach (`Sanitized JSON-Only`)**: Connect OpenAI, Gemini, Claude, or local **Ollama**—enforced at schema level with `privacyMode: "sanitized-json-only"` and `containsRawPixels: false`. Raw artwork pixels are **never** transmitted. Works with a built-in deterministic offline coach when no key is configured.
- **Visual Pack Studio & Offline Registry**: Ships with **15 statically bundled CC-BY-4.0 packs** (7 Style Packs, 4 Diagnostic Case Packs, 4 Faction/Biome Packs) plus an in-app Visual Pack Studio for authoring and sharing custom packs.
- **Streamer Mode**: Capture 3-step live critique reels (Before → Value/Mask Triage → Graded Fix) for instant toggling during art streams and classroom demos.
- **Headless CLI**: Automate color CI checks, batch directory triage, pack schema validation, and 3D LUT generation from the terminal.
- **Built-in i18n**: Full **English / 简体中文 / 日本語** interface and localized pack metadata.

---

## Monorepo Architecture

| Directory | Package Name | Runtime Target | Responsibility |
| :--- | :--- | :--- | :--- |
| `packages/pack-schema` | `@chromalint/pack-schema` | Node / Worker / Browser (DOM-free) | Strict Zod schemas & `validatePack`/`parsePack` for Style, Case, Faction packs, Sanitized Diagnostic Reports, Mask Atlases, Snapshots, and Registry Index |
| `packages/color-core` | `@chromalint/color-core` | Node / Worker / Browser (DOM-free) | Pure-TS OKLab/OKLCH conversions, `gamutClipPreserveL`, CVD simulation, Multi-Otsu value grouping, Scharr contour merge, saliency, 60-30-10 K-means++, shadow diagnostics, gamut hulls, and dual-layer silhouette separation |
| `packages/palette-io` | `@chromalint/palette-io` | Node / Worker / Browser (DOM-free) | Pure-TS RGBA/Indexed PNG codec, `.ase`/`.aco`/`.gpl`/`.tres`/CSS/Design Tokens codecs, 1D Palette Swap LUTs + Godot 4/Unity URP shaders, and 3D `.cube`/Godot/Unity URP Strip LUTs |
| `packages/rule-engine` | `@chromalint/rule-engine` | Node / Worker / Browser (DOM-free) | Evaluates `@chromalint/color-core` metrics against a `StyleRulePack`, emits schema-valid `DiagnosticReport` (`containsRawPixels: false`), 6 Mood Keys, and 4 procedural demo cases |
| `packages/cli` | `@chromalint/cli` | Node `>= 20` | Headless local CLI for image linting (`check`), CI exit codes, batch triage, pack validation (`validate-pack`), and LUT export (`export-lut`) |
| `apps/web` | `@chromalint/web` | Browser (Vite + React + WebGL2 + Web Worker) | Local-first interactive Character Color Lab & Game Art Color Lab workbench |
| `registry/` | *(CC-BY-4.0 JSON packs)* | Static JSON | Community `style-packs/` (7), `case-packs/` (4), `faction-packs/` (4), and `index.json` |

See [`docs/CONTRACTS.md`](./docs/CONTRACTS.md) and [`docs/WEB_CONTRACTS.md`](./docs/WEB_CONTRACTS.md) for full internal API contracts.

---

## Quickstart

### Requirements
- **Node.js** `>= 20`
- **pnpm** `>= 9`

### Install & Run Locally

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Launch the local-first web workbench (http://localhost:5173)
pnpm dev
```

### Build, Verify & Test

```bash
pnpm build              # Build all workspace packages (generates dist/ exports) and production web bundle
pnpm typecheck          # Strict TypeScript check across all packages and web app
pnpm test               # Run Vitest unit & integration suites in every package
pnpm test:workspace     # Run unified vitest.workspace.ts
pnpm --filter @chromalint/web test:e2e  # Run real-browser Playwright E2E smoke suite
```

---

## CLI Usage

Build the workspace once (`pnpm build`), then run the CLI directly from the repository root with `node packages/cli/dist/bin.js` (or `chromalint` once linked/installed):

```bash
# Run a built-in 10-second procedural triage demo case
node packages/cli/dist/bin.js check --demo case-merged-hair-collar

# Lint a single character PNG against a Style Rule Pack and output sanitized JSON
node packages/cli/dist/bin.js check ./assets/hero.png --mode character --pack anime-cel-pastel --format json

# Game Art dual-layer silhouette & CVD readability check (CI fails on warnings)
node packages/cli/dist/bin.js check ./sprites/knight.png --bg ./scenes/dungeon.png --pack tactical-shooter-readability --fail-on warning

# Batch-lint an entire folder of PNGs with Markdown CI report output
node packages/cli/dist/bin.js check ./sprites/ --mode game --format markdown --fail-on error

# Validate all community packs and registry/index.json against strict Zod schemas
node packages/cli/dist/bin.js validate-pack registry

# Export a 3D Mood Key LUT for Adobe (.cube), Godot 4 (strip PNG), or Unity URP (flipped-green strip PNG)
node packages/cli/dist/bin.js export-lut --mood dusk-warm-gold --format cube --out ./out/dusk.cube
node packages/cli/dist/bin.js export-lut --mood rainy-neon --format godot --out ./out/rainy-godot-lut.png
node packages/cli/dist/bin.js export-lut --mood eerie-blood-moon --format unity --out ./out/bloodmoon-unity-lut.png
```

> **Tip**: Root `pnpm cli <args>` delegates to `packages/cli` (where relative paths resolve from `packages/cli/`, e.g. `pnpm cli validate-pack ../../registry`). Invoking `node packages/cli/dist/bin.js` from the repo root resolves paths directly relative to your current directory.

**CI Exit Codes**: `0` = passed threshold · `1` = diagnostic/validation errors above `--fail-on` threshold · `2` = CLI usage or I/O error.

---

## Configuration & Privacy

ChromaLint requires **zero configuration** and **zero API keys** to run all optical diagnostics, WebGL2 grading, LUT/swatch exports, and CLI checks.

- **Optional BYO AI (Web Workbench)**: Configure OpenAI, Gemini, Claude, or a local Ollama endpoint in the BYO AI drawer. API keys stay strictly in browser **session memory** by default (`rememberKey: false`), and you may opt in to local browser storage only if desired.
- **Optional Environment Variables (`.env.example`)**: Copy [`.env.example`](./.env.example) to `.env.local` if you want to configure optional local/BYO AI defaults (`CHROMALINT_AI_ENDPOINT`, `CHROMALINT_AI_MODEL`, `CHROMALINT_AI_API_KEY`, `CHROMALINT_AI_PRIVACY_MODE=sanitized-json-only`). Never commit `.env.local` or secrets.
- **Hard Privacy Guarantee**: Every `DiagnosticReport` validated by `DiagnosticReportSchema` enforces:
  - `privacyMode: "sanitized-json-only"`
  - `containsRawPixels: false`
  - Only numerical optical metrics, style thresholds, and anonymized region labels are ever serialized—**never** raw artwork pixels, base64 images, or OS-specific local paths.

---

## Community Packs & Contributing

Want to publish your own Style Rule Pack, 10-second Diagnostic Case, or Faction/Biome Palette?

- **Artists (No Git required)**: Export your `.pack.json` from the in-app **Visual Pack Studio** and paste it into our [Community Pack Submission Form](./.github/ISSUE_TEMPLATE/pack-submission.yml).
- **Developers & Tech Artists**: Read [`docs/PACK_AUTHORING.md`](./docs/PACK_AUTHORING.md) and [`CONTRIBUTING.md`](./CONTRIBUTING.md), then open a Pull Request.
- Please review our [Code of Conduct](./CODE_OF_CONDUCT.md) before participating.

---

## Dual Licensing

ChromaLint uses a clear dual-license model so both code and community art packs remain open and properly attributed:

- **Source Code (`packages/**`, `apps/**`, scripts & docs)**: Licensed under the **[Apache License 2.0](./LICENSE)**.
- **Community Pack Registry (`registry/**`)**: Licensed under **[Creative Commons Attribution 4.0 International (CC-BY-4.0)](./registry/LICENSE-CONTENT)**. Every pack carries machine-readable `author` attribution (`name`, `handle`, and optional portfolio `url`).

---

## Roadmap (Experimental / Post-v1.0)

- **Client-Side WebGPU SAM2 Segmentation**: Opt-in local ONNX/WebGPU point-prompt segmentation cached in OPFS (kept out of v1.0 so shipping segmentation remains 100% deterministic via L1 OKLab soft-pick, L2 OKLab Magic Wand, dirty-rect mask brush, and `ag-psd` flatting layers).
- **Engine Verification Templates**: Ready-to-open LUT verification scenes in [`examples/godot4-lut-verify/`](./examples/godot4-lut-verify/) and [`examples/unity-urp-lut-verify/`](./examples/unity-urp-lut-verify/).
