import { describe, expect, it } from 'vitest';
import { TRANSLATIONS } from './translations';

function flattenKeys(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      out[path] = v;
    } else if (v && typeof v === 'object') {
      Object.assign(out, flattenKeys(v as Record<string, unknown>, path));
    }
  }
  return out;
}

describe('Studio i18n translations (en / zh / ja)', () => {
  const enFlat = flattenKeys(TRANSLATIONS.en as unknown as Record<string, unknown>);
  const zhFlat = flattenKeys(TRANSLATIONS.zh as unknown as Record<string, unknown>);
  const jaFlat = flattenKeys(TRANSLATIONS.ja as unknown as Record<string, unknown>);

  it('maintains 100% key parity across en, zh, and ja with zero empty values', () => {
    const enKeys = Object.keys(enFlat).sort();
    expect(Object.keys(zhFlat).sort()).toEqual(enKeys);
    expect(Object.keys(jaFlat).sort()).toEqual(enKeys);

    for (const key of enKeys) {
      expect(enFlat[key].trim().length, `en.${key}`).toBeGreaterThan(0);
      expect(zhFlat[key].trim().length, `zh.${key}`).toBeGreaterThan(0);
      expect(jaFlat[key].trim().length, `ja.${key}`).toBeGreaterThan(0);
    }
  });
});
