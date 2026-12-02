import type { OpeningHours, OperatingStatus, TimeSlot, WeekdayKey } from '../data/schema';

export type EvaluatedOpeningState =
  | 'open_estimated'
  | 'closing_soon'
  | 'closed_estimated'
  | 'temporarily_closed'
  | 'permanently_closed'
  | 'conflict'
  | 'unknown';

export type OpeningBadgeVariant = 'success' | 'warning' | 'danger' | 'neutral';

export function getOpeningBadgeVariant(state: EvaluatedOpeningState): OpeningBadgeVariant {
  switch (state) {
    case 'open_estimated':
      return 'success';
    case 'closing_soon':
    case 'conflict':
    case 'temporarily_closed':
      return 'warning';
    case 'permanently_closed':
      return 'danger';
    default:
      return 'neutral';
  }
}

export interface OpeningStatusEvaluation {
  state: EvaluatedOpeningState;
  badgeLabel: string;
  detailText: string;
  isEstimatedFromSchedule: boolean;
  todayDateIso: string;
  todayWeekday: WeekdayKey;
}

export interface TaipeiDateParts {
  year: number;
  month: number;
  day: number;
  weekday: WeekdayKey;
  minutesFromMidnight: number;
  dateIso: string;
}

const WEEKDAY_SHORT_MAP: Record<string, WeekdayKey> = {
  Sun: '0',
  Mon: '1',
  Tue: '2',
  Wed: '3',
  Thu: '4',
  Fri: '5',
  Sat: '6',
};

export const WEEKDAY_LABELS_ZH: Record<WeekdayKey, string> = {
  '1': '週一',
  '2': '週二',
  '3': '週三',
  '4': '週四',
  '5': '週五',
  '6': '週六',
  '0': '週日',
};

export const WEEKDAY_DISPLAY_ORDER: readonly WeekdayKey[] = ['1', '2', '3', '4', '5', '6', '0'];

const taipeiFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * Extracts exact local calendar date, weekday (0=Sun..6=Sat), and minutes since midnight in Asia/Taipei.
 */
export function getTaipeiDateParts(date: Date): TaipeiDateParts {
  const parts = taipeiFormatter.formatToParts(date);
  const byType = new Map(parts.map((p) => [p.type, p.value]));

  const year = Number(byType.get('year') ?? '1970');
  const month = Number(byType.get('month') ?? '1');
  const day = Number(byType.get('day') ?? '1');
  const rawHour = Number(byType.get('hour') ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(byType.get('minute') ?? '0');
  const weekdayShort = byType.get('weekday') ?? 'Sun';
  const weekday: WeekdayKey = WEEKDAY_SHORT_MAP[weekdayShort] ?? '0';

  const dateIso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    weekday,
    minutesFromMidnight: hour * 60 + minute,
    dateIso,
  };
}

export function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const hours = Number(hStr);
  const minutes = Number(mStr);
  return hours * 60 + minutes;
}

export function isCrossMidnightSlot(slot: TimeSlot): boolean {
  return parseTimeToMinutes(slot.close) < parseTimeToMinutes(slot.open);
}

export function formatTimeSlot(slot: TimeSlot): string {
  return isCrossMidnightSlot(slot)
    ? `${slot.open}–隔日 ${slot.close}`
    : `${slot.open}–${slot.close}`;
}

function getPreviousWeekday(day: WeekdayKey): WeekdayKey {
  const num = Number(day);
  return String((num + 6) % 7) as WeekdayKey;
}

function shiftDateIso(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const utc = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  const yy = String(utc.getUTCFullYear()).padStart(4, '0');
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function isTemporaryClosureActive(
  closure: NonNullable<OpeningHours['temporaryClosure']>,
  todayIso: string,
): boolean {
  if (!closure.isClosed) return false;
  if (closure.startDate && todayIso < closure.startDate) return false;
  if (closure.endDate && todayIso > closure.endDate) return false;
  return true;
}

function resolveDaySlots(
  hours: OpeningHours,
  dateIso: string,
  weekday: WeekdayKey,
): { slots: TimeSlot[] | null; specialLabel?: string } {
  const special = hours.specialDates.find((entry) => entry.date === dateIso);
  if (special) {
    return {
      slots: special.isClosed ? [] : special.slots,
      specialLabel: special.label,
    };
  }
  if (!hours.regular) {
    return { slots: null };
  }
  return { slots: hours.regular[weekday] };
}

function findNextOpeningHint(hours: OpeningHours, todayParts: TaipeiDateParts): string | null {
  const nowMin = todayParts.minutesFromMidnight;

  // Check remaining slots today
  const todayResolved = resolveDaySlots(hours, todayParts.dateIso, todayParts.weekday);
  if (todayResolved.slots && todayResolved.slots.length > 0) {
    const upcomingToday = [...todayResolved.slots]
      .sort((a, b) => parseTimeToMinutes(a.open) - parseTimeToMinutes(b.open))
      .find((slot) => parseTimeToMinutes(slot.open) > nowMin);
    if (upcomingToday) {
      return `預計今日 ${upcomingToday.open} 營業`;
    }
  }

  // Check next 7 days
  for (let offset = 1; offset <= 7; offset += 1) {
    const nextIso = shiftDateIso(todayParts.dateIso, offset);
    const nextWeekday = String((Number(todayParts.weekday) + offset) % 7) as WeekdayKey;
    const resolved = resolveDaySlots(hours, nextIso, nextWeekday);
    if (resolved.slots && resolved.slots.length > 0) {
      const earliest = [...resolved.slots].sort(
        (a, b) => parseTimeToMinutes(a.open) - parseTimeToMinutes(b.open),
      )[0];
      if (earliest) {
        const dayPrefix = offset === 1 ? '明日' : WEEKDAY_LABELS_ZH[nextWeekday];
        return `預計${dayPrefix} ${earliest.open} 營業`;
      }
    }
  }

  return null;
}

/**
 * Pure opening-status evaluator strictly anchored in Asia/Taipei timezone.
 * Honestly distinguishes schedule-estimated status from real-time store confirmation.
 */
export function evaluateOpeningStatus(
  input: {
    operatingStatus?: OperatingStatus;
    openingHours?: OpeningHours | null;
  },
  now: Date = new Date(),
): OpeningStatusEvaluation {
  const taipei = getTaipeiDateParts(now);

  if (input.operatingStatus === 'permanently_closed') {
    return {
      state: 'permanently_closed',
      badgeLabel: '已歇業',
      detailText: '店家已標記為永久歇業',
      isEstimatedFromSchedule: false,
      todayDateIso: taipei.dateIso,
      todayWeekday: taipei.weekday,
    };
  }

  if (input.operatingStatus === 'temporarily_closed') {
    const note = input.openingHours?.temporaryClosure?.note;
    return {
      state: 'temporarily_closed',
      badgeLabel: '暫停營業',
      detailText: note ? `暫停營業（${note}）` : '店家目前標記為暫停營業',
      isEstimatedFromSchedule: false,
      todayDateIso: taipei.dateIso,
      todayWeekday: taipei.weekday,
    };
  }

  const hours = input.openingHours;
  if (!hours || hours.status === 'unknown') {
    return {
      state: 'unknown',
      badgeLabel: '營業時間待查證',
      detailText: '尚無完整結構化營業時間，前往前建議先確認',
      isEstimatedFromSchedule: false,
      todayDateIso: taipei.dateIso,
      todayWeekday: taipei.weekday,
    };
  }

  if (hours.temporaryClosure && isTemporaryClosureActive(hours.temporaryClosure, taipei.dateIso)) {
    return {
      state: 'temporarily_closed',
      badgeLabel: '暫停營業',
      detailText: hours.temporaryClosure.note ?? '依公告目前暫停營業',
      isEstimatedFromSchedule: false,
      todayDateIso: taipei.dateIso,
      todayWeekday: taipei.weekday,
    };
  }

  if (hours.status === 'conflict') {
    return {
      state: 'conflict',
      badgeLabel: '時段待核對',
      detailText: hours.sourceNote ?? '公開來源營業時間有差異，建議實地或致電確認',
      isEstimatedFromSchedule: false,
      todayDateIso: taipei.dateIso,
      todayWeekday: taipei.weekday,
    };
  }

  const nowMin = taipei.minutesFromMidnight;

  // 1. Check yesterday's cross-midnight slots spilling into early morning today
  const yesterdayIso = shiftDateIso(taipei.dateIso, -1);
  const yesterdayWeekday = getPreviousWeekday(taipei.weekday);
  const yesterdayResolved = resolveDaySlots(hours, yesterdayIso, yesterdayWeekday);
  if (yesterdayResolved.slots) {
    for (const slot of yesterdayResolved.slots) {
      if (!isCrossMidnightSlot(slot)) continue;
      const closeMin = parseTimeToMinutes(slot.close);
      if (nowMin < closeMin) {
        const remaining = closeMin - nowMin;
        if (remaining <= 30) {
          return {
            state: 'closing_soon',
            badgeLabel: '即將打烊',
            detailText: `依既有時段推算營業至 ${slot.close}（約剩 ${remaining} 分鐘）`,
            isEstimatedFromSchedule: true,
            todayDateIso: taipei.dateIso,
            todayWeekday: taipei.weekday,
          };
        }
        return {
          state: 'open_estimated',
          badgeLabel: '推算營業中',
          detailText: `依既有時段推算營業中（跨午夜時段至 ${slot.close}）`,
          isEstimatedFromSchedule: true,
          todayDateIso: taipei.dateIso,
          todayWeekday: taipei.weekday,
        };
      }
    }
  }

  // 2. Check today's resolved slots (special date overrides regular)
  const todayResolved = resolveDaySlots(hours, taipei.dateIso, taipei.weekday);
  if (todayResolved.slots === null) {
    return {
      state: 'unknown',
      badgeLabel: '今日時段待查證',
      detailText: '今日營業時間資料缺漏，前往前建議先確認',
      isEstimatedFromSchedule: false,
      todayDateIso: taipei.dateIso,
      todayWeekday: taipei.weekday,
    };
  }

  for (const slot of todayResolved.slots) {
    const openMin = parseTimeToMinutes(slot.open);
    const closeMin = parseTimeToMinutes(slot.close);
    const crossMidnight = closeMin < openMin;

    const isInSlot = crossMidnight ? nowMin >= openMin : nowMin >= openMin && nowMin < closeMin;

    if (isInSlot) {
      const remaining = crossMidnight ? 24 * 60 - nowMin + closeMin : closeMin - nowMin;
      const closeDisplay = crossMidnight ? `隔日 ${slot.close}` : slot.close;
      if (remaining <= 30) {
        return {
          state: 'closing_soon',
          badgeLabel: '即將打烊',
          detailText: `依既有時段推算營業至 ${closeDisplay}（約剩 ${remaining} 分鐘）`,
          isEstimatedFromSchedule: true,
          todayDateIso: taipei.dateIso,
          todayWeekday: taipei.weekday,
        };
      }
      return {
        state: 'open_estimated',
        badgeLabel: '推算營業中',
        detailText: `依既有時段推算營業中（至 ${closeDisplay}）`,
        isEstimatedFromSchedule: true,
        todayDateIso: taipei.dateIso,
        todayWeekday: taipei.weekday,
      };
    }
  }

  // 3. Currently closed based on known schedule
  const nextHint = findNextOpeningHint(hours, taipei);
  const specialPrefix = todayResolved.specialLabel ? `${todayResolved.specialLabel}・` : '';
  const closedTodayLabel =
    todayResolved.slots.length === 0 ? `${specialPrefix}今日公休` : `${specialPrefix}目前休息中`;

  return {
    state: 'closed_estimated',
    badgeLabel: todayResolved.slots.length === 0 ? '今日公休' : '推算休息中',
    detailText: nextHint ? `${closedTodayLabel}・${nextHint}` : closedTodayLabel,
    isEstimatedFromSchedule: true,
    todayDateIso: taipei.dateIso,
    todayWeekday: taipei.weekday,
  };
}

export interface WeeklyScheduleRow {
  weekday: WeekdayKey;
  label: string;
  isToday: boolean;
  isClosed: boolean;
  isUnknown: boolean;
  text: string;
}

/**
 * Produces Monday–Sunday display rows for RestaurantDetailPage.
 */
export function buildWeeklyScheduleRows(
  hours: OpeningHours | null | undefined,
  now: Date = new Date(),
): WeeklyScheduleRow[] {
  const taipei = getTaipeiDateParts(now);
  return WEEKDAY_DISPLAY_ORDER.map((weekday) => {
    const label = WEEKDAY_LABELS_ZH[weekday];
    const isToday = weekday === taipei.weekday;
    const slots = hours?.regular ? hours.regular[weekday] : null;

    if (slots === null || slots === undefined) {
      return {
        weekday,
        label,
        isToday,
        isClosed: false,
        isUnknown: true,
        text: '待查證',
      };
    }
    if (slots.length === 0) {
      return {
        weekday,
        label,
        isToday,
        isClosed: true,
        isUnknown: false,
        text: '公休',
      };
    }
    return {
      weekday,
      label,
      isToday,
      isClosed: false,
      isUnknown: false,
      text: slots.map(formatTimeSlot).join('、'),
    };
  });
}
