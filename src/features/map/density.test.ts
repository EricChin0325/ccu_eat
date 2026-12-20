import { it, expect } from 'vitest';
import {
  loadProductionRestaurants,
  toRestaurantsGeoJson,
} from '../restaurants/data/restaurantRepository';
import { layoutPins, nearbyIds } from './density';
const shops = loadProductionRestaurants().restaurants;
const projection =
  (z: number) =>
  ([lng, lat]: [number, number]) => ({
    x: (lng * 512 * 2 ** z) / 360,
    y: (-lat * 512 * 2 ** z) / 330,
  });
for (const zoom of [12.5, 15, 16, 18.5]) {
  it('所有地標可選且平移穩定 ' + zoom, () => {
    const project = projection(zoom);
    const data = toRestaurantsGeoJson(shops);
    const pins = layoutPins(data, project, zoom).features;
    const shift = layoutPins(data, (p) => ({ x: project(p).x + 90, y: project(p).y - 60 }), zoom);
    expect(shift.features).toEqual(pins);
    const seen: string[] = [];
    for (const pin of pins) {
      const { x, y } = project(pin.geometry.coordinates);
      const { members, tier } = pin.properties;
      const ids = nearbyIds(pins, project, {
        x,
        y: y - (['name', 'detail'].includes(tier) ? 14 : 0),
      });
      expect(ids).toEqual(expect.arrayContaining(members.split('|')));
      seen.push(...members.split('|'));
    }
    expect(seen.sort()).toEqual(shops.map((s) => s.id).sort());
  });
}
it('共址篩選、選取優先與放大恢復名稱', () => {
  const near = shops.filter((s) => s.address?.includes('神農一街10號附5號'));
  const project = projection(18.5);
  expect(near).toHaveLength(2);
  expect(layoutPins(toRestaurantsGeoJson(near), project, 18.5).features[0]!.properties.count).toBe(
    2,
  );
  for (const shop of near) {
    const data = layoutPins(toRestaurantsGeoJson(near, shop.id), project, 18.5);
    expect(data.features[0]!.properties).toMatchObject({ tier: 'selected', id: shop.id });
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

it('視覺分離與觸控半徑分開，遠景保留可讀價格', () => {
  const data = toRestaurantsGeoJson(shops.filter((s) => s.address?.includes('神農一街10號附5號')));
  const project = ([lng]: [number, number]) => ({ x: lng > 120.47245135 ? 211 : 200, y: 200 });
  const pins = layoutPins(data, project, 13, 400, 500).features;
  expect(pins).toHaveLength(2);
  expect(pins.every((f) => f.properties.tier === 'detail')).toBe(true);
  expect(pins.some((f) => !f.properties.pin)).toBe(true);
  expect(nearbyIds(pins, project, { x: 205, y: 200 })).toHaveLength(2);
  const group = layoutPins(data, () => ({ x: 200, y: 200 }), 18.5, 400, 500).features;
  expect(group).toHaveLength(1);
  expect(group[0]!.properties).toMatchObject({ tier: 'detail', showBadge: true, count: 2 });
});
it('擁擠位置向上下方找空間，標籤不超出畫面', () => {
  const data = toRestaurantsGeoJson(shops.filter((s) => s.id === 'ccu-dachi-gangyin'));
  const p = layoutPins(data, () => ({ x: 60, y: 180 }), 16, 120, 360).features[0]!.properties;
  expect(p.dx).toBe(0);
  expect(p.dy).not.toBe(0);
  expect(p.tier).toBe('detail');
});
