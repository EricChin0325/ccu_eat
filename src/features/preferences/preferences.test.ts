import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getTravelSessionSnapshot,
  requestUserGpsLocation,
  resetTravelSessionStore,
  selectManualMapOrigin,
  applyInitialPreferenceDefaults,
  applySavedPreferenceDefaults,
} from '@/features/routing/travelSessionStore';
import {
  PREFERENCES_STORAGE_KEY,
  createDefaultUserPreferences,
  loadPreferencesFromStorage,
  sanitizeUserPreferences,
  savePreferencesToStorage,
} from './preferencesStorage';
import {
  clearAllUserPreferences,
  getPreferencesSnapshot,
  resetPreferencesStoreForTests,
  toggleFavoriteRestaurant,
  updateUserPreferences,
} from './preferencesStore';

describe('Task 005 — LocalStorage Preferences, Favorites & Privacy Boundaries', () => {
  const originalGeoDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'geolocation');

  beforeEach(() => {
    localStorage.clear();
    resetPreferencesStoreForTests(false);
    resetTravelSessionStore();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalGeoDescriptor) {
      Object.defineProperty(Navigator.prototype, 'geolocation', originalGeoDescriptor);
    }
    localStorage.clear();
    resetPreferencesStoreForTests(false);
    resetTravelSessionStore();
  });

  it('keeps localStorage completely empty on fresh load until user explicitly toggles a favorite or saves preferences', () => {
    expect(loadPreferencesFromStorage()).toEqual(createDefaultUserPreferences());
    expect(localStorage.length).toBe(0);

    // Toggling favorite writes strictly the versioned key without GPS or history fields
    expect(toggleFavoriteRestaurant('ccu-dachi-chiviens')).toBe(true);
    expect(localStorage.getItem(PREFERENCES_STORAGE_KEY)).not.toBeNull();
    const stored = JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY)!);
    expect(stored.version).toBe(1);
    expect(stored.favorites).toEqual(['ccu-dachi-chiviens']);
    expect(stored).not.toHaveProperty('coordinates');
    expect(stored).not.toHaveProperty('gpsHistory');
    expect(stored).not.toHaveProperty('searchHistory');
    expect(stored).not.toHaveProperty('browsingHistory');

    // Unfavoriting back to clean defaults removes the localStorage key cleanly
    expect(toggleFavoriteRestaurant('ccu-dachi-chiviens')).toBe(false);
    expect(localStorage.getItem(PREFERENCES_STORAGE_KEY)).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('sanitizes corrupted JSON, unknown schema versions, invalid tags, and out-of-range budgets gracefully', () => {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, '{corrupted-json');
    expect(loadPreferencesFromStorage()).toEqual(createDefaultUserPreferences());

    const sanitized = sanitizeUserPreferences({
      version: 1,
      favorites: ['ccu-dachi-chiviens', 'ccu-dachi-chiviens'],
      preferredTravelMode: 'ebike',
      preferredMaxBudget: 999,
      preferredMaxTravelMinutes: 10,
      preferredCuisines: ['breakfast', 'invalid_cuisine_id'],
      preferredCoreTags: ['feature:free_rice_refill', 'fake:tag', 'feature:open_during_vacations'],
      themeOverride: 'dark',
    });

    expect(sanitized.favorites).toEqual(['ccu-dachi-chiviens']);
    expect(sanitized.preferredTravelMode).toBe('ebike');
    expect(sanitized.preferredMaxBudget).toBe(300);
    expect(sanitized.preferredMaxTravelMinutes).toBe(10);
    expect(sanitized.preferredCuisines).toEqual(['breakfast']);
    expect(sanitized.preferredCoreTags).toEqual(['feature:free_rice_refill']);
    expect(sanitized.themeOverride).toBe('dark');

    // Unknown schema version safely resets to defaults
    expect(sanitizeUserPreferences({ version: 99, favorites: ['a'] })).toEqual(
      createDefaultUserPreferences(),
    );
  });

  it('gracefully survives LocalStorage write failures (e.g. private browsing / quota exceeded)', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    });

    expect(
      savePreferencesToStorage({
        ...createDefaultUserPreferences(),
        favorites: ['ccu-dachi-chiviens'],
      }),
    ).toBe(false);

    // Store still updates in-memory without throwing
    expect(() => toggleFavoriteRestaurant('ccu-dachi-chiviens')).not.toThrow();
    expect(getPreferencesSnapshot().favorites).toContain('ccu-dachi-chiviens');
    spy.mockRestore();
  });

  it('persists explicit preferences across reload, safely ignores legacy preferredDefaultLandmarkId, and clears everything cleanly', () => {
    // Seed legacy v1 payload that included the now-removed preferredDefaultLandmarkId field
    localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        updatedAt: '2026-12-18T00:00:00Z',
        favorites: ['ccu-dachi-chiviens'],
        preferredTravelMode: 'scooter',
        preferredScooterParkingId: 'moto-lot-east-gate',
        preferredDefaultLandmarkId: 'landmark-ccu-library',
        preferredCuisines: ['noodles'],
        preferredMaxBudget: 150,
        preferredMaxTravelMinutes: 15,
        themeOverride: 'light',
      }),
    );

    resetPreferencesStoreForTests(true);
    const reloaded = getPreferencesSnapshot();
    expect(reloaded.favorites).toEqual(['ccu-dachi-chiviens']);
    expect(reloaded.preferredTravelMode).toBe('scooter');
    expect(reloaded.preferredScooterParkingId).toBe('moto-lot-east-gate');
    // Deprecated landmark preference is normalized to null without dropping other preferences
    expect(reloaded.preferredDefaultLandmarkId).toBeNull();
    expect(reloaded.preferredCuisines).toEqual(['noodles']);
    expect(reloaded.preferredMaxBudget).toBe(150);
    expect(reloaded.preferredMaxTravelMinutes).toBe(15);
    expect(reloaded.themeOverride).toBe('light');

    updateUserPreferences({
      preferredTravelMode: 'ebike',
      preferredScooterParkingId: null,
      preferredDefaultLandmarkId: null,
      preferredCuisines: ['rice'],
      preferredMaxBudget: 120,
      preferredMaxTravelMinutes: 10,
      themeOverride: 'dark',
    });
    expect(getPreferencesSnapshot().preferredTravelMode).toBe('ebike');
    expect(getPreferencesSnapshot().preferredCuisines).toEqual(['rice']);

    clearAllUserPreferences();
    expect(getPreferencesSnapshot()).toEqual(createDefaultUserPreferences());
    expect(localStorage.getItem(PREFERENCES_STORAGE_KEY)).toBeNull();
  });

  it('applies saved travel mode/parking defaults on startup while keeping CCU Gate fallback and never interfering with live GPS or manual map origins', () => {
    applyInitialPreferenceDefaults({
      preferredTravelMode: 'ebike',
      preferredScooterParkingId: null,
      preferredDefaultLandmarkId: 'landmark-ccu-library',
    });

    let travelSnap = getTravelSessionSnapshot();
    expect(travelSnap.travelMode).toBe('ebike');
    expect(travelSnap.origin.kind).toBe('landmark');
    if (travelSnap.origin.kind === 'landmark') {
      // Without GPS or manual pick, default origin remains CCU Gate even if legacy landmark ID was supplied
      expect(travelSnap.origin.landmarkId).toBe('landmark-ccu-gate');
    }

    // Live GPS cleanly activates without interference
    Object.defineProperty(Navigator.prototype, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok: PositionCallback) => {
          ok({
            coords: {
              latitude: 23.5625,
              longitude: 120.4748,
              accuracy: 15,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: Date.now(),
            toJSON: () => ({}),
          });
        },
      },
    });
    requestUserGpsLocation('manual');
    expect(getTravelSessionSnapshot().origin.kind).toBe('gps');

    // Saving preferences later MUST NOT overwrite the active GPS origin!
    applySavedPreferenceDefaults({
      preferredTravelMode: 'scooter',
      preferredScooterParkingId: 'moto-lot-sw-gate',
    });
    travelSnap = getTravelSessionSnapshot();
    expect(travelSnap.origin.kind).toBe('gps');
    expect(travelSnap.travelMode).toBe('scooter');
    expect(travelSnap.scooterParkingId).toBe('moto-lot-sw-gate');

    // Manual map pick is also strictly protected from preference saves
    selectManualMapOrigin({ lng: 120.473, lat: 23.561 });
    applySavedPreferenceDefaults({
      preferredTravelMode: 'walking',
      preferredScooterParkingId: null,
    });
    expect(getTravelSessionSnapshot().origin.kind).toBe('manual_map');
    // GPS & manual map coordinates NEVER leaked into localStorage
    expect(localStorage.length).toBe(0);
  });
});
