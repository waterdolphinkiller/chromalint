import {
  clampByte,
  clampUnit,
  normalizeRgb,
  rgbToHex,
  type AseColorType,
  type CssTokensOptions,
  type DesignTokensOptions,
  type PaletteDocument,
  type PaletteGroup,
  type PaletteSwatch,
  type RgbColor,
} from './types.js';

function toDocument(input: PaletteDocument | PaletteSwatch[], defaultName: string): PaletteDocument {
  if (Array.isArray(input)) {
    return { name: defaultName, swatches: input };
  }
  return input;
}

function encodeUtf16BeNullTerminated(str: string): Uint8Array {
  const codeUnits = str.length + 1;
  const out = new Uint8Array(codeUnits * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < str.length; i++) {
    view.setUint16(i * 2, str.charCodeAt(i), false);
  }
  view.setUint16(str.length * 2, 0, false);
  return out;
}

function decodeUtf16Be(bytes: Uint8Array, byteOffset: number, codeUnits: number): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let out = '';
  for (let i = 0; i < codeUnits; i++) {
    const unit = view.getUint16(byteOffset + i * 2, false);
    if (unit === 0 && i === codeUnits - 1) {
      break;
    }
    if (unit !== 0) {
      out += String.fromCharCode(unit);
    }
  }
  return out;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

// ============================================================================
// 1. Adobe Swatch Exchange (.ase) v1.0 — Big-Endian, UTF-16BE, RGB float32
// ============================================================================

const ASE_BLOCK_GROUP_START = 0xc001;
const ASE_BLOCK_GROUP_END = 0xc002;
const ASE_BLOCK_COLOR_ENTRY = 0x0001;

function aseColorTypeToCode(type?: AseColorType): number {
  switch (type) {
    case 'global':
      return 0;
    case 'spot':
      return 1;
    case 'normal':
    default:
      return 2;
  }
}

function codeToAseColorType(code: number): AseColorType {
  if (code === 0) return 'global';
  if (code === 1) return 'spot';
  return 'normal';
}

function buildAseGroupStartBlock(name: string): Uint8Array {
  const nameBytes = encodeUtf16BeNullTerminated(name);
  const blockLen = 2 + nameBytes.length;
  const buf = new Uint8Array(6 + blockLen);
  const view = new DataView(buf.buffer);
  view.setUint16(0, ASE_BLOCK_GROUP_START, false);
  view.setUint32(2, blockLen, false);
  view.setUint16(6, name.length + 1, false);
  buf.set(nameBytes, 8);
  return buf;
}

function buildAseGroupEndBlock(): Uint8Array {
  const buf = new Uint8Array(6);
  const view = new DataView(buf.buffer);
  view.setUint16(0, ASE_BLOCK_GROUP_END, false);
  view.setUint32(2, 0, false);
  return buf;
}

function buildAseColorEntryBlock(swatch: PaletteSwatch): Uint8Array {
  const nameBytes = encodeUtf16BeNullTerminated(swatch.name);
  // 2 (nameLen) + nameBytes + 4 ('RGB ') + 12 (3x float32) + 2 (colorType)
  const blockLen = 2 + nameBytes.length + 4 + 12 + 2;
  const buf = new Uint8Array(6 + blockLen);
  const view = new DataView(buf.buffer);

  let pos = 0;
  view.setUint16(pos, ASE_BLOCK_COLOR_ENTRY, false);
  pos += 2;
  view.setUint32(pos, blockLen, false);
  pos += 4;
  view.setUint16(pos, swatch.name.length + 1, false);
  pos += 2;
  buf.set(nameBytes, pos);
  pos += nameBytes.length;

  // Color model 'RGB '
  buf[pos++] = 0x52; // 'R'
  buf[pos++] = 0x47; // 'G'
  buf[pos++] = 0x42; // 'B'
  buf[pos++] = 0x20; // ' '

  const rgb = normalizeRgb(swatch.color);
  view.setFloat32(pos, rgb.r / 255, false);
  pos += 4;
  view.setFloat32(pos, rgb.g / 255, false);
  pos += 4;
  view.setFloat32(pos, rgb.b / 255, false);
  pos += 4;

  view.setUint16(pos, aseColorTypeToCode(swatch.colorType), false);
  return buf;
}

/**
 * Encode a palette document or swatch array into Adobe Swatch Exchange (.ase v1.0) binary format.
 * Preserves Unicode/CJK names (UTF-16BE), group blocks, and RGB float32 values.
 */
export function encodeAse(input: PaletteDocument | PaletteSwatch[]): Uint8Array {
  const doc = toDocument(input, 'ChromaLint Palette');
  const blocks: Uint8Array[] = [];

  if (doc.groups && doc.groups.length > 0) {
    const groupedSet = new Set<PaletteSwatch>();
    for (const group of doc.groups) {
      blocks.push(buildAseGroupStartBlock(group.name));
      for (const swatch of group.swatches) {
        groupedSet.add(swatch);
        blocks.push(buildAseColorEntryBlock(swatch));
      }
      blocks.push(buildAseGroupEndBlock());
    }
    for (const swatch of doc.swatches) {
      if (!groupedSet.has(swatch)) {
        blocks.push(buildAseColorEntryBlock(swatch));
      }
    }
  } else {
    let activeGroup: string | undefined;
    for (const swatch of doc.swatches) {
      const nextGroup = swatch.group && swatch.group.length > 0 ? swatch.group : undefined;
      if (nextGroup !== activeGroup) {
        if (activeGroup !== undefined) {
          blocks.push(buildAseGroupEndBlock());
        }
        if (nextGroup !== undefined) {
          blocks.push(buildAseGroupStartBlock(nextGroup));
        }
        activeGroup = nextGroup;
      }
      blocks.push(buildAseColorEntryBlock(swatch));
    }
    if (activeGroup !== undefined) {
      blocks.push(buildAseGroupEndBlock());
    }
  }

  const header = new Uint8Array(12);
  const headerView = new DataView(header.buffer);
  // Signature 'ASEF'
  header[0] = 0x41;
  header[1] = 0x53;
  header[2] = 0x45;
  header[3] = 0x46;
  headerView.setUint16(4, 1, false); // major v1
  headerView.setUint16(6, 0, false); // minor v0
  headerView.setUint32(8, blocks.length, false);

  return concatUint8Arrays([header, ...blocks]);
}

function cmykFloatToRgb(c: number, m: number, y: number, k: number): RgbColor {
  const r = (1 - clampUnit(c)) * (1 - clampUnit(k));
  const g = (1 - clampUnit(m)) * (1 - clampUnit(k));
  const b = (1 - clampUnit(y)) * (1 - clampUnit(k));
  return {
    r: clampByte(r * 255),
    g: clampByte(g * 255),
    b: clampByte(b * 255),
  };
}

function labToRgb(L: number, a: number, b: number): RgbColor {
  // ASE stores L in [0, 1] (scaled 0..100 in CIE Lab) and a, b in [-128, 127]
  const lStar = L <= 1 ? L * 100 : L;
  const fy = (lStar + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const delta = 6 / 29;
  const fInv = (t: number): number =>
    t > delta ? t * t * t : 3 * delta * delta * (t - 4 / 29);

  // D65 reference white
  const X = 0.95047 * fInv(fx);
  const Y = 1.0 * fInv(fy);
  const Z = 1.08883 * fInv(fz);

  const linR = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
  const linG = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z;
  const linB = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;

  const toSrgb = (c: number): number => {
    const clamped = clampUnit(c);
    return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  };

  return {
    r: clampByte(toSrgb(linR) * 255),
    g: clampByte(toSrgb(linG) * 255),
    b: clampByte(toSrgb(linB) * 255),
  };
}

/**
 * Decode an Adobe Swatch Exchange (.ase) binary buffer into a PaletteDocument.
 */
export function decodeAse(bytes: Uint8Array): PaletteDocument {
  if (bytes.length < 12) {
    throw new Error('Invalid ASE file: shorter than 12-byte header');
  }
  if (bytes[0] !== 0x41 || bytes[1] !== 0x53 || bytes[2] !== 0x45 || bytes[3] !== 0x46) {
    throw new Error('Invalid ASE file: magic signature must be "ASEF"');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const versionMajor = view.getUint16(4, false);
  const versionMinor = view.getUint16(6, false);
  if (versionMajor !== 1) {
    throw new Error(`Unsupported ASE version: ${versionMajor}.${versionMinor}`);
  }

  const blockCount = view.getUint32(8, false);
  const swatches: PaletteSwatch[] = [];
  const groups: PaletteGroup[] = [];
  let currentGroup: PaletteGroup | null = null;
  let pos = 12;

  for (let b = 0; b < blockCount; b++) {
    if (pos + 6 > bytes.length) {
      throw new Error(`Invalid ASE file: truncated block header at block ${b}`);
    }
    const blockType = view.getUint16(pos, false);
    const blockLen = view.getUint32(pos + 2, false);
    pos += 6;

    if (pos + blockLen > bytes.length) {
      throw new Error(`Invalid ASE file: truncated block payload at block ${b}`);
    }

    const blockEnd = pos + blockLen;

    if (blockType === ASE_BLOCK_GROUP_START) {
      const nameLen = view.getUint16(pos, false);
      const name = decodeUtf16Be(bytes, pos + 2, nameLen);
      currentGroup = { name, swatches: [] };
      groups.push(currentGroup);
    } else if (blockType === ASE_BLOCK_GROUP_END) {
      currentGroup = null;
    } else if (blockType === ASE_BLOCK_COLOR_ENTRY) {
      let cur = pos;
      const nameLen = view.getUint16(cur, false);
      cur += 2;
      const name = decodeUtf16Be(bytes, cur, nameLen);
      cur += nameLen * 2;

      const model = String.fromCharCode(
        bytes[cur]!,
        bytes[cur + 1]!,
        bytes[cur + 2]!,
        bytes[cur + 3]!,
      );
      cur += 4;

      let color: RgbColor;
      if (model === 'RGB ') {
        const r = view.getFloat32(cur, false);
        const g = view.getFloat32(cur + 4, false);
        const bl = view.getFloat32(cur + 8, false);
        cur += 12;
        color = {
          r: clampByte(clampUnit(r) * 255),
          g: clampByte(clampUnit(g) * 255),
          b: clampByte(clampUnit(bl) * 255),
        };
      } else if (model === 'CMYK') {
        const c = view.getFloat32(cur, false);
        const m = view.getFloat32(cur + 4, false);
        const y = view.getFloat32(cur + 8, false);
        const k = view.getFloat32(cur + 12, false);
        cur += 16;
        color = cmykFloatToRgb(c, m, y, k);
      } else if (model === 'LAB ') {
        const L = view.getFloat32(cur, false);
        const a = view.getFloat32(cur + 4, false);
        const bl = view.getFloat32(cur + 8, false);
        cur += 12;
        color = labToRgb(L, a, bl);
      } else if (model === 'Gray') {
        const gray = clampByte(clampUnit(view.getFloat32(cur, false)) * 255);
        cur += 4;
        color = { r: gray, g: gray, b: gray };
      } else {
        throw new Error(`Unsupported ASE color model: "${model}"`);
      }

      const colorTypeCode = cur + 2 <= blockEnd ? view.getUint16(cur, false) : 2;
      const swatch: PaletteSwatch = {
        name,
        color,
        colorType: codeToAseColorType(colorTypeCode),
        ...(currentGroup ? { group: currentGroup.name } : {}),
      };
      swatches.push(swatch);
      if (currentGroup) {
        currentGroup.swatches.push(swatch);
      }
    }

    pos = blockEnd;
  }

  return {
    name: groups[0]?.name ?? 'ASE Palette',
    swatches,
    ...(groups.length > 0 ? { groups } : {}),
  };
}

// ============================================================================
// 2. Photoshop Color Swatch (.aco) — Version 1 + Version 2 (UTF-16BE names)
// ============================================================================

/**
 * Encode a palette into Photoshop Color Swatch (.aco) containing both v1 (RGB) and v2 (RGB + UTF-16BE names).
 */
export function encodeAco(input: PaletteDocument | PaletteSwatch[]): Uint8Array {
  const doc = toDocument(input, 'ChromaLint Palette');
  const swatches = doc.swatches;
  if (swatches.length > 65535) {
    throw new Error(`ACO format supports at most 65535 swatches, got ${swatches.length}`);
  }

  // Section 1 (v1): 4-byte header + 10 bytes per swatch
  const v1 = new Uint8Array(4 + swatches.length * 10);
  const v1View = new DataView(v1.buffer);
  v1View.setUint16(0, 1, false);
  v1View.setUint16(2, swatches.length, false);

  for (let i = 0; i < swatches.length; i++) {
    const rgb = normalizeRgb(swatches[i]!.color);
    const off = 4 + i * 10;
    v1View.setUint16(off, 0, false); // Color space 0 = RGB
    v1View.setUint16(off + 2, rgb.r * 257, false);
    v1View.setUint16(off + 4, rgb.g * 257, false);
    v1View.setUint16(off + 6, rgb.b * 257, false);
    v1View.setUint16(off + 8, 0, false);
  }

  // Section 2 (v2): 4-byte header + per swatch: 10 bytes + uint32 nameLen + UTF-16BE null-terminated
  const v2Parts: Uint8Array[] = [];
  const v2Header = new Uint8Array(4);
  const v2HeaderView = new DataView(v2Header.buffer);
  v2HeaderView.setUint16(0, 2, false);
  v2HeaderView.setUint16(2, swatches.length, false);
  v2Parts.push(v2Header);

  for (let i = 0; i < swatches.length; i++) {
    const swatch = swatches[i]!;
    const rgb = normalizeRgb(swatch.color);
    const nameBytes = encodeUtf16BeNullTerminated(swatch.name);
    const entry = new Uint8Array(14 + nameBytes.length);
    const view = new DataView(entry.buffer);
    view.setUint16(0, 0, false); // RGB
    view.setUint16(2, rgb.r * 257, false);
    view.setUint16(4, rgb.g * 257, false);
    view.setUint16(6, rgb.b * 257, false);
    view.setUint16(8, 0, false);
    view.setUint32(10, swatch.name.length + 1, false);
    entry.set(nameBytes, 14);
    v2Parts.push(entry);
  }

  return concatUint8Arrays([v1, ...v2Parts]);
}

function hsb16ToRgb(h16: number, s16: number, b16: number): RgbColor {
  const h = (h16 / 65535) * 360;
  const s = s16 / 65535;
  const v = b16 / 65535;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return {
    r: clampByte((r + m) * 255),
    g: clampByte((g + m) * 255),
    b: clampByte((b + m) * 255),
  };
}

function decodeAcoColor(colorSpace: number, w: number, x: number, y: number, z: number): RgbColor {
  switch (colorSpace) {
    case 0: // RGB (0..65535)
      return {
        r: clampByte(Math.round((w * 255) / 65535)),
        g: clampByte(Math.round((x * 255) / 65535)),
        b: clampByte(Math.round((y * 255) / 65535)),
      };
    case 1: // HSB
      return hsb16ToRgb(w, x, y);
    case 2: // CMYK (Photoshop stores inverted 0..65535 where 0 = 100% ink, 65535 = 0% ink)
      return cmykFloatToRgb(1 - w / 65535, 1 - x / 65535, 1 - y / 65535, 1 - z / 65535);
    case 8: {
      // Grayscale (0..10000 where 0 = white, 10000 = black)
      const val = clampByte((1 - Math.min(w, 10000) / 10000) * 255);
      return { r: val, g: val, b: val };
    }
    default:
      throw new Error(`Unsupported ACO color space id: ${colorSpace}`);
  }
}

/**
 * Decode a Photoshop Color Swatch (.aco) buffer (supports v1-only, v1+v2, or v2-only).
 * Prefers v2 section when present to preserve UTF-16BE swatch names.
 */
export function decodeAco(bytes: Uint8Array): PaletteDocument {
  if (bytes.length < 4) {
    throw new Error('Invalid ACO file: shorter than 4-byte header');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const parseSection = (
    startOffset: number,
  ): { version: number; swatches: PaletteSwatch[]; nextOffset: number } => {
    if (startOffset + 4 > bytes.length) {
      throw new Error('Invalid ACO file: truncated section header');
    }
    const version = view.getUint16(startOffset, false);
    const count = view.getUint16(startOffset + 2, false);
    if (version !== 1 && version !== 2) {
      throw new Error(`Unsupported ACO version: ${version}`);
    }

    let pos = startOffset + 4;
    const swatches: PaletteSwatch[] = [];

    for (let i = 0; i < count; i++) {
      if (pos + 10 > bytes.length) {
        throw new Error(`Invalid ACO file: truncated swatch entry ${i} in v${version}`);
      }
      const colorSpace = view.getUint16(pos, false);
      const w = view.getUint16(pos + 2, false);
      const x = view.getUint16(pos + 4, false);
      const y = view.getUint16(pos + 6, false);
      const z = view.getUint16(pos + 8, false);
      pos += 10;

      const color = decodeAcoColor(colorSpace, w, x, y, z);
      let name = `Swatch ${i + 1}`;

      if (version === 2) {
        if (pos + 4 > bytes.length) {
          throw new Error(`Invalid ACO v2 file: truncated name length at swatch ${i}`);
        }
        const nameLen = view.getUint32(pos, false);
        pos += 4;
        if (pos + nameLen * 2 > bytes.length) {
          throw new Error(`Invalid ACO v2 file: truncated UTF-16BE name at swatch ${i}`);
        }
        name = decodeUtf16Be(bytes, pos, nameLen);
        pos += nameLen * 2;
      }

      swatches.push({ name, color });
    }

    return { version, swatches, nextOffset: pos };
  };

  const first = parseSection(0);
  if (first.version === 1 && first.nextOffset + 4 <= bytes.length) {
    const nextVersion = view.getUint16(first.nextOffset, false);
    if (nextVersion === 2) {
      const second = parseSection(first.nextOffset);
      return { name: 'ACO Palette', swatches: second.swatches };
    }
  }

  return { name: 'ACO Palette', swatches: first.swatches };
}

// ============================================================================
// 3. GIMP / Aseprite / Krita Palette (.gpl)
// ============================================================================

/**
 * Encode a palette into GIMP / Aseprite / Krita (.gpl) plain-text palette format.
 */
export function encodeGpl(input: PaletteDocument | PaletteSwatch[]): string {
  const doc = toDocument(input, 'ChromaLint Palette');
  const lines: string[] = [
    'GIMP Palette',
    `Name: ${doc.name.replace(/[\r\n]+/g, ' ').trim() || 'ChromaLint Palette'}`,
    `Columns: ${Math.max(0, Math.floor(doc.columns ?? 0))}`,
  ];

  if (doc.comments && doc.comments.length > 0) {
    for (const comment of doc.comments) {
      lines.push(`# ${comment.replace(/[\r\n]+/g, ' ')}`);
    }
  } else {
    lines.push('# Generated by ChromaLint');
  }

  for (const swatch of doc.swatches) {
    const rgb = normalizeRgb(swatch.color);
    const r = String(rgb.r).padStart(3, ' ');
    const g = String(rgb.g).padStart(3, ' ');
    const b = String(rgb.b).padStart(3, ' ');
    const cleanName = swatch.name.replace(/[\r\n]+/g, ' ').trim();
    lines.push(cleanName.length > 0 ? `${r} ${g} ${b}\t${cleanName}` : `${r} ${g} ${b}`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Decode a GIMP / Aseprite / Krita (.gpl) text palette into a PaletteDocument.
 */
export function decodeGpl(text: string): PaletteDocument {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');

  let headerFound = false;
  let name = 'GPL Palette';
  let columns = 0;
  const comments: string[] = [];
  const swatches: PaletteSwatch[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) continue;

    if (!headerFound) {
      if (trimmed !== 'GIMP Palette') {
        throw new Error(`Invalid GPL palette: expected "GIMP Palette" header, got "${trimmed}"`);
      }
      headerFound = true;
      continue;
    }

    if (trimmed.startsWith('#')) {
      comments.push(trimmed.slice(1).trim());
      continue;
    }

    if (trimmed.startsWith('Name:')) {
      name = trimmed.slice(5).trim();
      continue;
    }

    if (trimmed.startsWith('Columns:')) {
      const parsedCols = Number.parseInt(trimmed.slice(8).trim(), 10);
      if (!Number.isNaN(parsedCols) && parsedCols >= 0) {
        columns = parsedCols;
      }
      continue;
    }

    const match = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:[ \t]+(.*))?$/.exec(rawLine);
    if (!match) {
      throw new Error(`Invalid GPL swatch line: "${rawLine}"`);
    }

    const r = Number.parseInt(match[1]!, 10);
    const g = Number.parseInt(match[2]!, 10);
    const b = Number.parseInt(match[3]!, 10);
    if (r > 255 || g > 255 || b > 255) {
      throw new Error(`GPL RGB channel out of 0..255 range: "${rawLine}"`);
    }
    const swatchName = (match[4] ?? '').trim() || `Color ${swatches.length + 1}`;
    swatches.push({
      name: swatchName,
      color: { r, g, b },
    });
  }

  if (!headerFound) {
    throw new Error('Invalid GPL palette: empty input or missing "GIMP Palette" header');
  }

  return {
    name,
    columns,
    comments,
    swatches,
  };
}

// ============================================================================
// 4. Godot 4 ColorPalette Resource (.tres)
// ============================================================================

function formatGodotFloat(value: number): string {
  const fixed = clampUnit(value).toFixed(6).replace(/\.?0+$/, '');
  return fixed.includes('.') ? fixed : `${fixed}.0`;
}

/**
 * Encode a palette as a Godot 4 ColorPalette `.tres` resource.
 */
export function encodeGodotTres(input: PaletteDocument | PaletteSwatch[]): string {
  const doc = toDocument(input, 'ChromaLint Palette');
  const values: string[] = [];

  for (const swatch of doc.swatches) {
    const rgb = normalizeRgb(swatch.color);
    const alpha = swatch.alpha !== undefined ? clampByte(swatch.alpha) : 255;
    values.push(
      formatGodotFloat(rgb.r / 255),
      formatGodotFloat(rgb.g / 255),
      formatGodotFloat(rgb.b / 255),
      formatGodotFloat(alpha / 255),
    );
  }

  const lines = [
    '[gd_resource type="ColorPalette" format=3]',
    '',
    `; Palette: ${doc.name.replace(/[\r\n]+/g, ' ')}`,
    '; Generated by ChromaLint',
    '[resource]',
    `colors = PackedColorArray(${values.join(', ')})`,
  ];

  return `${lines.join('\n')}\n`;
}

// ============================================================================
// 5. CSS Custom Properties & W3C Design Tokens JSON
// ============================================================================

function toTokenSlug(name: string, fallbackIndex: number): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9\-\u00a0-\uffff]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug : `swatch-${fallbackIndex + 1}`;
}

function formatHexWithOptionalAlpha(swatch: PaletteSwatch): string {
  const hex = rgbToHex(swatch.color);
  if (swatch.alpha !== undefined && clampByte(swatch.alpha) < 255) {
    const aHex = clampByte(swatch.alpha).toString(16).padStart(2, '0').toUpperCase();
    return `${hex}${aHex}`;
  }
  return hex;
}

/**
 * Encode a palette as CSS Custom Properties (`--color-*`).
 */
export function encodeCssTokens(
  input: PaletteDocument | PaletteSwatch[],
  options: CssTokensOptions = {},
): string {
  const doc = toDocument(input, 'ChromaLint Palette');
  const selector = options.selector ?? ':root';
  const prefix = options.prefix ?? 'color';

  const seen = new Map<string, number>();
  const declarations: string[] = [];

  for (let i = 0; i < doc.swatches.length; i++) {
    const swatch = doc.swatches[i]!;
    const groupPrefix = swatch.group ? `${toTokenSlug(swatch.group, i)}-` : '';
    const baseKey = `${groupPrefix}${toTokenSlug(swatch.name, i)}`;
    const count = (seen.get(baseKey) ?? 0) + 1;
    seen.set(baseKey, count);
    const finalKey = count === 1 ? baseKey : `${baseKey}-${count}`;
    const varName = prefix.length > 0 ? `--${prefix}-${finalKey}` : `--${finalKey}`;
    declarations.push(`  ${varName}: ${formatHexWithOptionalAlpha(swatch)};`);
  }

  return `/* ${doc.name} — Generated by ChromaLint */\n${selector} {\n${declarations.join('\n')}\n}\n`;
}

interface DesignTokenLeaf {
  $type: 'color';
  $value: string;
  $description?: string;
}

type DesignTokenNode = DesignTokenLeaf | { [key: string]: DesignTokenNode };

/**
 * Encode a palette as W3C Design Tokens Community Group (DTCG) JSON.
 */
export function encodeDesignTokensJson(
  input: PaletteDocument | PaletteSwatch[],
  options: DesignTokensOptions = {},
): string {
  const doc = toDocument(input, 'ChromaLint Palette');
  const rootKey = options.groupName ?? toTokenSlug(doc.name, 0);
  const pretty = options.pretty ?? true;

  const groupBucket: Record<string, DesignTokenNode> = {};
  const seenKeys = new Map<string, number>();

  const uniqueKey = (scope: string, raw: string): string => {
    const lookup = `${scope}::${raw}`;
    const count = (seenKeys.get(lookup) ?? 0) + 1;
    seenKeys.set(lookup, count);
    return count === 1 ? raw : `${raw}-${count}`;
  };

  for (let i = 0; i < doc.swatches.length; i++) {
    const swatch = doc.swatches[i]!;
    const leaf: DesignTokenLeaf = {
      $type: 'color',
      $value: formatHexWithOptionalAlpha(swatch),
      $description: swatch.name,
    };

    if (swatch.group && swatch.group.trim().length > 0) {
      const grpKey = toTokenSlug(swatch.group, i);
      let grpObj = groupBucket[grpKey];
      if (!grpObj || '$type' in grpObj) {
        grpObj = {};
        groupBucket[grpKey] = grpObj;
      }
      const key = uniqueKey(grpKey, toTokenSlug(swatch.name, i));
      grpObj[key] = leaf;
    } else {
      const key = uniqueKey('', toTokenSlug(swatch.name, i));
      groupBucket[key] = leaf;
    }
  }

  const payload = {
    [rootKey]: groupBucket,
  };

  return pretty ? `${JSON.stringify(payload, null, 2)}\n` : JSON.stringify(payload);
}
