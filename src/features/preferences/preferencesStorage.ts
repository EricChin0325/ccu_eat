import { z } from 'zod';
import {
  OFFICIAL_CUISINE_PARENTS,
  type CuisineParentId,
} from '@/features/restaurants/data/cuisineTaxonomy';
import { CORE_NON_CUISINE_TAGS } from '@/features/restaurants/data/tagDictionary';
import { normalizeBudgetLimit } from '@/features/restaurants/domain/searchEngine';
import {
  MAX_TRAVEL_MINUTES_OPTIONS,
  type LanguagePreference,
  type PreferredMaxTravelMinutes,
  type ThemeOverride,
  type UserPreferencesV1,
} from './types';

export const PREFERENCES_STORAGE_KEY = 'ccu_eats.preferences.v1';

const VALID_CUISINE_PARENT_IDS = new Set<string>(OFFICIAL_CUISINE_PARENTS.map((p) => p.id));
const VALID_CORE_TAG_KEYS = new Set<string>(
  CORE_NON_CUISINE_TAGS.map((t) => `${t.category}:${t.tagId}`),
);
const VALID_MAX_TRAVEL_MINUTES = new Set<number>(MAX_TRAVEL_MINUTES_OPTIONS);

const TravelModeZod = z.enum(['walking', 'ebike', 'scooter']);
const ScooterParkingIdZod = z.enum([
  'auto_nearest_reference',
  'moto-lot-main-gate',
  'moto-lot-undergrad-dorm',
  'moto-lot-sw-gate',
  'moto-lot-east-gate',
]);

const RawPreferencesV1Schema = z.object({
  version: z.literal(1),
  updatedAt: z.string().nullable().optional(),
  favorites: z.array(z.string().min(1)).optional(),
  preferredTravelMode: TravelModeZod.nullable().optional(),
  preferredScooterParkingId: ScooterParkingIdZod.nullable().optional(),
  preferredDefaultLandmarkId: z.string().min(1).nullable().optional(),
  preferredMaxBudget: z.number().nullable().optional(),
  preferredMaxTravelMinutes: z.number().nullable().optional(),
  preferredCuisines: z.array(z.string()).optional(),
  preferredCoreTags: z.array(z.string()).optional(),
  themeOverride: z.enum(['system', 'light', 'dark']).optional(),
  languageOverride: z.enum(['system', 'zh-TW', 'en']).optional(),
});

export function createDefaultUserPreferences(): UserPreferencesV1 {
  return {
    version: 1,
    updatedAt: null,
    favorites: [],
    preferredTravelMode: null,
    preferredScooterParkingId: null,
    preferredDefaultLandmarkId: null,
    preferredMaxBudget: null,
    preferredMaxTravelMinutes: null,
    preferredCuisines: [],
    preferredCoreTags: [],
    themeOverride: 'system',
    languageOverride: 'system',
  };
}

function dedupeStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

export function sanitizeUserPreferences(input: unknown): UserPreferencesV1 {
  const defaults = createDefaultUserPreferences();
  const parsed = RawPreferencesV1Schema.safeParse(input);
  if (!parsed.success) return defaults;

  const data = parsed.data;
  const favorites = dedupeStrings(data.favorites ?? []);
  const preferredCuisines = dedupeStrings(data.preferredCuisines ?? []).filter((id) =>
    VALID_CUISINE_PARENT_IDS.has(id),
  ) as CuisineParentId[];
  const preferredCoreTags = dedupeStrings(data.preferredCoreTags ?? []).filter((key) =>
    VALID_CORE_TAG_KEYS.has(key),
  );

  const rawMaxMin = data.preferredMaxTravelMinutes ?? null;
  const preferredMaxTravelMinutes: PreferredMaxTravelMinutes =
    rawMaxMin !== null && VALID_MAX_TRAVEL_MINUTES.has(rawMaxMin)
      ? (rawMaxMin as PreferredMaxTravelMinutes)
      : null;

  const themeOverride: ThemeOverride = data.themeOverride ?? 'system';
  const languageOverride: LanguagePreference = data.languageOverride ?? 'system';

  return {
    version: 1,
    updatedAt: data.updatedAt ?? null,
    favorites,
    preferredTravelMode: data.preferredTravelMode ?? null,
    preferredScooterParkingId:
      data.preferredScooterParkingId === 'auto_nearest_reference'
        ? null
        : (data.preferredScooterParkingId ?? null),
    // Deprecated in Task 005.2: legacy saved landmark IDs are ignored so fallback without GPS remains CCU Gate
    preferredDefaultLandmarkId: null,
    preferredMaxBudget: normalizeBudgetLimit(data.preferredMaxBudget),
    preferredMaxTravelMinutes,
    preferredCuisines,
    preferredCoreTags,
    themeOverride,
    languageOverride,
  };
}

export function isDefaultUserPreferences(prefs: UserPreferencesV1): boolean {
  return (
    prefs.favorites.length === 0 &&
    prefs.preferredTravelMode === null &&
    prefs.preferredScooterParkingId === null &&
    prefs.preferredDefaultLandmarkId === null &&
    prefs.preferredMaxBudget === null &&
    prefs.preferredMaxTravelMinutes === null &&
    prefs.preferredCuisines.length === 0 &&
    prefs.preferredCoreTags.length === 0 &&
    prefs.themeOverride === 'system' &&
    prefs.languageOverride === 'system'
  );
}

export function hasAnySavedPreferenceSettings(prefs: UserPreferencesV1): boolean {
  return (
    prefs.preferredTravelMode !== null ||
    prefs.preferredScooterParkingId !== null ||
    prefs.preferredDefaultLandmarkId !== null ||
    prefs.preferredMaxBudget !== null ||
    prefs.preferredMaxTravelMinutes !== null ||
    prefs.preferredCuisines.length > 0 ||
    prefs.preferredCoreTags.length > 0 ||
    prefs.themeOverride !== 'system' ||
    prefs.languageOverride !== 'system'
  );
}

export function loadPreferencesFromStorage(): UserPreferencesV1 {
  if (typeof window === 'undefined') return createDefaultUserPreferences();
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return createDefaultUserPreferences();
    const json: unknown = JSON.parse(raw);
    return sanitizeUserPreferences(json);
  } catch {
    return createDefaultUserPreferences();
  }
}

/**
 * Persists preferences lazily: if all values match defaults, removes the storage key so
 * untouched sessions keep LocalStorage completely clean (zero keys).
 * Gracefully degrades to in-memory state when storage is blocked or full (e.g. private mode).
 */
export function savePreferencesToStorage(prefs: UserPreferencesV1): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (isDefaultUserPreferences(prefs)) {
      window.localStorage.removeItem(PREFERENCES_STORAGE_KEY);
      return true;
    }
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

export function removePreferencesFromStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PREFERENCES_STORAGE_KEY);
  } catch {
    // Ignore restricted storage exceptions
  }
}
