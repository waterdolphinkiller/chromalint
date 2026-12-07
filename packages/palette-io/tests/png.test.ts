import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  adler32,
  crc32,
  decodePngRgba,
  encodeIndexedPng,
  encodePngRgba,
  parsePngChunks,
  zlibDeflateStored,
  zlibInflate,
} from '../src/index.js';

function buildCustomPng(
  width: number,
  height: number,
  bitDepth: number,
  colorType: number,
  filteredScanlines: Uint8Array,
  extraChunks: Array<{ type: string; data: Uint8Array }> = [],
  zlibLevel = 6,
): Uint8Array {
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;

  const compressed = new Uint8Array(deflateSync(filteredScanlines, { level: zlibLevel }));
  const parts: Uint8Array[] = [sig, makeChunk('IHDR', ihdr)];
  for (const ch of extraChunks) {
    parts.push(makeChunk(ch.type, ch.data));
  }
  // Split into two IDAT chunks to exercise multi-IDAT concatenation
  const mid = Math.floor(compressed.length / 2);
  parts.push(makeChunk('IDAT', compressed.subarray(0, mid)));
  parts.push(makeChunk('IDAT', compressed.subarray(mid)));
  parts.push(makeChunk('IEND', new Uint8Array(0)));

  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const result = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    result.set(p, off);
    off += p.length;
  }
  return result;
}

describe('PNG codec (pure TypeScript)', () => {
  it('computes standard CRC32 and Adler32 test vectors', () => {
    const input = new TextEncoder().encode('123456789');
    expect(crc32(input)).toBe(0xcbf43926);
    expect(adler32(new TextEncoder().encode('Wikipedia'))).toBe(0x11e60398);
  });

  it('roundtrips RGBA8 PNG and verifies PNG signature, IHDR, IDAT, IEND chunks', () => {
    const width = 5;
    const height = 3;
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < rgba.length; i++) {
      rgba[i] = (i * 37 + 11) & 0xff;
    }

    const png = encodePngRgba(width, height, rgba);
    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

    const chunks = parsePngChunks(png);
    expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(chunks[0]!.data[8]).toBe(8); // bitDepth
    expect(chunks[0]!.data[9]).toBe(6); // colorType RGBA

    const decoded = decodePngRgba(png);
    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(decoded.colorType).toBe(6);
    expect(decoded.bitDepth).toBe(8);
    expect(decoded.rgba).toEqual(rgba);
  });

  it('roundtrips large multi-block (>65535 bytes) RGBA8 PNG via stored zlib blocks', () => {
    const width = 180;
    const height = 100; // 72,100 bytes raw scanlines (> 65535 single stored block)
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const px = (y * width + x) * 4;
        rgba[px] = (x * 3) & 0xff;
        rgba[px + 1] = (y * 5) & 0xff;
        rgba[px + 2] = (x ^ y) & 0xff;
        rgba[px + 3] = 255;
      }
    }

    const png = encodePngRgba(width, height, rgba);
    const decoded = decodePngRgba(png);
    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(decoded.rgba).toEqual(rgba);
  });

  it('roundtrips Indexed PNG (Color Type 3) with PLTE and optional tRNS chunks', () => {
    const width = 4;
    const height = 2;
    const palette: Array<[number, number, number]> = [
      [12, 24, 36],
      [255, 80, 40],
      [60, 200, 120],
      [240, 230, 180],
    ];
    const indices = new Uint8Array([0, 1, 2, 3, 3, 2, 1, 0]);
    const alphaPalette = new Uint8Array([0, 255, 180, 255]);

    const png = encodeIndexedPng(width, height, indices, palette, alphaPalette);
    const chunks = parsePngChunks(png);
    expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
    expect(chunks[0]!.data[9]).toBe(3); // Indexed Color Type 3
    expect(chunks[1]!.data.length).toBe(palette.length * 3);
    expect(Array.from(chunks[2]!.data)).toEqual([0, 255, 180, 255]);

    const decoded = decodePngRgba(png);
    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(decoded.colorType).toBe(3);
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i]!;
      const [r, g, b] = palette[idx]!;
      expect(decoded.rgba[i * 4]).toBe(r);
      expect(decoded.rgba[i * 4 + 1]).toBe(g);
      expect(decoded.rgba[i * 4 + 2]).toBe(b);
      expect(decoded.rgba[i * 4 + 3]).toBe(alphaPalette[idx]);
    }

    // Also test without tRNS (defaults to opaque 255)
    const opaquePng = encodeIndexedPng(width, height, indices, palette);
    const opaqueChunks = parsePngChunks(opaquePng);
    expect(opaqueChunks.map((c) => c.type)).toEqual(['IHDR', 'PLTE', 'IDAT', 'IEND']);
    const decodedOpaque = decodePngRgba(opaquePng);
    expect(decodedOpaque.rgba[3]).toBe(255);
  });

  it('inflates stored, fixed-Huffman, and dynamic-Huffman zlib streams from Node zlib', () => {
    const repetitive = new Uint8Array(8192);
    for (let i = 0; i < repetitive.length; i++) {
      repetitive[i] = i % 17 === 0 ? (i * 13) & 0xff : (i % 7) + 65;
    }

    // Stored via our own encoder + empty input
    expect(zlibInflate(zlibDeflateStored(new Uint8Array(0)))).toEqual(new Uint8Array(0));
    expect(zlibInflate(zlibDeflateStored(repetitive))).toEqual(repetitive);

    // Node zlib at levels 0 (stored), 1 (fast), 6 (dynamic), 9 (best)
    for (const level of [0, 1, 6, 9]) {
      const compressed = new Uint8Array(deflateSync(repetitive, { level }));
      expect(zlibInflate(compressed)).toEqual(repetitive);
    }

    // Small payload typically emits fixed Huffman (BTYPE=1)
    const shortPayload = new TextEncoder().encode('hello chromalint palette-io fixed huffman!');
    const compressedShort = new Uint8Array(deflateSync(shortPayload, { level: 6 }));
    expect(zlibInflate(compressedShort)).toEqual(shortPayload);
  });

  it('decodes PNGs with all 5 scanline filter types (0..4) and Color Type 2 (RGB + tRNS)', () => {
    const width = 6;
    const height = 5;
    const bpp = 3; // Color Type 2 RGB
    const rowBytes = width * bpp;
    const rawRgb = new Uint8Array(height * rowBytes);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const off = (y * width + x) * 3;
        rawRgb[off] = (x * 40 + y * 15) & 0xff;
        rawRgb[off + 1] = (y * 50 + 20) & 0xff;
        rawRgb[off + 2] = ((x + y) * 33) & 0xff;
      }
    }
    // Make pixel (0, 0) match the tRNS transparent RGB key
    rawRgb[0] = 1;
    rawRgb[1] = 2;
    rawRgb[2] = 3;

    const paeth = (a: number, b: number, c: number): number => {
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      if (pa <= pb && pa <= pc) return a;
      if (pb <= pc) return b;
      return c;
    };

    // Apply filter type y (0, 1, 2, 3, 4) to row y
    const filtered = new Uint8Array(height * (1 + rowBytes));
    for (let y = 0; y < height; y++) {
      const fType = y;
      filtered[y * (1 + rowBytes)] = fType;
      for (let x = 0; x < rowBytes; x++) {
        const cur = rawRgb[y * rowBytes + x]!;
        const a = x >= bpp ? rawRgb[y * rowBytes + x - bpp]! : 0;
        const b = y > 0 ? rawRgb[(y - 1) * rowBytes + x]! : 0;
        const c = x >= bpp && y > 0 ? rawRgb[(y - 1) * rowBytes + x - bpp]! : 0;
        let pred = 0;
        if (fType === 1) pred = a;
        else if (fType === 2) pred = b;
        else if (fType === 3) pred = (a + b) >>> 1;
        else if (fType === 4) pred = paeth(a, b, c);
        filtered[y * (1 + rowBytes) + 1 + x] = (cur - pred) & 0xff;
      }
    }

    const trns = new Uint8Array([0, 1, 0, 2, 0, 3]);
    const png = buildCustomPng(width, height, 8, 2, filtered, [{ type: 'tRNS', data: trns }], 6);
    const decoded = decodePngRgba(png);

    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(decoded.colorType).toBe(2);
    expect(decoded.rgba[3]).toBe(0); // pixel (0,0) matched tRNS key
    for (let i = 1; i < width * height; i++) {
      expect(decoded.rgba[i * 4]).toBe(rawRgb[i * 3]);
      expect(decoded.rgba[i * 4 + 1]).toBe(rawRgb[i * 3 + 1]);
      expect(decoded.rgba[i * 4 + 2]).toBe(rawRgb[i * 3 + 2]);
      expect(decoded.rgba[i * 4 + 3]).toBe(255);
    }
  });

  it('decodes sub-byte (4-bit) indexed PNGs', () => {
    // 4x1 image with 4-bit indices [0, 1, 2, 3] packed into 2 bytes: [0x01, 0x23]
    const plte = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]);
    const scanlines = new Uint8Array([0, 0x01, 0x23]);
    const png = buildCustomPng(4, 1, 4, 3, scanlines, [{ type: 'PLTE', data: plte }], 1);
    const decoded = decodePngRgba(png);
    expect(Array.from(decoded.rgba)).toEqual([
      10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255,
    ]);
  });

  it('rejects malformed PNGs, CRC corruption, Adler32 corruption, and invalid inputs', () => {
    expect(() => encodePngRgba(0, 4, new Uint8Array(0))).toThrow();
    expect(() => encodePngRgba(2, 2, new Uint8Array(4))).toThrow();
    expect(() => encodeIndexedPng(2, 2, new Uint8Array(3), [[0, 0, 0]])).toThrow();
    expect(() => encodeIndexedPng(1, 1, new Uint8Array([0]), [])).toThrow();
    expect(() => encodeIndexedPng(1, 1, new Uint8Array([2]), [[0, 0, 0]])).toThrow();
    expect(() =>
      encodeIndexedPng(1, 1, new Uint8Array([0]), [[0, 0, 0]], new Uint8Array([255, 128])),
    ).toThrow();

    expect(() => parsePngChunks(new Uint8Array([1, 2, 3]))).toThrow(/signature/i);
    expect(() => parsePngChunks(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0]))).toThrow(/signature/i);

    const valid = encodePngRgba(2, 2, new Uint8Array(16).fill(255));
    const corruptedCrc = valid.slice();
    corruptedCrc[corruptedCrc.length - 1] ^= 0xff;
    expect(() => decodePngRgba(corruptedCrc)).toThrow(/CRC32/i);

    // Corrupt zlib Adler32
    const badZlib = zlibDeflateStored(new Uint8Array([1, 2, 3, 4]));
    badZlib[badZlib.length - 1] ^= 0x01;
    expect(() => zlibInflate(badZlib)).toThrow(/Adler-32/i);

    expect(() => zlibInflate(new Uint8Array([0x78, 0x00, 0, 0, 0, 0]))).toThrow(/FCHECK/i);
    expect(() => zlibInflate(new Uint8Array([0x77, 0x00, 0, 0, 0, 0]))).toThrow(/compression method/i);
    expect(() => zlibInflate(new Uint8Array([0x78, 0x20, 0, 0, 0, 0]))).toThrow(/FDICT/i);
    expect(() => zlibInflate(new Uint8Array([1, 2]))).toThrow(/too short/i);
    // Corrupt stored block LEN/NLEN mismatch (BFINAL=1, BTYPE=0, LEN=1, NLEN=0)
    expect(() => zlibInflate(new Uint8Array([0x78, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0, 0, 0, 0]))).toThrow(
      /LEN\/NLEN/i,
    );
    // Invalid BTYPE=3 (bits: BFINAL=1, BTYPE=11 -> 0x07)
    expect(() => zlibInflate(new Uint8Array([0x78, 0x01, 0x07, 0, 0, 0, 0]))).toThrow(/block type/i);

    // Unsupported PNG color type (4 = grayscale+alpha)
    const badColorType = buildCustomPng(1, 1, 8, 4, new Uint8Array([0, 0, 0]), [], 0);
    expect(() => decodePngRgba(badColorType)).toThrow(/color type/i);

    // Indexed PNG missing PLTE chunk
    const missingPlte = buildCustomPng(1, 1, 8, 3, new Uint8Array([0, 0]), [], 0);
    expect(() => decodePngRgba(missingPlte)).toThrow(/PLTE/i);

    // Unsupported scanline filter type 9
    const badFilter = buildCustomPng(1, 1, 8, 6, new Uint8Array([9, 0, 0, 0, 255]), [], 0);
    expect(() => decodePngRgba(badFilter)).toThrow(/filter type/i);
  });
});
