import { describe, expect, it } from 'vitest';
import { loadDiningZones } from '../data/restaurantRepository';
import type { Restaurant } from '../data/schema';
import { csvRowToRawRestaurant, parseCsvText, planRestaurantImport } from './dataImporter';
import { validateRestaurantDataset } from './dataValidator';

const sampleVerifiedRestaurant: Restaurant = {
  id: 'ccu-dachi-chiviens',
  slug: 'chiviens-ccu',
  isMockData: false,
  name: '食凡（起點店）',
  aliases: ['Chiviens'],
  operatingStatus: 'open',
  zone: 'dachi',
  zoneAssignment: {
    zoneId: 'dachi',
    method: 'geometry_match',
    status: 'verified',
    verifiedAt: '2026-12-01',
  },
  address: '嘉義縣民雄鄉三興村神農路58號',
  coordinates: { lng: 120.47195, lat: 23.55471 },
  contact: { phone: '05-272-2299' },
  cuisineTypes: ['exotic'],
  featureTags: [],
  tags: { cuisines: ['exotic'], flavors: [], occasions: ['lunch', 'dinner'] },
  typicalMealPrice: { min: 120, max: 200, currency: 'TWD' },
  pricing: {
    currency: 'TWD',
    typicalMealRange: {
      min: 120,
      max: 200,
      isEstimated: false,
      priceSource: 'field_menu_photo',
      basis: '實地拍攝門市菜單',
      updatedAt: '2026-12-01',
    },
  },
  hoursSummary: '每日 11:30–20:00',
  openingHours: {
    timezone: 'Asia/Taipei',
    status: 'verified',
    verifiedAt: '2026-12-01',
    specialDates: [],
    regular: {
      '0': [{ open: '11:30', close: '20:00' }],
      '1': [{ open: '11:30', close: '20:00' }],
      '2': [{ open: '11:30', close: '20:00' }],
      '3': [{ open: '11:30', close: '20:00' }],
      '4': [{ open: '11:30', close: '20:00' }],
      '5': [{ open: '11:30', close: '20:00' }],
      '6': [{ open: '11:30', close: '20:00' }],
    },
  },
  signatureDishes: [],
  menu: null,
  groupDiningSuitable: null,
  groupDining: null,
  servesLateNight: false,
  travelSummary: null,
  transport: null,
  photos: [],
  provenance: {
    sourceLabel: '食凡官方 iCHEF + OSM',
    verificationStatus: 'web_verified',
    lastVerifiedAt: '2026-12-01',
    fetchedAt: '2026-12-01',
    sources: [
      {
        label: '食凡官方 iCHEF 資訊頁',
        url: 'https://shop.ichefpos.com/store/9eQK1SwI/information',
        type: 'official',
        checkedAt: '2026-12-01',
      },
    ],
    conflictNotes: [],
  },
};

describe('dataValidator', () => {
  const zones = loadDiningZones();

  it('passes clean verified production dataset with zero errors', () => {
    const result = validateRestaurantDataset({
      diningZonesRaw: zones,
      restaurantsRaw: [sampleVerifiedRestaurant],
      now: new Date('2026-12-01T12:00:00Z'),
    });
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.stats.restaurantCount).toBe(1);
    expect(result.stats.byZone.dachi).toBe(1);
  });

  it('rejects mock data, duplicate slugs, swapped coordinates, and permanently closed records in production', () => {
    const mockItem = {
      ...sampleVerifiedRestaurant,
      id: 'mock-1',
      slug: 'mock-1',
      isMockData: true,
    };
    const dupSlug = { ...sampleVerifiedRestaurant, id: 'dup-2' };
    const badCoords = {
      ...sampleVerifiedRestaurant,
      id: 'bad-coord',
      slug: 'bad-coord',
      coordinates: { lng: 23.55471, lat: 120.47195 },
    };
    const closedItem = {
      ...sampleVerifiedRestaurant,
      id: 'closed-1',
      slug: 'closed-1',
      operatingStatus: 'permanently_closed',
    };

    const result = validateRestaurantDataset({
      diningZonesRaw: zones,
      restaurantsRaw: [sampleVerifiedRestaurant, mockItem, dupSlug, badCoords, closedItem],
      now: new Date('2026-12-01T12:00:00Z'),
    });

    expect(result.valid).toBe(false);
    const codes = result.errors.map((e) => e.code);
    expect(codes).toContain('MOCK_IN_PRODUCTION');
    expect(codes).toContain('DUPLICATE_SLUG');
    expect(codes).toContain('PERMANENTLY_CLOSED_IN_PRODUCTION');
  });

  it('emits non-fatal warnings for stale data and zone mismatch', () => {
    const staleWrongZone: Restaurant = {
      ...sampleVerifiedRestaurant,
      zone: 'xiaochi',
      zoneAssignment: {
        zoneId: 'xiaochi',
        method: 'geometry_match',
        status: 'auto_assigned',
      },
      provenance: {
        ...sampleVerifiedRestaurant.provenance,
        lastVerifiedAt: '2026-01-01',
      },
    };

    const result = validateRestaurantDataset({
      diningZonesRaw: zones,
      restaurantsRaw: [staleWrongZone],
      now: new Date('2026-12-01T12:00:00Z'),
    });

    expect(result.valid).toBe(true);
    const warnCodes = result.warnings.map((w) => w.code);
    expect(warnCodes).toContain('ZONE_GEOMETRY_MISMATCH');
    expect(warnCodes).toContain('DATA_STALE');
  });
});

describe('dataImporter', () => {
  const zones = loadDiningZones();

  it('parses CSV rows cleanly including quoted fields', () => {
    const csv = [
      'id,slug,name,zone,address,lng,lat,phone,cuisineTagIds,occasionTagIds,typicalPriceMin,typicalPriceMax,priceBasis,hoursSummary,operatingStatus,verificationStatus,lastVerifiedAt,sourceLabel,sourceUrl',
      'ccu-zhongchi-abao,abao-ccu,"A-bao 阿寶早午餐（中正店）",unclassified,嘉義縣民雄鄉三興村裕農路189號,120.46975,23.55796,05-272-0677,breakfast,breakfast|lunch,55,110,公開菜單參考,每日 06:30–15:30,open,web_verified,2026-12-01,官方訂餐頁,https://ordermorning.shop/login.php?shop_id=101',
    ].join('\n');

    const rows = parseCsvText(csv);
    expect(rows).toHaveLength(1);
    const raw = csvRowToRawRestaurant(rows[0]!);
    const plan = planRestaurantImport({
      existingRestaurants: [],
      incomingRaw: [raw],
      diningZones: zones,
    });

    expect(plan.addedCount).toBe(1);
    expect(plan.errorCount).toBe(0);
    // Auto-classified from unclassified -> zhongchi using zone geometry!
    expect(plan.mergedRestaurants[0]?.zone).toBe('zhongchi');
  });

  it('preserves stable ID/slug and protects field_verified fields from lower-trust web overwrites', () => {
    const fieldVerifiedExisting: Restaurant = {
      ...sampleVerifiedRestaurant,
      hoursSummary: '週一至週日 11:30–20:00（實地確認）',
      provenance: {
        ...sampleVerifiedRestaurant.provenance,
        verificationStatus: 'field_verified',
      },
    };

    const incomingWebUpdate: Restaurant = {
      ...sampleVerifiedRestaurant,
      id: 'new-temp-id-should-not-replace',
      slug: 'different-slug-should-not-replace',
      hoursSummary: '12:00–19:00（網路舊資料）',
      provenance: {
        ...sampleVerifiedRestaurant.provenance,
        verificationStatus: 'web_verified',
      },
    };

    const plan = planRestaurantImport({
      existingRestaurants: [fieldVerifiedExisting],
      incomingRaw: [incomingWebUpdate],
      diningZones: zones,
    });

    expect(plan.updatedCount).toBe(1);
    expect(plan.conflictCount).toBe(1);
    const updated = plan.mergedRestaurants[0]!;
    expect(updated.id).toBe('ccu-dachi-chiviens');
    expect(updated.slug).toBe('chiviens-ccu');
    expect(updated.hoursSummary).toBe('週一至週日 11:30–20:00（實地確認）');
    expect(plan.records[0]?.conflicts[0]).toContain('人工實地查證保護');
  });
});
