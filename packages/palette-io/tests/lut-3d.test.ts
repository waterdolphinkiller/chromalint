import { describe, expect, it } from 'vitest';
import {
  decodeCubeLut3D,
  decodePngRgba,
  encodeCubeLut3D,
  encodeGodotStripLut3D,
  encodeUnityUrpStripLut3D,
  sampleCubeLut3D,
  sampleStripLut3D,
  type RgbTransformFn,
} from '../src/index.js';

// Deliberately non-symmetric affine transform so any axis swap or green-axis flip causes huge error
const NON_SYMMETRIC_TRANSFORM: RgbTransformFn = (r, g, b) => [
  r * 0.8 + b * 0.1,
  g * 0.5 + 0.25,
  b * 0.9 - g * 0.05 + 0.05,
];

describe('3D Atmospheric LUT Exporter (.cube, Godot 4 Strip, Unity URP Flipped-G Strip)', () => {
  it('encodes, parses, and samples a standard 33x33x33 Adobe .cube LUT', () => {
    const cubeText = encodeCubeLut3D(NON_SYMMETRIC_TRANSFORM, {
      title: 'Ghibli Sunset 33',
      size: 33,
    });

    expect(cubeText).toContain('TITLE "Ghibli Sunset 33"');
    expect(cubeText).toContain('LUT_3D_SIZE 33');
    expect(cubeText).toContain('DOMAIN_MIN 0.000000 0.000000 0.000000');
    expect(cubeText).toContain('DOMAIN_MAX 1.000000 1.000000 1.000000');

    const parsed = decodeCubeLut3D(cubeText);
    expect(parsed.title).toBe('Ghibli Sunset 33');
    expect(parsed.size).toBe(33);
    expect(parsed.data.length).toBe(33 * 33 * 33 * 3);

    // Verify R changes fastest, then G, then B by inspecting index (r=1, g=0, b=0) vs (r=0, g=1, b=0)
    const idxR1 = 1 * 3;
    const idxG1 = 33 * 3;
    const expectedR1 = NON_SYMMETRIC_TRANSFORM(1 / 32, 0, 0);
    const expectedG1 = NON_SYMMETRIC_TRANSFORM(0, 1 / 32, 0);
    expect(parsed.data[idxR1]).toBeCloseTo(expectedR1[0], 5);
    expect(parsed.data[idxG1 + 1]).toBeCloseTo(expectedG1[1], 5);

    // Sample arbitrary off-lattice points and verify exact trilinear recovery
    const probeColors: Array<[number, number, number]> = [
      [0, 0, 0],
      [1, 1, 1],
      [0.17, 0.83, 0.41],
      [0.91, 0.12, 0.67],
      [0.5, 0.25, 0.75],
    ];
    for (const [r, g, b] of probeColors) {
      const actual = sampleCubeLut3D(parsed, r, g, b);
      const expected = NON_SYMMETRIC_TRANSFORM(r, g, b);
      expect(Math.abs(actual[0] - expected[0])).toBeLessThan(1e-4);
      expect(Math.abs(actual[1] - expected[1])).toBeLessThan(1e-4);
      expect(Math.abs(actual[2] - expected[2])).toBeLessThan(1e-4);
    }
  });

  it('mathematically proves Godot 4 Strip and Unity URP Flipped-Green-Axis Strip equivalence (< 1/255 error) and explicit G-axis inversion', () => {
    const size = 32;
    const godotLut = encodeGodotStripLut3D(NON_SYMMETRIC_TRANSFORM, size);
    const unityLut = encodeUnityUrpStripLut3D(NON_SYMMETRIC_TRANSFORM, size);

    expect(godotLut.width).toBe(size * size);
    expect(godotLut.height).toBe(size);
    expect(unityLut.width).toBe(size * size);
    expect(unityLut.height).toBe(size);

    // Full PNG roundtrip decode for both engines
    const godotDecoded = decodePngRgba(godotLut.png);
    const unityDecoded = decodePngRgba(unityLut.png);
    expect(godotDecoded.width).toBe(1024);
    expect(godotDecoded.height).toBe(32);
    expect(unityDecoded.width).toBe(1024);
    expect(unityDecoded.height).toBe(32);
    expect(godotDecoded.rgba).toEqual(godotLut.rgba);
    expect(unityDecoded.rgba).toEqual(unityLut.rgba);

    // 1. Explicitly prove Godot & Unity strips DIFFER along the G axis and are exact vertical mirrors
    let diffPixelCount = 0;
    let mirrorMismatchCount = 0;
    let alphaMismatchCount = 0;
    for (let y = 0; y < size; y++) {
      const flippedY = size - 1 - y;
      for (let x = 0; x < size * size; x++) {
        const gIdx = (y * size * size + x) * 4;
        const uSameIdx = gIdx;
        const uFlippedIdx = (flippedY * size * size + x) * 4;

        // Every pixel in Godot row y MUST equal Unity row (size - 1 - y)
        if (
          godotDecoded.rgba[gIdx] !== unityDecoded.rgba[uFlippedIdx] ||
          godotDecoded.rgba[gIdx + 1] !== unityDecoded.rgba[uFlippedIdx + 1] ||
          godotDecoded.rgba[gIdx + 2] !== unityDecoded.rgba[uFlippedIdx + 2]
        ) {
          mirrorMismatchCount++;
        }
        if (godotDecoded.rgba[gIdx + 3] !== 255 || unityDecoded.rgba[uFlippedIdx + 3] !== 255) {
          alphaMismatchCount++;
        }

        if (godotDecoded.rgba[gIdx + 1] !== unityDecoded.rgba[uSameIdx + 1]) {
          diffPixelCount++;
        }
      }
    }
    expect(mirrorMismatchCount).toBe(0);
    expect(alphaMismatchCount).toBe(0);
    // Every row differs in green channel across the vertical mirror
    expect(diffPixelCount).toBe(size * size * size);

    // 2. Prove sampling both strips with their engine-native conventions yields IDENTICAL colors (< 1/255 error)
    const maxAllowedError = 1 / 255;
    for (let ir = 0; ir <= 4; ir++) {
      for (let ig = 0; ig <= 4; ig++) {
        for (let ib = 0; ib <= 4; ib++) {
          const r = ir / 4;
          const g = ig / 4;
          const b = ib / 4;

          const fromGodot = sampleStripLut3D(godotDecoded.rgba, size, r, g, b, 'godot');
          const fromUnity = sampleStripLut3D(unityDecoded.rgba, size, r, g, b, 'unity');
          const expected = NON_SYMMETRIC_TRANSFORM(r, g, b);

          for (let ch = 0; ch < 3; ch++) {
            // Godot & Unity native samples are bit-for-bit identical
            expect(Math.abs(fromGodot[ch]! - fromUnity[ch]!)).toBeLessThan(1e-7);
            // Both match the analytical ground-truth transform within < 1/255 8-bit quantization error
            expect(Math.abs(fromGodot[ch]! - expected[ch]!)).toBeLessThan(maxAllowedError);
            expect(Math.abs(fromUnity[ch]! - expected[ch]!)).toBeLessThan(maxAllowedError);
          }
        }
      }
    }

    // 3. Prove that sampling the Unity strip WITHOUT the flipped-G convention fails catastrophically at G=0
    const buggySample = sampleStripLut3D(unityDecoded.rgba, size, 0.5, 0.0, 0.5, 'godot');
    const correctSample = sampleStripLut3D(unityDecoded.rgba, size, 0.5, 0.0, 0.5, 'unity');
    // At g=0, expected green = 0.25; flipped bug reads g=1 -> 0.75 (0.5 error!)
    expect(Math.abs(buggySample[1] - correctSample[1])).toBeGreaterThan(0.45);
  });

  it('rejects malformed .cube files and invalid LUT sizes', () => {
    expect(() => encodeCubeLut3D(NON_SYMMETRIC_TRANSFORM, { size: 1 })).toThrow();
    expect(() => encodeGodotStripLut3D(NON_SYMMETRIC_TRANSFORM, 0)).toThrow();
    expect(() => decodeCubeLut3D('TITLE "Missing Size"\n0 0 0')).toThrow(/LUT_3D_SIZE/i);
    expect(() => decodeCubeLut3D('LUT_1D_SIZE 4\n0 0 0')).toThrow(/1D/i);
    expect(() => decodeCubeLut3D('LUT_3D_SIZE 2\n0 0 0\n1 1 1')).toThrow(/expected 8/i);
    expect(() => decodeCubeLut3D('LUT_3D_SIZE 2\n0 0')).toThrow(/Malformed/i);
    expect(() => decodeCubeLut3D('LUT_3D_SIZE 2\na b c')).toThrow(/Non-numeric/i);
    expect(() => sampleStripLut3D(new Uint8Array(4), 4, 0, 0, 0, 'godot')).toThrow(/mismatch/i);
  });
});
