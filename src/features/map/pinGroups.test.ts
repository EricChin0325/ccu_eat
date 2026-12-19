import { it, expect } from 'vitest';
import { loadProductionRestaurants } from '../restaurants/data/restaurantRepository';
import { pinGroups } from './pinGroups';
const shops = loadProductionRestaurants().restaurants;
const project =
  (zoom: number) =>
  ({ lat, lng }: { lat: number; lng: number }) => ({
    x: (lng * 512 * 2 ** zoom) / 360,
    y: (-lat * 512 * 2 ** zoom) / 330,
  });
it('各縮放層級群組分離且店家不重複、不漏列', () => {
  for (const zoom of [12.5, 15, 16.5, 18.5, 20]) {
    const groups = pinGroups(shops, null, project(zoom));
    expect(groups.flatMap((g) => g.shops.map((s) => s.id)).sort()).toEqual(
      shops.map((s) => s.id).sort(),
    );
    for (const a of groups)
      for (const b of groups)
        if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(52);
  }
  expect(pinGroups(shops, null, project(15)).length).toBeLessThan(
    pinGroups(shops, null, project(20)).length,
  );
});
it('最大倍率可選港飲港食、Amina、好味軒，篩選後只保留符合店家，定位不偏移', () => {
  const ids = ['ccu-dachi-gangyin', 'ccu-dachi-amina', 'ccu-dachi-haoweixuan'];
  const group = pinGroups(shops, null, project(20)).find((g) =>
    g.shops.some((s) => s.id === ids[0]),
  )!;
  expect(group.shops.map((s) => s.id)).toEqual(expect.arrayContaining(ids));
  for (const id of ids) {
    const only = group.shops.filter((s) => s.id === id);
    expect(pinGroups(only, null, project(20))[0]!.shops).toEqual(only);
    expect(pinGroups(group.shops, id, project(20))[0]!.center).toEqual(only[0]!.coordinates);
  }
});

it('七里香和豪記大吃在最大倍率各自顯示', () => {
  const groups = pinGroups(shops, null, project(20));
  for (const id of ['ccu-dachi-qilixiang', 'ccu-dachi-haoji-large']) {
    expect(groups.find((g) => g.shops.some((s) => s.id === id))?.shops).toHaveLength(1);
  }
});
