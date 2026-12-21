import { filterAndSortRestaurants } from './searchEngine';
import { loadProductionRestaurants } from '../data/restaurantRepository';
import { expect, it } from 'vitest';
import { createDefaultSearchState } from './searchEngine';
import { streetMatches } from './streetDirectory';

it('原街道店家已上圖依別名、餐點、路名查找，排除不適用的篩選', () => {
  const base = createDefaultSearchState();
  expect(streetMatches(base)).toHaveLength(0);
  const mapped = (state: typeof base, now?: Date) =>
    filterAndSortRestaurants(loadProductionRestaurants().restaurants.slice(-9), state, now);
  expect(mapped({ ...base, query: '姊妹風味' })[0]?.name).toBe('鍋序');
  expect(mapped({ ...base, query: '富農路 鍋燒' })).toHaveLength(1);
  expect(mapped({ ...base, query: '原味鍋燒意麵', maxBudget: 120 }).map((r) => r.name)).toContain(
    '阿基鍋燒麵（中正大學店）',
  );
  expect(mapped({ ...base, query: '阿基', strictBudget: true, maxBudget: 70 })).toHaveLength(0);
  expect(mapped({ ...base, query: '阿基', strictBudget: true, maxBudget: 80 })).toHaveLength(1);
  expect(mapped({ ...base, query: '七里香', maxBudget: 100 })).toHaveLength(1);
  expect(
    mapped({ ...base, openNowOnly: true, query: '阿基' }, new Date('2026-12-19T12:00:00+08:00')),
  ).toHaveLength(0);
  expect(mapped({ ...base, favoritesOnly: true })).toHaveLength(0);
});
