import rawProductionRestaurants from '@data/restaurants.json';
import rawLandmarks from '@data/landmarks.json';
import rawDiningZones from '@data/dining-zones.json';
import {
  DiningZoneSchema,
  LandmarkSchema,
  RestaurantSchema,
  type DiningZone,
  type Landmark,
  type Restaurant,
  type RestaurantDatasetResult,
} from './schema';
import { formatMapRestaurantName } from '@/features/map/markerRules';
import { formatMapPriceLabel, getMapRestaurantNames } from '@/features/map/mapLabels';
import {
  isPublicMenuItemPrice,
  getPublicMealRange,
  type EffectivePublicMealRange,
} from '../domain/pricePolicy';
import {
  getLocalizedCuisineTagLabel,
  getLocalizedLandmarkName,
  getLocalizedRestaurantName,
  getLocalizedZoneShortLabel,
} from '@/shared/i18n/restaurantLocale';
import type { ResolvedLocale } from '@/shared/i18n/types';
import { getCuisineLabel } from './tagDictionary';

export interface RestaurantGeoJsonFeature {
  type: 'Feature';
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
  properties: {
    id: string;
    slug: string;
    name: string;
    shortName: string;
    displayName: string;
    mapName: string;
    mapShortName: string;
    zone: string;
    isMockData: boolean;
    hasPrice: boolean;
    priceMin: number | null;
    priceMax: number | null;
    priceLabel: string;
    mapPriceLabel: string;
    isSelected: boolean;
    isFavorite: boolean;
  };
}

export interface RestaurantFeatureCollection {
  type: 'FeatureCollection';
  features: RestaurantGeoJsonFeature[];
}

export interface LandmarkFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: {
      type: 'Point';
      coordinates: [number, number];
    };
    properties: {
      id: string;
      name: string;
      category: Landmark['category'];
    };
  }>;
}

export interface DiningZoneFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: {
      type: 'Point';
      coordinates: [number, number];
    };
    properties: {
      zoneId: DiningZone['zoneId'];
      name: string;
    };
  }>;
}

/**
 * Pure parser isolating malformed records so bad entries never crash the UI.
 */
export function parseRestaurantRecords(
  rawInput: unknown,
  options: { isMockDataset: boolean },
): RestaurantDatasetResult {
  if (!Array.isArray(rawInput)) {
    return {
      restaurants: [],
      invalidCount: 1,
      warnings: ['餐廳資料格式異常：預期為陣列，已安全降級為空清單。'],
      isUsingMockDataset: options.isMockDataset,
    };
  }

  const restaurants: Restaurant[] = [];
  const warnings: string[] = [];
  let invalidCount = 0;

  rawInput.forEach((entry, index) => {
    const parsed = RestaurantSchema.safeParse(entry);
    if (parsed.success) {
      if (!options.isMockDataset && parsed.data.isMockData) {
        invalidCount += 1;
        warnings.push(`第 ${index + 1} 筆資料標記為測試資料，已於正式清單中自動過濾。`);
        return;
      }
      restaurants.push(parsed.data);
    } else {
      invalidCount += 1;
      const issueSummary = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; ');
      warnings.push(`第 ${index + 1} 筆餐廳資料驗證失敗（已略過）：${issueSummary}`);
    }
  });

  return {
    restaurants,
    invalidCount,
    warnings,
    isUsingMockDataset: options.isMockDataset,
  };
}

// Singleton in-memory caches so Zod parsing runs ONCE per session across Home & Detail routes
let cachedProductionDataset: RestaurantDatasetResult | null = null;
let cachedLandmarks: Landmark[] | null = null;
let cachedDiningZones: DiningZone[] | null = null;

/**
 * Single Source of Truth for verified production restaurants (`data/restaurants.json`).
 * Memoized as a module singleton to eliminate redundant Zod parsing on route switches.
 */
export function loadProductionRestaurants(): RestaurantDatasetResult {
  if (!cachedProductionDataset) {
    cachedProductionDataset = parseRestaurantRecords(rawProductionRestaurants, {
      isMockDataset: false,
    });
  }
  return cachedProductionDataset;
}

export function getRestaurantBySlug(
  restaurants: readonly Restaurant[],
  slug: string | undefined,
): Restaurant | undefined {
  if (!slug) return undefined;
  return restaurants.find((item) => item.slug === slug);
}

export function loadCampusLandmarks(): Landmark[] {
  if (!cachedLandmarks) {
    const landmarks: Landmark[] = [];
    if (Array.isArray(rawLandmarks)) {
      for (const entry of rawLandmarks) {
        const parsed = LandmarkSchema.safeParse(entry);
        if (parsed.success) {
          landmarks.push(parsed.data);
        }
      }
    }
    cachedLandmarks = landmarks;
  }
  return cachedLandmarks;
}

export function loadDiningZones(): DiningZone[] {
  if (!cachedDiningZones) {
    const zones: DiningZone[] = [];
    if (Array.isArray(rawDiningZones)) {
      for (const entry of rawDiningZones) {
        const parsed = DiningZoneSchema.safeParse(entry);
        if (parsed.success) {
          zones.push(parsed.data);
        }
      }
    }
    cachedDiningZones = zones;
  }
  return cachedDiningZones;
}

export function getEffectiveMealRange(
  restaurant: Pick<Restaurant, 'pricing' | 'typicalMealPrice'> & { isMockData?: boolean },
): EffectivePublicMealRange | null {
  return getPublicMealRange(restaurant);
}

export function formatPriceRange(
  price: { min: number; max: number } | null | undefined,
  fallback = '店內價格待更新',
): string {
  if (!price) return fallback;
  if (price.min === price.max) return `$${price.min}`;
  return `$${price.min}–$${price.max}`;
}

export function formatRestaurantPrice(
  restaurant: Pick<Restaurant, 'pricing' | 'typicalMealPrice'> & {
    isMockData?: boolean;
    menu?: Restaurant['menu'];
    cuisineTypes?: Restaurant['cuisineTypes'];
  },
  fallback = '店內價格待更新',
  locale: ResolvedLocale = 'zh-TW',
): string {
  const effectiveFallback =
    locale === 'en' && (fallback === '店內價格待更新' || fallback === '價格待更新')
      ? 'Price TBD'
      : fallback;
  const drinkPrefix = locale === 'en' ? 'Drink ' : '單杯 ';
  const dessertPrefix = locale === 'en' ? 'Dessert ' : '甜點 ';

  const range = getEffectiveMealRange(restaurant);
  if (
    !range &&
    restaurant.cuisineTypes?.length === 1 &&
    restaurant.cuisineTypes[0] === 'beverages'
  ) {
    const cups =
      restaurant.menu?.items.filter((i) => isPublicMenuItemPrice(i)).map((i) => i.price!) ?? [];
    if (cups.length)
      return drinkPrefix + formatPriceRange({ min: Math.min(...cups), max: Math.max(...cups) });
  }
  if (!range) return effectiveFallback;
  const type = restaurant.pricing?.consumptionType;
  return (
    (type === 'drink' ? drinkPrefix : type === 'dessert' ? dessertPrefix : '') +
    formatPriceRange(range, effectiveFallback)
  );
}

export function getRestaurantCuisineLabels(
  restaurant: Pick<Restaurant, 'tags' | 'cuisineTypes'>,
  locale: ResolvedLocale = 'zh-TW',
): string[] {
  const ids =
    restaurant.tags && restaurant.tags.cuisines.length > 0
      ? restaurant.tags.cuisines
      : restaurant.cuisineTypes;
  return ids.map((id) => getLocalizedCuisineTagLabel(id, getCuisineLabel(id), locale));
}

export function getRestaurantDisplayName(
  restaurant: Pick<Restaurant, 'name' | 'displayName'> & { id?: string },
  locale: ResolvedLocale = 'zh-TW',
): string {
  if (locale === 'en' && restaurant.id) {
    return getLocalizedRestaurantName(
      { id: restaurant.id, name: restaurant.name, displayName: restaurant.displayName },
      'en',
    );
  }
  const concise = restaurant.displayName?.trim();
  return concise && concise.length > 0 ? concise : restaurant.name.trim();
}

/**
 * Returns deduplicated searchable names (official name, concise displayName, and aliases)
 * for future Task 003 search matching without losing branch names or alternate names.
 */
export function getRestaurantSearchableNames(
  restaurant: Pick<Restaurant, 'name' | 'displayName' | 'aliases'>,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const candidates = [restaurant.name, restaurant.displayName, ...(restaurant.aliases ?? [])];
  for (const item of candidates) {
    const trimmed = item?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function toRestaurantsGeoJson(
  restaurants: readonly Restaurant[],
  selectedRestaurantId: string | null = null,
  favoriteIds?: ReadonlySet<string> | readonly string[],
  locale: ResolvedLocale = 'zh-TW',
): RestaurantFeatureCollection {
  const favSet = favoriteIds
    ? favoriteIds instanceof Set
      ? favoriteIds
      : new Set(favoriteIds)
    : null;
  return {
    type: 'FeatureCollection',
    features: restaurants.map((restaurant) => {
      const range = getEffectiveMealRange(restaurant);
      const hasPrice = Boolean(range);
      const conciseName = getRestaurantDisplayName(restaurant, locale);
      const mapNames = getMapRestaurantNames(restaurant, locale);
      return {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [restaurant.coordinates.lng, restaurant.coordinates.lat],
        },
        properties: {
          id: restaurant.id,
          slug: restaurant.slug,
          name: restaurant.name,
          shortName: formatMapRestaurantName(conciseName, 10),
          displayName: formatMapRestaurantName(conciseName, 14),
          mapName: mapNames.primary,
          mapShortName: mapNames.compact,
          zone: restaurant.zone,
          isMockData: restaurant.isMockData,
          hasPrice,
          priceMin: range?.min ?? null,
          priceMax: range?.max ?? null,
          // Strictly omit second line when verified in-store price is unavailable (never show delivery or AI prices)
          priceLabel: hasPrice ? formatRestaurantPrice(restaurant, '', locale) : '',
          mapPriceLabel: hasPrice ? formatMapPriceLabel(restaurant) : '',
          isSelected: restaurant.id === selectedRestaurantId,
          isFavorite: favSet ? favSet.has(restaurant.id) : false,
        },
      };
    }),
  };
}

export function toLandmarksGeoJson(
  landmarks: readonly Landmark[],
  locale: ResolvedLocale = 'zh-TW',
): LandmarkFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: landmarks.map((landmark) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [landmark.coordinates.lng, landmark.coordinates.lat],
      },
      properties: {
        id: landmark.id,
        name: getLocalizedLandmarkName(landmark.id, landmark.name, locale),
        category: landmark.category,
      },
    })),
  };
}

export function toDiningZonesGeoJson(
  zones: readonly DiningZone[],
  locale: ResolvedLocale = 'zh-TW',
): DiningZoneFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: zones.map((zone) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [zone.labelCoordinates.lng, zone.labelCoordinates.lat],
      },
      properties: {
        zoneId: zone.zoneId,
        name: getLocalizedZoneShortLabel(zone.zoneId, locale),
      },
    })),
  };
}
