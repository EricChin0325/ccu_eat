import { describe, it, expect } from 'vitest';
import {
  loadProductionRestaurants,
  toRestaurantsGeoJson,
} from '../restaurants/data/restaurantRepository';
import { layoutPins, nearbyIds } from './density';
import { formatMapPriceLabel, getMapRestaurantNames, sanitizeMapRestaurantName } from './mapLabels';

const shops = loadProductionRestaurants().restaurants;
const projection =
  (z: number) =>
  ([lng, lat]: [number, number]) => ({
    x: (lng * 512 * 2 ** z) / 360,
    y: (-lat * 512 * 2 ** z) / 330,
  });

describe('地圖簡稱與精簡價格格式化 (mapLabels.ts)', () => {
  it('將冗長分店與雙語店名簡化為適合地圖閱讀的簡稱，且不改動正式資料', () => {
    const byId = new Map(shops.map((s) => [s.id, s]));
    expect(getMapRestaurantNames(byId.get('ccu-dachi-simple-fit')!).primary).toBe('Simple Fit');
    expect(getMapRestaurantNames(byId.get('ccu-dachi-camellia')!).primary).toBe('白色山茶');
    expect(getMapRestaurantNames(byId.get('ccu-extended_area-haole')!).primary).toBe('早餐好樂');
    expect(getMapRestaurantNames(byId.get('ccu-dachi-sufood')!).primary).toBe('蔬芙');
    expect(getMapRestaurantNames(byId.get('ccu-zhongchi-abao')!).primary).toBe('阿寶早午餐');
    expect(getMapRestaurantNames(byId.get('ccu-dachi-chillbowl')!).primary).toBe('笑杯');
    expect(getMapRestaurantNames(byId.get('ccu-dachi-banyan')!).primary).toBe('榕樹下肉羹');
    expect(getMapRestaurantNames(byId.get('ccu-extended_area-jin21')!).primary).toBe('21金小火鍋');

    // Official data remains intact
    expect(byId.get('ccu-dachi-simple-fit')!.name).toBe('Simple Fit 簡單瘦．健身餐');
    expect(byId.get('ccu-dachi-camellia')!.name).toBe('白色山茶 Coffee & Tea');
  });

  it('未知未來新店自動移除括號分店與重複英文字尾，並精簡地圖價格字串', () => {
    expect(sanitizeMapRestaurantName('中正拉麵（民雄中正大學店）')).toBe('中正拉麵');
    expect(sanitizeMapRestaurantName('森丘茶飲 Forest Tea')).toBe('森丘茶飲');
    const presotea = shops.find((s) => s.id === 'ccu-dachi-presotea')!;
    expect(formatMapPriceLabel(presotea)).toBe('$45–$70');
  });
});

describe('地圖智慧排版與重疊點位 (density.ts)', () => {
  for (const zoom of [12.5, 15, 16, 18.5]) {
    it('所有地標可選、僅選取態用水滴圖釘且平移穩定 ' + zoom, () => {
      const project = projection(zoom);
      const data = toRestaurantsGeoJson(shops);
      const pins = layoutPins(data, project, zoom).features;
      const shift = layoutPins(data, (p) => ({ x: project(p).x + 90, y: project(p).y - 60 }), zoom);
      expect(shift.features).toEqual(pins);
      expect(pins.every((f) => f.properties.pin === false)).toBe(true);

      const seen: string[] = [];
      for (const pin of pins) {
        const { x, y } = project(pin.geometry.coordinates);
        const { members } = pin.properties;
        const ids = nearbyIds(pins, project, { x, y });
        expect(ids).toEqual(expect.arrayContaining(members.split('|')));
        seen.push(...members.split('|'));
      }
      expect(seen.sort()).toEqual(shops.map((s) => s.id).sort());
    });
  }

  it('共址顯示輕量堆疊圓點、選取態升級為水滴圖釘且放大提高名稱覆蓋率', () => {
    const near = shops.filter((s) => s.address?.includes('神農一街10號附5號'));
    const project = projection(18.5);
    expect(near).toHaveLength(2);
    const stacked = layoutPins(toRestaurantsGeoJson(near), project, 18.5).features[0]!.properties;
    expect(stacked.count).toBe(2);
    expect(stacked.isStacked).toBe(true);
    expect(stacked.pin).toBe(false);

    for (const shop of near) {
      const data = layoutPins(toRestaurantsGeoJson(near, shop.id), project, 18.5);
      expect(data.features[0]!.properties).toMatchObject({
        tier: 'selected',
        pin: true,
        id: shop.id,
      });
      expect(
        layoutPins(toRestaurantsGeoJson([shop]), project, 18.5).features[0]!.properties.members,
      ).toBe(shop.id);
    }

    const names = (z: number) =>
      layoutPins(toRestaurantsGeoJson(shops), projection(z), z).features.filter((f) =>
        ['detail', 'name'].includes(f.properties.tier),
      );
    expect(names(18.5).length).toBeGreaterThan(names(15).length);
  });

  it('視覺分離與觸控半徑分開，使用四向緊貼對齊並避開重要地標障礙區', () => {
    const data = toRestaurantsGeoJson(
      shops.filter((s) => s.address?.includes('神農一街10號附5號')),
    );
    const project = ([lng]: [number, number]) => ({ x: lng > 120.47245135 ? 211 : 200, y: 200 });
    const pins = layoutPins(data, project, 15.8, 400, 500).features;
    expect(pins).toHaveLength(2);
    expect(pins.every((f) => f.properties.tier === 'detail')).toBe(true);
    expect(pins.every((f) => !f.properties.pin)).toBe(true);
    expect(nearbyIds(pins, project, { x: 205, y: 200 })).toHaveLength(2);

    // Blocking right side with a landmark/zone obstacle forces label to choose another cardinal side
    const single = toRestaurantsGeoJson(shops.filter((s) => s.id === 'ccu-dachi-gangyin'));
    const blockedRight = layoutPins(single, () => ({ x: 200, y: 200 }), 16, 400, 500, {
      obstacles: [[206, 175, 310, 225]],
    }).features[0]!.properties;
    expect(blockedRight.anchor).toBe('right');
    expect(blockedRight.justify).toBe('right');
    expect(blockedRight.dx).toBeLessThan(0);
    expect(blockedRight.dy).toBe(0);
  });

  it('擁擠位置向上下方找空間，標籤不超出畫面', () => {
    const data = toRestaurantsGeoJson(shops.filter((s) => s.id === 'ccu-dachi-gangyin'));
    const p = layoutPins(data, () => ({ x: 60, y: 180 }), 16, 120, 360).features[0]!.properties;
    expect(p.dx).toBe(0);
    expect(p.dy).not.toBe(0);
    expect(p.justify).toBe('center');
    expect(p.tier).toBe('detail');
  });
});
