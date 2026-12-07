import { parsePngChunks } from '@chromalint/palette-io';
import { readPsd } from 'ag-psd';
import type { ImageBuffer } from '@/gl/ChromaRenderer';
import { extractPsdFlattingLayers, type MaskRegionMeta } from '@/lib/segmentation';

export interface ColorProfileCheckResult {
  isNonSrgb: boolean;
  profileName?: string;
}

export interface DecodedUploadResult {
  image: ImageBuffer;
  label: string;
  maskAtlas?: ImageBuffer;
  regions?: MaskRegionMeta[];
  isPsd: boolean;
  colorProfile: ColorProfileCheckResult;
}

const MAX_UPLOAD_EDGE = 2048;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function hasMagic(bytes: Uint8Array, magic: readonly number[]): boolean {
  if (bytes.length < magic.length) return false;
  for (let i = 0; i < magic.length; i++) {
    if (bytes[i] !== magic[i]) return false;
  }
  return true;
}

function isSrgbProfileName(name: string): boolean {
  const n = name.trim().toLowerCase();
  if (!n) return false;
  if (/(display\s*p3|dci-p3|p3|adobe\s*rgb|prophoto|cmyk|fogra|coated|swop|rec\.?\s*2020|bt\.?\s*2020|wide\s*gamut|romm)/.test(n)) {
    return false;
  }
  return /(\bsrgb\b|iec\s*61966-?2\.1|srgb2014|srgb\s*iec)/.test(n);
}

function extractReadableAscii(bytes: Uint8Array, maxLen = 4096): string {
  const limit = Math.min(bytes.length, maxLen);
  let out = '';
  for (let i = 0; i < limit; i++) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      out += String.fromCharCode(b);
    } else {
      out += ' ';
    }
  }
  return out;
}

function extractUtf16BeAscii(bytes: Uint8Array, maxLen = 4096): string {
  const limit = Math.min(bytes.length - 1, maxLen);
  let out = '';
  for (let i = 0; i < limit; i += 2) {
    if (bytes[i] === 0 && bytes[i + 1] >= 32 && bytes[i + 1] <= 126) {
      out += String.fromCharCode(bytes[i + 1]);
    } else {
      out += ' ';
    }
  }
  return out;
}

function matchNonSrgbToken(text: string): string | null {
  const patterns: Array<[RegExp, string]> = [
    [/display\s*p3|dci-?p3|image\s*p3/i, 'Display P3'],
    [/adobe\s*rgb(\s*\(1998\))?/i, 'Adobe RGB (1998)'],
    [/prophoto\s*rgb|romm\s*rgb/i, 'ProPhoto RGB'],
    [/rec\.?\s*2020|bt\.?\s*2020/i, 'Rec. 2020'],
    [/cmyk|u\.?s\.?\s*web\s*coated|fogra\d+|japan\s*color/i, 'CMYK'],
    [/wide\s*gamut\s*rgb/i, 'Wide Gamut RGB'],
  ];
  for (const [re, label] of patterns) {
    if (re.test(text)) return label;
  }
  return null;
}

function inspectIccBytes(iccBytes: Uint8Array): ColorProfileCheckResult {
  const ascii = extractReadableAscii(iccBytes);
  const utf16 = extractUtf16BeAscii(iccBytes);
  const combined = `${ascii} ${utf16}`;

  const matched = matchNonSrgbToken(combined);
  if (matched) {
    return { isNonSrgb: true, profileName: matched };
  }
  // Check ICC header color space signature at bytes 16..19 (e.g. 'CMYK', 'Lab ')
  if (iccBytes.length >= 20) {
    const colorSpace = String.fromCharCode(
      iccBytes[16],
      iccBytes[17],
      iccBytes[18],
      iccBytes[19],
    );
    if (colorSpace === 'CMYK') {
      return { isNonSrgb: true, profileName: 'CMYK' };
    }
    if (colorSpace === 'Lab ') {
      return { isNonSrgb: true, profileName: 'CIE Lab' };
    }
  }
  return { isNonSrgb: false };
}

/**
 * Lightweight, zero-upload non-sRGB / ICC profile detector for PNG, PSD, and JPEG files.
 * - PNG: inspects `iCCP`, `cICP`, and `cHRM` chunks using `@chromalint/palette-io`'s `parsePngChunks`.
 * - PSD: inspects `colorMode` (CMYK / Lab) and `imageResources.iccProfile` via `ag-psd`.
 * - JPEG: scans APP2 `ICC_PROFILE` metadata for Display P3 / Adobe RGB / ProPhoto / CMYK.
 */
export function detectNonSrgbProfile(
  bytes: Uint8Array,
  filename: string,
): ColorProfileCheckResult {
  const lower = filename.toLowerCase();

  try {
    // 1. PNG inspection via @chromalint/palette-io
    if (hasMagic(bytes, PNG_MAGIC) || lower.endsWith('.png')) {
      const chunks = parsePngChunks(bytes);
      const hasSrgbChunk = chunks.some((c) => c.type === 'sRGB');

      const iccp = chunks.find((c) => c.type === 'iCCP');
      if (iccp && iccp.data.length > 0) {
        let nullIdx = iccp.data.indexOf(0);
        if (nullIdx < 0) nullIdx = Math.min(iccp.data.length, 79);
        let name = '';
        for (let i = 0; i < nullIdx; i++) {
          name += String.fromCharCode(iccp.data[i]);
        }
        name = name.trim();
        if (name && !isSrgbProfileName(name)) {
          return { isNonSrgb: true, profileName: name };
        }
        if (!name) {
          return { isNonSrgb: true, profileName: 'Embedded ICC Profile' };
        }
      }

      const cicp = chunks.find((c) => c.type === 'cICP');
      if (cicp && cicp.data.length >= 2) {
        const primaries = cicp.data[0];
        if (primaries !== 1 && primaries !== 2) {
          const profileName =
            primaries === 12
              ? 'Display P3 (cICP)'
              : primaries === 9
                ? 'Rec. 2020 (cICP)'
                : `Non-sRGB Primaries (cICP #${primaries})`;
          return { isNonSrgb: true, profileName };
        }
      }

      const chrm = chunks.find((c) => c.type === 'cHRM');
      if (chrm && chrm.data.length === 32 && !hasSrgbChunk) {
        const view = new DataView(chrm.data.buffer, chrm.data.byteOffset, chrm.data.byteLength);
        const rx = view.getUint32(8, false) / 100000;
        const ry = view.getUint32(12, false) / 100000;
        const gx = view.getUint32(16, false) / 100000;
        const gy = view.getUint32(20, false) / 100000;
        const bx = view.getUint32(24, false) / 100000;
        const by = view.getUint32(28, false) / 100000;

        const maxSrgbDev = Math.max(
          Math.abs(rx - 0.64),
          Math.abs(ry - 0.33),
          Math.abs(gx - 0.3),
          Math.abs(gy - 0.6),
          Math.abs(bx - 0.15),
          Math.abs(by - 0.06),
        );
        if (maxSrgbDev > 0.025) {
          const isP3 =
            Math.abs(rx - 0.68) < 0.02 &&
            Math.abs(gx - 0.265) < 0.02 &&
            Math.abs(gy - 0.69) < 0.02;
          const isAdobe =
            Math.abs(rx - 0.64) < 0.02 &&
            Math.abs(gx - 0.21) < 0.02 &&
            Math.abs(gy - 0.71) < 0.02;
          return {
            isNonSrgb: true,
            profileName: isP3
              ? 'Display P3 (cHRM)'
              : isAdobe
                ? 'Adobe RGB (cHRM)'
                : 'Wide-Gamut Primaries (cHRM)',
          };
        }
      }

      return { isNonSrgb: false };
    }

    // 2. PSD inspection (26-byte 8BPS header colorMode + ag-psd imageResources.iccProfile)
    if (
      lower.endsWith('.psd') ||
      (bytes.length >= 26 &&
        bytes[0] === 0x38 &&
        bytes[1] === 0x42 &&
        bytes[2] === 0x50 &&
        bytes[3] === 0x53)
    ) {
      if (
        bytes.length >= 26 &&
        bytes[0] === 0x38 &&
        bytes[1] === 0x42 &&
        bytes[2] === 0x50 &&
        bytes[3] === 0x53
      ) {
        const hdrView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const headerColorMode = hdrView.getUint16(24, false);
        if (headerColorMode === 4) {
          return { isNonSrgb: true, profileName: 'CMYK (PSD)' };
        }
        if (headerColorMode === 9) {
          return { isNonSrgb: true, profileName: 'CIE Lab (PSD)' };
        }
      }

      const psd = readPsd(bytes, {
        skipLayerImageData: true,
        skipCompositeImageData: true,
        skipThumbnail: true,
        useImageData: true,
      });
      if (psd.colorMode === 4) {
        return { isNonSrgb: true, profileName: 'CMYK (PSD)' };
      }
      if (psd.colorMode === 9) {
        return { isNonSrgb: true, profileName: 'CIE Lab (PSD)' };
      }
      const icc = (psd.imageResources as { iccProfile?: Uint8Array } | undefined)?.iccProfile;
      if (icc instanceof Uint8Array && icc.length > 0) {
        return inspectIccBytes(icc);
      }
      // Fallback: inspect Photoshop Image Resource 0x040F (ICC Profile) in raw bytes
      const psdAscii = extractReadableAscii(bytes, Math.min(bytes.length, 65536));
      if (psdAscii.includes('8BIM')) {
        const matched = matchNonSrgbToken(psdAscii);
        if (matched) {
          return { isNonSrgb: true, profileName: matched };
        }
      }
      return { isNonSrgb: false };
    }

    // 3. Lightweight JPEG APP2 ICC_PROFILE scan
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      const asciiHead = extractReadableAscii(bytes, Math.min(bytes.length, 65536));
      if (asciiHead.includes('ICC_PROFILE')) {
        const matched = matchNonSrgbToken(asciiHead);
        if (matched) {
          return { isNonSrgb: true, profileName: matched };
        }
      }
    }
  } catch {
    // Non-fatal: gracefully treat unreadable metadata as standard sRGB
  }

  return { isNonSrgb: false };
}

/** Format a gentle, non-intrusive soft-calibration notice for non-sRGB uploads. */
export function formatNonSrgbWarning(profile?: ColorProfileCheckResult): string | null {
  if (!profile?.isNonSrgb) return null;
  const label = profile.profileName || 'Wide-Gamut / Non-sRGB';
  return `Non-sRGB profile detected (${label}) — OKLab diagnostics assume sRGB; convert to sRGB for exact color calibration.`;
}

/** Strip any local directory path and keep only a clean display label. */
export function sanitizeFileLabel(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() || 'Artwork';
  return base.replace(/\.[^.]+$/, '').slice(0, 64) || 'Artwork';
}

export async function decodeImageBlobToBuffer(blob: Blob): Promise<ImageBuffer> {
  const bitmap =
    typeof createImageBitmap === 'function' ? await createImageBitmap(blob) : null;

  if (bitmap) {
    try {
      const scale = Math.min(1, MAX_UPLOAD_EDGE / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas2D context unavailable');
      ctx.drawImage(bitmap, 0, 0, width, height);
      const imgData = ctx.getImageData(0, 0, width, height);
      return { data: imgData.data, width, height };
    } finally {
      bitmap.close();
    }
  }

  return new Promise<ImageBuffer>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, MAX_UPLOAD_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas2D context unavailable');
        ctx.drawImage(img, 0, 0, width, height);
        const imgData = ctx.getImageData(0, 0, width, height);
        resolve({ data: imgData.data, width, height });
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image file'));
    };
    img.src = url;
  });
}

/**
 * Fetches and decodes a static public demo case PNG (e.g. `/cases/case-merged-hair-collar.png`)
 * into an RGBA `ImageBuffer` in the browser. Throws cleanly in headless/Node/offline environments
 * so callers can fall back automatically to procedural `generateDemoCase`.
 */
export async function loadPublicCaseImage(url: string): Promise<ImageBuffer> {
  if (typeof window === 'undefined' || typeof fetch !== 'function' || typeof document === 'undefined') {
    throw new Error('Browser DOM/fetch unavailable for public case artwork');
  }
  const resolvedUrl = new URL(url, window.location.href).toString();
  const response = await fetch(resolvedUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch demo artwork (${response.status}): ${url}`);
  }
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType && !contentType.toLowerCase().startsWith('image/')) {
    throw new Error(`Unexpected content-type "${contentType}" for ${url}`);
  }
  const blob = await response.blob();
  return decodeImageBlobToBuffer(blob);
}

export async function decodeUploadFile(file: File): Promise<DecodedUploadResult> {
  const nameLower = file.name.toLowerCase();
  const label = sanitizeFileLabel(file.name);
  const ab = await file.arrayBuffer();
  const bytes = new Uint8Array(ab);
  const colorProfile = detectNonSrgbProfile(bytes, file.name);

  if (nameLower.endsWith('.psd')) {
    const extracted = extractPsdFlattingLayers(bytes);
    return {
      image: extracted.composite,
      label,
      maskAtlas: extracted.maskAtlas,
      regions: extracted.regions,
      isPsd: true,
      colorProfile,
    };
  }

  const image = await decodeImageBlobToBuffer(file);
  return { image, label, isPsd: false, colorProfile };
}
