import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type TransitionEvent,
} from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  ChevronDown,
  Heart,
  Radar,
  RefreshCw,
  Route,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import { getLocalizedZoneShortLabel } from '@/shared/i18n/restaurantLocale';
import { cn } from '@/shared/lib/cn';
import { getRestaurantDisplayName } from '@/features/restaurants/data/restaurantRepository';
import type { Restaurant } from '@/features/restaurants/data/schema';
import { getOpeningBadgeVariant } from '@/features/restaurants/domain/openingHours';
import type { RestaurantSearchState } from '@/features/restaurants/domain/searchEngine';
import { formatCompactTravelSummary } from '@/features/routing/formatters';
import type { TravelEstimate, TravelMode } from '@/features/routing/types';
import {
  createInitialFilterModalState,
  reduceFilterModalState,
} from '@/features/search/filterModalTransition';
import { hasAnySavedPreferenceSettings } from './preferencesStorage';
import { computeRecommendations } from './recommendationEngine';
import type { UserPreferencesV1 } from './types';

interface WhatToEatPanelProps {
  allRestaurants: readonly Restaurant[];
  searchState: RestaurantSearchState;
  preferences: UserPreferencesV1;
  estimatesById: Record<string, TravelEstimate>;
  travelMode?: TravelMode;
  isCalculating: boolean;
  now: Date;
  forceClose?: boolean;
  onSelectRestaurant: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onDraw: () => void;
  onOpenPreferences: () => void;
}

const DRAWER_DURATION_MS = 240;
const DRAWER_EASING = 'cubic-bezier(0.25, 0.8, 0.25, 1)';

const OPENING_SHORT_LABELS_ZH: Record<string, string> = {
  open: '營業中',
  open_estimated: '營業中',
  closing_soon: '即將打烊',
  conflict: '時段待核對',
  unknown: '營業時間待確認',
  hours_unknown: '營業時間待確認',
};

const OPENING_SHORT_LABELS_EN: Record<string, string> = {
  open: 'Open',
  open_estimated: 'Open',
  closing_soon: 'Closing Soon',
  conflict: 'Hours TBD',
  unknown: 'Hours TBD',
  hours_unknown: 'Hours TBD',
};

/**
 * Slim top-docked "不知道吃什麼？" smart meal-picker entry directly beneath SearchControlBar.
 * - Collapsed: ultra-slim 32px strip (minimal mobile footprint, never crowds map or bottom sheet).
 * - Expanded: smoothly glides down as a floating glass overlay over `<main>` without pushing layout.
 * - Strictly preserves Decision #2/#3/#6 (max 3 stores, never pads, excludes closed, honest reasons).
 */
export function WhatToEatPanel({
  allRestaurants,
  searchState,
  preferences,
  estimatesById,
  isCalculating,
  now,
  forceClose = false,
  onSelectRestaurant,
  onToggleFavorite,
  onDraw,
  onOpenPreferences,
}: WhatToEatPanelProps) {
  const locale = useLocale();
  const msg = useMessages();
  const prefersReducedMotion = usePrefersReducedMotion();
  const [isExpanded, setIsExpanded] = useState(false);
  const [drawerState, dispatchDrawer] = useReducer(
    reduceFilterModalState,
    undefined,
    createInitialFilterModalState,
  );
  const [batchOffset, setBatchOffset] = useState(0);
  // Snapshot favorites for batch stability while open (when !favoritesOnly),
  // so tapping a heart on Batch 1+ never yanks the card out from under the user's finger.
  const [scoringFavoritesSnapshot, setScoringFavoritesSnapshot] = useState<string[]>(
    () => preferences.favorites,
  );
  const rootRef = useRef<HTMLElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const wasExpandedRef = useRef(false);

  const drawerPhase = drawerState.phase;
  const isEntered = drawerState.isEntered;

  const closeDrawer = useCallback(() => {
    setIsExpanded(false);
  }, []);

  // Auto-close when another modal opens
  useEffect(() => {
    if (forceClose && isExpanded) {
      setIsExpanded(false);
    }
  }, [forceClose, isExpanded]);

  // Drive smooth open / close lifecycle via idempotent 4-phase reducer
  useEffect(() => {
    const wasExpanded = wasExpandedRef.current;
    wasExpandedRef.current = isExpanded;

    if (isExpanded) {
      dispatchDrawer({ type: 'OPEN', reducedMotion: prefersReducedMotion });
    } else if (wasExpanded) {
      dispatchDrawer({ type: 'CLOSE', reducedMotion: prefersReducedMotion });
    }
  }, [isExpanded, prefersReducedMotion]);

  useEffect(() => {
    if (prefersReducedMotion) {
      dispatchDrawer({ type: 'REDUCED_MOTION_CHANGED', reducedMotion: true });
    }
  }, [prefersReducedMotion]);

  // Frame-0 paint commit before gliding in
  useEffect(() => {
    if (prefersReducedMotion || drawerPhase !== 'opening' || isEntered) return undefined;
    if (drawerRef.current) {
      void drawerRef.current.offsetHeight;
    }
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      dispatchDrawer({ type: 'ENTER_FRAME_READY' });
      return undefined;
    }
    const frameId = window.requestAnimationFrame(() => {
      dispatchDrawer({ type: 'ENTER_FRAME_READY' });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [drawerPhase, isEntered, prefersReducedMotion]);

  // Fallback completion timer if transitionend is dropped
  useEffect(() => {
    if (prefersReducedMotion || (drawerPhase !== 'opening' && drawerPhase !== 'closing')) {
      return undefined;
    }
    const timerId = window.setTimeout(() => {
      dispatchDrawer({
        type: drawerPhase === 'opening' ? 'OPEN_COMPLETE' : 'CLOSE_COMPLETE',
      });
    }, DRAWER_DURATION_MS + 120);
    return () => window.clearTimeout(timerId);
  }, [drawerPhase, prefersReducedMotion]);

  // Dismiss on outside click or Escape
  useEffect(() => {
    if (!isExpanded) return undefined;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current && !rootRef.current.contains(target)) {
        closeDrawer();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeDrawer();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeDrawer, isExpanded]);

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

  const isMounted = drawerPhase !== 'closed';

  // Compute recommendations only while mounted (zero overhead while collapsed)
  const result = useMemo(() => {
    if (!isMounted) return null;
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
    isMounted,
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

  const handleDrawerTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;
    if (drawerPhase === 'opening' && isEntered) {
      dispatchDrawer({ type: 'OPEN_COMPLETE' });
    } else if (drawerPhase === 'closing') {
      dispatchDrawer({ type: 'CLOSE_COMPLETE' });
    }
  };

  const isVisibleMotion = (drawerPhase === 'opening' && isEntered) || drawerPhase === 'open';
  const drawerTransform = isVisibleMotion ? 'translate3d(0, 0, 0)' : 'translate3d(0, -10px, 0)';
  const drawerOpacity = isVisibleMotion ? 1 : 0;
  const drawerTransition = prefersReducedMotion
    ? 'none'
    : drawerPhase === 'opening' && !isEntered
      ? 'none'
      : `transform ${DRAWER_DURATION_MS}ms ${DRAWER_EASING}, opacity 180ms ease-out`;

  return (
    <section
      ref={rootRef}
      aria-label="不知道吃什麼推薦"
      data-testid="what-to-eat-section"
      data-expanded={isExpanded ? 'true' : 'false'}
      data-drawer-phase={drawerPhase}
      className={cn(
        'relative shrink-0 border-b border-line-subtle bg-elevated/95',
        isMounted ? 'z-40' : 'z-20',
      )}
    >
      {/* Ultra-slim 32px collapsed strip right beneath SearchControlBar */}
      <div className="flex h-8 items-center px-3 lg:h-9 lg:px-4">
        <button
          type="button"
          onClick={handleToggleExpand}
          aria-expanded={isExpanded}
          data-testid="what-to-eat-toggle"
          className={cn(
            'flex h-7 w-full cursor-pointer items-center justify-between gap-2 rounded-full px-2 text-left transition-colors hover:bg-subtle/70 active:bg-subtle lg:max-w-[420px]',
            isExpanded && 'bg-brand-soft/60',
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand" />
            <span className="truncate text-xs font-semibold text-ink">{msg.whatToEat.title}</span>
            <span className="truncate text-[11px] text-ink-muted">
              {locale === 'en'
                ? hasPrefs
                  ? '3 picks by your prefs & filters'
                  : msg.whatToEat.subtitle
                : hasPrefs
                  ? '依偏好與目前條件挑 3 家'
                  : '依目前條件挑 3 家'}
            </span>
          </span>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-200 lg:ml-auto',
              isExpanded && 'rotate-180 text-brand',
            )}
          />
        </button>
      </div>

      {/* Floating Overlay Drawer (glides down cleanly without shifting map or bottom sheet) */}
      {isMounted && result && (
        <>
          {/* Subtle scrim backdrop beneath drawer for effortless outside tap dismissal */}
          <div
            aria-hidden="true"
            data-testid="what-to-eat-backdrop"
            onClick={closeDrawer}
            style={{
              opacity: isVisibleMotion ? 1 : 0,
              transition: prefersReducedMotion ? 'none' : 'opacity 180ms ease-out',
            }}
            className={cn(
              'absolute inset-x-0 top-full z-20 h-[100dvh] bg-ink/20 backdrop-blur-[1px]',
              isVisibleMotion ? 'pointer-events-auto' : 'pointer-events-none',
            )}
          />

          <div
            ref={drawerRef}
            data-testid="what-to-eat-panel"
            data-drawer-phase={drawerPhase}
            onTransitionEnd={handleDrawerTransitionEnd}
            style={{
              transform: drawerTransform,
              opacity: drawerOpacity,
              transition: drawerTransition,
            }}
            className={cn(
              'glass-popover absolute top-full right-0 left-0 z-30 max-h-[min(64dvh,430px)] overflow-y-auto overscroll-contain rounded-b-[20px] border-x border-b border-line px-3 pt-2.5 pb-3 shadow-[var(--shadow-lg)] will-change-transform lg:max-w-[440px]',
              isVisibleMotion ? 'pointer-events-auto' : 'pointer-events-none',
            )}
          >
            <div className="mb-2 flex items-center justify-end gap-1.5">
              <button
                type="button"
                aria-haspopup="dialog"
                data-testid="radar-entry"
                onClick={() => {
                  closeDrawer();
                  rootRef.current
                    ?.querySelector<HTMLButtonElement>('[aria-expanded]')
                    ?.focus({ preventScroll: true });
                  onDraw();
                }}
                className="mr-auto inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-brand px-3 text-xs font-semibold text-brand-fg hover:bg-brand-hover"
              >
                <Radar size={16} />
                {msg.whatToEat.drawBtn}
              </button>
              {result.hasMoreBatches && (
                <button
                  type="button"
                  onClick={() => setBatchOffset((prev) => prev + 1)}
                  data-testid="what-to-eat-shuffle-btn"
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-line-subtle bg-elevated px-2.5 text-[11px] font-medium text-ink transition-colors hover:bg-subtle"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{msg.whatToEat.shuffleBtn}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  closeDrawer();
                  onOpenPreferences();
                }}
                data-testid="what-to-eat-open-prefs-btn"
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-line-subtle bg-elevated px-2.5 text-[11px] font-medium text-brand transition-colors hover:bg-brand-soft"
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>{msg.whatToEat.prefsBtn}</span>
              </button>
            </div>

            {result.items.length === 0 && result.emptyReason ? (
              <div
                data-testid="what-to-eat-empty"
                data-empty-kind={result.emptyReason.kind}
                className="rounded-[14px] bg-subtle/75 px-3 py-3.5 text-center"
              >
                <p className="text-xs font-semibold text-ink">
                  {locale === 'en'
                    ? result.emptyReason.kind === 'all_closed_now'
                      ? msg.whatToEat.emptyAllClosedTitle
                      : result.emptyReason.kind === 'hard_filter_empty'
                        ? msg.whatToEat.emptyHardFilterTitle
                        : result.emptyReason.kind === 'travel_unreachable'
                          ? msg.whatToEat.emptyUnreachableTitle
                          : msg.whatToEat.emptyDatasetTitle
                    : result.emptyReason.title}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">
                  {locale === 'en'
                    ? result.emptyReason.kind === 'all_closed_now'
                      ? msg.whatToEat.emptyAllClosedDesc
                      : result.emptyReason.kind === 'hard_filter_empty'
                        ? msg.whatToEat.emptyHardFilterDesc
                        : result.emptyReason.kind === 'travel_unreachable'
                          ? msg.whatToEat.emptyUnreachableDesc
                          : msg.whatToEat.emptyDatasetDesc
                    : result.emptyReason.description}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2" data-testid="what-to-eat-list">
                {result.items.map((item) => {
                  const { restaurant, isSecondaryHoursFallback, openingState, reasons } = item;
                  const displayName = getRestaurantDisplayName(restaurant, locale);
                  const isFav = preferences.favorites.includes(restaurant.id);
                  const liveEst = isCalculating ? undefined : estimatesById[restaurant.id];
                  const travelSummary = formatCompactTravelSummary(liveEst, locale);
                  const openingShortMap =
                    locale === 'en' ? OPENING_SHORT_LABELS_EN : OPENING_SHORT_LABELS_ZH;

                  return (
                    <div
                      key={restaurant.id}
                      data-testid={`what-to-eat-card-${restaurant.id}`}
                      data-secondary-fallback={isSecondaryHoursFallback ? 'true' : 'false'}
                      className="rounded-[14px] border border-line-subtle bg-elevated/95 p-2.5 transition-colors hover:border-line"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            closeDrawer();
                            onSelectRestaurant(restaurant.id);
                          }}
                          className="min-w-0 flex-1 cursor-pointer text-left"
                        >
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant={getOpeningBadgeVariant(openingState)}>
                              {openingShortMap[openingState] ??
                                (locale === 'en' ? 'Hours TBD' : '營業時間待確認')}
                            </Badge>
                            <span className="text-[11px] font-medium text-ink-muted">
                              {getLocalizedZoneShortLabel(restaurant.zone, locale)}
                            </span>
                            {isSecondaryHoursFallback && (
                              <Badge variant="warning" data-testid="secondary-hours-fallback-badge">
                                {locale === 'en' ? 'Backup Pick' : '次級候補'}
                              </Badge>
                            )}
                          </div>
                          <p className="mt-1 truncate text-[14px] font-semibold text-ink">
                            {displayName}
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleFavorite(restaurant.id)}
                          aria-label={
                            isFav
                              ? msg.list.favoriteRemoveAria(displayName)
                              : msg.list.favoriteAddAria(displayName)
                          }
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

                      <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] text-ink-secondary">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <Route className="h-3 w-3 shrink-0 text-brand" />
                          <span className="truncate font-semibold text-ink tabular-nums">
                            {travelSummary.primaryText}
                          </span>
                          {travelSummary.badgeText && (
                            <span
                              className={cn(
                                'shrink-0 rounded-md px-1.5 py-0.5 text-[10px]',
                                travelSummary.isEstimatedOrFallback
                                  ? 'bg-warning-bg text-warning'
                                  : 'bg-subtle text-ink-muted',
                              )}
                            >
                              {travelSummary.badgeText}
                            </span>
                          )}
                        </div>
                        <Link
                          to={`/restaurant/${restaurant.slug}`}
                          onClick={closeDrawer}
                          className="inline-flex shrink-0 items-center gap-0.5 text-[11.5px] font-medium text-brand hover:underline"
                        >
                          <span>{msg.list.detailShort}</span>
                          <ArrowRight className="h-3 w-3" />
                        </Link>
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
                                reason.kind === 'favorite'
                                  ? 'bg-brand-soft text-brand'
                                  : reason.kind === 'hours_unverified_fallback'
                                    ? 'bg-warning-bg text-warning'
                                    : 'bg-subtle text-ink-secondary',
                              )}
                            >
                              {locale === 'en' ? msg.whatToEat.reasons[reason.kind] : reason.label}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
