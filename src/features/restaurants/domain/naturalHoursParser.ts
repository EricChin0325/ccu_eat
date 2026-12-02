import type { OpeningHours, TimeSlot, WeekdayKey } from '../data/schema.ts';

export interface ParsedNaturalHoursResult {
  rawText: string;
  rawClosedDays: string | null;
  kind: 'structured' | 'unknown' | 'temporary_closed' | 'needs_review';
  openingHours: OpeningHours | null;
  hoursSummary: string | null;
  isOvernight: boolean;
  needsManualReview: boolean;
  reviewReasons: string[];
}

const ALL_DAYS: readonly WeekdayKey[] = ['0', '1', '2', '3', '4', '5', '6'];

const DAY_CHAR_TO_KEY: Record<string, WeekdayKey> = {
  日: '0',
  天: '0',
  一: '1',
  二: '2',
  三: '3',
  四: '4',
  五: '5',
  六: '6',
};

function createEmptyRegular(): Record<WeekdayKey, TimeSlot[] | null> {
  return { '0': null, '1': null, '2': null, '3': null, '4': null, '5': null, '6': null };
}

function normalizeTime(hh: string, mm: string): string | null {
  const h = Number(hh);
  const m = Number(mm);
  if (!Number.isInteger(h) || !Number.isInteger(m) || m < 0 || m > 59) return null;
  if (h === 24 && m === 0) return '24:00';
  if (h < 0 || h > 23) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function isOvernightSlot(slot: TimeSlot): boolean {
  const [oh, om] = slot.open.split(':').map(Number);
  const [ch, cm] = slot.close.split(':').map(Number);
  const openMin = (oh ?? 0) * 60 + (om ?? 0);
  const closeMin = (ch ?? 0) * 60 + (cm ?? 0);
  return closeMin < openMin;
}

/**
 * Extracts all HH:MM–HH:MM (including 隔日/次日/凌晨 prefixes) slots from a clause.
 */
function extractTimeSlots(clause: string): {
  slots: TimeSlot[];
  invalid: boolean;
  overnight: boolean;
} {
  const normalized = clause
    .replace(/：/g, ':')
    .replace(/[－—–~～至到]/g, '-')
    .replace(/(隔日|次日|凌晨)/g, ' ');
  const matches = [...normalized.matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g)];
  if (matches.length === 0) return { slots: [], invalid: false, overnight: false };

  const slots: TimeSlot[] = [];
  let overnight = false;
  for (const m of matches) {
    const open = normalizeTime(m[1]!, m[2]!);
    const close = normalizeTime(m[3]!, m[4]!);
    if (!open || !close || open === close) {
      return { slots: [], invalid: true, overnight: false };
    }
    const slot = { open, close };
    if (isOvernightSlot(slot) || /隔日|次日/.test(clause)) {
      overnight = true;
    }
    slots.push(slot);
  }
  return { slots, invalid: false, overnight };
}

/**
 * Parses weekday references inside a Traditional Chinese clause.
 * Examples: "每天", "週一至週五", "六日", "週末", "週二、週四", "平日", "其餘".
 */
function extractWeekdays(clause: string): { days: WeekdayKey[]; isRemainder: boolean } {
  if (/其餘|其他天|其他日|其餘日|餘日/.test(clause)) {
    return { days: [], isRemainder: true };
  }
  if (/每天|每日|天天|全週|全年無休/.test(clause)) {
    return { days: [...ALL_DAYS], isRemainder: false };
  }

  const daySet = new Set<WeekdayKey>();

  if (/平日/.test(clause)) {
    for (const d of ['1', '2', '3', '4', '5'] as WeekdayKey[]) daySet.add(d);
  }
  if (/週末|周末|六日|六、日|六與日|週六日|周六日/.test(clause)) {
    daySet.add('6');
    daySet.add('0');
  }

  // Range: 週一至週五 / 星期二~星期六 / 一到五
  const rangeMatches = [
    ...clause.matchAll(
      /(?:週|周|星期)?([一二三四五六日天])\s*[至到~～\-–—]\s*(?:週|周|星期)?([一二三四五六日天])/g,
    ),
  ];
  for (const m of rangeMatches) {
    const startKey = DAY_CHAR_TO_KEY[m[1]!];
    const endKey = DAY_CHAR_TO_KEY[m[2]!];
    if (startKey !== undefined && endKey !== undefined) {
      // Order Mon(1)..Sat(6), Sun(0) as 7 so "週一至週日" or "週五至週日" works naturally
      const order: WeekdayKey[] = ['1', '2', '3', '4', '5', '6', '0'];
      const sIdx = order.indexOf(startKey);
      const eIdx = order.indexOf(endKey);
      if (sIdx <= eIdx) {
        for (let i = sIdx; i <= eIdx; i += 1) daySet.add(order[i]!);
      } else {
        for (let i = sIdx; i < order.length; i += 1) daySet.add(order[i]!);
        for (let i = 0; i <= eIdx; i += 1) daySet.add(order[i]!);
      }
    }
  }

  // Remove matched ranges before scanning individual day tokens
  const withoutRanges = clause.replace(
    /(?:週|周|星期)?[一二三四五六日天]\s*[至到~～\-–—]\s*(?:週|周|星期)?[一二三四五六日天]/g,
    ' ',
  );

  // Explicit prefixed tokens: 週二 / 星期三 / 每週四 / 週二、四
  const prefixedMatches = [
    ...withoutRanges.matchAll(
      /(?:每)?(?:週|周|星期)([一二三四五六日天](?:[、,，及與和][一二三四五六日天])*)/g,
    ),
  ];
  for (const m of prefixedMatches) {
    for (const ch of m[1]!) {
      const k = DAY_CHAR_TO_KEY[ch];
      if (k) daySet.add(k);
    }
  }

  // Bare day list before 公休/休/店休: "二公休" / "三、四公休"
  const bareClosed = withoutRanges.match(
    /^([一二三四五六日天](?:[、,，及與和][一二三四五六日天])*)\s*(?:固定)?(?:公休|店休|休息)/,
  );
  if (bareClosed?.[1]) {
    for (const ch of bareClosed[1]) {
      const k = DAY_CHAR_TO_KEY[ch];
      if (k) daySet.add(k);
    }
  }

  return { days: [...daySet], isRemainder: false };
}

/**
 * Deterministically parses Traditional Chinese natural-language opening hours (Asia/Taipei)
 * into structured `OpeningHours` while preserving the original text.
 * Any ambiguous or unparseable input is explicitly flagged `needsManualReview: true` (never guessed).
 */
export function parseNaturalOpeningHours(
  rawHoursText: string,
  rawClosedDaysText?: string | null,
  verifiedAt?: string | null,
): ParsedNaturalHoursResult {
  const rawText = rawHoursText.trim();
  const rawClosedDays = rawClosedDaysText?.trim() || null;
  const reviewReasons: string[] = [];

  if (!rawText && !rawClosedDays) {
    return {
      rawText: '',
      rawClosedDays: null,
      kind: 'unknown',
      openingHours: null,
      hoursSummary: null,
      isOvernight: false,
      needsManualReview: false,
      reviewReasons: [],
    };
  }

  // Extract seasonal note (寒暑假) without losing it
  let seasonalNote: string | null = null;
  if (/寒暑假|寒假|暑假/.test(rawText)) {
    const seasonalClauses = rawText
      .split(/[，,；;。\n]/)
      .map((s) => s.trim())
      .filter((s) => /寒暑假|寒假|暑假/.test(s));
    seasonalNote = seasonalClauses.join('；') || rawText;
  }

  // Temporary closure detection
  if (/臨時休業|暫停營業|內部整修|暫休|暫時休業/.test(rawText)) {
    const hours: OpeningHours = {
      timezone: 'Asia/Taipei',
      status: 'verified',
      regular: null,
      closedDaysLabel: rawClosedDays,
      specialDates: [],
      temporaryClosure: {
        isClosed: true,
        note: rawText,
      },
      seasonalNote,
      verifiedAt: verifiedAt ?? null,
      sourceNote: `人工自然語言填寫：${rawText}`,
    };
    return {
      rawText,
      rawClosedDays,
      kind: 'temporary_closed',
      openingHours: hours,
      hoursSummary: rawText,
      isOvernight: false,
      needsManualReview: false,
      reviewReasons: [],
    };
  }

  // Explicit unknown / pending confirmation with no time slots
  if (
    /^(?:待確認|未知|尚待確認|待實地確認|營業時間待確認|待查證)$/.test(rawText) ||
    (seasonalNote && !/\d{1,2}[:：]\d{2}/.test(rawText))
  ) {
    if (seasonalNote) {
      reviewReasons.push(`含寒暑假備註（${seasonalNote}）但缺少常態營業時段，已列入待審核`);
    }
    const hours: OpeningHours = {
      timezone: 'Asia/Taipei',
      status: 'unknown',
      regular: null,
      closedDaysLabel: rawClosedDays,
      specialDates: [],
      temporaryClosure: null,
      seasonalNote,
      verifiedAt: verifiedAt ?? null,
      sourceNote: `人工自然語言填寫：${rawText}`,
    };
    return {
      rawText,
      rawClosedDays,
      kind: seasonalNote ? 'needs_review' : 'unknown',
      openingHours: hours,
      hoursSummary: rawText || null,
      isOvernight: false,
      needsManualReview: Boolean(seasonalNote),
      reviewReasons,
    };
  }

  // Parse structured clauses separated by ， ; ； 。 \n
  const combinedText = [rawText, rawClosedDays ? `${rawClosedDays}公休` : '']
    .filter(Boolean)
    .join('；');
  const clauses = combinedText
    .split(/[，,；;。\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const regular = createEmptyRegular();
  const closedDays = new Set<WeekdayKey>();
  let remainderSlots: TimeSlot[] | null = null;
  let anyOvernight = false;
  let parsedAnySchedule = false;
  const closedLabels: string[] = [];

  if (rawClosedDays && !/無公休|無固定公休|全年無休/.test(rawClosedDays)) {
    closedLabels.push(rawClosedDays);
  }

  for (const clause of clauses) {
    // Ignore pure seasonal note clause (already extracted above)
    if (/寒暑假|寒假|暑假/.test(clause) && !/\d{1,2}[:：]\d{2}/.test(clause)) {
      continue;
    }
    if (/無公休|無固定公休|全年無休/.test(clause) && !/\d{1,2}[:：]\d{2}/.test(clause)) {
      continue;
    }

    const { slots, invalid, overnight } = extractTimeSlots(clause);
    if (invalid) {
      reviewReasons.push(`時段格式無效或起迄時間相同：「${clause}」`);
      continue;
    }
    if (overnight) anyOvernight = true;

    const { days, isRemainder } = extractWeekdays(clause);
    const isClosedClause = /(?:公休|店休|休息|未營業)(?!時間)/.test(clause) && slots.length === 0;

    if (isClosedClause) {
      if (days.length > 0) {
        for (const d of days) {
          closedDays.add(d);
          regular[d] = [];
        }
        closedLabels.push(clause);
        parsedAnySchedule = true;
      } else if (/不定休|不固定|彈性公休/.test(clause)) {
        closedLabels.push(clause);
        reviewReasons.push(`公休日為不固定描述（「${clause}」），已保留備註並請人工複核`);
      } else {
        reviewReasons.push(`無法明確辨識公休星期：「${clause}」`);
      }
      continue;
    }

    if (slots.length > 0) {
      parsedAnySchedule = true;
      if (isRemainder) {
        remainderSlots = slots;
      } else if (days.length > 0) {
        for (const d of days) {
          regular[d] = slots;
        }
      } else if (clauses.length === 1 || !clauses.some((c) => extractWeekdays(c).days.length > 0)) {
        // Pure time range like "11:00-20:00" with no specific weekday -> apply to all non-closed days
        remainderSlots = slots;
      } else {
        // Time range without explicit weekday alongside closed days (e.g., "週二公休，17:00-01:00")
        remainderSlots = slots;
      }
      continue;
    }

    // Clause has neither recognizable slots nor recognized closed-day rule
    if (/賣完為止|看老闆|不確定|約|大概|不固定/.test(clause) || clause.length > 0) {
      reviewReasons.push(`自然語言片段無法精確轉換為結構化時段：「${clause}」`);
    }
  }

  // Fill remainder days (e.g. "週二公休，其餘 17:00–隔日 01:00")
  if (remainderSlots) {
    for (const d of ALL_DAYS) {
      if (!closedDays.has(d) && regular[d] === null) {
        regular[d] = remainderSlots;
      }
    }
  }

  // Ensure explicitly closed days override any default fill
  for (const d of closedDays) {
    regular[d] = [];
  }

  const assignedDayCount = ALL_DAYS.filter((d) => regular[d] !== null).length;
  const hasAllSlots = ALL_DAYS.some((d) => (regular[d]?.length ?? 0) > 0);

  if (!parsedAnySchedule || !hasAllSlots || reviewReasons.length > 0) {
    if (!parsedAnySchedule || !hasAllSlots) {
      reviewReasons.push(`未能從「${rawText}」解析出完整營業時段，已保留原文並進入待審核清單`);
    }
    const partialHours: OpeningHours = {
      timezone: 'Asia/Taipei',
      status: hasAllSlots ? 'estimated' : 'unknown',
      regular: hasAllSlots ? regular : null,
      closedDaysLabel: closedLabels.length > 0 ? [...new Set(closedLabels)].join('；') : null,
      specialDates: [],
      temporaryClosure: null,
      seasonalNote,
      verifiedAt: verifiedAt ?? null,
      sourceNote: `人工自然語言填寫（待審核）：${rawText}`,
    };
    return {
      rawText,
      rawClosedDays,
      kind: 'needs_review',
      openingHours: partialHours,
      hoursSummary: rawText,
      isOvernight: anyOvernight,
      needsManualReview: true,
      reviewReasons,
    };
  }

  // If only subset of weekdays were specified (e.g. only Mon-Fri without mentioning Sat/Sun)
  if (assignedDayCount < 7) {
    reviewReasons.push(`僅指定 ${assignedDayCount}/7 天時段，其餘星期維持未知（null）待人工確認`);
  }

  const openingHours: OpeningHours = {
    timezone: 'Asia/Taipei',
    status: assignedDayCount === 7 ? 'verified' : 'estimated',
    regular,
    closedDaysLabel:
      closedLabels.length > 0
        ? [...new Set(closedLabels)].join('；')
        : rawClosedDays && /無公休|無固定公休|全年無休/.test(rawClosedDays)
          ? rawClosedDays
          : null,
    specialDates: [],
    temporaryClosure: null,
    seasonalNote,
    verifiedAt: verifiedAt ?? null,
    sourceNote: `人工自然語言解析：${rawText}`,
  };

  return {
    rawText,
    rawClosedDays,
    kind: reviewReasons.length > 0 ? 'needs_review' : 'structured',
    openingHours,
    hoursSummary: rawText,
    isOvernight: anyOvernight,
    needsManualReview: reviewReasons.length > 0,
    reviewReasons,
  };
}
