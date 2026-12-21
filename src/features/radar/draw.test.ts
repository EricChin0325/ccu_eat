import { describe, it, expect } from 'vitest';
import { loadProductionRestaurants } from '../restaurants/data/restaurantRepository';
import {
  createDefaultSearchState,
  filterAndSortRestaurants,
  isRestaurantCurrentlyOpen,
} from '../restaurants/domain/searchEngine';
import { candidates, drawOne, type Round } from './draw';

const shops = loadProductionRestaurants().restaurants;
const now = new Date('2026-12-21T12:00:00+08:00');
const base = createDefaultSearchState();
describe('餐廳雷達', () => {
  it('all published restaurants count once, without a viewport or ranking cutoff', () => {
    const pool = candidates(
      [...shops, ...shops, { ...shops[0]!, id: 'mock', isMockData: true }],
      base,
      [],
      now,
    );
    expect(pool).toHaveLength(58);
    expect(
      pool.map((_, i) => drawOne(pool, undefined, () => (i + 0.5) / pool.length)?.winner.id),
    ).toEqual(pool.map((r) => r.id));
  });
  it('combines cuisine alternatives with budget, time, query and favorites using home semantics', () => {
    const rice = candidates(shops, { ...base, selectedCuisineParents: ['rice'] }, [], now);
    const noodles = candidates(shops, { ...base, selectedCuisineParents: ['noodles'] }, [], now);
    const both = candidates(
      shops,
      { ...base, selectedCuisineParents: ['rice', 'noodles'] },
      [],
      now,
    );
    expect(new Set(both)).toEqual(new Set([...rice, ...noodles]));
    for (const strictBudget of [false, true]) {
      const state = { ...base, maxBudget: 100, strictBudget, openNowOnly: true };
      const pool = candidates(shops, state, [], now);
      expect(pool.length).toBeGreaterThan(0);
      expect(pool.every((r) => isRestaurantCurrentlyOpen(r, now))).toBe(true);
      expect(pool).toEqual(filterAndSortRestaurants(shops, state, now));
      const r = pool[0]!;
      expect(
        candidates(shops, { ...state, favoritesOnly: true, query: r.name }, [r.id], now),
      ).toEqual([r]);
    }
  });
  it('does not assign unknown hours to open now', () => {
    const shop = { ...shops[0]!, openingHours: null };
    expect(candidates([shop], { ...base, openNowOnly: true }, [], now)).toHaveLength(0);
  });
  it('handles zero and one without padding', () => {
    expect(drawOne([], undefined)).toBeNull();
    expect(drawOne(shops.slice(0, 1), undefined)?.winner).toBe(shops[0]);
  });
  it('draws without replacement through reordering and excludes the last winner on restart', () => {
    let round: Round | undefined;
    for (let i = 0; i < shops.length; i++) {
      const next = drawOne(i % 2 ? [...shops].reverse() : shops, round, () => 0)!;
      expect(next.eligible).toHaveLength(shops.length - i);
      expect(round?.drawn ?? []).not.toContain(next.winner.id);
      round = next.round;
    }
    const restart = drawOne(shops, round)!;
    expect(restart.eligible).toHaveLength(shops.length - 1);
    expect(restart.eligible.map((r) => r.id)).not.toContain(round?.drawn.at(-1));
    expect(restart.round.drawn).toHaveLength(1);
  });
  it('rebuilds the round even for a different pool of the same size', () => {
    const old = drawOne(shops.slice(0, 2), undefined, () => 0)!;
    const next = drawOne([shops[0]!, shops[2]!], old.round, () => 0)!;
    expect(next.eligible).toHaveLength(2);
    expect(next.round.drawn).toEqual([shops[0]!.id]);
  });
});
