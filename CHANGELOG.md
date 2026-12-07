# Changelog

All notable changes to **ChromaLint** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.0.0] - 2026-12-07

First complete open-source release of **ChromaLint** — a local-first, NDA-safe 2D character and game art color triage and production workbench.

### Added

#### Open-Source Release, Documentation & CI
- **Flagship Documentation**: Added bilingual GitHub documentation ([`README.md`](./README.md) & [`README.zh-CN.md`](./README.zh-CN.md)), full lifecycle changelog ([`CHANGELOG.md`](./CHANGELOG.md)), and community pack authoring guide ([`docs/PACK_AUTHORING.md`](./docs/PACK_AUTHORING.md)).
- **Continuous Integration**: Added [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) testing Node.js 20 & 22 (with pnpm v10) across `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm typecheck`, `pnpm test`, and `node packages/cli/dist/bin.js validate-pack registry`.
- **Zero-Code Pack Submission**: Added GitHub Issue Form template [`.github/ISSUE_TEMPLATE/pack-submission.yml`](./.github/ISSUE_TEMPLATE/pack-submission.yml) enabling artists without Git experience to submit CC-BY-4.0 packs with portfolio attribution links.

#### Web Workbench (`@chromalint/web`)
- **Character Color Lab**:
  - 10-second procedural triage case launcher, Multi-Otsu 3/5-band value views, Scharr equal-luminance contour merge overlay, chroma saliency heatmap, and 60-30-10 balance bar.
  - Interactive OKLab `(a, b)` **Gamut Mask Wheel** with convex hull, sRGB boundary, harmony fitting, and gamut mask constraint.
  - **A–H Variant Matrix** (up to 8 non-destructive grading branches) and randomized **Blind A/B Tournament** with offline exportable HTML voting sheet.
  - Local-first L1 + L2 region segmentation toolkit: OKLab soft-selection eyedropper, OKLab magic wand flood-fill, mask brush/eraser (`<2ms` dirty-rect GPU upload), and **PSD flatting layer extraction** (`ag-psd`, up to 16 visible non-empty layers). Client-side WebGPU SAM2 remains on the experimental post-v1.0 roadmap.
  - **9:16 & 16:9 Triage Card** generator with before/after comparison and optical diagnostic stamps.
- **Game Art Color Lab**:
  - Dual-layer draggable **Background + Sprite/UI** silhouette separation stage (`<8ms` live drag evaluation with perimeter melt-risk halos).
  - Synced CVD (Protanopia, Deuteranopia, Tritanopia, TN 65% sRGB, Sunlight glare) and 15% squint mini-monitors.
  - **6 Atmospheric Mood Keys** (`morning-cool`, `noon-hard`, `dusk-warm-gold`, `rainy-neon`, `snow-diffuse`, `eerie-blood-moon`) and 3-way OKLab shadow/midtone/highlight grading.
- **Renderer, Worker, Storage & Workflow**:
  - WebGL2 real-time grading engine (`ChromaRenderer`) with automatic Canvas2D/headless fallback and ISO 3664 neutral studio matte (`#3A3A3A` / `#808080`).
  - Off-thread Web Worker diagnostic client with latest-wins cancellation and background OKLab field caching.
  - Local IndexedDB persistence for projects, variants, snapshots, and custom packs; PWA offline manifest & service worker.
  - **Visual Pack Studio**, **Streamer Mode** (3-step critique snapshots), **EN / 中文 / 日本語** i18n, and optional **BYO AI Coach** (OpenAI / Gemini / Claude / Ollama) strictly locked to `Sanitized JSON-Only` (`containsRawPixels: false`) with deterministic offline fallback.

---

## [0.3.0] - 2026-12-07

### Added
- **Diagnostic Rule Engine (`@chromalint/rule-engine`)**:
  - Decoupled Character Color Engine and Game Art Readability Engine emitting schema-valid `DiagnosticReport` documents (`privacyMode: "sanitized-json-only"`, `containsRawPixels: false`) plus actionable `FixPrescription` recommendations and spatial overlay buffers.
  - Live `<8ms` dual-layer silhouette evaluation fast-path for interactive sprite dragging.
  - 6 deterministic OKLab Mood Key presets shared between live preview and 3D LUT export.
  - 4 pure-TypeScript procedural 10-second triage demo cases (`case-merged-hair-collar`, `case-neon-accessory-hijack`, `case-muddy-greyscale-shadow`, `case-sprite-background-melt`).
- **Headless CLI (`@chromalint/cli`)**:
  - `chromalint check` supporting single PNGs, recursive batch directories, `--demo`, `--mode`, `--pack`, `--bg`, `--offset-x`/`--offset-y`/`--scale`, `--format text|json|markdown`, and `--fail-on error|warning|none`.
  - `chromalint validate-pack` for strict Zod validation of single packs or entire registry directories.
  - `chromalint export-lut` for generating `.cube`, Godot 4 Strip PNG, and Unity URP Flipped-Green-Axis Strip PNG 3D LUTs from built-in Mood Keys.

---

## [0.2.0] - 2026-12-07

### Added
- **Perceptual Color Science Core (`@chromalint/color-core`)**:
  - Pure-TypeScript, DOM-free OKLab/OKLCH color conversions and lightness-preserving gamut clipping (`gamutClipPreserveL`).
  - CVD simulation (Protanopia, Deuteranopia, Tritanopia), Multi-Otsu 3/5-band value grouping, Scharr equal-luminance contour merge detection, multi-scale chroma saliency & FCI, 60-30-10 K-means++ clustering, shadow hue-shift & muddiness analysis, OKLab gamut convex hull & harmony fitting, and dual-layer sprite silhouette separation.
- **Production Palette & LUT I/O (`@chromalint/palette-io`)**:
  - Pure-TS lossless RGBA & Indexed PNG decoder/encoder.
  - Swatch codecs for Adobe `.ase`, Photoshop `.aco`, GIMP/Aseprite `.gpl`, Godot `.tres`, CSS custom properties, and W3C-style Design Tokens JSON.
  - 1D Palette Swap LUT PNG + metadata + ready-to-paste Godot 4 (`.gdshader`) and Unity URP (`.shader`) swap shaders, plus Indexed PNG palette remapping.
  - 3D LUT exporters for 33-pt Adobe `.cube`, Godot 4 Horizontal Strip PNG, and Unity URP Flipped-Green-Axis Strip PNG.

---

## [0.1.0] - 2026-12-07

### Added
- **Monorepo Scaffold & Contracts**: Initialized pnpm TypeScript monorepo (`tsconfig.base.json`, `vitest.workspace.ts`, [`docs/CONTRACTS.md`](./docs/CONTRACTS.md)), Apache-2.0 code license ([`LICENSE`](./LICENSE)), CC-BY-4.0 content license ([`registry/LICENSE-CONTENT`](./registry/LICENSE-CONTENT)), [`CONTRIBUTING.md`](./CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md), and [`.env.example`](./.env.example).
- **Strict Pack Schema (`@chromalint/pack-schema`)**: Zod schemas and `validatePack`/`parsePack` validators for `StyleRulePack`, `DiagnosticCasePack`, `FactionBiomePack`, `DiagnosticReport`, `MaskAtlasMetadata`, `ProjectSnapshot`, and `RegistryIndex`.
- **Community Pack Registry (`registry/`)**: Shipped 15 validated CC-BY-4.0 starter packs indexed in [`registry/index.json`](./registry/index.json):
  - 7 Style Packs (`ghibli-daylight`, `cyberpunk-neon`, `pico8-pixel`, `anime-cel-pastel`, `dark-fantasy-grim`, `cozy-indie-isometric`, `tactical-shooter-readability`).
  - 4 Diagnostic Case Packs (`case-merged-hair-collar`, `case-neon-accessory-hijack`, `case-muddy-greyscale-shadow`, `case-sprite-background-melt`).
  - 4 Faction/Biome Packs (`faction-crimson-vs-cobalt`, `faction-forest-vs-void`, `faction-sun-empire-vs-frost`, `faction-cvd-safe-quad`).
