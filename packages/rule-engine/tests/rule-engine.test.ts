import { describe, expect, it } from 'vitest';
import { rgbaToOklabField } from '@chromalint/color-core';
import { validatePack } from '@chromalint/pack-schema';
import {
  CharacterDiagnosticEngine,
  DEMO_CASE_IDS,
  GameArtDiagnosticEngine,
  MOOD_KEY_LIST,
  MOOD_KEY_PRESETS,
  applyMoodKeyRgb,
  createMoodKeyTransform,
  evaluateLiveSilhouette,
  generateDemoCase,
  getMoodKeyPreset,
  runDiagnostics,
} from '../src/index.js';

describe('@chromalint/rule-engine — Demo Cases & Schema Validation', () => {
  it('generates all 4 built-in procedural demo cases with valid buffers and schema-valid reports', () => {
    expect(DEMO_CASE_IDS).toHaveLength(4);

    for (const caseId of DEMO_CASE_IDS) {
      const assets = generateDemoCase(caseId);
      expect(assets.foreground.rgba.length).toBe(
        assets.foreground.width * assets.foreground.height * 4,
      );

      const result = runDiagnostics({
        mode: assets.mode,
        rgba: assets.foreground.rgba,
        width: assets.foreground.width,
        height: assets.foreground.height,
        background: assets.background,
        placement: assets.defaultPlacement,
        label: assets.id,
      });

      const validation = validatePack('report', result.report);
      expect(
        validation.ok,
        `Report schema validation failed for ${caseId}: ${!validation.ok ? JSON.stringify(validation.errors) : ''}`,
      ).toBe(true);

      expect(result.report.privacyMode).toBe('sanitized-json-only');
      expect(result.report.containsRawPixels).toBe(false);
      expect(result.report.mode).toBe(assets.mode);

      // Verify every documented flaw is triggered!
      const detectedFlaws = new Set(result.report.issues.map((i) => i.flawType));
      for (const expectedFlaw of assets.expectedFlaws) {
        expect(
          detectedFlaws.has(expectedFlaw),
          `Expected demo case "${caseId}" to trigger flaw "${expectedFlaw}", got: [${[...detectedFlaws].join(', ')}]`,
        ).toBe(true);
      }

      // Verify all pins are normalized in [0, 1]
      for (const issue of result.report.issues) {
        for (const pin of issue.pins) {
          expect(pin.x).toBeGreaterThanOrEqual(0);
          expect(pin.x).toBeLessThanOrEqual(1);
          expect(pin.y).toBeGreaterThanOrEqual(0);
          expect(pin.y).toBeLessThanOrEqual(1);
        }
      }

      expect(result.prescriptions.length).toBeGreaterThan(0);
    }
  });

  it('case-merged-hair-collar triggers contour-merge, chroma-hijack, and shadow-dead-black', () => {
    const assets = generateDemoCase('case-merged-hair-collar');
    const engine = new CharacterDiagnosticEngine();
    const res = engine.analyze({
      rgba: assets.foreground.rgba,
      width: assets.foreground.width,
      height: assets.foreground.height,
      label: assets.id,
    });

    const flaws = new Set(res.report.issues.map((i) => i.flawType));
    expect(flaws.has('contour-merge')).toBe(true);
    expect(flaws.has('chroma-hijack')).toBe(true);
    expect(flaws.has('shadow-dead-black')).toBe(true);
    expect(res.report.metrics.value.contourMergeRatio).toBeGreaterThan(0.055);
    const chromaIssue = res.report.issues.find((i) => i.flawType === 'chroma-hijack');
    expect(chromaIssue).toBeDefined();
    expect(chromaIssue!.metricValue).toBeGreaterThan(chromaIssue!.threshold);
  });

  it('case-neon-accessory-hijack triggers chroma-hijack and focus-competition with >=4 peaks', () => {
    const assets = generateDemoCase('case-neon-accessory-hijack');
    const res = runDiagnostics({
      mode: 'character',
      rgba: assets.foreground.rgba,
      width: assets.foreground.width,
      height: assets.foreground.height,
      label: assets.id,
    });

    const flaws = new Set(res.report.issues.map((i) => i.flawType));
    expect(flaws.has('chroma-hijack')).toBe(true);
    expect(flaws.has('focus-competition')).toBe(true);
    expect(res.report.metrics.saliency.focalHotspotCount).toBeGreaterThanOrEqual(4);
    expect(res.report.metrics.saliency.fci).toBeGreaterThan(0.5);
  });

  it('case-muddy-greyscale-shadow triggers shadow-muddy and shadow-dead-black', () => {
    const assets = generateDemoCase('case-muddy-greyscale-shadow');
    const res = runDiagnostics({
      mode: 'character',
      rgba: assets.foreground.rgba,
      width: assets.foreground.width,
      height: assets.foreground.height,
      label: assets.id,
    });

    const flaws = new Set(res.report.issues.map((i) => i.flawType));
    expect(flaws.has('shadow-muddy')).toBe(true);
    expect(flaws.has('shadow-dead-black')).toBe(true);
    expect(res.report.metrics.shadows.muddyRatio).toBeGreaterThan(0.14);
  });

  it('case-sprite-background-melt melts in dark archway and clears when dragged to sunlit clearing', () => {
    const assets = generateDemoCase('case-sprite-background-melt');
    expect(assets.background).toBeDefined();
    expect(assets.uiOverlay).toBeDefined();

    const engine = new GameArtDiagnosticEngine();
    const resMelt = engine.analyze({
      mode: 'game',
      rgba: assets.foreground.rgba,
      width: assets.foreground.width,
      height: assets.foreground.height,
      background: assets.background,
      placement: assets.defaultPlacement,
      label: 'sprite-in-archway',
    });

    const meltFlaws = new Set(resMelt.report.issues.map((i) => i.flawType));
    expect(meltFlaws.has('silhouette-melt')).toBe(true);
    expect(meltFlaws.has('cvd-collision')).toBe(true);
    expect(resMelt.report.metrics.silhouette).toBeDefined();
    expect(resMelt.report.metrics.silhouette!.meltPerimeterRatio).toBeGreaterThan(0.25);

    // Drag sprite to sunlit left clearing -> silhouette should separate cleanly!
    const resClear = engine.analyze({
      mode: 'game',
      rgba: assets.foreground.rgba,
      width: assets.foreground.width,
      height: assets.foreground.height,
      background: assets.background,
      placement: { offsetX: 36, offsetY: 136, scale: 1 },
      label: 'sprite-in-clearing',
    });

    expect(resClear.report.metrics.silhouette!.deltaLSilhouette).toBeGreaterThan(0.25);
    expect(resClear.report.metrics.silhouette!.meltPerimeterRatio).toBeLessThan(0.15);
  });
});

describe('@chromalint/rule-engine — Live Drag Silhouette Performance (< 8ms)', () => {
  it('evaluates live silhouette drag in < 8ms per call on 128x128 sprite over 640x360 scene', () => {
    const assets = generateDemoCase('case-sprite-background-melt');
    const bg = assets.background!;
    const bgField = rgbaToOklabField(bg.rgba, bg.width, bg.height);

    // Warmup JIT across 3 calls (mirrors live drag loop)
    for (let w = 0; w < 3; w++) {
      evaluateLiveSilhouette(
        bgField,
        assets.foreground.rgba,
        assets.foreground.width,
        assets.foreground.height,
        assets.defaultPlacement!,
      );
    }

    const runs = 15;
    const samples: number[] = [];
    let lastEval = evaluateLiveSilhouette(
      bgField,
      assets.foreground.rgba,
      assets.foreground.width,
      assets.foreground.height,
      assets.defaultPlacement!,
    );

    for (let i = 0; i < runs; i++) {
      lastEval = evaluateLiveSilhouette(
        bgField,
        assets.foreground.rgba,
        assets.foreground.width,
        assets.foreground.height,
        { offsetX: 240 + i * 2, offsetY: 136, scale: 1 },
      );
      samples.push(lastEval.elapsedMs);
    }

    samples.sort((a, b) => a - b);
    const medianMs = samples[Math.floor(samples.length / 2)]!;
    expect(medianMs).toBeLessThan(8);
    expect(lastEval.status).toBe('melting');
    expect(lastEval.riskPoints.length).toBeGreaterThan(0);

    // Moving to bright left clearing switches live status to clear
    const clearEval = evaluateLiveSilhouette(
      bgField,
      assets.foreground.rgba,
      assets.foreground.width,
      assets.foreground.height,
      { offsetX: 36, offsetY: 136, scale: 1 },
    );
    expect(clearEval.status).toBe('clear');
    expect(clearEval.metrics.deltaLSilhouette).toBeGreaterThan(0.25);
  });
});

describe('@chromalint/rule-engine — 6 Built-in Game Art Mood Keys', () => {
  it('exposes all 6 mood keys with deterministic, bounded [0, 1] RGB transforms', () => {
    expect(MOOD_KEY_LIST).toHaveLength(6);
    const expectedIds = [
      'morning-cool',
      'noon-hard',
      'dusk-warm-gold',
      'rainy-neon',
      'snow-diffuse',
      'eerie-blood-moon',
    ] as const;

    const sampleColors: Array<[number, number, number]> = [
      [0, 0, 0],
      [1, 1, 1],
      [0.5, 0.5, 0.5],
      [0.85, 0.25, 0.2],
      [0.15, 0.65, 0.45],
      [0.2, 0.35, 0.9],
      [0.95, 0.85, 0.15],
    ];

    for (const id of expectedIds) {
      const preset = getMoodKeyPreset(id);
      expect(preset).toBeDefined();
      expect(MOOD_KEY_PRESETS[id].id).toBe(id);

      const fn = createMoodKeyTransform(id);
      for (const [r, g, b] of sampleColors) {
        const out1 = applyMoodKeyRgb(r, g, b, id);
        const out2 = fn(r, g, b);
        expect(out1).toEqual(out2); // strictly deterministic
        for (const ch of out1) {
          expect(Number.isFinite(ch)).toBe(true);
          expect(ch).toBeGreaterThanOrEqual(0);
          expect(ch).toBeLessThanOrEqual(1);
        }
      }
    }

    // Distinct mood keys visibly differentiate neutral mid-gray
    const duskMid = applyMoodKeyRgb(0.5, 0.5, 0.5, 'dusk-warm-gold');
    const morningMid = applyMoodKeyRgb(0.5, 0.5, 0.5, 'morning-cool');
    const bloodMid = applyMoodKeyRgb(0.5, 0.5, 0.5, 'eerie-blood-moon');
    expect(duskMid[0]).toBeGreaterThan(duskMid[2]); // warm golden midtone
    expect(morningMid[2]).toBeGreaterThan(morningMid[0]); // cool morning midtone
    expect(bloodMid[0]).toBeGreaterThan(bloodMid[1]); // crimson eclipse midtone
  });

  it('sanitizes absolute local filesystem paths out of DiagnosticReport.source.label', () => {
    const assets = generateDemoCase('case-merged-hair-collar');
    const res = runDiagnostics({
      rgba: assets.foreground.rgba,
      width: assets.foreground.width,
      height: assets.foreground.height,
      label: 'C:\\Users\\secret\\nda-project\\hero_v3.png',
    });
    expect(res.report.source.label).toBe('hero_v3.png');
    expect(res.report.source.label).not.toContain('Users');
    expect(validatePack('report', res.report).ok).toBe(true);
  });
});
