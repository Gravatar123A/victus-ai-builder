import { en, type TranslationKey } from './en.js';

export type { TranslationKey } from './en.js';

/** Locales the UI ships. Adding one: copy `en.ts`, translate, register here + in `LOCALES`. */
export type LocaleId = 'en';

export interface LocaleOption {
  id: LocaleId;
  label: string;
}

export const DEFAULT_LOCALE: LocaleId = 'en';

export const LOCALES: LocaleOption[] = [{ id: 'en', label: 'English' }];

const DICTIONARIES: Record<LocaleId, Partial<Record<TranslationKey, string>>> = { en };

export function isLocale(value: unknown): value is LocaleId {
  return typeof value === 'string' && (LOCALES as { id: string }[]).some((l) => l.id === value);
}

/** Pick a supported locale from a stored preference then the browser language, else the default. */
export function resolveLocale(preference?: string | null, navigatorLanguage?: string | null): LocaleId {
  if (isLocale(preference)) {
    return preference;
  }
  const base = (navigatorLanguage ?? '').split('-')[0];
  if (isLocale(base)) {
    return base;
  }
  return DEFAULT_LOCALE;
}

/** Replace `{name}` placeholders with values; unknown placeholders are left untouched. */
export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

/** Translate a key, falling back to English and finally to the key itself. Never throws. */
export function translate(
  locale: LocaleId,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  const value = DICTIONARIES[locale]?.[key] ?? DICTIONARIES[DEFAULT_LOCALE][key] ?? key;
  return interpolate(value, vars);
}

export type TranslateFn = (key: TranslationKey, vars?: Record<string, string | number>) => string;

export function makeT(locale: LocaleId): TranslateFn {
  return (key, vars) => translate(locale, key, vars);
}
