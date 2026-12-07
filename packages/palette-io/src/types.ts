/**
 * Shared types and zero-DOM color helpers for @chromalint/palette-io.
 */

export interface RgbColor {
  /** Red channel in [0, 255] */
  r: number;
  /** Green channel in [0, 255] */
  g: number;
  /** Blue channel in [0, 255] */
  b: number;
}

export interface RgbaColor extends RgbColor {
  /** Alpha channel in [0, 255] */
  a: number;
}

export type RgbTuple = [number, number, number];

export type AseColorType = 'global' | 'spot' | 'normal';

export interface PaletteSwatch {
  name: string;
  color: RgbColor;
  /** Optional alpha in [0, 255], defaults to 255 */
  alpha?: number;
  /** Optional group name (used by .ase group blocks and token namespaces) */
  group?: string;
  /** Optional Adobe Swatch Exchange color type */
  colorType?: AseColorType;
}

export interface PaletteGroup {
  name: string;
  swatches: PaletteSwatch[];
}

export interface PaletteDocument {
  name: string;
  columns?: number;
  comments?: string[];
  swatches: PaletteSwatch[];
  /** Optional explicit groups (if omitted on encode, groups can be inferred from swatch.group) */
  groups?: PaletteGroup[];
}

export interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8Array;
  colorType: number;
  bitDepth: number;
}

export interface PngChunk {
  type: string;
  data: Uint8Array;
  crc: number;
}

export interface SwapLutVariant {
  name: string;
  colors: RgbColor[];
}

export interface SwapLutRowMetadata {
  rowIndex: number;
  name: string;
  hexColors: string[];
}

export interface SwapLutMetadata {
  width: number;
  height: number;
  paletteSize: number;
  variantCount: number;
  rows: SwapLutRowMetadata[];
}

export interface SwapLutResult {
  width: number;
  height: number;
  rgba: Uint8Array;
  png: Uint8Array;
  metadata: SwapLutMetadata;
}

export interface IndexedRemapEntry {
  index: number;
  sourceHex: string;
  targetHex: string;
  pixelCount: number;
}

export interface IndexedRemapOptions {
  /**
   * Optional alpha palette (0..255 per palette index) to embed in the indexed PNG tRNS chunk.
   * When omitted, the indexed PNG is opaque (or uses transparentIndex if specified).
   */
  alphaPalette?: Uint8Array;
}

export interface IndexedRemapResult {
  width: number;
  height: number;
  indices: Uint8Array;
  indexedPng: Uint8Array;
  remappedRgba: Uint8Array;
  remapTable: IndexedRemapEntry[];
}

export interface SwapShaderOptions {
  paletteSize: number;
  variantCount: number;
  variantNames: string[];
}

export interface SwapShadersResult {
  godot4: string;
  unityUrp: string;
}

export type RgbTransformFn = (r: number, g: number, b: number) => RgbTuple;

export interface CubeLutOptions {
  size?: number;
  title?: string;
  domainMin?: RgbTuple;
  domainMax?: RgbTuple;
}

export interface CubeLut3D {
  title: string;
  size: number;
  domainMin: RgbTuple;
  domainMax: RgbTuple;
  /** Flat RGB float triplets in [0, 1], R fastest, then G, then B (length = size^3 * 3) */
  data: Float32Array;
}

export type StripLutEngine = 'godot' | 'unity';

export interface StripLut3DResult {
  width: number;
  height: number;
  size: number;
  engine: StripLutEngine;
  rgba: Uint8Array;
  png: Uint8Array;
}

export interface CssTokensOptions {
  selector?: string;
  prefix?: string;
}

export interface DesignTokensOptions {
  groupName?: string;
  pretty?: boolean;
}

/** Clamp a numeric value to an integer byte in [0, 255]. */
export function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

/** Clamp a numeric value to [0, 1]. */
export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/** Normalize an RgbColor so all channels are integer bytes in [0, 255]. */
export function normalizeRgb(color: RgbColor): RgbColor {
  return {
    r: clampByte(color.r),
    g: clampByte(color.g),
    b: clampByte(color.b),
  };
}

/** Convert an RgbColor to uppercase `#RRGGBB` hex string. */
export function rgbToHex(color: RgbColor): string {
  const r = clampByte(color.r).toString(16).padStart(2, '0');
  const g = clampByte(color.g).toString(16).padStart(2, '0');
  const b = clampByte(color.b).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`.toUpperCase();
}

/** Parse `#RGB`, `#RRGGBB`, or `RRGGBB` hex string into RgbColor. */
export function hexToRgb(hex: string): RgbColor {
  const cleaned = hex.trim().replace(/^#/, '');
  if (cleaned.length === 3) {
    const r = Number.parseInt(cleaned[0]! + cleaned[0]!, 16);
    const g = Number.parseInt(cleaned[1]! + cleaned[1]!, 16);
    const b = Number.parseInt(cleaned[2]! + cleaned[2]!, 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
      throw new Error(`Invalid hex color: "${hex}"`);
    }
    return { r, g, b };
  }
  if (cleaned.length === 6) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
      throw new Error(`Invalid hex color: "${hex}"`);
    }
    return { r, g, b };
  }
  throw new Error(`Invalid hex color: "${hex}"`);
}
