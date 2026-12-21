import { describe, expect, it } from 'vitest';
import { loadProductionRestaurants } from '../data/restaurantRepository';
import {
  buildBusinessSearchQuery,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsPlaceUrl,
  isRawCoordinateGoogleMapsUrl,
} from './googleMapsLinks';

describe('googleMapsLinks (official Google Maps business search & directions URLs)', () => {
  it('detects legacy raw coordinate Google Maps links cleanly', () => {
    expect(
      isRawCoordinateGoogleMapsUrl(
        'https://www.google.com/maps/search/?api=1&query=23.55471,120.47195',
      ),
    ).toBe(true);
    expect(
      isRawCoordinateGoogleMapsUrl(
        'https://www.google.com/maps/search/?api=1&query=%E9%A3%9F%E5%87%A1',
      ),
    ).toBe(false);
  });

  it('builds encoded business search & directions URLs with full branch name + clean address', () => {
    const sample = {
      name: '財哥鹹酥雞',
      address: '嘉義縣民雄鄉三興村升學一街19號（升學路與升學一街口）',
      coordinates: { lng: 120.46869, lat: 23.55882 },
      contact: {},
    };

    expect(buildBusinessSearchQuery(sample)).toBe('財哥鹹酥雞 嘉義縣民雄鄉三興村升學一街19號');

    const place = buildGoogleMapsPlaceUrl(sample);
    expect(place.mode).toBe('business_search');
    expect(place.isCoordinateFallback).toBe(false);
    expect(place.url).toContain('https://www.google.com/maps/search/?api=1&query=');
    expect(decodeURIComponent(place.url)).toContain('財哥鹹酥雞 嘉義縣民雄鄉三興村升學一街19號');
    expect(isRawCoordinateGoogleMapsUrl(place.url)).toBe(false);

    const dir = buildGoogleMapsDirectionsUrl(sample);
    expect(dir.mode).toBe('business_search');
    expect(dir.isCoordinateFallback).toBe(false);
    expect(dir.url).toContain('https://www.google.com/maps/dir/?api=1&destination=');
    expect(decodeURIComponent(dir.url)).toContain('財哥鹹酥雞 嘉義縣民雄鄉三興村升學一街19號');
  });

  it('uses verified Place ID or verified Google Maps URL when explicitly provided', () => {
    const withPlaceId = {
      name: '八方雲集（嘉義中大店）',
      address: '嘉義縣民雄鄉三興村神農路89號',
      coordinates: { lng: 120.47152, lat: 23.55544 },
      contact: {
        googlePlaceId: 'ChIJ_verified_example_id',
        googleMapsVerificationStatus: 'verified_place' as const,
      },
    };

    const place = buildGoogleMapsPlaceUrl(withPlaceId);
    expect(place.mode).toBe('verified_place');
    expect(place.url).toContain('query_place_id=ChIJ_verified_example_id');

    const dir = buildGoogleMapsDirectionsUrl(withPlaceId);
    expect(dir.mode).toBe('verified_place');
    expect(dir.url).toContain('destination_place_id=ChIJ_verified_example_id');
  });

  it('falls back honestly to coordinates only when address and verified place info are missing', () => {
    const noAddress = {
      name: '未知地址測試店',
      address: null,
      coordinates: { lng: 120.471, lat: 23.556 },
      contact: {},
    };

    const place = buildGoogleMapsPlaceUrl(noAddress);
    expect(place.mode).toBe('coordinate_fallback');
    expect(place.isCoordinateFallback).toBe(true);
    expect(place.url).toBe('https://www.google.com/maps/search/?api=1&query=23.556,120.471');

    const dir = buildGoogleMapsDirectionsUrl(noAddress);
    expect(dir.mode).toBe('coordinate_fallback');
    expect(dir.isCoordinateFallback).toBe(true);
    expect(dir.url).toBe('https://www.google.com/maps/dir/?api=1&destination=23.556,120.471');
  });

  it('generates non-coordinate business search and directions URLs for all 15 production restaurants', () => {
    const { restaurants } = loadProductionRestaurants();
    expect(restaurants.length).toBeGreaterThanOrEqual(15);

    for (const r of restaurants) {
      const place = buildGoogleMapsPlaceUrl(r);
      const dir = buildGoogleMapsDirectionsUrl(r);
      expect(place.isCoordinateFallback, `${r.id} should not fall back to raw coordinates`).toBe(
        false,
      );
      expect(dir.isCoordinateFallback, `${r.id} directions should not use raw coordinates`).toBe(
        false,
      );
      expect(isRawCoordinateGoogleMapsUrl(place.url)).toBe(false);
      expect(isRawCoordinateGoogleMapsUrl(dir.url)).toBe(false);
    }
  });
});

it('商家與導航使用同一個已核對的 Place ID，即使舊連結尚未同步', () => {
  const shops = loadProductionRestaurants().restaurants;
  for (const r of shops) {
    const contact = {
      ...r.contact,
      googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=old',
    };
    const shop = { ...r, contact };
    expect(contact.googlePlaceId).toBeTruthy();
    expect(new URL(buildGoogleMapsPlaceUrl(shop).url).searchParams.get('query_place_id')).toBe(
      contact.googlePlaceId,
    );
    expect(
      new URL(buildGoogleMapsDirectionsUrl(shop).url).searchParams.get('destination_place_id'),
    ).toBe(contact.googlePlaceId);
  }
});
