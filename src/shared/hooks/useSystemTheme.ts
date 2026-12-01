import { useEffect, useState } from 'react';

export type ResolvedTheme = 'light' | 'dark';

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

function getInitialTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia(DARK_MEDIA_QUERY).matches ? 'dark' : 'light';
}

/**
 * Automatically follows OS/browser light & dark mode via prefers-color-scheme.
 * Syncs `data-theme` on <html> so non-CSS consumers (e.g. MapLibre style switcher, tests) stay aligned.
 */
export function useSystemTheme(): ResolvedTheme {
  const [theme, setTheme] = useState<ResolvedTheme>(getInitialTheme);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mediaQuery = window.matchMedia(DARK_MEDIA_QUERY);
    const updateTheme = (matches: boolean) => {
      const nextTheme: ResolvedTheme = matches ? 'dark' : 'light';
      setTheme(nextTheme);
      document.documentElement.dataset.theme = nextTheme;
    };

    updateTheme(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      updateTheme(event.matches);
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, []);

  return theme;
}
