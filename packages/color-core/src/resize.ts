/**
 * @module resize
 * Pure-TypeScript alpha-premultiplied area-box / bilinear RGBA image resizer.
 * Zero DOM dependencies — runs identically in Web Workers, Node.js CLI, and browsers.
 */

export interface RgbaImage {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Resize an 8-bit RGBA image to exact `(dstWidth, dstHeight)` dimensions.
 * Uses premultiplied-alpha area-box averaging when downsampling (preventing dark/white
 * fringes around transparent character silhouettes) and bilinear interpolation when upsampling.
 */
export function resizeRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
): RgbaImage {
  if (srcWidth <= 0 || srcHeight <= 0 || dstWidth <= 0 || dstHeight <= 0) {
    throw new RangeError('Image dimensions must be positive integers.');
  }
  if (rgba.length < srcWidth * srcHeight * 4) {
    throw new RangeError('RGBA buffer is smaller than srcWidth * srcHeight * 4.');
  }

  if (srcWidth === dstWidth && srcHeight === dstHeight) {
    return {
      rgba: new Uint8ClampedArray(rgba.subarray(0, srcWidth * srcHeight * 4)),
      width: dstWidth,
      height: dstHeight,
    };
  }

  const out = new Uint8ClampedArray(dstWidth * dstHeight * 4);
  const scaleX = srcWidth / dstWidth;
  const scaleY = srcHeight / dstHeight;

  if (scaleX >= 1 && scaleY >= 1) {
    // Premultiplied area-box filter for crisp anti-aliased downsampling
    for (let dy = 0; dy < dstHeight; dy++) {
      const sy0 = dy * scaleY;
      const sy1 = (dy + 1) * scaleY;
      const yStart = Math.floor(sy0);
      const yEnd = Math.min(srcHeight - 1, Math.ceil(sy1) - 1);

      for (let dx = 0; dx < dstWidth; dx++) {
        const sx0 = dx * scaleX;
        const sx1 = (dx + 1) * scaleX;
        const xStart = Math.floor(sx0);
        const xEnd = Math.min(srcWidth - 1, Math.ceil(sx1) - 1);

        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumA = 0;
        let sumWeight = 0;

        for (let sy = yStart; sy <= yEnd; sy++) {
          const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
          if (wy <= 0) continue;
          const rowOffset = sy * srcWidth;

          for (let sx = xStart; sx <= xEnd; sx++) {
            const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
            if (wx <= 0) continue;

            const w = wx * wy;
            const p = (rowOffset + sx) * 4;
            const a = rgba[p + 3] * (1 / 255);
            const wa = w * a;

            sumR += rgba[p] * wa;
            sumG += rgba[p + 1] * wa;
            sumB += rgba[p + 2] * wa;
            sumA += a * w;
            sumWeight += w;
          }
        }

        const dstIdx = (dy * dstWidth + dx) * 4;
        if (sumWeight > 0 && sumA > 1e-6) {
          out[dstIdx] = Math.round(sumR / sumA);
          out[dstIdx + 1] = Math.round(sumG / sumA);
          out[dstIdx + 2] = Math.round(sumB / sumA);
          out[dstIdx + 3] = Math.round((sumA / sumWeight) * 255);
        } else {
          out[dstIdx] = 0;
          out[dstIdx + 1] = 0;
          out[dstIdx + 2] = 0;
          out[dstIdx + 3] = 0;
        }
      }
    }
    return { rgba: out, width: dstWidth, height: dstHeight };
  }

  // Premultiplied bilinear interpolation for upsampling or mixed scaling
  for (let dy = 0; dy < dstHeight; dy++) {
    const fy = (dy + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(srcHeight - 1, Math.floor(fy)));
    const y1 = Math.min(srcHeight - 1, y0 + 1);
    const ty = Math.max(0, Math.min(1, fy - y0));
    const ity = 1 - ty;

    for (let dx = 0; dx < dstWidth; dx++) {
      const fx = (dx + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(srcWidth - 1, Math.floor(fx)));
      const x1 = Math.min(srcWidth - 1, x0 + 1);
      const tx = Math.max(0, Math.min(1, fx - x0));
      const itx = 1 - tx;

      const p00 = (y0 * srcWidth + x0) * 4;
      const p10 = (y0 * srcWidth + x1) * 4;
      const p01 = (y1 * srcWidth + x0) * 4;
      const p11 = (y1 * srcWidth + x1) * 4;

      const w00 = itx * ity;
      const w10 = tx * ity;
      const w01 = itx * ty;
      const w11 = tx * ty;

      const a00 = rgba[p00 + 3] * (1 / 255);
      const a10 = rgba[p10 + 3] * (1 / 255);
      const a01 = rgba[p01 + 3] * (1 / 255);
      const a11 = rgba[p11 + 3] * (1 / 255);

      const a = w00 * a00 + w10 * a10 + w01 * a01 + w11 * a11;
      const dstIdx = (dy * dstWidth + dx) * 4;

      if (a > 1e-6) {
        const wa00 = w00 * a00;
        const wa10 = w10 * a10;
        const wa01 = w01 * a01;
        const wa11 = w11 * a11;
        out[dstIdx] = Math.round(
          (rgba[p00] * wa00 + rgba[p10] * wa10 + rgba[p01] * wa01 + rgba[p11] * wa11) / a,
        );
        out[dstIdx + 1] = Math.round(
          (rgba[p00 + 1] * wa00 + rgba[p10 + 1] * wa10 + rgba[p01 + 1] * wa01 + rgba[p11 + 1] * wa11) / a,
        );
        out[dstIdx + 2] = Math.round(
          (rgba[p00 + 2] * wa00 + rgba[p10 + 2] * wa10 + rgba[p01 + 2] * wa01 + rgba[p11 + 2] * wa11) / a,
        );
        out[dstIdx + 3] = Math.round(a * 255);
      } else {
        out[dstIdx] = 0;
        out[dstIdx + 1] = 0;
        out[dstIdx + 2] = 0;
        out[dstIdx + 3] = 0;
      }
    }
  }

  return { rgba: out, width: dstWidth, height: dstHeight };
}

/**
 * Proportionally downsample an RGBA image so its longest side is at most `maxDimension`.
 * Returns a copy unchanged if already within bounds.
 */
export function downsampleRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  maxDimension: number,
): RgbaImage {
  if (maxDimension <= 0) {
    throw new RangeError('maxDimension must be a positive integer.');
  }
  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return {
      rgba: new Uint8ClampedArray(rgba.subarray(0, width * height * 4)),
      width,
      height,
    };
  }
  const scale = maxDimension / longest;
  const dstWidth = Math.max(1, Math.round(width * scale));
  const dstHeight = Math.max(1, Math.round(height * scale));
  return resizeRgba(rgba, width, height, dstWidth, dstHeight);
}
