import { describe, expect, it, vi } from 'vitest';
import { CROP_KEYS, DISTRICT_KEYS, TASK_KEYS } from './taxonomy';
import { createTranslator, en, isMessageKey, kn } from './i18n';

describe('i18n dictionaries', () => {
  it('has a Kannada entry for every English key and no extras', () => {
    expect(Object.keys(kn).sort()).toEqual(Object.keys(en).sort());
  });

  it('has no empty Kannada strings', () => {
    for (const [key, value] of Object.entries(kn)) {
      expect(value.trim(), key).not.toBe('');
    }
  });

  it('keeps interpolation placeholders identical across locales', () => {
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(kn[key]), key).toEqual(placeholders(en[key]));
    }
  });

  it('has labels for every taxonomy key', () => {
    for (const key of CROP_KEYS) expect(isMessageKey(`crop.${key}`)).toBe(true);
    for (const key of TASK_KEYS) expect(isMessageKey(`task.${key}`)).toBe(true);
    for (const key of DISTRICT_KEYS) expect(isMessageKey(`district.${key}`)).toBe(true);
  });
});

describe('createTranslator', () => {
  it('returns Kannada text for kn-IN', () => {
    expect(createTranslator('kn-IN')('crop.coffee')).toBe('ಕಾಫಿ');
  });

  it('returns English text for en-IN', () => {
    expect(createTranslator('en-IN')('crop.coffee')).toBe('Coffee');
  });

  it('interpolates parameters', () => {
    const t = createTranslator('en-IN');
    expect(t('validation.radius.range', { min: 1, max: 100 })).toBe(
      'Search radius must be between 1 and 100 km.',
    );
  });

  it('falls back to English and reports a missing Kannada key', () => {
    const onMissing = vi.fn();
    const original = kn['crop.coffee'];
    // Simulate a missing translation without changing the typed dictionary shape.
    (kn as Record<string, string>)['crop.coffee'] = '';
    try {
      const text = createTranslator('kn-IN', { onMissing })('crop.coffee');
      expect(text).toBe('Coffee');
      expect(onMissing).toHaveBeenCalledWith('crop.coffee', 'kn-IN');
    } finally {
      (kn as Record<string, string>)['crop.coffee'] = original;
    }
  });
});
