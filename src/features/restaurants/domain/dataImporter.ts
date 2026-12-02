import {
  RestaurantSchema,
  type DiningZone,
  type Restaurant,
  type VerificationStatus,
} from '../data/schema.ts';
import { classifyRestaurantZone, distanceMeters } from './zoneClassification.ts';

export interface ImportFieldDiff {
  field: string;
  oldValue: unknown;
  newValue: unknown;
  action: 'update' | 'protected_skip' | 'conflict';
  reason?: string;
}

export interface ImportRecordPlan {
  incomingName: string;
  matchedId: string | null;
  operation: 'add' | 'update' | 'skip_duplicate' | 'error';
  diffs: ImportFieldDiff[];
  conflicts: string[];
  error?: string;
  resultingRecord?: Restaurant;
}

export interface ImportPlanSummary {
  records: ImportRecordPlan[];
  mergedRestaurants: Restaurant[];
  addedCount: number;
  updatedCount: number;
  conflictCount: number;
  errorCount: number;
}

const VERIFICATION_TRUST_RANK: Record<VerificationStatus, number> = {
  field_verified: 3,
  web_verified: 2,
  unverified: 1,
  conflict: 0,
};

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s()（）\-－_·・]/g, '')
    .trim();
}

/**
 * RFC 4180–compliant CSV parser supporting quoted fields and escaped double quotes.
 */
export function parseCsvText(csvText: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const clean = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!;
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  const headers = rows[0];
  if (!headers || headers.length === 0) return [];

  return rows.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = cells[idx] ?? '';
    });
    return record;
  });
}

/**
 * Converts a flat CSV row from `data/templates/restaurants-template.csv` into a candidate Restaurant object.
 */
export function csvRowToRawRestaurant(row: Record<string, string>): Record<string, unknown> {
  const lng = Number(row.lng);
  const lat = Number(row.lat);
  const minPrice = row.typicalPriceMin ? Number(row.typicalPriceMin) : null;
  const maxPrice = row.typicalPriceMax ? Number(row.typicalPriceMax) : null;
  const cuisines = row.cuisineTagIds
    ? row.cuisineTagIds
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const occasions = row.occasionTagIds
    ? row.occasionTagIds
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const verificationStatus = (row.verificationStatus || 'unverified') as VerificationStatus;
  const verifiedAt = row.lastVerifiedAt || null;

  return {
    id: row.id,
    slug: row.slug,
    isMockData: false,
    name: row.name,
    operatingStatus: row.operatingStatus || 'unverified',
    zone: row.zone || 'unclassified',
    address: row.address || null,
    coordinates: { lng, lat },
    contact: {
      phone: row.phone || null,
      externalMapUrl: row.externalMapUrl || null,
      officialUrl: row.officialUrl || null,
      orderingUrl: row.orderingUrl || null,
    },
    cuisineTypes: cuisines,
    tags: {
      cuisines,
      flavors: [],
      occasions,
    },
    typicalMealPrice:
      minPrice && maxPrice ? { min: minPrice, max: maxPrice, currency: 'TWD' } : null,
    pricing:
      minPrice && maxPrice
        ? {
            currency: 'TWD',
            typicalMealRange: {
              min: minPrice,
              max: maxPrice,
              isEstimated: false,
              priceSource:
                row.priceSource ||
                (verificationStatus === 'field_verified'
                  ? 'field_menu_photo'
                  : 'official_store_menu'),
              basis: row.priceBasis || null,
              updatedAt: verifiedAt,
            },
          }
        : null,
    hoursSummary: row.hoursSummary || null,
    provenance: {
      sourceLabel: row.sourceLabel || 'CSV 批次匯入',
      verificationStatus,
      lastVerifiedAt: verifiedAt,
      fetchedAt: verifiedAt,
      sources: row.sourceLabel
        ? [
            {
              label: row.sourceLabel,
              url: row.sourceUrl || null,
              type: verificationStatus === 'field_verified' ? 'field_visit' : 'public_directory',
              checkedAt: verifiedAt,
            },
          ]
        : [],
    },
  };
}

const PROTECTED_COMPARABLE_FIELDS: ReadonlyArray<keyof Restaurant> = [
  'name',
  'address',
  'zone',
  'operatingStatus',
  'hoursSummary',
];

function isFieldProtected(existing: Restaurant, incoming: Restaurant, field: string): boolean {
  const existingFieldStatus =
    existing.provenance.fieldSources?.[field]?.verificationStatus ??
    existing.provenance.verificationStatus;
  const incomingFieldStatus =
    incoming.provenance.fieldSources?.[field]?.verificationStatus ??
    incoming.provenance.verificationStatus;

  // Never allow lower-trust automated/web import to overwrite field_verified data
  if (
    existingFieldStatus === 'field_verified' &&
    VERIFICATION_TRUST_RANK[incomingFieldStatus] < VERIFICATION_TRUST_RANK.field_verified
  ) {
    return true;
  }

  // Never overwrite PO manual zone override
  if (
    field === 'zone' &&
    existing.zoneAssignment?.method === 'manual_override' &&
    incoming.zoneAssignment?.method !== 'manual_override'
  ) {
    return true;
  }

  return false;
}

/**
 * Pure import planner supporting add/update, stable ID preservation, duplicate detection,
 * zone auto-classification, manual-verified field protection, and conflict reporting.
 */
export function planRestaurantImport(input: {
  existingRestaurants: readonly Restaurant[];
  incomingRaw: readonly unknown[];
  diningZones: readonly DiningZone[];
}): ImportPlanSummary {
  const merged = input.existingRestaurants.map((r) => structuredClone(r));
  const plans: ImportRecordPlan[] = [];
  const seenIncomingKeys = new Set<string>();

  let addedCount = 0;
  let updatedCount = 0;
  let conflictCount = 0;
  let errorCount = 0;

  for (const raw of input.incomingRaw) {
    const parsed = RestaurantSchema.safeParse(raw);
    if (!parsed.success) {
      errorCount += 1;
      plans.push({
        incomingName:
          typeof raw === 'object' && raw !== null && 'name' in raw
            ? String((raw as { name: unknown }).name)
            : '(未知名稱)',
        matchedId: null,
        operation: 'error',
        diffs: [],
        conflicts: [],
        error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      continue;
    }

    const incoming = structuredClone(parsed.data);

    // Auto-classify zone when omitted/unclassified
    if (incoming.zone === 'unclassified' && input.diningZones.length > 0) {
      const classified = classifyRestaurantZone(
        { coordinates: incoming.coordinates, address: incoming.address },
        input.diningZones,
      );
      incoming.zone = classified.assignment.zoneId;
      incoming.zoneAssignment = classified.assignment;
    }

    // Intra-batch duplicate guard
    const batchKey = `${incoming.id}|${incoming.slug}|${normalizeName(incoming.name)}`;
    if (seenIncomingKeys.has(batchKey)) {
      plans.push({
        incomingName: incoming.name,
        matchedId: incoming.id,
        operation: 'skip_duplicate',
        diffs: [],
        conflicts: ['同一批匯入資料中重複出現相同店家，已略過'],
      });
      continue;
    }
    seenIncomingKeys.add(batchKey);

    // Match existing record by id -> slug -> normalized name + proximity (< 40m)
    const existingIdx = merged.findIndex(
      (item) =>
        item.id === incoming.id ||
        item.slug === incoming.slug ||
        (normalizeName(item.name) === normalizeName(incoming.name) &&
          distanceMeters(item.coordinates, incoming.coordinates) < 40),
    );

    if (existingIdx === -1) {
      merged.push(incoming);
      addedCount += 1;
      plans.push({
        incomingName: incoming.name,
        matchedId: incoming.id,
        operation: 'add',
        diffs: [],
        conflicts: [],
        resultingRecord: incoming,
      });
      continue;
    }

    // Update existing while preserving stable id & slug and protecting field_verified values
    const existing = merged[existingIdx]!;
    const nextRecord = structuredClone(existing);
    const diffs: ImportFieldDiff[] = [];
    const conflicts: string[] = [];

    for (const field of PROTECTED_COMPARABLE_FIELDS) {
      const oldVal = existing[field];
      const newVal = incoming[field];
      if (newVal === undefined || newVal === null) continue;
      if (JSON.stringify(oldVal) === JSON.stringify(newVal)) continue;

      if (isFieldProtected(existing, incoming, field)) {
        conflictCount += 1;
        const reason = `欄位 ${field} 已由人工實地查證保護，保留原值 (${String(oldVal)})，略過新值 (${String(newVal)})`;
        diffs.push({
          field,
          oldValue: oldVal,
          newValue: newVal,
          action: 'protected_skip',
          reason,
        });
        conflicts.push(reason);
      } else {
        (nextRecord as Record<string, unknown>)[field] = newVal;
        diffs.push({
          field,
          oldValue: oldVal,
          newValue: newVal,
          action: 'update',
        });
      }
    }

    // Merge contact phone if missing or not protected
    if (incoming.contact.phone && incoming.contact.phone !== existing.contact.phone) {
      if (isFieldProtected(existing, incoming, 'contact.phone')) {
        conflictCount += 1;
        const reason = `電話已實地查證保護，保留原值 (${existing.contact.phone ?? '無'})`;
        diffs.push({
          field: 'contact.phone',
          oldValue: existing.contact.phone ?? null,
          newValue: incoming.contact.phone,
          action: 'protected_skip',
          reason,
        });
        conflicts.push(reason);
      } else {
        nextRecord.contact = { ...nextRecord.contact, phone: incoming.contact.phone };
        diffs.push({
          field: 'contact.phone',
          oldValue: existing.contact.phone ?? null,
          newValue: incoming.contact.phone,
          action: 'update',
        });
      }
    }

    // Merge provenance sources without losing prior history
    const mergedSources = [...existing.provenance.sources];
    for (const src of incoming.provenance.sources) {
      if (!mergedSources.some((s) => s.label === src.label && s.url === src.url)) {
        mergedSources.push(src);
      }
    }
    nextRecord.provenance = {
      ...nextRecord.provenance,
      sources: mergedSources,
      fetchedAt: incoming.provenance.fetchedAt ?? existing.provenance.fetchedAt,
      conflictNotes: [...new Set([...existing.provenance.conflictNotes, ...conflicts])],
    };

    // Stable ID and slug are NEVER mutated on update
    nextRecord.id = existing.id;
    nextRecord.slug = existing.slug;

    merged[existingIdx] = nextRecord;
    updatedCount += 1;
    plans.push({
      incomingName: incoming.name,
      matchedId: existing.id,
      operation: 'update',
      diffs,
      conflicts,
      resultingRecord: nextRecord,
    });
  }

  return {
    records: plans,
    mergedRestaurants: merged,
    addedCount,
    updatedCount,
    conflictCount,
    errorCount,
  };
}
