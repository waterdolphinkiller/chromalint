# ChromaLint Web Engine Contracts (`docs/WEB_CONTRACTS.md`)

> **Compaction Anchor for `ui-coder` (Wave 2b)**: Concise, exact API reference for the `@chromalint/web` client engine, WebGL2 renderer, Web Worker diagnostics, Zustand store, segmentation, storage, BYO AI, Triage Card, Blind Tournament, offline pack registry, and export helpers.

---

## 1. Path Aliases & Styling Setup

- Vite & TS aliases (`apps/web/vite.config.ts`, `apps/web/tsconfig.json`):
  - `@/*` -> `apps/web/src/*`
  - `@registry/*` -> `registry/*`
- Tailwind CSS v3.4 (`tailwind.config.js` + `postcss.config.js`) custom tokens (ISO 3664 Studio Neutral Gray, `C=0`):
  - `bg-matte-dark` (`#3A3A3A`), `bg-matte-gray18` (`#808080`)
  - `studio.*`: `bg` (`#2B2B2B`), `panel` (`#2B2B2B`), `surface` (`#333333`), `border` (`#444444`), `text` (`#D8D8D8`), `muted` (`#9A9A9A`), `accent` (`#7A8F9E`), `warn` (`#D99B26`), `danger` (`#D9534F`), `ok` (`#4CAF7D`).
- `apps/web/index.html` loads `/src/main.tsx` and registers PWA metadata (`/manifest.webmanifest`, `/icon.svg`, `/sw.js`).

---

## 2. Zustand Studio Store (`src/store/studioStore.ts`)

Hook: `useStudioStore` (Zustand v5 with `subscribeWithSelector` middleware).

### Core Types
- `ActiveLab = 'character' | 'game'`
- `DisclosureTier = 'L1' | 'L2' | 'L3'`
- `CanvasMatte = '#3A3A3A' | '#808080'`
- `MaskTool = 'none' | 'eyedropper' | 'wand' | 'brush' | 'eraser'` (also exported as `SegmentTool`)
- `VariantSlot = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H'`
- `GradingSnapshot = { global: GradeParams; softSelection: SoftSelectionParams; regions: Record<number, RegionGradeParams>; threeWay: ThreeWayLightingParams; gamutMask: GamutMaskState }`
- `CharacterVariant = { id, slot, label, createdAt, grading, thumbnailDataUrl?, score? }`
- `StreamerStepSnapshot = { stepIndex: 0 | 1 | 2; label; note?; grading; overlayMode; thumbnailDataUrl?; capturedAt }`
- `SubViewSwatch = { hex, L, C, h, areaRatio }`

### Key State Slices
- **Shell**: `projectId`, `projectName`, `activeLab`, `disclosureTier`, `canvasMatte`, `locale` (`'zh' | 'en' | 'ja'`)
- **Buffers & Masks**: `mainImage`, `backgroundImage`, `maskAtlas`, `maskVersion`, `maskRegions` (`MaskRegionMeta[]`), `activeMaskRegionId`, `activeMaskTool`, `brushRadiusPx`, `brushHardness`, `wandTolerance`
- **Game Art Dual-Layer**: `spriteTransform` (`{ offsetX, offsetY, scale }`), `liveSilhouette` (`LiveSilhouetteEvaluation | null`), `haloPoints` (`HaloPoint[]`), `subViewImage`, `subViewPalette` (`SubViewSwatch[]`)
- **Grading + Undo/Redo (20-step cap)**: `grading`, `historyPast`, `historyFuture`
- **Character Variants**: `variants` (max 8, A–H), `activeVariantId`, `compareVariantIds`, `matrixCompareOpen`
- **Game Mood Keys**: `activeMoodKeyId` (`MoodKeyId | null`), `moodKeyIntensity` (`0..1`)
- **Blind Tournament**: `tournament` (`BlindTournamentState | null`)
- **Viewport / Proofing / Streamer**: `overlayMode`, `squintEnabled`, `cvdMode`, `splitMode`, `splitRatio`, `flashOriginal`, `streamerMode`, `streamerSteps` (`[Step0, Step1, Step2]`), `activeStreamerStep`
- **Diagnostics & Packs**: `diagnosticResult` (`DiagnosticRunResult | null`), `diagnosticLoading`, `selectedPinIssueId`, `activeStylePackId` (default `'ghibli-daylight'`), `activeCasePackId`, `activeFactionPackId`, `customPacks`, `packStudioDraft`
- **BYO AI & Rationale Pill**: `byoAiConfig`, `aiCritique`, `aiCritiqueLoading`, `rationaleText`, `rationaleSeq`

### Key Actions
- Shell: `setActiveLab`, `setDisclosureTier`, `setCanvasMatte`, `toggleCanvasMatte`, `setLocale`, `setProjectMeta`
- Images/Masks: `setMainImage(img, label?)`, `setBackgroundImage(img)`, `setMaskAtlas(atlas, regions?)`, `bumpMaskVersion()`, `setActiveMaskRegionId`, `setActiveMaskTool`, `setBrushSettings(radiusPx, hardness?)`, `setWandTolerance`, `loadDemoCase(caseId: DemoCaseId)`
- Dual-Layer: `setSpriteTransform(patch)`, `resetSpriteTransform()`, `setLiveSilhouette(evalResult)`, `setSubViewImage(img)`
- Grading: `pushHistoryCheckpoint()`, `setGlobalGrade(patch, recordHistory?)`, `setSoftSelection(patch, recordHistory?)`, `setRegionGrade(regionId, patch, recordHistory?)`, `toggleRegionLock(regionId)`, `setThreeWayLighting(patch, recordHistory?)`, `setGamutMask(patch, recordHistory?)`, `resetGrading()`, `undo()`, `redo()`
  - Tip for 60fps slider drag: call `pushHistoryCheckpoint()` on `onPointerDown`, then pass `recordHistory = false` on `onChange`!
- Variants: `createVariant(label?, thumb?)`, `forkVariant(sourceId, label?)`, `duplicateVariant(sourceId)`, `selectVariant(id)`, `updateVariantMeta(id, patch)`, `deleteVariant(id)`, `toggleCompareVariant(id)`, `setMatrixCompareOpen(open)`
- Mood Keys: `applyMoodKey(id: MoodKeyId | null, intensity?)`
- Tournament: `startBlindTournament(entries, seed?)`, `voteBlindTournament(matchId, winnerBlindId)`, `closeBlindTournament()`
- Proofing/Streamer: `setOverlayMode`, `setSquintEnabled`, `toggleSquint`, `setCvdMode`, `setSplitMode`, `setSplitRatio`, `setFlashOriginal`, `setStreamerMode`, `captureStreamerStep(stepIndex, label, note?, thumb?)`, `applyStreamerStep(stepIndex)`, `clearStreamerSteps()`
- Diagnostics/Packs/AI: `setDiagnosticResult`, `setDiagnosticLoading`, `setSelectedPinIssueId`, `setActiveStylePack(packId, applyPresetTint?)`, `setActiveCasePack`, `setActiveFactionPack`, `upsertCustomPack`, `setPackStudioDraft`, `setByoAiConfig`, `setAiCritique`, `setAiCritiqueLoading`, `showRationale(msg)`, `clearRationale()`
- Renderer bridge: `getRenderParams(timeSec?: number): RenderParams`

---

## 3. WebGL2 Renderer (`src/gl/ChromaRenderer.ts`)

Class: `new ChromaRenderer(canvas?: HTMLCanvasElement | null)`
- `backend: 'webgl2' | 'canvas2d' | 'headless'` (automatic fallback when WebGL2 is unavailable!)
- `setMainImage(rgba, width, height)`
- `setBackgroundImage(rgba | null, width?, height?)`
- `setMaskAtlas(rgba | null, width?, height?)`
- `updateMaskRegion(dirtyRect, patchRgba)` — fast `<2ms` `gl.texSubImage2D` dirty-rect upload
- `getSceneDimensions()` -> `{ width, height }`
- `render(params: RenderParams)`
- `renderToRgba(params: RenderParams, targetWidth?, targetHeight?)` -> `ImageBuffer` (`{ data: Uint8ClampedArray, width, height }`)
- `dispose()`

Shared types & CPU helpers:
- `OverlayMode = 'normal' | 'value-3' | 'value-5' | 'contour-merge' | 'saliency-heatmap' | 'squint'`
- `ProofingCvdMode = 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia' | 'tn65srgb' | 'sunlight'`
- `SplitMode = 'off' | 'vertical' | 'horizontal' | 'diagonal'`
- `createGradingTransformFn(params)` -> `(r, g, b) => [r, g, b]` for 3D LUT generation
- `gradeSrgbCpu`, `renderBuffersCpu`, `DEFAULT_RENDER_PARAMS`, `DEFAULT_GRADE_PARAMS`

---

## 4. Off-Thread Worker Diagnostics (`src/lib/diagnosticClient.ts`)

- `getDiagnosticClient()` -> singleton `DiagnosticClient` (runs `src/workers/diagnostic.worker.ts` with latest-wins cancellation and automatic same-thread fallback in SSR/Vitest).
- `client.analyze(input: DiagnosticInput): Promise<DiagnosticRunResult>` (throws `DiagnosticCancelledError` when superseded by a newer call)
- `client.setBackground(rgba, width, height): Promise<void>` (caches background `OklabField` in worker)
- `client.evaluateLiveSilhouette(fgRgba, fgW, fgH, placement, stylePack?): Promise<LiveSilhouetteEvaluation>` (`<8ms` drag target)

---

## 5. Segmentation (`src/lib/segmentation.ts`)

Local-first L1 + L2 segmentation toolkit (zero model downloads):
- `createMaskAtlas(width, height)` -> `ImageBuffer` (`R = regionId 1..16`, `G = weight 0..255`)
- `clearMaskAtlas(maskData)` -> clears region IDs & weights in-place
- `pickSoftSelectionAt(rgba, width, height, x, y, sampleRadiusPx?)` -> `{ selection: SoftSelectionParams, sampleHex }` (L1 OKLab soft-selection eyedropper)
- `magicWandFloodFill(rgba, width, height, maskData, startX, startY, regionId, options?)` -> `{ dirtyRect, patchRgba, affectedPixels }` (L2 OKLab Magic Wand)
- `paintMaskBrush(maskData, width, height, cx, cy, radiusPx, regionId, options?)` -> `{ dirtyRect, patchRgba, affectedPixels }` (L2 circular brush/eraser)
- `paintMaskStroke` / `paintMaskLine(maskData, width, height, x0, y0, x1, y1, radiusPx, regionId, options?)` -> `{ dirtyRect, patchRgba, affectedPixels }` (L2 dirty-rect stroke interpolation)
- `extractPsdFlattingLayers` / `extractPsdLayers(arrayBufferOrUint8Array)` -> `{ composite, maskAtlas, regions: MaskRegionMeta[], layerCountTotal }` (via `ag-psd`, extracts up to 16 visible non-empty layers)

> **Roadmap (Experimental / Post-v1.0)**: Client-side WebGPU SAM2 point-prompt segmentation is planned for a post-v1.0 experimental release and is intentionally not shipped in v1.0.

---

## 6. Offline Pack Registry (`src/lib/registry.ts`)

All 15 `registry/**/*.pack.json` packs statically bundled (0 network requests):
- `REGISTRY_INDEX`, `STYLE_PACKS` (7), `CASE_PACKS` (4), `FACTION_PACKS` (4)
- `getStylePackById(id, customPacks?)`, `getCasePackById(id, customPacks?)`, `getFactionPackById(id, customPacks?)`
- `getLocalizedPackText(pack, locale)` -> `{ name, description }`
- `stylePackToThreeWayLighting(pack)`, `moodKeyToRenderGrading(preset)`

---

## 7. Export Helpers (`src/lib/export-helpers.ts`)

- Palette builders: `paletteDocumentFromReport(report, name?)`, `paletteDocumentFromFactionPack(pack)`
- Swatch downloads: `exportPaletteAse`, `exportPaletteAco`, `exportPaletteGpl`, `exportPaletteGodotTres`, `exportPaletteCss`, `exportPaletteDesignTokensJson`
- 1D Swap LUT & Shaders: `build1DPaletteSwapBundle`, `export1DPaletteSwapBundle`, `exportFactionSwapLut(pack, triggerDownload?)` (`.png` + `.meta.json` + Godot 4 `.gdshader` + Unity URP `.shader`)
- Indexed Remap: `exportIndexedPaletteRemap(image, sourcePalette, targetPalette, baseFilename?, options?, download?)`
- 3D LUTs: `export3DLutCube` (33-pt `.cube`), `export3DLutGodotStrip`, `export3DLutUnityUrpStrip` (Flipped-Green Axis), `export3DLutForMoodKey(moodKeyId, format)`, `export3DLutForGradeParams(renderParams, format, name?)`
- Images/Thumbnails: `exportImagePng(image, filename?)`, `rgbaBufferToDataUrl(image)`

---

## 8. Triage Card, Blind Tournament, BYO AI & Local DB

- **Triage Card (`src/lib/triage-card.ts`)**:
  - `generateTriageCard({ aspect: '9:16' | '16:9', before, after, report, title?, stylePackName?, authorHandle?, locale? })` -> `Promise<{ blob, dataUrl, width, height, stamps }>`
  - `extractDiagnosticStamps(report)`
- **Blind Tournament (`src/lib/blind-tournament.ts`)**:
  - `createBlindTournament(entries, seed?)`, `recordTournamentVote(state, matchId, winnerBlindId)`, `resolveBlindContestant(state, blindId)`
  - `exportBlindVoteHtml(entries, { title?, subtitle?, seed? })` -> self-contained offline HTML string
- **BYO AI (`src/lib/byo-ai.ts`)**:
  - `requestAiCritique(report, config)` — enforces `DiagnosticReportSchema` (`containsRawPixels: false`), supports `'offline' | 'openai' | 'gemini' | 'claude' | 'ollama'`, falls back to deterministic localized offline coach when no API key is set!
  - `saveByoAiKey(provider, key, rememberKey)`, `loadByoAiKey(provider)`, `clearByoAiKey(provider)` (`rememberKey: false` default -> session memory only)
- **IndexedDB (`src/lib/db.ts`)**:
  - Projects: `saveProject`, `getProject`, `listProjects`, `deleteProject`
  - Variants: `saveVariant`, `listVariantsByProject`, `deleteVariant`
  - Custom Packs: `saveCustomPack`, `listCustomPacks`, `deleteCustomPack`
  - Snapshots: `saveSnapshot`, `listSnapshots`, `deleteSnapshot`
