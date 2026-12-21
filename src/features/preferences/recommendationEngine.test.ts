import { describe, expect, it } from 'vitest';
import { loadProductionRestaurants } from '@/features/restaurants/data/restaurantRepository';
import type { Restaurant } from '@/features/restaurants/data/schema';
import {
  classifyEmptySearchReason,
  createDefaultSearchState,
  filterAndSortRestaurants,
} from '@/features/restaurants/domain/searchEngine';
import type { TravelEstimate } from '@/features/routing/types';
import { createDefaultUserPreferences } from './preferencesStorage';
import { computeRecommendations, scoreRestaurantForPersonalization } from './recommendationEngine';

function makeRoadEstimate(
  restaurantId: string,
  durationMinutes: number,
  distanceMeters = durationMinutes * 75,
): TravelEstimate {
  return {
    restaurantId,
    mode: 'walking',
    status: 'road_network',
    distanceMeters,
    exactDistanceMeters: distanceMeters,
    durationMinutes,
    durationSeconds: durationMinutes * 60,
    straightLineMeters: Math.max(10, distanceMeters - 20),
    basisLabel: '依道路路網計算',
  };
}

describe('Task 005 — Transparent Recommendation & Personal Preference Engine', () => {
  const { restaurants } = loadProductionRestaurants();

  it('strictly excludes closed stores from now-eating recommendations, prioritizes confirmed open over unverified fallback, and never pads past eligible count (Decisions #2 & #3)', () => {
    // Monday 01:15 Asia/Taipei: 財哥鹹酥雞 (18:00-02:00) is open_estimated; morning/daytime verified stores are closed_estimated;
    // unverified/conflict stores (e.g. 麥香堡, 豪緯) may only appear as explicitly marked secondary fallbacks when !openNowOnly.
    const lateNightNow = new Date('2026-11-30T01:15:00+08:00');
    const prefs = createDefaultUserPreferences();

    const result = computeRecommendations({
      allRestaurants: restaurants,
      searchState: createDefaultSearchState(),
      preferences: prefs,
      now: lateNightNow,
    });

    expect(result.items.length).toBeGreaterThanOrEqual(1);
    expect(result.items.length).toBeLessThanOrEqual(3);
    // First recommendation MUST be confirmed open (財哥鹹酥雞)
    expect(result.items[0]!.restaurant.id).toBe('ccu-xiaochi-caige');
    expect(result.items[0]!.isSecondaryHoursFallback).toBe(false);

    // ZERO closed stores ever included in recommendations
    for (const item of result.items) {
      expect(['open_estimated', 'closing_soon', 'unknown', 'conflict']).toContain(
        item.openingState,
      );
      if (item.openingState === 'unknown' || item.openingState === 'conflict') {
        expect(item.isSecondaryHoursFallback).toBe(true);
        expect(item.reasons.some((r) => r.kind === 'hours_unverified_fallback')).toBe(true);
      }
    }

    // With hard `openNowOnly: true`, ONLY confirmed open stores qualify (no secondary fallback, never pads to 3!)
    const strictOpenOnly = computeRecommendations({
      allRestaurants: restaurants,
      searchState: { ...createDefaultSearchState(), openNowOnly: true },
      preferences: prefs,
      now: lateNightNow,
    });
    expect(strictOpenOnly.items.map((i) => i.restaurant.id).sort()).toEqual([
      'ccu-dachi-qilixiang',
      'ccu-dachi-yang',
      'ccu-xiaochi-caige',
    ]);
    const withoutTea = computeRecommendations({
      allRestaurants: restaurants.filter((r) => r.id !== 'ccu-dachi-qilixiang'),
      searchState: { ...createDefaultSearchState(), openNowOnly: true },
      preferences: prefs,
      now: lateNightNow,
    });
    expect(withoutTea.items).toHaveLength(2);
    expect(withoutTea.items[1]!.restaurant.id).toBe('ccu-dachi-yang');
    expect(strictOpenOnly.items[0]!.restaurant.id).toBe('ccu-xiaochi-caige');
    expect(strictOpenOnly.items[0]!.isSecondaryHoursFallback).toBe(false);
  });

  it('never passes unknown price or unverified tags as hard constraints, and never fabricates budget/tag/rough-estimate reasons (Decisions #2 & #6)', () => {
    const lunchNow = new Date('2026-12-01T12:00:00+08:00');
    const prefs = {
      ...createDefaultUserPreferences(),
      preferredMaxBudget: 150,
      preferredCoreTags: ['feature:free_rice_refill'],
    };

    // 1. Hard budget filter on dataset with all-unknown in-store prices -> 0 recommendations (never pads!)
    const hardBudgetResult = computeRecommendations({
      allRestaurants: restaurants
        .filter((r) => !r.tags?.features?.includes('free_rice_refill'))
        .map((r) => ({ ...r, pricing: null, typicalMealPrice: null })),
      searchState: { ...createDefaultSearchState(), maxBudget: 150 },
      preferences: prefs,
      now: lunchNow,
    });
    expect(hardBudgetResult.items).toHaveLength(0);
    expect(hardBudgetResult.emptyReason?.kind).toBe('hard_filter_empty');

    // 2. Soft preference with unknown prices & rough fallback estimates -> NEVER claims budget_match, feature_match, or verified road time
    const roughEstimates: Record<string, TravelEstimate> = {};
    for (const r of restaurants) {
      roughEstimates[r.id] = {
        restaurantId: r.id,
        mode: 'walking',
        status: 'rough_estimate',
        distanceMeters: 400,
        exactDistanceMeters: 400,
        durationMinutes: 5,
        durationSeconds: 300,
        straightLineMeters: 320,
        basisLabel: '依直線粗略估算',
      };
    }

    const softResult = computeRecommendations({
      allRestaurants: restaurants
        .filter((r) => !r.tags?.features?.includes('free_rice_refill'))
        .map((r) => ({ ...r, pricing: null, typicalMealPrice: null })),
      searchState: createDefaultSearchState(),
      preferences: prefs,
      travelEstimatesById: roughEstimates,
      now: lunchNow,
    });
    expect(softResult.items.length).toBeGreaterThan(0);
    for (const item of softResult.items) {
      expect(item.reasons.some((r) => r.kind === 'budget_match')).toBe(false);
      expect(item.reasons.some((r) => r.kind === 'feature_match')).toBe(false);
      expect(item.reasons.some((r) => r.kind === 'travel_fast')).toBe(false);
    }

    // 3. When verified in-store price DOES exist on a store, budget_match IS honestly emitted
    const abao = restaurants.find((r) => r.id === 'ccu-zhongchi-abao')!;
    const verifiedPriceClone: Restaurant = {
      ...abao,
      pricing: {
        currency: 'TWD',
        minItemPrice: 40,
        typicalMealRange: {
          min: 70,
          max: 110,
          isEstimated: false,
          priceSource: 'field_menu_photo',
          basis: '實地拍攝門市菜單',
          updatedAt: '2026-12-02',
          verificationStatus: 'field_verified',
        },
      },
    };
    const scored = scoreRestaurantForPersonalization(
      verifiedPriceClone,
      prefs,
      makeRoadEstimate(abao.id, 4),
      lunchNow,
    );
    expect(scored.reasons.some((r) => r.kind === 'budget_match')).toBe(true);
    expect(scored.reasons.some((r) => r.kind === 'travel_fast')).toBe(true);
  });

  it('ranks favorites, preferred cuisines, and fast verified travel higher in both recommendations and personal_preference full-list sort', () => {
    const lunchNow = new Date('2026-12-01T12:00:00+08:00');
    const louisa = restaurants.find((r) => r.id === 'ccu-campus-louisa')!;
    const prefs = {
      ...createDefaultUserPreferences(),
      favorites: [louisa.id],
      preferredCuisines: ['cafe_dessert' as const],
      preferredMaxTravelMinutes: 10 as const,
    };

    const estimates: Record<string, TravelEstimate> = {};
    for (const r of restaurants) {
      estimates[r.id] = makeRoadEstimate(r.id, r.id === louisa.id ? 4 : 12);
    }

    const rec = computeRecommendations({
      allRestaurants: restaurants,
      searchState: createDefaultSearchState(),
      preferences: prefs,
      travelEstimatesById: estimates,
      now: lunchNow,
    });
    expect(rec.items[0]!.restaurant.id).toBe(louisa.id);
    expect(rec.items[0]!.reasons.some((r) => r.kind === 'favorite')).toBe(true);

    // Full-list personal_preference sort still shows ALL 35 stores (including closed ones) with Louisa ranked #1
    const scoreById: Record<string, number> = {};
    for (const r of restaurants) {
      scoreById[r.id] = scoreRestaurantForPersonalization(
        r,
        prefs,
        estimates[r.id],
        lunchNow,
      ).score;
    }
    const sorted = filterAndSortRestaurants(
      restaurants,
      { ...createDefaultSearchState(), sortBy: 'personal_preference' },
      lunchNow,
      estimates,
      { favoriteIds: prefs.favorites, preferenceScoreById: scoreById },
    );
    expect(sorted).toHaveLength(58);
    expect(sorted[0]!.id).toBe(louisa.id);

    // Favorites-only filter returns strictly the favorited store, and gives honest empty diagnostic when 0 favorites
    const favOnly = filterAndSortRestaurants(
      restaurants,
      { ...createDefaultSearchState(), favoritesOnly: true },
      lunchNow,
      estimates,
      { favoriteIds: prefs.favorites },
    );
    expect(favOnly.map((r) => r.id)).toEqual([louisa.id]);

    const emptyFavDiag = classifyEmptySearchReason(
      restaurants,
      { ...createDefaultSearchState(), favoritesOnly: true },
      lunchNow,
      [],
    );
    expect(emptyFavDiag.kind).toBe('favorites_empty');
    expect(emptyFavDiag.relaxPatch).toEqual({ favoritesOnly: false });
  });

  it('excludes unreachable/prohibited travel estimates from recommendations and supports deterministic batch rotation', () => {
    const lunchNow = new Date('2026-12-01T12:00:00+08:00');
    const prefs = createDefaultUserPreferences();
    const estimates: Record<string, TravelEstimate> = {};
    for (const r of restaurants) {
      estimates[r.id] = makeRoadEstimate(r.id, 6);
    }
    // Block one store as unreachable
    estimates['ccu-campus-louisa'] = {
      restaurantId: 'ccu-campus-louisa',
      mode: 'scooter',
      status: 'unreachable',
      distanceMeters: null,
      exactDistanceMeters: null,
      durationMinutes: null,
      durationSeconds: null,
      straightLineMeters: 400,
      basisLabel: '無合法路線',
    };

    const batch0 = computeRecommendations({
      allRestaurants: restaurants,
      searchState: createDefaultSearchState(),
      preferences: prefs,
      travelEstimatesById: estimates,
      now: lunchNow,
      batchOffset: 0,
    });
    const batch1 = computeRecommendations({
      allRestaurants: restaurants,
      searchState: createDefaultSearchState(),
      preferences: prefs,
      travelEstimatesById: estimates,
      now: lunchNow,
      batchOffset: 1,
    });

    expect(batch0.items.some((i) => i.restaurant.id === 'ccu-campus-louisa')).toBe(false);
    expect(batch1.items.some((i) => i.restaurant.id === 'ccu-campus-louisa')).toBe(false);
    if (batch0.hasMoreBatches) {
      expect(batch0.items.map((i) => i.restaurant.id)).not.toEqual(
        batch1.items.map((i) => i.restaurant.id),
      );
    }
  });
});

it('Task 006 filters real menus by meal ceiling and respects unknown opening hours', () => {
  const { restaurants: allRestaurants } = loadProductionRestaurants();
  const now = new Date('2026-12-21T12:00:00+08:00');
  const preferences = createDefaultUserPreferences();
  const searchState = createDefaultSearchState();
  const sorted = filterAndSortRestaurants(
    allRestaurants,
    { ...searchState, sortBy: 'price_asc', maxBudget: 110, strictBudget: true },
    now,
  );
  expect(sorted.map((r) => r.displayName)).toEqual([
    '果真現打真果汁（中正大學店）',
    '花圓巧芋',
    '七里香（中正神農店）',
    '鮮茶道',
    '百田中西式早午餐',
    '榕樹下古早味香菇肉羹麵',
    '蘭姐手工水餃',
    '南方快炒',
    '阿基鍋燒麵（中正大學店）',
    '123活力早餐屋',
    '鮮盛食堂',
    '傻師傅湯包（神農店）',
    '品味香快炒',
    '地中海美食',
    '晨間廚房',
    '路易莎咖啡',
    '嘉農小館',
    '神農美食坊',
    '麥香堡早午餐',
    '早安山丘',
    '楊家豆漿',
    '六妹的店（炒飯炒麵專賣）',
    '八方雲集',
    '早叄早午餐',
    '鹿初早午餐',
  ]);
  const rice = {
    ...searchState,
    selectedCoreTags: ['feature:free_rice_refill', 'feature:free_drink'],
    query: '誠石',
  };
  const dinner = new Date('2026-12-21T18:00:00+08:00');
  const result = computeRecommendations({
    allRestaurants,
    now: dinner,
    preferences,
    searchState: rice,
  });
  expect(result.items.map((x) => x.restaurant.displayName)).toEqual(['誠石火鍋']);
  expect(result.items[0]?.isSecondaryHoursFallback).toBe(false);
  for (const strictBudget of [true, false]) {
    const filters = { ...rice, strictBudget, maxBudget: 200 };
    const filtered = filterAndSortRestaurants(allRestaurants, filters, dinner);
    expect(filtered).toHaveLength(strictBudget ? 0 : 1);
    expect(
      computeRecommendations({
        allRestaurants,
        now: dinner,
        preferences,
        searchState: filters,
      }).items.map((item) => item.restaurant.id),
    ).toEqual(filtered.map((r) => r.id));
  }
  const unknown = allRestaurants.map((r) =>
    r.slug === 'honest-pot-ccu' ? { ...r, openingHours: null } : r,
  );
  expect(
    computeRecommendations({ allRestaurants: unknown, now, preferences, searchState: rice })
      .items[0]?.isSecondaryHoursFallback,
  ).toBe(true);
  expect(filterAndSortRestaurants(allRestaurants, { ...rice, openNowOnly: true }, now)).toEqual([]);
  expect(
    filterAndSortRestaurants(allRestaurants, { ...rice, strictBudget: true, maxBudget: 260 }, now),
  ).toEqual([]);
  expect(
    filterAndSortRestaurants(allRestaurants, { ...rice, strictBudget: true, maxBudget: 270 }, now),
  ).toHaveLength(1);
});
