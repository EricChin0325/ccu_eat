import { describe, expect, it } from 'vitest';
import {
  MARKER_ZOOM_THRESHOLDS,
  buildPinSpriteId,
  formatMapRestaurantName,
  getMarkerDisplayTier,
  parsePinSpriteId,
} from './markerRules';

describe('markerRules (zoom-adaptive pin + right-side label markers)', () => {
  it('selects icon, compact, and detailed tiers strictly according to zoom thresholds', () => {
    expect(getMarkerDisplayTier(13.5)).toBe('icon');
    expect(getMarkerDisplayTier(MARKER_ZOOM_THRESHOLDS.COMPACT_NAME_MIN_ZOOM - 0.01)).toBe('icon');
    expect(getMarkerDisplayTier(MARKER_ZOOM_THRESHOLDS.COMPACT_NAME_MIN_ZOOM)).toBe('compact');
    expect(getMarkerDisplayTier(15.0)).toBe('compact');
    expect(getMarkerDisplayTier(MARKER_ZOOM_THRESHOLDS.DETAILED_MIN_ZOOM - 0.01)).toBe('compact');
    expect(getMarkerDisplayTier(MARKER_ZOOM_THRESHOLDS.DETAILED_MIN_ZOOM)).toBe('detailed');
    expect(getMarkerDisplayTier(16.5)).toBe('detailed');
  });

  it('formats and truncates long restaurant names cleanly including CJK/English, full-width parentheses, and special symbols', () => {
    expect(formatMapRestaurantName('阿宏雞肉飯', 10)).toBe('阿宏雞肉飯');
    expect(formatMapRestaurantName('  超長名稱中正大學周邊特色料理專賣店  ', 8)).toBe(
      '超長名稱中正大…',
    );
    expect(formatMapRestaurantName('A-bao 阿寶早午餐', 14)).toBe('A-bao 阿寶早午餐');
    expect(formatMapRestaurantName('8鍋臭臭鍋', 10)).toBe('8鍋臭臭鍋');
    expect(formatMapRestaurantName('123活力早餐屋', 10)).toBe('123活力早餐屋');
    expect(formatMapRestaurantName('丼飽處 × 味自慢', 14)).toBe('丼飽處 × 味自慢');
    expect(formatMapRestaurantName('三米藍（Samira）', 14)).toBe('三米藍（Samira）');
    expect(formatMapRestaurantName('A-bao (CCU)', 14)).toBe('A-bao (CCU)');
  });

  it('encodes and decodes shared teardrop pin sprite IDs reliably', () => {
    const darkSelected = buildPinSpriteId('dark', true);
    expect(parsePinSpriteId(darkSelected)).toEqual({
      theme: 'dark',
      selected: true,
    });

    const lightDefault = buildPinSpriteId('light', false);
    expect(parsePinSpriteId(lightDefault)).toEqual({
      theme: 'light',
      selected: false,
    });

    expect(parsePinSpriteId('unrelated-sprite')).toBeNull();
    expect(parsePinSpriteId('ccu-pin:blue:def')).toBeNull();
    expect(parsePinSpriteId('ccu-pin:light:hover')).toBeNull();
  });
});
