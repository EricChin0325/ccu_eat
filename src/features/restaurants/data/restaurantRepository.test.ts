import { describe, expect, it } from 'vitest';
import { loadPrototypeRestaurants } from './mockRepository';
import {
  formatPriceRange,
  getRestaurantBySlug,
  getRestaurantDisplayName,
  getRestaurantSearchableNames,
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
    expect(first.restaurants.length).toBe(58);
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
    expect(
      getRestaurantBySlug(result.restaurants, 'pinwei-ccu')?.pricing?.typicalMealRange,
    ).toMatchObject({ min: 70, max: 90 });
    expect(getRestaurantBySlug(result.restaurants, 'yang-ccu')?.hoursSummary).toContain(
      '17:00–02:00',
    );
    expect(partial?.contact.phone).toBe('05-272-3486');
    expect(getRestaurantBySlug(result.restaurants, 'nanfang-ccu')?.contact.phone).toBeNull();
    expect(formatPriceRange(partial?.typicalMealPrice)).toBe('店內價格待更新');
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

  it('converts production restaurants to standard RFC 7946 GeoJSON with [lng, lat], right-side labels, and displays only verified in-store prices', () => {
    const { restaurants } = loadProductionRestaurants();
    const abao = getRestaurantBySlug(restaurants, 'abao-ccu')!;
    const unknown = {
      ...getRestaurantBySlug(restaurants, 'pinwei-ccu')!,
      pricing: null,
      typicalMealPrice: null,
    };
    const geojson = toRestaurantsGeoJson(restaurants, abao.id);
    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.features).toHaveLength(restaurants.length);
    const abaoFeature = geojson.features.find((f) => f.properties.id === abao.id);
    expect(abaoFeature?.geometry.type).toBe('Point');
    expect(abaoFeature?.geometry.coordinates[0]).toBeGreaterThan(120);
    expect(abaoFeature?.geometry.coordinates[1]).toBeLessThan(24);
    // Delivery reference prices are strictly excluded from public map labels
    expect(abaoFeature?.properties.hasPrice).toBe(true);
    expect(abaoFeature?.properties.priceLabel).toBe('$75–$120');
    expect(abaoFeature?.properties.isSelected).toBe(true);
    expect(abaoFeature?.properties.shortName.length).toBeLessThanOrEqual(10);
    expect(abaoFeature?.properties.displayName.length).toBeLessThanOrEqual(14);

    // Verified in-store price emits hasPrice=true and clean priceLabel without delivery suffixes
    const verifiedClone = structuredClone(abao);
    verifiedClone.pricing = {
      currency: 'TWD',
      minItemPrice: 35,
      typicalMealRange: {
        min: 60,
        max: 95,
        isEstimated: false,
        priceSource: 'field_menu_photo',
        basis: '實地拍攝門市菜單',
        updatedAt: '2026-12-02',
      },
    };
    const verifiedGeo = toRestaurantsGeoJson([verifiedClone, unknown], verifiedClone.id);
    expect(verifiedGeo.features[0]?.properties.hasPrice).toBe(true);
    expect(verifiedGeo.features[0]?.properties.priceLabel).toBe('$60–$95');
    expect(verifiedGeo.features[1]?.properties.hasPrice).toBe(false);
    expect(verifiedGeo.features[1]?.properties.priceLabel).toBe('');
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

  it('uses curated concise displayName for map/list/preview while preserving full official name and searchable aliases (Task 002.2)', () => {
    const { restaurants } = loadProductionRestaurants();

    // Every production restaurant has an explicit curated displayName
    for (const r of restaurants) {
      expect(r.displayName, `Missing curated displayName for ${r.id}`).toBeTruthy();
      expect(getRestaurantDisplayName(r)).toBe(r.displayName);
    }

    const morningHill = getRestaurantBySlug(restaurants, 'morning-hill-ccu')!;
    const lamorning = getRestaurantBySlug(restaurants, 'lamorning-ccu')!;
    const presotea = getRestaurantBySlug(restaurants, 'presotea-ccu')!;
    const abao = getRestaurantBySlug(restaurants, 'abao-ccu')!;

    expect(morningHill.name).toBe('早安山丘（嘉義中正大學店）');
    expect(getRestaurantDisplayName(morningHill)).toBe('早安山丘');
    expect(lamorning.name).toBe('晨間廚房（民雄中正大學店）');
    expect(getRestaurantDisplayName(lamorning)).toBe('晨間廚房');
    expect(presotea.name).toBe('鮮茶道（中正大學店）');
    expect(getRestaurantDisplayName(presotea)).toBe('鮮茶道');
    expect(abao.name).toBe('A-bao 阿寶早午餐（民雄中正大學店）');
    expect(getRestaurantDisplayName(abao)).toBe('A-bao 阿寶早午餐');

    // Searchable names combine official name, concise displayName, and aliases without duplicates
    const abaoSearch = getRestaurantSearchableNames(abao);
    expect(abaoSearch).toContain('A-bao 阿寶早午餐（民雄中正大學店）');
    expect(abaoSearch).toContain('A-bao 阿寶早午餐');
    expect(abaoSearch).toContain('A-bao 中正店');
    expect(abaoSearch).toContain('阿寶早餐');

    // GeoJSON feeds concise displayName to map labels while retaining full official name
    const geo = toRestaurantsGeoJson([morningHill, abao], abao.id);
    expect(geo.features[0]?.properties.name).toBe('早安山丘（嘉義中正大學店）');
    expect(geo.features[0]?.properties.displayName).toBe('早安山丘');
    expect(geo.features[0]?.properties.shortName).toBe('早安山丘');
    expect(geo.features[1]?.properties.name).toBe('A-bao 阿寶早午餐（民雄中正大學店）');
    expect(geo.features[1]?.properties.displayName).toBe('A-bao 阿寶早午餐');

    // Fallback to official name if displayName is absent (never blind-strips parentheses)
    expect(
      getRestaurantDisplayName({
        name: '某店（特殊招牌括號）',
        displayName: null,
      }),
    ).toBe('某店（特殊招牌括號）');
  });
});
