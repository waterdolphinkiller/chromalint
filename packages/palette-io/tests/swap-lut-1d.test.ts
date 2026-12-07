import { describe, expect, it } from 'vitest';
import {
  decodePngRgba,
  generate1DPaletteSwapLut,
  generateIndexedPaletteRemap,
  generateSwapShaders,
  parsePngChunks,
  type RgbColor,
} from '../src/index.js';

describe('1D Palette Swap LUT & Indexed Palette Remap', () => {
  const baseColors: RgbColor[] = [
    { r: 24, g: 20, b: 37 },
    { r: 214, g: 58, b: 47 },
    { r: 247, g: 216, b: 192 },
    { r: 242, g: 196, b: 68 },
  ];

  const variants = [
    {
      name: 'Cobalt Guard',
      colors: [
        { r: 18, g: 26, b: 44 },
        { r: 44, g: 112, b: 224 },
        { r: 235, g: 224, b: 214 },
        { r: 140, g: 218, b: 255 },
      ],
    },
    {
      name: 'Emerald Scout',
      colors: [
        { r: 16, g: 34, b: 28 },
        { r: 46, g: 168, b: 96 },
        { r: 240, g: 210, b: 182 },
        { r: 210, g: 236, b: 96 },
      ],
    },
  ];

  it('generates 1D Palette Swap LUT where row 0 == base and row k == variant k', () => {
    const lut = generate1DPaletteSwapLut(baseColors, variants);
    expect(lut.width).toBe(baseColors.length);
    expect(lut.height).toBe(1 + variants.length);
    expect(lut.metadata.paletteSize).toBe(4);
    expect(lut.metadata.variantCount).toBe(2);
    expect(lut.metadata.rows.map((r) => r.name)).toEqual(['Base', 'Cobalt Guard', 'Emerald Scout']);

    const decoded = decodePngRgba(lut.png);
    expect(decoded.width).toBe(4);
    expect(decoded.height).toBe(3);
    expect(decoded.rgba).toEqual(lut.rgba);

    const readPixel = (x: number, y: number): RgbColor => {
      const idx = (y * decoded.width + x) * 4;
      return {
        r: decoded.rgba[idx]!,
        g: decoded.rgba[idx + 1]!,
        b: decoded.rgba[idx + 2]!,
      };
    };

    for (let x = 0; x < baseColors.length; x++) {
      expect(readPixel(x, 0)).toEqual(baseColors[x]);
      expect(readPixel(x, 1)).toEqual(variants[0]!.colors[x]);
      expect(readPixel(x, 2)).toEqual(variants[1]!.colors[x]);
    }
  });

  it('rejects empty baseColors or mismatched variant color counts', () => {
    expect(() => generate1DPaletteSwapLut([], variants)).toThrow(/at least 1/i);
    expect(() =>
      generate1DPaletteSwapLut(baseColors, [{ name: 'Broken', colors: [baseColors[0]!] }]),
    ).toThrow(/expected 4/i);
  });

  it('quantizes RGBA sprite to Indexed PNG (Color Type 3) and generates remap table', () => {
    const width = 4;
    const height = 2;
    const targetPalette = variants[0]!.colors;
    const sourceRgba = new Uint8Array(width * height * 4);

    // 8 pixels: exact matches plus slightly noisy colors near baseColors
    const testPixels: Array<[number, number, number, number]> = [
      [24, 20, 37, 255], // exact idx 0
      [28, 22, 35, 255], // near idx 0
      [214, 58, 47, 255], // exact idx 1
      [210, 62, 50, 255], // near idx 1
      [247, 216, 192, 255], // exact idx 2
      [242, 196, 68, 255], // exact idx 3
      [240, 194, 70, 255], // near idx 3
      [245, 200, 65, 255], // near idx 3
    ];
    testPixels.forEach(([r, g, b, a], idx) => {
      sourceRgba[idx * 4] = r;
      sourceRgba[idx * 4 + 1] = g;
      sourceRgba[idx * 4 + 2] = b;
      sourceRgba[idx * 4 + 3] = a;
    });

    const remap = generateIndexedPaletteRemap(
      sourceRgba,
      width,
      height,
      baseColors,
      targetPalette,
    );

    expect(Array.from(remap.indices)).toEqual([0, 0, 1, 1, 2, 3, 3, 3]);
    expect(remap.remapTable).toEqual([
      { index: 0, sourceHex: '#181425', targetHex: '#121A2C', pixelCount: 2 },
      { index: 1, sourceHex: '#D63A2F', targetHex: '#2C70E0', pixelCount: 2 },
      { index: 2, sourceHex: '#F7D8C0', targetHex: '#EBE0D6', pixelCount: 1 },
      { index: 3, sourceHex: '#F2C444', targetHex: '#8CDAFF', pixelCount: 3 },
    ]);

    const chunks = parsePngChunks(remap.indexedPng);
    expect(chunks.some((c) => c.type === 'PLTE')).toBe(true);
    expect(chunks[0]!.data[9]).toBe(3); // Color Type 3

    const decoded = decodePngRgba(remap.indexedPng);
    expect(decoded.rgba).toEqual(remap.remappedRgba);
  });

  it('validates generateIndexedPaletteRemap arguments', () => {
    expect(() =>
      generateIndexedPaletteRemap(new Uint8Array(4), 0, 1, baseColors, baseColors),
    ).toThrow();
    expect(() =>
      generateIndexedPaletteRemap(new Uint8Array(4), 2, 2, baseColors, baseColors),
    ).toThrow(/length mismatch/i);
    expect(() =>
      generateIndexedPaletteRemap(new Uint8Array(4), 1, 1, [], []),
    ).toThrow();
    expect(() =>
      generateIndexedPaletteRemap(new Uint8Array(4), 1, 1, baseColors, [baseColors[0]!]),
    ).toThrow(/must match/i);
  });

  it('generates valid Godot 4 .gdshader and Unity URP HLSL .shader snippets', () => {
    const shaders = generateSwapShaders({
      paletteSize: 8,
      variantCount: 3,
      variantNames: ['Crimson', 'Cobalt', 'Jade'],
    });

    // Godot 4 assertions
    expect(shaders.godot4).toContain('shader_type canvas_item;');
    expect(shaders.godot4).toContain('uniform sampler2D palette_lut : filter_nearest');
    expect(shaders.godot4).toContain('uniform int skin_index : hint_range(0, 3) = 0;');
    expect(shaders.godot4).toContain('const int PALETTE_SIZE = 8;');
    expect(shaders.godot4).toContain('const int ROW_COUNT = 4;');
    expect(shaders.godot4).toContain('1: Crimson');
    expect(shaders.godot4).toContain('3: Jade');

    // Unity URP HLSL assertions
    expect(shaders.unityUrp).toContain('Shader "ChromaLint/PaletteSwap2D"');
    expect(shaders.unityUrp).toContain('"RenderPipeline" = "UniversalPipeline"');
    expect(shaders.unityUrp).toContain('HLSLPROGRAM');
    expect(shaders.unityUrp).toContain('ENDHLSL');
    expect(shaders.unityUrp).toContain('_SkinIndex ("Skin Index", Range(0, 3)) = 0');
    expect(shaders.unityUrp).toContain('SAMPLER(sampler_point_clamp);');
    expect(shaders.unityUrp).toContain('SAMPLE_TEXTURE2D(_PaletteLut, sampler_point_clamp');
    expect(shaders.unityUrp).toContain('static const int PALETTE_SIZE = 8;');
    expect(shaders.unityUrp).toContain('static const int ROW_COUNT = 4;');

    expect(() =>
      generateSwapShaders({ paletteSize: 0, variantCount: 1, variantNames: [] }),
    ).toThrow();
    expect(() =>
      generateSwapShaders({ paletteSize: 4, variantCount: -1, variantNames: [] }),
    ).toThrow();

    // Large palette (> 32) omits [unroll] in Unity URP HLSL and falls back to default variant names
    const largeShaders = generateSwapShaders({
      paletteSize: 64,
      variantCount: 2,
      variantNames: [],
    });
    expect(largeShaders.unityUrp).not.toContain('[unroll]');
    expect(largeShaders.godot4).toContain('1: Variant 1');
    expect(largeShaders.godot4).toContain('2: Variant 2');
  });
});
