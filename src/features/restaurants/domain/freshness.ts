import type { Restaurant } from '../data/schema.ts';

/**
 * Centralized freshness threshold (tentative 90 days per Task 002 Rev.2 Section 5.4).
 * Can be adjusted in one place as operational cadence matures.
 */
export const DEFAULT_FRESHNESS_THRESHOLD_DAYS = 90;

export type FreshnessFieldKey = 'overall' | 'openingHours' | 'pricing' | 'menu' | 'operatingStatus';

export interface StaleFieldInfo {
  field: FreshnessFieldKey;
  label: string;
  lastVerifiedAt: string | null;
  ageDays: number | null;
  reason: 'missing_date' | 'expired';
}

export interface DataFreshnessReport {
  isStale: boolean;
  thresholdDays: number;
  oldestAgeDays: number | null;
  staleFields: StaleFieldInfo[];
  summary: string | null;
}

const FIELD_LABELS: Record<FreshnessFieldKey, string> = {
  overall: '整體店家資訊',
  openingHours: '營業時間',
  pricing: '消費價位',
  menu: '菜單與品項',
  operatingStatus: '營業狀態',
};

const MS_PER_DAY = 86_400_000;

export function daysSinceIsoDate(isoDate: string, now: Date = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return null;
  const targetUtc = Date.UTC(y, m - 1, d);
  const nowUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.floor((nowUtc - targetUtc) / MS_PER_DAY);
}

/**
 * Evaluates data freshness for a restaurant across overall provenance, hours, pricing, menu, and operatingStatus.
 */
export function evaluateDataFreshness(
  restaurant: Pick<Restaurant, 'openingHours' | 'pricing' | 'menu' | 'provenance'>,
  options: { now?: Date; thresholdDays?: number } = {},
): DataFreshnessReport {
  const now = options.now ?? new Date();
  const thresholdDays = options.thresholdDays ?? DEFAULT_FRESHNESS_THRESHOLD_DAYS;

  const overallDate = restaurant.provenance.lastVerifiedAt ?? null;
  const candidates: Array<{ field: FreshnessFieldKey; date: string | null; active: boolean }> = [
    { field: 'overall', date: overallDate, active: true },
    {
      field: 'openingHours',
      date:
        restaurant.openingHours?.verifiedAt ??
        restaurant.provenance.fieldSources?.openingHours?.lastVerifiedAt ??
        overallDate,
      active: Boolean(restaurant.openingHours && restaurant.openingHours.status !== 'unknown'),
    },
    {
      field: 'pricing',
      date:
        restaurant.pricing?.typicalMealRange?.updatedAt ??
        restaurant.provenance.fieldSources?.pricing?.lastVerifiedAt ??
        overallDate,
      active: Boolean(restaurant.pricing?.typicalMealRange || restaurant.pricing?.minItemPrice),
    },
    {
      field: 'menu',
      date:
        restaurant.menu?.lastVerifiedAt ??
        restaurant.provenance.fieldSources?.menu?.lastVerifiedAt ??
        overallDate,
      active: Boolean(
        restaurant.menu &&
        (restaurant.menu.items.length > 0 || restaurant.menu.menuPhotos.length > 0),
      ),
    },
    {
      field: 'operatingStatus',
      date: restaurant.provenance.fieldSources?.operatingStatus?.lastVerifiedAt ?? overallDate,
      active: true,
    },
  ];

  const staleFields: StaleFieldInfo[] = [];
  let oldestAgeDays: number | null = null;

  for (const item of candidates) {
    if (!item.active) continue;
    if (!item.date) {
      staleFields.push({
        field: item.field,
        label: FIELD_LABELS[item.field],
        lastVerifiedAt: null,
        ageDays: null,
        reason: 'missing_date',
      });
      continue;
    }

    const age = daysSinceIsoDate(item.date, now);
    if (age === null) continue;
    if (oldestAgeDays === null || age > oldestAgeDays) {
      oldestAgeDays = age;
    }
    if (age > thresholdDays) {
      staleFields.push({
        field: item.field,
        label: FIELD_LABELS[item.field],
        lastVerifiedAt: item.date,
        ageDays: age,
        reason: 'expired',
      });
    }
  }

  const isStale = staleFields.length > 0;
  const expiredCount = staleFields.filter((f) => f.reason === 'expired').length;
  const summary = !isStale
    ? null
    : expiredCount > 0
      ? `部分資訊距上次查證已超過 ${thresholdDays} 天（${staleFields.map((f) => f.label).join('、')}），前往前建議再確認`
      : '部分資訊尚缺查證日期，建議前往前再確認';

  return {
    isStale,
    thresholdDays,
    oldestAgeDays,
    staleFields,
    summary,
  };
}
