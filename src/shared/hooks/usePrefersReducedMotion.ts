import { useMediaQuery } from './useMediaQuery';

/**
 * Reactively detects the user's OS/browser `prefers-reduced-motion: reduce` setting.
 * Used to disable non-essential slide transitions and skip transition-wait states cleanly.
 */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)');
}
