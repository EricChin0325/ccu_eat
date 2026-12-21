import { Link } from 'react-router';
import { ArrowRight, Clock, Heart, MapPin, Phone, RefreshCw, Route, Tag, X } from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import {
  formatLocalizedAddress,
  formatLocalizedHoursSummary,
  getLocalizedZoneShortLabel,
  localizeOpeningEvaluation,
} from '@/shared/i18n/restaurantLocale';
import { cn } from '@/shared/lib/cn';
import { formatCompactTravelSummary } from '@/features/routing/formatters';
import type { TravelEstimate } from '@/features/routing/types';
import {
  formatRestaurantPrice,
  getRestaurantCuisineLabels,
  getRestaurantDisplayName,
} from '../data/restaurantRepository';
import type { Restaurant } from '../data/schema';
import { evaluateOpeningStatus, getOpeningBadgeVariant } from '../domain/openingHours';

interface QuickPreviewCardProps {
  restaurant: Restaurant;
  estimate?: TravelEstimate;
  originLabel?: string;
  isCalculating?: boolean;
  isFavorite?: boolean;
  onToggleFavorite?: (id: string) => void;
  onEditRadar?: () => void;
  onRedraw?: () => void;
  redrawLabel?: string;
  onClose: () => void;
}

export function QuickPreviewCard({
  restaurant,
  estimate,
  originLabel,
  isCalculating = false,
  isFavorite = false,
  onToggleFavorite,
  onEditRadar,
  onRedraw,
  redrawLabel,
  onClose,
}: QuickPreviewCardProps) {
  const locale = useLocale();
  const msg = useMessages();
  const displayName = getRestaurantDisplayName(restaurant, locale);
  const showZhSubtitle = locale === 'en' && displayName !== restaurant.name;
  const zoneLabel = getLocalizedZoneShortLabel(restaurant.zone, locale);
  const priceLabel = formatRestaurantPrice(restaurant, undefined, locale);
  const cuisineLabels = getRestaurantCuisineLabels(restaurant, locale);
  const openingEval = localizeOpeningEvaluation(
    evaluateOpeningStatus({
      operatingStatus: restaurant.operatingStatus,
      openingHours: restaurant.openingHours,
    }),
    locale,
  );
  const showTravelRow = Boolean(originLabel && (estimate || isCalculating));
  const travelSummary = showTravelRow
    ? formatCompactTravelSummary(isCalculating ? undefined : estimate, locale)
    : null;
  const effectiveRedrawLabel = redrawLabel ?? msg.radar.redrawBtn;
  const hoursText = formatLocalizedHoursSummary(restaurant.hoursSummary, locale);
  const addressText =
    formatLocalizedAddress(restaurant.address, locale) ?? msg.detail.addressPending;

  return (
    <aside
      aria-label={msg.quickPreview.ariaLabel(displayName)}
      data-testid="quick-preview-card"
      className="w-full rounded-[var(--radius-xl)] border border-line bg-elevated p-3.5 shadow-[var(--shadow-lg)] sm:p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {restaurant.isMockData && <Badge variant="warning">{msg.app.mockBadge}</Badge>}
            <Badge variant="neutral">{zoneLabel}</Badge>
            <Badge variant={getOpeningBadgeVariant(openingEval.state)}>
              {openingEval.badgeLabel}
            </Badge>
            <Badge variant="outline">{priceLabel}</Badge>
          </div>
          <h2 className="mt-1.5 truncate text-[15px] font-semibold tracking-tight text-ink sm:text-base">
            {displayName}
          </h2>
          {showZhSubtitle && (
            <p className="truncate text-[11px] text-ink-muted">{restaurant.name}</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onToggleFavorite && (
            <button
              type="button"
              onClick={() => onToggleFavorite(restaurant.id)}
              aria-label={
                isFavorite
                  ? msg.list.favoriteRemoveAria(displayName)
                  : msg.list.favoriteAddAria(displayName)
              }
              aria-pressed={isFavorite}
              data-testid="quick-preview-favorite-btn"
              className={cn(
                'flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-colors',
                isFavorite
                  ? 'bg-brand-soft text-brand'
                  : 'text-ink-muted hover:bg-subtle hover:text-ink',
              )}
            >
              <Heart className={cn('h-4 w-4', isFavorite && 'fill-current')} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={msg.quickPreview.closeAria}
            data-testid="quick-preview-close"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {travelSummary && (
        <div
          data-testid="quick-preview-travel"
          data-calculating={isCalculating ? 'true' : 'false'}
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-subtle/85 px-2.5 py-1.5 text-xs"
        >
          <div className="flex min-w-0 items-center gap-1.5 text-ink">
            <Route className="h-3.5 w-3.5 shrink-0 text-brand" />
            <span className="truncate font-semibold tabular-nums">{travelSummary.primaryText}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {isCalculating ? (
              <Badge variant="neutral">{msg.quickPreview.updating}</Badge>
            ) : (
              travelSummary.badgeText && (
                <Badge variant={travelSummary.isEstimatedOrFallback ? 'warning' : 'neutral'}>
                  {travelSummary.badgeText}
                </Badge>
              )
            )}
            {originLabel && (
              <span className="max-w-[140px] truncate text-[10.5px] text-ink-muted">
                {msg.quickPreview.fromOrigin(originLabel)}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="mt-2.5 grid grid-cols-1 gap-1.5 text-xs text-ink-secondary sm:grid-cols-2">
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="truncate">{hoursText}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="truncate">{addressText}</span>
          {restaurant.provenance.fieldSources?.address?.verificationStatus === 'conflict' && (
            <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
              {locale === 'en' ? 'Address TBD' : '門牌待核對'}
            </Badge>
          )}
        </div>
        {cuisineLabels.length > 0 && (
          <div className="flex items-center gap-1.5">
            <Tag className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span className="truncate">{cuisineLabels.join(locale === 'en' ? ' · ' : '・')}</span>
          </div>
        )}
        {restaurant.contact.phone && (
          <div className="flex items-center gap-1.5">
            <Phone className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span className="truncate tabular-nums">{restaurant.contact.phone}</span>
          </div>
        )}
      </div>

      <div
        className={cn(
          'mt-3 flex flex-wrap items-center gap-2 border-t border-line-subtle pt-3',
          onEditRadar || onRedraw ? 'justify-between' : 'justify-end',
        )}
      >
        {onRedraw && (
          <button
            type="button"
            onClick={onRedraw}
            data-testid="quick-preview-redraw-btn"
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-subtle px-3.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-line/50"
          >
            <RefreshCw className="h-3.5 w-3.5 text-brand" />
            <span>{effectiveRedrawLabel}</span>
          </button>
        )}
        {onEditRadar && (
          <button
            type="button"
            onClick={onEditRadar}
            data-testid="quick-preview-edit-radar"
            className="cursor-pointer rounded-lg py-2 text-xs font-semibold text-ink-secondary hover:text-brand"
          >
            {msg.radar.editFiltersBtn}
          </button>
        )}
        <Link
          to={`/restaurant/${restaurant.slug}`}
          data-testid="quick-preview-detail-link"
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-3.5 py-1.5 text-xs font-semibold text-brand-fg transition-colors hover:bg-brand-hover"
        >
          <span>{msg.quickPreview.detailBtn}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </aside>
  );
}
