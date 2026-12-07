import { describe, expect, it } from 'vitest';
import { crc32, encodePngRgba, parsePngChunks } from '@chromalint/palette-io';
import { writePsd } from 'ag-psd';
import { detectNonSrgbProfile, formatNonSrgbWarning } from '../imageLoader';

function makeChunk(type: string, data: Uint8Array): Uint8Array {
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

function injectPngChunkAfterIhdr(basePng: Uint8Array, type: string, data: Uint8Array): Uint8Array {
  const chunks = parsePngChunks(basePng);
  const sig = basePng.subarray(0, 8);
  const parts: Uint8Array[] = [sig];
  for (const ch of chunks) {
    parts.push(makeChunk(ch.type, ch.data));
    if (ch.type === 'IHDR') {
      parts.push(makeChunk(type, data));
    }
  }
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

describe('imageLoader: non-sRGB & ICC profile soft-calibration detection', () => {
  const basePng = encodePngRgba(2, 2, new Uint8Array(2 * 2 * 4).fill(128));

  it('treats plain sRGB PNGs as sRGB with no warning', () => {
    const res = detectNonSrgbProfile(basePng, 'character.png');
    expect(res.isNonSrgb).toBe(false);
    expect(formatNonSrgbWarning(res)).toBeNull();
  });

  it('detects PNG iCCP Display P3 profile and ignores sRGB iCCP profile', () => {
    const p3Name = new TextEncoder().encode('Display P3\0\0\x78\x9c\x03\x00\x00\x00\x00\x01');
    const p3Png = injectPngChunkAfterIhdr(basePng, 'iCCP', p3Name);
    const p3Res = detectNonSrgbProfile(p3Png, 'concept-p3.png');
    expect(p3Res.isNonSrgb).toBe(true);
    expect(p3Res.profileName).toBe('Display P3');
    expect(formatNonSrgbWarning(p3Res)).toContain('Display P3');

    const srgbName = new TextEncoder().encode('sRGB IEC61966-2.1\0\0\x78\x9c\x03\x00\x00\x00\x00\x01');
    const srgbPng = injectPngChunkAfterIhdr(basePng, 'iCCP', srgbName);
    expect(detectNonSrgbProfile(srgbPng, 'srgb.png').isNonSrgb).toBe(false);
  });

  it('detects wide-gamut PNG cHRM primaries (Display P3 / Adobe RGB)', () => {
    // Display P3 cHRM: WP(0.3127, 0.3290), R(0.68, 0.32), G(0.265, 0.69), B(0.15, 0.06)
    const chrm = new Uint8Array(32);
    const view = new DataView(chrm.buffer);
    const vals = [31270, 32900, 68000, 32000, 26500, 69000, 15000, 6000];
    vals.forEach((v, i) => view.setUint32(i * 4, v, false));
    const p3ChrmPng = injectPngChunkAfterIhdr(basePng, 'cHRM', chrm);
    const res = detectNonSrgbProfile(p3ChrmPng, 'wide-chrm.png');
    expect(res.isNonSrgb).toBe(true);
    expect(res.profileName).toContain('Display P3');
  });

  it('detects PSD CMYK colorMode and embedded Display P3 ICC profile via ag-psd', () => {
    const cmykPsd = new Uint8Array(
      writePsd({
        width: 4,
        height: 4,
      }),
    );
    // Set standard Photoshop 8BPS header colorMode (bytes 24..25) to 4 (CMYK)
    cmykPsd[24] = 0;
    cmykPsd[25] = 4;
    const cmykRes = detectNonSrgbProfile(cmykPsd, 'print-poster.psd');
    expect(cmykRes.isNonSrgb).toBe(true);
    expect(cmykRes.profileName).toContain('CMYK');

    // Construct a PSD with a valid 8BIM image resource 0x040F carrying a Display P3 ICC payload
    const basePsd = new Uint8Array(writePsd({ width: 4, height: 4 }));
    const iccPayload = new TextEncoder().encode('0000000000000000RGB  XYZ  Display P3 ICC Profile');
    const padLen = iccPayload.length % 2 === 0 ? iccPayload.length : iccPayload.length + 1;
    const resBlock = new Uint8Array(12 + padLen);
    resBlock.set([0x38, 0x42, 0x49, 0x4d, 0x04, 0x0f, 0x00, 0x00], 0); // '8BIM', id=1039 (ICC), empty pascal name
    new DataView(resBlock.buffer).setUint32(8, iccPayload.length, false);
    resBlock.set(iccPayload, 12);

    // Splice image resource block into PSD (immediately after 26-byte header + 4-byte colorModeDataLen=0)
    const view = new DataView(basePsd.buffer, basePsd.byteOffset, basePsd.byteLength);
    const colorModeDataLen = view.getUint32(26, false);
    const imgResLenOffset = 30 + colorModeDataLen;
    const origImgResLen = view.getUint32(imgResLenOffset, false);
    const p3Psd = new Uint8Array(basePsd.length + resBlock.length);
    p3Psd.set(basePsd.subarray(0, imgResLenOffset), 0);
    new DataView(p3Psd.buffer).setUint32(imgResLenOffset, origImgResLen + resBlock.length, false);
    p3Psd.set(resBlock, imgResLenOffset + 4);
    p3Psd.set(basePsd.subarray(imgResLenOffset + 4), imgResLenOffset + 4 + resBlock.length);

    const p3Res = detectNonSrgbProfile(p3Psd, 'ipad-procreate.psd');
    expect(p3Res.isNonSrgb).toBe(true);
    expect(p3Res.profileName).toBe('Display P3');
  });
});
