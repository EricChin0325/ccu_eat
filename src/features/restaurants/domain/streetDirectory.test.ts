import { expect, it } from 'vitest';
import { createDefaultSearchState } from './searchEngine';
import { streetMatches } from './streetDirectory';

it('未定位店家依別名、餐點、路名查找，排除不適用的篩選', () => {
  const base = createDefaultSearchState();
  expect(streetMatches(base)).toHaveLength(25);
  expect(streetMatches({ ...base, query: '早參' })[0]?.name).toBe('早叄早午餐');
  expect(streetMatches({ ...base, query: '富農路 鍋燒' })).toHaveLength(1);
  expect(
    streetMatches({ ...base, query: '原味鍋燒意麵', maxBudget: 120 }).map((r) => r.name),
  ).toContain('阿基鍋燒麵（中正大學店）');
  expect(streetMatches({ ...base, query: '阿基', maxBudget: 110 })).toHaveLength(0);
  expect(streetMatches({ ...base, query: '七里香', maxBudget: 100 })).toHaveLength(0);
  expect(streetMatches({ ...base, openNowOnly: true })).toHaveLength(0);
  expect(streetMatches({ ...base, favoritesOnly: true })).toHaveLength(0);
});
