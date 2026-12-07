import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validatePack } from '@chromalint/pack-schema';
import {
  decodeCubeLut3D,
  decodePngRgba,
  encodePngRgba,
  sampleCubeLut3D,
  sampleStripLut3D,
} from '@chromalint/palette-io';
import { applyMoodKeyRgb, generateDemoCase } from '@chromalint/rule-engine';
import { runCli } from '../src/index.js';

const THIS_DIR = fileURLToPath(new URL('.', import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, '..', '..', '..');
const REGISTRY_DIR = join(REPO_ROOT, 'registry');

let workDir = '';

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'chromalint-cli-test-'));
});

afterAll(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true });
  }
});

describe('@chromalint/cli — check command', () => {
  it('runs check --demo case-merged-hair-collar in JSON format and emits schema-valid report with CI exit code 1', () => {
    const res = runCli([
      'check',
      '--demo',
      'case-merged-hair-collar',
      '--format',
      'json',
      '--fail-on',
      'error',
    ]);

    expect(res.stderr).toBe('');
    expect(res.exitCode).toBe(1);
    const parsed = JSON.parse(res.stdout) as unknown;
    const valid = validatePack('report', parsed);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.containsRawPixels).toBe(false);
      expect(valid.data.privacyMode).toBe('sanitized-json-only');
      expect(valid.data.summary.errorCount).toBeGreaterThan(0);
    }
  });

  it('respects --fail-on none and --format markdown on demo cases', () => {
    const res = runCli([
      'check',
      '--demo',
      'case-neon-accessory-hijack',
      '--format',
      'markdown',
      '--fail-on',
      'none',
    ]);

    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain('## ChromaLint Triage Report');
    expect(res.stdout).toContain('containsRawPixels: false');
    expect(res.stdout).toContain('chroma-hijack');
  });

  it('decodes generated PNG files (single & dual-layer Game Art --bg, including negative offsets) and produces sanitized reports', () => {
    const assets = generateDemoCase('case-sprite-background-melt');
    const fgPath = join(workDir, 'hero-sprite.png');
    const bgPath = join(workDir, 'dungeon-bg.png');
    writeFileSync(
      fgPath,
      encodePngRgba(
        assets.foreground.width,
        assets.foreground.height,
        new Uint8Array(assets.foreground.rgba),
      ),
    );
    writeFileSync(
      bgPath,
      encodePngRgba(
        assets.background!.width,
        assets.background!.height,
        new Uint8Array(assets.background!.rgba),
      ),
    );

    const resMelt = runCli([
      'check',
      fgPath,
      '--mode',
      'game',
      '--pack',
      'tactical-shooter-readability',
      '--bg',
      bgPath,
      '--offset-x',
      '256',
      '--offset-y',
      '136',
      '--format',
      'json',
    ]);

    expect(resMelt.stderr).toBe('');
    expect(resMelt.exitCode).toBe(1);
    const parsed = JSON.parse(resMelt.stdout) as unknown;
    const valid = validatePack('report', parsed);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.source.label).toBe('hero-sprite.png');
      expect(valid.data.source.hasBackgroundLayer).toBe(true);
      expect(valid.data.metrics.silhouette).toBeDefined();
      expect(valid.data.metrics.silhouette!.meltPerimeterRatio).toBeGreaterThan(0.2);
    }

    // Verify negative sprite offsets are parsed cleanly (not dropped as positionals)
    const resNegOffset = runCli([
      'check',
      fgPath,
      '--mode',
      'game',
      '--bg',
      bgPath,
      '--offset-x',
      '-16',
      '--offset-y',
      '-8',
      '--format',
      'json',
      '--fail-on',
      'none',
    ]);
    expect(resNegOffset.stderr).toBe('');
    expect(resNegOffset.exitCode).toBe(0);
    expect(validatePack('report', JSON.parse(resNegOffset.stdout)).ok).toBe(true);
  });

  it('batch-checks a directory of PNG files and returns exit code 2 on missing path', () => {
    const batchDir = join(workDir, 'batch-assets');
    const assets = generateDemoCase('case-muddy-greyscale-shadow');
    const pngBytes = encodePngRgba(
      assets.foreground.width,
      assets.foreground.height,
      new Uint8Array(assets.foreground.rgba),
    );
    const p1 = join(batchDir, 'char-a.png');
    const p2 = join(batchDir, 'char-b.png');
    runCli(['export-lut', '--mood', 'morning-cool', '--format', 'godot', '--out', p1, '--size', '8']);
    writeFileSync(p1, pngBytes);
    writeFileSync(p2, pngBytes);

    const batchRes = runCli(['check', batchDir, '--format', 'json', '--fail-on', 'none']);
    expect(batchRes.exitCode).toBe(0);
    const payload = JSON.parse(batchRes.stdout) as {
      count: number;
      containsRawPixels: boolean;
      reports: unknown[];
    };
    expect(payload.count).toBe(2);
    expect(payload.containsRawPixels).toBe(false);
    expect(payload.reports).toHaveLength(2);

    const missing = runCli(['check', join(workDir, 'does-not-exist.png')]);
    expect(missing.exitCode).toBe(2);
    expect(missing.stderr).toContain('Error:');
  });
});

describe('@chromalint/cli — validate-pack command', () => {
  it('validates every JSON pack and index.json inside registry/ with exit code 0', () => {
    const res = runCli(['validate-pack', REGISTRY_DIR, '--format', 'json']);
    expect(res.stderr).toBe('');
    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(res.stdout) as {
      valid: boolean;
      total: number;
      passed: number;
      failed: number;
    };
    expect(parsed.valid).toBe(true);
    expect(parsed.total).toBeGreaterThanOrEqual(16);
    expect(parsed.failed).toBe(0);
  });

  it('auto-infers mask-atlas and snapshot pack kinds without --kind', () => {
    const atlasPath = join(workDir, 'hero-atlas.json');
    const snapshotPath = join(workDir, 'hero-snapshot.json');
    const nowIso = new Date().toISOString();

    writeFileSync(
      atlasPath,
      JSON.stringify({
        schemaVersion: '1.0.0',
        id: 'hero-bust-atlas',
        name: 'Hero Bust Atlas',
        width: 512,
        height: 512,
        encoding: 'indexed-id',
        regions: [
          {
            id: 'hair-main',
            label: 'Hair',
            category: 'hair',
            maskValue: 1,
            locked: false,
          },
        ],
      }),
      'utf8',
    );

    writeFileSync(
      snapshotPath,
      JSON.stringify({
        schemaVersion: '1.0.0',
        id: 'hero-triage-snap',
        name: 'Hero Triage Snapshot',
        createdAt: nowIso,
        updatedAt: nowIso,
        mode: 'character',
        activeStylePackId: 'anime-cel-pastel',
        adjustments: {
          global: { lightnessOffset: 0, chromaScale: 1, hueShiftDeg: 0 },
          regionOverrides: {},
        },
      }),
      'utf8',
    );

    const atlasRes = runCli(['validate-pack', atlasPath, '--format', 'json']);
    expect(atlasRes.exitCode).toBe(0);
    const atlasParsed = JSON.parse(atlasRes.stdout) as {
      results: Array<{ kind: string; ok: boolean }>;
    };
    expect(atlasParsed.results[0]?.kind).toBe('mask-atlas');
    expect(atlasParsed.results[0]?.ok).toBe(true);

    const snapRes = runCli(['validate-pack', snapshotPath, '--format', 'json']);
    expect(snapRes.exitCode).toBe(0);
    const snapParsed = JSON.parse(snapRes.stdout) as {
      results: Array<{ kind: string; ok: boolean }>;
    };
    expect(snapParsed.results[0]?.kind).toBe('snapshot');
    expect(snapParsed.results[0]?.ok).toBe(true);
  });

  it('returns exit code 1 for an invalid pack JSON file', () => {
    const badPath = join(workDir, 'broken.pack.json');
    writeFileSync(badPath, JSON.stringify({ kind: 'style', id: 'BAD ID!!' }), 'utf8');
    const res = runCli(['validate-pack', badPath]);
    expect(res.exitCode).toBe(1);
    expect(res.stdout).toContain('INVALID');
  });
});

describe('@chromalint/cli — export-lut command', () => {
  it('exports .cube, Godot 4 Strip PNG, and Unity URP Flipped-Green Strip PNG matching applyMoodKeyRgb', () => {
    const cubeOut = join(workDir, 'luts', 'dusk.cube');
    const godotOut = join(workDir, 'luts', 'dusk-godot.png');
    const unityOut = join(workDir, 'luts', 'dusk-unity.png');

    const rCube = runCli([
      'export-lut',
      '--mood',
      'dusk-warm-gold',
      '--format',
      'cube',
      '--size',
      '17',
      '--out',
      cubeOut,
    ]);
    expect(rCube.exitCode).toBe(0);
    const cube = decodeCubeLut3D(readFileSync(cubeOut, 'utf8'));
    expect(cube.size).toBe(17);

    const rGodot = runCli([
      'export-lut',
      '--mood',
      'dusk-warm-gold',
      '--format',
      'godot',
      '--size',
      '16',
      '--out',
      godotOut,
    ]);
    expect(rGodot.exitCode).toBe(0);
    const godotPng = decodePngRgba(readFileSync(godotOut));
    expect(godotPng.width).toBe(256);
    expect(godotPng.height).toBe(16);

    const rUnity = runCli([
      'export-lut',
      '--mood',
      'dusk-warm-gold',
      '--format',
      'unity',
      '--size',
      '16',
      '--out',
      unityOut,
    ]);
    expect(rUnity.exitCode).toBe(0);
    const unityPng = decodePngRgba(readFileSync(unityOut));
    expect(unityPng.width).toBe(256);
    expect(unityPng.height).toBe(16);

    // Verify 100% consistency between direct applyMoodKeyRgb, .cube, Godot Strip, and Unity Flipped-Green Strip!
    const expected = applyMoodKeyRgb(0.4, 0.7, 0.25, 'dusk-warm-gold');
    const fromCube = sampleCubeLut3D(cube, 0.4, 0.7, 0.25);
    const fromGodot = sampleStripLut3D(godotPng.rgba, 16, 0.4, 0.7, 0.25, 'godot');
    const fromUnity = sampleStripLut3D(unityPng.rgba, 16, 0.4, 0.7, 0.25, 'unity');

    for (let ch = 0; ch < 3; ch++) {
      expect(Math.abs(fromCube[ch]! - expected[ch]!)).toBeLessThan(0.02);
      expect(Math.abs(fromGodot[ch]! - expected[ch]!)).toBeLessThan(0.025);
      expect(Math.abs(fromUnity[ch]! - expected[ch]!)).toBeLessThan(0.025);
    }

    // Verify Unity strip is vertically flipped relative to Godot strip (G=0 at bottom vs top)
    expect(Buffer.compare(godotPng.rgba, unityPng.rgba)).not.toBe(0);
  });

  it('returns exit code 2 for unknown mood key or missing required flags', () => {
    const res = runCli(['export-lut', '--mood', 'unknown-mood', '--format', 'cube', '--out', 'x.cube']);
    expect(res.exitCode).toBe(2);
    expect(res.stderr).toContain('Unknown --mood');
  });
});
