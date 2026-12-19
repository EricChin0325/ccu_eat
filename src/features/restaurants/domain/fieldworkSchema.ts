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
  CUISINE_SUBCATEGORY_DICTIONARY,
  DEFERRED_CUISINE_SUBCATEGORIES,
  OFFICIAL_CUISINE_SUBCATEGORIES,
  type CuisineSubcategoryId,
} from '../data/cuisineTaxonomy.ts';
import {
  CUISINE_TAG_DICTIONARY,
  type ControlledTagCategory,
  type CuisineTagId,
  type TagDictionaryMetadataEntry,
} from '../data/tagDictionary.ts';
import {
  EXCEL_CLEAR_TOKEN,
  EXCEL_SCHEMA_VERSION,
  extractExcelCellText,
  type CellAction,
} from './excelSchema.ts';

export const FIELDWORK_FORMAT_VERSION = '1.2.0';
export const SUPPORTED_FIELDWORK_FORMAT_VERSIONS: readonly string[] = ['1.0.0', '1.1.0', '1.2.0'];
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
  '團隊整理參考價',
  '已查證店內實價',
] as const;

export const FIELDWORK_PROMOTE_OPTIONS = ['否', '是（待PO審核）'] as const;

export const FIELDWORK_TAG_MATRIX_OPTIONS = ['有', '無', '待確認', '不適用'] as const;
export type FieldworkTagMatrixValue = (typeof FIELDWORK_TAG_MATRIX_OPTIONS)[number];

export const FIELDWORK_CUISINE_CONFIRM_STATUS_OPTIONS = [
  '未確認（僅AI建議）',
  '公開網路資料查證（待實地確認）',
  '已人工確認',
  '待實地確認',
  '有爭議待審',
] as const;
export type FieldworkCuisineConfirmStatus =
  (typeof FIELDWORK_CUISINE_CONFIRM_STATUS_OPTIONS)[number];

export const FIELDWORK_TAG_ACTION_OPTIONS = [
  '保留',
  '修改',
  '新增提案',
  '合併提案',
  '停用提案',
] as const;
export type FieldworkTagAction = (typeof FIELDWORK_TAG_ACTION_OPTIONS)[number];

export const FIELDWORK_PO_DECISION_OPTIONS = [
  '待審核',
  '核准啟用',
  '核准並合併至既有ID',
  '暫緩保留提案',
  '駁回封存',
] as const;
export type FieldworkPoDecision = (typeof FIELDWORK_PO_DECISION_OPTIONS)[number];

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
 * Clean human-friendly Traditional Chinese display labels for official `CuisineTagId`s
 * used in `02_餐廳特色` multi-value editing column.
 */
export const FIELDWORK_CUISINE_DISPLAY_LABELS: Record<CuisineTagId, string> = {
  rice: '飯類',
  noodles: '麵類',
  stir_fry: '熱炒／合菜',
  breakfast: '早餐／早午餐',
  hotpot: '鍋物',
  fried_food: '炸物',
  exotic: '異國料理',
  beverages: '飲料',
  dessert: '甜點',
  cafe: '咖啡廳',
  taiwanese_snacks: '台式小吃',
  healthy: '健康餐／輕食',
};

const CUISINE_ZH_LOOKUP = new Map<string, CuisineTagId>([
  // Official canonical & friendly Chinese labels
  ['飯類', 'rice'],
  ['飯食／便當', 'rice'],
  ['飯食/便當', 'rice'],
  ['飯食', 'rice'],
  ['便當', 'rice'],
  ['rice', 'rice'],
  ['麵類', 'noodles'],
  ['麵食', 'noodles'],
  ['noodles', 'noodles'],
  ['熱炒／合菜', 'stir_fry'],
  ['熱炒/合菜', 'stir_fry'],
  ['熱炒', 'stir_fry'],
  ['快炒', 'stir_fry'],
  ['stir_fry', 'stir_fry'],
  ['早餐／早午餐', 'breakfast'],
  ['早餐/早午餐', 'breakfast'],
  ['早午餐／早餐', 'breakfast'],
  ['早午餐/早餐', 'breakfast'],
  ['早餐', 'breakfast'],
  ['早午餐', 'breakfast'],
  ['breakfast', 'breakfast'],
  ['鍋物', 'hotpot'],
  ['火鍋', 'hotpot'],
  ['小火鍋', 'hotpot'],
  ['hotpot', 'hotpot'],
  ['炸物', 'fried_food'],
  ['炸物／鹹酥雞', 'fried_food'],
  ['炸物/鹹酥雞', 'fried_food'],
  ['鹹酥雞', 'fried_food'],
  ['鹽酥雞', 'fried_food'],
  ['fried_food', 'fried_food'],
  ['異國料理', 'exotic'],
  ['異國', 'exotic'],
  ['exotic', 'exotic'],
  ['飲料', 'beverages'],
  ['手搖飲／飲品', 'beverages'],
  ['手搖飲/飲品', 'beverages'],
  ['手搖飲', 'beverages'],
  ['飲品', 'beverages'],
  ['beverages', 'beverages'],
  ['甜點', 'dessert'],
  ['甜點／點心', 'dessert'],
  ['甜點/點心', 'dessert'],
  ['dessert', 'dessert'],
  ['咖啡廳', 'cafe'],
  ['咖啡館', 'cafe'],
  ['咖啡', 'cafe'],
  ['cafe', 'cafe'],
  ['台式小吃', 'taiwanese_snacks'],
  ['台式小吃／餃類', 'taiwanese_snacks'],
  ['台式小吃/餃類', 'taiwanese_snacks'],
  ['小吃', 'taiwanese_snacks'],
  ['taiwanese_snacks', 'taiwanese_snacks'],
  ['健康餐／輕食', 'healthy'],
  ['健康餐/輕食', 'healthy'],
  ['健康餐盒／輕食', 'healthy'],
  ['健康餐盒/輕食', 'healthy'],
  ['健康餐盒', 'healthy'],
  ['輕食', 'healthy'],
  ['healthy', 'healthy'],
]);

export function formatOfficialCuisinesZh(cuisines: readonly CuisineTagId[]): string {
  return cuisines
    .map((id) => FIELDWORK_CUISINE_DISPLAY_LABELS[id] ?? CUISINE_TAG_DICTIONARY[id] ?? id)
    .join('、');
}

/**
 * Parses a multi-value Traditional Chinese cuisine parent cell (e.g. "飯類、麵類" or "異國料理 | 健康餐／輕食")
 * into deterministic official `CuisineTagId[]`, reporting any unrecognized tokens cleanly.
 */
export function parseZhCuisineParents(raw: string): {
  ids: CuisineTagId[];
  unknownTokens: string[];
  notes: string[];
} {
  const tokens = raw
    .split(/[、,，|｜\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const ids: CuisineTagId[] = [];
  const unknownTokens: string[] = [];
  const notes: string[] = [];

  for (const tok of tokens) {
    if (tok === '咖啡與甜點' || tok === '咖啡/甜點' || tok === '咖啡／甜點') {
      // Friendly composite parent from proposal: preserve deterministic note & default to cafe unless specified
      notes.push(
        '「咖啡與甜點」對應既有正式 ID `cafe` 或 `dessert`，請於細分類或大類明確填「咖啡廳」或「甜點」',
      );
      if (!ids.includes('cafe')) ids.push('cafe');
      continue;
    }
    const matched = CUISINE_ZH_LOOKUP.get(tok) ?? CUISINE_ZH_LOOKUP.get(tok.toLowerCase());
    if (matched) {
      if (!ids.includes(matched)) ids.push(matched);
    } else {
      unknownTokens.push(tok);
    }
  }

  return { ids, unknownTokens, notes };
}

const SUBCAT_ZH_LOOKUP = new Map<string, CuisineSubcategoryId>();
for (const sub of OFFICIAL_CUISINE_SUBCATEGORIES) {
  SUBCAT_ZH_LOOKUP.set(sub.id, sub.id);
  SUBCAT_ZH_LOOKUP.set(sub.id.toLowerCase(), sub.id);
  SUBCAT_ZH_LOOKUP.set(sub.label, sub.id);
  SUBCAT_ZH_LOOKUP.set(sub.label.replace(/／/g, '/'), sub.id);
  for (const syn of sub.synonyms) {
    SUBCAT_ZH_LOOKUP.set(syn, sub.id);
    SUBCAT_ZH_LOOKUP.set(syn.toLowerCase(), sub.id);
  }
}

const DEFERRED_SUBCAT_LOOKUP = new Map<string, string>();
for (const def of DEFERRED_CUISINE_SUBCATEGORIES) {
  DEFERRED_SUBCAT_LOOKUP.set(def.proposedId.toLowerCase(), def.label);
  DEFERRED_SUBCAT_LOOKUP.set(def.label, def.label);
  for (const syn of def.synonyms) {
    DEFERRED_SUBCAT_LOOKUP.set(syn, def.label);
    DEFERRED_SUBCAT_LOOKUP.set(syn.toLowerCase(), def.label);
  }
}

export function formatOfficialSubcategoriesZh(ids: readonly CuisineSubcategoryId[]): string {
  return ids.map((id) => CUISINE_SUBCATEGORY_DICTIONARY[id] ?? id).join('、');
}

/**
 * Parses a multi-value Traditional Chinese cuisine subcategory cell into the 15 PO-approved
 * `CuisineSubcategoryId`s. Strictly separates deferred subcategories (e.g. `便當`) so the
 * converter can block them from direct activation!
 */
export function parseZhCuisineSubcategories(raw: string): {
  ids: CuisineSubcategoryId[];
  deferredTokens: string[];
  unknownTokens: string[];
} {
  const tokens = raw
    .split(/[、,，|｜\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const ids: CuisineSubcategoryId[] = [];
  const deferredTokens: string[] = [];
  const unknownTokens: string[] = [];

  for (const tok of tokens) {
    const matched = SUBCAT_ZH_LOOKUP.get(tok) ?? SUBCAT_ZH_LOOKUP.get(tok.toLowerCase());
    if (matched) {
      if (!ids.includes(matched)) ids.push(matched);
      continue;
    }
    const deferred =
      DEFERRED_SUBCAT_LOOKUP.get(tok) ?? DEFERRED_SUBCAT_LOOKUP.get(tok.toLowerCase());
    if (deferred) {
      if (!deferredTokens.includes(tok)) deferredTokens.push(tok);
      continue;
    }
    unknownTokens.push(tok);
  }

  return { ids, deferredTokens, unknownTokens };
}

/**
 * Returns the streamlined v1.1.0 column header for each of the 10 core non-cuisine feature tags.
 */
export function getCoreFeatureHeaderLabel(tag: TagDictionaryMetadataEntry): string {
  const displayName =
    tag.category === 'occasion' && tag.tagId === 'group_dining' ? '適合多人聚餐' : tag.label;
  if (tag.publicFacet === 'student_need') return `[學生需求] ${displayName}`;
  if (tag.publicFacet === 'dining_time') return `[用餐時段] ${displayName}`;
  return `[特殊需求] ${displayName}`;
}

export function getTagMatrixColKey(cat: ControlledTagCategory, tagId: string): string {
  return `tag_${cat}_${tagId}`;
}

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

export function normalizeFieldworkHeader(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}
