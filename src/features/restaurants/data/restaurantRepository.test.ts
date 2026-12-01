import { describe, expect, it } from 'vitest';
import {
  formatPriceRange,
  getRestaurantBySlug,
  loadCampusLandmarks,
  loadPrototypeRestaurants,
  parseRestaurantRecords,
  toRestaurantsGeoJson,
} from './restaurantRepository';

describe('restaurantRepository', () => {
  it('loads and validates all prototype mock fixtures cleanly', () => {
    const result = loadPrototypeRestaurants();
    expect(result.isUsingMockDataset).toBe(true);
    expect(result.invalidCount).toBe(0);
    expect(result.warnings).toHaveLength(0);
    expect(result.restaurants.length).toBeGreaterThanOrEqual(5);
    expect(result.restaurants.every((r) => r.isMockData)).toBe(true);
  });

  it('allows missing/unknown optional fields without fabricating defaults', () => {
    const result = loadPrototypeRestaurants();
    const partial = getRestaurantBySlug(result.restaurants, 'mock-partial-unknown');
    expect(partial).toBeDefined();
    expect(partial?.address).toBeNull();
    expect(partial?.typicalMealPrice).toBeNull();
    expect(partial?.hoursSummary).toBeNull();
    expect(formatPriceRange(partial?.typicalMealPrice)).toBe('價位待查證');
  });

  it('isolates malformed records instead of crashing on corrupt input', () => {
    const nonArray = parseRestaurantRecords({ unexpected: true }, { isMockDataset: false });
    expect(nonArray.restaurants).toEqual([]);
    expect(nonArray.invalidCount).toBe(1);
    expect(nonArray.warnings).toHaveLength(1);

    const mixed = parseRestaurantRecords(
      [
        {
          id: 'valid-1',
          slug: 'valid-1',
          isMockData: true,
          name: '[測試] 合法筆數',
          zone: 'dachi',
          coordinates: { lng: 120.47, lat: 23.56 },
          provenance: { sourceLabel: '單元測試', lastVerifiedAt: null },
        },
        {
          id: 'broken-coords',
          slug: 'broken-coords',
          name: '無效座標',
          zone: 'dachi',
          coordinates: { lng: 999, lat: 23.56 },
          provenance: { sourceLabel: '單元測試' },
        },
        {
          id: 'broken-price',
          slug: 'broken-price',
          name: '無效價位區間',
          zone: 'dachi',
          coordinates: { lng: 120.47, lat: 23.56 },
          typicalMealPrice: { min: 200, max: 100, currency: 'TWD' },
          provenance: { sourceLabel: '單元測試' },
        },
      ],
      { isMockDataset: true },
    );

    expect(mixed.restaurants).toHaveLength(1);
    expect(mixed.restaurants[0]?.id).toBe('valid-1');
    expect(mixed.invalidCount).toBe(2);
    expect(mixed.warnings).toHaveLength(2);
  });

  it('converts restaurants to standard RFC 7946 GeoJSON with [lng, lat] order', () => {
    const { restaurants } = loadPrototypeRestaurants();
    const geojson = toRestaurantsGeoJson(restaurants);
    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.features).toHaveLength(restaurants.length);
    const first = geojson.features[0];
    expect(first?.geometry.type).toBe('Point');
    expect(first?.geometry.coordinates[0]).toBeGreaterThan(120);
    expect(first?.geometry.coordinates[1]).toBeLessThan(24);
  });

  it('loads valid CCU campus reference landmarks', () => {
    const landmarks = loadCampusLandmarks();
    expect(landmarks.length).toBeGreaterThanOrEqual(3);
    expect(landmarks.some((l) => l.isDefaultOrigin)).toBe(true);
  });
});
