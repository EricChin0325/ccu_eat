import entries from '@data/street-listings.json';
import { evaluateOpeningStatus } from './openingHours';
import { OpeningHoursSchema, RestaurantPhotoSchema } from '../data/schema';
import { getCuisineLabel } from '../data/tagDictionary';
import { normalizeSearchText, type RestaurantSearchState } from '../domain/searchEngine';

const rows: {
  name: string;
  alias: string;
  road: string;
  cuisine: string;
  note: string;
  hours: string;
  meal: number[] | null;
  dishes: string;
  link: string;
  photos: unknown[];
  source: string;
  reviewed: string;
  phone: string | null;
  placeId: string;
  openingHours: unknown;
}[] = entries;
const directory = rows.map((entry) => ({
  ...entry,
  openingHours: OpeningHoursSchema.parse(entry.openingHours),
  photos: entry.photos.map((photo) => RestaurantPhotoSchema.parse(photo)),
  label: entry.cuisine ? getCuisineLabel(entry.cuisine) : '',
}));
export function streetMatches(state: RestaurantSearchState, now = new Date()) {
  if (
    state.favoritesOnly ||
    state.selectedCoreTags.length ||
    state.selectedCuisineSubcategories.length
  )
    return [];
  const terms = normalizeSearchText(state.query).split(' ').filter(Boolean);
  const matches = directory.filter((shop) => {
    if (
      state.openNowOnly &&
      !['open_estimated', 'closing_soon'].includes(evaluateOpeningStatus(shop, now).state)
    )
      return false;
    if (
      state.maxBudget !== null &&
      (!shop.meal || shop.meal[state.strictBudget ? 1 : 0]! > state.maxBudget)
    )
      return false;
    if (
      state.selectedCuisineParents.length &&
      !state.selectedCuisineParents.some((id) => id === shop.cuisine)
    )
      return false;
    const text = normalizeSearchText(
      [shop.name, shop.road, shop.alias, shop.label, shop.dishes].join(' '),
    ).replaceAll(' ', '');
    return terms.every((term) => text.includes(term));
  });
  if (state.sortBy === 'price_asc')
    matches.sort((a, b) => (a.meal?.[0] ?? Infinity) - (b.meal?.[0] ?? Infinity));
  return matches;
}

export type StreetEntry = (typeof directory)[number];
