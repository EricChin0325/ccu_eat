import crypto from 'node:crypto';
import type { Restaurant } from '../data/schema.ts';

export const EXCEL_SCHEMA_VERSION = '1.0.0';
export const EXCEL_CLEAR_TOKEN = '[CLEAR]';

export const EXCEL_SHEET_NAMES = {
  GUIDE: '00_使用說明',
  SUMMARY: '01_資料完整度總覽',
  RESTAURANTS: '02_餐廳總表',
  HOURS: '03_營業時間',
  MENU: '04_菜單與餐點',
  TAGS: '05_餐廳標籤',
  TAG_DICTIONARY: '06_標籤字典',
  TRANSPORT: '07_交通與便利性',
  PHOTOS: '08_照片與授權',
  SOURCES: '09_資料來源',
  CANDIDATES: '10_候選餐廳',
  CLOSED: '11_歇業與排除',
  FIELD_SURVEY: '12_待實地調查',
} as const;

export const ALL_EXCEL_SHEET_NAMES: readonly string[] = Object.values(EXCEL_SHEET_NAMES);

export interface CandidateRestaurantEntry {
  name: string;
  candidateZone: string;
  status: string;
  knownInfo?: {
    addressHint?: string | null;
    phone?: string | null;
    hoursHint?: string | null;
    orderingUrl?: string | null;
    sourceHint?: string | null;
  };
  reasonNotPublished?: string | null;
}

export interface ExcludedClosedEntry {
  name: string;
  addressHint?: string | null;
  checkedAt?: string | null;
  reason: string;
}

export interface PendingCandidatesFile {
  metadata: {
    purpose: string;
    updatedAt: string;
    secondRoundNote?: string;
  };
  candidates: CandidateRestaurantEntry[];
  excludedClosed: ExcludedClosedEntry[];
}

export type CellAction = { kind: 'blank' } | { kind: 'clear' } | { kind: 'value'; value: string };

/**
 * Deterministic SHA-256 hash over production restaurants + pending/excluded candidates
 * so Excel imports can detect concurrent JSON updates before overwriting data.
 */
export function computeDatasetHash(
  restaurants: readonly Restaurant[],
  candidatesFile: PendingCandidatesFile,
): string {
  const payload = JSON.stringify({
    restaurants,
    candidates: candidatesFile.candidates,
    excludedClosed: candidatesFile.excludedClosed,
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

/**
 * Normalizes any ExcelJS cell value (primitive, richText, hyperlink, formula result, Date)
 * into a trimmed string without throwing.
 */
export function extractExcelCellText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw).trim();
  if (raw instanceof Date) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) =>
          typeof part === 'object' && part !== null && 'text' in part
            ? String((part as { text: unknown }).text ?? '')
            : '',
        )
        .join('')
        .trim();
    }
    if ('hyperlink' in obj && typeof obj.hyperlink === 'string') {
      return (
        typeof obj.text === 'string' && obj.text.startsWith('http') ? obj.text : obj.hyperlink
      ).trim();
    }
    if ('result' in obj) {
      return extractExcelCellText(obj.result);
    }
    if ('text' in obj && typeof obj.text === 'string') {
      return obj.text.trim();
    }
  }
  return String(raw).trim();
}

/**
 * Implements strict 3-way Excel edit semantics:
 * - blank cell -> no-op (never silently erases existing data)
 * - `[CLEAR]` (case-insensitive) -> explicit clear to null / empty
 * - any non-empty string -> update value
 */
export function parseExcelCellAction(raw: unknown): CellAction {
  const text = extractExcelCellText(raw);
  if (text.length === 0) return { kind: 'blank' };
  if (text.toUpperCase() === EXCEL_CLEAR_TOKEN) return { kind: 'clear' };
  return { kind: 'value', value: text };
}

export function parseExcelBoolean(raw: string): boolean | null {
  const norm = raw.trim().toUpperCase();
  if (['Y', 'YES', 'TRUE', '1', '是'].includes(norm)) return true;
  if (['N', 'NO', 'FALSE', '0', '否'].includes(norm)) return false;
  return null;
}

export function formatExcelBoolean(val: boolean | null | undefined): string {
  if (val === true) return 'Y';
  if (val === false) return 'N';
  return '';
}

export function splitPipeList(text: string): string[] {
  return text
    .split(/[|｜\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function slugifyRestaurantName(name: string, fallbackPrefix = 'ccu-store'): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (ascii.length >= 3) return ascii;
  const hash = crypto.createHash('sha1').update(name).digest('hex').slice(0, 6);
  return `${fallbackPrefix}-${hash}`;
}

export const WEEKDAY_LABELS: Record<string, string> = {
  '0': '週日',
  '1': '週一',
  '2': '週二',
  '3': '週三',
  '4': '週四',
  '5': '週五',
  '6': '週六',
};

export const TRANSPORT_MODE_LABELS: Record<'walk' | 'ebike' | 'scooter', string> = {
  walk: '步行',
  ebike: '電動腳踏車',
  scooter: '機車',
};
