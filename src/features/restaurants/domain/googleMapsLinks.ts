import type { Restaurant } from '../data/schema.ts';

export type GoogleMapsLinkMode = 'verified_place' | 'business_search' | 'coordinate_fallback';

export interface ResolvedGoogleMapsLink {
  url: string;
  mode: GoogleMapsLinkMode;
  isCoordinateFallback: boolean;
  queryText: string | null;
}

const RAW_COORDINATE_QUERY_RE =
  /[?&](?:query|destination)=-?\d+(?:\.\d+)?%2C-?\d+(?:\.\d+)?(?:&|$)|[?&](?:query|destination)=-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?(?:&|$)/i;

/**
 * Detects legacy coordinate-only Google Maps links (`query=lat,lng`) so they are never
 * mistaken for verified Google Maps business profile URLs.
 */
export function isRawCoordinateGoogleMapsUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return RAW_COORDINATE_QUERY_RE.test(url.trim());
}

/**
 * Strips trailing informal directional parentheticals from addresses (e.g. `（升學路與升學一街口）`)
 * while preserving the street number and restaurant branch name for unambiguous Google Maps lookup.
 */
export function cleanAddressForMapsQuery(address: string | null | undefined): string {
  if (!address) return '';
  return address
    .replace(/（[^）]*）/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds an unambiguous business lookup query combining full restaurant + branch name and full address.
 */
export function buildBusinessSearchQuery(
  restaurant: Pick<Restaurant, 'name' | 'address'>,
): string | null {
  const cleanName = restaurant.name.trim();
  const cleanAddress = cleanAddressForMapsQuery(restaurant.address);
  if (!cleanName || !cleanAddress) return null;
  return `${cleanName} ${cleanAddress}`;
}

/**
 * Explicit coordinate fallback URL — used ONLY when verified business identity and full address
 * are both unavailable, and always paired with explicit UI disclosure.
 */
export function buildGoogleMapsCoordinateFallbackUrl(
  restaurant: Pick<Restaurant, 'coordinates'>,
  type: 'search' | 'dir' = 'search',
): string {
  const { lat, lng } = restaurant.coordinates;
  if (type === 'dir') {
    return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

/**
 * Official Google Maps URLs (Cross-Platform Universal Link) to open the restaurant's business profile.
 * Never fabricates Place IDs; prefers verified Place ID / business URL, then full name + branch + address,
 * and falls back to coordinates only with explicit disclosure.
 */
export function buildGoogleMapsPlaceUrl(
  restaurant: Pick<Restaurant, 'name' | 'address' | 'coordinates' | 'contact'>,
): ResolvedGoogleMapsLink {
  const contact = restaurant.contact;
  const query = buildBusinessSearchQuery(restaurant);

  // 1. Verified Google Place ID paired with human-readable query (per official Google Maps URLs spec)
  if (contact.googlePlaceId && contact.googlePlaceId.trim().length > 0) {
    const q = query ?? restaurant.name.trim();
    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}&query_place_id=${encodeURIComponent(contact.googlePlaceId.trim())}`;
    return {
      url,
      mode: 'verified_place',
      isCoordinateFallback: false,
      queryText: q,
    };
  }

  // 2. Verified explicit Google Maps business profile URL (strictly never a raw lat,lng link)
  if (
    contact.googleMapsUrl &&
    contact.googleMapsVerificationStatus === 'verified_place' &&
    !isRawCoordinateGoogleMapsUrl(contact.googleMapsUrl)
  ) {
    return {
      url: contact.googleMapsUrl,
      mode: 'verified_place',
      isCoordinateFallback: false,
      queryText: query,
    };
  }

  // 3. Official Google Maps Search URL using full restaurant + branch name + full address
  if (query) {
    return {
      url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
      mode: 'business_search',
      isCoordinateFallback: false,
      queryText: query,
    };
  }

  // 4. Honest coordinate fallback when address is unknown
  return {
    url: buildGoogleMapsCoordinateFallbackUrl(restaurant, 'search'),
    mode: 'coordinate_fallback',
    isCoordinateFallback: true,
    queryText: null,
  };
}

export interface GoogleMapsDirectionsOptions {
  /** Only supplied when the user explicitly opts in to transmit an origin coordinate to Google Maps. */
  explicitOrigin?: { lng: number; lat: number } | null;
  travelMode?: 'walking' | 'bicycling' | 'two-wheeler' | 'driving';
}

/**
 * Official Google Maps Directions URL (`dir/?api=1&destination=...`) so tapping navigation
 * launches turn-by-turn routing directly to the restaurant rather than raw coordinates.
 * Never transmits user origin coordinates unless explicitly provided via user action.
 */
export function buildGoogleMapsDirectionsUrl(
  restaurant: Pick<Restaurant, 'name' | 'address' | 'coordinates' | 'contact'>,
  options?: GoogleMapsDirectionsOptions,
): ResolvedGoogleMapsLink {
  const contact = restaurant.contact;
  const query = buildBusinessSearchQuery(restaurant);
  const originSuffix = options?.explicitOrigin
    ? `&origin=${options.explicitOrigin.lat},${options.explicitOrigin.lng}`
    : '';
  const modeSuffix = options?.travelMode ? `&travelmode=${options.travelMode}` : '';

  // 1. Verified Place ID + readable destination
  if (contact.googlePlaceId && contact.googlePlaceId.trim().length > 0) {
    const dest = query ?? restaurant.name.trim();
    const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&destination_place_id=${encodeURIComponent(contact.googlePlaceId.trim())}${originSuffix}${modeSuffix}`;
    return {
      url,
      mode: 'verified_place',
      isCoordinateFallback: false,
      queryText: dest,
    };
  }

  // 2. Full restaurant + branch name + full address
  if (query) {
    return {
      url: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}${originSuffix}${modeSuffix}`,
      mode: 'business_search',
      isCoordinateFallback: false,
      queryText: query,
    };
  }

  // 3. Honest coordinate fallback
  return {
    url: `${buildGoogleMapsCoordinateFallbackUrl(restaurant, 'dir')}${originSuffix}${modeSuffix}`,
    mode: 'coordinate_fallback',
    isCoordinateFallback: true,
    queryText: null,
  };
}
