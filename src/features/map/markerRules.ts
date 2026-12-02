import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';

export type MarkerDisplayTier = 'icon' | 'compact' | 'detailed';

/**
 * Explicit zoom thresholds governing native WebGL teardrop pin + right-side label density & legibility.
 * - zoom < 14.6: Teardrop location pin only (prevents overlap when zoomed out)
 * - 14.6 <= zoom < 15.4: Teardrop pin + right-side compact restaurant name (colliding labels auto-hide while pin stays visible)
 * - zoom >= 15.4: Teardrop pin + right-side restaurant name + optional smaller price line (omitted when price unknown)
 */
export const MARKER_ZOOM_THRESHOLDS = {
  COMPACT_NAME_MIN_ZOOM: 14.6,
  DETAILED_MIN_ZOOM: 15.4,
} as const;

export function getMarkerDisplayTier(zoom: number): MarkerDisplayTier {
  if (zoom >= MARKER_ZOOM_THRESHOLDS.DETAILED_MIN_ZOOM) {
    return 'detailed';
  }
  if (zoom >= MARKER_ZOOM_THRESHOLDS.COMPACT_NAME_MIN_ZOOM) {
    return 'compact';
  }
  return 'icon';
}

/**
 * Truncates overly long restaurant names gracefully for right-side map labels so they stay crisp and legible.
 */
export function formatMapRestaurantName(rawName: string, maxChars: number): string {
  const trimmed = rawName.trim();
  const chars = Array.from(trimmed);
  if (chars.length <= maxChars) return trimmed;
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

export interface ParsedPinSpriteId {
  theme: ResolvedTheme;
  selected: boolean;
}

const PIN_SPRITE_PREFIX = 'ccu-pin:';

export function buildPinSpriteId(theme: ResolvedTheme, selected: boolean): string {
  return `${PIN_SPRITE_PREFIX}${theme}:${selected ? 'sel' : 'def'}`;
}

export function parsePinSpriteId(id: string): ParsedPinSpriteId | null {
  if (!id.startsWith(PIN_SPRITE_PREFIX)) return null;
  const parts = id.slice(PIN_SPRITE_PREFIX.length).split(':');
  if (parts.length !== 2) return null;

  const [theme, state] = parts;
  if (theme !== 'light' && theme !== 'dark') return null;
  if (state !== 'def' && state !== 'sel') return null;

  return { theme, selected: state === 'sel' };
}
