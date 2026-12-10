import { useApp } from '../state/app';
import type { LocaleId, TranslateFn } from './index';

/**
 * Convenience hook returning the active translator. Thin wrapper over the app context so components
 * import one thing (`useT`) instead of reaching for the whole app state.
 */
export function useT(): TranslateFn {
  return useApp().t;
}

export function useLocale(): { locale: LocaleId; setLocale: (locale: LocaleId) => void } {
  const { locale, setLocale } = useApp();
  return { locale, setLocale };
}
