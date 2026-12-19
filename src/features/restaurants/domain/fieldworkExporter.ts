import ExcelJS from 'exceljs';
import {
  DEFERRED_CUISINE_SUBCATEGORIES,
  OFFICIAL_CUISINE_PARENTS,
  OFFICIAL_CUISINE_SUBCATEGORIES,
  type CuisineSubcategoryId,
} from '../data/cuisineTaxonomy.ts';
import type { Restaurant } from '../data/schema.ts';
import {
  CORE_NON_CUISINE_TAGS,
  LEGACY_NON_CORE_TAGS,
  OFFICIAL_CUISINE_SUBCATEGORY_TAGS,
  OFFICIAL_CUISINE_TAGS,
  TAG_DICTIONARY_METADATA,
  type ControlledTagCategory,
  type CuisineTagId,
} from '../data/tagDictionary.ts';
import {
  evaluateCandidateCompleteness,
  evaluateProductionCompleteness,
  getCuisineSuggestionForTarget,
} from './cuisineTaxonomyProposal.ts';
import {
  computeDatasetHash,
  EXCEL_HELP_ROW_MARKER,
  generateCandidateId,
  type CandidateRestaurantEntry,
  type PendingCandidatesFile,
} from './excelSchema.ts';
import {
  FIELDWORK_AI_OCR_NEEDED_OPTIONS,
  FIELDWORK_CLEAR_TOKEN_ZH,
  FIELDWORK_CUISINE_CONFIRM_STATUS_OPTIONS,
  FIELDWORK_DEMO_ROW_MARKER,
  FIELDWORK_ENGINEERING_SCHEMA_VERSION,
  FIELDWORK_FORMAT_VERSION,
  FIELDWORK_OCR_REVIEW_STATUS_OPTIONS,
  FIELDWORK_OPERATING_STATUS_OPTIONS,
  FIELDWORK_OVERALL_STATUS_OPTIONS,
  FIELDWORK_PHOTO_LICENSE_OPTIONS,
  FIELDWORK_PHOTO_TYPE_OPTIONS,
  FIELDWORK_PO_DECISION_OPTIONS,
  FIELDWORK_PRICE_SOURCE_OPTIONS,
  FIELDWORK_PRIORITY_OPTIONS,
  FIELDWORK_PROMOTE_OPTIONS,
  FIELDWORK_SHEET_NAMES,
  FIELDWORK_SURVEY_STEP_OPTIONS,
  FIELDWORK_TAG_ACTION_OPTIONS,
  FIELDWORK_TAG_MATRIX_OPTIONS,
  FIELDWORK_ZONE_OPTIONS,
  enumOperatingStatusToZh,
  enumPriceSourceToZh,
  enumZoneToZh,
  formatOfficialCuisinesZh,
  formatOfficialSubcategoriesZh,
  getCoreFeatureHeaderLabel,
  getTagMatrixColKey,
} from './fieldworkSchema.ts';
import { getPublicMealRange } from './pricePolicy.ts';
import {
  ARCHIVED_NON_APPROVED_PROPOSALS,
  DYNAMIC_SYSTEM_ATTRIBUTES,
  FIELDWORK_TAG_GROUPS,
} from './tagProposals.ts';

export { getTagMatrixColKey };

export interface BuildFieldworkWorkbookInput {
  restaurants: readonly Restaurant[];
  candidatesFile: PendingCandidatesFile;
  gitCommit?: string;
  exportedAt?: string;
}

export interface BuildFieldworkWorkbookResult {
  workbook: ExcelJS.Workbook;
  dataHash: string;
  sheetNames: string[];
  stats: {
    productionCount: number;
    candidateCount: number;
    totalRestaurants: number;
    officialTagCount: number;
    coreNonCuisineTagCount: number;
    approvedSubcategoryCount: number;
    deferredSubcategoryCount: number;
    archivedDecisionCount: number;
    highPrioritySurveyCount: number;
  };
}

interface FieldworkColumnDef {
  header: string;
  key: string;
  width: number;
  help: string;
  readOnly?: boolean;
  /** When true, column is read-only on existing data rows but unlocked on blank extra rows (for adding new stores!). */
  editableOnBlankRows?: boolean;
  hiddenTech?: boolean;
  headerBg?: string;
}

const FONT_HEADER: Partial<ExcelJS.Font> = {
  name: 'Noto Sans TC',
  size: 10,
  bold: true,
  color: { argb: 'FFFFFFFF' },
};

const FONT_HELP: Partial<ExcelJS.Font> = {
  name: 'Noto Sans TC',
  size: 9,
  italic: true,
  color: { argb: 'FF475569' },
};

const FONT_BODY: Partial<ExcelJS.Font> = {
  name: 'Noto Sans TC',
  size: 10,
  color: { argb: 'FF111827' },
};

const FONT_ARCHIVED: Partial<ExcelJS.Font> = {
  name: 'Noto Sans TC',
  size: 9,
  color: { argb: 'FF64748B' },
};

const BORDER_THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

const FILL_HEADER_DEFAULT = 'FF1E293B';
const FILL_HEADER_CUISINE = 'FF1E3A5F';
const FILL_HEADER_STUDENT = 'FF3730A3';
const FILL_HEADER_TIME = 'FF065F46';
const FILL_HEADER_SPECIAL = 'FF92400E';
const FILL_HEADER_TECH = 'FF475569';

const FILL_HELP: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};
const FILL_READONLY: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' },
};
const FILL_DEMO: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFEFCE8' },
};
const FILL_ARCHIVED: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const HIGH_PRIORITY_ALLEY_KEYWORDS = ['七里香', '果真', '南方快炒', '隱客廳', '豪記滷味'];

function initFieldworkSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  columnDefs: readonly FieldworkColumnDef[],
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = columnDefs.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
    hidden: Boolean(c.hiddenTech),
    outlineLevel: c.hiddenTech ? 1 : 0,
  }));

  const helpValues: Record<string, string> = {};
  columnDefs.forEach((c, idx) => {
    helpValues[c.key] = idx === 0 ? `${EXCEL_HELP_ROW_MARKER} ${c.help}` : c.help;
  });
  sheet.addRow(helpValues);
  return sheet;
}

function styleFieldworkSheet(
  sheet: ExcelJS.Worksheet,
  columnDefs: readonly FieldworkColumnDef[],
  options: {
    freezeCols?: number;
    textColumns?: readonly string[];
    currencyColumns?: readonly string[];
    wrapColumns?: readonly string[];
    dropdowns?: Record<string, readonly string[]>;
    /** Soft formula-based list dropdowns (e.g. referencing `'01_餐廳總表'!$A$3:$A$100`) that allow free typing too. */
    formulaDropdowns?: Record<
      string,
      { formula: string; blankRowsOnly?: boolean; showErrorMessage?: boolean }
    >;
    extraRows?: number;
    enableAutoFilter?: boolean;
    demoRowNumbers?: readonly number[];
    archivedRowNumbers?: readonly number[];
  } = {},
): void {
  const freezeRows = 2;
  const freezeCols = options.freezeCols ?? 2;
  sheet.views = [{ state: 'frozen', ySplit: freezeRows, xSplit: freezeCols }];

  const headerRow = sheet.getRow(1);
  headerRow.height = 30;
  columnDefs.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: col.headerBg ?? (col.hiddenTech ? FILL_HEADER_TECH : FILL_HEADER_DEFAULT) },
    };
    cell.font = FONT_HEADER;
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = BORDER_THIN;
    cell.protection = { locked: true };
  });

  const helpRow = sheet.getRow(2);
  helpRow.height = 34;
  columnDefs.forEach((_col, i) => {
    const cell = helpRow.getCell(i + 1);
    cell.fill = FILL_HELP;
    cell.font = FONT_HELP;
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = BORDER_THIN;
    cell.protection = { locked: true };
  });

  const colIndexByKey = new Map<string, number>();
  const readOnlyCols = new Set<number>();
  const editableOnBlankCols = new Set<number>();
  columnDefs.forEach((col, i) => {
    colIndexByKey.set(col.key, i + 1);
    if (col.readOnly || col.hiddenTech) readOnlyCols.add(i + 1);
    if (col.editableOnBlankRows) editableOnBlankCols.add(i + 1);
  });

  const dataStartRow = 3;
  const existingDataEndRow = sheet.rowCount;
  const extraRows = options.extraRows ?? 50;
  const endRow = Math.max(existingDataEndRow, dataStartRow) + extraRows;
  const demoSet = new Set(options.demoRowNumbers ?? []);
  const archivedSet = new Set(options.archivedRowNumbers ?? []);

  for (let r = dataStartRow; r <= endRow; r += 1) {
    const row = sheet.getRow(r);
    const isExistingRow = r <= existingDataEndRow;
    const isDemoRow = demoSet.has(r);
    const isArchivedRow = archivedSet.has(r);
    for (let c = 1; c <= columnDefs.length; c += 1) {
      const cell = row.getCell(c);
      cell.font = isArchivedRow ? FONT_ARCHIVED : FONT_BODY;
      cell.border = BORDER_THIN;
      cell.alignment = { vertical: 'top', horizontal: 'left' };
      const isColReadOnlyHere =
        readOnlyCols.has(c) && (isExistingRow || !editableOnBlankCols.has(c));
      const isLocked = isDemoRow || isArchivedRow || (isExistingRow && isColReadOnlyHere);
      if (isDemoRow) {
        cell.fill = FILL_DEMO;
      } else if (isArchivedRow) {
        cell.fill = FILL_ARCHIVED;
      } else if (isExistingRow && isColReadOnlyHere) {
        cell.fill = FILL_READONLY;
      }
      cell.protection = { locked: isLocked };
    }
    for (const key of options.wrapColumns ?? []) {
      const idx = colIndexByKey.get(key);
      if (idx) row.getCell(idx).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
    }
    for (const key of options.textColumns ?? []) {
      const idx = colIndexByKey.get(key);
      if (idx) row.getCell(idx).numFmt = '@';
    }
    for (const key of options.currencyColumns ?? []) {
      const idx = colIndexByKey.get(key);
      if (idx) row.getCell(idx).numFmt = '#,##0';
    }
  }

  if (options.dropdowns) {
    for (const [key, values] of Object.entries(options.dropdowns)) {
      const idx = colIndexByKey.get(key);
      if (!idx || values.length === 0) continue;
      const formula = `"${values.join(',')}"`;
      for (let r = dataStartRow; r <= endRow; r += 1) {
        if (demoSet.has(r) || archivedSet.has(r)) continue;
        sheet.getRow(r).getCell(idx).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [formula],
          showErrorMessage: true,
          errorTitle: '請選擇有效中文選項',
          error: `請從下拉選單選擇：${values.join(' / ')}`,
        };
      }
    }
  }

  if (options.formulaDropdowns) {
    for (const [key, cfg] of Object.entries(options.formulaDropdowns)) {
      const idx = colIndexByKey.get(key);
      if (!idx) continue;
      const start = cfg.blankRowsOnly ? existingDataEndRow + 1 : dataStartRow;
      for (let r = start; r <= endRow; r += 1) {
        if (demoSet.has(r) || archivedSet.has(r)) continue;
        sheet.getRow(r).getCell(idx).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [cfg.formula],
          showErrorMessage: cfg.showErrorMessage ?? false,
        };
      }
    }
  }

  if (options.enableAutoFilter !== false && columnDefs.length > 0) {
    const lastCol = sheet.getColumn(columnDefs.length).letter;
    sheet.autoFilter = `A1:${lastCol}${Math.max(existingDataEndRow, dataStartRow)}`;
  }

  if (readOnlyCols.size > 0 && readOnlyCols.size < columnDefs.length) {
    void sheet.protect('', {
      selectLockedCells: true,
      selectUnlockedCells: true,
      formatColumns: true,
      formatRows: true,
      insertRows: true,
      sort: true,
      autoFilter: true,
    });
  }
}

function buildMissingSummaryForRestaurant(r: Restaurant): {
  priority: '高' | '中' | '低';
  missingItems: string[];
} {
  const missing: string[] = [];
  const publicMeal = getPublicMealRange(r);
  if (!publicMeal) missing.push('缺店內一般消費區間');
  if (r.openingHours?.status === 'conflict' || r.openingHours?.status === 'unknown') {
    missing.push(r.openingHours.status === 'conflict' ? '營業時間跨來源衝突' : '缺營業時間');
  }
  if (r.provenance.fieldSources?.address?.verificationStatus === 'conflict' || !r.address) {
    missing.push('門牌地址待實地核對');
  }
  if ((r.menu?.menuPhotos?.length ?? 0) === 0) missing.push('缺實拍店內菜單照片');
  if (!r.contact.phone) missing.push('缺電話（或確認無電話）');

  const hasConflict =
    r.openingHours?.status === 'conflict' ||
    r.provenance.fieldSources?.address?.verificationStatus === 'conflict' ||
    r.provenance.conflictNotes.length > 0;
  const priority: '高' | '中' | '低' =
    !publicMeal || hasConflict ? '高' : missing.length > 0 ? '中' : '低';
  return { priority, missingItems: missing };
}

function buildMissingSummaryForCandidate(c: CandidateRestaurantEntry): {
  priority: '高' | '中' | '低';
  missingItems: string[];
} {
  const missing: string[] = [];
  if (!c.coordinates) missing.push('缺實地座標定位');
  if (!c.knownInfo?.addressHint || /缺|待|一帶/.test(c.knownInfo.addressHint)) {
    missing.push('缺確實門牌');
  }
  if (!c.knownInfo?.hoursHint) missing.push('缺營業時間');
  if (!c.knownInfo?.phone) missing.push('缺電話');
  missing.push('缺店內菜單照片與實價');

  const isKeyAlley = HIGH_PRIORITY_ALLEY_KEYWORDS.some((kw) => c.name.includes(kw));
  const priority: '高' | '中' | '低' =
    isKeyAlley || c.status === 'ready_for_batch_2' || c.status === 'conflict'
      ? '高'
      : c.status === 'boundary_review' || c.status === 'pending_operating_status'
        ? '中'
        : '低';
  return { priority, missingItems: missing };
}

function restaurantHasOfficialTag(
  r: Restaurant,
  cat: ControlledTagCategory,
  tagId: string,
): boolean {
  if (cat === 'cuisine') return r.tags?.cuisines.includes(tagId as never) ?? false;
  if (cat === 'cuisine_subcategory') {
    return r.tags?.cuisineSubcategories?.includes(tagId as never) ?? false;
  }
  if (cat === 'flavor') return r.tags?.flavors.includes(tagId as never) ?? false;
  if (cat === 'occasion') return r.tags?.occasions.includes(tagId as never) ?? false;
  return r.tags?.features?.includes(tagId as never) ?? false;
}

function computeProductionCuisineConfirmStatus(
  r: Restaurant,
  suggestion: ReturnType<typeof getCuisineSuggestionForTarget>,
): string {
  const hasFieldVerifiedCuisineMeta = Object.entries(r.tags?.tagMeta ?? {}).some(
    ([key, meta]) =>
      (key.startsWith('cuisine:') || key.startsWith('cuisine_subcategory:')) &&
      meta.verificationStatus === 'field_verified',
  );
  if (r.provenance.verificationStatus === 'field_verified' || hasFieldVerifiedCuisineMeta) {
    return '已人工確認';
  }
  if (
    !suggestion ||
    suggestion.confidence === 'partial_clue' ||
    suggestion.confidence === 'insufficient_needs_field' ||
    (r.tags?.cuisines?.length ?? 0) === 0
  ) {
    return '待實地確認';
  }
  return '公開網路資料查證（待實地確認）';
}

/**
 * Generates the streamlined student-friendly `CCU_Eats_人工資料蒐集版.xlsx` (6 worksheets, format v1.2.0)
 * directly from live JSON datasets with PO-approved 11 parents + 15 cuisine subcategories,
 * honest verification statuses, low manual survey burden, and zero fabricated data.
 */
export function buildFieldworkWorkbook(
  input: BuildFieldworkWorkbookInput,
): BuildFieldworkWorkbookResult {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CCU Eats Fieldwork Exporter v1.2.0';
  workbook.created = new Date();

  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const dataHash = computeDatasetHash(input.restaurants, input.candidatesFile);
  const totalExistingStores = input.restaurants.length + input.candidatesFile.candidates.length;
  const s1MaxRefRow = 2 + totalExistingStores + 50; // Covers all existing rows + 50 blank add rows!
  const storeNameListFormula = `'${FIELDWORK_SHEET_NAMES.RESTAURANTS}'!$A$3:$A$${s1MaxRefRow}`;

  // =========================================================================
  // Sheet 0: 00_使用說明 (Low-Burden Fieldwork Guide + Level 1/2/3 + Metadata)
  // =========================================================================
  const s0 = workbook.addWorksheet(FIELDWORK_SHEET_NAMES.GUIDE);
  s0.columns = [
    { header: '項目', key: 'item', width: 28 },
    { header: '內容與說明', key: 'value', width: 78 },
    { header: '備註', key: 'note', width: 34 },
  ];
  const guideRows = [
    ['fieldworkFormatVersion', FIELDWORK_FORMAT_VERSION, '人工版格式版本（請勿修改）'],
    [
      'engineeringSchemaVersion',
      FIELDWORK_ENGINEERING_SCHEMA_VERSION,
      '對應工程版 Schema 版本（請勿修改）',
    ],
    ['exportedAt', exportedAt, '匯出時間（UTC ISO）'],
    ['dataHash', dataHash, '正式與候選資料指紋（偵測版本衝突用）'],
    ['gitCommit', input.gitCommit ?? 'unknown', '匯出當下程式碼版本'],
    ['——— 正式階層式料理分類（11 大類 ＋ 15 核准細分類） ———', '', ''],
    [
      '11 個正式料理大類',
      '飯類、麵類、早餐／早午餐、鍋物、熱炒／合菜、台式小吃、炸物、異國料理、飲料、咖啡與甜點、健康餐／輕食（選大類不強迫填細分類）',
      '咖啡廳／甜點沿用既有穩定 ID',
    ],
    [
      '15 個 PO 核准細分類',
      '飯類：炒飯、丼飯／蓋飯、咖哩飯｜麵類：乾麵／湯麵、牛肉麵、鍋燒麵、炒麵、義大利麵｜台式小吃：鍋貼／水餃、湯包、滷味、鹹水雞｜異國料理：西式排餐／牛排｜咖啡與甜點：咖啡廳、甜點',
      '「便當」細分類目前暫緩，禁止直接填用！',
    ],
    [
      '料理分類確認狀態原則',
      '僅有實地人工核對紀錄者才標為「已人工確認」；依公開網路菜單整理者標示為「公開網路資料查證（待實地確認）」；線索不足者標為「待實地確認」。',
      '絕不偽造人工實地確認紀錄',
    ],
    ['——— 資料完整度三層級（內部維護指標，非公開評分） ———', '', ''],
    [
      'Level 1：基本收錄',
      '店名、位置（地址／座標）、料理分類、營運狀態、基本資料來源。主要由 AI 先行整理，人工專注補缺漏與解決衝突。',
      '候選升格門檻',
    ],
    [
      'Level 2：學生實用資訊',
      '一般一餐店內消費區間、營業及供餐時間、菜單照片、核心學生需求特色（免費加飯續麵續湯免費飲料蔬食）、多人聚餐與寒暑假營業資訊。',
      '【優先人工實地調查目標】',
    ],
    [
      'Level 3：深度資訊',
      '完整結構化已查證菜單、推薦餐點、實拍餐點照片、份量大與實際用餐經驗。於平常用餐時逐步補充，不要求首版逐家填滿。',
      '非首版必填，切勿為了填滿而猜測',
    ],
    ['——— 低負擔人工調查 5 步驟（不要求填滿所有欄位！） ———', '', ''],
    [
      '步驟 1：看進度挑高優先店家',
      '打開「05_調查進度」，查看「資料完整度等級」與「人工優先調查重點」，認領標記「高」的店家並填入您的「調查負責人」姓名。',
      '可由 AI 推導者免人工重查',
    ],
    [
      '步驟 2：補基本資訊與店內實價',
      '在「01_餐廳總表」補充實地確認之門牌、自然語言營業時間、與店內一般一餐消費區間（未知留空）。',
      '嚴禁填寫 Uber Eats / Foodpanda 外送價！',
    ],
    [
      '步驟 3：勾選料理分類與 10 項核心特色',
      '在「02_餐廳特色」核對料理大類與（選填）15 個已核准細分類，並依實際觀察填寫 10 項核心特色（6 學生需求＋2 用餐時段＋2 特殊需求）。未知留空，切勿預設「無」。',
      '非正餐／宵夜須確認實際供餐；寒暑假須記年度期別',
    ],
    [
      '步驟 4：拍照登記菜單（免抄整張）',
      '拍完清晰菜單照後，於「04_菜單與照片」登記檔名即可（範例：食凡_菜單_20261203_01.jpg），後續由 AI 協助轉錄再人工複核。',
      '未授權或網路抓取圖片嚴禁登記',
    ],
    [
      '步驟 5：新增店家一次補齊特色與照片',
      '在「01_餐廳總表」最下方空白列填入新店名與基本資訊後，可立刻在「02_餐廳特色」底部空白列與「04_菜單與照片」的「餐廳名稱」欄直接點選或輸入相同新店名，一次補齊特色與菜單照！',
      '新增店家會自動配發候選編號，經 PO 審核才上架',
    ],
    ['——— 重要安全與合併保護規則 ———', '', ''],
    [
      '空白 vs. 清除規則',
      `空白儲存格永遠代表「保留原值、不修改」；若確定要清空既有欄位（例：確認無電話），請輸入「${FIELDWORK_CLEAR_TOKEN_ZH}」或「[CLEAR]」。`,
      '防止誤刪既有人工查證與歷史標籤',
    ],
    [
      '寒暑假營業與供餐時段原則',
      '標註「寒暑假營業 = 有」時請於「寒暑假營業查證期別與依據」註明年度與寒／暑假期間（例：2026暑假｜粉專公告）；「非正餐時段／宵夜」須確認確實供餐，不可僅因店門開著就假設供餐。',
      '避免過期假設誤導學生',
    ],
    [
      '多人分工與三方合併',
      '不同同學可同時各自編輯同一版匯出檔；交回後系統以穩定識別碼三方合併，同欄位衝突時自動停止並交人工確認，絕不無聲覆蓋。',
      '請勿刪除或修改右側隱藏技術識別欄',
    ],
  ];
  for (const r of guideRows) {
    s0.addRow({ item: r[0], value: r[1], note: r[2] });
  }
  s0.getRow(1).eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_HEADER_DEFAULT } };
    cell.font = FONT_HEADER;
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = BORDER_THIN;
  });
  s0.getRow(1).height = 28;
  for (let r = 2; r <= s0.rowCount; r += 1) {
    const row = s0.getRow(r);
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = FONT_BODY;
      cell.border = BORDER_THIN;
      cell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
      cell.protection = { locked: true };
    });
    if (String(row.getCell(1).value ?? '').startsWith('———')) {
      row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
        cell.font = { ...FONT_BODY, bold: true };
      });
    }
  }
  void s0.protect('', { selectLockedCells: true, selectUnlockedCells: true });

  // =========================================================================
  // Sheet 1: 01_餐廳總表 (15 Production + 33 Candidates + 50 Blank Add Rows)
  // =========================================================================
  const s1Cols: FieldworkColumnDef[] = [
    {
      header: '餐廳名稱',
      key: 'name',
      width: 28,
      help: '【必填】店面招牌或官方完整名稱；新增店家直接填於最下方空白列，填完可立即至 02 與 04 表補充特色與照片',
    },
    {
      header: '生活圈',
      key: 'zone',
      width: 14,
      help: '【中文下拉】大吃 / 中吃 / 小吃 / 校內 / 待確認生活圈',
    },
    {
      header: '精簡顯示名稱',
      key: 'displayName',
      width: 18,
      help: '【選填】地圖與清單用精簡店名（例：食凡）',
    },
    {
      header: '別名',
      key: 'aliases',
      width: 20,
      help: '【選填】學生常用俗稱，多筆以「|」分隔',
    },
    {
      header: '正式／候選狀態',
      key: 'recordStatus',
      width: 14,
      help: '【系統唯讀】正式已收錄 / 候選待查證；新增店家請留空（系統自動進候選）',
      readOnly: true,
    },
    {
      header: '店家營運狀態',
      key: 'operatingStatus',
      width: 15,
      help: '【中文下拉】正常營運 / 暫停營業 / 已歇業 / 營業狀態待查證',
    },
    {
      header: '地址',
      key: 'address',
      width: 32,
      help: '【Level 1】完整門牌地址（例：嘉義縣民雄鄉三興村神農路58號）',
    },
    {
      header: 'Google Maps 連結',
      key: 'googleMapsUrl',
      width: 30,
      help: '【選填】Google Maps 商家分享連結',
    },
    {
      header: '電話',
      key: 'phone',
      width: 15,
      help: '【文字】保留前導 0（例：05-272-2299）；確認無電話請輸入 [清除]',
    },
    {
      header: '官方社群或網站',
      key: 'officialUrl',
      width: 28,
      help: '【選填】IG / FB / 官方網站或線上點餐網址',
    },
    {
      header: '營業時間',
      key: 'hoursText',
      width: 36,
      help: '【Level 2 自然語言】例：週一至週五 11:00–14:00、17:00–20:00，六日公休（有提早截單請註明）',
    },
    {
      header: '公休日',
      key: 'closedDays',
      width: 18,
      help: '【選填】例：週六公休 / 六日公休 / 無固定公休 / 不定休',
    },
    {
      header: '一般一餐消費下限',
      key: 'priceMin',
      width: 15,
      help: '【Level 2 整數元】僅限店內實價！未知請留空，嚴禁填外送價',
    },
    {
      header: '一般一餐消費上限',
      key: 'priceMax',
      width: 15,
      help: '【Level 2 整數元】僅限店內實價（未知留空，勿猜測）',
    },
    {
      header: '價格評估依據',
      key: 'priceBasisSource',
      width: 22,
      help: '【中文下拉】填寫價格時必選！僅允許店內實價來源',
    },
    {
      header: '招牌餐點',
      key: 'signatureDishes',
      width: 28,
      help: '【Level 3 選填】平常用餐逐步補充，多筆以「、」分隔',
    },
    {
      header: '調查日期',
      key: 'surveyDate',
      width: 13,
      help: '【日期】YYYY-MM-DD（例：2026-12-03）',
    },
    {
      header: '資料來源或照片檔名',
      key: 'sourceOrPhoto',
      width: 28,
      help: '【選填】例：現場實地查證 / 食凡_菜單_20261203_01.jpg',
    },
    {
      header: '人工備註',
      key: 'humanNotes',
      width: 32,
      help: '【可編輯】寒暑假備註、點餐截止時間、座位觀察或衝突說明',
    },
    {
      header: '是否申請正式收錄',
      key: 'promoteRequest',
      width: 16,
      help: '【中文下拉】達成 Level 1 且查證完成後可選「是（待PO審核）」，不自動公開',
    },
    {
      header: '缺漏與衝突提示',
      key: 'gapHint',
      width: 32,
      help: '【系統參考】自動列出目前缺漏與跨來源衝突項目',
      readOnly: true,
    },
    {
      header: '系統識別碼',
      key: 'stableId',
      width: 24,
      help: '【技術欄位勿改】穩定 restaurantId / candidateId',
      hiddenTech: true,
    },
    {
      header: '紀錄類型',
      key: 'recordType',
      width: 14,
      help: '【技術欄位勿改】production / candidate',
      hiddenTech: true,
    },
    {
      header: '匯出版本指紋',
      key: 'exportHash',
      width: 18,
      help: '【技術欄位勿改】對應匯出 dataHash',
      hiddenTech: true,
    },
  ];
  const s1 = initFieldworkSheet(workbook, FIELDWORK_SHEET_NAMES.RESTAURANTS, s1Cols);

  for (const r of input.restaurants) {
    const publicMeal = getPublicMealRange(r);
    const { missingItems } = buildMissingSummaryForRestaurant(r);
    const conflictSummary =
      r.provenance.conflictNotes.length > 0
        ? `【衝突】${r.provenance.conflictNotes.join('；')}`
        : '';
    s1.addRow({
      name: r.name,
      zone: enumZoneToZh(r.zone),
      displayName: r.displayName ?? '',
      aliases: r.aliases.join(' | '),
      recordStatus: '正式已收錄',
      operatingStatus: enumOperatingStatusToZh(r.operatingStatus),
      address: r.address ?? '',
      googleMapsUrl: r.contact.googleMapsUrl ?? r.contact.externalMapUrl ?? '',
      phone: r.contact.phone ?? '',
      officialUrl: r.contact.officialUrl ?? r.contact.orderingUrl ?? '',
      hoursText: r.hoursSummary ?? '',
      closedDays: r.openingHours?.closedDaysLabel ?? '',
      priceMin: publicMeal ? publicMeal.min : '',
      priceMax: publicMeal ? publicMeal.max : '',
      priceBasisSource: publicMeal ? enumPriceSourceToZh(publicMeal.priceSource) : '',
      signatureDishes: r.signatureDishes.join('、'),
      surveyDate: r.provenance.lastVerifiedAt ?? '',
      sourceOrPhoto: r.provenance.sourceLabel,
      humanNotes: r.openingHours?.seasonalNote ?? '',
      promoteRequest: '否',
      gapHint:
        [conflictSummary, missingItems.join('、')].filter(Boolean).join('｜') || '基本資料齊全',
      stableId: r.id,
      recordType: 'production',
      exportHash: dataHash,
    });
  }

  for (const c of input.candidatesFile.candidates) {
    const cid = c.candidateId ?? generateCandidateId(c.name, c.candidateZone);
    const { missingItems } = buildMissingSummaryForCandidate(c);
    s1.addRow({
      name: c.name,
      zone: enumZoneToZh(c.confirmedZone ?? c.candidateZone),
      displayName: '',
      aliases: '',
      recordStatus: '候選待查證',
      operatingStatus: '營業狀態待查證',
      address: c.knownInfo?.addressHint ?? '',
      googleMapsUrl: '',
      phone: c.knownInfo?.phone ?? '',
      officialUrl: c.knownInfo?.orderingUrl ?? '',
      hoursText: c.knownInfo?.hoursHint ?? '',
      closedDays: '',
      priceMin: '',
      priceMax: '',
      priceBasisSource: '',
      signatureDishes: '',
      surveyDate: c.verifiedAt ?? '',
      sourceOrPhoto: c.knownInfo?.sourceHint ?? '',
      humanNotes: c.reviewNotes ?? c.reasonNotPublished ?? '',
      promoteRequest: c.promoteRequest && c.promoteRequest !== 'N' ? '是（待PO審核）' : '否',
      gapHint: missingItems.join('、'),
      stableId: cid,
      recordType: 'candidate',
      exportHash: dataHash,
    });
  }

  styleFieldworkSheet(s1, s1Cols, {
    freezeCols: 2,
    textColumns: ['phone', 'surveyDate', 'stableId', 'exportHash'],
    currencyColumns: ['priceMin', 'priceMax'],
    wrapColumns: [
      'address',
      'hoursText',
      'signatureDishes',
      'sourceOrPhoto',
      'humanNotes',
      'gapHint',
    ],
    dropdowns: {
      zone: FIELDWORK_ZONE_OPTIONS,
      operatingStatus: FIELDWORK_OPERATING_STATUS_OPTIONS,
      priceBasisSource: FIELDWORK_PRICE_SOURCE_OPTIONS,
      promoteRequest: FIELDWORK_PROMOTE_OPTIONS,
    },
    extraRows: 50,
  });

  // =========================================================================
  // Sheet 2: 02_餐廳特色 (Streamlined Cuisine Multi-Value + 10 Core Feature Matrix)
  // =========================================================================
  const s2Cols: FieldworkColumnDef[] = [
    {
      header: '餐廳名稱',
      key: 'name',
      width: 26,
      help: '【既有列唯讀｜新增店家可於底部空白列直接點選或輸入 01 表新店名！】',
      readOnly: true,
      editableOnBlankRows: true,
    },
    {
      header: '生活圈',
      key: 'zone',
      width: 12,
      help: '【既有列唯讀】新增店家空白列可選填參考',
      readOnly: true,
      editableOnBlankRows: true,
    },
    {
      header: '正式／候選狀態',
      key: 'recordStatus',
      width: 13,
      help: '【系統唯讀】正式已收錄 / 候選待查證（新增店家留空即可）',
      readOnly: true,
    },
    // --- A. 食物種類（階層多值編輯，明確區分 AI 建議與人工確認） ---
    {
      header: 'AI建議料理大類（參考）',
      key: 'aiCuisineParents',
      width: 22,
      help: '【AI參考・唯讀】依既有菜單／公開線索整理；缺線索者標示待實地確認，絕不猜測',
      readOnly: true,
      headerBg: FILL_HEADER_CUISINE,
    },
    {
      header: 'AI建議細分類（核准字典參考）',
      key: 'aiCuisineChildren',
      width: 24,
      help: '【AI參考・唯讀】對應 15 個 PO 核准細分類字典；無足夠依據或暫不細分者留空（不會自動套用）',
      readOnly: true,
      headerBg: FILL_HEADER_CUISINE,
    },
    {
      header: '人工確認料理大類（可多選）',
      key: 'confirmedCuisineParents',
      width: 24,
      help: '【可多選】以「、」分隔（例：飯類、麵類）；僅填人工核對確認者，空白＝維持現狀不覆蓋',
      headerBg: FILL_HEADER_CUISINE,
    },
    {
      header: '人工確認細分類（選填，可多選）',
      key: 'confirmedCuisineChildren',
      width: 26,
      help: '【選填・限15個PO核准細類】炒飯、丼飯／蓋飯、咖哩飯、乾麵／湯麵、牛肉麵、鍋燒麵、炒麵、義大利麵、鍋貼／水餃、湯包、滷味、鹹水雞、西式排餐／牛排、咖啡廳、甜點（便當暫緩禁止填用）',
      headerBg: FILL_HEADER_CUISINE,
    },
    {
      header: '料理分類確認狀態',
      key: 'cuisineConfirmStatus',
      width: 26,
      help: '【中文下拉】未確認（僅AI建議） / 公開網路資料查證（待實地確認） / 已人工確認 / 待實地確認 / 有爭議待審',
      headerBg: FILL_HEADER_CUISINE,
    },
    // --- B / C / D. 10 Core Public Non-Cuisine Feature Tags ---
    ...CORE_NON_CUISINE_TAGS.map((tag): FieldworkColumnDef => {
      const headerBg =
        tag.publicFacet === 'student_need'
          ? FILL_HEADER_STUDENT
          : tag.publicFacet === 'dining_time'
            ? FILL_HEADER_TIME
            : FILL_HEADER_SPECIAL;
      return {
        header: getCoreFeatureHeaderLabel(tag),
        key: getTagMatrixColKey(tag.category, tag.tagId),
        width: 15,
        help: `【下拉】有/無/待確認/不適用（未知請留空，切勿預設無）｜${tag.assignmentCriteria}`,
        headerBg,
      };
    }),
    {
      header: '寒暑假營業查證期別與依據',
      key: 'vacationBasis',
      width: 28,
      help: '【標註寒暑假營業時必填】註明查證年度、寒／暑假期間與來源（例：2026暑假｜粉專公告）',
      headerBg: FILL_HEADER_SPECIAL,
    },
    {
      header: '標籤備註',
      key: 'tagNote',
      width: 28,
      help: '【選填】免費加飯／續麵限制、實際供餐截單時間、座位數或分類確認依據',
    },
    {
      header: '系統識別碼',
      key: 'stableId',
      width: 24,
      help: '【技術欄位勿改】穩定 restaurantId / candidateId（新增店家留空由店名自動對應）',
      hiddenTech: true,
    },
    {
      header: '紀錄類型',
      key: 'recordType',
      width: 14,
      help: '【技術欄位勿改】production / candidate',
      hiddenTech: true,
    },
  ];
  const s2 = initFieldworkSheet(workbook, FIELDWORK_SHEET_NAMES.FEATURES, s2Cols);

  for (const r of input.restaurants) {
    const suggestion = getCuisineSuggestionForTarget(r.id);
    const officialCuisines = (r.tags?.cuisines ?? []) as CuisineTagId[];
    const officialSubcategories = (r.tags?.cuisineSubcategories ?? []) as CuisineSubcategoryId[];
    const rowObj: Record<string, string> = {
      name: r.name,
      zone: enumZoneToZh(r.zone),
      recordStatus: '正式已收錄',
      aiCuisineParents:
        suggestion && suggestion.suggestedParents.length > 0
          ? suggestion.suggestedParents.join('、')
          : '待實地確認',
      aiCuisineChildren:
        suggestion && suggestion.suggestedSubcategories.length > 0
          ? suggestion.suggestedSubcategories.join('、')
          : '（暫無細分類）',
      confirmedCuisineParents: formatOfficialCuisinesZh(officialCuisines),
      confirmedCuisineChildren: formatOfficialSubcategoriesZh(officialSubcategories),
      cuisineConfirmStatus: computeProductionCuisineConfirmStatus(r, suggestion),
      vacationBasis: r.tags?.tagMeta?.['feature:open_during_vacations']?.note ?? '',
      tagNote: '',
      stableId: r.id,
      recordType: 'production',
    };
    // Pre-fill ONLY verified/known existing tags as "有"; unknown stays BLANK (NEVER "無"!)
    // Newly approved 6 feature tags start blank (0 auto-applied to any store!)
    for (const tag of CORE_NON_CUISINE_TAGS) {
      rowObj[getTagMatrixColKey(tag.category, tag.tagId)] = restaurantHasOfficialTag(
        r,
        tag.category,
        tag.tagId,
      )
        ? '有'
        : '';
    }
    s2.addRow(rowObj);
  }

  for (const c of input.candidatesFile.candidates) {
    const cid = c.candidateId ?? generateCandidateId(c.name, c.candidateZone);
    const suggestion = getCuisineSuggestionForTarget(cid);
    const hasAiParents = Boolean(suggestion && suggestion.suggestedParents.length > 0);
    const rowObj: Record<string, string> = {
      name: c.name,
      zone: enumZoneToZh(c.confirmedZone ?? c.candidateZone),
      recordStatus: '候選待查證',
      aiCuisineParents: hasAiParents ? suggestion!.suggestedParents.join('、') : '待實地確認',
      aiCuisineChildren:
        suggestion && suggestion.suggestedSubcategories.length > 0
          ? suggestion.suggestedSubcategories.join('、')
          : hasAiParents
            ? '（暫無細分類）'
            : '（待實地確認）',
      confirmedCuisineParents: c.fieldworkDraftTags?.cuisines?.join('、') ?? '',
      confirmedCuisineChildren: c.fieldworkDraftTags?.subcategories?.join('、') ?? '',
      cuisineConfirmStatus: hasAiParents ? '未確認（僅AI建議）' : '待實地確認',
      vacationBasis: c.fieldworkDraftTags?.vacationNote ?? '',
      tagNote: c.fieldworkDraftTags?.note ?? '',
      stableId: cid,
      recordType: 'candidate',
    };
    for (const tag of CORE_NON_CUISINE_TAGS) {
      const key = `${tag.category}:${tag.tagId}`;
      rowObj[getTagMatrixColKey(tag.category, tag.tagId)] =
        c.fieldworkDraftTags?.features?.includes(key) ? '有' : '';
    }
    s2.addRow(rowObj);
  }

  const matrixDropdowns: Record<string, readonly string[]> = {
    cuisineConfirmStatus: FIELDWORK_CUISINE_CONFIRM_STATUS_OPTIONS,
  };
  for (const tag of CORE_NON_CUISINE_TAGS) {
    matrixDropdowns[getTagMatrixColKey(tag.category, tag.tagId)] = FIELDWORK_TAG_MATRIX_OPTIONS;
  }
  styleFieldworkSheet(s2, s2Cols, {
    freezeCols: 3,
    textColumns: ['stableId'],
    wrapColumns: [
      'aiCuisineParents',
      'aiCuisineChildren',
      'confirmedCuisineParents',
      'confirmedCuisineChildren',
      'vacationBasis',
      'tagNote',
    ],
    dropdowns: matrixDropdowns,
    formulaDropdowns: {
      // Blank extra rows (51..100) get soft dropdown referencing 01_餐廳總表 store names!
      name: { formula: storeNameListFormula, blankRowsOnly: true, showErrorMessage: false },
    },
    extraRows: 50,
  });

  // Conditional formatting on the 10 core feature columns (Cols 9..18)
  const firstFeatureCol = 9;
  const lastFeatureCol = firstFeatureCol + CORE_NON_CUISINE_TAGS.length - 1;
  const firstFeatLetter = s2.getColumn(firstFeatureCol).letter;
  const lastFeatLetter = s2.getColumn(lastFeatureCol).letter;
  const matrixRef = `${firstFeatLetter}3:${lastFeatLetter}${s2.rowCount + 50}`;
  s2.addConditionalFormatting({
    ref: matrixRef,
    rules: [
      {
        type: 'cellIs',
        operator: 'equal',
        formulae: ['"有"'],
        priority: 1,
        style: {
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFDCFCE7' } },
          font: { color: { argb: 'FF166534' }, bold: true },
        },
      },
      {
        type: 'cellIs',
        operator: 'equal',
        formulae: ['"無"'],
        priority: 2,
        style: {
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEE2E2' } },
          font: { color: { argb: 'FF991B1B' } },
        },
      },
      {
        type: 'cellIs',
        operator: 'equal',
        formulae: ['"待確認"'],
        priority: 3,
        style: {
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEF9C3' } },
          font: { color: { argb: 'FF854D0E' } },
        },
      },
      {
        type: 'cellIs',
        operator: 'equal',
        formulae: ['"不適用"'],
        priority: 4,
        style: {
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFF3F4F6' } },
          font: { color: { argb: 'FF4B5563' } },
        },
      },
    ],
  });
  for (let r = 3; r <= s2.rowCount; r += 1) {
    for (let c = firstFeatureCol; c <= lastFeatureCol; c += 1) {
      const cell = s2.getRow(r).getCell(c);
      if (cell.value === '有') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        cell.font = { ...FONT_BODY, bold: true, color: { argb: 'FF166534' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
    }
  }

  // =========================================================================
  // Sheet 3: 03_標籤管理 (Governance, PO Approval Workflow & Archived Decisions)
  // =========================================================================
  const s3Cols: FieldworkColumnDef[] = [
    {
      header: '標籤中文名稱',
      key: 'label',
      width: 22,
      help: '【必填】繁體中文標籤或料理分類名稱；新提案請填於最下方空白列',
    },
    {
      header: '分類',
      key: 'group',
      width: 20,
      help: '【中文下拉】食物種類大類 / 食物種類細分類（提案） / 學生需求 / 適合用餐時段 / 特殊需求',
    },
    {
      header: '父分類',
      key: 'parentLabel',
      width: 16,
      help: '【階層料理用】細分類對應之大類（非料理細類填「—」）',
    },
    { header: '定義', key: 'definition', width: 38, help: '【必填】清楚可理解之標籤定義' },
    {
      header: '判定條件',
      key: 'criteria',
      width: 40,
      help: '【必填】具體可驗證之實地判定標準（禁止主觀臆測）',
    },
    {
      header: '同義詞',
      key: 'synonyms',
      width: 24,
      help: '【選填】常見別名，多筆以「、」分隔',
    },
    {
      header: '對應店家／依據',
      key: 'evidence',
      width: 32,
      help: '【系統／提案依據】目前可對應之在地店家或適用情境',
    },
    {
      header: '是否為系統動態屬性',
      key: 'isDynamic',
      width: 18,
      help: '【中文下拉】系統動態屬性（如百元內／目前營業中）禁止建為靜態標籤',
    },
    {
      header: '審核狀態',
      key: 'reviewStatus',
      width: 26,
      help: '【系統參考】正式啟用 / 待PO審核提案 / 既有保留 / 已駁回封存 / 系統動態屬性',
      readOnly: true,
    },
    {
      header: '使用次數',
      key: 'usageCount',
      width: 10,
      help: '【系統統計】目前正式餐廳套用家數',
      readOnly: true,
    },
    {
      header: '人工操作',
      key: 'action',
      width: 14,
      help: '【中文下拉】保留 / 修改 / 新增提案 / 合併提案 / 停用提案（刪列不刪正式標籤）',
    },
    {
      header: 'PO審核決定',
      key: 'poDecision',
      width: 20,
      help: '【PO專用下拉】待審核 / 核准啟用 / 核准並合併至既有ID / 暫緩保留提案 / 駁回封存',
    },
    {
      header: '人工與PO審核備註',
      key: 'notes',
      width: 42,
      help: '【可編輯】決策日期、語意重疊說明、尚待確認事項或駁回理由',
    },
    {
      header: '系統標籤代碼',
      key: 'tagKey',
      width: 28,
      help: '【技術欄位勿改】正式 category:tagId、提案代碼或封存決策代碼',
      hiddenTech: true,
    },
  ];
  const s3 = initFieldworkSheet(workbook, FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT, s3Cols);

  const facetToGroup = (facet: string): string => {
    if (facet === 'cuisine') return '食物種類大類';
    if (facet === 'student_need') return '學生需求';
    if (facet === 'dining_time') return '適合用餐時段';
    if (facet === 'special_need') return '特殊需求';
    return '既有保留／隱藏標籤';
  };

  // 3.1 Core 10 non-cuisine official tags
  for (const tag of CORE_NON_CUISINE_TAGS) {
    const usageCount = input.restaurants.filter((r) =>
      restaurantHasOfficialTag(r, tag.category, tag.tagId),
    ).length;
    const isNewlyApproved =
      usageCount === 0 && tag.lifecycleStatus === 'active_approved_unassigned';
    s3.addRow({
      label:
        tag.category === 'occasion' && tag.tagId === 'group_dining' ? '適合多人聚餐' : tag.label,
      group: facetToGroup(tag.publicFacet),
      parentLabel: '—',
      definition: tag.definition,
      criteria: tag.assignmentCriteria,
      synonyms: tag.synonyms.join('、'),
      evidence: isNewlyApproved
        ? '2026-12-02 PO 核准定義（尚未套用至任何餐廳）'
        : `既有正式核心標籤（正式餐廳套用 ${usageCount} 家）`,
      isDynamic: '否',
      reviewStatus: isNewlyApproved ? '正式啟用（新核准・尚未套用至餐廳）' : '正式啟用（核心公開）',
      usageCount,
      action: '保留',
      poDecision: '核准啟用',
      notes: tag.dispositionNote,
      tagKey: `${tag.category}:${tag.tagId}`,
    });
  }

  // 3.2 Official 12 top-level cuisine IDs (cafe & dessert also serve as approved subcategories under 咖啡與甜點!)
  const parentLabelById = new Map<string, string>(
    OFFICIAL_CUISINE_PARENTS.map((p) => [p.id, p.label]),
  );
  for (const tag of OFFICIAL_CUISINE_TAGS) {
    const usageCount = input.restaurants.filter((r) =>
      restaurantHasOfficialTag(r, tag.category, tag.tagId),
    ).length;
    const parentNode = OFFICIAL_CUISINE_PARENTS.find((p) =>
      p.existingOfficialIds.includes(tag.tagId as CuisineTagId),
    );
    const isCafeDessertSub = parentNode?.id === 'cafe_dessert';
    s3.addRow({
      label: tag.label,
      group: isCafeDessertSub ? '食物種類細分類' : '食物種類大類',
      parentLabel: isCafeDessertSub ? '咖啡與甜點（沿用既有ID）' : '—',
      definition: tag.definition,
      criteria: tag.assignmentCriteria,
      synonyms: tag.synonyms.join('、'),
      evidence: isCafeDessertSub
        ? `沿用既有正式 ID (${tag.tagId})，不重複建立；正式套用 ${usageCount} 家`
        : `正式料理大類（正式套用 ${usageCount} 家）`,
      isDynamic: '否',
      reviewStatus: isCafeDessertSub
        ? '正式啟用（核准細分類・沿用既有ID）'
        : '正式啟用（核心公開）',
      usageCount,
      action: '保留',
      poDecision: isCafeDessertSub ? '核准並合併至既有ID' : '核准啟用',
      notes: tag.dispositionNote,
      tagKey: `${tag.category}:${tag.tagId}`,
    });
  }

  // 3.3 Newly Approved 13 Official Cuisine Subcategories (plus cafe/dessert above = exact 15 PO-approved!)
  const officialSubNodeById = new Map(OFFICIAL_CUISINE_SUBCATEGORIES.map((n) => [n.id, n]));
  for (const tag of OFFICIAL_CUISINE_SUBCATEGORY_TAGS) {
    const subNode = officialSubNodeById.get(tag.tagId as CuisineSubcategoryId);
    const usageCount = input.restaurants.filter((r) =>
      restaurantHasOfficialTag(r, 'cuisine_subcategory', tag.tagId),
    ).length;
    s3.addRow({
      label: tag.label,
      group: '食物種類細分類',
      parentLabel: tag.parentId ? (parentLabelById.get(tag.parentId) ?? tag.parentId) : '—',
      definition: tag.definition,
      criteria: tag.assignmentCriteria,
      synonyms: tag.synonyms.join('、'),
      evidence:
        usageCount > 0
          ? `2026-12-02 PO 核准（正式套用 ${usageCount} 家）`
          : '2026-12-02 PO 核准定義（尚未自動套用至任何餐廳）',
      isDynamic: '否',
      reviewStatus:
        usageCount > 0 ? '正式啟用（PO核准細分類）' : '正式啟用（PO核准・尚未套用至餐廳）',
      usageCount,
      action: '保留',
      poDecision: '核准啟用',
      notes: subNode?.migrationNote ?? tag.dispositionNote,
      tagKey: `cuisine_subcategory:${tag.tagId}`,
    });
  }

  // 3.4 Deferred Cuisine Subcategories (e.g., 便當 — strictly NOT activatable without future PO approval!)
  const deferredRows: number[] = [];
  for (const def of DEFERRED_CUISINE_SUBCATEGORIES) {
    const row = s3.addRow({
      label: def.label,
      group: '食物種類細分類（提案）',
      parentLabel: parentLabelById.get(def.parentId) ?? def.parentId,
      definition: `暫緩細分類提案（原提案代碼 ${def.proposedId}）`,
      criteria: def.triggerCondition,
      synonyms: def.synonyms.join('、'),
      evidence: `暫緩原因：${def.reason}`,
      isDynamic: '否',
      reviewStatus: '暫緩啟用（未核准・不可直接套用）',
      usageCount: 0,
      action: '保留',
      poDecision: '暫緩保留提案',
      notes: `[${def.decisionDate}] PO 決定暫緩，系統已阻斷直接啟用或套用至餐廳。`,
      tagKey: `deferred-cuisine:${def.proposedId}`,
    });
    deferredRows.push(row.number);
  }

  // 3.4 Existing 11 non-core legacy tags (preserved, NOT deleted, removed from daily matrix!)
  for (const tag of LEGACY_NON_CORE_TAGS) {
    const usageCount = input.restaurants.filter((r) =>
      restaurantHasOfficialTag(r, tag.category, tag.tagId),
    ).length;
    s3.addRow({
      label: tag.label,
      group: '既有保留／隱藏標籤',
      parentLabel: '—',
      definition: tag.definition,
      criteria: tag.assignmentCriteria,
      synonyms: tag.synonyms.join('、'),
      evidence: `保留既有歷史關聯（正式套用 ${usageCount} 家），不再要求逐家人工調查`,
      isDynamic: '否',
      reviewStatus:
        tag.publicFacet === 'derived_from_hours'
          ? '既有保留（改由營業時間推導）'
          : '既有保留（隱藏不列必查）',
      usageCount,
      action: '保留',
      poDecision: '暫緩保留提案',
      notes: tag.dispositionNote,
      tagKey: `${tag.category}:${tag.tagId}`,
    });
  }

  // 3.5 Archived 32 non-approved decisions from Task 002.3 PO review (locked/muted audit log!)
  const archivedRows: number[] = [];
  for (const prop of ARCHIVED_NON_APPROVED_PROPOSALS) {
    const statusLabel =
      prop.reviewStatus === 'rejected'
        ? '已駁回（封存紀錄・不納入調查）'
        : prop.reviewStatus === 'reused_existing'
          ? '已併入既有正式ID（不重複建立）'
          : prop.reviewStatus === 'deferred_coarse_veg'
            ? '暫緩細分（沿用既有蔬食標籤）'
            : '已對應結構欄位（不建靜態標籤）';
    const poDec =
      prop.reviewStatus === 'rejected'
        ? '駁回封存'
        : prop.reviewStatus === 'deferred_coarse_veg'
          ? '暫緩保留提案'
          : '核准並合併至既有ID';
    const row = s3.addRow({
      label: prop.label,
      group: '已駁回／既有替代紀錄',
      parentLabel: '—',
      definition: prop.definition,
      criteria: prop.assignmentCriteria,
      synonyms: prop.synonyms.join('、'),
      evidence: prop.mappedTarget ? `對應目標：${prop.mappedTarget}` : '無（已移出日常調查）',
      isDynamic: '否',
      reviewStatus: statusLabel,
      usageCount: 0,
      action: '保留',
      poDecision: poDec,
      notes: `[${prop.decisionDate}] ${prop.decisionNote}`,
      tagKey: `archived:${prop.proposalId}`,
    });
    archivedRows.push(row.number);
  }

  // 3.6 Dynamic system attributes (6 reference rows — prohibited from static tags)
  const dynamicDemoRows: number[] = [];
  for (const dyn of DYNAMIC_SYSTEM_ATTRIBUTES) {
    const row = s3.addRow({
      label: dyn.label,
      group: '系統動態屬性',
      parentLabel: '—',
      definition: dyn.definition,
      criteria: `由系統依「${dyn.computedFrom}」動態計算，不可設為永久人工標籤`,
      synonyms: '',
      evidence: '未來搜尋／篩選動態計算',
      isDynamic: '是（動態計算，不建靜態標籤）',
      reviewStatus: '系統動態屬性（禁止建為靜態標籤）',
      usageCount: 0,
      action: '保留',
      poDecision: '駁回封存',
      notes: '參考提醒列：請勿將此類動態條件提出為靜態標籤',
      tagKey: `dynamic:${dyn.label}`,
    });
    dynamicDemoRows.push(row.number);
  }

  styleFieldworkSheet(s3, s3Cols, {
    freezeCols: 2,
    textColumns: ['tagKey'],
    wrapColumns: ['definition', 'criteria', 'synonyms', 'evidence', 'notes'],
    dropdowns: {
      group: FIELDWORK_TAG_GROUPS,
      isDynamic: ['否', '是（動態計算，不建靜態標籤）'],
      action: FIELDWORK_TAG_ACTION_OPTIONS,
      poDecision: FIELDWORK_PO_DECISION_OPTIONS,
    },
    extraRows: 30,
    demoRowNumbers: dynamicDemoRows,
    archivedRowNumbers: [...deferredRows, ...archivedRows],
  });

  // =========================================================================
  // Sheet 4: 04_菜單與照片 (Photo Registry + Soft Dropdown for New Stores!)
  // =========================================================================
  const s4Cols: FieldworkColumnDef[] = [
    {
      header: '餐廳名稱',
      key: 'restaurantName',
      width: 26,
      help: '【必填｜可點選 01 表店名】含剛於 01_餐廳總表 新增之店家，直接選取或輸入相同店名即可連動',
    },
    {
      header: '照片類型',
      key: 'photoType',
      width: 13,
      help: '【中文下拉】店面 / 店內環境 / 菜單 / 餐點 / 其他',
    },
    {
      header: '照片檔名',
      key: 'fileName',
      width: 32,
      help: '【建議格式】餐廳名稱_照片類型_YYYYMMDD_01.jpg（不需把照片貼進 Excel）',
    },
    {
      header: '拍攝日期',
      key: 'capturedAt',
      width: 13,
      help: '【日期】YYYY-MM-DD（例：2026-12-03）',
    },
    {
      header: '照片來源',
      key: 'photoSource',
      width: 22,
      help: '【必填】例：團隊成員實拍 / 店家粉專授權提供',
    },
    {
      header: '授權狀態',
      key: 'licenseStatus',
      width: 24,
      help: '【中文下拉】未授權或待確認授權照片絕不公開',
    },
    {
      header: '是否需要AI辨識菜單',
      key: 'needsAiOcr',
      width: 16,
      help: '【中文下拉】菜單照片請選「是」，交由 AI 協助整理後再人工複核',
    },
    {
      header: '辨識及人工審核狀態',
      key: 'ocrReviewStatus',
      width: 20,
      help: '【中文下拉】待辨識 / AI已辨識待人工複核 / 人工已複核確認 / 不需辨識 / 照片無法辨認',
    },
    {
      header: '餐點名稱（選填）',
      key: 'dishName',
      width: 22,
      help: '【Level 3 選填】免抄整張菜單；必要時可隨手補充重點單品名稱',
    },
    {
      header: '店內單品價格（選填）',
      key: 'dishPrice',
      width: 16,
      help: '【整數元】僅限現場菜單實價！嚴禁填外送價',
    },
    {
      header: '規格或加購備註（選填）',
      key: 'dishOptions',
      width: 24,
      help: '【選填】例：大份:90 | 加起司:+15',
    },
    {
      header: '人工備註',
      key: 'notes',
      width: 32,
      help: '【選填】反光模糊提醒、分頁說明（第1頁/共2頁）或季節限定備註',
    },
    {
      header: '系統識別碼',
      key: 'stableId',
      width: 24,
      help: '【技術欄位勿改】系統轉換依店名自動比對補填',
      hiddenTech: true,
    },
  ];
  const s4 = initFieldworkSheet(workbook, FIELDWORK_SHEET_NAMES.MENU_PHOTOS, s4Cols);

  const demoRow = s4.addRow({
    restaurantName: `${FIELDWORK_DEMO_ROW_MARKER}食凡`,
    photoType: '菜單',
    fileName: '食凡_菜單_20261203_01.jpg',
    capturedAt: '2026-12-03',
    photoSource: '團隊實地拍攝（格式示範，非實際調查紀錄）',
    licenseStatus: '團隊實拍（可用）',
    needsAiOcr: '是',
    ocrReviewStatus: '待辨識',
    dishName: '（選填示範）香煎雞胸餐盒',
    dishPrice: '',
    dishOptions: '',
    notes: '此列為命名格式示範列，匯入轉換工具會自動略過；請從第 4 列起填寫真實拍攝紀錄',
    stableId: '',
  });

  for (const r of input.restaurants) {
    for (const p of [...r.photos, ...(r.menu?.menuPhotos ?? [])]) {
      s4.addRow({
        restaurantName: r.name,
        photoType:
          p.type === 'storefront'
            ? '店面'
            : p.type === 'interior'
              ? '店內環境'
              : p.type === 'menu'
                ? '菜單'
                : '餐點',
        fileName: p.url,
        capturedAt: p.capturedAt ?? '',
        photoSource: p.source,
        licenseStatus:
          p.licenseStatus === 'self_captured'
            ? '團隊實拍（可用）'
            : p.licenseStatus === 'official_authorized'
              ? '店家授權（可用）'
              : p.licenseStatus === 'cc_licensed'
                ? '創用CC授權（可用）'
                : '待確認授權（暫不可公開）',
        needsAiOcr: p.type === 'menu' ? '是' : '否',
        ocrReviewStatus: p.type === 'menu' ? '待辨識' : '不需辨識',
        dishName: '',
        dishPrice: '',
        dishOptions: '',
        notes: p.alt,
        stableId: r.id,
      });
    }
  }

  styleFieldworkSheet(s4, s4Cols, {
    freezeCols: 1,
    textColumns: ['fileName', 'capturedAt', 'stableId'],
    currencyColumns: ['dishPrice'],
    wrapColumns: ['photoSource', 'dishOptions', 'notes'],
    dropdowns: {
      photoType: FIELDWORK_PHOTO_TYPE_OPTIONS,
      licenseStatus: FIELDWORK_PHOTO_LICENSE_OPTIONS,
      needsAiOcr: FIELDWORK_AI_OCR_NEEDED_OPTIONS,
      ocrReviewStatus: FIELDWORK_OCR_REVIEW_STATUS_OPTIONS,
    },
    formulaDropdowns: {
      restaurantName: {
        formula: storeNameListFormula,
        blankRowsOnly: false,
        showErrorMessage: false,
      },
    },
    extraRows: 60,
    demoRowNumbers: [demoRow.number],
  });

  // =========================================================================
  // Sheet 5: 05_調查進度 (All 48 Stores + Level 1/2/3 Completeness + Human Focus)
  // =========================================================================
  const s5Cols: FieldworkColumnDef[] = [
    {
      header: '調查優先級',
      key: 'priority',
      width: 12,
      help: '【中文下拉】高 / 中 / 低（自動依資料缺漏與巷弄優先順序排定）',
    },
    {
      header: '資料完整度等級',
      key: 'completenessLevel',
      width: 19,
      help: '【內部完整度指標・非公開評分】未達 Level 1 / Level 1 基本收錄 / Level 2 學生實用資訊 / Level 3 深度資訊',
      readOnly: true,
    },
    { header: '生活圈', key: 'zone', width: 12, help: '【系統參考】所屬生活圈', readOnly: true },
    {
      header: '餐廳名稱',
      key: 'name',
      width: 26,
      help: '【系統參考】對應 01_餐廳總表',
      readOnly: true,
    },
    {
      header: '地址',
      key: 'address',
      width: 30,
      help: '【系統參考】目前已知地址或線索（修改請回 01_餐廳總表）',
      readOnly: true,
    },
    {
      header: 'Google Maps 連結',
      key: 'googleMapsUrl',
      width: 26,
      help: '【系統參考】導航前往實地調查用',
      readOnly: true,
    },
    {
      header: '正式／候選狀態',
      key: 'recordStatus',
      width: 13,
      help: '【系統唯讀】正式已收錄 / 候選待查證',
      readOnly: true,
    },
    {
      header: '調查負責人',
      key: 'assignee',
      width: 14,
      help: '【可編輯】填寫認領此店家的學生姓名',
    },
    {
      header: '人工優先調查重點',
      key: 'humanFocus',
      width: 36,
      help: '【低負擔聚焦】僅列人工最關鍵的 Level 2 查證任務（店內價、菜單照、衝突、學生福利、假期營業）',
      readOnly: true,
    },
    {
      header: '待確認事項',
      key: 'pendingItems',
      width: 32,
      help: '【系統彙整】依實際 JSON 缺漏產生',
      readOnly: true,
    },
    {
      header: '位置確認狀態',
      key: 'locStatus',
      width: 14,
      help: '【中文下拉】待調查 / 進行中 / 待複核 / 已完成',
    },
    {
      header: '營業時間調查狀態',
      key: 'hoursStatus',
      width: 15,
      help: '【中文下拉】待調查 / 進行中 / 待複核 / 已完成',
    },
    {
      header: '店內價格調查狀態',
      key: 'priceStatus',
      width: 15,
      help: '【中文下拉】待調查 / 進行中 / 待複核 / 已完成',
    },
    {
      header: '菜單照片狀態',
      key: 'photoStatus',
      width: 14,
      help: '【中文下拉】待調查 / 進行中 / 待複核 / 已完成',
    },
    {
      header: '核心特色調查狀態',
      key: 'tagStatus',
      width: 15,
      help: '【中文下拉】僅針對 02 表之料理分類＋10 項核心特色（不須填滿 Level 3）',
    },
    {
      header: '資料審核狀態',
      key: 'reviewStatus',
      width: 14,
      help: '【中文下拉】完成調查不等於已批准公開，須經 PO 複核',
    },
    {
      header: '整體完成狀態',
      key: 'overallStatus',
      width: 15,
      help: '【中文下拉】待指派 / 調查中 / 已完成待審核 / 已複核',
    },
    { header: '調查日期', key: 'surveyDate', width: 13, help: '【日期】YYYY-MM-DD' },
    {
      header: '人工備註',
      key: 'notes',
      width: 28,
      help: '【可編輯】現場突發狀況（例：當日公休需改天再訪）',
    },
    {
      header: '系統識別碼',
      key: 'stableId',
      width: 24,
      help: '【技術欄位勿改】穩定識別碼',
      hiddenTech: true,
    },
  ];
  const s5 = initFieldworkSheet(workbook, FIELDWORK_SHEET_NAMES.PROGRESS, s5Cols);

  const progressEntries: Array<{
    priorityRank: number;
    row: Record<string, string>;
  }> = [];

  for (const r of input.restaurants) {
    const { priority, missingItems } = buildMissingSummaryForRestaurant(r);
    const comp = evaluateProductionCompleteness(r);
    const hasPublicPrice = Boolean(getPublicMealRange(r));
    const hasVerifiedHours = r.openingHours?.status === 'verified';
    const hasVerifiedLoc =
      r.provenance.fieldSources?.address?.verificationStatus !== 'conflict' && Boolean(r.address);
    const hasPhotos = (r.menu?.menuPhotos?.length ?? 0) > 0;

    progressEntries.push({
      priorityRank: priority === '高' ? 0 : priority === '中' ? 1 : 2,
      row: {
        priority,
        completenessLevel: comp.level,
        zone: enumZoneToZh(r.zone),
        name: r.name,
        address: r.address ?? '待確認地址',
        googleMapsUrl: r.contact.googleMapsUrl ?? r.contact.externalMapUrl ?? '',
        recordStatus: '正式已收錄',
        assignee: '',
        humanFocus: comp.humanPriorityFocus.join('、'),
        pendingItems: missingItems.join('、') || '定期複查即可',
        locStatus: hasVerifiedLoc ? '已完成' : '待調查',
        hoursStatus: hasVerifiedHours ? '已完成' : '待調查',
        priceStatus: hasPublicPrice ? '已完成' : '待調查',
        photoStatus: hasPhotos ? '已完成' : '待調查',
        tagStatus: (r.tags?.features?.length ?? 0) > 0 ? '待複核' : '待調查',
        reviewStatus: '待複核',
        overallStatus: '待指派',
        surveyDate: '',
        notes: '',
        stableId: r.id,
      },
    });
  }

  for (const c of input.candidatesFile.candidates) {
    const cid = c.candidateId ?? generateCandidateId(c.name, c.candidateZone);
    const { priority, missingItems } = buildMissingSummaryForCandidate(c);
    const comp = evaluateCandidateCompleteness(c);
    progressEntries.push({
      priorityRank: priority === '高' ? 0 : priority === '中' ? 1 : 2,
      row: {
        priority,
        completenessLevel: comp.level,
        zone: enumZoneToZh(c.confirmedZone ?? c.candidateZone),
        name: c.name,
        address: c.knownInfo?.addressHint ?? '待實地確認地址',
        googleMapsUrl: '',
        recordStatus: '候選待查證',
        assignee: '',
        humanFocus: comp.humanPriorityFocus.join('、'),
        pendingItems: missingItems.join('、'),
        locStatus: c.coordinates ? '待複核' : '待調查',
        hoursStatus: c.knownInfo?.hoursHint ? '待複核' : '待調查',
        priceStatus: '待調查',
        photoStatus: '待調查',
        tagStatus: '待調查',
        reviewStatus: c.reviewStatus === 'field_verified' ? '已完成' : '待調查',
        overallStatus: '待指派',
        surveyDate: c.verifiedAt ?? '',
        notes: c.reviewNotes ?? '',
        stableId: cid,
      },
    });
  }

  progressEntries.sort((a, b) => a.priorityRank - b.priorityRank);
  for (const entry of progressEntries) {
    s5.addRow(entry.row);
  }

  styleFieldworkSheet(s5, s5Cols, {
    freezeCols: 4,
    textColumns: ['surveyDate', 'stableId'],
    wrapColumns: ['address', 'humanFocus', 'pendingItems', 'notes'],
    dropdowns: {
      priority: FIELDWORK_PRIORITY_OPTIONS,
      locStatus: FIELDWORK_SURVEY_STEP_OPTIONS,
      hoursStatus: FIELDWORK_SURVEY_STEP_OPTIONS,
      priceStatus: FIELDWORK_SURVEY_STEP_OPTIONS,
      photoStatus: FIELDWORK_SURVEY_STEP_OPTIONS,
      tagStatus: FIELDWORK_SURVEY_STEP_OPTIONS,
      reviewStatus: FIELDWORK_SURVEY_STEP_OPTIONS,
      overallStatus: FIELDWORK_OVERALL_STATUS_OPTIONS,
    },
    extraRows: 40,
  });

  s5.addConditionalFormatting({
    ref: `A3:A${s5.rowCount + 40}`,
    rules: [
      {
        type: 'cellIs',
        operator: 'equal',
        formulae: ['"高"'],
        priority: 1,
        style: {
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEE2E2' } },
          font: { color: { argb: 'FF991B1B' }, bold: true },
        },
      },
      {
        type: 'cellIs',
        operator: 'equal',
        formulae: ['"中"'],
        priority: 2,
        style: {
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEF9C3' } },
          font: { color: { argb: 'FF854D0E' }, bold: true },
        },
      },
      {
        type: 'cellIs',
        operator: 'equal',
        formulae: ['"低"'],
        priority: 3,
        style: {
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFDCFCE7' } },
          font: { color: { argb: 'FF166534' } },
        },
      },
    ],
  });

  const highPrioritySurveyCount = progressEntries.filter((e) => e.priorityRank === 0).length;

  return {
    workbook,
    dataHash,
    sheetNames: workbook.worksheets.map((ws) => ws.name),
    stats: {
      productionCount: input.restaurants.length,
      candidateCount: input.candidatesFile.candidates.length,
      totalRestaurants: input.restaurants.length + input.candidatesFile.candidates.length,
      officialTagCount: TAG_DICTIONARY_METADATA.length,
      coreNonCuisineTagCount: CORE_NON_CUISINE_TAGS.length,
      approvedSubcategoryCount: OFFICIAL_CUISINE_SUBCATEGORIES.length,
      deferredSubcategoryCount: DEFERRED_CUISINE_SUBCATEGORIES.length,
      archivedDecisionCount: ARCHIVED_NON_APPROVED_PROPOSALS.length,
      highPrioritySurveyCount,
    },
  };
}
