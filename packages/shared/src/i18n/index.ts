import { FALLBACK_LOCALE, type Locale } from '../enums';
import { en, type MessageKey } from './en';
import { kn } from './kn';

export type { MessageKey } from './en';
export { en } from './en';
export { kn } from './kn';

export type MessageParams = Record<string, string | number>;
export type Translator = (key: MessageKey, params?: MessageParams) => string;

export interface TranslatorOptions {
  onMissing?: (key: string, locale: Locale) => void;
}

const dictionaries: Record<Locale, Partial<Record<MessageKey, string>>> = {
  'kn-IN': kn,
  'en-IN': en,
};

function interpolate(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

export function createTranslator(locale: Locale, options: TranslatorOptions = {}): Translator {
  return (key, params) => {
    const primary = dictionaries[locale][key];
    if (primary !== undefined && primary !== '') return interpolate(primary, params);

    options.onMissing?.(key, locale);
    const fallback = dictionaries[FALLBACK_LOCALE][key];
    return fallback !== undefined ? interpolate(fallback, params) : key;
  };
}

export function isMessageKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(en, key);
}
