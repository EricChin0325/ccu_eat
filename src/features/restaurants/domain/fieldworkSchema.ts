import {
  CAMPUS_ZONE_LABELS,
  OPERATING_STATUS_LABELS,
  PRICE_SOURCE_LABELS,
  PUBLIC_PRICE_SOURCE_TYPES,
  type CampusZone,
  type OperatingStatus,
  type PriceSourceType,
} from '../data/schema.ts';
import {
  EXCEL_CLEAR_TOKEN,
  EXCEL_SCHEMA_VERSION,
  extractExcelCellText,
  type CellAction,
} from './excelSchema.ts';

export const FIELDWORK_FORMAT_VERSION = '1.0.0';
export const FIELDWORK_ENGINEERING_SCHEMA_VERSION = EXCEL_SCHEMA_VERSION;
export const FIELDWORK_DEMO_ROW_MARKER = '【填寫示範－系統自動略過】';
export const FIELDWORK_CLEAR_TOKEN_ZH = '[清除]';

export const FIELDWORK_SHEET_NAMES = {
  GUIDE: '00_使用說明',
  RESTAURANTS: '01_餐廳總表',
  FEATURES: '02_餐廳特色',
  TAG_MANAGEMENT: '03_標籤管理',
  MENU_PHOTOS: '04_菜單與照片',
  PROGRESS: '05_調查進度',
} as const;

export const ALL_FIELDWORK_SHEET_NAMES: readonly string[] = Object.values(FIELDWORK_SHEET_NAMES);

export const FIELDWORK_ZONE_OPTIONS = [
  '大吃',
  '中吃',
  '小吃',
  '校內',
  '神農路周邊',
  '大學路周邊',
  '延伸校園生活圈',
  '待確認生活圈',
] as const;

export const FIELDWORK_OPERATING_STATUS_OPTIONS = [
  '正常營運',
  '暫停營業',
  '已歇業',
  '營業狀態待查證',
] as const;

export const FIELDWORK_PRICE_SOURCE_OPTIONS = [
  '實地拍攝店內菜單',
  '店家直接提供',
  '官方門市菜單',
  '官方自取同價菜單',
  '近期公開店內參考',
  '已查證店內實價',
] as const;

export const FIELDWORK_PROMOTE_OPTIONS = ['否', '是（待PO審核）'] as const;

export const FIELDWORK_TAG_MATRIX_OPTIONS = ['有', '無', '待確認', '不適用'] as const;
export type FieldworkTagMatrixValue = (typeof FIELDWORK_TAG_MATRIX_OPTIONS)[number];

export const FIELDWORK_TAG_ACTION_OPTIONS = [
  '保留',
  '修改',
  '新增提案',
  '合併提案',
  '停用提案',
] as const;
export type FieldworkTagAction = (typeof FIELDWORK_TAG_ACTION_OPTIONS)[number];

export const FIELDWORK_PHOTO_TYPE_OPTIONS = ['店面', '店內環境', '菜單', '餐點', '其他'] as const;
export type FieldworkPhotoTypeZh = (typeof FIELDWORK_PHOTO_TYPE_OPTIONS)[number];

export const FIELDWORK_PHOTO_LICENSE_OPTIONS = [
  '團隊實拍（可用）',
  '店家授權（可用）',
  '創用CC授權（可用）',
  '待確認授權（暫不可公開）',
  '未授權（禁止公開）',
] as const;

export const FIELDWORK_AI_OCR_NEEDED_OPTIONS = ['是', '否'] as const;

export const FIELDWORK_OCR_REVIEW_STATUS_OPTIONS = [
  '待辨識',
  'AI已辨識待人工複核',
  '人工已複核確認',
  '不需辨識',
  '照片無法辨認',
] as const;

export const FIELDWORK_SURVEY_STEP_OPTIONS = [
  '待調查',
  '進行中',
  '待複核',
  '已完成',
  '不適用',
] as const;

export const FIELDWORK_OVERALL_STATUS_OPTIONS = [
  '待指派',
  '調查中',
  '已完成待審核',
  '已複核',
] as const;

export const FIELDWORK_PRIORITY_OPTIONS = ['高', '中', '低'] as const;

export const FIELDWORK_PHOTO_FILENAME_RE =
  /^[^/\\]+_(店面|店內環境|菜單|餐點|其他)_\d{8}_\d{2,3}\.(jpg|jpeg|png|webp|heic)$/i;

/**
 * Maps Traditional Chinese zone label -> internal CampusZone enum (strictly deterministic).
 */
export function zhZoneToEnum(raw: string): CampusZone | null {
  const text = raw.trim();
  if (!text) return null;
  for (const [zoneKey, label] of Object.entries(CAMPUS_ZONE_LABELS)) {
    if (text === label || text === zoneKey) return zoneKey as CampusZone;
  }
  if (text.includes('大吃')) return 'dachi';
  if (text.includes('中吃')) return 'zhongchi';
  if (text.includes('小吃')) return 'xiaochi';
  if (text.includes('校內')) return 'on_campus';
  if (text.includes('待確認')) return 'unclassified';
  return null;
}

export function enumZoneToZh(zone: string | null | undefined): string {
  if (!zone) return '待確認生活圈';
  const cleaned = zone.replace(/_boundary_review$/, '');
  return (CAMPUS_ZONE_LABELS as Record<string, string>)[cleaned] ?? '待確認生活圈';
}

export function zhOperatingStatusToEnum(raw: string): OperatingStatus | null {
  const text = raw.trim();
  if (!text) return null;
  for (const [k, label] of Object.entries(OPERATING_STATUS_LABELS)) {
    if (text === label || text === k) return k as OperatingStatus;
  }
  if (text === '待確認' || text === '未知') return 'unverified';
  if (text === '營業中' || text === '營業') return 'open';
  return null;
}

export function enumOperatingStatusToZh(status: string | null | undefined): string {
  if (!status) return OPERATING_STATUS_LABELS.unverified;
  return (
    (OPERATING_STATUS_LABELS as Record<string, string>)[status] ??
    OPERATING_STATUS_LABELS.unverified
  );
}

/**
 * Maps Traditional Chinese price basis -> PriceSourceType.
 * Explicitly identifies prohibited delivery/AI/unverified sources so converter can block them with clear feedback.
 */
export function zhPriceSourceToEnum(raw: string): {
  source: PriceSourceType | null;
  prohibited: boolean;
  reason?: string;
} {
  const text = raw.trim();
  if (!text) return { source: null, prohibited: false };

  // Block delivery platforms, AI estimates, and outdated menus explicitly
  if (/外送|uber\s*eats|foodpanda|熊貓|delivery_reference/i.test(text)) {
    return {
      source: 'delivery_reference',
      prohibited: true,
      reason: `禁止使用外送平台來源（「${text}」）作為公開店內價格依據，請改採實地菜單照片或店家直接確認`,
    };
  }
  if (/ai|推估|猜測|估計|估算|estimated|online_unverified|outdated|過期|舊菜單/i.test(text)) {
    return {
      source: 'ai_estimated',
      prohibited: true,
      reason: `禁止使用未核對、過期或推估來源（「${text}」）作為店內價格依據`,
    };
  }

  for (const allowed of PUBLIC_PRICE_SOURCE_TYPES) {
    if (text === PRICE_SOURCE_LABELS[allowed] || text === allowed) {
      return { source: allowed, prohibited: false };
    }
  }
  return {
    source: null,
    prohibited: false,
    reason: `無法辨識的價格評估依據「${text}」，請從下拉選單選擇合法的店內實價來源`,
  };
}

export function enumPriceSourceToZh(source: string | null | undefined): string {
  if (!source) return '';
  return (PRICE_SOURCE_LABELS as Record<string, string>)[source] ?? '';
}

export function zhPhotoTypeToEnum(
  raw: string,
): 'storefront' | 'interior' | 'menu' | 'food' | 'other' | null {
  const t = raw.trim();
  if (t === '店面' || t === 'storefront') return 'storefront';
  if (t === '店內環境' || t === 'interior') return 'interior';
  if (t === '菜單' || t === 'menu') return 'menu';
  if (t === '餐點' || t === 'food') return 'food';
  if (t === '其他' || t === 'other') return 'other';
  return null;
}

export function zhPhotoLicenseToEnum(
  raw: string,
):
  | 'self_captured'
  | 'official_authorized'
  | 'cc_licensed'
  | 'pending_review'
  | 'unauthorized'
  | null {
  const t = raw.trim();
  if (!t) return null;
  if (t.startsWith('團隊實拍') || t === 'self_captured') return 'self_captured';
  if (t.startsWith('店家授權') || t === 'official_authorized') return 'official_authorized';
  if (t.startsWith('創用CC') || t === 'cc_licensed') return 'cc_licensed';
  if (t.startsWith('待確認') || t === 'pending_review') return 'pending_review';
  if (t.startsWith('未授權') || t === 'unauthorized') return 'unauthorized';
  return null;
}

/**
 * Three-way cell parser for fieldwork workbook supporting both `[清除]` and `[CLEAR]`.
 * Blank cell ALWAYS means no-op (preserve original value).
 */
export function parseFieldworkCellAction(raw: unknown): CellAction {
  const text = extractExcelCellText(raw);
  if (!text) return { kind: 'blank' };
  const upper = text.toUpperCase();
  if (upper === EXCEL_CLEAR_TOKEN || text === FIELDWORK_CLEAR_TOKEN_ZH) {
    return { kind: 'clear' };
  }
  return { kind: 'value', value: text };
}

/**
 * Strips group prefix or system hint from fieldwork headers so column lookup stays resilient.
 */
export function normalizeFieldworkHeader(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}
