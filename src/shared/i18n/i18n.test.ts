import { describe, expect, it } from 'vitest';
import { loadProductionRestaurants } from '@/features/restaurants/data/restaurantRepository';
import {
  createDefaultSearchState,
  filterAndSortRestaurants,
} from '@/features/restaurants/domain/searchEngine';
import {
  createDefaultUserPreferences,
  isDefaultUserPreferences,
  sanitizeUserPreferences,
} from '@/features/preferences/preferencesStorage';
import { detectBrowserLocale, resolveLocale } from './language';
import {
  RESTAURANT_EN_META,
  formatLocalizedAddress,
  formatLocalizedHoursSummary,
  getLocalizedRestaurantName,
  translateMenuItemName,
} from './restaurantLocale';

describe('i18n system language detection', () => {
  it('resolves Chinese browser preferences to zh-TW', () => {
    expect(detectBrowserLocale(['zh-TW', 'en-US'])).toBe('zh-TW');
    expect(detectBrowserLocale(['zh-Hant-TW'])).toBe('zh-TW');
    expect(detectBrowserLocale(['zh-HK', 'en'])).toBe('zh-TW');
    expect(detectBrowserLocale(['zh-CN'])).toBe('zh-TW');
    expect(detectBrowserLocale(['zh'])).toBe('zh-TW');
  });

  it('resolves English and non-Chinese international student languages to en', () => {
    expect(detectBrowserLocale(['en-US'])).toBe('en');
    expect(detectBrowserLocale(['en-GB', 'zh-TW'])).toBe('en');
    expect(detectBrowserLocale(['vi-VN'])).toBe('en');
    expect(detectBrowserLocale(['id-ID', 'en-US'])).toBe('en');
    expect(detectBrowserLocale(['ja-JP'])).toBe('en');
    expect(detectBrowserLocale(['ko-KR'])).toBe('en');
    expect(detectBrowserLocale(['th-TH'])).toBe('en');
    expect(detectBrowserLocale(['fr-FR'])).toBe('en');
  });

  it('falls back safely to zh-TW when navigator languages are empty', () => {
    expect(detectBrowserLocale([])).toBe('zh-TW');
  });

  it('respects explicit user override over system locale', () => {
    expect(resolveLocale('system', 'en')).toBe('en');
    expect(resolveLocale('system', 'zh-TW')).toBe('zh-TW');
    expect(resolveLocale('en', 'zh-TW')).toBe('en');
    expect(resolveLocale('zh-TW', 'en')).toBe('zh-TW');
  });
});

describe('i18n restaurant coverage & bilingual search', () => {
  const dataset = loadProductionRestaurants();

  it('provides curated English metadata for every single formal restaurant in data/restaurants.json', () => {
    const missing = dataset.restaurants.filter((r) => {
      const meta = RESTAURANT_EN_META[r.id];
      return !meta || !meta.name.trim() || !meta.mapPrimary.trim();
    });
    expect(missing.map((r) => `${r.id} (${r.name})`)).toEqual([]);
    expect(dataset.restaurants.length).toBeGreaterThanOrEqual(58);
  });

  it('returns clear English names for international students while preserving Chinese names in zh-TW', () => {
    const sample = dataset.restaurants.find((r) => r.name.includes('八方雲集'));
    expect(sample).toBeDefined();
    expect(getLocalizedRestaurantName(sample!, 'zh-TW')).toContain('八方雲集');
    expect(getLocalizedRestaurantName(sample!, 'en')).toMatch(/Bafang|Dumpling/i);
  });

  it('supports English keyword search for dishes, zones, and dietary tags', () => {
    const search = (query: string) =>
      filterAndSortRestaurants(dataset.restaurants, {
        ...createDefaultSearchState(),
        query,
      });

    expect(search('beef noodle').length).toBeGreaterThanOrEqual(1);
    expect(search('hot pot').length).toBeGreaterThanOrEqual(1);
    expect(search('dachi').length).toBeGreaterThanOrEqual(5);
    expect(search('dumpling').length).toBeGreaterThanOrEqual(1);
    expect(search('mexican').length).toBeGreaterThanOrEqual(1);
    expect(search('coffee').length).toBeGreaterThanOrEqual(2);
  });
});

describe('i18n address, hours, menu dish, and preferences compatibility', () => {
  it('formats Minxiong / CCU Chinese addresses cleanly into English', () => {
    expect(formatLocalizedAddress('嘉義縣民雄鄉神農路119號', 'en')).toBe(
      'No. 119, Shennong Rd., Minxiong, Chiayi',
    );
    expect(formatLocalizedAddress('嘉義縣民雄鄉裕農路186號', 'en')).toBe(
      'No. 186, Yunong Rd., Minxiong, Chiayi',
    );
    expect(formatLocalizedAddress('嘉義縣民雄鄉神農一街11號', 'en')).toBe(
      'No. 11, Shennong 1st St., Minxiong, Chiayi',
    );
    expect(formatLocalizedAddress('嘉義縣民雄鄉神農路119號', 'zh-TW')).toBe(
      '嘉義縣民雄鄉神農路119號',
    );
  });

  it('translates Chinese opening hours summaries cleanly into English', () => {
    const en = formatLocalizedHoursSummary('週一至週五 11:30–14:00、17:30–20:00，售完早收', 'en');
    expect(en).toContain('Mon–Fri');
    expect(en).toContain('11:30–14:00');
    expect(en).toContain('closes early if sold out');
  });

  it('translates Taiwanese menu dishes while retaining original Chinese subtitle for ordering', () => {
    const dish = translateMenuItemName('招牌鍋貼（10 顆）', 'en');
    expect(dish.primary).toBe('Signature Pork Potstickers (10 pcs)');
    expect(dish.subtitleZh).toBe('招牌鍋貼（10 顆）');

    const generic = translateMenuItemName('泰式打拋豬炒飯', 'en');
    expect(generic.primary).toContain('Thai Basil Pork');
    expect(generic.primary).toContain('Fried Rice');
    expect(generic.subtitleZh).toBe('泰式打拋豬炒飯');

    const zh = translateMenuItemName('招牌鍋貼（10 顆）', 'zh-TW');
    expect(zh.primary).toBe('招牌鍋貼（10 顆）');
    expect(zh.subtitleZh).toBeNull();
  });

  it('remains backward-compatible with legacy preferences lacking languageOverride', () => {
    const legacy = {
      version: 1,
      favorites: ['rest-chiviens-mexican-grill'],
      preferredTravelMode: 'walking',
      preferredScooterParkingId: 'auto_nearest_reference',
      preferredCuisines: [],
      preferredCoreTags: [],
      preferredMaxBudget: null,
      preferredMaxTravelMinutes: null,
      themeOverride: 'system',
    };
    const parsed = sanitizeUserPreferences(legacy);
    expect(parsed.languageOverride).toBe('system');
    expect(parsed.favorites).toEqual(['rest-chiviens-mexican-grill']);

    const defaults = createDefaultUserPreferences();
    expect(isDefaultUserPreferences(defaults)).toBe(true);
    expect(isDefaultUserPreferences({ ...defaults, languageOverride: 'en' })).toBe(false);
  });
});
