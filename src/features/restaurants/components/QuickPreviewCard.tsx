import { Link } from 'react-router';
import { ArrowRight, Clock, MapPin, Navigation, Users, X } from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { formatPriceRange } from '../data/restaurantRepository';
import { CAMPUS_ZONE_LABELS, type Restaurant } from '../data/schema';

interface QuickPreviewCardProps {
  restaurant: Restaurant;
  onClose: () => void;
}

export function QuickPreviewCard({ restaurant, onClose }: QuickPreviewCardProps) {
  const zoneLabel = CAMPUS_ZONE_LABELS[restaurant.zone];

  return (
    <aside
      aria-label={`快速預覽 ${restaurant.name}`}
      data-testid="quick-preview-card"
      className="glass-surface w-full rounded-[var(--radius-xl)] border border-line p-4 shadow-[var(--shadow-lg)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {restaurant.isMockData && <Badge variant="warning">測試資料</Badge>}
            <Badge variant="neutral">{zoneLabel}</Badge>
            <Badge variant="outline">{formatPriceRange(restaurant.typicalMealPrice)}</Badge>
          </div>
          <h2 className="mt-1.5 truncate text-base font-semibold tracking-tight text-ink">
            {restaurant.name}
          </h2>
        </div>

        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="關閉快速預覽"
          data-testid="quick-preview-close"
          className="h-8 w-8 shrink-0"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="mt-2.5 grid grid-cols-1 gap-1.5 text-xs text-ink-secondary sm:grid-cols-2">
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="truncate">{restaurant.hoursSummary ?? '營業時間待查證'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Navigation className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="truncate">{restaurant.travelSummary ?? '交通資訊待查證'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="truncate">{restaurant.address ?? '地址待查證'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span>
            {restaurant.groupDiningSuitable === null || restaurant.groupDiningSuitable === undefined
              ? '多人聚餐適性待查證'
              : restaurant.groupDiningSuitable
                ? '適合多人聚餐'
                : '偏向個人／小桌用餐'}
          </span>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line-subtle pt-3">
        <span className="truncate text-[11px] text-ink-muted">
          {restaurant.provenance.lastVerifiedAt
            ? `最後查證：${restaurant.provenance.lastVerifiedAt}`
            : '尚未正式查證（原型測試資料）'}
        </span>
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
