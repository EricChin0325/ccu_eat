import { Clock, Info } from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { Card } from '@/shared/components/ui/card';
import { cn } from '@/shared/lib/cn';
import type { OpeningHours } from '../../data/schema';
import {
  buildWeeklyScheduleRows,
  getOpeningBadgeVariant,
  type OpeningStatusEvaluation,
} from '../../domain/openingHours';

interface OpeningHoursSectionProps {
  openingHours: OpeningHours | null | undefined;
  hoursSummary: string | null | undefined;
  evaluation: OpeningStatusEvaluation;
  now?: Date;
}

export function OpeningHoursSection({
  openingHours,
  hoursSummary,
  evaluation,
  now,
}: OpeningHoursSectionProps) {
  const hasStructuredWeekly = Boolean(openingHours?.regular);
  const weeklyRows = hasStructuredWeekly ? buildWeeklyScheduleRows(openingHours, now) : [];

  return (
    <Card className="p-5" data-testid="detail-opening-hours">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-ink-muted" />
          <h2 className="text-[15px] font-semibold text-ink">營業時間</h2>
        </div>
        <Badge
          variant={getOpeningBadgeVariant(evaluation.state)}
          data-testid="opening-status-badge"
        >
          {evaluation.badgeLabel}
        </Badge>
      </div>

      <p className="mt-2 text-xs text-ink-secondary" data-testid="opening-status-detail">
        {evaluation.detailText}
      </p>

      {hasStructuredWeekly ? (
        <dl className="mt-3.5 divide-y divide-line-subtle rounded-[var(--radius-md)] border border-line-subtle bg-canvas/60">
          {weeklyRows.map((row) => (
            <div
              key={row.weekday}
              data-today={row.isToday ? 'true' : 'false'}
              className={cn(
                'flex items-center justify-between gap-3 px-3.5 py-2 text-xs',
                row.isToday && 'bg-brand-soft/60 font-semibold text-ink',
              )}
            >
              <dt className="flex items-center gap-1.5">
                <span>{row.label}</span>
                {row.isToday && (
                  <span className="rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-brand-fg">
                    今日
                  </span>
                )}
              </dt>
              <dd
                className={cn(
                  'text-right tabular-nums',
                  row.isClosed || row.isUnknown ? 'text-ink-muted' : 'text-ink',
                )}
              >
                {row.text}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="mt-3 rounded-[var(--radius-md)] border border-line-subtle bg-subtle/60 px-3.5 py-2.5 text-xs text-ink-secondary">
          {hoursSummary ?? '目前尚無完整每週營業時間，待實地確認。'}
        </div>
      )}

      {openingHours?.seasonalNote && (
        <div className="mt-3 flex items-start gap-2 rounded-[var(--radius-md)] bg-subtle px-3 py-2 text-xs text-ink-secondary">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span>{openingHours.seasonalNote}</span>
        </div>
      )}

      {openingHours?.sourceNote && (
        <p className="mt-2.5 text-[11px] text-ink-muted">
          時段備註（台灣時間 Asia/Taipei）：{openingHours.sourceNote}
        </p>
      )}
    </Card>
  );
}
