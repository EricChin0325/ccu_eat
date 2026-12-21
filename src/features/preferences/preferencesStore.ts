import { useSyncExternalStore } from 'react';
import {
  PREFERENCES_STORAGE_KEY,
  createDefaultUserPreferences,
  isDefaultUserPreferences,
  loadPreferencesFromStorage,
  removePreferencesFromStorage,
  sanitizeUserPreferences,
  savePreferencesToStorage,
} from './preferencesStorage';
import type { EditableUserPreferences, UserPreferencesV1 } from './types';

let currentPreferences: UserPreferencesV1 = loadPreferencesFromStorage();
let storageSyncBound = false;
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function bindStorageListener(): void {
  if (storageSyncBound || typeof window === 'undefined') return;
  storageSyncBound = true;
  window.addEventListener('storage', (event) => {
    if (event.key !== PREFERENCES_STORAGE_KEY && event.key !== null) return;
    currentPreferences = loadPreferencesFromStorage();
    emitChange();
  });
}

function commitNext(nextRaw: UserPreferencesV1): void {
  const sanitized = sanitizeUserPreferences(nextRaw);
  const next: UserPreferencesV1 = isDefaultUserPreferences(sanitized)
    ? createDefaultUserPreferences()
    : { ...sanitized, updatedAt: new Date().toISOString() };
  currentPreferences = next;
  savePreferencesToStorage(next);
  emitChange();
}

export function getPreferencesSnapshot(): UserPreferencesV1 {
  return currentPreferences;
}

export function subscribePreferences(listener: () => void): () => void {
  bindStorageListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePreferences(): UserPreferencesV1 {
  return useSyncExternalStore(subscribePreferences, getPreferencesSnapshot, getPreferencesSnapshot);
}

export function isRestaurantFavorited(
  prefs: Pick<UserPreferencesV1, 'favorites'>,
  restaurantId: string,
): boolean {
  return prefs.favorites.includes(restaurantId);
}

export function toggleFavoriteRestaurant(restaurantId: string): boolean {
  const exists = currentPreferences.favorites.includes(restaurantId);
  const nextFavorites = exists
    ? currentPreferences.favorites.filter((id) => id !== restaurantId)
    : [...currentPreferences.favorites, restaurantId];
  commitNext({
    ...currentPreferences,
    favorites: nextFavorites,
  });
  return !exists;
}

export function updateUserPreferences(patch: Partial<EditableUserPreferences>): void {
  commitNext({
    ...currentPreferences,
    ...patch,
  });
}

export function clearFavoriteRestaurants(): void {
  if (currentPreferences.favorites.length === 0) return;
  commitNext({
    ...currentPreferences,
    favorites: [],
  });
}

export function clearAllUserPreferences(): void {
  currentPreferences = createDefaultUserPreferences();
  removePreferencesFromStorage();
  emitChange();
}

/**
 * Resets in-memory store for isolated unit tests and optionally reloads from current `localStorage`.
 */
export function resetPreferencesStoreForTests(reloadFromStorage = false): void {
  currentPreferences = reloadFromStorage
    ? loadPreferencesFromStorage()
    : createDefaultUserPreferences();
  emitChange();
}
