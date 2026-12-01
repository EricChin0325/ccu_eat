import rawMockRestaurants from '@data/fixtures/mock-restaurants.json';
import rawLandmarks from '@data/landmarks.json';
import {
  LandmarkSchema,
  RestaurantSchema,
  type Landmark,
  type Restaurant,
  type RestaurantDatasetResult,
} from './schema';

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
    zone: string;
    isMockData: boolean;
    priceMin: number | null;
    priceMax: number | null;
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

/**
 * Data Access Layer for Phase C prototype (explicitly reads fixture mock dataset).
 * Separated from React components so Week 2+ can switch to verified production JSON or API cleanly.
 */
export function loadPrototypeRestaurants(): RestaurantDatasetResult {
  return parseRestaurantRecords(rawMockRestaurants, { isMockDataset: true });
}

export function getRestaurantBySlug(
  restaurants: readonly Restaurant[],
  slug: string | undefined,
): Restaurant | undefined {
  if (!slug) return undefined;
  return restaurants.find((item) => item.slug === slug);
}

export function loadCampusLandmarks(): Landmark[] {
  if (!Array.isArray(rawLandmarks)) return [];
  const landmarks: Landmark[] = [];
  for (const entry of rawLandmarks) {
    const parsed = LandmarkSchema.safeParse(entry);
    if (parsed.success) {
      landmarks.push(parsed.data);
    }
  }
  return landmarks;
}

export function toRestaurantsGeoJson(
  restaurants: readonly Restaurant[],
): RestaurantFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: restaurants.map((restaurant) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [restaurant.coordinates.lng, restaurant.coordinates.lat],
      },
      properties: {
        id: restaurant.id,
        slug: restaurant.slug,
        name: restaurant.name,
        zone: restaurant.zone,
        isMockData: restaurant.isMockData,
        priceMin: restaurant.typicalMealPrice?.min ?? null,
        priceMax: restaurant.typicalMealPrice?.max ?? null,
      },
    })),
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

export function formatPriceRange(price: Restaurant['typicalMealPrice']): string {
  if (!price) return '價位待查證';
  if (price.min === price.max) return `$${price.min}`;
  return `$${price.min}–$${price.max}`;
}
