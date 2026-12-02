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
    zone: string;
    isMockData: boolean;
    hasPrice: boolean;
    priceMin: number | null;
    priceMax: number | null;
    priceLabel: string;
    isSelected: boolean;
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
  restaurant: Pick<Restaurant, 'pricing' | 'typicalMealPrice'>,
): {
  min: number;
  max: number;
  isEstimated: boolean;
  priceSource: 'in_store_verified' | 'delivery_reference' | 'estimated';
} | null {
  if (restaurant.pricing?.typicalMealRange) {
    return {
      min: restaurant.pricing.typicalMealRange.min,
      max: restaurant.pricing.typicalMealRange.max,
      isEstimated: restaurant.pricing.typicalMealRange.isEstimated,
      priceSource: restaurant.pricing.typicalMealRange.priceSource ?? 'estimated',
    };
  }
  if (restaurant.typicalMealPrice) {
    return {
      min: restaurant.typicalMealPrice.min,
      max: restaurant.typicalMealPrice.max,
      isEstimated: false,
      priceSource: 'estimated',
    };
  }
  return null;
}

export function formatPriceRange(
  price: { min: number; max: number } | null | undefined,
  fallback = '價位待查證',
): string {
  if (!price) return fallback;
  if (price.min === price.max) return `$${price.min}`;
  return `$${price.min}–$${price.max}`;
}

export function formatRestaurantPrice(
  restaurant: Pick<Restaurant, 'pricing' | 'typicalMealPrice'>,
  fallback = '價位待查證',
  options: { compact?: boolean } = {},
): string {
  const range = getEffectiveMealRange(restaurant);
  if (!range) return fallback;
  const base = formatPriceRange(range, fallback);
  if (range.priceSource === 'delivery_reference') {
    return options.compact ? `${base} 外送參考` : `${base}（外送參考）`;
  }
  return base;
}

export function getRestaurantCuisineLabels(
  restaurant: Pick<Restaurant, 'tags' | 'cuisineTypes'>,
): string[] {
  const ids =
    restaurant.tags && restaurant.tags.cuisines.length > 0
      ? restaurant.tags.cuisines
      : restaurant.cuisineTypes;
  return ids.map(getCuisineLabel);
}

export function toRestaurantsGeoJson(
  restaurants: readonly Restaurant[],
  selectedRestaurantId: string | null = null,
): RestaurantFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: restaurants.map((restaurant) => {
      const range = getEffectiveMealRange(restaurant);
      const hasPrice = Boolean(range);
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
          shortName: formatMapRestaurantName(restaurant.name, 10),
          displayName: formatMapRestaurantName(restaurant.name, 14),
          zone: restaurant.zone,
          isMockData: restaurant.isMockData,
          hasPrice,
          priceMin: range?.min ?? null,
          priceMax: range?.max ?? null,
          // Omit second line cleanly on map markers when price is unknown; keep delivery-reference explicit when known
          priceLabel: hasPrice ? formatRestaurantPrice(restaurant, '', { compact: true }) : '',
          isSelected: restaurant.id === selectedRestaurantId,
        },
      };
    }),
  };
}

export function toLandmarksGeoJson(landmarks: readonly Landmark[]): LandmarkFeatureCollection {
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
        name: landmark.name,
        category: landmark.category,
      },
    })),
  };
}

export function toDiningZonesGeoJson(zones: readonly DiningZone[]): DiningZoneFeatureCollection {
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
        name: zone.name,
      },
    })),
  };
}
