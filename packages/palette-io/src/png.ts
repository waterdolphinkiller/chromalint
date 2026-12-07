import { clampByte, type DecodedPng, type PngChunk, type RgbTuple } from './types.js';

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

// Precomputed IEEE 802.3 CRC32 lookup table
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

/** Compute standard PNG CRC32 checksum over a byte buffer. */
export function crc32(bytes: Uint8Array, initial = 0): number {
  let crc = (initial ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Compute RFC 1950 Adler-32 checksum over a byte buffer. */
export function adler32(bytes: Uint8Array): number {
  const MOD_ADLER = 65521;
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < bytes.length; i++) {
    s1 = (s1 + bytes[i]!) % MOD_ADLER;
    s2 = (s2 + s1) % MOD_ADLER;
  }
  return ((s2 << 16) | s1) >>> 0;
}

/**
 * Wrap raw bytes in a valid RFC 1950 zlib stream using RFC 1951 uncompressed (stored) blocks.
 * Deterministic, fast, lossless, and 100% compatible with libpng, browsers, Unity, Godot, and Aseprite.
 */
export function zlibDeflateStored(raw: Uint8Array): Uint8Array {
  const MAX_BLOCK = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / MAX_BLOCK));
  const outLength = 2 + raw.length + blockCount * 5 + 4;
  const out = new Uint8Array(outLength);

  // Zlib header: CMF=0x78 (deflate, 32K window), FLG=0x01 (FCHECK valid, no dict, fastest)
  out[0] = 0x78;
  out[1] = 0x01;

  let srcOffset = 0;
  let dstOffset = 2;

  for (let b = 0; b < blockCount; b++) {
    const remaining = raw.length - srcOffset;
    const blockLen = Math.min(remaining, MAX_BLOCK);
    const isFinal = b === blockCount - 1;
    const nlen = (~blockLen) & 0xffff;

    out[dstOffset++] = isFinal ? 0x01 : 0x00;
    out[dstOffset++] = blockLen & 0xff;
    out[dstOffset++] = (blockLen >>> 8) & 0xff;
    out[dstOffset++] = nlen & 0xff;
    out[dstOffset++] = (nlen >>> 8) & 0xff;

    if (blockLen > 0) {
      out.set(raw.subarray(srcOffset, srcOffset + blockLen), dstOffset);
      srcOffset += blockLen;
      dstOffset += blockLen;
    }
  }

  const checksum = adler32(raw);
  out[dstOffset++] = (checksum >>> 24) & 0xff;
  out[dstOffset++] = (checksum >>> 16) & 0xff;
  out[dstOffset++] = (checksum >>> 8) & 0xff;
  out[dstOffset++] = checksum & 0xff;

  return out;
}

// --- Pure-TS RFC 1950 / RFC 1951 Zlib Inflate ---

interface HuffmanTable {
  counts: Uint16Array;
  symbols: Uint16Array;
  maxBits: number;
}

const LENGTH_BASE = new Uint16Array([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
]);

const LENGTH_EXTRA = new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
]);

const DIST_BASE = new Uint16Array([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
]);

const DIST_EXTRA = new Uint8Array([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
]);

const CODE_LENGTH_ORDER = new Uint8Array([
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
]);

function buildHuffmanTable(lengths: Uint8Array): HuffmanTable {
  const maxBits = 15;
  const counts = new Uint16Array(maxBits + 1);
  let highestLen = 0;

  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i]!;
    if (len > maxBits) {
      throw new Error(`Huffman code length ${len} exceeds RFC 1951 maximum (${maxBits})`);
    }
    if (len > 0) {
      counts[len] = (counts[len] ?? 0) + 1;
      if (len > highestLen) highestLen = len;
    }
  }

  const offsets = new Uint16Array(maxBits + 1);
  let total = 0;
  for (let len = 1; len <= maxBits; len++) {
    offsets[len] = total;
    total += counts[len]!;
  }

  const symbols = new Uint16Array(total);
  for (let sym = 0; sym < lengths.length; sym++) {
    const len = lengths[sym]!;
    if (len > 0) {
      const idx = offsets[len]!;
      symbols[idx] = sym;
      offsets[len] = idx + 1;
    }
  }

  return { counts, symbols, maxBits: highestLen };
}

const FIXED_LIT_LEN_TABLE: HuffmanTable = (() => {
  const lengths = new Uint8Array(288);
  lengths.fill(8, 0, 144);
  lengths.fill(9, 144, 256);
  lengths.fill(7, 256, 280);
  lengths.fill(8, 280, 288);
  return buildHuffmanTable(lengths);
})();

const FIXED_DIST_TABLE: HuffmanTable = (() => {
  const lengths = new Uint8Array(32);
  lengths.fill(5);
  return buildHuffmanTable(lengths);
})();

class BitReader {
  private readonly data: Uint8Array;
  private bytePos: number;
  private bitBuf = 0;
  private bitCount = 0;

  constructor(data: Uint8Array, startByte = 0) {
    this.data = data;
    this.bytePos = startByte;
  }

  readBits(n: number): number {
    if (n === 0) return 0;
    while (this.bitCount < n) {
      if (this.bytePos >= this.data.length) {
        throw new Error('Unexpected end of deflate bitstream');
      }
      this.bitBuf |= this.data[this.bytePos++]! << this.bitCount;
      this.bitCount += 8;
    }
    const mask = (1 << n) - 1;
    const val = this.bitBuf & mask;
    this.bitBuf >>>= n;
    this.bitCount -= n;
    return val;
  }

  alignToByte(): void {
    this.bitBuf = 0;
    this.bitCount = 0;
  }

  readByteAligned(): number {
    if (this.bytePos >= this.data.length) {
      throw new Error('Unexpected end of deflate stream');
    }
    return this.data[this.bytePos++]!;
  }

  readUint16LEAligned(): number {
    const lo = this.readByteAligned();
    const hi = this.readByteAligned();
    return lo | (hi << 8);
  }

  readBytesAligned(length: number): Uint8Array {
    if (this.bytePos + length > this.data.length) {
      throw new Error('Unexpected end of stored deflate block');
    }
    const slice = this.data.subarray(this.bytePos, this.bytePos + length);
    this.bytePos += length;
    return slice;
  }

  getBytePosition(): number {
    // Discard any unread bits buffered from bytes we already pulled
    return this.bytePos - Math.floor(this.bitCount / 8);
  }
}

function decodeHuffmanSymbol(reader: BitReader, table: HuffmanTable): number {
  let code = 0;
  let first = 0;
  let index = 0;

  for (let len = 1; len <= table.maxBits; len++) {
    code |= reader.readBits(1);
    const count = table.counts[len]!;
    if (code - count < first) {
      return table.symbols[index + (code - first)]!;
    }
    index += count;
    first = (first + count) << 1;
    code <<= 1;
  }

  throw new Error('Invalid Huffman symbol in deflate stream');
}

class GrowableBuffer {
  private buf: Uint8Array;
  private len = 0;

  constructor(initialCapacity = 4096) {
    this.buf = new Uint8Array(initialCapacity);
  }

  private ensure(extra: number): void {
    const needed = this.len + extra;
    if (needed <= this.buf.length) return;
    let nextCap = this.buf.length * 2;
    while (nextCap < needed) nextCap *= 2;
    const next = new Uint8Array(nextCap);
    next.set(this.buf.subarray(0, this.len), 0);
    this.buf = next;
  }

  pushByte(value: number): void {
    this.ensure(1);
    this.buf[this.len++] = value & 0xff;
  }

  pushBytes(bytes: Uint8Array): void {
    this.ensure(bytes.length);
    this.buf.set(bytes, this.len);
    this.len += bytes.length;
  }

  copyBack(distance: number, length: number): void {
    if (distance <= 0 || distance > this.len) {
      throw new Error(`Invalid LZ77 back-reference distance ${distance} at offset ${this.len}`);
    }
    this.ensure(length);
    for (let i = 0; i < length; i++) {
      this.buf[this.len] = this.buf[this.len - distance]!;
      this.len++;
    }
  }

  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

/**
 * Pure-TypeScript RFC 1950 zlib inflater supporting stored (BTYPE=0),
 * fixed Huffman (BTYPE=1), and dynamic Huffman (BTYPE=2) deflate blocks.
 */
export function zlibInflate(zlibBytes: Uint8Array): Uint8Array {
  if (zlibBytes.length < 6) {
    throw new Error('Invalid zlib stream: too short');
  }

  const cmf = zlibBytes[0]!;
  const flg = zlibBytes[1]!;
  if ((cmf & 0x0f) !== 8) {
    throw new Error(`Unsupported zlib compression method: ${cmf & 0x0f}`);
  }
  if (((cmf << 8) | flg) % 31 !== 0) {
    throw new Error('Invalid zlib header checksum (FCHECK failed)');
  }
  if ((flg & 0x20) !== 0) {
    throw new Error('Preset zlib dictionaries (FDICT) are not supported');
  }

  const reader = new BitReader(zlibBytes, 2);
  const out = new GrowableBuffer(Math.max(256, zlibBytes.length * 2));

  let isFinal = 0;
  while (isFinal === 0) {
    isFinal = reader.readBits(1);
    const btype = reader.readBits(2);

    if (btype === 0) {
      reader.alignToByte();
      const len = reader.readUint16LEAligned();
      const nlen = reader.readUint16LEAligned();
      if (((len ^ nlen) & 0xffff) !== 0xffff) {
        throw new Error('Corrupt stored deflate block: LEN/NLEN mismatch');
      }
      if (len > 0) {
        out.pushBytes(reader.readBytesAligned(len));
      }
    } else if (btype === 1 || btype === 2) {
      let litLenTable: HuffmanTable;
      let distTable: HuffmanTable;

      if (btype === 1) {
        litLenTable = FIXED_LIT_LEN_TABLE;
        distTable = FIXED_DIST_TABLE;
      } else {
        const hlit = reader.readBits(5) + 257;
        const hdist = reader.readBits(5) + 1;
        const hclen = reader.readBits(4) + 4;

        const codeLenLengths = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) {
          codeLenLengths[CODE_LENGTH_ORDER[i]!] = reader.readBits(3);
        }
        const codeLenTable = buildHuffmanTable(codeLenLengths);

        const totalCodes = hlit + hdist;
        const allLengths = new Uint8Array(totalCodes);
        let idx = 0;
        while (idx < totalCodes) {
          const sym = decodeHuffmanSymbol(reader, codeLenTable);
          if (sym < 16) {
            allLengths[idx++] = sym;
          } else if (sym === 16) {
            if (idx === 0) {
              throw new Error('Invalid RLE code 16 at start of Huffman length table');
            }
            const repeat = reader.readBits(2) + 3;
            const prev = allLengths[idx - 1]!;
            for (let r = 0; r < repeat && idx < totalCodes; r++) {
              allLengths[idx++] = prev;
            }
          } else if (sym === 17) {
            const repeat = reader.readBits(3) + 3;
            idx = Math.min(totalCodes, idx + repeat);
          } else if (sym === 18) {
            const repeat = reader.readBits(7) + 11;
            idx = Math.min(totalCodes, idx + repeat);
          } else {
            throw new Error(`Invalid code-length Huffman symbol: ${sym}`);
          }
        }

        litLenTable = buildHuffmanTable(allLengths.subarray(0, hlit));
        distTable = buildHuffmanTable(allLengths.subarray(hlit, totalCodes));
      }

      for (;;) {
        const sym = decodeHuffmanSymbol(reader, litLenTable);
        if (sym < 256) {
          out.pushByte(sym);
        } else if (sym === 256) {
          break;
        } else if (sym <= 285) {
          const lenIdx = sym - 257;
          const length = LENGTH_BASE[lenIdx]! + reader.readBits(LENGTH_EXTRA[lenIdx]!);
          const distSym = decodeHuffmanSymbol(reader, distTable);
          if (distSym >= 30) {
            throw new Error(`Invalid deflate distance symbol: ${distSym}`);
          }
          const distance = DIST_BASE[distSym]! + reader.readBits(DIST_EXTRA[distSym]!);
          out.copyBack(distance, length);
        } else {
          throw new Error(`Invalid deflate literal/length symbol: ${sym}`);
        }
      }
    } else {
      throw new Error(`Invalid deflate block type: ${btype}`);
    }
  }

  const result = out.toUint8Array();

  // Verify trailing big-endian Adler-32 checksum
  const adlerPos = reader.getBytePosition();
  if (adlerPos + 4 <= zlibBytes.length) {
    const view = new DataView(zlibBytes.buffer, zlibBytes.byteOffset, zlibBytes.byteLength);
    const expected = view.getUint32(adlerPos, false);
    const actual = adler32(result);
    if (expected !== actual) {
      throw new Error(
        `Zlib Adler-32 checksum mismatch: expected 0x${expected.toString(16)}, got 0x${actual.toString(16)}`,
      );
    }
  }

  return result;
}

// --- PNG Chunk Helpers ---

function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  if (type.length !== 4) {
    throw new Error(`PNG chunk type must be 4 ASCII characters, got "${type}"`);
  }
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);

  const checksum = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, checksum, false);
  return chunk;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function buildIhdrData(width: number, height: number, bitDepth: number, colorType: number): Uint8Array {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width, false);
  view.setUint32(4, height, false);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  ihdr[10] = 0; // compression method: deflate
  ihdr[11] = 0; // filter method: adaptive
  ihdr[12] = 0; // interlace: none
  return ihdr;
}

function validateDimensions(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`PNG dimensions must be positive integers, got ${width}x${height}`);
  }
}

/**
 * Parse a PNG byte buffer into its chunks, validating signature and every chunk CRC32.
 */
export function parsePngChunks(bytes: Uint8Array): PngChunk[] {
  if (bytes.length < PNG_SIGNATURE.length) {
    throw new Error('Invalid PNG: buffer shorter than 8-byte signature');
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error('Invalid PNG: magic signature mismatch');
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngChunk[] = [];
  let offset = 8;

  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) {
      throw new Error(`Invalid PNG: truncated chunk header at byte ${offset}`);
    }
    const length = view.getUint32(offset, false);
    if (offset + 12 + length > bytes.length) {
      throw new Error(`Invalid PNG: truncated chunk data at byte ${offset} (declared ${length} bytes)`);
    }
    const type = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    );
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    const expectedCrc = view.getUint32(offset + 8 + length, false);
    const actualCrc = crc32(bytes.subarray(offset + 4, offset + 8 + length));
    if (expectedCrc !== actualCrc) {
      throw new Error(
        `Invalid PNG: CRC32 mismatch in chunk "${type}" (expected 0x${expectedCrc.toString(16)}, got 0x${actualCrc.toString(16)})`,
      );
    }
    chunks.push({ type, data, crc: expectedCrc });
    offset += 12 + length;
    if (type === 'IEND') break;
  }

  return chunks;
}

/**
 * Encode an 8-bit RGBA pixel buffer into a valid lossless PNG (Color Type 6).
 */
export function encodePngRgba(width: number, height: number, rgba: Uint8Array): Uint8Array {
  validateDimensions(width, height);
  const expectedLength = width * height * 4;
  if (rgba.length !== expectedLength) {
    throw new Error(`RGBA buffer length mismatch: expected ${expectedLength}, got ${rgba.length}`);
  }

  const rowStride = width * 4;
  const scanlines = new Uint8Array(height * (1 + rowStride));
  for (let y = 0; y < height; y++) {
    const dst = y * (1 + rowStride);
    scanlines[dst] = 0; // Filter type 0 (None)
    scanlines.set(rgba.subarray(y * rowStride, (y + 1) * rowStride), dst + 1);
  }

  const ihdrChunk = buildPngChunk('IHDR', buildIhdrData(width, height, 8, 6));
  const idatChunk = buildPngChunk('IDAT', zlibDeflateStored(scanlines));
  const iendChunk = buildPngChunk('IEND', new Uint8Array(0));

  return concatBytes([PNG_SIGNATURE, ihdrChunk, idatChunk, iendChunk]);
}

/**
 * Encode an 8-bit indexed pixel buffer into a valid PNG Color Type 3 (PLTE + optional tRNS).
 * Compatible with Aseprite, Photoshop, Godot, and Unity.
 */
export function encodeIndexedPng(
  width: number,
  height: number,
  indices: Uint8Array,
  paletteRgb: RgbTuple[],
  alphaPalette?: Uint8Array,
): Uint8Array {
  validateDimensions(width, height);
  const expectedPixels = width * height;
  if (indices.length !== expectedPixels) {
    throw new Error(`Indexed buffer length mismatch: expected ${expectedPixels}, got ${indices.length}`);
  }
  if (paletteRgb.length === 0 || paletteRgb.length > 256) {
    throw new Error(`Indexed PNG palette must contain 1..256 entries, got ${paletteRgb.length}`);
  }
  if (alphaPalette && alphaPalette.length > paletteRgb.length) {
    throw new Error(
      `tRNS alphaPalette length (${alphaPalette.length}) cannot exceed paletteRgb length (${paletteRgb.length})`,
    );
  }

  for (let i = 0; i < indices.length; i++) {
    if (indices[i]! >= paletteRgb.length) {
      throw new Error(
        `Pixel index ${indices[i]} at offset ${i} is out of bounds for palette of size ${paletteRgb.length}`,
      );
    }
  }

  const plte = new Uint8Array(paletteRgb.length * 3);
  for (let i = 0; i < paletteRgb.length; i++) {
    const entry = paletteRgb[i]!;
    plte[i * 3] = clampByte(entry[0]);
    plte[i * 3 + 1] = clampByte(entry[1]);
    plte[i * 3 + 2] = clampByte(entry[2]);
  }

  const scanlines = new Uint8Array(height * (1 + width));
  for (let y = 0; y < height; y++) {
    const dst = y * (1 + width);
    scanlines[dst] = 0; // Filter type 0 (None)
    scanlines.set(indices.subarray(y * width, (y + 1) * width), dst + 1);
  }

  const chunks: Uint8Array[] = [
    PNG_SIGNATURE,
    buildPngChunk('IHDR', buildIhdrData(width, height, 8, 3)),
    buildPngChunk('PLTE', plte),
  ];

  if (alphaPalette && alphaPalette.length > 0) {
    chunks.push(buildPngChunk('tRNS', alphaPalette));
  }

  chunks.push(buildPngChunk('IDAT', zlibDeflateStored(scanlines)));
  chunks.push(buildPngChunk('IEND', new Uint8Array(0)));

  return concatBytes(chunks);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterScanlines(
  raw: Uint8Array,
  height: number,
  rowBytes: number,
  bpp: number,
): Uint8Array {
  const expected = height * (1 + rowBytes);
  if (raw.length < expected) {
    throw new Error(`Decompressed PNG data too short: expected ${expected} bytes, got ${raw.length}`);
  }

  const out = new Uint8Array(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const srcRowStart = y * (1 + rowBytes);
    const filterType = raw[srcRowStart]!;
    const dstRowStart = y * rowBytes;
    const prevRowStart = (y - 1) * rowBytes;

    for (let x = 0; x < rowBytes; x++) {
      const filt = raw[srcRowStart + 1 + x]!;
      const a = x >= bpp ? out[dstRowStart + x - bpp]! : 0;
      const b = y > 0 ? out[prevRowStart + x]! : 0;
      const c = x >= bpp && y > 0 ? out[prevRowStart + x - bpp]! : 0;

      let recon: number;
      switch (filterType) {
        case 0:
          recon = filt;
          break;
        case 1:
          recon = (filt + a) & 0xff;
          break;
        case 2:
          recon = (filt + b) & 0xff;
          break;
        case 3:
          recon = (filt + ((a + b) >>> 1)) & 0xff;
          break;
        case 4:
          recon = (filt + paethPredictor(a, b, c)) & 0xff;
          break;
        default:
          throw new Error(`Unsupported PNG scanline filter type: ${filterType}`);
      }
      out[dstRowStart + x] = recon;
    }
  }
  return out;
}

/**
 * Decode a PNG buffer (Color Types 2 RGB, 3 Indexed with PLTE/tRNS, and 6 RGBA;
 * filter types 0..4; stored, fixed-Huffman, or dynamic-Huffman zlib streams) into RGBA8.
 */
export function decodePngRgba(bytes: Uint8Array): DecodedPng {
  const chunks = parsePngChunks(bytes);
  const ihdrChunk = chunks.find((c) => c.type === 'IHDR');
  if (!ihdrChunk || ihdrChunk.data.length !== 13) {
    throw new Error('Invalid PNG: missing or malformed IHDR chunk');
  }

  const ihdrView = new DataView(
    ihdrChunk.data.buffer,
    ihdrChunk.data.byteOffset,
    ihdrChunk.data.byteLength,
  );
  const width = ihdrView.getUint32(0, false);
  const height = ihdrView.getUint32(4, false);
  const bitDepth = ihdrChunk.data[8]!;
  const colorType = ihdrChunk.data[9]!;
  const compression = ihdrChunk.data[10]!;
  const filterMethod = ihdrChunk.data[11]!;
  const interlace = ihdrChunk.data[12]!;

  validateDimensions(width, height);
  if (compression !== 0 || filterMethod !== 0) {
    throw new Error(`Unsupported PNG compression (${compression}) or filter method (${filterMethod})`);
  }
  if (interlace !== 0) {
    throw new Error('Interlaced PNGs (Adam7) are not supported');
  }
  if (colorType !== 2 && colorType !== 3 && colorType !== 6) {
    throw new Error(`Unsupported PNG color type: ${colorType} (supported: 2=RGB, 3=Indexed, 6=RGBA)`);
  }
  if (colorType !== 3 && bitDepth !== 8) {
    throw new Error(`Unsupported bit depth ${bitDepth} for color type ${colorType} (expected 8)`);
  }
  if (colorType === 3 && bitDepth !== 1 && bitDepth !== 2 && bitDepth !== 4 && bitDepth !== 8) {
    throw new Error(`Unsupported bit depth ${bitDepth} for indexed PNG`);
  }

  const idatParts = chunks.filter((c) => c.type === 'IDAT').map((c) => c.data);
  if (idatParts.length === 0) {
    throw new Error('Invalid PNG: missing IDAT chunk');
  }
  const compressed = concatBytes(idatParts);
  const inflated = zlibInflate(compressed);

  const plteChunk = chunks.find((c) => c.type === 'PLTE');
  const trnsChunk = chunks.find((c) => c.type === 'tRNS');

  const rgba = new Uint8Array(width * height * 4);

  if (colorType === 6) {
    const rowBytes = width * 4;
    const pixels = unfilterScanlines(inflated, height, rowBytes, 4);
    rgba.set(pixels);
  } else if (colorType === 2) {
    const rowBytes = width * 3;
    const pixels = unfilterScanlines(inflated, height, rowBytes, 3);
    let trnsR = -1;
    let trnsG = -1;
    let trnsB = -1;
    if (trnsChunk && trnsChunk.data.length === 6) {
      const trnsView = new DataView(
        trnsChunk.data.buffer,
        trnsChunk.data.byteOffset,
        trnsChunk.data.byteLength,
      );
      trnsR = trnsView.getUint16(0, false) & 0xff;
      trnsG = trnsView.getUint16(2, false) & 0xff;
      trnsB = trnsView.getUint16(4, false) & 0xff;
    }

    for (let i = 0, p = 0; i < width * height; i++, p += 3) {
      const r = pixels[p]!;
      const g = pixels[p + 1]!;
      const b = pixels[p + 2]!;
      const dst = i * 4;
      rgba[dst] = r;
      rgba[dst + 1] = g;
      rgba[dst + 2] = b;
      rgba[dst + 3] = r === trnsR && g === trnsG && b === trnsB ? 0 : 255;
    }
  } else {
    // Color type 3: Indexed
    if (!plteChunk || plteChunk.data.length === 0 || plteChunk.data.length % 3 !== 0) {
      throw new Error('Invalid indexed PNG: missing or malformed PLTE chunk');
    }
    const paletteCount = plteChunk.data.length / 3;
    const rowBytes = Math.ceil((width * bitDepth) / 8);
    const scanData = unfilterScanlines(inflated, height, rowBytes, 1);

    const mask = (1 << bitDepth) - 1;
    const pixelsPerByte = 8 / bitDepth;

    for (let y = 0; y < height; y++) {
      const rowOffset = y * rowBytes;
      for (let x = 0; x < width; x++) {
        let palIdx: number;
        if (bitDepth === 8) {
          palIdx = scanData[rowOffset + x]!;
        } else {
          const byte = scanData[rowOffset + Math.floor(x / pixelsPerByte)]!;
          const shift = 8 - bitDepth * ((x % pixelsPerByte) + 1);
          palIdx = (byte >>> shift) & mask;
        }
        if (palIdx >= paletteCount) {
          throw new Error(`Indexed PNG pixel references palette index ${palIdx} >= ${paletteCount}`);
        }
        const dst = (y * width + x) * 4;
        rgba[dst] = plteChunk.data[palIdx * 3]!;
        rgba[dst + 1] = plteChunk.data[palIdx * 3 + 1]!;
        rgba[dst + 2] = plteChunk.data[palIdx * 3 + 2]!;
        rgba[dst + 3] = trnsChunk && palIdx < trnsChunk.data.length ? trnsChunk.data[palIdx]! : 255;
      }
    }
  }

  return { width, height, rgba, colorType, bitDepth };
}
