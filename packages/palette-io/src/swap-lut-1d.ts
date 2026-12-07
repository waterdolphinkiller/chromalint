import { encodeIndexedPng, encodePngRgba } from './png.js';
import {
  clampByte,
  normalizeRgb,
  rgbToHex,
  type IndexedRemapEntry,
  type IndexedRemapOptions,
  type IndexedRemapResult,
  type RgbColor,
  type RgbTuple,
  type SwapLutMetadata,
  type SwapLutResult,
  type SwapLutRowMetadata,
  type SwapLutVariant,
  type SwapShaderOptions,
  type SwapShadersResult,
} from './types.js';

/**
 * Generate a 1D Palette Swap LUT texture (RGBA8 + lossless PNG) and structured metadata.
 *
 * Layout:
 * - Width  = `baseColors.length` (exact N palette entries)
 * - Height = `1 + variants.length`
 * - Row 0  = source base colors
 * - Row k  = `variants[k - 1]` faction/skin colors (for k = 1..M)
 */
export function generate1DPaletteSwapLut(
  baseColors: RgbColor[],
  variants: SwapLutVariant[],
): SwapLutResult {
  if (baseColors.length === 0) {
    throw new Error('baseColors must contain at least 1 color');
  }

  const width = baseColors.length;
  const height = 1 + variants.length;

  for (let v = 0; v < variants.length; v++) {
    const variant = variants[v]!;
    if (variant.colors.length !== width) {
      throw new Error(
        `Variant "${variant.name}" has ${variant.colors.length} colors, expected ${width} to match baseColors`,
      );
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  const rows: SwapLutRowMetadata[] = [];

  const writeRow = (rowIndex: number, name: string, colors: RgbColor[]): void => {
    const hexColors: string[] = [];
    const rowOffset = rowIndex * width * 4;
    for (let x = 0; x < width; x++) {
      const rgb = normalizeRgb(colors[x]!);
      const px = rowOffset + x * 4;
      rgba[px] = rgb.r;
      rgba[px + 1] = rgb.g;
      rgba[px + 2] = rgb.b;
      rgba[px + 3] = 255;
      hexColors.push(rgbToHex(rgb));
    }
    rows.push({ rowIndex, name, hexColors });
  };

  writeRow(0, 'Base', baseColors);
  for (let v = 0; v < variants.length; v++) {
    const variant = variants[v]!;
    writeRow(v + 1, variant.name, variant.colors);
  }

  const png = encodePngRgba(width, height, rgba);
  const metadata: SwapLutMetadata = {
    width,
    height,
    paletteSize: width,
    variantCount: variants.length,
    rows,
  };

  return { width, height, rgba, png, metadata };
}

/**
 * Quantize/map every pixel of an RGBA image to its nearest `sourcePalette` entry,
 * produce an Aseprite/Photoshop-compatible Indexed PNG (Color Type 3 with PLTE)
 * using `targetPalette`, an RGBA preview buffer, and a structured remap table.
 */
export function generateIndexedPaletteRemap(
  sourceRgba: Uint8Array,
  width: number,
  height: number,
  sourcePalette: RgbColor[],
  targetPalette: RgbColor[],
  options: IndexedRemapOptions = {},
): IndexedRemapResult {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`Dimensions must be positive integers, got ${width}x${height}`);
  }
  const pixelCount = width * height;
  if (sourceRgba.length !== pixelCount * 4) {
    throw new Error(
      `sourceRgba length mismatch: expected ${pixelCount * 4} bytes, got ${sourceRgba.length}`,
    );
  }
  if (sourcePalette.length === 0 || sourcePalette.length > 256) {
    throw new Error(`sourcePalette must have 1..256 entries, got ${sourcePalette.length}`);
  }
  if (targetPalette.length !== sourcePalette.length) {
    throw new Error(
      `targetPalette length (${targetPalette.length}) must match sourcePalette length (${sourcePalette.length})`,
    );
  }

  const srcPal = sourcePalette.map(normalizeRgb);
  const dstPal = targetPalette.map(normalizeRgb);
  const counts = new Uint32Array(srcPal.length);
  const indices = new Uint8Array(pixelCount);
  const remappedRgba = new Uint8Array(pixelCount * 4);

  for (let i = 0; i < pixelCount; i++) {
    const px = i * 4;
    const r = sourceRgba[px]!;
    const g = sourceRgba[px + 1]!;
    const b = sourceRgba[px + 2]!;
    const a = sourceRgba[px + 3]!;

    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let p = 0; p < srcPal.length; p++) {
      const entry = srcPal[p]!;
      const dr = r - entry.r;
      const dg = g - entry.g;
      const db = b - entry.b;
      const distSq = dr * dr + dg * dg + db * db;
      if (distSq < bestDist) {
        bestDist = distSq;
        bestIdx = p;
        if (distSq === 0) break;
      }
    }

    indices[i] = bestIdx;
    counts[bestIdx] = counts[bestIdx]! + 1;

    const target = dstPal[bestIdx]!;
    remappedRgba[px] = target.r;
    remappedRgba[px + 1] = target.g;
    remappedRgba[px + 2] = target.b;
    remappedRgba[px + 3] = clampByte(a);
  }

  const targetTuples: RgbTuple[] = dstPal.map((c) => [c.r, c.g, c.b]);
  const indexedPng = encodeIndexedPng(width, height, indices, targetTuples, options.alphaPalette);

  const remapTable: IndexedRemapEntry[] = srcPal.map((src, index) => ({
    index,
    sourceHex: rgbToHex(src),
    targetHex: rgbToHex(dstPal[index]!),
    pixelCount: counts[index]!,
  }));

  return {
    width,
    height,
    indices,
    indexedPng,
    remappedRgba,
    remapTable,
  };
}

/**
 * Generate production-ready Godot 4 (`.gdshader`) and Unity URP 2D Sprite HLSL (`.shader`)
 * shaders wired to a ChromaLint 1D Palette Swap LUT.
 */
export function generateSwapShaders(options: SwapShaderOptions): SwapShadersResult {
  const { paletteSize, variantCount, variantNames } = options;
  if (!Number.isInteger(paletteSize) || paletteSize <= 0) {
    throw new Error(`paletteSize must be a positive integer, got ${paletteSize}`);
  }
  if (!Number.isInteger(variantCount) || variantCount < 0) {
    throw new Error(`variantCount must be a non-negative integer, got ${variantCount}`);
  }

  const rowCount = 1 + variantCount;
  const skinComments = [
    '//   0: Base',
    ...Array.from({ length: variantCount }, (_, idx) => {
      const label = variantNames[idx]?.replace(/[\r\n]+/g, ' ') ?? `Variant ${idx + 1}`;
      return `//   ${idx + 1}: ${label}`;
    }),
  ].join('\n');

  const godot4 = `shader_type canvas_item;

// Generated by ChromaLint — 1D Palette Swap LUT Shader (Godot 4)
// Skin index mapping:
${skinComments}

const int PALETTE_SIZE = ${paletteSize};
const int ROW_COUNT = ${rowCount};

uniform sampler2D palette_lut : filter_nearest, repeat_disable;
uniform int skin_index : hint_range(0, ${variantCount}) = 0;
uniform float match_tolerance : hint_range(0.0, 0.25) = 0.015;

void fragment() {
\tvec4 src = texture(TEXTURE, UV);
\tif (src.a <= 0.001 || skin_index <= 0) {
\t\tCOLOR = src;
\t} else {
\t\tint clamped_skin = clamp(skin_index, 0, ROW_COUNT - 1);
\t\tfloat base_v = 0.5 / float(ROW_COUNT);
\t\tfloat target_v = (float(clamped_skin) + 0.5) / float(ROW_COUNT);

\t\tint best_index = -1;
\t\tfloat best_dist_sq = match_tolerance * match_tolerance;

\t\tfor (int i = 0; i < PALETTE_SIZE; i++) {
\t\t\tfloat u = (float(i) + 0.5) / float(PALETTE_SIZE);
\t\t\tvec3 base_rgb = texture(palette_lut, vec2(u, base_v)).rgb;
\t\t\tvec3 diff = src.rgb - base_rgb;
\t\t\tfloat dist_sq = dot(diff, diff);
\t\t\tif (dist_sq <= best_dist_sq) {
\t\t\t\tbest_dist_sq = dist_sq;
\t\t\t\tbest_index = i;
\t\t\t}
\t\t}

\t\tif (best_index >= 0) {
\t\t\tfloat target_u = (float(best_index) + 0.5) / float(PALETTE_SIZE);
\t\t\tvec3 swapped_rgb = texture(palette_lut, vec2(target_u, target_v)).rgb;
\t\t\tCOLOR = vec4(swapped_rgb, src.a);
\t\t} else {
\t\t\tCOLOR = src;
\t\t}
\t}
}
`;

  const unityUrp = `Shader "ChromaLint/PaletteSwap2D"
{
    // Generated by ChromaLint — 1D Palette Swap LUT Shader (Unity URP 2D Sprite)
    // Skin index mapping:
${skinComments
  .split('\n')
  .map((line) => `    ${line}`)
  .join('\n')}
    Properties
    {
        [PerRendererData] _MainTex ("Sprite Texture", 2D) = "white" {}
        _Color ("Tint", Color) = (1, 1, 1, 1)
        [NoScaleOffset] _PaletteLut ("Palette Swap LUT", 2D) = "white" {}
        _SkinIndex ("Skin Index", Range(0, ${variantCount})) = 0
        _Tolerance ("Match Tolerance", Range(0.0, 0.25)) = 0.015
    }

    SubShader
    {
        Tags
        {
            "Queue" = "Transparent"
            "RenderType" = "Transparent"
            "RenderPipeline" = "UniversalPipeline"
            "CanUseSpriteAtlas" = "True"
        }

        Blend SrcAlpha OneMinusSrcAlpha
        Cull Off
        ZWrite Off

        Pass
        {
            Name "ChromaLintPaletteSwap"
            Tags { "LightMode" = "Universal2D" }

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            static const int PALETTE_SIZE = ${paletteSize};
            static const int ROW_COUNT = ${rowCount};

            TEXTURE2D(_MainTex);
            SAMPLER(sampler_MainTex);
            TEXTURE2D(_PaletteLut);
            SAMPLER(sampler_point_clamp);

            CBUFFER_START(UnityPerMaterial)
                float4 _MainTex_ST;
                half4 _Color;
                float _SkinIndex;
                float _Tolerance;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float2 uv : TEXCOORD0;
                half4 color : COLOR;
            };

            struct Varyings
            {
                float4 positionHCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                half4 color : COLOR;
            };

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                OUT.positionHCS = TransformObjectToHClip(IN.positionOS.xyz);
                OUT.uv = TRANSFORM_TEX(IN.uv, _MainTex);
                OUT.color = IN.color * _Color;
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                half4 src = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, IN.uv);
                int skin = clamp((int)round(_SkinIndex), 0, ROW_COUNT - 1);

                if (src.a <= 0.001h || skin <= 0)
                {
                    return src * IN.color;
                }

                // PNG row 0 is at the TOP of the texture; Unity UV v=1 is top, v=0 is bottom.
                float baseV = 1.0 - (0.5 / (float)ROW_COUNT);
                float targetV = 1.0 - (((float)skin + 0.5) / (float)ROW_COUNT);

                int bestIdx = -1;
                float bestDistSq = _Tolerance * _Tolerance;

                ${paletteSize <= 32 ? '[unroll]\n                ' : ''}for (int i = 0; i < PALETTE_SIZE; i++)
                {
                    float u = ((float)i + 0.5) / (float)PALETTE_SIZE;
                    half3 baseRgb = SAMPLE_TEXTURE2D(_PaletteLut, sampler_point_clamp, float2(u, baseV)).rgb;
                    float3 diff = (float3)src.rgb - (float3)baseRgb;
                    float distSq = dot(diff, diff);
                    if (distSq <= bestDistSq)
                    {
                        bestDistSq = distSq;
                        bestIdx = i;
                    }
                }

                if (bestIdx >= 0)
                {
                    float targetU = ((float)bestIdx + 0.5) / (float)PALETTE_SIZE;
                    half3 swappedRgb = SAMPLE_TEXTURE2D(_PaletteLut, sampler_point_clamp, float2(targetU, targetV)).rgb;
                    return half4(swappedRgb, src.a) * IN.color;
                }

                return src * IN.color;
            }
            ENDHLSL
        }
    }
}
`;

  return { godot4, unityUrp };
}
