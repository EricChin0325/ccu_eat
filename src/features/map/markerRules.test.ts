import { describe, expect, it } from 'vitest';
import {
  MARKER_ZOOM_THRESHOLDS,
  buildRestaurantLabelSpriteId,
  buildSharedIconSpriteId,
  formatMapRestaurantName,
  getMarkerDisplayTier,
  parseMarkerSpriteId,
} from './markerRules';

describe('markerRules (zoom-adaptive restaurant markers)', () => {
  it('selects icon, compact, and detailed tiers strictly according to zoom thresholds', () => {
    expect(getMarkerDisplayTier(13.5)).toBe('icon');
    expect(getMarkerDisplayTier(MARKER_ZOOM_THRESHOLDS.COMPACT_NAME_MIN_ZOOM - 0.01)).toBe('icon');
    expect(getMarkerDisplayTier(MARKER_ZOOM_THRESHOLDS.COMPACT_NAME_MIN_ZOOM)).toBe('compact');
    expect(getMarkerDisplayTier(15.0)).toBe('compact');
    expect(getMarkerDisplayTier(MARKER_ZOOM_THRESHOLDS.DETAILED_MIN_ZOOM - 0.01)).toBe('compact');
    expect(getMarkerDisplayTier(MARKER_ZOOM_THRESHOLDS.DETAILED_MIN_ZOOM)).toBe('detailed');
    expect(getMarkerDisplayTier(16.5)).toBe('detailed');
  });

  it('formats and truncates long restaurant names cleanly', () => {
    expect(formatMapRestaurantName('阿宏雞肉飯', 10)).toBe('阿宏雞肉飯');
    expect(formatMapRestaurantName('  超長名稱中正大學周邊特色料理專賣店  ', 8)).toBe(
      '超長名稱中正大…',
    );
  });

  it('encodes and decodes marker sprite IDs reliably', () => {
    const iconId = buildSharedIconSpriteId('dark', true);
    expect(parseMarkerSpriteId(iconId)).toEqual({
      tier: 'icon',
      theme: 'dark',
      selected: true,
      restaurantId: null,
    });

    const detailedId = buildRestaurantLabelSpriteId('detailed', 'light', false, 'mock-ccu-001');
    expect(parseMarkerSpriteId(detailedId)).toEqual({
      tier: 'detailed',
      theme: 'light',
      selected: false,
      restaurantId: 'mock-ccu-001',
    });

    expect(parseMarkerSpriteId('unrelated-sprite')).toBeNull();
    expect(parseMarkerSpriteId('ccu-m:unknown:light:def:id')).toBeNull();
  });
});
