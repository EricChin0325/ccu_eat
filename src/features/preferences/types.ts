import type { CuisineParentId } from '@/features/restaurants/data/cuisineTaxonomy';
import type { Restaurant } from '@/features/restaurants/data/schema';
import type { EvaluatedOpeningState } from '@/features/restaurants/domain/openingHours';
import type { BudgetLimitOption } from '@/features/restaurants/domain/searchEngine';
import type { ScooterParkingId, TravelEstimate, TravelMode } from '@/features/routing/types';
import type { LanguagePreference } from '@/shared/i18n/types';

export type ThemeOverride = 'system' | 'light' | 'dark';
export type { LanguagePreference };

export const MAX_TRAVEL_MINUTES_OPTIONS = [5, 10, 15, 20] as const;
export type PreferredMaxTravelMinutes = (typeof MAX_TRAVEL_MINUTES_OPTIONS)[number] | null;

/**
 * Version 1 local-only user preferences & favorites persisted in LocalStorage (`ccu_eats.preferences.v1`).
 *
 * Strict privacy & scope boundaries (Task 005):
 * - NEVER stores GPS coordinates, manual map pick coordinates, location history, or movement tracks.
 * - Does NOT collect or persist browsing/search history or behavioral inference in v1.
 * - Stored defaults only act as initial defaults and never override live GPS or active user selections.
 */
export interface UserPreferencesV1 {
  version: 1;
  updatedAt: string | null;
  favorites: string[];
  preferredTravelMode: TravelMode | null;
  preferredScooterParkingId: ScooterParkingId | null;
  /** Optional verified campus landmark ID used as default fallback origin when GPS is unavailable (never raw coords). */
  preferredDefaultLandmarkId: string | null;
  /** Soft preference used for personalized scoring/recommendations (does NOT hide unknown-price stores). */
  preferredMaxBudget: BudgetLimitOption;
  /** Soft preference in minutes for personalized scoring/recommendations. */
  preferredMaxTravelMinutes: PreferredMaxTravelMinutes;
  preferredCuisines: CuisineParentId[];
  /** Canonical `"category:tagId"` keys from `CORE_NON_CUISINE_TAGS`. */
  preferredCoreTags: string[];
  themeOverride: ThemeOverride;
  languageOverride: LanguagePreference;
}

export type EditableUserPreferences = Omit<
  UserPreferencesV1,
  'version' | 'updatedAt' | 'favorites'
>;

/**
 * Reserved extension contract for future opt-in behavioral signals (browsing/search history).
 * Intentionally unimplemented in Task 005 v1 to keep initial scope lean and privacy-minimal.
 */
export interface BehavioralSignalProvider {
  readonly enabled: boolean;
  getBonusForRestaurant(restaurantId: string): number;
}

export type RecommendationReasonKind =
  | 'open_now'
  | 'closing_soon'
  | 'hours_unverified_fallback'
  | 'favorite'
  | 'cuisine_match'
  | 'feature_match'
  | 'budget_match'
  | 'travel_fast'
  | 'travel_rough_reference';

export interface RecommendationReason {
  kind: RecommendationReasonKind;
  label: string;
}

export interface RecommendationItem {
  restaurant: Restaurant;
  score: number;
  openingState: EvaluatedOpeningState;
  /** True only when the store has unverified/conflicting hours and was surfaced as an explicitly marked secondary fallback. */
  isSecondaryHoursFallback: boolean;
  /** Strictly grounded reasons derived ONLY from verified store metadata, explicit preferences/favorites, and valid travel estimates. */
  reasons: RecommendationReason[];
  travelEstimate?: TravelEstimate;
}

export type RecommendationEmptyReasonKind =
  'all_closed_now' | 'hard_filter_empty' | 'travel_unreachable' | 'dataset_empty';

export interface RecommendationResult {
  items: RecommendationItem[];
  totalEligibleCount: number;
  primaryOpenCount: number;
  secondaryFallbackCount: number;
  hasMoreBatches: boolean;
  emptyReason: {
    kind: RecommendationEmptyReasonKind;
    title: string;
    description: string;
  } | null;
}
