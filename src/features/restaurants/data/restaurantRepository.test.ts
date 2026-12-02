import { describe, expect, it } from 'vitest';
import { loadPrototypeRestaurants } from './mockRepository';
import {
  formatPriceRange,
  getRestaurantBySlug,
  loadCampusLandmarks,
  loadDiningZones,
  loadProductionRestaurants,
  parseRestaurantRecords,
  toDiningZonesGeoJson,
  toRestaurantsGeoJson,
} from './restaurantRepository';

describe('restaurantRepository', () => {
  it('loads and memoizes the verified production CCU restaurant dataset cleanly with zero mock items', () => {
    const first = loadProductionRestaurants();
    const second = loadProductionRestaurants();

    // Singleton cache prevents repeated Zod parsing across routes
    expect(first).toBe(second);
    expect(first.isUsingMockDataset).toBe(false);
    expect(first.invalidCount).toBe(0);
    expect(first.warnings).toHaveLength(0);
    expect(first.restaurants.length).toBe(15);
    expect(first.restaurants.every((r) => !r.isMockData)).toBe(true);
  });

  it('keeps prototype mock fixtures strictly isolated in mockRepository', () => {
    const result = loadPrototypeRestaurants();
    expect(result.isUsingMockDataset).toBe(true);
    expect(result.invalidCount).toBe(0);
    expect(result.warnings).toHaveLength(0);
    expect(result.restaurants.length).toBeGreaterThanOrEqual(5);
    expect(result.restaurants.every((r) => r.isMockData)).toBe(true);
  });

  it('allows missing/unknown optional fields without fabricating defaults', () => {
    const result = loadProductionRestaurants();
    const partial = getRestaurantBySlug(result.restaurants, 'maixiangbao-ccu');
    expect(partial).toBeDefined();
    expect(partial?.pricing).toBeNull();
    expect(partial?.hoursSummary).toBeNull();
    expect(partial?.contact.phone).toBeNull();
    expect(formatPriceRange(partial?.typicalMealPrice)).toBe('價位待查證');
  });

  it('isolates malformed records and strips mock records when parsing production data', () => {
    const nonArray = parseRestaurantRecords({ unexpected: true }, { isMockDataset: false });
    expect(nonArray.restaurants).toEqual([]);
    expect(nonArray.invalidCount).toBe(1);
    expect(nonArray.warnings).toHaveLength(1);

    const mixed = parseRestaurantRecords(
      [
        {
          id: 'valid-1',
          slug: 'valid-1',
          isMockData: false,
          name: '合法筆數',
          zone: 'dachi',
          coordinates: { lng: 120.47, lat: 23.56 },
          provenance: { sourceLabel: '單元測試', lastVerifiedAt: '2026-12-01' },
        },
        {
          id: 'mock-leak',
          slug: 'mock-leak',
          isMockData: true,
          name: '[測試] 不應混入正式資料',
          zone: 'dachi',
          coordinates: { lng: 120.47, lat: 23.56 },
          provenance: { sourceLabel: '單元測試' },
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
      { isMockDataset: false },
    );

    expect(mixed.restaurants).toHaveLength(1);
    expect(mixed.restaurants[0]?.id).toBe('valid-1');
    expect(mixed.invalidCount).toBe(3);
    expect(mixed.warnings).toHaveLength(3);
  });

  it('converts production restaurants to standard RFC 7946 GeoJSON with [lng, lat], right-side labels, and omits unknown priceLabel', () => {
    const { restaurants } = loadProductionRestaurants();
    const abao = getRestaurantBySlug(restaurants, 'abao-ccu')!;
    const maixiangbao = getRestaurantBySlug(restaurants, 'maixiangbao-ccu')!;
    const geojson = toRestaurantsGeoJson(restaurants, abao.id);
    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.features).toHaveLength(restaurants.length);
    const abaoFeature = geojson.features.find((f) => f.properties.id === abao.id);
    expect(abaoFeature?.geometry.type).toBe('Point');
    expect(abaoFeature?.geometry.coordinates[0]).toBeGreaterThan(120);
    expect(abaoFeature?.geometry.coordinates[1]).toBeLessThan(24);
    expect(abaoFeature?.properties.hasPrice).toBe(true);
    expect(abaoFeature?.properties.priceLabel).toBe('$55–$110 外送參考');
    expect(abaoFeature?.properties.isSelected).toBe(true);
    expect(abaoFeature?.properties.shortName.length).toBeLessThanOrEqual(10);
    expect(abaoFeature?.properties.displayName.length).toBeLessThanOrEqual(14);

    // Unknown price restaurants emit hasPrice=false and empty priceLabel so map markers omit 2nd line cleanly
    const unknownPriceFeature = geojson.features.find((f) => f.properties.id === maixiangbao.id);
    expect(unknownPriceFeature?.properties.hasPrice).toBe(false);
    expect(unknownPriceFeature?.properties.priceLabel).toBe('');
  });

  it('loads valid CCU campus anchor landmarks', () => {
    const landmarks = loadCampusLandmarks();
    expect(landmarks.length).toBeGreaterThanOrEqual(2);
    expect(landmarks.some((l) => l.isDefaultOrigin)).toBe(true);
    expect(landmarks.map((l) => l.name)).toContain('中正大學校門口');
  });

  it('loads verified CCU dining zones (小吃/中吃/大吃) with GeoJSON polygons and anchors', () => {
    const zones = loadDiningZones();
    expect(zones).toHaveLength(3);
    expect(zones.map((z) => z.zoneId)).toEqual(['xiaochi', 'zhongchi', 'dachi']);
    expect(zones.map((z) => z.name)).toEqual(['小吃', '中吃', '大吃']);

    // Geographic west-to-east ordering: 小吃 < 中吃 < 大吃
    const [xiaochi, zhongchi, dachi] = zones;
    expect(xiaochi!.labelCoordinates.lng).toBeLessThan(zhongchi!.labelCoordinates.lng);
    expect(zhongchi!.labelCoordinates.lng).toBeLessThan(dachi!.labelCoordinates.lng);

    for (const zone of zones) {
      expect(zone.geometry.type).toBe('Polygon');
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
