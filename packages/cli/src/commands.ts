import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type AnalysisMode,
  type DiagnosticReport,
  type PackKind,
  type StyleRulePack,
  parsePack,
  validatePack,
} from '@chromalint/pack-schema';
import {
  decodePngRgba,
  encodeCubeLut3D,
  encodeGodotStripLut3D,
  encodeUnityUrpStripLut3D,
} from '@chromalint/palette-io';
import {
  DEMO_CASE_IDS,
  MOOD_KEY_LIST,
  RULE_ENGINE_VERSION,
  createMoodKeyTransform,
  generateDemoCase,
  getMoodKeyPreset,
  isDemoCaseId,
  runDiagnostics,
} from '@chromalint/rule-engine';
import {
  type PackValidationEntry,
  formatCheckOutput,
  formatValidationOutput,
} from './formatters.js';

export interface CliResult {
  /** Exit code: 0 = pass, 1 = diagnostic/validation threshold failed, 2 = usage or IO error. */
  exitCode: 0 | 1 | 2;
  stdout: string;
  stderr: string;
}

export const CLI_USAGE = `ChromaLint CLI v${RULE_ENGINE_VERSION} — Local-first 2D Character & Game Art Color Triage

Usage:
  chromalint check <file-or-dir> [options]
  chromalint check --demo <case-id> [options]
  chromalint validate-pack <file-or-dir> [--kind <kind>] [--format text|json]
  chromalint export-lut --mood <mood-id> --format cube|godot|unity --out <file> [--size <n>]

Check Options:
  --mode <character|game>      Analysis engine mode (defaults to game when --bg is set, else character)
  --pack <id-or-path>          StyleRulePack JSON path or registry style pack ID (e.g. anime-cel-pastel)
  --bg <bg.png>                Background PNG for Game Art dual-layer silhouette readability check
  --offset-x <px>              Sprite X offset over background (default: centered)
  --offset-y <px>              Sprite Y offset over background (default: centered)
  --scale <factor>             Sprite scale factor over background (default: 1)
  --demo <case-id>             Run built-in procedural demo case (${DEMO_CASE_IDS.join(', ')})
  --format <text|json|markdown> Output format (default: text)
  --fail-on <error|warning|none> CI exit code threshold (default: error)

Export-LUT Options:
  --mood <mood-id>             Mood Key ID (${MOOD_KEY_LIST.map((m) => m.id).join(', ')})
  --format <cube|godot|unity>  Output LUT format (.cube, Godot 4 Strip PNG, Unity URP Flipped-Green PNG)
  --out <path>                 Output file path
  --size <n>                   LUT dimension (default: 33 for .cube, 32 for strip PNG)

Global Options:
  -h, --help                   Show this help message
  -v, --version                Print CLI version
`;

interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  const booleanFlags = new Set(['help', 'h', 'version', 'v']);

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx > 2) {
        const key = token.slice(2, eqIdx);
        const val = token.slice(eqIdx + 1);
        flags[key] = val;
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (!booleanFlags.has(key) && next !== undefined && (!next.startsWith('-') || /^-\d/.test(next))) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (token.startsWith('-') && token.length === 2) {
      const key = token.slice(1);
      flags[key] = true;
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}

function getStringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key];
  return typeof v === 'string' ? v : undefined;
}

/** Locate the monorepo `registry/` directory relative to cwd or CLI dist directory (zero hardcoded paths). */
function findRegistryDir(): string | undefined {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), 'registry'),
    resolve(process.cwd(), '..', 'registry'),
    resolve(process.cwd(), '..', '..', 'registry'),
    resolve(moduleDir, '..', '..', '..', 'registry'),
    resolve(moduleDir, '..', '..', 'registry'),
  ];
  for (const dir of candidates) {
    if (existsSync(dir) && statSync(dir).isDirectory()) {
      return dir;
    }
  }
  return undefined;
}

/** Load a StyleRulePack from a direct file path or by registry style-pack ID. */
function loadStylePack(packArg: string): StyleRulePack {
  const directPath = resolve(packArg);
  if (existsSync(directPath) && statSync(directPath).isFile()) {
    const raw = JSON.parse(readFileSync(directPath, 'utf8')) as unknown;
    return parsePack('style', raw);
  }

  const regDir = findRegistryDir();
  if (regDir) {
    const fileName = packArg.endsWith('.pack.json') ? packArg : `${packArg}.pack.json`;
    const candidate = join(regDir, 'style-packs', fileName);
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      const raw = JSON.parse(readFileSync(candidate, 'utf8')) as unknown;
      return parsePack('style', raw);
    }
  }

  throw new Error(
    `Style rule pack "${packArg}" not found as a file path or in registry/style-packs/.`,
  );
}

/** Recursively collect files matching a predicate in deterministic sorted order. */
function collectFiles(targetPath: string, predicate: (filePath: string) => boolean): string[] {
  const resolved = resolve(targetPath);
  if (!existsSync(resolved)) {
    throw new Error(`Path does not exist: "${targetPath}"`);
  }
  const st = statSync(resolved);
  if (st.isFile()) {
    return predicate(resolved) ? [resolved] : [];
  }

  const out: string[] = [];
  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && predicate(full)) {
        out.push(full);
      }
    }
  };
  walk(resolved);
  return out;
}

/** Infer PackKind from parsed JSON structure or file path. */
function inferPackKind(filePath: string, json: unknown): PackKind {
  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    if (obj['kind'] === 'style') return 'style';
    if (obj['kind'] === 'case') return 'case';
    if (obj['kind'] === 'faction') return 'faction';
    if (obj['privacyMode'] === 'sanitized-json-only') return 'report';
    if ('packs' in obj && 'schemaVersion' in obj) return 'registry-index';
    if ('regions' in obj && 'encoding' in obj) return 'mask-atlas';
    if ('adjustments' in obj && 'activeStylePackId' in obj) return 'snapshot';
  }
  const norm = filePath.replace(/\\/g, '/').toLowerCase();
  if (norm.includes('/style-packs/')) return 'style';
  if (norm.includes('/case-packs/')) return 'case';
  if (norm.includes('/faction-packs/')) return 'faction';
  if (norm.endsWith('/index.json')) return 'registry-index';
  return 'style';
}

function shouldFailCi(
  reports: readonly DiagnosticReport[],
  failOn: 'error' | 'warning' | 'none',
): boolean {
  if (failOn === 'none') return false;
  if (failOn === 'warning') {
    return reports.some((r) => r.summary.errorCount > 0 || r.summary.warningCount > 0);
  }
  return reports.some((r) => r.summary.errorCount > 0);
}

/** Execute `chromalint check ...`. */
export function runCheckCommand(argv: readonly string[]): CliResult {
  const { positionals, flags } = parseArgs(argv);
  if (flags['help'] || flags['h']) {
    return { exitCode: 0, stdout: CLI_USAGE, stderr: '' };
  }

  const demoFlag = getStringFlag(flags, 'demo');
  const modeFlag = getStringFlag(flags, 'mode');
  const packFlag = getStringFlag(flags, 'pack');
  const bgFlag = getStringFlag(flags, 'bg');
  const formatFlag = getStringFlag(flags, 'format') ?? 'text';
  const failOnFlag = getStringFlag(flags, 'fail-on') ?? 'error';
  const offsetXFlag = getStringFlag(flags, 'offset-x');
  const offsetYFlag = getStringFlag(flags, 'offset-y');
  const scaleFlag = getStringFlag(flags, 'scale');

  if (modeFlag && modeFlag !== 'character' && modeFlag !== 'game') {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: Invalid --mode "${modeFlag}". Expected "character" or "game".\n`,
    };
  }
  if (formatFlag !== 'text' && formatFlag !== 'json' && formatFlag !== 'markdown') {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: Invalid --format "${formatFlag}". Expected "text", "json", or "markdown".\n`,
    };
  }
  if (failOnFlag !== 'error' && failOnFlag !== 'warning' && failOnFlag !== 'none') {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: Invalid --fail-on "${failOnFlag}". Expected "error", "warning", or "none".\n`,
    };
  }

  let stylePack: StyleRulePack | undefined;
  if (packFlag) {
    try {
      stylePack = loadStylePack(packFlag);
    } catch (err) {
      return {
        exitCode: 2,
        stdout: '',
        stderr: `Error: ${err instanceof Error ? err.message : String(err)}\n`,
      };
    }
  }

  // Built-in procedural demo case mode
  if (demoFlag) {
    if (!isDemoCaseId(demoFlag)) {
      return {
        exitCode: 2,
        stdout: '',
        stderr: `Error: Unknown --demo case "${demoFlag}". Available: ${DEMO_CASE_IDS.join(', ')}.\n`,
      };
    }
    const assets = generateDemoCase(demoFlag);
    if (!stylePack) {
      try {
        stylePack = loadStylePack(assets.stylePackId);
      } catch {
        // Fallback cleanly to engine defaults if registry is unavailable
      }
    }
    const mode: AnalysisMode = (modeFlag as AnalysisMode | undefined) ?? assets.mode;
    const res = runDiagnostics({
      mode,
      rgba: assets.foreground.rgba,
      width: assets.foreground.width,
      height: assets.foreground.height,
      background: assets.background,
      placement: assets.defaultPlacement,
      stylePack,
      label: assets.id,
    });
    const reports = [res.report];
    return {
      exitCode: shouldFailCi(reports, failOnFlag) ? 1 : 0,
      stdout: formatCheckOutput(reports, formatFlag, false),
      stderr: '',
    };
  }

  const target = positionals[0];
  if (!target) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: 'Error: Missing target <file-or-dir> (or pass --demo <case-id>).\n',
    };
  }

  let backgroundBuf: { rgba: Uint8Array; width: number; height: number } | undefined;
  if (bgFlag) {
    try {
      const bgBytes = readFileSync(resolve(bgFlag));
      const decodedBg = decodePngRgba(bgBytes);
      backgroundBuf = {
        rgba: decodedBg.rgba,
        width: decodedBg.width,
        height: decodedBg.height,
      };
    } catch (err) {
      return {
        exitCode: 2,
        stdout: '',
        stderr: `Error: Failed to read/decode --bg PNG "${bgFlag}": ${err instanceof Error ? err.message : String(err)}\n`,
      };
    }
  }

  const placement =
    offsetXFlag !== undefined || offsetYFlag !== undefined || scaleFlag !== undefined
      ? {
          offsetX: offsetXFlag !== undefined ? Number(offsetXFlag) : 0,
          offsetY: offsetYFlag !== undefined ? Number(offsetYFlag) : 0,
          scale: scaleFlag !== undefined ? Number(scaleFlag) : 1,
        }
      : undefined;

  if (
    placement &&
    (!Number.isFinite(placement.offsetX) ||
      !Number.isFinite(placement.offsetY) ||
      !Number.isFinite(placement.scale) ||
      placement.scale <= 0)
  ) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: 'Error: Invalid --offset-x, --offset-y, or --scale value.\n',
    };
  }

  let files: string[];
  let isBatch = false;
  try {
    const resolvedTarget = resolve(target);
    isBatch = existsSync(resolvedTarget) && statSync(resolvedTarget).isDirectory();
    files = collectFiles(target, (f) => extname(f).toLowerCase() === '.png');
  } catch (err) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: ${err instanceof Error ? err.message : String(err)}\n`,
    };
  }

  if (files.length === 0) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: No PNG files found at "${target}".\n`,
    };
  }

  const resolvedMode: AnalysisMode =
    (modeFlag as AnalysisMode | undefined) ?? (backgroundBuf ? 'game' : 'character');

  const reports: DiagnosticReport[] = [];
  for (const filePath of files) {
    try {
      const pngBytes = readFileSync(filePath);
      const decoded = decodePngRgba(pngBytes);
      const res = runDiagnostics({
        mode: resolvedMode,
        rgba: decoded.rgba,
        width: decoded.width,
        height: decoded.height,
        background: backgroundBuf,
        placement,
        stylePack,
        label: basename(filePath),
      });
      reports.push(res.report);
    } catch (err) {
      return {
        exitCode: 2,
        stdout: '',
        stderr: `Error: Failed to analyze "${basename(filePath)}": ${err instanceof Error ? err.message : String(err)}\n`,
      };
    }
  }

  return {
    exitCode: shouldFailCi(reports, failOnFlag) ? 1 : 0,
    stdout: formatCheckOutput(reports, formatFlag, isBatch),
    stderr: '',
  };
}

const VALID_PACK_KINDS = new Set<PackKind>([
  'style',
  'case',
  'faction',
  'report',
  'mask-atlas',
  'snapshot',
  'registry-index',
]);

/** Execute `chromalint validate-pack <file-or-dir>`. */
export function runValidatePackCommand(argv: readonly string[]): CliResult {
  const { positionals, flags } = parseArgs(argv);
  if (flags['help'] || flags['h']) {
    return { exitCode: 0, stdout: CLI_USAGE, stderr: '' };
  }

  const target = positionals[0];
  if (!target) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: 'Error: Missing <file-or-dir> for validate-pack.\n',
    };
  }

  const kindFlag = getStringFlag(flags, 'kind');
  if (kindFlag && !VALID_PACK_KINDS.has(kindFlag as PackKind)) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: Invalid --kind "${kindFlag}". Expected one of: ${[...VALID_PACK_KINDS].join(', ')}.\n`,
    };
  }

  const formatFlag = getStringFlag(flags, 'format') ?? 'text';
  if (formatFlag !== 'text' && formatFlag !== 'json') {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: Invalid --format "${formatFlag}". Expected "text" or "json".\n`,
    };
  }

  let files: string[];
  try {
    files = collectFiles(target, (f) => {
      const lower = basename(f).toLowerCase();
      return lower.endsWith('.pack.json') || lower === 'index.json' || lower.endsWith('.json');
    });
  } catch (err) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: ${err instanceof Error ? err.message : String(err)}\n`,
    };
  }

  if (files.length === 0) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: No JSON pack files found at "${target}".\n`,
    };
  }

  const baseDir = statSync(resolve(target)).isDirectory()
    ? resolve(target)
    : dirname(resolve(target));

  const results: PackValidationEntry[] = [];
  for (const filePath of files) {
    const displayPath = relative(baseDir, filePath).replace(/\\/g, '/') || basename(filePath);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(readFileSync(filePath, 'utf8'));
    } catch (err) {
      results.push({
        file: displayPath,
        kind: kindFlag ?? 'unknown',
        ok: false,
        errors: [
          {
            path: '$',
            code: 'invalid_json',
            message: err instanceof Error ? err.message : String(err),
          },
        ],
      });
      continue;
    }

    const kind = (kindFlag as PackKind | undefined) ?? inferPackKind(filePath, parsedJson);
    const check = validatePack(kind, parsedJson);
    if (check.ok) {
      results.push({
        file: displayPath,
        kind,
        ok: true,
        errors: [],
      });
    } else {
      results.push({
        file: displayPath,
        kind,
        ok: false,
        errors: check.errors,
      });
    }
  }

  const allValid = results.every((r) => r.ok);
  return {
    exitCode: allValid ? 0 : 1,
    stdout: formatValidationOutput(results, formatFlag),
    stderr: '',
  };
}

/** Execute `chromalint export-lut --mood <mood-id> --format cube|godot|unity --out <output-file>`. */
export function runExportLutCommand(argv: readonly string[]): CliResult {
  const { flags } = parseArgs(argv);
  if (flags['help'] || flags['h']) {
    return { exitCode: 0, stdout: CLI_USAGE, stderr: '' };
  }

  const moodId = getStringFlag(flags, 'mood');
  const format = getStringFlag(flags, 'format');
  const outPath = getStringFlag(flags, 'out');
  const sizeFlag = getStringFlag(flags, 'size');

  if (!moodId) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: Missing required --mood <mood-id>. Available: ${MOOD_KEY_LIST.map((m) => m.id).join(', ')}.\n`,
    };
  }
  const preset = getMoodKeyPreset(moodId);
  if (!preset) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: Unknown --mood "${moodId}". Available: ${MOOD_KEY_LIST.map((m) => m.id).join(', ')}.\n`,
    };
  }

  if (format !== 'cube' && format !== 'godot' && format !== 'unity') {
    return {
      exitCode: 2,
      stdout: '',
      stderr: 'Error: Missing or invalid --format. Expected "cube", "godot", or "unity".\n',
    };
  }

  if (!outPath) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: 'Error: Missing required --out <output-file>.\n',
    };
  }

  const parsedSize = sizeFlag !== undefined ? Number.parseInt(sizeFlag, 10) : undefined;
  if (sizeFlag !== undefined && (!Number.isInteger(parsedSize) || (parsedSize ?? 0) < 2)) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: Invalid --size "${sizeFlag}". Expected an integer >= 2.\n`,
    };
  }

  try {
    const resolvedOut = resolve(outPath);
    mkdirSync(dirname(resolvedOut), { recursive: true });
    const transform = createMoodKeyTransform(preset);

    if (format === 'cube') {
      const size = parsedSize ?? 33;
      const cubeText = encodeCubeLut3D(transform, {
        size,
        title: `ChromaLint Mood Key - ${preset.name}`,
      });
      writeFileSync(resolvedOut, cubeText, 'utf8');
      return {
        exitCode: 0,
        stdout: `Exported ${size}x${size}x${size} Adobe .cube 3D LUT for mood "${preset.id}" -> ${outPath}\n`,
        stderr: '',
      };
    }

    const size = parsedSize ?? 32;
    const strip =
      format === 'godot'
        ? encodeGodotStripLut3D(transform, size)
        : encodeUnityUrpStripLut3D(transform, size);

    writeFileSync(resolvedOut, strip.png);
    const convention =
      format === 'godot' ? 'Godot 4 Horizontal Strip' : 'Unity URP Flipped-Green Strip';
    return {
      exitCode: 0,
      stdout: `Exported ${strip.width}x${strip.height} ${convention} 3D LUT PNG for mood "${preset.id}" -> ${outPath}\n`,
      stderr: '',
    };
  } catch (err) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `Error: Failed to export LUT: ${err instanceof Error ? err.message : String(err)}\n`,
    };
  }
}

/** Main CLI dispatcher returning structured exit code & streams. */
export function runCli(argv: readonly string[]): CliResult {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === '--help' || subcommand === '-h' || subcommand === 'help') {
    return { exitCode: 0, stdout: CLI_USAGE, stderr: '' };
  }
  if (subcommand === '--version' || subcommand === '-v') {
    return { exitCode: 0, stdout: `chromalint ${RULE_ENGINE_VERSION}\n`, stderr: '' };
  }

  switch (subcommand) {
    case 'check':
      return runCheckCommand(rest);
    case 'validate-pack':
      return runValidatePackCommand(rest);
    case 'export-lut':
      return runExportLutCommand(rest);
    default:
      return {
        exitCode: 2,
        stdout: '',
        stderr: `Error: Unknown command "${subcommand}". Run "chromalint --help" for usage.\n`,
      };
  }
}
