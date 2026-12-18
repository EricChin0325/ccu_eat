import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  ChevronDown,
  Heart,
  RefreshCw,
  Route,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { cn } from '@/shared/lib/cn';
import { getRestaurantDisplayName } from '@/features/restaurants/data/restaurantRepository';
import { CAMPUS_ZONE_LABELS, type Restaurant } from '@/features/restaurants/data/schema';
import { getOpeningBadgeVariant } from '@/features/restaurants/domain/openingHours';
import type { RestaurantSearchState } from '@/features/restaurants/domain/searchEngine';
import { formatCompactTravelSummary, TRAVEL_MODE_LABELS } from '@/features/routing/formatters';
import type { TravelEstimate, TravelMode } from '@/features/routing/types';
import { hasAnySavedPreferenceSettings } from './preferencesStorage';
import { computeRecommendations } from './recommendationEngine';
import type { UserPreferencesV1 } from './types';

interface WhatToEatPanelProps {
  allRestaurants: readonly Restaurant[];
  searchState: RestaurantSearchState;
  preferences: UserPreferencesV1;
  estimatesById: Record<string, TravelEstimate>;
  travelMode: TravelMode;
  isCalculating: boolean;
  now: Date;
  onSelectRestaurant: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onOpenPreferences: () => void;
}

const OPENING_SHORT_LABELS: Record<string, string> = {
  open_estimated: '推算營業中',
  closing_soon: '即將打烊',
  conflict: '時段待核對',
  unknown: '營業時間待確認',
};

/**
 * Low-footprint, default-collapsed "不知道吃什麼？" recommendation drawer (Task 005 Decision #1).
 * - Collapsed: single 36px row inside the list area (0px taken from the map or top search bar).
 * - Expanded: shows up to 3 strictly eligible, honestly reasoned recommendations (never pads, never shows closed stores).
 */
export function WhatToEatPanel({
  allRestaurants,
  searchState,
  preferences,
  estimatesById,
  travelMode,
  isCalculating,
  now,
  onSelectRestaurant,
  onToggleFavorite,
  onOpenPreferences,
}: WhatToEatPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [batchOffset, setBatchOffset] = useState(0);
  // Snapshot favorites for batch stability while expanded (when !favoritesOnly),
  // so tapping a heart on Batch 1+ never yanks the card out from under the user's finger.
  const [scoringFavoritesSnapshot, setScoringFavoritesSnapshot] = useState<string[]>(
    () => preferences.favorites,
  );

  const hasPrefs = useMemo(
    () => hasAnySavedPreferenceSettings(preferences) || preferences.favorites.length > 0,
    [preferences],
  );

  const effectivePreferencesForScoring = useMemo<UserPreferencesV1>(() => {
    if (searchState.favoritesOnly) return preferences;
    return {
      ...preferences,
      favorites: scoringFavoritesSnapshot,
    };
  }, [preferences, scoringFavoritesSnapshot, searchState.favoritesOnly]);

  // Only compute full recommendation list when expanded (zero overhead while collapsed)
  const result = useMemo(() => {
    if (!isExpanded) return null;
    return computeRecommendations({
      allRestaurants,
      searchState,
      preferences: effectivePreferencesForScoring,
      travelEstimatesById: isCalculating ? {} : estimatesById,
      now,
      maxResults: 3,
      batchOffset,
    });
  }, [
    allRestaurants,
    batchOffset,
    effectivePreferencesForScoring,
    estimatesById,
    isCalculating,
    isExpanded,
    now,
    searchState,
  ]);

  const handleToggleExpand = () => {
    setIsExpanded((prev) => {
      if (!prev) {
        setBatchOffset(0);
        setScoringFavoritesSnapshot(preferences.favorites);
      }
      return !prev;
    });
  };

  return (
    <section
      aria-label="不知道吃什麼推薦"
      data-testid="what-to-eat-section"
      data-expanded={isExpanded ? 'true' : 'false'}
      className="rounded-[var(--radius-lg)] border border-line-subtle bg-elevated/95 shadow-[var(--shadow-xs)] transition-colors"
    >
      {/* Compact single-row trigger (36px collapsed footprint) */}
      <button
        type="button"
        onClick={handleToggleExpand}
        aria-expanded={isExpanded}
        data-testid="what-to-eat-toggle"
        className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 px-3 text-left transition-colors hover:bg-subtle/60"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand" />
          <span className="truncate text-xs font-semibold text-ink">不知道吃什麼？</span>
          <span className="truncate text-[11px] text-ink-muted">
            {hasPrefs ? '依偏好與目前條件挑 3 家' : '依目前條件挑 3 家'}
          </span>
        </span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-200',
            isExpanded && 'rotate-180 text-brand',
          )}
        />
      </button>

      {isExpanded && result && (
        <div
          data-testid="what-to-eat-panel"
          className="popover-enter border-t border-line-subtle px-3 pt-2.5 pb-3"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>
              依目前條件・{TRAVEL_MODE_LABELS[travelMode]}
              {result.primaryOpenCount > 0
                ? `（營業中優先，共 ${result.totalEligibleCount} 家候選）`
                : result.secondaryFallbackCount > 0
                  ? '（目前以時段待確認候補為主）'
                  : ''}
            </span>
            <div className="flex items-center gap-2">
              {result.hasMoreBatches && (
                <button
                  type="button"
                  onClick={() => setBatchOffset((prev) => prev + 1)}
                  data-testid="what-to-eat-shuffle-btn"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line-subtle bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:bg-subtle"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>換一批</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenPreferences}
                data-testid="what-to-eat-open-prefs-btn"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line-subtle bg-canvas px-2 py-0.5 text-[11px] font-medium text-brand transition-colors hover:bg-brand-soft"
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>偏好</span>
              </button>
            </div>
          </div>

          {result.items.length === 0 && result.emptyReason ? (
            <div
              data-testid="what-to-eat-empty"
              data-empty-kind={result.emptyReason.kind}
              className="rounded-[var(--radius-md)] bg-subtle/70 px-3 py-3 text-center"
            >
              <p className="text-xs font-semibold text-ink">{result.emptyReason.title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">
                {result.emptyReason.description}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2" data-testid="what-to-eat-list">
              {result.items.map((item) => {
                const { restaurant, isSecondaryHoursFallback, openingState, reasons } = item;
                const displayName = getRestaurantDisplayName(restaurant);
                const isFav = preferences.favorites.includes(restaurant.id);
                const liveEst = isCalculating ? undefined : estimatesById[restaurant.id];
                const travelSummary = formatCompactTravelSummary(liveEst);

                return (
                  <div
                    key={restaurant.id}
                    data-testid={`what-to-eat-card-${restaurant.id}`}
                    data-secondary-fallback={isSecondaryHoursFallback ? 'true' : 'false'}
                    className="rounded-[var(--radius-md)] border border-line-subtle bg-canvas/75 p-2.5 transition-colors hover:border-line"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectRestaurant(restaurant.id)}
                        className="min-w-0 flex-1 cursor-pointer text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant="neutral">{CAMPUS_ZONE_LABELS[restaurant.zone]}</Badge>
                          <Badge variant={getOpeningBadgeVariant(openingState)}>
                            {OPENING_SHORT_LABELS[openingState] ?? '營業時間待確認'}
                          </Badge>
                          {isSecondaryHoursFallback && (
                            <Badge variant="warning" data-testid="secondary-hours-fallback-badge">
                              次級候補
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 truncate text-sm font-semibold text-ink">
                          {displayName}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleFavorite(restaurant.id)}
                        aria-label={isFav ? `取消收藏 ${displayName}` : `收藏 ${displayName}`}
                        aria-pressed={isFav}
                        data-testid={`what-to-eat-fav-${restaurant.id}`}
                        className={cn(
                          'flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors',
                          isFav
                            ? 'bg-brand-soft text-brand'
                            : 'text-ink-muted hover:bg-subtle hover:text-ink',
                        )}
                      >
                        <Heart className={cn('h-3.5 w-3.5', isFav && 'fill-current')} />
                      </button>
                    </div>

                    <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-ink-secondary">
                      <Route className="h-3 w-3 shrink-0 text-brand" />
                      <span className="truncate font-medium text-ink tabular-nums">
                        {travelSummary.primaryText}
                      </span>
                      {travelSummary.badgeText && (
                        <span
                          className={cn(
                            'shrink-0 rounded-full px-1.5 py-0.5 text-[10px]',
                            travelSummary.isEstimatedOrFallback
                              ? 'bg-warning-bg text-warning'
                              : 'bg-subtle text-ink-muted',
                          )}
                        >
                          {travelSummary.badgeText}
                        </span>
                      )}
                    </div>

                    {reasons.length > 0 && (
                      <div
                        className="mt-1.5 flex flex-wrap gap-1"
                        data-testid="what-to-eat-reasons"
                      >
                        {reasons.map((reason) => (
                          <span
                            key={`${reason.kind}-${reason.label}`}
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[10.5px] font-medium',
                              reason.kind === 'hours_unverified_fallback' ||
                                reason.kind === 'travel_rough_reference'
                                ? 'bg-warning-bg text-warning'
                                : reason.kind === 'favorite'
                                  ? 'bg-brand-soft text-brand'
                                  : 'bg-subtle text-ink-secondary',
                            )}
                          >
                            {reason.label}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="mt-2 flex items-center justify-between border-t border-line-subtle/80 pt-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => onSelectRestaurant(restaurant.id)}
                        className="cursor-pointer font-medium text-ink-secondary hover:text-ink"
                      >
                        在地圖上查看
                      </button>
                      <Link
                        to={`/restaurant/${restaurant.slug}`}
                        className="inline-flex items-center gap-0.5 font-medium text-brand hover:underline"
                      >
                        <span>詳情</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
