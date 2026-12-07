# Community Pack Authoring Guide

ChromaLint's open palette and diagnostic ecosystem lives in [`registry/`](../registry/) as lightweight, human-readable JSON packs licensed under **CC-BY-4.0** (see [`registry/LICENSE-CONTENT`](../registry/LICENSE-CONTENT)).

Whether you are a character illustrator, pixel artist, technical artist, or indie game developer, you can author and share three kinds of packs:

| Pack Kind | Directory | What It Powers |
| :--- | :--- | :--- |
| **Style Rule Pack** (`kind: "style"`) | `registry/style-packs/<id>.pack.json` | Objective OKLab optical thresholds, 3-way lighting tint presets, and recommended Gamut Mask envelopes for both Character and Game Art Labs. |
| **Diagnostic Case Pack** (`kind: "case"`) | `registry/case-packs/<id>.pack.json` | Interactive 10-second triage challenges with annotated flaw pins, target repair sliders, and pass criteria. |
| **Faction / Biome Pack** (`kind: "faction"`) | `registry/faction-packs/<id>.pack.json` | Multi-faction/team palette systems, CVD-safe notes, biome ambient lighting, shadow hue-shift curves, and 1D Palette Swap LUT row mappings. |

> **No Git or CLI required!** You can build and export a valid `.pack.json` directly inside ChromaLint's built-in **Visual Pack Studio**, then submit it through our zero-code [Community Pack Submission Form](../.github/ISSUE_TEMPLATE/pack-submission.yml) on GitHub Issues.

---

## 1. Authoring Rules & CC-BY-4.0 Attribution

Every pack in `registry/` is validated strictly by `@chromalint/pack-schema` (Zod) in CI and must satisfy these core rules:

1. **Explicit CC-BY-4.0 license**: Every pack MUST set `"license": "CC-BY-4.0"`.
2. **Machine-readable attribution**: Every pack MUST include an `author` object:
   ```json
   "author": {
     "name": "Your Name or Studio",
     "handle": "@your-handle",
     "url": "https://your-portfolio-or-game-page.example"
   }
   ```
   (`url` is optional, but strongly encouraged so users can discover your art or game.)
3. **Kebab-case IDs & matching filenames**: `id` must match `/^[a-z0-9]+(?:-[a-z0-9]+)*$/` (2–80 chars) and match the filename `<id>.pack.json`.
4. **Semantic versioning**: `version` must be valid semver (e.g., `"1.0.0"`).
5. **Multilingual support (`i18n`)**: `StyleRulePack` requires at least one locale entry under `i18n` (BCP-47 keys such as `"en"`, `"zh-CN"`, `"ja"`). `Case` and `Faction` packs support `i18n` optionally.
6. **Zero raw pixels & zero local paths**: Packs describe optical rules, coordinates, and swatches only—never embed base64 artwork, NDA assets, OS paths (`C:\...` or `/Users/...`), or credentials.
7. **Strict schema**: Unknown keys are rejected (`.strict()`). Always validate with the CLI before opening a PR.

---

## 2. Pack Formats & Examples

### A. Style Rule Pack (`registry/style-packs/<id>.pack.json`)

Style packs define optical reference ranges rather than rigid "right/wrong" grades. Look at [`registry/style-packs/ghibli-daylight.pack.json`](../registry/style-packs/ghibli-daylight.pack.json) for a full reference.

```json
{
  "kind": "style",
  "id": "watercolor-storybook",
  "name": "Watercolor Storybook Daylight",
  "description": "Soft translucent washes with airy parchment highlights, dusty cobalt shadows, and restrained natural chroma.",
  "i18n": {
    "en": {
      "name": "Watercolor Storybook Daylight",
      "description": "Soft translucent washes with airy parchment highlights and dusty cobalt shadows."
    },
    "zh-CN": {
      "name": "绘本水彩日光",
      "description": "轻盈透明水彩叠色：柔和纸白高光、雾钴蓝阴影与克制自然彩度。"
    }
  },
  "author": {
    "name": "Hana Sato",
    "handle": "@hanasato",
    "url": "https://example.com/hanasato"
  },
  "license": "CC-BY-4.0",
  "version": "1.0.0",
  "mode": "both",
  "tags": ["watercolor", "storybook", "cozy", "daylight"],
  "thresholds": {
    "valueGroupingMinEta": 0.76,
    "contourMergeMaxRatio": 0.05,
    "highChromaRange": [0.02, 0.14],
    "balance603010MaxDeviation": 0.16,
    "shadowMinHueShiftDegPerL": 22,
    "shadowMaxMuddinessRatio": 0.12,
    "gamutAreaRange": [0.12, 0.34],
    "preferredHarmony": "analogous",
    "acceptedHarmonies": ["analogous", "split-complementary"],
    "gameSilhouetteMinDeltaL": 0.15,
    "gameSilhouetteMaxMeltRatio": 0.14,
    "gameCvdMinDeltaE": 0.11,
    "gameLightingCoherenceMin": 0.72
  },
  "presets": {
    "threeWayTint": {
      "shadow": {
        "hex": "#4A6185",
        "oklch": { "L": 0.49, "C": 0.07, "h": 256 },
        "weight": 0.3
      },
      "midtone": {
        "hex": "#C9B99B",
        "oklch": { "L": 0.78, "C": 0.05, "h": 84 },
        "weight": 0.45
      },
      "highlight": {
        "hex": "#FAF3E0",
        "oklch": { "L": 0.96, "C": 0.03, "h": 92 },
        "weight": 0.25
      },
      "strength": 0.32
    },
    "gamutMask": {
      "shape": "polygon",
      "polygon": [
        { "a": -0.11, "b": 0.11 },
        { "a": 0.08, "b": 0.14 },
        { "a": 0.12, "b": 0.02 },
        { "a": -0.02, "b": -0.12 },
        { "a": -0.10, "b": -0.04 }
      ],
      "description": "Warm ochre-to-dusty-blue storybook gamut excluding electric neons."
    }
  }
}
```

Key field notes:
- `mode`: `"character" | "game" | "both"`
- `preferredHarmony` / `acceptedHarmonies`: `"monochromatic" | "analogous" | "complementary" | "split-complementary" | "triadic" | "any"`
- `gamutMask.shape`: `"circle" | "ellipse" | "polygon" | "wedge"` (when `"polygon"`, provide at least 3 `{ a, b }` vertices in `[-0.5, 0.5]`)
- `oklch`: `L ∈ [0, 1]`, `C ∈ [0, 0.5]`, `h ∈ [0, 360)`

---

### B. Diagnostic Case Pack (`registry/case-packs/<id>.pack.json`)

Diagnostic Case Packs power interactive 10-second color triage drills. Each case must specify either `proceduralCaseId` (for built-in procedural generators) or `assetRef` (clean relative asset paths without `..` or absolute roots). See [`registry/case-packs/case-merged-hair-collar.pack.json`](../registry/case-packs/case-merged-hair-collar.pack.json) for a live example.

```json
{
  "kind": "case",
  "id": "case-pastel-rim-washout",
  "name": "Over-Bright Rim Highlight Washout",
  "description": "Character portrait where high-value armor and pale hair compress into the same upper lightness band.",
  "i18n": {
    "en": {
      "name": "Over-Bright Rim Highlight Washout",
      "description": "Restore separation between pale hair and white armor trim."
    },
    "zh-CN": {
      "name": "高明度发色与白甲粘连",
      "description": "修复浅发色与高光白甲明度过于接近导致的轮廓发虚问题。"
    }
  },
  "author": {
    "name": "Hana Sato",
    "handle": "@hanasato"
  },
  "license": "CC-BY-4.0",
  "version": "1.0.0",
  "mode": "character",
  "difficulty": "beginner",
  "stylePackId": "anime-cel-pastel",
  "proceduralCaseId": "proc-merged-hair-collar",
  "intentionalFlaws": [
    {
      "id": "hair-armor-seam",
      "pin": { "x": 0.48, "y": 0.42, "radius": 0.08, "label": "Hair / Shoulder Seam" },
      "flawType": "contour-merge",
      "title": "Equal-Luminance Hair & Shoulder Trim",
      "rationale": "Both materials sit near L = 0.88, erasing the shoulder silhouette when squinted.",
      "targetSlider": "region.collar.lightnessOffset",
      "targetPassScore": 84
    }
  ],
  "passCriteria": {
    "minOverallScore": 82,
    "maxErrorCount": 0,
    "requiredChecks": ["contour-merge", "value-grouping"],
    "targetMetrics": {
      "value.contourMergeRatio": { "max": 0.045 },
      "value.eta": { "min": 0.75 }
    }
  },
  "tags": ["10s-triage", "character", "contour-merge"]
}
```

Supported `flawType` literals:
`"contour-merge"`, `"value-flatness"`, `"chroma-hijack"`, `"focus-competition"`, `"balance-603010"`, `"shadow-dead-black"`, `"shadow-muddy"`, `"gamut-outlier"`, `"silhouette-melt"`, `"cvd-collision"`, `"lighting-incoherence"`.

---

### C. Faction / Biome Pack (`registry/faction-packs/<id>.pack.json`)

Faction & Biome Packs encode game-ready team palettes that export straight to 1D Palette Swap LUT PNGs + Godot 4 / Unity URP shaders. See [`registry/faction-packs/faction-crimson-vs-cobalt.pack.json`](../registry/faction-packs/faction-crimson-vs-cobalt.pack.json) for a full reference.

Requirements enforced by `FactionBiomePackSchema`:
- At least 2 factions (`factions.length` in `2..16`), each with 3–16 swatches (`baseColors`).
- Every faction MUST have a **unique** integer `swapPaletteRow` (`0..255`).
- Supported faction `role` values: `"protagonist"`, `"antagonist"`, `"neutral"`, `"ally"`, `"enemy"`, `"hazard"`, `"interactable"`, `"player-1"`, `"player-2"`, `"player-3"`, `"player-4"`.
- Supported swatch `role` values: `"primary"`, `"secondary"`, `"accent"`, `"neutral"`, `"shadow"`, `"highlight"`.
- `shadowHueShiftCurve` must contain 2–12 points with **strictly increasing `L`** values (`L ∈ [0, 1]`, `hueShiftDeg ∈ [-180, 180]`, `chromaScale ∈ [0, 2]`).
- `gamutPolygon` must contain 3–24 OKLab `(a, b)` vertices.

---

## 3. Registering Your Pack in `registry/index.json`

When contributing via Pull Request, add an entry to `registry/index.json` under `"packs"`:

```json
{
  "id": "watercolor-storybook",
  "kind": "style",
  "name": "Watercolor Storybook Daylight",
  "path": "style-packs/watercolor-storybook.pack.json",
  "version": "1.0.0",
  "license": "CC-BY-4.0",
  "authorHandle": "@hanasato",
  "mode": "both",
  "tags": ["watercolor", "storybook", "cozy", "daylight"]
}
```

Rules for `registry/index.json`:
- `(kind, id)` pairs must be unique across the catalog.
- `path` must match `^(style-packs|case-packs|faction-packs)/[a-z0-9-]+\.pack\.json$`.
- `version`, `license`, and `authorHandle` should match your pack JSON.

---

## 4. Validating Locally

From the repository root, build once and validate either your single file or the entire `registry/`:

```bash
pnpm install
pnpm build

# Validate a single pack file (auto-infers kind from JSON / path)
node packages/cli/dist/bin.js validate-pack registry/style-packs/watercolor-storybook.pack.json

# Validate the entire registry (all packs + registry/index.json)
node packages/cli/dist/bin.js validate-pack registry

# Run pack-schema catalog integrity unit tests
pnpm --filter @chromalint/pack-schema test
```

You can also test a Style Rule Pack immediately against built-in procedural demo cases or your own PNGs:

```bash
node packages/cli/dist/bin.js check --demo case-merged-hair-collar --pack registry/style-packs/watercolor-storybook.pack.json
```

---

## 5. Submitting Your Pack

Choose whichever workflow fits you best:

1. **Zero-Code GitHub Issue (Recommended for Artists)**:
   - Design and export your `.pack.json` in ChromaLint's **Visual Pack Studio**.
   - Open a new issue using the **Community Pack Submission** template ([`.github/ISSUE_TEMPLATE/pack-submission.yml`](../.github/ISSUE_TEMPLATE/pack-submission.yml)), fill in your author handle & portfolio URL, and paste the JSON.
   - A maintainer will run schema validation and merge your pack with full CC-BY-4.0 attribution.
2. **Pull Request (For Developers & Technical Artists)**:
   - Place your file in `registry/<kind>-packs/<id>.pack.json` and register it in `registry/index.json`.
   - Run `node packages/cli/dist/bin.js validate-pack registry` and `pnpm --filter @chromalint/pack-schema test`.
   - Open a Pull Request—GitHub Actions CI will automatically run the full validation suite.
