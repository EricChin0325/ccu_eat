import { useEffect, useState } from 'react';

export type ResolvedTheme = 'light' | 'dark';
export type ThemePreference = 'system' | 'light' | 'dark';

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

function getInitialSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia(DARK_MEDIA_QUERY).matches ? 'dark' : 'light';
}

/**
 * Automatically follows OS/browser light & dark mode via prefers-color-scheme,
 * with optional explicit user override (`light` / `dark`) stored in local preferences.
 * Syncs `data-theme` (and `data-theme-override` when overridden) on `<html>`.
 */
export function useSystemTheme(themeOverride: ThemePreference = 'system'): ResolvedTheme {
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(getInitialSystemTheme);
  const resolvedTheme: ResolvedTheme = themeOverride === 'system' ? systemTheme : themeOverride;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mediaQuery = window.matchMedia(DARK_MEDIA_QUERY);
    setSystemTheme(mediaQuery.matches ? 'dark' : 'light');

    const handleChange = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'light');
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = resolvedTheme;
    if (themeOverride === 'system') {
      delete document.documentElement.dataset.themeOverride;
    } else {
      document.documentElement.dataset.themeOverride = themeOverride;
    }
  }, [resolvedTheme, themeOverride]);

  return resolvedTheme;
}
