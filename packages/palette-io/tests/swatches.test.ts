import { describe, expect, it } from 'vitest';
import {
  clampByte,
  clampUnit,
  decodeAco,
  decodeAse,
  decodeGpl,
  encodeAco,
  encodeAse,
  encodeCssTokens,
  encodeDesignTokensJson,
  encodeGodotTres,
  encodeGpl,
  hexToRgb,
  rgbToHex,
  type PaletteDocument,
  type PaletteSwatch,
} from '../src/index.js';

const UNICODE_SWATCHES: PaletteSwatch[] = [
  { name: 'Primary 朱红', color: { r: 214, g: 58, b: 47 }, group: 'Faction 阵营', colorType: 'global' },
  { name: 'Shadow 藍色 (Cool)', color: { r: 34, g: 52, b: 96 }, group: 'Faction 阵营', colorType: 'spot' },
  { name: 'Skin ハイライト', color: { r: 247, g: 216, b: 192 }, group: 'Character 角色', colorType: 'normal' },
  { name: 'Accent 골드 ★', color: { r: 242, g: 196, b: 68 } },
];

describe('Color utility helpers', () => {
  it('handles rgbToHex, hexToRgb, clampByte, and clampUnit', () => {
    expect(rgbToHex({ r: 15, g: 160, b: 255 })).toBe('#0FA0FF');
    expect(hexToRgb('#0fa0ff')).toEqual({ r: 15, g: 160, b: 255 });
    expect(hexToRgb('#F0A')).toEqual({ r: 255, g: 0, b: 170 });
    expect(clampByte(-5)).toBe(0);
    expect(clampByte(300)).toBe(255);
    expect(clampByte(Number.NaN)).toBe(0);
    expect(clampUnit(-1)).toBe(0);
    expect(clampUnit(2)).toBe(1);
    expect(clampUnit(Number.POSITIVE_INFINITY)).toBe(0);
    expect(() => hexToRgb('#ZZZZZZ')).toThrow();
    expect(() => hexToRgb('#1234')).toThrow();
  });
});

describe('Adobe Swatch Exchange (.ase) codec', () => {
  it('roundtrips UTF-16BE Unicode/CJK names, RGB float32 colors, groups, and color types', () => {
    const doc: PaletteDocument = {
      name: 'ChromaLint Hero',
      swatches: UNICODE_SWATCHES,
    };

    const bytes = encodeAse(doc);
    // Verify big-endian header: 'ASEF' + v1.0
    expect(String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!)).toBe('ASEF');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint16(4, false)).toBe(1);
    expect(view.getUint16(6, false)).toBe(0);

    const decoded = decodeAse(bytes);
    expect(decoded.swatches).toHaveLength(UNICODE_SWATCHES.length);
    expect(decoded.groups?.map((g) => g.name)).toEqual(['Faction 阵营', 'Character 角色']);

    for (let i = 0; i < UNICODE_SWATCHES.length; i++) {
      expect(decoded.swatches[i]!.name).toBe(UNICODE_SWATCHES[i]!.name);
      expect(decoded.swatches[i]!.color).toEqual(UNICODE_SWATCHES[i]!.color);
      expect(decoded.swatches[i]!.group).toBe(UNICODE_SWATCHES[i]!.group);
      expect(decoded.swatches[i]!.colorType).toBe(UNICODE_SWATCHES[i]!.colorType ?? 'normal');
    }
  });

  it('supports explicit PaletteDocument.groups plus ungrouped swatches', () => {
    const s1: PaletteSwatch = { name: 'A', color: { r: 10, g: 20, b: 30 } };
    const s2: PaletteSwatch = { name: 'B', color: { r: 40, g: 50, b: 60 } };
    const bytes = encodeAse({
      name: 'Explicit',
      groups: [{ name: 'Group One', swatches: [s1] }],
      swatches: [s1, s2],
    });
    const decoded = decodeAse(bytes);
    expect(decoded.swatches.map((s) => s.name)).toEqual(['A', 'B']);
    expect(decoded.swatches[0]!.group).toBe('Group One');
    expect(decoded.swatches[1]!.group).toBeUndefined();
  });

  it('decodes CMYK, Gray, and LAB ASE blocks and rejects invalid headers', () => {
    const buildBlock = (name: string, model: string, floats: number[]): Uint8Array => {
      const nameLen = name.length + 1;
      const blockLen = 2 + nameLen * 2 + 4 + floats.length * 4 + 2;
      const buf = new Uint8Array(6 + blockLen);
      const view = new DataView(buf.buffer);
      view.setUint16(0, 0x0001, false);
      view.setUint32(2, blockLen, false);
      view.setUint16(6, nameLen, false);
      let p = 8;
      for (let i = 0; i < name.length; i++) {
        view.setUint16(p, name.charCodeAt(i), false);
        p += 2;
      }
      view.setUint16(p, 0, false);
      p += 2;
      for (let i = 0; i < 4; i++) buf[p++] = model.charCodeAt(i);
      for (const f of floats) {
        view.setFloat32(p, f, false);
        p += 4;
      }
      view.setUint16(p, 2, false);
      return buf;
    };

    const blocks = [
      buildBlock('Cyan', 'CMYK', [1, 0, 0, 0]),
      buildBlock('MidGray', 'Gray', [0.5]),
      buildBlock('WhiteLab', 'LAB ', [1.0, 0, 0]),
    ];
    const header = new Uint8Array(12);
    header.set([0x41, 0x53, 0x45, 0x46], 0);
    const hv = new DataView(header.buffer);
    hv.setUint16(4, 1, false);
    hv.setUint16(6, 0, false);
    hv.setUint32(8, blocks.length, false);

    const total = 12 + blocks.reduce((a, b) => a + b.length, 0);
    const full = new Uint8Array(total);
    full.set(header, 0);
    let off = 12;
    for (const b of blocks) {
      full.set(b, off);
      off += b.length;
    }

    const decoded = decodeAse(full);
    expect(decoded.swatches[0]!.color).toEqual({ r: 0, g: 255, b: 255 });
    expect(decoded.swatches[1]!.color).toEqual({ r: 128, g: 128, b: 128 });
    expect(decoded.swatches[2]!.color).toEqual({ r: 255, g: 255, b: 255 });

    expect(() => decodeAse(new Uint8Array([1, 2, 3]))).toThrow(/header/i);
    expect(() => decodeAse(new Uint8Array(12))).toThrow(/ASEF/i);
  });
});

describe('Photoshop Color Swatch (.aco) codec', () => {
  it('roundtrips v1 + v2 ACO with exact RGB values and Unicode/CJK swatch names', () => {
    const bytes = encodeAco(UNICODE_SWATCHES);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Section 1 header: version 1, count N
    expect(view.getUint16(0, false)).toBe(1);
    expect(view.getUint16(2, false)).toBe(UNICODE_SWATCHES.length);
    // Section 2 header immediately after Section 1
    const v2Offset = 4 + UNICODE_SWATCHES.length * 10;
    expect(view.getUint16(v2Offset, false)).toBe(2);
    expect(view.getUint16(v2Offset + 2, false)).toBe(UNICODE_SWATCHES.length);

    const decoded = decodeAco(bytes);
    expect(decoded.swatches).toHaveLength(UNICODE_SWATCHES.length);
    for (let i = 0; i < UNICODE_SWATCHES.length; i++) {
      expect(decoded.swatches[i]!.name).toBe(UNICODE_SWATCHES[i]!.name);
      expect(decoded.swatches[i]!.color).toEqual(UNICODE_SWATCHES[i]!.color);
    }

    // Verify v1-only slice also decodes accurately with fallback names
    const v1Only = bytes.subarray(0, v2Offset);
    const decodedV1 = decodeAco(v1Only);
    expect(decodedV1.swatches).toHaveLength(UNICODE_SWATCHES.length);
    expect(decodedV1.swatches[0]!.color).toEqual(UNICODE_SWATCHES[0]!.color);
    expect(decodedV1.swatches[0]!.name).toBe('Swatch 1');
  });

  it('decodes HSB, CMYK, and Grayscale ACO color spaces and rejects bad inputs', () => {
    const buf = new Uint8Array(4 + 3 * 10);
    const view = new DataView(buf.buffer);
    view.setUint16(0, 1, false);
    view.setUint16(2, 3, false);
    // Entry 0: HSB pure red (h=0, s=65535, b=65535)
    view.setUint16(4, 1, false);
    view.setUint16(6, 0, false);
    view.setUint16(8, 65535, false);
    view.setUint16(10, 65535, false);
    // Entry 1: CMYK pure magenta (c=65535(0%), m=0(100%), y=65535(0%), k=65535(0%))
    view.setUint16(14, 2, false);
    view.setUint16(16, 65535, false);
    view.setUint16(18, 0, false);
    view.setUint16(20, 65535, false);
    view.setUint16(22, 65535, false);
    // Entry 2: Grayscale 50% (5000 / 10000)
    view.setUint16(24, 8, false);
    view.setUint16(26, 5000, false);

    const decoded = decodeAco(buf);
    expect(decoded.swatches[0]!.color).toEqual({ r: 255, g: 0, b: 0 });
    expect(decoded.swatches[1]!.color).toEqual({ r: 255, g: 0, b: 255 });
    expect(decoded.swatches[2]!.color).toEqual({ r: 128, g: 128, b: 128 });

    expect(() => decodeAco(new Uint8Array([0, 1]))).toThrow();
    expect(() => decodeAco(new Uint8Array([0, 9, 0, 0]))).toThrow(/version/i);

    // Standalone v2-only ACO (slice directly from v2Offset of a combined file)
    const combined = encodeAco([{ name: 'Solo 単独', color: { r: 12, g: 34, b: 56 } }]);
    const v2Only = combined.subarray(4 + 10);
    const decodedV2Only = decodeAco(v2Only);
    expect(decodedV2Only.swatches).toEqual([{ name: 'Solo 単独', color: { r: 12, g: 34, b: 56 } }]);
  });
});

describe('GIMP / Aseprite / Krita (.gpl) codec', () => {
  it('roundtrips GPL with Unicode/CJK names, columns, and comments', () => {
    const doc: PaletteDocument = {
      name: 'Ghibli Daylight 吉卜力',
      columns: 4,
      comments: ['Verified by ChromaLint'],
      swatches: UNICODE_SWATCHES,
    };

    const gplText = encodeGpl(doc);
    expect(gplText).toContain('GIMP Palette');
    expect(gplText).toContain('Name: Ghibli Daylight 吉卜力');
    expect(gplText).toContain('Columns: 4');

    const decoded = decodeGpl(`\uFEFF${gplText.replace(/\n/g, '\r\n')}`);
    expect(decoded.name).toBe('Ghibli Daylight 吉卜力');
    expect(decoded.columns).toBe(4);
    expect(decoded.comments).toEqual(['Verified by ChromaLint']);
    expect(decoded.swatches).toHaveLength(UNICODE_SWATCHES.length);
    for (let i = 0; i < UNICODE_SWATCHES.length; i++) {
      expect(decoded.swatches[i]!.name).toBe(UNICODE_SWATCHES[i]!.name);
      expect(decoded.swatches[i]!.color).toEqual(UNICODE_SWATCHES[i]!.color);
    }
  });

  it('rejects malformed GPL files', () => {
    expect(() => decodeGpl('')).toThrow(/GIMP Palette/i);
    expect(() => decodeGpl('Not A Palette\n0 0 0')).toThrow(/GIMP Palette/i);
    expect(() => decodeGpl('GIMP Palette\n300 0 0 Bad')).toThrow(/0\.\.255/i);
    expect(() => decodeGpl('GIMP Palette\nnot numbers')).toThrow(/Invalid GPL/i);
  });
});

describe('Godot .tres, CSS Custom Properties, and Design Tokens JSON', () => {
  it('encodes valid Godot 4 ColorPalette .tres resource', () => {
    const tres = encodeGodotTres({
      name: 'Starter',
      swatches: [
        { name: 'Black', color: { r: 0, g: 0, b: 0 } },
        { name: 'RedHalfAlpha', color: { r: 255, g: 0, b: 0 }, alpha: 128 },
      ],
    });
    expect(tres).toContain('[gd_resource type="ColorPalette" format=3]');
    expect(tres).toContain('[resource]');
    expect(tres).toContain('colors = PackedColorArray(0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 0.501961)');
  });

  it('encodes CSS custom properties with deduplication and alpha hex', () => {
    const css = encodeCssTokens(
      [
        { name: 'Primary', color: { r: 255, g: 16, b: 32 } },
        { name: 'Primary', color: { r: 16, g: 32, b: 255 }, alpha: 128 },
        { name: '!!!', color: { r: 1, g: 2, b: 3 } },
      ],
      { selector: '.theme-dark', prefix: 'cl' },
    );
    expect(css).toContain('.theme-dark {');
    expect(css).toContain('--cl-primary: #FF1020;');
    expect(css).toContain('--cl-primary-2: #1020FF80;');
    expect(css).toContain('--cl-swatch-3: #010203;');
  });

  it('encodes W3C Design Tokens JSON with grouped swatches', () => {
    const jsonText = encodeDesignTokensJson({
      name: 'Cyberpunk Neon',
      swatches: [
        { name: 'Cyan Glow', color: { r: 0, g: 245, b: 255 }, group: 'Accent' },
        { name: 'Cyan Glow', color: { r: 0, g: 180, b: 200 }, group: 'Accent' },
        { name: 'Base Ink', color: { r: 18, g: 20, b: 28 } },
      ],
    });
    const parsed = JSON.parse(jsonText) as Record<string, Record<string, unknown>>;
    const root = parsed['cyberpunk-neon'] as Record<string, Record<string, unknown>>;
    expect(root['base-ink']).toEqual({
      $type: 'color',
      $value: '#12141C',
      $description: 'Base Ink',
    });
    const accent = root['accent'] as Record<string, unknown>;
    expect(accent['cyan-glow']).toEqual({
      $type: 'color',
      $value: '#00F5FF',
      $description: 'Cyan Glow',
    });
    expect(accent['cyan-glow-2']).toEqual({
      $type: 'color',
      $value: '#00B4C8',
      $description: 'Cyan Glow',
    });
  });
});
