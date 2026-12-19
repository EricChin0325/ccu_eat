import entries from '@data/street-listings.json';
import { RestaurantPhotoSchema } from '../data/schema';
import { getCuisineLabel } from '../data/tagDictionary';
import { normalizeSearchText, type RestaurantSearchState } from '../domain/searchEngine';

const directory = entries.map((entry) => ({
  ...entry,
  photos: entry.photos.map((photo) => RestaurantPhotoSchema.parse(photo)),
  label: entry.cuisine ? getCuisineLabel(entry.cuisine) : '',
}));
export function streetMatches(state: RestaurantSearchState) {
  if (
    state.openNowOnly ||
    state.favoritesOnly ||
    state.selectedCoreTags.length ||
    state.selectedCuisineSubcategories.length
  )
    return [];
  const terms = normalizeSearchText(state.query).split(' ').filter(Boolean);
  const matches = directory.filter((shop) => {
    if (state.maxBudget !== null && (!shop.meal || shop.meal[1]! > state.maxBudget)) return false;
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
