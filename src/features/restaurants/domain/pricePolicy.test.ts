import { describe, expect, it } from 'vitest';
import {
  canDeriveBudgetTag,
  compareRestaurantsByPublicPrice,
  getPublicMealRange,
  isPublicMenuItemPrice,
  isPublicPriceSource,
  matchesPublicBudgetFilter,
} from './pricePolicy';
import {
  formatRestaurantPrice,
  loadDiningZones,
  loadProductionRestaurants,
  toRestaurantsGeoJson,
} from '../data/restaurantRepository';
import { validateRestaurantDataset } from './dataValidator';

describe('In-Store Actual Price Policy (pricePolicy.ts)', () => {
  it('accepts only the 5 approved in-store price sources (+ in_store_verified) and rejects delivery/outdated/AI sources', () => {
    expect(isPublicPriceSource('field_menu_photo')).toBe(true);
    expect(isPublicPriceSource('merchant_provided')).toBe(true);
    expect(isPublicPriceSource('official_store_menu')).toBe(true);
    expect(isPublicPriceSource('official_pickup_verified')).toBe(true);
    expect(isPublicPriceSource('recent_public_in_store_ref')).toBe(true);
    expect(isPublicPriceSource('in_store_verified')).toBe(true);

    expect(isPublicPriceSource('delivery_reference')).toBe(false);
    expect(isPublicPriceSource('online_unverified')).toBe(false);
    expect(isPublicPriceSource('outdated_menu')).toBe(false);
    expect(isPublicPriceSource('ai_estimated')).toBe(false);
    expect(isPublicPriceSource('estimated')).toBe(false);
    expect(isPublicPriceSource(null)).toBe(false);
    expect(isPublicPriceSource(undefined)).toBe(false);
  });

  it('suppresses delivery_reference, outdated_menu, and ai_estimated from getPublicMealRange and menu item prices', () => {
    const deliveryStore = {
      pricing: {
        currency: 'TWD' as const,
        minItemPrice: 55,
        typicalMealRange: {
          min: 55,
          max: 110,
          isEstimated: true,
          priceSource: 'delivery_reference' as const,
        },
      },
      typicalMealPrice: { min: 55, max: 110, currency: 'TWD' as const },
    };
    expect(getPublicMealRange(deliveryStore)).toBeNull();
    expect(formatRestaurantPrice(deliveryStore)).toBe('店內價格待更新');
    expect(formatRestaurantPrice(deliveryStore)).not.toContain('$0');
    expect(formatRestaurantPrice(deliveryStore)).not.toContain('外送');

    expect(isPublicMenuItemPrice({ price: 95, priceSource: 'delivery_reference' })).toBe(false);
    expect(isPublicMenuItemPrice({ price: 190, priceSource: 'outdated_menu' })).toBe(false);
    expect(isPublicMenuItemPrice({ price: 120, priceSource: null })).toBe(false);
    expect(isPublicMenuItemPrice({ price: 85, priceSource: 'field_menu_photo' })).toBe(true);
    expect(isPublicMenuItemPrice({ price: 75, priceSource: 'official_store_menu' })).toBe(true);
  });

  it('enforces future Task 003 budget filter, sorting, and budget-tag guardrails for unknown and delivery prices', () => {
    const cheapVerified = {
      pricing: {
        currency: 'TWD' as const,
        typicalMealRange: {
          min: 70,
          max: 95,
          isEstimated: false,
          priceSource: 'field_menu_photo' as const,
        },
      },
      typicalMealPrice: null,
    };
    const midVerified = {
      pricing: {
        currency: 'TWD' as const,
        typicalMealRange: {
          min: 140,
          max: 190,
          isEstimated: false,
          priceSource: 'merchant_provided' as const,
        },
      },
      typicalMealPrice: null,
    };
    const unknownStore = { pricing: null, typicalMealPrice: null };
    const deliveryOnly = {
      pricing: {
        currency: 'TWD' as const,
        typicalMealRange: {
          min: 50,
          max: 80,
          isEstimated: true,
          priceSource: 'delivery_reference' as const,
        },
      },
      typicalMealPrice: null,
    };

    const crossThresholdVerified = {
      pricing: {
        currency: 'TWD' as const,
        typicalMealRange: {
          min: 80,
          max: 120,
          isEstimated: false,
          priceSource: 'field_menu_photo' as const,
        },
      },
      typicalMealPrice: null,
    };
    const sameMaxHigherMin = {
      pricing: {
        currency: 'TWD' as const,
        typicalMealRange: {
          min: 100,
          max: 120,
          isEstimated: false,
          priceSource: 'official_store_menu' as const,
        },
      },
      typicalMealPrice: null,
    };

    // Unknown and delivery prices NEVER match any budget filter or derive 「百元內」
    expect(matchesPublicBudgetFilter(unknownStore, { max: 100 })).toBe(false);
    expect(matchesPublicBudgetFilter(deliveryOnly, { max: 100 })).toBe(false);
    expect(matchesPublicBudgetFilter(cheapVerified, { max: 100 })).toBe(true);
    expect(matchesPublicBudgetFilter(midVerified, { max: 100 })).toBe(false);

    expect(matchesPublicBudgetFilter(crossThresholdVerified, { max: 100, strict: true })).toBe(
      false,
    );
    expect(matchesPublicBudgetFilter(crossThresholdVerified, { max: 100 })).toBe(true);
    expect(matchesPublicBudgetFilter(crossThresholdVerified, { max: 120 })).toBe(true);
    expect(matchesPublicBudgetFilter(crossThresholdVerified, { max: 150 })).toBe(true);

    expect(canDeriveBudgetTag(unknownStore, 100)).toBe(false);
    expect(canDeriveBudgetTag(deliveryOnly, 100)).toBe(false);
    expect(canDeriveBudgetTag(cheapVerified, 100)).toBe(true);

    // Price sort ALWAYS places unknown/delivery after known prices, sorts by max then min tie-break
    const ascSorted = [
      unknownStore,
      midVerified,
      sameMaxHigherMin,
      deliveryOnly,
      crossThresholdVerified,
      cheapVerified,
    ].sort((a, b) => compareRestaurantsByPublicPrice(a, b, 'asc'));
    expect(ascSorted[0]).toBe(cheapVerified);
    expect(ascSorted[1]).toBe(crossThresholdVerified);
    expect(ascSorted[2]).toBe(sameMaxHigherMin);
    expect(ascSorted[3]).toBe(midVerified);

    const descSorted = [unknownStore, cheapVerified, deliveryOnly, midVerified].sort((a, b) =>
      compareRestaurantsByPublicPrice(a, b, 'desc'),
    );
    expect(descSorted[0]).toBe(midVerified);
    expect(descSorted[1]).toBe(cheapVerified);
  });

  it('rejects delivery_reference or outdated_menu prices in validateRestaurantDataset with fatal errors', () => {
    const { restaurants } = loadProductionRestaurants();
    const diningZones = loadDiningZones();
    const polluted = structuredClone(restaurants);
    polluted[0]!.pricing = {
      currency: 'TWD',
      minItemPrice: 55,
      typicalMealRange: {
        min: 55,
        max: 110,
        isEstimated: true,
        priceSource: 'delivery_reference',
        basis: 'Uber Eats',
      },
    };
    const res = validateRestaurantDataset({
      diningZonesRaw: diningZones,
      restaurantsRaw: polluted,
    });
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === 'PROHIBITED_PUBLIC_PRICE_SOURCE')).toBe(true);
  });

  it('guarantees zero delivery prices or $0 appear in production restaurants GeoJSON and list formatters', () => {
    const { restaurants } = loadProductionRestaurants();
    const geo = toRestaurantsGeoJson(restaurants);
    for (const f of geo.features) {
      expect(f.properties.priceLabel).not.toContain('外送');
      expect(f.properties.priceLabel).not.toContain('$0');
      if (!f.properties.hasPrice) {
        expect(f.properties.priceLabel).toBe('');
      }
    }
    for (const r of restaurants) {
      const text = formatRestaurantPrice(r);
      expect(text).not.toContain('外送');
      expect(text).not.toContain('$0');
    }
  });
});
