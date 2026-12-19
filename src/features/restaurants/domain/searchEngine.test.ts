import { describe, expect, it } from 'vitest';
import { loadProductionRestaurants } from '../data/restaurantRepository';
import type { Restaurant } from '../data/schema';
import type { CuisineSubcategoryId } from '../data/cuisineTaxonomy';
import { CORE_NON_CUISINE_TAGS } from '../data/tagDictionary';
import { FREE_REFILL_TAGS, OTHER_FEATURE_TAGS } from '@/features/search/featureGroups';
import {
  BUDGET_SLIDER_MAX,
  BUDGET_SLIDER_MIN,
  BUDGET_SLIDER_STEP,
  classifyEmptySearchReason,
  computeAvailableCuisineTaxonomy,
  countActiveFilterConditions,
  createDefaultSearchState,
  filterAndSortRestaurants,
  formatBudgetDisplayLabel,
  formatBudgetShortLabel,
  hasConfirmedCoreFeature,
  isRestaurantCurrentlyOpen,
  matchesRestaurantTextQuery,
  normalizeBudgetLimit,
  normalizeSearchText,
  toggleCoreTagInState,
  toggleCuisineParentInState,
  toggleCuisineSubcategoryInState,
  type RestaurantSearchState,
} from './searchEngine';

const PRODUCTION_RESTAURANTS = loadProductionRestaurants().restaurants;

function makeFixtureRestaurant(
  overrides: Partial<Restaurant> & { id: string; name: string },
): Restaurant {
  const base = structuredClone(PRODUCTION_RESTAURANTS[0]!);
  return {
    ...base,
    ...overrides,
    slug: overrides.slug ?? overrides.id,
    displayName: overrides.displayName ?? overrides.name,
    aliases: overrides.aliases ?? [],
    tags: overrides.tags ?? {
      cuisines: ['rice'],
      cuisineSubcategories: [],
      flavors: [],
      occasions: [],
      features: [],
      tagMeta: {},
    },
    cuisineTypes: overrides.cuisineTypes ?? overrides.tags?.cuisines ?? ['rice'],
    pricing: overrides.pricing ?? null,
    typicalMealPrice: overrides.typicalMealPrice ?? null,
    servesLateNight: overrides.servesLateNight ?? false,
    groupDiningSuitable: overrides.groupDiningSuitable ?? null,
    groupDining: overrides.groupDining ?? { status: 'unknown', hint: null, source: null },
  };
}

describe('searchEngine — Task 003 pure domain rules', () => {
  describe('Text search normalization, verified-only tokens & multi-term AND', () => {
    it('normalizes NFKC fullwidth/halfwidth, uppercase/lowercase, spaces, and punctuation', () => {
      expect(normalizeSearchText('Ａ－ＢＡＯ　阿寶（民雄）')).toBe('a bao 阿寶 民雄');
      const abao = PRODUCTION_RESTAURANTS.find((r) => r.id === 'ccu-zhongchi-abao')!;
      expect(matchesRestaurantTextQuery(abao, 'a-bao')).toBe(true);
      expect(matchesRestaurantTextQuery(abao, 'ＡＢＡＯ')).toBe(true);
      expect(matchesRestaurantTextQuery(abao, '阿寶')).toBe(true);
      expect(matchesRestaurantTextQuery(abao, '早餐')).toBe(true);
      // Multi-term AND
      expect(matchesRestaurantTextQuery(abao, '阿寶 早餐')).toBe(true);
      expect(matchesRestaurantTextQuery(abao, '阿寶 牛肉麵')).toBe(false);
    });

    it('matches official name, displayName, aliases, confirmed cuisine/feature synonyms, and NEVER matches unverified menu items', () => {
      const store = makeFixtureRestaurant({
        id: 'fixture-menu-guard',
        name: '測試小館（中正店）',
        displayName: '測試小館',
        aliases: ['中正私房館'],
        tags: {
          cuisines: ['rice'],
          cuisineSubcategories: ['rice.fried_rice'],
          flavors: [],
          occasions: [],
          features: ['free_rice_refill'],
          tagMeta: {},
        },
        menu: {
          items: [
            {
              id: 'fx-item-1',
              name: '限定隱藏松露和牛丼',
              category: '主餐',
              price: null,
              priceSource: null,
              verificationStatus: 'unverified',
              isSignature: false,
              isRecommended: false,
              options: [],
            },
          ],
          menuPhotos: [],
        },
      });

      expect(matchesRestaurantTextQuery(store, '中正私房館')).toBe(true);
      expect(matchesRestaurantTextQuery(store, '炒飯')).toBe(true);
      expect(matchesRestaurantTextQuery(store, '免費續飯')).toBe(true);
      // Must NOT match unverified menu highlight names!
      expect(matchesRestaurantTextQuery(store, '松露和牛')).toBe(false);
      // Must NOT match tags the store does NOT have
      expect(matchesRestaurantTextQuery(store, '免費續麵')).toBe(false);
    });
  });

  describe('Hierarchical cuisine filtering & empty subcategory hiding', () => {
    const friedRiceWithFreeRice = makeFixtureRestaurant({
      id: 'fx-fried-rice',
      name: '大吃炒飯店',
      tags: {
        cuisines: ['rice'],
        cuisineSubcategories: ['rice.fried_rice'],
        flavors: [],
        occasions: [],
        features: ['free_rice_refill'],
        tagMeta: {},
      },
    });
    const plainRiceNoSub = makeFixtureRestaurant({
      id: 'fx-plain-rice',
      name: '只有大類的飯食店',
      tags: {
        cuisines: ['rice'],
        cuisineSubcategories: [],
        flavors: [],
        occasions: [],
        features: ['free_rice_refill'],
        tagMeta: {},
      },
    });
    const beefNoodleWithFreeRice = makeFixtureRestaurant({
      id: 'fx-beef-noodle',
      name: '中吃牛肉麵',
      tags: {
        cuisines: ['noodles'],
        cuisineSubcategories: ['noodles.beef_noodle'],
        flavors: [],
        occasions: [],
        features: ['free_rice_refill'],
        tagMeta: {},
      },
    });
    const beefNoodleNoFreeRice = makeFixtureRestaurant({
      id: 'fx-beef-noodle-plain',
      name: '一般牛肉麵',
      tags: {
        cuisines: ['noodles'],
        cuisineSubcategories: ['noodles.beef_noodle'],
        flavors: [],
        occasions: [],
        features: [],
        tagMeta: {},
      },
    });
    const cafeOnly = makeFixtureRestaurant({
      id: 'fx-cafe',
      name: '校園咖啡館',
      tags: {
        cuisines: ['cafe'],
        cuisineSubcategories: [],
        flavors: [],
        occasions: [],
        features: [],
        tagMeta: {},
      },
    });
    const dessertOnly = makeFixtureRestaurant({
      id: 'fx-dessert',
      name: '手工甜點屋',
      tags: {
        cuisines: ['dessert'],
        cuisineSubcategories: [],
        flavors: [],
        occasions: [],
        features: [],
        tagMeta: {},
      },
    });
    const fixtureList = [
      friedRiceWithFreeRice,
      plainRiceNoSub,
      beefNoodleWithFreeRice,
      beefNoodleNoFreeRice,
      cafeOnly,
      dessertOnly,
    ];

    it('supports (炒飯 OR 麵類) AND 免費加飯 with exact cross-facet AND and branch OR semantics', () => {
      let state = createDefaultSearchState();
      state = toggleCuisineParentInState(state, 'rice');
      state = toggleCuisineSubcategoryInState(state, 'rice.fried_rice');
      state = toggleCuisineParentInState(state, 'noodles');
      state = toggleCoreTagInState(state, 'feature:free_rice_refill');

      const matched = filterAndSortRestaurants(fixtureList, state);
      expect(matched.map((r) => r.id)).toEqual(['fx-fried-rice', 'fx-beef-noodle']);
    });

    it('matches parent-only restaurants when selecting parent without narrowing to subcategory', () => {
      const state = toggleCuisineParentInState(createDefaultSearchState(), 'rice');
      const matched = filterAndSortRestaurants(fixtureList, state);
      expect(matched.map((r) => r.id)).toEqual(['fx-fried-rice', 'fx-plain-rice']);
    });

    it('reuses existing official IDs cafe and dessert under parent cafe_dessert cleanly', () => {
      const parentState = toggleCuisineParentInState(createDefaultSearchState(), 'cafe_dessert');
      expect(filterAndSortRestaurants(fixtureList, parentState).map((r) => r.id)).toEqual([
        'fx-cafe',
        'fx-dessert',
      ]);

      const cafeSubState = toggleCuisineSubcategoryInState(parentState, 'cafe');
      expect(filterAndSortRestaurants(fixtureList, cafeSubState).map((r) => r.id)).toEqual([
        'fx-cafe',
      ]);
    });

    it('hides 0-restaurant subcategories by default and automatically reveals them once real store associations appear', () => {
      const prodTaxonomy = computeAvailableCuisineTaxonomy(PRODUCTION_RESTAURANTS);
      expect(prodTaxonomy).toHaveLength(11);
      const riceProd = prodTaxonomy.find((p) => p.id === 'rice')!;
      expect(riceProd.availableSubcategories.map((s) => s.id)).toEqual([
        'rice.fried_rice',
        'rice.donburi',
        'rice.curry_rice',
      ]);
      expect(
        computeAvailableCuisineTaxonomy(
          PRODUCTION_RESTAURANTS.filter(
            (r) => !r.tags?.cuisineSubcategories?.some((id) => id.startsWith('rice.')),
          ),
        ).find((p) => p.id === 'rice')!.availableSubcategories,
      ).toHaveLength(0);

      // Once fixture data has rice.fried_rice & noodles.beef_noodle, they surface automatically!
      const fxTaxonomy = computeAvailableCuisineTaxonomy(fixtureList);
      expect(
        fxTaxonomy.find((p) => p.id === 'rice')!.availableSubcategories.map((s) => s.id),
      ).toEqual(['rice.fried_rice']);
      expect(
        fxTaxonomy.find((p) => p.id === 'noodles')!.availableSubcategories.map((s) => s.id),
      ).toEqual(['noodles.beef_noodle']);
      expect(
        fxTaxonomy.find((p) => p.id === 'cafe_dessert')!.availableSubcategories.map((s) => s.id),
      ).toEqual(['cafe', 'dessert']);

      // Currently selected subcategory stays visible even if 0 stores match so user can deselect it
      const keptSelected = computeAvailableCuisineTaxonomy(fixtureList, ['rice.curry_rice']);
      expect(
        keptSelected.find((p) => p.id === 'rice')!.availableSubcategories.map((s) => s.id),
      ).toEqual(['rice.fried_rice', 'rice.curry_rice']);
    });
  });

  describe('10 core features, vacation verification expiry, budget upper-bound, open-now & stable price sort', () => {
    it('never treats unknown as true and rejects expired or unverified open_during_vacations', () => {
      const now = new Date('2026-12-03T12:00:00+08:00');
      const freshVacation = makeFixtureRestaurant({
        id: 'fx-vac-fresh',
        name: '當期查證店',
        tags: {
          cuisines: ['rice'],
          cuisineSubcategories: [],
          flavors: [],
          occasions: [],
          features: ['open_during_vacations'],
          tagMeta: {
            'feature:open_during_vacations': {
              source: 'field_survey',
              verificationStatus: 'field_verified',
              lastVerifiedAt: '2026-11-15',
            },
          },
        },
      });
      const expiredVacation = makeFixtureRestaurant({
        id: 'fx-vac-expired',
        name: '過期查證店',
        tags: {
          cuisines: ['rice'],
          cuisineSubcategories: [],
          flavors: [],
          occasions: [],
          features: ['open_during_vacations'],
          tagMeta: {
            'feature:open_during_vacations': {
              source: 'field_survey',
              verificationStatus: 'field_verified',
              lastVerifiedAt: '2025-01-10',
            },
          },
        },
      });
      const unverifiedVacation = makeFixtureRestaurant({
        id: 'fx-vac-unverified',
        name: '未查證店',
        tags: {
          cuisines: ['rice'],
          cuisineSubcategories: [],
          flavors: [],
          occasions: [],
          features: ['open_during_vacations'],
          tagMeta: {
            'feature:open_during_vacations': {
              source: 'ai_assisted',
              verificationStatus: 'unverified',
              lastVerifiedAt: '2026-11-20',
            },
          },
        },
      });

      expect(hasConfirmedCoreFeature(freshVacation, 'feature:open_during_vacations', now)).toBe(
        true,
      );
      expect(hasConfirmedCoreFeature(expiredVacation, 'feature:open_during_vacations', now)).toBe(
        false,
      );
      expect(
        hasConfirmedCoreFeature(unverifiedVacation, 'feature:open_during_vacations', now),
      ).toBe(false);
    });

    it('enforces upper-bound budget rule (typicalMealRange.max <= budget) and excludes unknown/delivery from finite budgets', () => {
      const store80to120 = makeFixtureRestaurant({
        id: 'fx-80-120',
        name: '八十到一百二',
        pricing: {
          currency: 'TWD',
          typicalMealRange: {
            min: 80,
            max: 120,
            isEstimated: false,
            priceSource: 'field_menu_photo',
          },
        },
      });
      const store60to95 = makeFixtureRestaurant({
        id: 'fx-60-95',
        name: '平價百元內',
        pricing: {
          currency: 'TWD',
          typicalMealRange: {
            min: 60,
            max: 95,
            isEstimated: false,
            priceSource: 'official_store_menu',
          },
        },
      });
      const storeDelivery = makeFixtureRestaurant({
        id: 'fx-delivery',
        name: '外送參考店',
        pricing: {
          currency: 'TWD',
          typicalMealRange: {
            min: 50,
            max: 85,
            isEstimated: true,
            priceSource: 'delivery_reference',
          },
        },
      });
      const storeUnknown = makeFixtureRestaurant({
        id: 'fx-unknown',
        name: '待查證價店',
        pricing: null,
      });

      const list = [storeUnknown, store80to120, storeDelivery, store60to95];

      // Unlimited includes all 4
      expect(filterAndSortRestaurants(list, createDefaultSearchState())).toHaveLength(4);

      // <= $100: ONLY 60–95 matches (80–120 excluded, delivery excluded, unknown excluded)
      expect(
        filterAndSortRestaurants(list, { ...createDefaultSearchState(), maxBudget: 100 }).map(
          (r) => r.id,
        ),
      ).toEqual(['fx-60-95']);

      // <= $150: both 60–95 and 80–120 match
      expect(
        filterAndSortRestaurants(list, { ...createDefaultSearchState(), maxBudget: 150 }).map(
          (r) => r.id,
        ),
      ).toEqual(['fx-80-120', 'fx-60-95']);

      // Price ascending sort puts verified cheap -> verified higher -> unknown/delivery preserving original order
      const sorted = filterAndSortRestaurants(list, {
        ...createDefaultSearchState(),
        sortBy: 'price_asc',
      });
      expect(sorted.map((r) => r.id)).toEqual([
        'fx-60-95',
        'fx-80-120',
        'fx-unknown',
        'fx-delivery',
      ]);
    });

    it('evaluates open-now across Asia/Taipei, midnight rollover, and strictly excludes unknown/conflict/closed', () => {
      const emptyWeek = {
        '0': null,
        '1': null,
        '2': null,
        '3': null,
        '4': null,
        '5': null,
        '6': null,
      };
      const overnightOpen = makeFixtureRestaurant({
        id: 'fx-midnight',
        name: '跨夜宵夜攤',
        operatingStatus: 'open',
        openingHours: {
          timezone: 'Asia/Taipei',
          status: 'verified',
          regular: {
            ...emptyWeek,
            '4': [{ open: '18:00', close: '02:00' }],
          },
          specialDates: [],
          sourceNote: '實地確認',
        },
      });
      const unknownHours = makeFixtureRestaurant({
        id: 'fx-unknown-hours',
        name: '營業時間待查店',
        operatingStatus: 'open',
        openingHours: {
          timezone: 'Asia/Taipei',
          status: 'unknown',
          regular: null,
          specialDates: [],
          sourceNote: null,
        },
      });
      const conflictHours = makeFixtureRestaurant({
        id: 'fx-conflict-hours',
        name: '資訊衝突店',
        operatingStatus: 'open',
        openingHours: {
          timezone: 'Asia/Taipei',
          status: 'conflict',
          regular: {
            ...emptyWeek,
            '4': [{ open: '00:00', close: '23:59' }],
          },
          specialDates: [],
          sourceNote: '多來源衝突',
        },
      });
      const pausedStore = makeFixtureRestaurant({
        id: 'fx-paused',
        name: '暫停營業店',
        operatingStatus: 'temporarily_closed',
        openingHours: {
          timezone: 'Asia/Taipei',
          status: 'verified',
          regular: {
            ...emptyWeek,
            '4': [{ open: '00:00', close: '23:59' }],
          },
          specialDates: [],
          sourceNote: null,
        },
      });

      // Friday 2026-12-04 01:00+08:00 -> within Thursday 18:00–02:00 rollover!
      const friday1am = new Date('2026-12-04T01:00:00+08:00');
      expect(isRestaurantCurrentlyOpen(overnightOpen, friday1am)).toBe(true);
      expect(isRestaurantCurrentlyOpen(unknownHours, friday1am)).toBe(false);
      expect(isRestaurantCurrentlyOpen(conflictHours, friday1am)).toBe(false);
      expect(isRestaurantCurrentlyOpen(pausedStore, friday1am)).toBe(false);

      // Friday 2026-12-04 03:00+08:00 -> closed
      const friday3am = new Date('2026-12-04T03:00:00+08:00');
      expect(isRestaurantCurrentlyOpen(overnightOpen, friday3am)).toBe(false);
    });
  });

  describe('Honest 5-case empty search diagnostics', () => {
    it('distinguishes price_data_insufficient, feature_data_pending, opening_hours_unverified, no_text_match, and combined_filters_empty', () => {
      // 1. Only stores without price evidence
      const priceDiag = classifyEmptySearchReason(
        PRODUCTION_RESTAURANTS.filter((r) => !r.pricing),
        {
          ...createDefaultSearchState(),
          maxBudget: 150,
        },
      );
      expect(priceDiag.kind).toBe('price_data_insufficient');
      expect(priceDiag.relaxPatch).toEqual({ maxBudget: null });

      // 2. Feature data pending (e.g. free_noodle_refill has 0 confirmed stores currently)
      const featureDiag = classifyEmptySearchReason(
        PRODUCTION_RESTAURANTS.filter((r) => !r.tags?.features?.includes('free_noodle_refill')),
        {
          ...createDefaultSearchState(),
          selectedCoreTags: ['feature:free_noodle_refill'],
        },
      );
      expect(featureDiag.kind).toBe('feature_data_pending');
      expect(featureDiag.relaxPatch).toEqual({ selectedCoreTags: [] });

      // 3. Open now at 04:00 AM Taipei when 0 stores are confirmed open
      const openDiag = classifyEmptySearchReason(
        PRODUCTION_RESTAURANTS,
        { ...createDefaultSearchState(), openNowOnly: true },
        new Date('2026-12-03T04:00:00+08:00'),
      );
      expect(openDiag.kind).toBe('opening_hours_unverified');
      expect(openDiag.relaxPatch).toEqual({ openNowOnly: false });

      // 4. No text match
      const textDiag = classifyEmptySearchReason(PRODUCTION_RESTAURANTS, {
        ...createDefaultSearchState(),
        query: '完全不存在的神秘關鍵字XYZ',
      });
      expect(textDiag.kind).toBe('no_text_match');
      expect(textDiag.relaxPatch).toEqual({ query: '' });

      // 5. Combined conditions empty (each condition alone has matches, together = 0)
      const combinedDiag = classifyEmptySearchReason(PRODUCTION_RESTAURANTS, {
        ...createDefaultSearchState(),
        query: '阿寶',
        selectedCuisineParents: ['hotpot'],
      });
      expect(combinedDiag.kind).toBe('combined_filters_empty');
    });
  });

  describe('Scale & growth regression test (isolated 60-restaurant test fixture — NEVER bundled in production)', () => {
    it('handles 60 restaurants with diverse subcategories, prices, and features smoothly under 50ms', () => {
      const subcatRotation: CuisineSubcategoryId[] = [
        'rice.fried_rice',
        'rice.donburi',
        'rice.curry_rice',
        'noodles.dry_soup_noodle',
        'noodles.beef_noodle',
        'noodles.pot_noodle',
        'noodles.stir_fried_noodle',
        'noodles.pasta',
        'taiwanese_snacks.potsticker_dumpling',
        'taiwanese_snacks.soup_dumpling',
        'taiwanese_snacks.luwei',
        'taiwanese_snacks.salty_chicken',
        'exotic.western_steak',
        'cafe',
        'dessert',
      ];

      const sixtyStores: Restaurant[] = Array.from({ length: 60 }, (_, idx) => {
        const sub = subcatRotation[idx % subcatRotation.length]!;
        const parentCuisine =
          sub === 'cafe'
            ? 'cafe'
            : sub === 'dessert'
              ? 'dessert'
              : (sub.split('.')[0] as 'rice' | 'noodles' | 'taiwanese_snacks' | 'exotic');
        const hasPrice = idx % 3 !== 0; // 40 priced + 20 unknown
        const minPrice = 70 + (idx % 6) * 20;
        const maxPrice = minPrice + 35;

        return makeFixtureRestaurant({
          id: `scale-store-${idx + 1}`,
          name: `規模測試餐廳 ${idx + 1}`,
          tags: {
            cuisines: [parentCuisine],
            cuisineSubcategories: sub === 'cafe' || sub === 'dessert' ? [] : [sub],
            flavors: idx % 5 === 0 ? ['vegetarian_friendly'] : [],
            occasions: idx % 4 === 0 ? ['late_night'] : [],
            features: idx % 2 === 0 ? ['free_rice_refill', 'free_drink'] : [],
            tagMeta: {},
          },
          pricing: hasPrice
            ? {
                currency: 'TWD',
                typicalMealRange: {
                  min: minPrice,
                  max: maxPrice,
                  isEstimated: false,
                  priceSource: 'field_menu_photo',
                },
              }
            : null,
        });
      });

      const t0 = performance.now();
      const taxonomy = computeAvailableCuisineTaxonomy(sixtyStores);
      const totalVisibleSubcats = taxonomy.reduce(
        (sum, p) => sum + p.availableSubcategories.length,
        0,
      );
      expect(totalVisibleSubcats).toBe(15);

      const queryState: RestaurantSearchState = {
        query: '',
        selectedCuisineParents: ['rice', 'noodles'],
        selectedCuisineSubcategories: ['rice.fried_rice'],
        openNowOnly: false,
        favoritesOnly: false,
        maxBudget: 150,
        selectedCoreTags: ['feature:free_rice_refill'],
        sortBy: 'price_asc',
      };
      const results = filterAndSortRestaurants(sixtyStores, queryState);
      const elapsedMs = performance.now() - t0;

      expect(results.length).toBeGreaterThan(0);
      expect(countActiveFilterConditions(queryState)).toBe(5);
      // Verify strictly ascending max price across all matched results
      for (let i = 1; i < results.length; i += 1) {
        const prevMax = results[i - 1]!.pricing!.typicalMealRange!.max;
        const currMax = results[i]!.pricing!.typicalMealRange!.max;
        expect(currMax).toBeGreaterThanOrEqual(prevMax);
      }
      expect(elapsedMs).toBeLessThan(50);
    });
  });

  describe('Task 003 Revision — 10-TWD budget slider helpers (50–300) & 免費續 / 其他特色 10-tag partition', () => {
    it('normalizes budget limits onto 10-TWD steps [50, 300], preserves null, and safely clamps legacy >300 states', () => {
      expect(BUDGET_SLIDER_MIN).toBe(50);
      expect(BUDGET_SLIDER_MAX).toBe(300);
      expect(BUDGET_SLIDER_STEP).toBe(10);

      expect(normalizeBudgetLimit(null)).toBeNull();
      expect(normalizeBudgetLimit(undefined)).toBeNull();
      expect(normalizeBudgetLimit(Number.NaN)).toBeNull();
      expect(normalizeBudgetLimit(10)).toBe(50);
      expect(normalizeBudgetLimit(124)).toBe(120);
      expect(normalizeBudgetLimit(126)).toBe(130);
      // Legacy >300 values (e.g. 350, 500, 650) safely clamp to 300
      expect(normalizeBudgetLimit(350)).toBe(300);
      expect(normalizeBudgetLimit(500)).toBe(300);
      expect(normalizeBudgetLimit(650)).toBe(300);

      expect(formatBudgetShortLabel(null)).toBe('預算');
      expect(formatBudgetShortLabel(130)).toBe('$130 內');
      expect(formatBudgetShortLabel(450)).toBe('$300 內');
      expect(formatBudgetDisplayLabel(null)).toBe('不限預算');
      expect(formatBudgetDisplayLabel(130)).toBe('$130 元以內');
      expect(formatBudgetDisplayLabel(450)).toBe('$300 元以內');

      // Legacy >300 store check: $280–$350 must NOT match a legacy 450 budget (clamped to 300)!
      const priceyStore = makeFixtureRestaurant({
        id: 'fx-pricey-350',
        name: '高價排餐測試店',
        pricing: {
          currency: 'TWD',
          typicalMealRange: {
            min: 280,
            max: 350,
            isEstimated: false,
            priceSource: 'field_menu_photo',
          },
        },
      });
      const legacyState: RestaurantSearchState = {
        ...createDefaultSearchState(),
        maxBudget: 450,
      };
      expect(filterAndSortRestaurants([priceyStore], legacyState)).toHaveLength(0);
    });

    it('partitions all 10 official core tags cleanly into 免費續 (4) and 其他特色 (6) with zero loss or overlap', () => {
      expect(FREE_REFILL_TAGS.map((t) => `${t.category}:${t.tagId}`)).toEqual([
        'feature:free_rice_refill',
        'feature:free_noodle_refill',
        'feature:free_soup_refill',
        'feature:free_drink',
      ]);
      expect(OTHER_FEATURE_TAGS.map((t) => `${t.category}:${t.tagId}`)).toEqual([
        'feature:large_portion',
        'flavor:vegetarian_friendly',
        'occasion:off_peak',
        'occasion:late_night',
        'occasion:group_dining',
        'feature:open_during_vacations',
      ]);

      const combined = new Set([
        ...FREE_REFILL_TAGS.map((t) => `${t.category}:${t.tagId}`),
        ...OTHER_FEATURE_TAGS.map((t) => `${t.category}:${t.tagId}`),
      ]);
      const official = new Set(CORE_NON_CUISINE_TAGS.map((t) => `${t.category}:${t.tagId}`));
      expect(combined.size).toBe(10);
      expect(combined).toEqual(official);
    });
  });

  describe('Task 004 — distance_asc & travel_time_asc sorting with missing/unreachable tails', () => {
    it('sorts ascending by route distance/duration and keeps null/unreachable items at the end cleanly', () => {
      const a = makeFixtureRestaurant({ id: 'fx-near', name: '近店' });
      const b = makeFixtureRestaurant({ id: 'fx-mid', name: '中距離店' });
      const c = makeFixtureRestaurant({ id: 'fx-far', name: '遠店' });
      const d = makeFixtureRestaurant({ id: 'fx-unreachable', name: '不可達店' });

      const estimates = {
        'fx-near': {
          restaurantId: 'fx-near',
          mode: 'walking' as const,
          status: 'road_network' as const,
          distanceMeters: 250,
          durationMinutes: 4,
          straightLineMeters: 210,
          basisLabel: 'OSM 道路網計算',
        },
        'fx-mid': {
          restaurantId: 'fx-mid',
          mode: 'walking' as const,
          status: 'road_network' as const,
          distanceMeters: 600,
          durationMinutes: 8,
          straightLineMeters: 480,
          basisLabel: 'OSM 道路網計算',
        },
        'fx-far': {
          restaurantId: 'fx-far',
          mode: 'walking' as const,
          status: 'road_network' as const,
          distanceMeters: 1200,
          durationMinutes: 15,
          straightLineMeters: 950,
          basisLabel: 'OSM 道路網計算',
        },
        'fx-unreachable': {
          restaurantId: 'fx-unreachable',
          mode: 'scooter' as const,
          status: 'unreachable' as const,
          distanceMeters: null,
          durationMinutes: null,
          straightLineMeters: 150,
          basisLabel: '無法抵達',
        },
      };

      const byDist = filterAndSortRestaurants(
        [d, c, a, b],
        { ...createDefaultSearchState(), sortBy: 'distance_asc' },
        new Date('2026-12-03T12:00:00+08:00'),
        estimates,
      );
      expect(byDist.map((r) => r.id)).toEqual(['fx-near', 'fx-mid', 'fx-far', 'fx-unreachable']);

      const byTime = filterAndSortRestaurants(
        [c, d, b, a],
        { ...createDefaultSearchState(), sortBy: 'travel_time_asc' },
        new Date('2026-12-03T12:00:00+08:00'),
        estimates,
      );
      expect(byTime.map((r) => r.id)).toEqual(['fx-near', 'fx-mid', 'fx-far', 'fx-unreachable']);
    });

    it('breaks ties on integer rounded minutes/meters using unrounded durationSeconds and exactDistanceMeters', () => {
      const fasterExact = makeFixtureRestaurant({ id: 'fx-38s', name: '三十八秒店' });
      const slowerExact = makeFixtureRestaurant({ id: 'fx-85s', name: '八十五秒店' });

      // Both round to 1 minute (38s -> 1m, 85s -> 1m via Math.round(85/60)=1) and 140m
      const estimates = {
        'fx-38s': {
          restaurantId: 'fx-38s',
          mode: 'ebike' as const,
          status: 'road_network' as const,
          distanceMeters: 140,
          exactDistanceMeters: 141.2,
          durationMinutes: 1,
          durationSeconds: 38,
          straightLineMeters: 140,
          basisLabel: '依道路路網計算',
        },
        'fx-85s': {
          restaurantId: 'fx-85s',
          mode: 'ebike' as const,
          status: 'road_network' as const,
          distanceMeters: 140,
          exactDistanceMeters: 144.8,
          durationMinutes: 1,
          durationSeconds: 85,
          straightLineMeters: 140,
          basisLabel: '依道路路網計算',
        },
      };

      const byTime = filterAndSortRestaurants(
        [slowerExact, fasterExact],
        { ...createDefaultSearchState(), sortBy: 'travel_time_asc' },
        new Date('2026-12-03T12:00:00+08:00'),
        estimates,
      );
      expect(byTime.map((r) => r.id)).toEqual(['fx-38s', 'fx-85s']);

      const byDist = filterAndSortRestaurants(
        [slowerExact, fasterExact],
        { ...createDefaultSearchState(), sortBy: 'distance_asc' },
        new Date('2026-12-03T12:00:00+08:00'),
        estimates,
      );
      expect(byDist.map((r) => r.id)).toEqual(['fx-38s', 'fx-85s']);
    });
  });
});
