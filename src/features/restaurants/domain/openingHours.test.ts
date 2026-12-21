import { describe, expect, it } from 'vitest';
import type { OpeningHours } from '../data/schema';
import { buildWeeklyScheduleRows, evaluateOpeningStatus, getTaipeiDateParts } from './openingHours';

// Helper: create Date from explicit Asia/Taipei (+08:00) timestamp
function taipeiDate(isoLocal: string): Date {
  return new Date(`${isoLocal}+08:00`);
}

describe('openingHours engine (Asia/Taipei)', () => {
  const multiSlotHours: OpeningHours = {
    timezone: 'Asia/Taipei',
    status: 'verified',
    regular: {
      '0': [
        { open: '11:00', close: '14:30' },
        { open: '17:00', close: '22:30' },
      ],
      '1': [], // Monday closed
      '2': [
        { open: '11:00', close: '14:30' },
        { open: '17:00', close: '22:30' },
      ],
      '3': [
        { open: '11:00', close: '14:30' },
        { open: '17:00', close: '22:30' },
      ],
      '4': [
        { open: '11:00', close: '14:30' },
        { open: '17:00', close: '22:30' },
      ],
      '5': [
        { open: '11:00', close: '14:30' },
        { open: '17:00', close: '22:30' },
      ],
      '6': [
        { open: '11:00', close: '14:30' },
        { open: '17:00', close: '22:30' },
      ],
    },
    specialDates: [
      {
        date: '2026-12-25',
        label: '特別公休日',
        isClosed: true,
        slots: [],
      },
    ],
  };

  const crossMidnightHours: OpeningHours = {
    timezone: 'Asia/Taipei',
    status: 'verified',
    regular: {
      '0': [{ open: '18:00', close: '02:00' }],
      '1': [], // Monday closed, but Sunday 18:00–02:00 spills into Monday 00:00–02:00!
      '2': [{ open: '18:00', close: '02:00' }],
      '3': [{ open: '18:00', close: '02:00' }],
      '4': [{ open: '18:00', close: '02:00' }],
      '5': [{ open: '18:00', close: '02:00' }],
      '6': [{ open: '18:00', close: '02:00' }],
    },
    specialDates: [],
  };

  it('converts UTC dates accurately to Asia/Taipei weekday and minutes', () => {
    // 2026-12-01 is Tuesday in Taiwan
    const parts = getTaipeiDateParts(taipeiDate('2026-12-01T12:15:00'));
    expect(parts.dateIso).toBe('2026-12-01');
    expect(parts.weekday).toBe('2');
    expect(parts.minutesFromMidnight).toBe(12 * 60 + 15);
  });

  it('handles multi-slot schedule: open, closing soon, midday break, and exact open/close boundaries', () => {
    // Exact open boundary 11:00 -> open_estimated
    const atOpen = evaluateOpeningStatus(
      { operatingStatus: 'open', openingHours: multiSlotHours },
      taipeiDate('2026-12-01T11:00:00'),
    );
    expect(atOpen.state).toBe('open_estimated');
    expect(atOpen.badgeLabel).toBe('營業中');
    expect(atOpen.isEstimatedFromSchedule).toBe(true);

    // 20 minutes before 14:30 -> closing_soon
    const closingSoon = evaluateOpeningStatus(
      { operatingStatus: 'open', openingHours: multiSlotHours },
      taipeiDate('2026-12-01T14:10:00'),
    );
    expect(closingSoon.state).toBe('closing_soon');

    // Exact close boundary 14:30 -> closed_estimated, next slot 17:00
    const atClose = evaluateOpeningStatus(
      { operatingStatus: 'open', openingHours: multiSlotHours },
      taipeiDate('2026-12-01T14:30:00'),
    );
    expect(atClose.state).toBe('closed_estimated');
    expect(atClose.badgeLabel).toBe('休息中');
    expect(atClose.detailText).toContain('17:00');
  });

  it('handles fixed closed day (Monday) and finds next opening day (Tuesday)', () => {
    // 2026-11-30 is Monday
    const mondayNoon = evaluateOpeningStatus(
      { operatingStatus: 'open', openingHours: multiSlotHours },
      taipeiDate('2026-11-30T12:00:00'),
    );
    expect(mondayNoon.state).toBe('closed_estimated');
    expect(mondayNoon.badgeLabel).toBe('今日公休');
    expect(mondayNoon.detailText).toContain('明日 11:00');
  });

  it('handles cross-midnight hours correctly (both before midnight and spilling into early morning of a closed day)', () => {
    // Sunday 22:30 -> open until next day 02:00
    const sundayNight = evaluateOpeningStatus(
      { operatingStatus: 'open', openingHours: crossMidnightHours },
      taipeiDate('2026-11-29T22:30:00'),
    );
    expect(sundayNight.state).toBe('open_estimated');
    expect(sundayNight.detailText).toContain('隔日 02:00');

    // Monday 01:15 (even though Monday itself is closed!) -> STILL OPEN from Sunday's 18:00–02:00!
    const mondayEarly = evaluateOpeningStatus(
      { operatingStatus: 'open', openingHours: crossMidnightHours },
      taipeiDate('2026-11-30T01:15:00'),
    );
    expect(mondayEarly.state).toBe('open_estimated');
    expect(mondayEarly.badgeLabel).toBe('營業中');
    expect(mondayEarly.detailText).toContain('02:00');

    // Monday 01:45 -> closing soon (15 mins left)
    const mondayClosing = evaluateOpeningStatus(
      { operatingStatus: 'open', openingHours: crossMidnightHours },
      taipeiDate('2026-11-30T01:45:00'),
    );
    expect(mondayClosing.state).toBe('closing_soon');

    // Monday 02:00 -> closed (exact close boundary)
    const mondayAfterClose = evaluateOpeningStatus(
      { operatingStatus: 'open', openingHours: crossMidnightHours },
      taipeiDate('2026-11-30T02:00:00'),
    );
    expect(mondayAfterClose.state).toBe('closed_estimated');
  });

  it('respects specialDates override, temporaryClosure, permanently_closed, conflict, and unknown', () => {
    const specialClosed = evaluateOpeningStatus(
      { operatingStatus: 'open', openingHours: multiSlotHours },
      taipeiDate('2026-12-25T12:00:00'),
    );
    expect(specialClosed.state).toBe('closed_estimated');
    expect(specialClosed.detailText).toContain('特別公休日');

    const tempClosed = evaluateOpeningStatus(
      {
        operatingStatus: 'open',
        openingHours: {
          ...multiSlotHours,
          temporaryClosure: {
            isClosed: true,
            startDate: '2026-12-01',
            endDate: '2026-12-05',
            note: '寒假整修',
          },
        },
      },
      taipeiDate('2026-12-02T12:00:00'),
    );
    expect(tempClosed.state).toBe('temporarily_closed');
    expect(tempClosed.detailText).toContain('寒假整修');

    const permClosed = evaluateOpeningStatus(
      { operatingStatus: 'permanently_closed', openingHours: multiSlotHours },
      taipeiDate('2026-12-01T12:00:00'),
    );
    expect(permClosed.state).toBe('permanently_closed');

    const unknown = evaluateOpeningStatus(
      { operatingStatus: 'open', openingHours: null },
      taipeiDate('2026-12-01T12:00:00'),
    );
    expect(unknown.state).toBe('unknown');
    expect(unknown.isEstimatedFromSchedule).toBe(false);
  });

  it('builds Monday–Sunday display rows with today highlighted and cross-midnight formatted', () => {
    const rows = buildWeeklyScheduleRows(crossMidnightHours, taipeiDate('2026-12-01T19:00:00'));
    expect(rows).toHaveLength(7);
    expect(rows[0]?.label).toBe('週一');
    expect(rows[0]?.isClosed).toBe(true);
    expect(rows[1]?.label).toBe('週二');
    expect(rows[1]?.isToday).toBe(true);
    expect(rows[1]?.text).toBe('18:00–隔日 02:00');
  });
});
