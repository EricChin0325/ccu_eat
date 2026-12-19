import type { TravelEstimate } from '../../routing/types.ts';
import {
  CUISINE_SUBCATEGORY_DICTIONARY,
  OFFICIAL_CUISINE_PARENTS,
  OFFICIAL_CUISINE_SUBCATEGORIES,
  getSubcategoryParentId,
  matchHierarchicalCuisineFilter,
  type CuisineParentId,
  type CuisineSubcategoryId,
} from '../data/cuisineTaxonomy';
import { getRestaurantSearchableNames } from '../data/restaurantRepository';
import type { Restaurant } from '../data/schema';
import {
  CORE_NON_CUISINE_TAGS,
  TAG_DICTIONARY_METADATA,
  type TagDictionaryMetadataEntry,
} from '../data/tagDictionary';
import { evaluateOpeningStatus } from './openingHours';
import {
  compareRestaurantsByPublicPrice,
  isPublicMenuItemPrice,
  getPublicMealRange,
  matchesPublicBudgetFilter,
} from './pricePolicy';

/** Null represents「不限預算」(includes unknown-price stores); a finite number is an inclusive TWD upper bound in 10-TWD steps. */
export type BudgetLimitOption = number | null;

export const BUDGET_SLIDER_MIN = 50;
export const BUDGET_SLIDER_MAX = 300;
export const BUDGET_SLIDER_STEP = 10;

export const BUDGET_SLIDER_TICKS: readonly number[] = [50, 100, 150, 200, 250, 300];

/**
 * Normalizes a candidate budget limit onto the valid 10-TWD slider grid `[50, 300]`,
 * preserving `null` for「不限預算」and safely clamping legacy values > 300 or < 50.
 */
export function normalizeBudgetLimit(value: number | null | undefined): BudgetLimitOption {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const snapped = Math.round(value / BUDGET_SLIDER_STEP) * BUDGET_SLIDER_STEP;
  return Math.min(BUDGET_SLIDER_MAX, Math.max(BUDGET_SLIDER_MIN, snapped));
}

export function formatBudgetShortLabel(maxBudget: BudgetLimitOption): string {
  const normalized = normalizeBudgetLimit(maxBudget);
  return normalized === null ? '預算' : `$${normalized} 內`;
}

export function formatBudgetDisplayLabel(maxBudget: BudgetLimitOption): string {
  const normalized = normalizeBudgetLimit(maxBudget);
  return normalized === null ? '不限預算' : `$${normalized} 元以內`;
}

export type RestaurantSortOption =
  'default' | 'personal_preference' | 'price_asc' | 'distance_asc' | 'travel_time_asc';

export const RESTAURANT_SORT_OPTIONS: readonly {
  value: RestaurantSortOption;
  label: string;
  shortLabel: string;
}[] = [
  { value: 'default', label: '預設排序', shortLabel: '預設排序' },
  { value: 'personal_preference', label: '個人偏好', shortLabel: '個人偏好' },
  { value: 'price_asc', label: '價格由低到高', shortLabel: '價格低→高' },
  { value: 'distance_asc', label: '距離最近', shortLabel: '距離最近' },
  { value: 'travel_time_asc', label: '時間最短', shortLabel: '時間最短' },
];

export interface RestaurantSearchState {
  query: string;
  selectedCuisineParents: CuisineParentId[];
  selectedCuisineSubcategories: CuisineSubcategoryId[];
  openNowOnly: boolean;
  favoritesOnly: boolean;
  maxBudget: BudgetLimitOption;
  /** Canonical `"category:tagId"` keys from the 10 `CORE_NON_CUISINE_TAGS`. */
  selectedCoreTags: string[];
  sortBy: RestaurantSortOption;
}

export function createDefaultSearchState(): RestaurantSearchState {
  return {
    query: '',
    selectedCuisineParents: [],
    selectedCuisineSubcategories: [],
    openNowOnly: false,
    favoritesOnly: false,
    maxBudget: null,
    selectedCoreTags: [],
    sortBy: 'default',
  };
}

export function cloneSearchState(state: RestaurantSearchState): RestaurantSearchState {
  return {
    query: state.query,
    selectedCuisineParents: [...state.selectedCuisineParents],
    selectedCuisineSubcategories: [...state.selectedCuisineSubcategories],
    openNowOnly: state.openNowOnly,
    favoritesOnly: Boolean(state.favoritesOnly),
    maxBudget: normalizeBudgetLimit(state.maxBudget),
    selectedCoreTags: [...state.selectedCoreTags],
    sortBy: state.sortBy,
  };
}

/**
 * Counts active non-query filter conditions (for the compact search bar filter badge).
 * Counts: each selected cuisine parent (or standalone subcategory branch), openNowOnly,
 * favoritesOnly, finite maxBudget, each selected core feature tag, and non-default sort.
 */
export function countActiveFilterConditions(state: RestaurantSearchState): number {
  let count = 0;
  const countedParents = new Set<CuisineParentId>(state.selectedCuisineParents);
  for (const subId of state.selectedCuisineSubcategories) {
    countedParents.add(getSubcategoryParentId(subId));
  }
  count += countedParents.size;
  if (state.openNowOnly) count += 1;
  if (state.favoritesOnly) count += 1;
  if (state.maxBudget !== null) count += 1;
  count += state.selectedCoreTags.length;
  if (state.sortBy !== 'default') count += 1;
  return count;
}

export function hasAnyActiveSearchOrFilter(state: RestaurantSearchState): boolean {
  return state.query.trim().length > 0 || countActiveFilterConditions(state) > 0;
}

/**
 * Normalizes text for resilient Traditional Chinese + English search:
 * - NFKC converts fullwidth Latin/digits/spaces/punctuation to canonical halfwidth forms
 * - Lowercases Latin letters
 * - Removes common decorative punctuation & collapses whitespace
 */
export function normalizeSearchText(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[（）()[\]【】「」『』・·•/／\\|｜\-－_＿,，.。、!！?？:：;；'’"”~～]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compact normalized string (no spaces) for matching partial keywords across spacing/punctuation variations
 * (e.g. "a-bao" matches "abao", "8 鍋" matches "8鍋").
 */
function normalizeCompactSearchText(raw: string): string {
  return normalizeSearchText(raw).replace(/\s+/g, '');
}

const VACATION_FRESHNESS_MAX_DAYS = 180;

function isDateWithinDays(isoDate: string | null | undefined, now: Date, maxDays: number): boolean {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const parsed = Date.parse(`${isoDate}T00:00:00+08:00`);
  if (Number.isNaN(parsed)) return false;
  const diffDays = (now.getTime() - parsed) / (1000 * 60 * 60 * 24);
  return diffDays >= -7 && diffDays <= maxDays;
}

/**
 * Evaluates whether a restaurant has credible, confirmed evidence for one of the 10 core non-cuisine tags.
 * - Unknown / unverified / AI suggestions NEVER evaluate to true.
 * - `feature:open_during_vacations` requires non-expired verification metadata when `lastVerifiedAt` is tracked.
 */
export function hasConfirmedCoreFeature(
  restaurant: Restaurant,
  tagKey: string,
  now: Date = new Date(),
): boolean {
  const [cat, tagId] = tagKey.split(':');
  if (!cat || !tagId) return false;

  if (tagKey === 'feature:open_during_vacations') {
    if (!restaurant.tags?.features?.includes('open_during_vacations')) return false;
    const meta = restaurant.tags.tagMeta?.['feature:open_during_vacations'];
    // Require non-expired verification date if present; reject unverified or stale vacation assumptions
    if (meta) {
      if (meta.verificationStatus === 'unverified' || meta.verificationStatus === 'conflict') {
        return false;
      }
      if (
        meta.lastVerifiedAt &&
        !isDateWithinDays(meta.lastVerifiedAt, now, VACATION_FRESHNESS_MAX_DAYS)
      ) {
        return false;
      }
    }
    return true;
  }

  if (tagKey === 'occasion:group_dining') {
    if (restaurant.tags?.occasions.includes('group_dining')) return true;
    if (restaurant.groupDining?.status === 'suitable') return true;
    return restaurant.groupDiningSuitable === true;
  }

  if (tagKey === 'occasion:late_night') {
    if (restaurant.tags?.occasions.includes('late_night')) return true;
    return restaurant.servesLateNight === true;
  }

  if (tagKey === 'occasion:off_peak') {
    return restaurant.tags?.occasions.includes('off_peak') ?? false;
  }

  if (cat === 'flavor') {
    return restaurant.tags?.flavors.includes(tagId as never) ?? false;
  }

  if (cat === 'occasion') {
    return restaurant.tags?.occasions.includes(tagId as never) ?? false;
  }

  if (cat === 'feature') {
    return restaurant.tags?.features?.includes(tagId as never) ?? false;
  }

  return false;
}

/**
 * Returns ONLY verified/confirmed searchable metadata tokens for a restaurant:
 * - Official name, concise displayName, aliases (`getRestaurantSearchableNames`)
 * - Confirmed cuisine parents & synonyms
 * - Confirmed PO-approved cuisine subcategories & synonyms
 * - Confirmed core feature labels & synonyms (ONLY when the store actually has that tag!)
 *
 * STRICTLY EXCLUDES unverified menu item names and internal delivery research data.
 */
export function getRestaurantSearchableTokens(
  restaurant: Restaurant,
  now: Date = new Date(),
): string[] {
  const tokens: string[] = [...getRestaurantSearchableNames(restaurant)];
  if (restaurant.address) tokens.push(restaurant.address);
  for (const item of restaurant.menu?.items ?? []) {
    if (
      (item.verificationStatus === 'web_verified' ||
        item.verificationStatus === 'field_verified') &&
      isPublicMenuItemPrice(item)
    )
      tokens.push(item.name);
  }

  const restCuisines = new Set<string>(
    restaurant.tags && restaurant.tags.cuisines.length > 0
      ? restaurant.tags.cuisines
      : restaurant.cuisineTypes,
  );
  const restSubcats = new Set<string>(restaurant.tags?.cuisineSubcategories ?? []);

  // Confirmed cuisine parents & synonyms
  for (const parent of OFFICIAL_CUISINE_PARENTS) {
    const hasParent =
      parent.existingOfficialIds.some((id) => restCuisines.has(id)) ||
      parent.childIds.some((childId) => restSubcats.has(childId));
    if (hasParent) {
      tokens.push(parent.label, ...parent.synonyms);
    }
  }

  // Confirmed PO-approved cuisine subcategories & synonyms
  for (const sub of OFFICIAL_CUISINE_SUBCATEGORIES) {
    const hasSub =
      restSubcats.has(sub.id) ||
      (sub.existingOfficialId !== null && restCuisines.has(sub.existingOfficialId));
    if (hasSub) {
      tokens.push(sub.label, ...sub.synonyms);
    }
  }

  // Confirmed core feature tags & synonyms ONLY when actually confirmed on this restaurant
  for (const tag of CORE_NON_CUISINE_TAGS) {
    const key = `${tag.category}:${tag.tagId}`;
    if (hasConfirmedCoreFeature(restaurant, key, now)) {
      tokens.push(tag.label, ...tag.synonyms);
    }
  }

  return tokens;
}

/**
 * Matches a user search string against a restaurant's verified searchable tokens.
 * Supports multi-term space-separated queries (AND across terms), case/width insensitivity,
 * and common punctuation tolerance.
 */
export function matchesRestaurantTextQuery(
  restaurant: Restaurant,
  rawQuery: string,
  now: Date = new Date(),
): boolean {
  const normalizedQuery = normalizeSearchText(rawQuery);
  if (!normalizedQuery) return true;

  const terms = normalizedQuery.split(' ').filter(Boolean);
  if (terms.length === 0) return true;

  const rawTokens = getRestaurantSearchableTokens(restaurant, now);
  const normalizedHaystack = rawTokens.map(normalizeSearchText);
  const compactHaystack = rawTokens.map(normalizeCompactSearchText);

  return terms.every((term) => {
    const compactTerm = term.replace(/\s+/g, '');
    return (
      normalizedHaystack.some((token) => token.includes(term)) ||
      (compactTerm.length > 0 && compactHaystack.some((token) => token.includes(compactTerm)))
    );
  });
}

/**
 * Strictly determines whether a restaurant can be credibly evaluated as open right now in Asia/Taipei.
 * `unknown`, `conflict`, `closed_estimated`, `temporarily_closed`, and `permanently_closed` ALL return false.
 */
export function isRestaurantCurrentlyOpen(
  restaurant: Pick<Restaurant, 'operatingStatus' | 'openingHours'>,
  now: Date = new Date(),
): boolean {
  const evalResult = evaluateOpeningStatus(
    {
      operatingStatus: restaurant.operatingStatus,
      openingHours: restaurant.openingHours,
    },
    now,
  );
  return evalResult.state === 'open_estimated' || evalResult.state === 'closing_soon';
}

/**
 * Evaluates hierarchical cuisine filter using the single official contract (`matchHierarchicalCuisineFilter`).
 * - Multiple selected parents = OR
 * - Selecting a parent + specific child(ren) under that parent narrows THAT parent to its selected child(ren) (OR)
 * - Other selected parents without explicit child selection continue matching their entire parent + children!
 * - Example: `rice` + `rice.fried_rice` + `noodles` => `(fried_rice) OR (any noodles)`.
 */
export function matchesRestaurantCuisineSelection(
  restaurant: Pick<Restaurant, 'tags' | 'cuisineTypes'>,
  selectedParents: readonly CuisineParentId[],
  selectedSubcategories: readonly CuisineSubcategoryId[],
): boolean {
  const selectedNodes: string[] = [...selectedParents, ...selectedSubcategories];
  if (selectedNodes.length === 0) return true;

  const cuisines =
    restaurant.tags && restaurant.tags.cuisines.length > 0
      ? restaurant.tags.cuisines
      : restaurant.cuisineTypes;
  const cuisineSubcategories = restaurant.tags?.cuisineSubcategories ?? [];

  return matchHierarchicalCuisineFilter({ cuisines, cuisineSubcategories }, selectedNodes);
}

/**
 * Evaluates budget limit using PO-confirmed upper-bound rule (`typicalMealRange.max <= maxBudget`).
 * `maxBudget === null` ("不限預算") matches ALL restaurants, including unknown-price stores.
 */
export function matchesRestaurantBudget(
  restaurant: Pick<Restaurant, 'pricing' | 'typicalMealPrice'>,
  maxBudget: BudgetLimitOption,
): boolean {
  const normalized = normalizeBudgetLimit(maxBudget);
  if (normalized === null) return true;
  return matchesPublicBudgetFilter(restaurant, { max: normalized });
}

export function compareRestaurantsByDistance(
  a: Restaurant,
  b: Restaurant,
  estimatesById?: Readonly<Record<string, TravelEstimate>>,
): number {
  const estA = estimatesById?.[a.id];
  const estB = estimatesById?.[b.id];
  const rawDistA = estA?.exactDistanceMeters ?? estA?.distanceMeters;
  const rawDistB = estB?.exactDistanceMeters ?? estB?.distanceMeters;
  const valA =
    rawDistA !== null && rawDistA !== undefined && Number.isFinite(rawDistA) ? rawDistA : Infinity;
  const valB =
    rawDistB !== null && rawDistB !== undefined && Number.isFinite(rawDistB) ? rawDistB : Infinity;

  if (valA !== valB) {
    if (!Number.isFinite(valA)) return 1;
    if (!Number.isFinite(valB)) return -1;
    return valA - valB;
  }

  // Among straight_line_only (out-of-area) results, preserve straight-line ordering at the bottom
  if (!Number.isFinite(valA) && !Number.isFinite(valB)) {
    const slA = estA && estA.status === 'straight_line_only' ? estA.straightLineMeters : Infinity;
    const slB = estB && estB.status === 'straight_line_only' ? estB.straightLineMeters : Infinity;
    if (slA !== slB) {
      if (!Number.isFinite(slA)) return 1;
      if (!Number.isFinite(slB)) return -1;
      return slA - slB;
    }
  }
  return 0;
}

export function compareRestaurantsByTravelTime(
  a: Restaurant,
  b: Restaurant,
  estimatesById?: Readonly<Record<string, TravelEstimate>>,
): number {
  const estA = estimatesById?.[a.id];
  const estB = estimatesById?.[b.id];
  const rawTimeA =
    estA?.durationSeconds !== null && estA?.durationSeconds !== undefined
      ? estA.durationSeconds
      : estA?.durationMinutes !== null && estA?.durationMinutes !== undefined
        ? estA.durationMinutes * 60
        : Infinity;
  const rawTimeB =
    estB?.durationSeconds !== null && estB?.durationSeconds !== undefined
      ? estB.durationSeconds
      : estB?.durationMinutes !== null && estB?.durationMinutes !== undefined
        ? estB.durationMinutes * 60
        : Infinity;

  const timeA = Number.isFinite(rawTimeA) ? rawTimeA : Infinity;
  const timeB = Number.isFinite(rawTimeB) ? rawTimeB : Infinity;

  if (timeA !== timeB) {
    if (!Number.isFinite(timeA)) return 1;
    if (!Number.isFinite(timeB)) return -1;
    return timeA - timeB;
  }

  // Tie-break equal exact duration by shorter exact distance
  return compareRestaurantsByDistance(a, b, estimatesById);
}

export interface PersonalizationSearchContext {
  favoriteIds?: ReadonlySet<string> | readonly string[];
  preferenceScoreById?: Readonly<Record<string, number>>;
}

function toFavoriteSet(
  favoriteIds: ReadonlySet<string> | readonly string[] | undefined,
): ReadonlySet<string> | null {
  if (!favoriteIds) return null;
  return favoriteIds instanceof Set ? favoriteIds : new Set(favoriteIds);
}

/**
 * Pure combined filter & sort pipeline — Single Source of Truth shared by Map, Bottom Sheet,
 * Desktop List, count badges, and Filter Modal live preview.
 */
export function filterAndSortRestaurants(
  restaurants: readonly Restaurant[],
  state: RestaurantSearchState,
  now: Date = new Date(),
  travelEstimatesById?: Readonly<Record<string, TravelEstimate>>,
  personalization?: PersonalizationSearchContext,
): Restaurant[] {
  const favoriteSet = state.favoritesOnly ? toFavoriteSet(personalization?.favoriteIds) : null;

  const filtered = restaurants.filter((restaurant) => {
    if (!matchesRestaurantTextQuery(restaurant, state.query, now)) return false;

    if (
      !matchesRestaurantCuisineSelection(
        restaurant,
        state.selectedCuisineParents,
        state.selectedCuisineSubcategories,
      )
    ) {
      return false;
    }

    if (state.openNowOnly && !isRestaurantCurrentlyOpen(restaurant, now)) {
      return false;
    }

    if (state.favoritesOnly) {
      if (!favoriteSet || !favoriteSet.has(restaurant.id)) return false;
    }

    if (!matchesRestaurantBudget(restaurant, state.maxBudget)) {
      return false;
    }

    for (const tagKey of state.selectedCoreTags) {
      if (!hasConfirmedCoreFeature(restaurant, tagKey, now)) {
        return false;
      }
    }

    return true;
  });

  if (state.sortBy === 'personal_preference') {
    const scoreById = personalization?.preferenceScoreById;
    return filtered
      .map((restaurant, idx) => ({
        restaurant,
        idx,
        score: scoreById?.[restaurant.id] ?? 0,
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const cmpTime = compareRestaurantsByTravelTime(
          a.restaurant,
          b.restaurant,
          travelEstimatesById,
        );
        return cmpTime !== 0 ? cmpTime : a.idx - b.idx;
      })
      .map((entry) => entry.restaurant);
  }

  if (state.sortBy === 'price_asc') {
    // Decorate with original index for 100% deterministic stable tie-breaking
    return filtered
      .map((restaurant, idx) => ({ restaurant, idx }))
      .sort((a, b) => {
        const cmp = compareRestaurantsByPublicPrice(a.restaurant, b.restaurant, 'asc');
        return cmp !== 0 ? cmp : a.idx - b.idx;
      })
      .map((entry) => entry.restaurant);
  }

  if (state.sortBy === 'distance_asc') {
    return filtered
      .map((restaurant, idx) => ({ restaurant, idx }))
      .sort((a, b) => {
        const cmp = compareRestaurantsByDistance(a.restaurant, b.restaurant, travelEstimatesById);
        return cmp !== 0 ? cmp : a.idx - b.idx;
      })
      .map((entry) => entry.restaurant);
  }

  if (state.sortBy === 'travel_time_asc') {
    return filtered
      .map((restaurant, idx) => ({ restaurant, idx }))
      .sort((a, b) => {
        const cmp = compareRestaurantsByTravelTime(a.restaurant, b.restaurant, travelEstimatesById);
        return cmp !== 0 ? cmp : a.idx - b.idx;
      })
      .map((entry) => entry.restaurant);
  }

  return filtered;
}

export interface AvailableCuisineParentInfo {
  id: CuisineParentId;
  label: string;
  restaurantCount: number;
  availableSubcategories: Array<{
    id: CuisineSubcategoryId;
    label: string;
    restaurantCount: number;
  }>;
}

/**
 * Computes available cuisine parents and PO-approved subcategories STRICTLY from public eligible restaurants.
 * - Subcategories with `0` public restaurants are hidden by default (unless currently selected by the user,
 *   so an active selection is never unexpectedly ripped away!).
 * - Keeps the full 11-parent + 15-subcategory dictionary intact so adding real store associations in future
 *   data updates automatically surfaces subcategories with zero UI code changes.
 */
export function computeAvailableCuisineTaxonomy(
  publicRestaurants: readonly Restaurant[],
  currentlySelectedSubcategories: readonly CuisineSubcategoryId[] = [],
): AvailableCuisineParentInfo[] {
  const selectedSubSet = new Set<CuisineSubcategoryId>(currentlySelectedSubcategories);

  return OFFICIAL_CUISINE_PARENTS.map((parent) => {
    const parentCount = publicRestaurants.filter((r) =>
      matchesRestaurantCuisineSelection(r, [parent.id], []),
    ).length;

    const availableSubcategories = parent.childIds
      .map((childId) => {
        const count = publicRestaurants.filter((r) =>
          matchesRestaurantCuisineSelection(r, [], [childId]),
        ).length;
        return {
          id: childId,
          label: CUISINE_SUBCATEGORY_DICTIONARY[childId],
          restaurantCount: count,
        };
      })
      .filter((sub) => sub.restaurantCount > 0 || selectedSubSet.has(sub.id));

    return {
      id: parent.id,
      label: parent.label,
      restaurantCount: parentCount,
      availableSubcategories,
    };
  });
}

export type EmptySearchReasonKind =
  | 'favorites_empty'
  | 'price_data_insufficient'
  | 'feature_data_pending'
  | 'opening_hours_unverified'
  | 'no_text_match'
  | 'combined_filters_empty'
  | 'dataset_empty';

export interface EmptySearchDiagnostic {
  kind: EmptySearchReasonKind;
  title: string;
  description: string;
  /** Optional targeted relax action button label + state patch. */
  relaxActionLabel?: string;
  relaxPatch?: Partial<RestaurantSearchState>;
}

const CORE_TAG_LABEL_BY_KEY: Record<string, string> = /*#__PURE__*/ (() => {
  const map: Record<string, string> = {};
  for (const tag of TAG_DICTIONARY_METADATA as readonly TagDictionaryMetadataEntry[]) {
    map[`${tag.category}:${tag.tagId}`] =
      tag.category === 'occasion' && tag.tagId === 'group_dining' ? '適合多人聚餐' : tag.label;
  }
  return map;
})();

/**
 * Classifies WHY a search/filter yielded 0 restaurants so the UI can communicate honestly
 * without faking results, auto-clearing user filters, or misstating unknown data as negative facts.
 */
export function classifyEmptySearchReason(
  allRestaurants: readonly Restaurant[],
  state: RestaurantSearchState,
  now: Date = new Date(),
  favoriteIds?: ReadonlySet<string> | readonly string[],
): EmptySearchDiagnostic {
  if (allRestaurants.length === 0) {
    return {
      kind: 'dataset_empty',
      title: '目前沒有可顯示的餐廳資料',
      description: '請確認資料來源或稍後再試。',
    };
  }

  // 0. Favorites filter active with 0 saved favorites (or none matching current dataset)
  if (state.favoritesOnly) {
    const favSet = toFavoriteSet(favoriteIds);
    const savedInDataset = favSet ? allRestaurants.filter((r) => favSet.has(r.id)).length : 0;
    if (savedInDataset === 0) {
      return {
        kind: 'favorites_empty',
        title: '目前尚未收藏任何餐廳',
        description: '點擊餐廳卡片或詳情頁的愛心圖示即可收藏，資料僅保存在此瀏覽器本機。',
        relaxActionLabel: '查看全部餐廳',
        relaxPatch: { favoritesOnly: false },
      };
    }
  }

  // 1. Price data insufficient across public dataset (e.g. all 15 stores currently awaiting in-store menu photos)
  if (state.maxBudget !== null) {
    const pricedCount = allRestaurants.filter((r) => getPublicMealRange(r) !== null).length;
    if (pricedCount === 0) {
      return {
        kind: 'price_data_insufficient',
        title: `目前尚無可確認符合「$${state.maxBudget} 內」的店家`,
        description:
          '目前已收錄店家的店內實際消費區間仍在實地查證補充中（不採用外送平台價格），暫無法依預算篩選，並不代表周邊沒有符合預算的店家。',
        relaxActionLabel: '改為不限預算',
        relaxPatch: { maxBudget: null },
      };
    }
  }

  // 2. Selected core feature(s) have 0 confirmed records in current public dataset
  if (state.selectedCoreTags.length > 0) {
    const unconfirmedTags = state.selectedCoreTags.filter(
      (tagKey) => !allRestaurants.some((r) => hasConfirmedCoreFeature(r, tagKey, now)),
    );
    if (unconfirmedTags.length > 0) {
      const tagLabels = unconfirmedTags.map((k) => CORE_TAG_LABEL_BY_KEY[k] ?? k).join('、');
      return {
        kind: 'feature_data_pending',
        title: `「${tagLabels}」特色資料尚待實地確認`,
        description:
          '目前收錄店家尚未完成此項特色的實地查證紀錄（未知並不代表店家沒有提供該項服務），待調查補充後將自動顯示。',
        relaxActionLabel: '清除特色篩選',
        relaxPatch: { selectedCoreTags: [] },
      };
    }
  }

  // 3. Open now filter active & no store can currently be confirmed open
  if (state.openNowOnly) {
    const openCount = allRestaurants.filter((r) => isRestaurantCurrentlyOpen(r, now)).length;
    if (openCount === 0) {
      return {
        kind: 'opening_hours_unverified',
        title: '目前無可確認正在營業中的店家',
        description:
          '依目前台北時間與可信營業時段尚無確認營業中的店家（營業時間待查證或有衝突的店家不計入營業中）。',
        relaxActionLabel: '取消「營業中」',
        relaxPatch: { openNowOnly: false },
      };
    }
  }

  // 4. Keyword alone matched zero restaurants
  const trimmedQuery = state.query.trim();
  if (trimmedQuery.length > 0) {
    const textOnlyCount = allRestaurants.filter((r) =>
      matchesRestaurantTextQuery(r, trimmedQuery, now),
    ).length;
    if (textOnlyCount === 0) {
      return {
        kind: 'no_text_match',
        title: `找不到符合「${trimmedQuery}」的餐廳`,
        description: '試試改用較簡短的店名、別稱或料理大類（如「麵類」、「早餐」、「鍋物」）。',
        relaxActionLabel: '清除搜尋字詞',
        relaxPatch: { query: '' },
      };
    }
  }

  // 5. Combined conditions yielded 0 matches
  return {
    kind: 'combined_filters_empty',
    relaxActionLabel: '清除全部篩選',
    relaxPatch: createDefaultSearchState(),
    title: '目前條件組合下沒有完全符合的餐廳',
    description:
      '您同時套用了多項篩選條件，或部分符合條件的店家尚有待實地確認的資訊，建議放寬部分條件再試試。',
  };
}

/**
 * Helper to toggle a cuisine parent cleanly in search state:
 * - Turning a parent OFF also removes its child subcategories so no dangling hidden children remain.
 */
export function toggleCuisineParentInState(
  state: RestaurantSearchState,
  parentId: CuisineParentId,
): RestaurantSearchState {
  const exists = state.selectedCuisineParents.includes(parentId);
  if (exists) {
    return {
      ...state,
      selectedCuisineParents: state.selectedCuisineParents.filter((id) => id !== parentId),
      selectedCuisineSubcategories: state.selectedCuisineSubcategories.filter(
        (subId) => getSubcategoryParentId(subId) !== parentId,
      ),
    };
  }
  return {
    ...state,
    selectedCuisineParents: [...state.selectedCuisineParents, parentId],
  };
}

/**
 * Helper to toggle a cuisine subcategory cleanly in search state:
 * - Turning a subcategory ON automatically ensures its parent is marked selected.
 * - Turning a subcategory OFF keeps its parent selected (so user can broaden back to the parent easily!).
 */
export function toggleCuisineSubcategoryInState(
  state: RestaurantSearchState,
  subId: CuisineSubcategoryId,
): RestaurantSearchState {
  const exists = state.selectedCuisineSubcategories.includes(subId);
  if (exists) {
    return {
      ...state,
      selectedCuisineSubcategories: state.selectedCuisineSubcategories.filter((id) => id !== subId),
    };
  }
  const parentId = getSubcategoryParentId(subId);
  const nextParents = state.selectedCuisineParents.includes(parentId)
    ? state.selectedCuisineParents
    : [...state.selectedCuisineParents, parentId];
  return {
    ...state,
    selectedCuisineParents: nextParents,
    selectedCuisineSubcategories: [...state.selectedCuisineSubcategories, subId],
  };
}

export function toggleCoreTagInState(
  state: RestaurantSearchState,
  tagKey: string,
): RestaurantSearchState {
  const exists = state.selectedCoreTags.includes(tagKey);
  return {
    ...state,
    selectedCoreTags: exists
      ? state.selectedCoreTags.filter((k) => k !== tagKey)
      : [...state.selectedCoreTags, tagKey],
  };
}
