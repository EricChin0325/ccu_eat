import {
  PUBLIC_PRICE_SOURCE_TYPES,
  type MenuItem,
  type PriceSourceType,
  type PublicPriceSourceType,
  type Restaurant,
} from '../data/schema.ts';

const PUBLIC_SOURCE_SET = new Set<string>(PUBLIC_PRICE_SOURCE_TYPES);

/**
 * Strictly determines whether a price source complies with CCU Eats' In-Store Actual Price Policy.
 * Delivery platforms (Uber Eats / Foodpanda), unverified online ordering, outdated menus,
 * and AI-estimated prices are NEVER eligible for public display, budget filtering, or tag derivation.
 */
export function isPublicPriceSource(
  source: PriceSourceType | string | null | undefined,
): source is PublicPriceSourceType {
  return typeof source === 'string' && PUBLIC_SOURCE_SET.has(source);
}

export interface EffectivePublicMealRange {
  min: number;
  max: number;
  isEstimated: boolean;
  priceSource: PublicPriceSourceType;
  basis: string | null;
  updatedAt: string | null;
  verificationStatus: 'field_verified' | 'web_verified' | 'unverified' | 'conflict' | null;
}

/**
 * Extracts a restaurant's public-eligible in-store meal price range.
 * Returns `null` when price is unknown OR sourced from a prohibited non-public source
 * (delivery platforms, outdated menus, AI estimates).
 * Prototype mock fixtures (`isMockData: true`) may still surface their legacy `typicalMealPrice`
 * strictly for isolated prototype tests.
 */
export function getPublicMealRange(
  restaurant: Pick<Restaurant, 'pricing' | 'typicalMealPrice'> & { isMockData?: boolean },
): EffectivePublicMealRange | null {
  const range = restaurant.pricing?.typicalMealRange;
  if (
    range &&
    Number.isInteger(range.min) &&
    range.min > 0 &&
    Number.isInteger(range.max) &&
    range.max >= range.min &&
    isPublicPriceSource(range.priceSource)
  ) {
    return {
      min: range.min,
      max: range.max,
      isEstimated: range.isEstimated,
      priceSource: range.priceSource,
      basis: range.basis ?? null,
      updatedAt: range.updatedAt ?? null,
      verificationStatus: range.verificationStatus ?? null,
    };
  }

  // Prototype fixtures in data/fixtures/ (isMockData: true) are strictly isolated from production.
  if (restaurant.isMockData && restaurant.typicalMealPrice) {
    const legacy = restaurant.typicalMealPrice;
    if (legacy.min > 0 && legacy.max >= legacy.min) {
      return {
        min: legacy.min,
        max: legacy.max,
        isEstimated: false,
        priceSource: 'in_store_verified',
        basis: null,
        updatedAt: null,
        verificationStatus: 'unverified',
      };
    }
  }

  return null;
}

/**
 * Checks whether an individual menu item's price may be displayed publicly.
 * Requires a positive integer price AND an explicit public-eligible in-store priceSource.
 */
export function isPublicMenuItemPrice(
  item: Pick<MenuItem, 'price' | 'priceSource'>,
): item is Pick<MenuItem, 'priceSource'> & { price: number } {
  return (
    typeof item.price === 'number' &&
    Number.isInteger(item.price) &&
    item.price > 0 &&
    isPublicPriceSource(item.priceSource)
  );
}

/**
 * Task 003 budget filter helper (PO-confirmed upper-bound rule):
 * - Evaluates ONLY valid public in-store meal price ranges (`getPublicMealRange`).
 * - Compares `typicalMealRange.max <= budget.max` (inclusive); a restaurant whose range is $80–$120
 *   matches "$150 內" and "$120 內", but does NOT match "$100 內".
 * - Unknown or delivery-sourced prices NEVER match any finite budget filter and are NEVER treated as $0.
 */
export function matchesPublicBudgetFilter(
  restaurant: Pick<Restaurant, 'pricing' | 'typicalMealPrice'>,
  budget: { min?: number; max?: number },
): boolean {
  const range = getPublicMealRange(restaurant);
  if (!range) return false;
  if (typeof budget.max === 'number' && range.max > budget.max) return false;
  if (typeof budget.min === 'number' && range.max < budget.min) return false;
  return true;
}

/**
 * Task 003 price comparator (aligned with budget upper-bound rule):
 * - Always places restaurants with unknown / non-public prices AFTER restaurants with known public prices,
 *   regardless of ascending or descending sort order.
 * - Sorts known prices by `typicalMealRange.max`, with `typicalMealRange.min` as secondary tie-breaker.
 */
export function compareRestaurantsByPublicPrice(
  a: Pick<Restaurant, 'pricing' | 'typicalMealPrice'>,
  b: Pick<Restaurant, 'pricing' | 'typicalMealPrice'>,
  direction: 'asc' | 'desc' = 'asc',
): number {
  const rangeA = getPublicMealRange(a);
  const rangeB = getPublicMealRange(b);
  if (!rangeA && !rangeB) return 0;
  if (!rangeA) return 1;
  if (!rangeB) return -1;

  const maxDiff = rangeA.max - rangeB.max;
  if (maxDiff !== 0) {
    return direction === 'asc' ? maxDiff : -maxDiff;
  }
  const minDiff = rangeA.min - rangeB.min;
  return direction === 'asc' ? minDiff : -minDiff;
}

/**
 * Guardrail for future student-need tags (e.g., 「平價」「百元內」):
 * Only allows budget tag derivation from verified public in-store pricing, never delivery prices.
 */
export function canDeriveBudgetTag(
  restaurant: Pick<Restaurant, 'pricing' | 'typicalMealPrice'>,
  maxBudget: number,
): boolean {
  const range = getPublicMealRange(restaurant);
  if (!range) return false;
  return range.max <= maxBudget;
}
