import { encodePngRgba } from './png.js';
import {
  clampByte,
  clampUnit,
  type CubeLut3D,
  type CubeLutOptions,
  type RgbTransformFn,
  type RgbTuple,
  type StripLut3DResult,
  type StripLutEngine,
} from './types.js';

function validateLutSize(size: number, min = 2, max = 65): void {
  if (!Number.isInteger(size) || size < min || size > max) {
    throw new Error(`3D LUT size must be an integer between ${min} and ${max}, got ${size}`);
  }
}

/**
 * Encode a 3D color grading LUT in Adobe `.cube` format (default 33x33x33).
 * Ordering follows the Adobe Cube LUT 1.0 specification: Red changes fastest, then Green, then Blue.
 */
export function encodeCubeLut3D(
  transformRgb: RgbTransformFn,
  options: CubeLutOptions = {},
): string {
  const size = options.size ?? 33;
  validateLutSize(size, 2, 65);
  const title = (options.title ?? 'ChromaLint 3D LUT').replace(/[\r\n"]+/g, ' ').trim();
  const domainMin = options.domainMin ?? [0, 0, 0];
  const domainMax = options.domainMax ?? [1, 1, 1];

  const lines: string[] = [
    `TITLE "${title}"`,
    `LUT_3D_SIZE ${size}`,
    `DOMAIN_MIN ${domainMin[0].toFixed(6)} ${domainMin[1].toFixed(6)} ${domainMin[2].toFixed(6)}`,
    `DOMAIN_MAX ${domainMax[0].toFixed(6)} ${domainMax[1].toFixed(6)} ${domainMax[2].toFixed(6)}`,
  ];

  const denom = size - 1;
  for (let b = 0; b < size; b++) {
    const bn = b / denom;
    for (let g = 0; g < size; g++) {
      const gn = g / denom;
      for (let r = 0; r < size; r++) {
        const rn = r / denom;
        const [outR, outG, outB] = transformRgb(rn, gn, bn);
        lines.push(
          `${clampUnit(outR).toFixed(6)} ${clampUnit(outG).toFixed(6)} ${clampUnit(outB).toFixed(6)}`,
        );
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Parse an Adobe `.cube` 3D LUT text file into a structured CubeLut3D object.
 */
export function decodeCubeLut3D(cubeText: string): CubeLut3D {
  const lines = cubeText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  let title = '';
  let size = 0;
  let domainMin: RgbTuple = [0, 0, 0];
  let domainMax: RgbTuple = [1, 1, 1];
  const rawTriplets: number[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) continue;

    if (line.startsWith('TITLE')) {
      const match = /^TITLE\s+"([^"]*)"/.exec(line) ?? /^TITLE\s+(.*)$/.exec(line);
      title = match?.[1]?.trim() ?? '';
      continue;
    }

    if (line.startsWith('LUT_3D_SIZE')) {
      const parts = line.split(/\s+/);
      const parsed = Number.parseInt(parts[1] ?? '', 10);
      validateLutSize(parsed, 2, 129);
      size = parsed;
      continue;
    }

    if (line.startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/);
      if (parts.length < 4) throw new Error(`Malformed DOMAIN_MIN line: "${line}"`);
      domainMin = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
      continue;
    }

    if (line.startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/);
      if (parts.length < 4) throw new Error(`Malformed DOMAIN_MAX line: "${line}"`);
      domainMax = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
      continue;
    }

    if (line.startsWith('LUT_1D_SIZE')) {
      throw new Error('1D .cube LUTs are not supported by decodeCubeLut3D');
    }

    const parts = line.split(/\s+/);
    if (parts.length !== 3) {
      throw new Error(`Malformed .cube RGB entry: "${line}"`);
    }
    const r = Number(parts[0]);
    const g = Number(parts[1]);
    const b = Number(parts[2]);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      throw new Error(`Non-numeric .cube RGB entry: "${line}"`);
    }
    rawTriplets.push(r, g, b);
  }

  if (size === 0) {
    throw new Error('Invalid .cube LUT: missing LUT_3D_SIZE directive');
  }

  const expectedValues = size * size * size * 3;
  if (rawTriplets.length !== expectedValues) {
    throw new Error(
      `Invalid .cube LUT: expected ${size * size * size} RGB entries (${expectedValues} floats), got ${rawTriplets.length / 3}`,
    );
  }

  return {
    title,
    size,
    domainMin,
    domainMax,
    data: Float32Array.from(rawTriplets),
  };
}

function trilinearSample(
  fetchCorner: (ri: number, gi: number, bi: number) => RgbTuple,
  size: number,
  r: number,
  g: number,
  b: number,
): RgbTuple {
  const maxIdx = size - 1;
  const rf = clampUnit(r) * maxIdx;
  const gf = clampUnit(g) * maxIdx;
  const bf = clampUnit(b) * maxIdx;

  const r0 = Math.floor(rf);
  const g0 = Math.floor(gf);
  const b0 = Math.floor(bf);
  const r1 = Math.min(maxIdx, r0 + 1);
  const g1 = Math.min(maxIdx, g0 + 1);
  const b1 = Math.min(maxIdx, b0 + 1);

  const tr = rf - r0;
  const tg = gf - g0;
  const tb = bf - b0;

  const c000 = fetchCorner(r0, g0, b0);
  const c100 = fetchCorner(r1, g0, b0);
  const c010 = fetchCorner(r0, g1, b0);
  const c110 = fetchCorner(r1, g1, b0);
  const c001 = fetchCorner(r0, g0, b1);
  const c101 = fetchCorner(r1, g0, b1);
  const c011 = fetchCorner(r0, g1, b1);
  const c111 = fetchCorner(r1, g1, b1);

  const out: RgbTuple = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c00 = c000[ch]! * (1 - tr) + c100[ch]! * tr;
    const c10 = c010[ch]! * (1 - tr) + c110[ch]! * tr;
    const c01 = c001[ch]! * (1 - tr) + c101[ch]! * tr;
    const c11 = c011[ch]! * (1 - tr) + c111[ch]! * tr;
    const c0 = c00 * (1 - tg) + c10 * tg;
    const c1 = c01 * (1 - tg) + c11 * tg;
    out[ch] = c0 * (1 - tb) + c1 * tb;
  }
  return out;
}

/**
 * Sample a parsed CubeLut3D at normalized `(r, g, b)` in `[0, 1]` using trilinear interpolation.
 */
export function sampleCubeLut3D(lut: CubeLut3D, r: number, g: number, b: number): RgbTuple {
  const { size, data } = lut;
  return trilinearSample(
    (ri, gi, bi) => {
      const idx = ((bi * size + gi) * size + ri) * 3;
      return [data[idx]!, data[idx + 1]!, data[idx + 2]!];
    },
    size,
    r,
    g,
    b,
  );
}

function encodeStripLutInternal(
  transformRgb: RgbTransformFn,
  size: number,
  engine: StripLutEngine,
): StripLut3DResult {
  validateLutSize(size, 2, 64);

  const width = size * size;
  const height = size;
  const rgba = new Uint8Array(width * height * 4);
  const denom = size - 1;

  for (let b = 0; b < size; b++) {
    const bn = b / denom;
    for (let g = 0; g < size; g++) {
      const gn = g / denom;
      // Godot 4 uses top-to-bottom PNG orientation (y = 0 => G = 0, y = size - 1 => G = 1).
      // Unity URP uses bottom-to-top UV V-axis (v = 0 => G = 0 at bottom of PNG), so the
      // PNG row index MUST be vertically flipped: y = (size - 1) - g (top row is G = 1).
      const y = engine === 'unity' ? size - 1 - g : g;

      for (let r = 0; r < size; r++) {
        const rn = r / denom;
        const x = b * size + r;
        const [outR, outG, outB] = transformRgb(rn, gn, bn);
        const px = (y * width + x) * 4;
        rgba[px] = clampByte(clampUnit(outR) * 255);
        rgba[px + 1] = clampByte(clampUnit(outG) * 255);
        rgba[px + 2] = clampByte(clampUnit(outB) * 255);
        rgba[px + 3] = 255;
      }
    }
  }

  const png = encodePngRgba(width, height, rgba);
  return { width, height, size, engine, rgba, png };
}

/**
 * Encode a 3D Atmospheric LUT as a Godot 4 Horizontal Strip PNG (`size*size x size`).
 *
 * Coordinate mapping:
 * - `x = b * size + r`
 * - `y = g` (top row `y = 0` corresponds to `G = 0`, matching Godot 4's top-down texture UV convention).
 */
export function encodeGodotStripLut3D(transformRgb: RgbTransformFn, size = 32): StripLut3DResult {
  return encodeStripLutInternal(transformRgb, size, 'godot');
}

/**
 * Encode a 3D Atmospheric LUT as a Unity URP Horizontal Strip PNG (`size*size x size`)
 * with the **Flipped Green Axis** convention.
 *
 * Coordinate mapping:
 * - `x = b * size + r`
 * - `y = (size - 1) - g` (top row `y = 0` corresponds to `G = 1`, bottom row `y = size - 1`
 *   corresponds to `G = 0`, matching Unity URP's bottom-up `v = 0..1` strip LUT sampling).
 */
export function encodeUnityUrpStripLut3D(
  transformRgb: RgbTransformFn,
  size = 32,
): StripLut3DResult {
  return encodeStripLutInternal(transformRgb, size, 'unity');
}

/**
 * Sample a horizontal strip 3D LUT RGBA buffer using the exact sampling convention of either
 * Godot 4 (`engine = 'godot'`) or Unity URP (`engine = 'unity'`), with trilinear interpolation.
 */
export function sampleStripLut3D(
  rgba: Uint8Array,
  size: number,
  r: number,
  g: number,
  b: number,
  engine: StripLutEngine,
): RgbTuple {
  validateLutSize(size, 2, 64);
  const width = size * size;
  const height = size;
  if (rgba.length !== width * height * 4) {
    throw new Error(
      `Strip LUT buffer length mismatch for size ${size}: expected ${width * height * 4}, got ${rgba.length}`,
    );
  }

  return trilinearSample(
    (ri, gi, bi) => {
      const x = bi * size + ri;
      const y = engine === 'unity' ? size - 1 - gi : gi;
      const px = (y * width + x) * 4;
      return [rgba[px]! / 255, rgba[px + 1]! / 255, rgba[px + 2]! / 255];
    },
    size,
    r,
    g,
    b,
  );
}
