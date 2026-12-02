import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';

export type MarkerDisplayTier = 'icon' | 'compact' | 'detailed';

/**
 * Explicit zoom thresholds governing native WebGL restaurant marker density & legibility.
 * - zoom < 14.6: Simplified circular restaurant icon only (prevents overlap when zoomed out)
 * - 14.6 <= zoom < 15.4: Single-line compact restaurant name (colliding neighbors fall back to icon)
 * - zoom >= 15.4: Two-line detailed marker (restaurant name primary + smaller price secondary; colliding neighbors fall back to icon)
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
 * Truncates overly long restaurant names gracefully for map pills so labels stay crisp and balanced.
 */
export function formatMapRestaurantName(rawName: string, maxChars: number): string {
  const trimmed = rawName.trim();
  const chars = Array.from(trimmed);
  if (chars.length <= maxChars) return trimmed;
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

export interface ParsedMarkerSpriteId {
  tier: MarkerDisplayTier;
  theme: ResolvedTheme;
  selected: boolean;
  restaurantId: string | null;
}

const SPRITE_PREFIX = 'ccu-m:';

export function buildSharedIconSpriteId(theme: ResolvedTheme, selected: boolean): string {
  return `${SPRITE_PREFIX}icon:${theme}:${selected ? 'sel' : 'def'}`;
}

export function buildRestaurantLabelSpriteId(
  tier: 'compact' | 'detailed',
  theme: ResolvedTheme,
  selected: boolean,
  restaurantId: string,
): string {
  return `${SPRITE_PREFIX}${tier}:${theme}:${selected ? 'sel' : 'def'}:${restaurantId}`;
}

export function parseMarkerSpriteId(id: string): ParsedMarkerSpriteId | null {
  if (!id.startsWith(SPRITE_PREFIX)) return null;
  const body = id.slice(SPRITE_PREFIX.length);
  const parts = body.split(':');
  const tier = parts[0];
  const theme = parts[1];
  const state = parts[2];

  if (tier !== 'icon' && tier !== 'compact' && tier !== 'detailed') return null;
  if (theme !== 'light' && theme !== 'dark') return null;
  if (state !== 'def' && state !== 'sel') return null;

  if (tier === 'icon') {
    return { tier, theme, selected: state === 'sel', restaurantId: null };
  }

  const restaurantId = parts.slice(3).join(':');
  if (!restaurantId) return null;
  return { tier, theme, selected: state === 'sel', restaurantId };
}
