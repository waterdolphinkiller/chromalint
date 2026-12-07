/**
 * @module lib/registry
 * Statically bundles all 15 CC-BY-4.0 community packs from `registry/` via Vite
 * JSON imports so ChromaLint Studio works 100% offline with zero network calls.
 */

import type {
  DiagnosticCasePack,
  FactionBiomePack,
  RegistryIndex,
  StyleRulePack,
} from '@chromalint/pack-schema';
import { oklchToOklab } from '@chromalint/color-core';
import type { MoodKeyPreset } from '@chromalint/rule-engine';
import type { ThreeWayLightingParams } from '../gl/ChromaRenderer';
import type { StudioLocale } from './byo-ai';

import registryIndexJson from '@registry/index.json';

// 7 Style Rule Packs
import ghibliDaylightJson from '@registry/style-packs/ghibli-daylight.pack.json';
import cyberpunkNeonJson from '@registry/style-packs/cyberpunk-neon.pack.json';
import pico8PixelJson from '@registry/style-packs/pico8-pixel.pack.json';
import animeCelPastelJson from '@registry/style-packs/anime-cel-pastel.pack.json';
import darkFantasyGrimJson from '@registry/style-packs/dark-fantasy-grim.pack.json';
import cozyIndieIsometricJson from '@registry/style-packs/cozy-indie-isometric.pack.json';
import tacticalShooterReadabilityJson from '@registry/style-packs/tactical-shooter-readability.pack.json';

// 4 Diagnostic Case Packs
import caseMergedHairCollarJson from '@registry/case-packs/case-merged-hair-collar.pack.json';
import caseNeonAccessoryHijackJson from '@registry/case-packs/case-neon-accessory-hijack.pack.json';
import caseMuddyGreyscaleShadowJson from '@registry/case-packs/case-muddy-greyscale-shadow.pack.json';
import caseSpriteBackgroundMeltJson from '@registry/case-packs/case-sprite-background-melt.pack.json';

// 4 Faction & Biome Packs
import factionCrimsonVsCobaltJson from '@registry/faction-packs/faction-crimson-vs-cobalt.pack.json';
import factionForestVsVoidJson from '@registry/faction-packs/faction-forest-vs-void.pack.json';
import factionSunEmpireVsFrostJson from '@registry/faction-packs/faction-sun-empire-vs-frost.pack.json';
import factionCvdSafeQuadJson from '@registry/faction-packs/faction-cvd-safe-quad.pack.json';

export const REGISTRY_INDEX: RegistryIndex = registryIndexJson as unknown as RegistryIndex;

export const STYLE_PACKS: readonly StyleRulePack[] = [
  ghibliDaylightJson as unknown as StyleRulePack,
  cyberpunkNeonJson as unknown as StyleRulePack,
  pico8PixelJson as unknown as StyleRulePack,
  animeCelPastelJson as unknown as StyleRulePack,
  darkFantasyGrimJson as unknown as StyleRulePack,
  cozyIndieIsometricJson as unknown as StyleRulePack,
  tacticalShooterReadabilityJson as unknown as StyleRulePack,
];

export const CASE_PACKS: readonly DiagnosticCasePack[] = [
  caseMergedHairCollarJson as unknown as DiagnosticCasePack,
  caseNeonAccessoryHijackJson as unknown as DiagnosticCasePack,
  caseMuddyGreyscaleShadowJson as unknown as DiagnosticCasePack,
  caseSpriteBackgroundMeltJson as unknown as DiagnosticCasePack,
];

export const FACTION_PACKS: readonly FactionBiomePack[] = [
  factionCrimsonVsCobaltJson as unknown as FactionBiomePack,
  factionForestVsVoidJson as unknown as FactionBiomePack,
  factionSunEmpireVsFrostJson as unknown as FactionBiomePack,
  factionCvdSafeQuadJson as unknown as FactionBiomePack,
];

const stylePackMap = new Map<string, StyleRulePack>(STYLE_PACKS.map((p) => [p.id, p]));
const casePackMap = new Map<string, DiagnosticCasePack>(CASE_PACKS.map((p) => [p.id, p]));
const factionPackMap = new Map<string, FactionBiomePack>(FACTION_PACKS.map((p) => [p.id, p]));

export function getStylePackById(
  id: string,
  customPacks: readonly StyleRulePack[] = [],
): StyleRulePack | undefined {
  const custom = customPacks.find((p) => p.id === id);
  return custom ?? stylePackMap.get(id);
}

export function getCasePackById(
  id: string,
  customPacks: readonly DiagnosticCasePack[] = [],
): DiagnosticCasePack | undefined {
  const custom = customPacks.find((p) => p.id === id);
  return custom ?? casePackMap.get(id);
}

export function getFactionPackById(
  id: string,
  customPacks: readonly FactionBiomePack[] = [],
): FactionBiomePack | undefined {
  const custom = customPacks.find((p) => p.id === id);
  return custom ?? factionPackMap.get(id);
}

/** Resolve localized pack title and description (`zh` -> `zh-CN`, `ja` -> `ja`, `en` -> `en`). */
export function getLocalizedPackText(
  pack: {
    name: string;
    description: string;
    i18n?: Record<string, { name: string; description: string }>;
  },
  locale: StudioLocale,
): { name: string; description: string } {
  if (!pack.i18n) {
    return { name: pack.name, description: pack.description };
  }
  const keyOrder =
    locale === 'zh'
      ? ['zh-CN', 'zh', 'en']
      : locale === 'ja'
        ? ['ja', 'en']
        : ['en'];

  for (const key of keyOrder) {
    const entry = pack.i18n[key];
    if (entry) return entry;
  }
  return { name: pack.name, description: pack.description };
}

/**
 * Convert a `StyleRulePack`'s recommended `threeWayTint` preset into WebGL2
 * `ThreeWayLightingParams`.
 */
export function stylePackToThreeWayLighting(pack: StyleRulePack): ThreeWayLightingParams {
  const tint = pack.presets.threeWayTint;
  const sLab = oklchToOklab(tint.shadow.oklch.L, tint.shadow.oklch.C, tint.shadow.oklch.h);
  const mLab = oklchToOklab(tint.midtone.oklch.L, tint.midtone.oklch.C, tint.midtone.oklch.h);
  const hLab = oklchToOklab(tint.highlight.oklch.L, tint.highlight.oklch.C, tint.highlight.oklch.h);

  const sW = tint.shadow.weight ?? 0.5;
  const mW = tint.midtone.weight ?? 0.25;
  const hW = tint.highlight.weight ?? 0.5;

  return {
    shadowTint: { L: (sLab.L - 0.35) * 0.12 * sW, a: sLab.a * 0.45 * sW, b: sLab.b * 0.45 * sW },
    midTint: { L: (mLab.L - 0.55) * 0.08 * mW, a: mLab.a * 0.35 * mW, b: mLab.b * 0.35 * mW },
    highlightTint: { L: (hLab.L - 0.8) * 0.12 * hW, a: hLab.a * 0.45 * hW, b: hLab.b * 0.45 * hW },
    shadowHueShiftDeg: Math.min(28, pack.thresholds.shadowMinHueShiftDegPerL * 0.25),
    strength: tint.strength,
  };
}

/**
 * Convert a `@chromalint/rule-engine` Game Art `MoodKeyPreset` directly into
 * WebGL2 `ThreeWayLightingParams` + base global exposure/contrast/chroma deltas.
 */
export function moodKeyToRenderGrading(preset: MoodKeyPreset): {
  threeWay: ThreeWayLightingParams;
  globalDelta: { deltaL: number; deltaC: number; contrast: number };
} {
  return {
    threeWay: {
      shadowTint: {
        L: preset.shadowTint.dL,
        a: preset.shadowTint.da,
        b: preset.shadowTint.db,
      },
      midTint: {
        L: preset.midtoneTint.dL,
        a: preset.midtoneTint.da,
        b: preset.midtoneTint.db,
      },
      highlightTint: {
        L: preset.highlightTint.dL,
        a: preset.highlightTint.da,
        b: preset.highlightTint.db,
      },
      shadowHueShiftDeg: 0,
      strength: 1,
    },
    globalDelta: {
      deltaL: preset.exposure,
      deltaC: preset.chromaScale - 1,
      contrast: preset.contrast - 1,
    },
  };
}
