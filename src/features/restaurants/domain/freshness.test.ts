import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FRESHNESS_THRESHOLD_DAYS,
  daysSinceIsoDate,
  evaluateDataFreshness,
} from './freshness';

describe('freshness engine', () => {
  it('computes exact day difference from YYYY-MM-DD', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    expect(daysSinceIsoDate('2026-12-01', now)).toBe(0);
    expect(daysSinceIsoDate('2026-09-02', now)).toBe(90);
    expect(daysSinceIsoDate('2026-09-01', now)).toBe(91);
  });

  it('marks recently verified restaurant data as fresh', () => {
    const report = evaluateDataFreshness(
      {
        openingHours: {
          timezone: 'Asia/Taipei',
          status: 'verified',
          verifiedAt: '2026-11-20',
          specialDates: [],
        },
        pricing: {
          currency: 'TWD',
          typicalMealRange: {
            min: 100,
            max: 160,
            isEstimated: true,
            priceSource: 'estimated',
            updatedAt: '2026-11-25',
          },
        },
        menu: null,
        provenance: {
          sourceLabel: '公開來源',
          verificationStatus: 'web_verified',
          lastVerifiedAt: '2026-12-01',
          sources: [],
          conflictNotes: [],
        },
      },
      { now: new Date('2026-12-01T12:00:00Z') },
    );

    expect(report.thresholdDays).toBe(DEFAULT_FRESHNESS_THRESHOLD_DAYS);
    expect(report.isStale).toBe(false);
    expect(report.staleFields).toHaveLength(0);
    expect(report.summary).toBeNull();
  });

  it('flags fields older than 90 days (e.g. stale menu/pricing) without false positives on fresh fields', () => {
    const report = evaluateDataFreshness(
      {
        openingHours: {
          timezone: 'Asia/Taipei',
          status: 'verified',
          verifiedAt: '2026-11-30',
          specialDates: [],
        },
        pricing: {
          currency: 'TWD',
          typicalMealRange: {
            min: 80,
            max: 140,
            isEstimated: true,
            priceSource: 'estimated',
            updatedAt: '2026-07-01',
          },
        },
        menu: {
          items: [
            {
              id: 'item-1',
              name: '招牌乾麵',
              category: '麵類',
              price: 60,
              options: [],
              isSignature: true,
              isRecommended: false,
            },
          ],
          menuPhotos: [],
          lastVerifiedAt: '2026-06-15',
        },
        provenance: {
          sourceLabel: '公開來源',
          verificationStatus: 'web_verified',
          lastVerifiedAt: '2026-11-30',
          sources: [],
          conflictNotes: [],
        },
      },
      { now: new Date('2026-12-01T12:00:00Z') },
    );

    expect(report.isStale).toBe(true);
    expect(report.staleFields.map((f) => f.field)).toEqual(['pricing', 'menu']);
    expect(report.summary).toContain('90 天');
  });
});
