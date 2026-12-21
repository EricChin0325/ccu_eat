import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { LanguagePreference, ResolvedLocale } from './types';

export type { LanguagePreference, ResolvedLocale } from './types';

const DOC_TITLES: Record<ResolvedLocale, string> = {
  'zh-TW': '中正吃什麼？｜CCU Eats 中正大學周邊美食探索',
  en: 'CCU Eats — Campus Food Guide | National Chung Cheng University',
};

/**
 * Pure detector mapping browser / OS preferred language lists to CCU Eats' supported locales.
 * - Any Chinese locale (`zh`, `zh-TW`, `zh-Hant`, `zh-HK`, `zh-CN`, etc.) resolves to `'zh-TW'`.
 * - Explicit English (`en*`) or any non-Chinese language (e.g. international students using `ja`, `ko`, `vi`, `id`, `fr`)
 *   resolves to `'en'` so non-Chinese readers immediately get an English interface.
 * - When no language hints are available (SSR / isolated Node tests), falls back to `'zh-TW'`.
 */
export function detectBrowserLocale(
  languages?: readonly string[],
  fallbackLanguage?: string,
): ResolvedLocale {
  const candidates: string[] = [];
  if (languages && languages.length > 0) {
    for (const lang of languages) {
      if (typeof lang === 'string' && lang.trim()) {
        candidates.push(lang.trim().toLowerCase());
      }
    }
  }
  if (typeof fallbackLanguage === 'string' && fallbackLanguage.trim()) {
    const normalized = fallbackLanguage.trim().toLowerCase();
    if (!candidates.includes(normalized)) {
      candidates.push(normalized);
    }
  }
  if (candidates.length === 0) {
    return 'zh-TW';
  }

  for (const tag of candidates) {
    if (tag === 'zh' || tag.startsWith('zh-')) {
      return 'zh-TW';
    }
    if (tag === 'en' || tag.startsWith('en-')) {
      return 'en';
    }
  }

  // Non-Chinese international student system language (e.g. vi, id, ja, ko, th, de, fr)
  return 'en';
}

export function getInitialSystemLocale(): ResolvedLocale {
  if (typeof navigator === 'undefined') {
    return 'zh-TW';
  }
  return detectBrowserLocale(navigator.languages, navigator.language);
}

export function resolveLocale(
  override: LanguagePreference,
  systemLocale: ResolvedLocale,
): ResolvedLocale {
  return override === 'system' ? systemLocale : override;
}

/**
 * Follows OS/browser language preferences (`navigator.languages` + `languagechange` event)
 * with optional explicit user override (`zh-TW` / `en`) stored in local preferences.
 * Syncs `<html lang>`, `data-locale`, `data-language-override`, and `document.title`.
 */
export function useSystemLanguage(languageOverride: LanguagePreference = 'system'): ResolvedLocale {
  const [systemLocale, setSystemLocale] = useState<ResolvedLocale>(getInitialSystemLocale);
  const resolvedLocale = resolveLocale(languageOverride, systemLocale);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setSystemLocale(getInitialSystemLocale());

    const handleLanguageChange = () => {
      setSystemLocale(getInitialSystemLocale());
    };
    window.addEventListener('languagechange', handleLanguageChange);
    return () => {
      window.removeEventListener('languagechange', handleLanguageChange);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = resolvedLocale === 'en' ? 'en' : 'zh-Hant-TW';
    document.documentElement.dataset.locale = resolvedLocale;
    if (languageOverride === 'system') {
      delete document.documentElement.dataset.languageOverride;
    } else {
      document.documentElement.dataset.languageOverride = languageOverride;
    }
    document.title = DOC_TITLES[resolvedLocale];
  }, [languageOverride, resolvedLocale]);

  return resolvedLocale;
}

const LocaleContext = createContext<ResolvedLocale>('zh-TW');

export function LocaleProvider({
  locale,
  children,
}: {
  locale: ResolvedLocale;
  children: ReactNode;
}) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): ResolvedLocale {
  return useContext(LocaleContext);
}
