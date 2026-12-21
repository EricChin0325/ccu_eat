import type { Restaurant } from '../restaurants/data/schema';
import {
  filterAndSortRestaurants,
  type RestaurantSearchState,
} from '../restaurants/domain/searchEngine';

export function candidates(
  restaurants: readonly Restaurant[],
  filters: RestaurantSearchState,
  favorites: readonly string[],
  now: Date,
) {
  const matches = filterAndSortRestaurants(restaurants, filters, now, undefined, {
    favoriteIds: favorites,
  });
  return [
    ...new Map(
      matches
        .filter(
          (r) =>
            !r.isMockData &&
            r.operatingStatus !== 'permanently_closed' &&
            r.operatingStatus !== 'temporarily_closed',
        )
        .map((r) => [r.id, r]),
    ).values(),
  ];
}

export interface Round {
  key: string;
  drawn: string[];
}

export function poolKey(pool: readonly Restaurant[]) {
  return JSON.stringify(pool.map((r) => r.id).sort());
}

// Each rank occupies exactly one interval of equal length, independent of map rendering.
export function drawOne(
  pool: readonly Restaurant[],
  previous: Round | undefined,
  random = Math.random,
) {
  const key = poolKey(pool);
  const history = previous?.key === key ? previous.drawn : [];
  const seen = new Set(history);
  const restart = seen.size === pool.length;
  const eligible = pool.filter((r) =>
    restart ? pool.length === 1 || r.id !== history.at(-1) : !seen.has(r.id),
  );
  if (!eligible.length) return null;
  const winner = eligible[Math.floor(random() * eligible.length)]!;
  const drawn = restart ? [winner.id] : [...history, winner.id];
  return { winner, eligible, round: { key, drawn }, total: pool.length };
}
export type Draw = NonNullable<ReturnType<typeof drawOne>>;
