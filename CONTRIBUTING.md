# Contributing to ChromaLint

Thank you for your interest in contributing to **ChromaLint**, an open-source, local-first 2D character and game art color triage and production workbench.

## Repository Structure

ChromaLint is a pnpm TypeScript monorepo:

- `packages/pack-schema` (`@chromalint/pack-schema`) — Strict Zod schemas and validators for Style Rule Packs, Diagnostic Case Packs, Faction/Biome Packs, Diagnostic Reports, Mask Atlases, and Project Snapshots.
- `packages/color-core` (`@chromalint/color-core`) — Pure-TypeScript OKLab/OKLCH color science, CVD simulation, Multi-Otsu value grouping, Scharr contour merging, chroma saliency, 60-30-10 clustering, shadow diagnostics, gamut hulls, and sprite-vs-background silhouette analysis.
- `packages/palette-io` (`@chromalint/palette-io`) — Pure-TypeScript lossless PNG codec, `.ase`/`.aco`/`.gpl`/`.tres`/CSS/tokens codecs, 1D Palette Swap LUTs + Godot 4 / Unity URP shaders, and 3D `.cube` / Godot / Unity URP LUT exporters.
- `packages/rule-engine` (`@chromalint/rule-engine`) — Diagnostic rule runner combining `@chromalint/color-core` metrics with `@chromalint/pack-schema` rule packs.
- `packages/cli` (`@chromalint/cli`) — Headless local CLI for CI color linting, batch triage, and sanitized JSON reporting.
- `apps/web` (`@chromalint/web`) — Local-first interactive browser workbench.
- `registry/` — Community Style, Diagnostic Case, and Faction/Biome packs licensed under CC-BY-4.0.

See [docs/CONTRACTS.md](docs/CONTRACTS.md) for package contracts, shared types, and build/test commands.

## Local Setup

Requirements:
- Node.js `>= 20`
- pnpm `>= 9`

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

## Contributing a Community Pack

1. Choose the pack directory under `registry/`:
   - `registry/style-packs/<id>.pack.json`
   - `registry/case-packs/<id>.pack.json`
   - `registry/faction-packs/<id>.pack.json`
2. Include `"license": "CC-BY-4.0"` and accurate `author` attribution.
3. Register the pack in `registry/index.json`.
4. Run `pnpm --filter @chromalint/pack-schema test` to verify your pack passes strict Zod validation and catalog integrity checks.

## Code Guidelines

- Keep core packages (`pack-schema`, `color-core`, `palette-io`, `rule-engine`) **DOM-free** so they run identically in Node.js, Web Workers, and browsers.
- Never commit secrets, personal tokens, or machine-specific file paths.
- Maintain strict TypeScript (`pnpm typecheck` must exit with 0 errors) and add Vitest unit tests for every new feature or bug fix.
- All code contributions are licensed under **Apache-2.0**; all `registry/` pack contributions are licensed under **CC-BY-4.0**.
