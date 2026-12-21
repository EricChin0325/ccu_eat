import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Heart, RefreshCw, RotateCcw, Route, SearchX } from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import {
  getLocalizedZoneShortLabel,
  localizeOpeningEvaluation,
} from '@/shared/i18n/restaurantLocale';
import { cn } from '@/shared/lib/cn';
import { formatCompactTravelSummary } from '@/features/routing/formatters';
import type { RoadGraphStatus } from '@/features/routing/routingClient';
import type { TravelEstimate } from '@/features/routing/types';
import {
  formatRestaurantPrice,
  getEffectiveMealRange,
  getRestaurantCuisineLabels,
  getRestaurantDisplayName,
} from '../data/restaurantRepository';
import type { Restaurant } from '../data/schema';
import { evaluateOpeningStatus, getOpeningBadgeVariant } from '../domain/openingHours';
import type { EmptySearchDiagnostic, RestaurantSearchState } from '../domain/searchEngine';

interface RestaurantListProps {
  restaurants: readonly Restaurant[];
  selectedRestaurantId: string | null;
  onSelectRestaurant: (id: string) => void;
  layout?: 'column' | 'grid';
  warnings?: readonly string[];
  estimatesById?: Record<string, TravelEstimate>;
  originLabel?: string;
  isCalculating?: boolean;
  usedFallback?: boolean;
  graphStatus?: RoadGraphStatus;
  onRetryRoadGraph?: () => void;
  /** Controls whether selecting an item scrolls the enclosing list container. Disabled in collapsed mobile map mode. */
  isVisible?: boolean;
  /** Shared live timestamp so opening badges stay aligned with the open-now filter. */
  now?: Date;
  /** Honest diagnostic explaining why the current search/filter combination yielded 0 stores. */
  emptyDiagnostic?: EmptySearchDiagnostic | null;
  onClearAllFilters?: () => void;
  onApplyRelaxPatch?: (patch: Partial<RestaurantSearchState>) => void;
  favoriteIds?: readonly string[];
  onToggleFavorite?: (id: string) => void;
  /** Optional compact slot rendered cleanly above cards (e.g. collapsed "不知道吃什麼？" trigger). */
  topSlot?: ReactNode;
}

export function RestaurantList({
  restaurants,
  selectedRestaurantId,
  onSelectRestaurant,
  layout = 'column',
  warnings = [],
  estimatesById,
  originLabel,
  isCalculating = false,
  usedFallback = false,
  graphStatus,
  onRetryRoadGraph,
  isVisible = true,
  now,
  emptyDiagnostic = null,
  onClearAllFilters,
  onApplyRelaxPatch,
  favoriteIds = [],
  onToggleFavorite,
  topSlot,
}: RestaurantListProps) {
  const locale = useLocale();
  const msg = useMessages();
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const favoriteSet = favoriteIds.length > 0 ? new Set(favoriteIds) : null;

  useEffect(() => {
    if (!selectedRestaurantId || !isVisible) return;
    const node = itemRefs.current.get(selectedRestaurantId);
    if (!node) return;

    // Scroll ONLY the dedicated list scroll container — never call scrollIntoView(), which
    // bubbles up to scroll ancestor overflow:hidden containers (e.g. <main> in WebKit/Blink).
    const scrollContainer = node.closest<HTMLElement>('[data-scroll-container="true"]');
    if (!scrollContainer) return;

    const containerRect = scrollContainer.getBoundingClientRect();
    const itemRect = node.getBoundingClientRect();
    if (containerRect.height <= 0 || itemRect.height <= 0) return;

    const topPadding = 12;
    const bottomPadding = 12;
    const isAbove = itemRect.top < containerRect.top + topPadding;
    const isBelow = itemRect.bottom > containerRect.bottom - bottomPadding;

    if (!isAbove && !isBelow) return;

    const targetTop = isAbove
      ? scrollContainer.scrollTop + (itemRect.top - containerRect.top) - topPadding
      : scrollContainer.scrollTop + (itemRect.bottom - containerRect.bottom) + bottomPadding;

    if (typeof scrollContainer.scrollTo === 'function') {
      scrollContainer.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    } else {
      scrollContainer.scrollTop = Math.max(0, targetTop);
    }
  }, [selectedRestaurantId, isVisible]);

  if (restaurants.length === 0 && topSlot) return <>{topSlot}</>;
  if (restaurants.length === 0) {
    const getLocalizedEmptyCopy = () => {
      if (locale !== 'en') {
        return {
          title: emptyDiagnostic?.title ?? '目前沒有可顯示的餐廳資料',
          description: emptyDiagnostic?.description ?? '請確認資料來源或稍後再試。',
          relaxActionLabel: emptyDiagnostic?.relaxActionLabel,
        };
      }
      switch (emptyDiagnostic?.kind) {
        case 'no_text_match':
          return {
            title: msg.list.emptyTitle,
            description:
              'No places matched your search keyword. Try a dish name or zone like Dachi or beef noodle.',
            relaxActionLabel: msg.list.emptyRelaxQuery,
          };
        case 'opening_hours_unverified':
          return {
            title: 'No places currently confirmed open',
            description: 'Turn off Open Now to see all matching spots and their opening hours.',
            relaxActionLabel: msg.list.emptyRelaxOpenNow,
          };
        case 'price_data_insufficient':
          return {
            title: 'No places confirmed within this budget',
            description: 'Try raising your budget limit or including stores with TBD prices.',
            relaxActionLabel: msg.list.emptyRelaxBudget,
          };
        case 'feature_data_pending':
          return {
            title: 'No places confirmed with this trait yet',
            description: 'Try clearing feature filters to view all spots.',
            relaxActionLabel: msg.list.emptyRelaxFilters,
          };
        case 'favorites_empty':
          return {
            title: 'No matching saved places',
            description:
              'Save places with the heart icon or turn off Saved Only to view all spots.',
            relaxActionLabel: msg.list.emptyRelaxFavorites,
          };
        case 'combined_filters_empty':
          return {
            title: msg.list.emptyTitle,
            description: 'Try clearing some filters or resetting all conditions.',
            relaxActionLabel: msg.list.emptyRelaxFilters,
          };
        default:
          return {
            title: 'No restaurant data available',
            description: 'Please check back later.',
            relaxActionLabel: undefined,
          };
      }
    };

    const { title, description, relaxActionLabel } = getLocalizedEmptyCopy();
    const showFilterActions =
      Boolean(emptyDiagnostic && emptyDiagnostic.kind !== 'dataset_empty') &&
      Boolean(onClearAllFilters || (emptyDiagnostic?.relaxPatch && onApplyRelaxPatch));

    return (
      <div className="flex flex-col gap-3">
        {topSlot}
        <div
          data-testid="restaurant-list-empty"
          data-empty-reason={emptyDiagnostic?.kind ?? 'dataset_empty'}
          className="flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-line-subtle bg-elevated px-6 py-8 text-center"
        >
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-ink-muted">
            <SearchX className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-ink">{title}</p>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-ink-secondary">
            {description}
          </p>
          {showFilterActions && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {relaxActionLabel && emptyDiagnostic?.relaxPatch && onApplyRelaxPatch && (
                <button
                  type="button"
                  onClick={() => onApplyRelaxPatch(emptyDiagnostic.relaxPatch!)}
                  data-testid="empty-relax-action-btn"
                  className="inline-flex h-9 cursor-pointer items-center rounded-full bg-brand px-4 text-xs font-semibold text-brand-fg shadow-[var(--shadow-xs)] transition-opacity hover:opacity-95"
                >
                  {relaxActionLabel}
                </button>
              )}
              {onClearAllFilters && (
                <button
                  type="button"
                  onClick={onClearAllFilters}
                  data-testid="empty-reset-all-btn"
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line-subtle bg-canvas px-4 text-xs font-medium text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{msg.list.emptyClearAll}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="restaurant-list">
      {warnings.length > 0 && (
        <div
          role="status"
          data-testid="data-warning-banner"
          className="rounded-[var(--radius-md)] border border-line bg-warning-bg px-3 py-2 text-xs text-warning"
        >
          {locale === 'en'
            ? `Skipped ${warnings.length} malformed record(s); remaining places shown normally.`
            : `已略過 ${warnings.length} 筆格式異常資料，其餘餐廳正常顯示。`}
        </div>
      )}

      {estimatesById && originLabel && (
        <div
          data-testid="restaurant-list-origin-basis"
          data-calculating={isCalculating ? 'true' : 'false'}
          data-fallback={usedFallback ? 'true' : 'false'}
          data-graph-status={graphStatus ?? 'idle'}
          className="contents"
        >
          <span className="sr-only">{msg.list.originPrefix(originLabel)}</span>
          {(isCalculating || graphStatus === 'failed' || usedFallback) && (
            <span
              aria-live="polite"
              className="flex items-center gap-1.5 rounded-[var(--radius-md)] border border-line-subtle bg-subtle/60 px-2.5 py-1.5 text-[10px]"
            >
              {isCalculating ? (
                <span className="font-medium text-brand">
                  {graphStatus === 'loading'
                    ? msg.list.updatingRoute
                    : msg.quickPreview.updating + '…'}
                </span>
              ) : (
                <>
                  <span className="font-medium text-warning">{msg.routing.roughBadge}</span>
                  {graphStatus === 'failed' && onRetryRoadGraph && (
                    <button
                      type="button"
                      onClick={onRetryRoadGraph}
                      data-testid="retry-road-graph-btn"
                      className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-line bg-elevated px-2 py-0.5 text-[10px] font-medium text-ink transition-colors hover:bg-subtle"
                    >
                      <RefreshCw className="h-2.5 w-2.5" />
                      <span>{msg.list.retryRouteBtn}</span>
                    </button>
                  )}
                </>
              )}
            </span>
          )}
        </div>
      )}

      {topSlot}

      <div
        className={cn(
          layout === 'grid'
            ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3'
            : 'flex flex-col gap-2',
        )}
      >
        {restaurants.map((restaurant) => {
          const isSelected = restaurant.id === selectedRestaurantId;
          const isFavorite = favoriteSet?.has(restaurant.id) ?? false;
          const displayName = getRestaurantDisplayName(restaurant, locale);
          const zoneLabel = getLocalizedZoneShortLabel(restaurant.zone, locale);
          const mealRange = getEffectiveMealRange(restaurant);
          const priceLabel = formatRestaurantPrice(restaurant, undefined, locale);
          const cuisineLabels = getRestaurantCuisineLabels(restaurant, locale);
          const openingEval = localizeOpeningEvaluation(
            evaluateOpeningStatus(
              {
                operatingStatus: restaurant.operatingStatus,
                openingHours: restaurant.openingHours,
              },
              now,
            ),
            locale,
          );
          const showTravelRow = Boolean(estimatesById && originLabel);
          const estimate = isCalculating ? undefined : estimatesById?.[restaurant.id];
          const travelSummary = showTravelRow ? formatCompactTravelSummary(estimate, locale) : null;

          return (
            <article
              key={restaurant.id}
              ref={(el) => {
                if (el) {
                  itemRefs.current.set(restaurant.id, el);
                } else {
                  itemRefs.current.delete(restaurant.id);
                }
              }}
              className={cn(
                'group flex w-full items-stretch gap-2 rounded-[14px] border bg-elevated px-3 py-2.5 transition-all duration-150',
                isSelected
                  ? 'border-brand ring-2 ring-brand/20 shadow-[var(--shadow-sm)]'
                  : 'border-line-subtle hover:border-line hover:shadow-[var(--shadow-xs)]',
              )}
            >
              {/* Primary Tappable Info Area (3 scannable lines: Name+Price / Status+Zone+Cuisine / Travel) */}
              <button
                type="button"
                onClick={() => onSelectRestaurant(restaurant.id)}
                data-testid={`restaurant-card-${restaurant.id}`}
                data-selected={isSelected ? 'true' : 'false'}
                aria-pressed={isSelected}
                className="flex min-w-0 flex-1 cursor-pointer flex-col justify-center gap-1 text-left"
              >
                {/* Line 1: Store Name + Price */}
                <div className="flex items-center justify-between gap-2">
                  <h3 className="min-w-0 flex-1 truncate text-[15px] leading-snug font-semibold tracking-tight text-ink">
                    {displayName}
                  </h3>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2 py-0.5 text-[11px] tabular-nums',
                      mealRange
                        ? 'bg-subtle font-semibold text-ink'
                        : 'bg-subtle/75 font-medium text-ink-muted',
                    )}
                  >
                    {priceLabel}
                  </span>
                </div>

                {/* Line 2: Opening Status + Zone + Essential Cuisines */}
                <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] leading-tight text-ink-secondary">
                  {restaurant.isMockData && (
                    <Badge variant="warning" className="shrink-0 px-1.5 py-0 text-[10px]">
                      {msg.app.mockBadge}
                    </Badge>
                  )}
                  <Badge
                    variant={getOpeningBadgeVariant(openingEval.state)}
                    className="shrink-0 px-1.5 py-0 text-[10.5px]"
                  >
                    {openingEval.badgeLabel}
                  </Badge>
                  {restaurant.servesLateNight && (
                    <Badge variant="brand" className="shrink-0 px-1.5 py-0 text-[10.5px]">
                      {msg.list.lateNightBadge}
                    </Badge>
                  )}
                  <span className="shrink-0 font-medium text-ink-muted">{zoneLabel}</span>
                  {cuisineLabels.length > 0 && (
                    <>
                      <span aria-hidden="true" className="shrink-0 text-ink-muted/60">
                        ·
                      </span>
                      <span className="min-w-0 truncate text-ink-secondary">
                        {cuisineLabels.slice(0, 2).join(locale === 'en' ? ', ' : '、')}
                      </span>
                    </>
                  )}
                </div>

                {/* Line 3: Travel Distance & Estimated Time */}
                {travelSummary && (
                  <div
                    data-testid={`restaurant-card-travel-${restaurant.id}`}
                    className="flex min-w-0 items-center gap-1.5 pt-0.5 text-xs text-ink-secondary"
                  >
                    <Route className="h-3.5 w-3.5 shrink-0 text-brand" />
                    <span className="truncate font-semibold text-ink tabular-nums">
                      {travelSummary.primaryText}
                    </span>
                    {travelSummary.badgeText && (
                      <span
                        className={cn(
                          'shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium',
                          travelSummary.isEstimatedOrFallback
                            ? 'bg-warning-bg text-warning'
                            : 'bg-subtle text-ink-secondary',
                        )}
                      >
                        {travelSummary.badgeText}
                      </span>
                    )}
                  </div>
                )}
              </button>

              {/* Compact Right Action Rail: Favorite Toggle (top) + Detail Link (bottom) */}
              <div className="flex shrink-0 flex-col items-end justify-between self-stretch">
                {onToggleFavorite ? (
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(restaurant.id)}
                    aria-label={
                      isFavorite
                        ? msg.list.favoriteRemoveAria(displayName)
                        : msg.list.favoriteAddAria(displayName)
                    }
                    aria-pressed={isFavorite}
                    data-testid={`favorite-toggle-${restaurant.id}`}
                    className={cn(
                      '-mt-1 -mr-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-colors',
                      isFavorite
                        ? 'bg-brand-soft text-brand'
                        : 'text-ink-muted hover:bg-subtle hover:text-ink',
                    )}
                  >
                    <Heart className={cn('h-4 w-4', isFavorite && 'fill-current')} />
                  </button>
                ) : (
                  <span className="h-6" />
                )}

                <Link
                  to={`/restaurant/${restaurant.slug}`}
                  data-testid={`restaurant-card-detail-${restaurant.id}`}
                  className="-mr-1 -mb-0.5 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-xs font-medium text-brand transition-colors hover:bg-brand-soft"
                >
                  <span>{msg.list.detailShort}</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
