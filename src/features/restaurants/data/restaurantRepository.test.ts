import { describe, expect, it } from 'vitest';
import {
  formatPriceRange,
  getRestaurantBySlug,
  loadCampusLandmarks,
  loadDiningZones,
  loadPrototypeRestaurants,
  parseRestaurantRecords,
  toDiningZonesGeoJson,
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

  it('converts restaurants to standard RFC 7946 GeoJSON with [lng, lat], priceLabel and isSelected', () => {
    const { restaurants } = loadPrototypeRestaurants();
    const targetId = restaurants[1]?.id ?? null;
    const geojson = toRestaurantsGeoJson(restaurants, targetId);
    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.features).toHaveLength(restaurants.length);
    const first = geojson.features[0];
    expect(first?.geometry.type).toBe('Point');
    expect(first?.geometry.coordinates[0]).toBeGreaterThan(120);
    expect(first?.geometry.coordinates[1]).toBeLessThan(24);
    expect(first?.properties.priceLabel).toBe('$90–$130');
    expect(first?.properties.isSelected).toBe(false);
    expect(geojson.features[1]?.properties.isSelected).toBe(true);
  });

  it('loads valid CCU campus anchor landmarks', () => {
    const landmarks = loadCampusLandmarks();
    expect(landmarks.length).toBeGreaterThanOrEqual(2);
    expect(landmarks.some((l) => l.isDefaultOrigin)).toBe(true);
    expect(landmarks.map((l) => l.name)).toContain('中正大學校門口');
  });

  it('loads verified CCU dining zones (小吃/中吃/大吃) with anchors strictly marked non-listed', () => {
    const zones = loadDiningZones();
    expect(zones).toHaveLength(3);
    expect(zones.map((z) => z.zoneId)).toEqual(['xiaochi', 'zhongchi', 'dachi']);
    expect(zones.map((z) => z.name)).toEqual(['小吃', '中吃', '大吃']);

    // Geographic west-to-east ordering: 小吃 (升學路) < 中吃 (裕農路) < 大吃 (神農路)
    const [xiaochi, zhongchi, dachi] = zones;
    expect(xiaochi!.labelCoordinates.lng).toBeLessThan(zhongchi!.labelCoordinates.lng);
    expect(zhongchi!.labelCoordinates.lng).toBeLessThan(dachi!.labelCoordinates.lng);

    for (const zone of zones) {
      expect(zone.center.lng).toBeGreaterThan(120.46);
      expect(zone.center.lat).toBeGreaterThan(23.55);
      expect(zone.zoom).toBeGreaterThanOrEqual(15.4);
      expect(zone.referenceLandmarks.length).toBeGreaterThanOrEqual(1);
      for (const ref of zone.referenceLandmarks) {
        expect(ref.purpose).toBe('location_anchor_only_not_listed_as_restaurant');
      }
    }

    const zoneGeoJson = toDiningZonesGeoJson(zones);
    expect(zoneGeoJson.type).toBe('FeatureCollection');
    expect(zoneGeoJson.features).toHaveLength(3);
  });
});
