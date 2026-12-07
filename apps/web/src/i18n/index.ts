import { useStudioStore } from '@/store/studioStore';
import type { StudioLocale } from '@/lib/byo-ai';
import { TRANSLATIONS, type StudioTranslations } from './translations';

export type { StudioTranslations };

export function detectBrowserLocale(): StudioLocale {
  if (typeof navigator === 'undefined') return 'en';
  const lang = (navigator.language || '').toLowerCase();
  if (lang.startsWith('zh')) return 'zh';
  if (lang.startsWith('ja')) return 'ja';
  return 'en';
}

export function getTranslations(locale: StudioLocale): StudioTranslations {
  return TRANSLATIONS[locale] ?? TRANSLATIONS.en;
}

export function useI18n(): {
  locale: StudioLocale;
  setLocale: (locale: StudioLocale) => void;
  t: StudioTranslations;
} {
  const locale = useStudioStore((s) => s.locale);
  const setLocale = useStudioStore((s) => s.setLocale);
  return {
    locale,
    setLocale,
    t: TRANSLATIONS[locale] ?? TRANSLATIONS.en,
  };
}
