import rawMockRestaurants from '@data/fixtures/mock-restaurants.json';
import { parseRestaurantRecords } from './restaurantRepository';
import type { RestaurantDatasetResult } from './schema';

/**
 * Isolated Data Access Layer for prototype mock fixtures (`data/fixtures/mock-restaurants.json`).
 * Strictly separated from `restaurantRepository.ts` so production bundles (`dist/`) never include mock data.
 */
export function loadPrototypeRestaurants(): RestaurantDatasetResult {
  return parseRestaurantRecords(rawMockRestaurants, { isMockDataset: true });
}
