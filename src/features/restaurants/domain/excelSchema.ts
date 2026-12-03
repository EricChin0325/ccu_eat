import crypto from 'node:crypto';
import type { MenuItem, Restaurant, SpecialDateHours, TimeSlot } from '../data/schema.ts';

export const EXCEL_SCHEMA_VERSION = '2.4.0';
export const SUPPORTED_EXCEL_SCHEMA_VERSIONS: readonly string[] = [
  '2.1.0',
  '2.2.0',
  '2.3.0',
  '2.4.0',
];
export const EXCEL_CLEAR_TOKEN = '[CLEAR]';
export const EXCEL_HELP_ROW_MARKER = '[欄位說明]';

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
  INTERNAL_PRICE_RESEARCH: '13_內部研究價格參考',
  EXAMPLES: '14_填寫範例',
} as const;

export const ALL_EXCEL_SHEET_NAMES: readonly string[] = Object.values(EXCEL_SHEET_NAMES);

export interface CandidateRestaurantEntry {
  /** Stable immutable candidate identifier (v2.2.0+; optional when reading legacy v2.1.0 files). */
  candidateId?: string;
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
  coordinates?: {
    lng: number;
    lat: number;
  } | null;
  confirmedZone?: string | null;
  verifiedAt?: string | null;
  reviewStatus?: string | null;
  promoteRequest?: string | null;
  reviewNotes?: string | null;
  reasonNotPublished?: string | null;
  /** Optional fieldwork draft observations (tags/cuisines collected for candidate before PO promotion). */
  fieldworkDraftTags?: {
    cuisines?: string[];
    subcategories?: string[];
    features?: string[];
    vacationNote?: string | null;
    note?: string | null;
  };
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

export interface InternalPriceResearchRecord {
  targetType: 'published_restaurant' | 'candidate_restaurant';
  restaurantId: string | null;
  restaurantName: string;
  zone: string;
  researchCategory: string;
  movedAt: string;
  reasonExcludedFromPublic: string;
  originalMinItemPrice: number | null;
  originalMealRange: {
    min: number;
    max: number;
    priceSource: string;
    basis: string | null;
    updatedAt: string | null;
  } | null;
  originalPriceNote: string | null;
  movedMenuItems: Array<{
    itemId: string;
    name: string;
    category: string;
    originalPrice: number;
    originalSource: string | null;
    lastVerifiedAt: string | null;
    originalOptions?: Array<{
      name: string;
      optionType?: 'spec' | 'addon';
      absolutePrice?: number | null;
      priceDelta?: number | null;
    }>;
  }>;
}

export interface InternalPriceResearchFile {
  description: string;
  policyVersion: string;
  updatedAt: string;
  records: InternalPriceResearchRecord[];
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
 * Extracts canonical system key from a bilingual header like "店內消費下限 (priceMin)" -> "priceMin".
 * Falls back cleanly to legacy "priceMin（中文）" or raw key formats.
 */
export function normalizeExcelHeaderKey(raw: string): string {
  const asciiParen = raw.match(/\(([a-zA-Z0-9_]+)\)\s*$/);
  if (asciiParen?.[1]) return asciiParen[1].trim();
  return raw
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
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

/**
 * Formats menu item spec options ("小碗:70 | 大碗:90") and addon options ("加起司:+15 | 加蛋:+15").
 */
export function formatSpecOptions(options: readonly MenuItem['options'][number][]): string {
  return options
    .filter((o) => o.optionType === 'spec')
    .map((o) => (typeof o.absolutePrice === 'number' ? `${o.name}:${o.absolutePrice}` : o.name))
    .join(' | ');
}

export function formatAddonOptions(options: readonly MenuItem['options'][number][]): string {
  return options
    .filter((o) => o.optionType !== 'spec')
    .map((o) => {
      if (typeof o.priceDelta === 'number') {
        return `${o.name}:${o.priceDelta >= 0 ? `+${o.priceDelta}` : o.priceDelta}`;
      }
      return o.name;
    })
    .join(' | ');
}

export function parseSpecOptions(text: string): { options: MenuItem['options']; error?: string } {
  const parts = splitPipeList(text);
  const options: MenuItem['options'] = [];
  for (const part of parts) {
    const colonIdx = part.search(/[:：]/);
    if (colonIdx === -1) {
      options.push({ name: part, optionType: 'spec', absolutePrice: null, priceDelta: null });
      continue;
    }
    const name = part.slice(0, colonIdx).trim();
    const priceRaw = part
      .slice(colonIdx + 1)
      .trim()
      .replace(/^\$/, '');
    const priceNum = Number(priceRaw);
    if (!name || !Number.isInteger(priceNum) || priceNum <= 0) {
      return {
        options: [],
        error: `規格選項「${part}」格式錯誤，請使用「規格名:正整數價格」（例：大碗:90）`,
      };
    }
    options.push({ name, optionType: 'spec', absolutePrice: priceNum, priceDelta: null });
  }
  return { options };
}

export function parseAddonOptions(text: string): { options: MenuItem['options']; error?: string } {
  const parts = splitPipeList(text);
  const options: MenuItem['options'] = [];
  for (const part of parts) {
    const colonIdx = part.search(/[:：]/);
    if (colonIdx === -1) {
      options.push({ name: part, optionType: 'addon', absolutePrice: null, priceDelta: null });
      continue;
    }
    const name = part.slice(0, colonIdx).trim();
    const deltaRaw = part
      .slice(colonIdx + 1)
      .trim()
      .replace(/^\$/, '');
    const deltaNum = Number(deltaRaw);
    if (!name || !Number.isInteger(deltaNum)) {
      return {
        options: [],
        error: `加購選項「${part}」格式錯誤，請使用「加購名:+整數」（例：加起司:+15）`,
      };
    }
    options.push({ name, optionType: 'addon', absolutePrice: null, priceDelta: deltaNum });
  }
  return { options };
}

/**
 * Formats/parses extra daily opening slots beyond 3 slots ("14:00-16:00 | 21:00-23:30").
 */
const TIME_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;

export function formatExtraTimeSlots(slots: readonly TimeSlot[]): string {
  return slots.map((s) => `${s.open}-${s.close}`).join(' | ');
}

export function parseExtraTimeSlots(text: string): { slots: TimeSlot[]; error?: string } {
  const parts = splitPipeList(text);
  const slots: TimeSlot[] = [];
  for (const part of parts) {
    const match = part.match(/^(\d{2}:\d{2})\s*[-–~]\s*(\d{2}:\d{2})$/);
    if (!match?.[1] || !match[2]) {
      return {
        slots: [],
        error: `額外營業時段「${part}」格式錯誤，請使用 HH:MM-HH:MM（例：14:00-16:00）`,
      };
    }
    const open = match[1];
    const close = match[2];
    if (!TIME_HHMM_RE.test(open) || !TIME_HHMM_RE.test(close) || open === close) {
      return { slots: [], error: `額外營業時段「${part}」時間無效或起迄相同` };
    }
    slots.push({ open, close });
  }
  return { slots };
}

/**
 * Formats/parses special date hours in human-readable semicolon-separated form:
 * "2026-12-25=聖誕節=公休 ; 2026-12-31=跨年=18:00-23:30"
 */
export function formatSpecialDates(dates: readonly SpecialDateHours[]): string {
  return dates
    .map((d) => {
      const slotText = d.isClosed ? '公休' : d.slots.map((s) => `${s.open}-${s.close}`).join(',');
      return `${d.date}=${d.label}=${slotText}`;
    })
    .join(' ; ');
}

export function parseSpecialDates(text: string): { dates: SpecialDateHours[]; error?: string } {
  const entries = text
    .split(/[;；\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const dates: SpecialDateHours[] = [];
  for (const entry of entries) {
    const parts = entry.split('=').map((p) => p.trim());
    if (parts.length < 3) {
      return {
        dates: [],
        error: `特殊日期「${entry}」格式錯誤，請使用「YYYY-MM-DD=說明=公休 或 HH:MM-HH:MM」`,
      };
    }
    const [date, label, statusOrSlots] = parts as [string, string, string];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !label) {
      return { dates: [], error: `特殊日期「${entry}」日期須為 YYYY-MM-DD 且不可缺少說明` };
    }
    if (statusOrSlots === '公休' || statusOrSlots.toUpperCase() === 'CLOSED') {
      dates.push({ date, label, isClosed: true, slots: [] });
    } else {
      const slotTokens = statusOrSlots
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedSlots: TimeSlot[] = [];
      for (const tok of slotTokens) {
        const res = parseExtraTimeSlots(tok);
        if (res.error) return { dates: [], error: `特殊日期「${entry}」：${res.error}` };
        parsedSlots.push(...res.slots);
      }
      dates.push({ date, label, isClosed: false, slots: parsedSlots });
    }
  }
  return { dates };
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

/**
 * Generates a deterministic, ASCII-safe stable `candidateId` from candidate zone + name.
 * Never depends on row position so multi-user Excel edits & renames keep stable identity.
 */
export function generateCandidateId(name: string, zone = 'unclassified'): string {
  const cleanZone =
    zone
      .toLowerCase()
      .replace(/_boundary_review$/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'unclassified';
  const hash = crypto.createHash('sha1').update(name.trim()).digest('hex').slice(0, 8);
  return `cand-${cleanZone}-${hash}`;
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
