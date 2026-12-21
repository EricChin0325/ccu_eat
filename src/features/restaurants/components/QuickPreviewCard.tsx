import { Link } from 'react-router';
import { ArrowRight, Clock, Heart, MapPin, Phone, RefreshCw, Route, Tag, X } from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { cn } from '@/shared/lib/cn';
import { formatCompactTravelSummary } from '@/features/routing/formatters';
import type { TravelEstimate } from '@/features/routing/types';
import {
  formatRestaurantPrice,
  getRestaurantCuisineLabels,
  getRestaurantDisplayName,
} from '../data/restaurantRepository';
import { CAMPUS_ZONE_LABELS, type Restaurant } from '../data/schema';
import { evaluateOpeningStatus, getOpeningBadgeVariant } from '../domain/openingHours';

interface QuickPreviewCardProps {
  restaurant: Restaurant;
  estimate?: TravelEstimate;
  originLabel?: string;
  isCalculating?: boolean;
  isFavorite?: boolean;
  onToggleFavorite?: (id: string) => void;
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
  onRedraw,
  redrawLabel = '再抽一間',
  onClose,
}: QuickPreviewCardProps) {
  const displayName = getRestaurantDisplayName(restaurant);
  const zoneLabel = CAMPUS_ZONE_LABELS[restaurant.zone];
  const priceLabel = formatRestaurantPrice(restaurant);
  const cuisineLabels = getRestaurantCuisineLabels(restaurant);
  const openingEval = evaluateOpeningStatus({
    operatingStatus: restaurant.operatingStatus,
    openingHours: restaurant.openingHours,
  });
  const showTravelRow = Boolean(originLabel && (estimate || isCalculating));
  const travelSummary = showTravelRow
    ? formatCompactTravelSummary(isCalculating ? undefined : estimate)
    : null;

  return (
    <aside
      aria-label={`快速預覽 ${displayName}`}
      data-testid="quick-preview-card"
      className="w-full rounded-[var(--radius-xl)] border border-line bg-elevated p-3.5 shadow-[var(--shadow-lg)] sm:p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {restaurant.isMockData && <Badge variant="warning">測試資料</Badge>}
            <Badge variant="neutral">{zoneLabel}</Badge>
            <Badge variant={getOpeningBadgeVariant(openingEval.state)}>
              {openingEval.badgeLabel}
            </Badge>
            <Badge variant="outline">{priceLabel}</Badge>
          </div>
          <h2 className="mt-1.5 truncate text-[15px] font-semibold tracking-tight text-ink sm:text-base">
            {displayName}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onToggleFavorite && (
            <button
              type="button"
              onClick={() => onToggleFavorite(restaurant.id)}
              aria-label={isFavorite ? `取消收藏 ${displayName}` : `收藏 ${displayName}`}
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
            aria-label="關閉快速預覽"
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
              <Badge variant="neutral">更新中</Badge>
            ) : (
              travelSummary.badgeText && (
                <Badge variant={travelSummary.isEstimatedOrFallback ? 'warning' : 'neutral'}>
                  {travelSummary.badgeText}
                </Badge>
              )
            )}
            {originLabel && (
              <span className="max-w-[130px] truncate text-[10.5px] text-ink-muted">
                自 {originLabel}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="mt-2.5 grid grid-cols-1 gap-1.5 text-xs text-ink-secondary sm:grid-cols-2">
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="truncate">{restaurant.hoursSummary ?? '營業時間待查證'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="truncate">{restaurant.address ?? '地址待查證'}</span>
          {restaurant.provenance.fieldSources?.address?.verificationStatus === 'conflict' && (
            <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
              門牌待核對
            </Badge>
          )}
        </div>
        {cuisineLabels.length > 0 && (
          <div className="flex items-center gap-1.5">
            <Tag className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span className="truncate">{cuisineLabels.join('・')}</span>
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
          'mt-3 flex items-center gap-2 border-t border-line-subtle pt-3',
          onRedraw ? 'justify-between' : 'justify-end',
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
            <span>{redrawLabel}</span>
          </button>
        )}
        <Link
          to={`/restaurant/${restaurant.slug}`}
          data-testid="quick-preview-detail-link"
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-3.5 py-1.5 text-xs font-semibold text-brand-fg transition-colors hover:bg-brand-hover"
        >
          <span>查看詳情</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </aside>
  );
}
