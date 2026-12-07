import {
  clamp01,
  gamutClipPreserveL,
  oklabToSrgb,
  smoothstep,
  srgbToOklab,
} from '@chromalint/color-core';
import type { MoodKeyId, MoodKeyPreset } from './types.js';

/**
 * 6 Built-in Game Art Atmospheric Mood Keys.
 * Each defines deterministic 3-Way OKLab shadow/midtone/highlight tint vectors
 * and lightness/chroma response curves shared identically between live WebGL2
 * previews and `@chromalint/palette-io` 3D LUT exports (`.cube`, Godot 4, Unity URP).
 */
export const MOOD_KEY_PRESETS: Readonly<Record<MoodKeyId, MoodKeyPreset>> = {
  'morning-cool': {
    id: 'morning-cool',
    name: 'Morning Cool Mist',
    description:
      'Crisp dawn atmosphere with cool periwinkle shadows, airy neutral-cyan midtones, and gentle pale-gold sunlit highlights.',
    i18n: {
      en: {
        name: 'Morning Cool Mist',
        description: 'Cool periwinkle shadows with airy cyan-white midtones and soft pale-gold dawn highlights.',
      },
      'zh-CN': {
        name: '清晨冷雾',
        description: '清透冷蓝紫暗部、通透青白中间调与柔和淡金晨光高光。',
      },
      ja: {
        name: '朝霧クール',
        description: '澄んだ青紫のシャドウと爽やかなシアン中間調、淡い金色の朝光ハイライト。',
      },
    },
    shadowTint: { dL: 0.01, da: -0.006, db: -0.042 },
    midtoneTint: { dL: 0.015, da: -0.012, db: -0.012 },
    highlightTint: { dL: 0.02, da: 0.008, db: 0.032 },
    exposure: 0.018,
    contrast: 1.03,
    chromaScale: 0.96,
    shadowPivot: 0.36,
    highlightPivot: 0.74,
    previewHex: ['#2B3B5E', '#7CA0B5', '#F7EBD2'],
  },
  'noon-hard': {
    id: 'noon-hard',
    name: 'Noon Hard Zenith',
    description:
      'High-clarity midday sun with punchy value contrast, crisp cobalt ambient shadows, and bright clean highlights.',
    i18n: {
      en: {
        name: 'Noon Hard Zenith',
        description: 'Crisp high-contrast zenith daylight with clean cobalt shadows and vivid sun-struck highlights.',
      },
      'zh-CN': {
        name: '正午硬光',
        description: '高对比度正午强日照：利落钴蓝天光阴影与明快温暖高光。',
      },
      ja: {
        name: '真昼ハードライト',
        description: 'コントラストの強い真昼の太陽光。鮮やかなコバルト影と明快なハイライト。',
      },
    },
    shadowTint: { dL: -0.02, da: 0.004, db: -0.036 },
    midtoneTint: { dL: 0.005, da: 0.002, db: 0.008 },
    highlightTint: { dL: 0.03, da: 0.005, db: 0.024 },
    exposure: 0.025,
    contrast: 1.14,
    chromaScale: 1.06,
    shadowPivot: 0.34,
    highlightPivot: 0.72,
    previewHex: ['#1D2E54', '#7EA28E', '#FFF6DF'],
  },
  'dusk-warm-gold': {
    id: 'dusk-warm-gold',
    name: 'Dusk Warm Gold',
    description:
      'Golden-hour atmospheric key pairing rich violet-indigo shadows with amber-peach midtones and honey-gold rim highlights.',
    i18n: {
      en: {
        name: 'Dusk Warm Gold',
        description: 'Violet-indigo dusk shadows balanced against warm amber midtones and radiant golden highlights.',
      },
      'zh-CN': {
        name: '黄昏暖金',
        description: '紫靛暮色暗部搭配琥珀暖橙中间调与蜂蜜金逆光高光。',
      },
      ja: {
        name: '夕暮れウォームゴールド',
        description: '紫紺のシャドウに琥珀色の中間調、黄金色の逆光ハイライトを合わせた夕景キー。',
      },
    },
    shadowTint: { dL: -0.015, da: 0.024, db: -0.044 },
    midtoneTint: { dL: 0.0, da: 0.032, db: 0.036 },
    highlightTint: { dL: 0.018, da: 0.026, db: 0.055 },
    exposure: -0.01,
    contrast: 1.08,
    chromaScale: 1.08,
    shadowPivot: 0.36,
    highlightPivot: 0.7,
    previewHex: ['#36244C', '#C47752', '#FFD88A'],
  },
  'rainy-neon': {
    id: 'rainy-neon',
    name: 'Rainy Neon Night',
    description:
      'Wet cyber-nocturne key with deep teal-slate shadows, moody indigo midtones, and electric cyan-magenta specular accents.',
    i18n: {
      en: {
        name: 'Rainy Neon Night',
        description: 'Deep wet cyan-slate shadows, moody overcast midtones, and electric neon specular lift.',
      },
      'zh-CN': {
        name: '雨夜霓虹',
        description: '深青灰湿润暗部、冷靛蓝中间调与高辨识霓虹品青高光。',
      },
      ja: {
        name: '雨夜ネオン',
        description: '深いティールスレート影、湿った藍の中間調、電飾ネオンのハイライト。',
      },
    },
    shadowTint: { dL: -0.028, da: -0.022, db: -0.034 },
    midtoneTint: { dL: -0.018, da: -0.014, db: -0.024 },
    highlightTint: { dL: 0.012, da: 0.044, db: -0.032 },
    exposure: -0.042,
    contrast: 1.13,
    chromaScale: 1.12,
    shadowPivot: 0.38,
    highlightPivot: 0.72,
    previewHex: ['#112735', '#2E4968', '#E98CFF'],
  },
  'snow-diffuse': {
    id: 'snow-diffuse',
    name: 'Snow Diffuse Overcast',
    description:
      'High-key winter bounce lighting with soft glacial cerulean shadows, restrained saturation, and luminous overcast highlights.',
    i18n: {
      en: {
        name: 'Snow Diffuse Overcast',
        description: 'Soft glacial blue shadows, gentle contrast, and airy high-key winter skylight.',
      },
      'zh-CN': {
        name: '雪地漫反射',
        description: '柔和冰蓝天光漫反射暗部、低反差柔和影调与通透冷白高光。',
      },
      ja: {
        name: '雪原ディフューズ',
        description: '柔らかな氷青のバウンス影と控えめな彩度、明るい曇天ハイキー調。',
      },
    },
    shadowTint: { dL: 0.035, da: -0.014, db: -0.036 },
    midtoneTint: { dL: 0.028, da: -0.008, db: -0.016 },
    highlightTint: { dL: 0.02, da: -0.004, db: -0.008 },
    exposure: 0.045,
    contrast: 0.93,
    chromaScale: 0.84,
    shadowPivot: 0.38,
    highlightPivot: 0.76,
    previewHex: ['#53708F', '#9FB4C7', '#EFF6FC'],
  },
  'eerie-blood-moon': {
    id: 'eerie-blood-moon',
    name: 'Eerie Blood Moon',
    description:
      'Gothic crimson eclipse key plunging shadows into abyssal plum-black while casting ominous ruby-amber light across rims.',
    i18n: {
      en: {
        name: 'Eerie Blood Moon',
        description: 'Abyssal plum shadows, desaturated ash midtones, and crimson-amber eclipse highlights.',
      },
      'zh-CN': {
        name: '诡谲血月',
        description: '深渊紫黑暗部、冷灰红中间调与猩红琥珀月蚀边缘高光。',
      },
      ja: {
        name: '妖しい血月',
        description: '深淵のプラム黒シャドウ、灰紅の中間調、不吉な深紅アンバーの月蝕ハイライト。',
      },
    },
    shadowTint: { dL: -0.032, da: 0.022, db: -0.022 },
    midtoneTint: { dL: -0.02, da: 0.034, db: 0.006 },
    highlightTint: { dL: 0.005, da: 0.068, db: 0.034 },
    exposure: -0.055,
    contrast: 1.16,
    chromaScale: 0.94,
    shadowPivot: 0.36,
    highlightPivot: 0.68,
    previewHex: ['#241224', '#6E323B', '#E55A4A'],
  },
};

/** Ordered array of all 6 built-in Game Art Mood Key presets. */
export const MOOD_KEY_LIST: readonly MoodKeyPreset[] = [
  MOOD_KEY_PRESETS['morning-cool'],
  MOOD_KEY_PRESETS['noon-hard'],
  MOOD_KEY_PRESETS['dusk-warm-gold'],
  MOOD_KEY_PRESETS['rainy-neon'],
  MOOD_KEY_PRESETS['snow-diffuse'],
  MOOD_KEY_PRESETS['eerie-blood-moon'],
];

/** Look up a built-in Mood Key preset by ID (returns `undefined` if unknown). */
export function getMoodKeyPreset(id: string): MoodKeyPreset | undefined {
  return (MOOD_KEY_PRESETS as Record<string, MoodKeyPreset | undefined>)[id];
}

/**
 * Deterministic 3-Way OKLab Mood Key color transform on normalized sRGB `[0, 1]`.
 *
 * Guarantees identical output between live canvas/WebGL2 grading and 3D LUT export
 * (`.cube`, Godot 4 Strip PNG, Unity URP Flipped-Green Strip PNG) via `gamutClipPreserveL`.
 */
export function applyMoodKeyRgb(
  r: number,
  g: number,
  b: number,
  presetOrId: MoodKeyPreset | MoodKeyId,
): [number, number, number] {
  const preset =
    typeof presetOrId === 'string' ? MOOD_KEY_PRESETS[presetOrId] : presetOrId;
  if (!preset) {
    throw new Error(`Unknown Mood Key preset: "${String(presetOrId)}"`);
  }

  const lab = srgbToOklab(clamp01(r), clamp01(g), clamp01(b));

  // Smooth, partition-of-unity tonal band weights driven by input OKLab lightness L
  const wShadow = 1 - smoothstep(preset.shadowPivot * 0.45, preset.shadowPivot * 1.45, lab.L);
  const wHighlight = smoothstep(
    preset.highlightPivot * 0.72,
    Math.min(0.99, preset.highlightPivot * 1.25),
    lab.L,
  );
  const wMidRaw = Math.max(0, 1 - wShadow - wHighlight);
  const wSum = wShadow + wMidRaw + wHighlight;
  const ws = wShadow / wSum;
  const wm = wMidRaw / wSum;
  const wh = wHighlight / wSum;

  // Apply contrast around neutral OKLab pivot (0.52) + global exposure + 3-way lightness tint
  const pivot = 0.52;
  const tintL =
    ws * preset.shadowTint.dL + wm * preset.midtoneTint.dL + wh * preset.highlightTint.dL;
  const outL = clamp01(pivot + (lab.L - pivot) * preset.contrast + preset.exposure + tintL);

  // Taper chromatic tint near pure black and pure white to preserve neutral endpoints cleanly
  const chromaEnvelope = smoothstep(0.02, 0.14, outL) * (1 - smoothstep(0.88, 0.995, outL));
  const tintA =
    (ws * preset.shadowTint.da + wm * preset.midtoneTint.da + wh * preset.highlightTint.da) *
    (0.35 + 0.65 * chromaEnvelope);
  const tintB =
    (ws * preset.shadowTint.db + wm * preset.midtoneTint.db + wh * preset.highlightTint.db) *
    (0.35 + 0.65 * chromaEnvelope);

  const outA = lab.a * preset.chromaScale + tintA;
  const outB = lab.b * preset.chromaScale + tintB;

  const clipped = gamutClipPreserveL(outL, outA, outB);
  const srgb = oklabToSrgb(clipped.L, clipped.a, clipped.b, true);
  return [clamp01(srgb.r), clamp01(srgb.g), clamp01(srgb.b)];
}

/**
 * Create a reusable `RgbTransformFn` bound to a Mood Key preset (ready to pass directly into
 * `@chromalint/palette-io`'s `encodeCubeLut3D`, `encodeGodotStripLut3D`, and `encodeUnityUrpStripLut3D`).
 */
export function createMoodKeyTransform(
  presetOrId: MoodKeyPreset | MoodKeyId,
): (r: number, g: number, b: number) => [number, number, number] {
  const preset =
    typeof presetOrId === 'string' ? MOOD_KEY_PRESETS[presetOrId] : presetOrId;
  if (!preset) {
    throw new Error(`Unknown Mood Key preset: "${String(presetOrId)}"`);
  }
  return (r: number, g: number, b: number) => applyMoodKeyRgb(r, g, b, preset);
}
