import {
  OFFICIAL_CUISINE_PARENTS,
  type CuisineParentId,
} from '@/features/restaurants/data/cuisineTaxonomy';
import type { Restaurant } from '@/features/restaurants/data/schema';
import {
  TAG_DICTIONARY_METADATA,
  type TagDictionaryMetadataEntry,
} from '@/features/restaurants/data/tagDictionary';
import {
  evaluateOpeningStatus,
  type EvaluatedOpeningState,
} from '@/features/restaurants/domain/openingHours';
import {
  getPublicMealRange,
  matchesPublicBudgetFilter,
} from '@/features/restaurants/domain/pricePolicy';
import {
  hasConfirmedCoreFeature,
  matchesRestaurantCuisineSelection,
  matchesRestaurantTextQuery,
  type RestaurantSearchState,
} from '@/features/restaurants/domain/searchEngine';
import { TRAVEL_MODE_LABELS } from '@/features/routing/formatters';
import type { TravelEstimate } from '@/features/routing/types';
import type {
  BehavioralSignalProvider,
  RecommendationItem,
  RecommendationReason,
  RecommendationResult,
  UserPreferencesV1,
} from './types';

const CUISINE_LABEL_BY_PARENT: Record<string, string> = /*#__PURE__*/ (() => {
  const map: Record<string, string> = {};
  for (const parent of OFFICIAL_CUISINE_PARENTS) {
    map[parent.id] = parent.label;
  }
  return map;
})();

const CORE_TAG_LABEL_BY_KEY: Record<string, string> = /*#__PURE__*/ (() => {
  const map: Record<string, string> = {};
  for (const tag of TAG_DICTIONARY_METADATA as readonly TagDictionaryMetadataEntry[]) {
    map[`${tag.category}:${tag.tagId}`] =
      tag.category === 'occasion' && tag.tagId === 'group_dining' ? '適合多人聚餐' : tag.label;
  }
  return map;
})();

export function isConfirmedOpenForNow(state: EvaluatedOpeningState): boolean {
  return state === 'open_estimated' || state === 'closing_soon';
}

export function isUnverifiedHoursFallback(state: EvaluatedOpeningState): boolean {
  return state === 'unknown' || state === 'conflict';
}

export function isClosedForNow(state: EvaluatedOpeningState): boolean {
  return (
    state === 'closed_estimated' || state === 'temporarily_closed' || state === 'permanently_closed'
  );
}

function isEstimateUnreachable(estimate: TravelEstimate | undefined): boolean {
  return estimate?.status === 'prohibited' || estimate?.status === 'unreachable';
}

function isVerifiedRoadEstimate(estimate: TravelEstimate | undefined): boolean {
  if (!estimate) return false;
  return (
    (estimate.status === 'road_network' ||
      estimate.status === 'multimodal_parking' ||
      estimate.status === 'campus_walk_override') &&
    typeof estimate.durationMinutes === 'number' &&
    Number.isFinite(estimate.durationMinutes)
  );
}

function isRoughOrStraightEstimate(estimate: TravelEstimate | undefined): boolean {
  if (!estimate) return false;
  return (
    (estimate.status === 'rough_estimate' || estimate.status === 'straight_line_only') &&
    typeof estimate.durationMinutes === 'number' &&
    Number.isFinite(estimate.durationMinutes)
  );
}

export interface ScoredRestaurantEvaluation {
  score: number;
  openingState: EvaluatedOpeningState;
  reasons: RecommendationReason[];
}

/**
 * Deterministic, transparent personal-preference scoring function.
 *
 * Honesty rules (Task 005 Decisions #2, #3, #4, #6):
 * - Uses ONLY verified store attributes, explicit user preferences/favorites, and valid current travel estimates.
 * - Unknown prices NEVER receive a budget-match bonus or reason.
 * - Unverified core tags NEVER receive a feature-match bonus or reason.
 * - Rough/straight-line fallback estimates NEVER pose as verified road times.
 * - Closed/suspended stores are penalized in full-list sorting and excluded completely from "now" recommendations.
 */
export function scoreRestaurantForPersonalization(
  restaurant: Restaurant,
  preferences: UserPreferencesV1,
  travelEstimate: TravelEstimate | undefined,
  now: Date = new Date(),
  behavioralProvider?: BehavioralSignalProvider,
): ScoredRestaurantEvaluation {
  const openingEval = evaluateOpeningStatus(
    {
      operatingStatus: restaurant.operatingStatus,
      openingHours: restaurant.openingHours,
    },
    now,
  );

  let score = 0;
  const reasons: RecommendationReason[] = [];

  // 1. Live opening status signal
  if (openingEval.state === 'open_estimated') {
    score += 30;
    reasons.push({ kind: 'open_now', label: '目前營業中' });
  } else if (openingEval.state === 'closing_soon') {
    score += 18;
    reasons.push({ kind: 'closing_soon', label: '即將打烊' });
  } else if (isClosedForNow(openingEval.state)) {
    score -= 25;
  } else {
    reasons.push({
      kind: 'hours_unverified_fallback',
      label:
        openingEval.state === 'conflict' ? '時段待核對（次級候補）' : '營業時間待確認（次級候補）',
    });
  }

  // 2. Explicit favorite match
  if (preferences.favorites.includes(restaurant.id)) {
    score += 26;
    reasons.push({ kind: 'favorite', label: '已收藏店家' });
  }

  // 3. Explicit preferred cuisines (verified cuisine tags only)
  if (preferences.preferredCuisines.length > 0) {
    const matchedParents: CuisineParentId[] = preferences.preferredCuisines.filter((parentId) =>
      matchesRestaurantCuisineSelection(restaurant, [parentId], []),
    );
    if (matchedParents.length > 0) {
      score += 22 + Math.min(8, (matchedParents.length - 1) * 4);
      const firstLabel = CUISINE_LABEL_BY_PARENT[matchedParents[0]!] ?? matchedParents[0]!;
      reasons.push({
        kind: 'cuisine_match',
        label:
          matchedParents.length > 1
            ? `符合偏好料理（${firstLabel}等）`
            : `符合偏好料理（${firstLabel}）`,
      });
    }
  }

  // 4. Explicit preferred core features (ONLY confirmed tags; unknown = 0)
  if (preferences.preferredCoreTags.length > 0) {
    const matchedTags = preferences.preferredCoreTags.filter((tagKey) =>
      hasConfirmedCoreFeature(restaurant, tagKey, now),
    );
    if (matchedTags.length > 0) {
      score += Math.min(24, matchedTags.length * 14);
      const firstLabel = CORE_TAG_LABEL_BY_KEY[matchedTags[0]!] ?? matchedTags[0]!;
      reasons.push({
        kind: 'feature_match',
        label: `符合偏好特色（${firstLabel}）`,
      });
    }
  }

  // 5. Soft preferred budget match (ONLY when verified in-store price exists; unknown = 0!)
  if (preferences.preferredMaxBudget !== null) {
    const mealRange = getPublicMealRange(restaurant);
    if (mealRange !== null && mealRange.min <= preferences.preferredMaxBudget) {
      const full = mealRange.max <= preferences.preferredMaxBudget;
      const snack =
        restaurant.pricing?.consumptionType === 'drink' ||
        restaurant.pricing?.consumptionType === 'dessert';
      score += snack ? 3 : full ? 16 : 8;
      reasons.push({
        kind: 'budget_match',
        label: `${full ? '預估區間符合' : '部分選擇符合'} $${preferences.preferredMaxBudget} 偏好`,
      });
    }
  }

  // 6. Valid travel efficiency & preferred travel-time match
  if (travelEstimate && isVerifiedRoadEstimate(travelEstimate)) {
    const mins = travelEstimate.durationMinutes!;
    const modeLabel =
      travelEstimate.status === 'campus_walk_override' || travelEstimate.isCampusWalkOverride
        ? '步行'
        : TRAVEL_MODE_LABELS[travelEstimate.mode];

    if (
      preferences.preferredMaxTravelMinutes !== null &&
      mins <= preferences.preferredMaxTravelMinutes
    ) {
      score += 16;
      reasons.push({
        kind: 'travel_fast',
        label: `${modeLabel}約 ${mins} 分（符合時間偏好）`,
      });
    } else if (mins <= 5) {
      score += 14;
      reasons.push({ kind: 'travel_fast', label: `${modeLabel}約 ${mins} 分可達` });
    } else if (mins <= 10) {
      score += 10;
      reasons.push({ kind: 'travel_fast', label: `${modeLabel}約 ${mins} 分可達` });
    } else if (mins <= 15) {
      score += 5;
    }
  } else if (travelEstimate && isRoughOrStraightEstimate(travelEstimate)) {
    // Gentle tie-breaker only; never claim verified road travel time!
    const mins = travelEstimate.durationMinutes!;
    if (mins <= 10) {
      score += 4;
      reasons.push({ kind: 'travel_rough_reference', label: `粗略估算約 ${mins} 分` });
    }
  } else if (isEstimateUnreachable(travelEstimate)) {
    score -= 40;
  }

  // Optional future behavioral provider (always disabled / omitted in v1)
  if (behavioralProvider?.enabled) {
    score += behavioralProvider.getBonusForRestaurant(restaurant.id);
  }

  return {
    score,
    openingState: openingEval.state,
    reasons,
  };
}

/**
 * Selects up to 2–3 highest-signal, non-redundant grounded reasons for compact UI display.
 */
function pickDisplayReasons(
  reasons: readonly RecommendationReason[],
  isSecondaryFallback: boolean,
): RecommendationReason[] {
  const priorityOrder: RecommendationReason['kind'][] = [
    'favorite',
    'cuisine_match',
    'feature_match',
    'budget_match',
    'travel_fast',
    'open_now',
    'closing_soon',
    'hours_unverified_fallback',
    'travel_rough_reference',
  ];

  const sorted = [...reasons].sort(
    (a, b) => priorityOrder.indexOf(a.kind) - priorityOrder.indexOf(b.kind),
  );

  // Always preserve the secondary fallback warning chip when hours are unverified/conflict
  if (isSecondaryFallback) {
    const fallbackReason = sorted.find((r) => r.kind === 'hours_unverified_fallback');
    const others = sorted.filter((r) => r.kind !== 'hours_unverified_fallback').slice(0, 2);
    return fallbackReason ? [fallbackReason, ...others] : others;
  }

  return sorted.slice(0, 2);
}

export interface ComputeRecommendationsInput {
  allRestaurants: readonly Restaurant[];
  searchState: RestaurantSearchState;
  preferences: UserPreferencesV1;
  travelEstimatesById?: Record<string, TravelEstimate>;
  now?: Date;
  maxResults?: number;
  /** Zero-based batch index for deterministic "換一批" rotation over eligible candidates. */
  batchOffset?: number;
  behavioralProvider?: BehavioralSignalProvider;
}

/**
 * Computes "不知道吃什麼？" recommendations for eating right now.
 *
 * Hard rules:
 * 1. Inherits ALL active search/filter conditions (query, cuisine, finite budget, core tags, openNowOnly, favoritesOnly).
 * 2. Unknown data NEVER passes a hard constraint (finite budget, confirmed core tags, openNowOnly).
 * 3. Closed / temporarily closed / permanently closed stores are STRICTLY EXCLUDED.
 * 4. Confirmed-open stores (Tier 1) always take priority over unverified/conflicting-hours stores (Tier 2).
 *    Tier 2 is only included when `!searchState.openNowOnly` and Tier 1 has fewer than `maxResults` items,
 *    and every Tier 2 result is explicitly flagged `isSecondaryHoursFallback: true`.
 * 5. Unreachable/prohibited stores under current valid travel estimates are excluded.
 * 6. Returns at most `maxResults` (default 3) items and NEVER pads when fewer qualify.
 */
export function computeRecommendations({
  allRestaurants,
  searchState,
  preferences,
  travelEstimatesById,
  now = new Date(),
  maxResults = 3,
  batchOffset = 0,
  behavioralProvider,
}: ComputeRecommendationsInput): RecommendationResult {
  if (allRestaurants.length === 0) {
    return {
      items: [],
      totalEligibleCount: 0,
      primaryOpenCount: 0,
      secondaryFallbackCount: 0,
      hasMoreBatches: false,
      emptyReason: {
        kind: 'dataset_empty',
        title: '目前沒有可推薦的餐廳資料',
        description: '請稍後再試。',
      },
    };
  }

  const trimmedQuery = searchState.query.trim();
  const favoriteSet = new Set(preferences.favorites);

  // Step 1: Apply all active hard search/filter constraints from the user's current context
  const hardFiltered = allRestaurants.filter((restaurant) => {
    if (trimmedQuery.length > 0 && !matchesRestaurantTextQuery(restaurant, trimmedQuery, now)) {
      return false;
    }
    if (
      !matchesRestaurantCuisineSelection(
        restaurant,
        searchState.selectedCuisineParents,
        searchState.selectedCuisineSubcategories,
      )
    ) {
      return false;
    }
    if (
      searchState.maxBudget !== null &&
      !matchesPublicBudgetFilter(restaurant, {
        max: searchState.maxBudget,
        strict: searchState.strictBudget,
      })
    ) {
      return false;
    }
    if (searchState.selectedCoreTags.length > 0) {
      for (const tagKey of searchState.selectedCoreTags) {
        if (!hasConfirmedCoreFeature(restaurant, tagKey, now)) {
          return false;
        }
      }
    }
    if (searchState.favoritesOnly && !favoriteSet.has(restaurant.id)) {
      return false;
    }
    return true;
  });

  if (hardFiltered.length === 0) {
    return {
      items: [],
      totalEligibleCount: 0,
      primaryOpenCount: 0,
      secondaryFallbackCount: 0,
      hasMoreBatches: false,
      emptyReason: {
        kind: 'hard_filter_empty',
        title: '目前篩選條件下沒有符合的推薦店家',
        description: searchState.favoritesOnly
          ? '目前沒有符合條件的已收藏店家，可先收藏喜歡的餐廳或取消「只看收藏」。'
          : '目前條件較嚴格（或部分店家的店內實價／特色尚待實地確認），可放寬條件再試試。',
      },
    };
  }

  // Step 2: Partition by live opening status & travel reachability
  const primaryPool: Array<{
    restaurant: Restaurant;
    evalResult: ScoredRestaurantEvaluation;
    estimate?: TravelEstimate;
    originalIndex: number;
  }> = [];
  const secondaryPool: Array<{
    restaurant: Restaurant;
    evalResult: ScoredRestaurantEvaluation;
    estimate?: TravelEstimate;
    originalIndex: number;
  }> = [];

  let excludedByClosedCount = 0;
  let excludedByUnreachableCount = 0;

  hardFiltered.forEach((restaurant, originalIndex) => {
    const estimate = travelEstimatesById?.[restaurant.id];
    const evalResult = scoreRestaurantForPersonalization(
      restaurant,
      preferences,
      estimate,
      now,
      behavioralProvider,
    );

    if (isClosedForNow(evalResult.openingState)) {
      excludedByClosedCount += 1;
      return;
    }
    if (searchState.openNowOnly && !isConfirmedOpenForNow(evalResult.openingState)) {
      excludedByClosedCount += 1;
      return;
    }
    if (isEstimateUnreachable(estimate)) {
      excludedByUnreachableCount += 1;
      return;
    }

    if (isConfirmedOpenForNow(evalResult.openingState)) {
      primaryPool.push({ restaurant, evalResult, estimate, originalIndex });
    } else if (isUnverifiedHoursFallback(evalResult.openingState)) {
      secondaryPool.push({ restaurant, evalResult, estimate, originalIndex });
    }
  });

  const sortPool = (a: (typeof primaryPool)[number], b: (typeof primaryPool)[number]): number => {
    if (b.evalResult.score !== a.evalResult.score) {
      return b.evalResult.score - a.evalResult.score;
    }
    const aSec = a.estimate?.durationSeconds ?? Infinity;
    const bSec = b.estimate?.durationSeconds ?? Infinity;
    if (aSec !== bSec) return aSec - bSec;
    return a.originalIndex - b.originalIndex;
  };

  primaryPool.sort(sortPool);
  secondaryPool.sort(sortPool);

  const combinedOrdered = [
    ...primaryPool.map((entry) => ({ ...entry, isSecondaryHoursFallback: false })),
    ...secondaryPool.map((entry) => ({ ...entry, isSecondaryHoursFallback: true })),
  ];

  const totalEligibleCount = combinedOrdered.length;
  if (totalEligibleCount === 0) {
    if (excludedByUnreachableCount > 0 && excludedByClosedCount === 0) {
      return {
        items: [],
        totalEligibleCount: 0,
        primaryOpenCount: 0,
        secondaryFallbackCount: 0,
        hasMoreBatches: false,
        emptyReason: {
          kind: 'travel_unreachable',
          title: '目前交通方式下沒有可合法抵達的營業中店家',
          description: '可切換出發位置或改用步行／電動自行車再試試。',
        },
      };
    }

    return {
      items: [],
      totalEligibleCount: 0,
      primaryOpenCount: 0,
      secondaryFallbackCount: 0,
      hasMoreBatches: false,
      emptyReason: {
        kind: 'all_closed_now',
        title: '目前沒有確認營業中的符合店家',
        description: searchState.openNowOnly
          ? '已確認打烊或營業時間待確認的店家目前不納入推薦；可取消「營業中」查看待確認候補，或瀏覽完整清單。'
          : '符合目前條件的店家皆已打烊或暫停營業，完整清單仍可正常瀏覽。',
      },
    };
  }

  // Step 3: Select up to `maxResults` deterministically.
  // If Tier 1 alone has >= maxResults items, rotate strictly within Tier 1 so closed/unverified stores never displace confirmed-open stores!
  const rotationPool =
    primaryPool.length >= maxResults
      ? primaryPool.map((entry) => ({ ...entry, isSecondaryHoursFallback: false }))
      : combinedOrdered;

  const limit = Math.min(maxResults, rotationPool.length);
  const start =
    rotationPool.length > limit
      ? (((batchOffset * limit) % rotationPool.length) + rotationPool.length) % rotationPool.length
      : 0;

  const picked: typeof rotationPool = [];
  for (let i = 0; i < limit; i++) {
    picked.push(rotationPool[(start + i) % rotationPool.length]!);
  }

  const items: RecommendationItem[] = picked.map((entry) => ({
    restaurant: entry.restaurant,
    score: entry.evalResult.score,
    openingState: entry.evalResult.openingState,
    isSecondaryHoursFallback: entry.isSecondaryHoursFallback,
    reasons: pickDisplayReasons(entry.evalResult.reasons, entry.isSecondaryHoursFallback),
    travelEstimate: entry.estimate,
  }));

  return {
    items,
    totalEligibleCount,
    primaryOpenCount: primaryPool.length,
    secondaryFallbackCount: secondaryPool.length,
    hasMoreBatches: rotationPool.length > limit,
    emptyReason: null,
  };
}
