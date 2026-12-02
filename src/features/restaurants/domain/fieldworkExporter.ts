import ExcelJS from 'exceljs';
import type { Restaurant } from '../data/schema.ts';
import { TAG_DICTIONARY_METADATA, type ControlledTagCategory } from '../data/tagDictionary.ts';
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
  FIELDWORK_DEMO_ROW_MARKER,
  FIELDWORK_ENGINEERING_SCHEMA_VERSION,
  FIELDWORK_FORMAT_VERSION,
  FIELDWORK_OCR_REVIEW_STATUS_OPTIONS,
  FIELDWORK_OPERATING_STATUS_OPTIONS,
  FIELDWORK_OVERALL_STATUS_OPTIONS,
  FIELDWORK_PHOTO_LICENSE_OPTIONS,
  FIELDWORK_PHOTO_TYPE_OPTIONS,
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
} from './fieldworkSchema.ts';
import { getPublicMealRange } from './pricePolicy.ts';
import {
  DYNAMIC_SYSTEM_ATTRIBUTES,
  FIELDWORK_TAG_GROUPS,
  STUDENT_TAG_PROPOSALS,
} from './tagProposals.ts';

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
    proposalTagCount: number;
    highPrioritySurveyCount: number;
  };
}

interface FieldworkColumnDef {
  header: string;
  key: string;
  width: number;
  help: string;
  readOnly?: boolean;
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

const BORDER_THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

const FILL_HEADER_DEFAULT = 'FF1E293B';
const FILL_HEADER_CUISINE = 'FF1E3A5F';
const FILL_HEADER_FLAVOR = 'FF4C1D95';
const FILL_HEADER_OCCASION = 'FF065F46';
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

const HIGH_PRIORITY_ALLEY_KEYWORDS = ['七里香', '果真', '南方快炒', '隱客廳', '豪記滷味'];

function categoryToZhGroup(cat: ControlledTagCategory): string {
  if (cat === 'cuisine') return '料理類型';
  if (cat === 'flavor') return '口味特色';
  return '用餐情境';
}

function getTagHeaderLabel(cat: ControlledTagCategory, label: string): string {
  return `[${categoryToZhGroup(cat)}] ${label}`;
}

export function getTagMatrixColKey(cat: ControlledTagCategory, tagId: string): string {
  return `tag_${cat}_${tagId}`;
}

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
    extraRows?: number;
    enableAutoFilter?: boolean;
    demoRowNumbers?: readonly number[];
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
  helpRow.height = 32;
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
  columnDefs.forEach((col, i) => {
    colIndexByKey.set(col.key, i + 1);
    if (col.readOnly || col.hiddenTech) readOnlyCols.add(i + 1);
  });

  const dataStartRow = 3;
  const existingEndRow = Math.max(sheet.rowCount, dataStartRow);
  const extraRows = options.extraRows ?? 50;
  const endRow = existingEndRow + extraRows;
  const demoSet = new Set(options.demoRowNumbers ?? []);

  for (let r = dataStartRow; r <= endRow; r += 1) {
    const row = sheet.getRow(r);
    const isExistingRow = r <= sheet.rowCount;
    const isDemoRow = demoSet.has(r);
    for (let c = 1; c <= columnDefs.length; c += 1) {
      const cell = row.getCell(c);
      cell.font = FONT_BODY;
      cell.border = BORDER_THIN;
      cell.alignment = { vertical: 'top', horizontal: 'left' };
      const isLocked = isDemoRow || (isExistingRow && readOnlyCols.has(c));
      if (isDemoRow) {
        cell.fill = FILL_DEMO;
      } else if (isExistingRow && readOnlyCols.has(c)) {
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
        if (demoSet.has(r)) continue;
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

  if (options.enableAutoFilter !== false && columnDefs.length > 0) {
    const lastCol = sheet.getColumn(columnDefs.length).letter;
    sheet.autoFilter = `A1:${lastCol}${Math.max(sheet.rowCount, dataStartRow)}`;
  }

  // Soft passwordless protection guards read-only system columns while keeping editing/filtering/sorting seamless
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
  if (cat === 'flavor') return r.tags?.flavors.includes(tagId as never) ?? false;
  return r.tags?.occasions.includes(tagId as never) ?? false;
}

/**
 * Generates the student-friendly `CCU_Eats_人工資料蒐集版.xlsx` (6 worksheets)
 * directly from live JSON datasets without fabricating any prices, hours, or coordinates.
 */
export function buildFieldworkWorkbook(
  input: BuildFieldworkWorkbookInput,
): BuildFieldworkWorkbookResult {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CCU Eats Fieldwork Exporter';
  workbook.created = new Date();

  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const dataHash = computeDatasetHash(input.restaurants, input.candidatesFile);

  // =========================================================================
  // Sheet 0: 00_使用說明 (Friendly Student Guide + Verifiable Metadata)
  // =========================================================================
  const s0 = workbook.addWorksheet(FIELDWORK_SHEET_NAMES.GUIDE);
  s0.columns = [
    { header: '項目', key: 'item', width: 26 },
    { header: '內容與說明', key: 'value', width: 76 },
    { header: '備註', key: 'note', width: 32 },
  ];
  const guideRows = [
    ['fieldworkFormatVersion', FIELDWORK_FORMAT_VERSION, '系統版本識別（請勿修改）'],
    [
      'engineeringSchemaVersion',
      FIELDWORK_ENGINEERING_SCHEMA_VERSION,
      '對應工程版 Schema 版本（請勿修改）',
    ],
    ['exportedAt', exportedAt, '匯出時間（UTC ISO）'],
    ['dataHash', dataHash, '正式與候選資料指紋（偵測版本衝突用）'],
    ['gitCommit', input.gitCommit ?? 'unknown', '匯出當下程式碼版本'],
    ['——— 學生實地調查 5 步驟 ———', '', ''],
    [
      '步驟 1：挑選負責店家',
      '請先打開「05_調查進度」，優先挑選標記為「高」的店家並填入您的「調查負責人」姓名。',
      '大吃巷弄店與缺價正式店優先',
    ],
    [
      '步驟 2：更新基本資訊與店內價',
      '在「01_餐廳總表」填寫地址、電話、自然語言營業時間（例：週一至週五 11:00–14:00、17:00–20:00，六日公休）與店內一般一餐消費。',
      '嚴禁填寫 Uber Eats / Foodpanda 外送價！',
    ],
    [
      '步驟 3：勾選餐廳特色標籤',
      '在「02_餐廳特色」以中文下拉勾選「有 / 無 / 待確認 / 不適用」；未確認者保持空白或「待確認」，絕不憑空猜測。',
      '空白＝保留原值，不會誤刪資料',
    ],
    [
      '步驟 4：登記實拍菜單與照片',
      '不需抄寫整張菜單！拍完照後在「04_菜單與照片」登記檔名即可（命名範例：食凡_菜單_20261203_01.jpg）。',
      '照片連同 Excel 檔案一併交付即可',
    ],
    [
      '步驟 5：提出新標籤或新增店家',
      '新標籤請在「03_標籤管理」提出「新增提案」（不直接生效）；新店家直接填在「01_餐廳總表」最下方空白列即可，不需自編編號。',
      '新增店家一律先進候選，經產品負責人審核才上架',
    ],
    ['——— 重要安全與填寫規則 ———', '', ''],
    [
      '空白 vs. 清除規則',
      `空白儲存格代表「不修改原值」；若確定要清除某個既有欄位（例如店家確認無電話），請輸入「${FIELDWORK_CLEAR_TOKEN_ZH}」或「[CLEAR]」。`,
      '防止誤刪既有人工查證資料',
    ],
    [
      '店內實際價格政策',
      '僅收錄實地拍攝店內菜單、店家直接提供或官方門市店內價；未知就留空，絕不可由外送價反推或 AI 推估。',
      '轉換工具會自動阻斷外送／推估來源',
    ],
    [
      '多人分工合併規則',
      '不同同學可各自編輯同一版本匯出的 Excel；交回後系統會依穩定識別碼三方合併，同一欄位有衝突時會停下交由人工確認，絕不無聲覆蓋。',
      '請勿刪除或修改右側隱藏之技術識別欄',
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
      help: '【必填】店面招牌或官方完整名稱；新增店家直接填於表格最下方空白列',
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
      help: '【選填】地圖與清單用精簡店名（不含多餘分店括號，例：食凡）',
    },
    {
      header: '別名',
      key: 'aliases',
      width: 20,
      help: '【選填】學生常用俗稱或簡稱，多筆以「|」分隔',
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
      help: '【可編輯】完整門牌地址（例：嘉義縣民雄鄉三興村神農路58號）',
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
      help: '【自然語言】例：每天 11:00–20:00｜週一至週五 11:00–14:00、17:00–20:00，六日公休｜週二公休，其餘 17:00–隔日 01:00',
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
      help: '【整數元】僅限店內實價！未知請留空，嚴禁填外送價',
    },
    {
      header: '一般一餐消費上限',
      key: 'priceMax',
      width: 15,
      help: '【整數元】僅限店內實價（飲料甜點填合理單次消費）',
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
      help: '【選填】店內招牌或學生常點品項，多筆以「、」或「|」分隔',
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
      help: '【可編輯】寒暑假備註、點餐方式、座位觀察或衝突說明',
    },
    {
      header: '是否申請正式收錄',
      key: 'promoteRequest',
      width: 16,
      help: '【中文下拉】候選或新店資料齊全時可選「是（待PO審核）」，不會自動公開',
    },
    {
      header: '缺漏與衝突提示',
      key: 'gapHint',
      width: 32,
      help: '【系統參考】自動列出目前缺漏與跨來源衝突項目',
      readOnly: true,
    },
    // Hidden technical columns (collapsed outline group, validated on import)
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
      // STRICT IN-STORE PRICE POLICY: ONLY populate if verified public in-store meal range exists (NEVER delivery!)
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
      // NEVER prefill delivery/research prices!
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
  // Sheet 2: 02_餐廳特色 (48 Restaurants x 27 Official Controlled Tag Matrix)
  // =========================================================================
  const s2Cols: FieldworkColumnDef[] = [
    {
      header: '餐廳名稱',
      key: 'name',
      width: 26,
      help: '【系統唯讀】對應 01_餐廳總表店名',
      readOnly: true,
    },
    { header: '生活圈', key: 'zone', width: 12, help: '【系統唯讀】所屬生活圈', readOnly: true },
    {
      header: '正式／候選狀態',
      key: 'recordStatus',
      width: 13,
      help: '【系統唯讀】正式已收錄 / 候選待查證',
      readOnly: true,
    },
    ...TAG_DICTIONARY_METADATA.map((tag): FieldworkColumnDef => ({
      header: getTagHeaderLabel(tag.category, tag.label),
      key: getTagMatrixColKey(tag.category, tag.tagId),
      width: 14,
      help: `【下拉】有/無/待確認/不適用｜${tag.assignmentCriteria}`,
      headerBg:
        tag.category === 'cuisine'
          ? FILL_HEADER_CUISINE
          : tag.category === 'flavor'
            ? FILL_HEADER_FLAVOR
            : FILL_HEADER_OCCASION,
    })),
    {
      header: '標籤備註',
      key: 'tagNote',
      width: 26,
      help: '【選填】補充實地判斷依據（例：現場確認有 6 人桌、有素食湯底）',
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
  ];
  const s2 = initFieldworkSheet(workbook, FIELDWORK_SHEET_NAMES.FEATURES, s2Cols);

  for (const r of input.restaurants) {
    const rowObj: Record<string, string> = {
      name: r.name,
      zone: enumZoneToZh(r.zone),
      recordStatus: '正式已收錄',
      tagNote: '',
      stableId: r.id,
      recordType: 'production',
    };
    for (const tag of TAG_DICTIONARY_METADATA) {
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
    const rowObj: Record<string, string> = {
      name: c.name,
      zone: enumZoneToZh(c.confirmedZone ?? c.candidateZone),
      recordStatus: '候選待查證',
      tagNote: '',
      stableId: cid,
      recordType: 'candidate',
    };
    for (const tag of TAG_DICTIONARY_METADATA) {
      rowObj[getTagMatrixColKey(tag.category, tag.tagId)] = '';
    }
    s2.addRow(rowObj);
  }

  const matrixDropdowns: Record<string, readonly string[]> = {};
  for (const tag of TAG_DICTIONARY_METADATA) {
    matrixDropdowns[getTagMatrixColKey(tag.category, tag.tagId)] = FIELDWORK_TAG_MATRIX_OPTIONS;
  }
  styleFieldworkSheet(s2, s2Cols, {
    freezeCols: 3,
    textColumns: ['stableId'],
    wrapColumns: ['tagNote'],
    dropdowns: matrixDropdowns,
    extraRows: 50,
  });

  // Conditional formatting + explicit status fill on matrix (color + text, NEVER color-only!)
  const firstTagCol = 4;
  const lastTagCol = firstTagCol + TAG_DICTIONARY_METADATA.length - 1;
  const firstTagLetter = s2.getColumn(firstTagCol).letter;
  const lastTagLetter = s2.getColumn(lastTagCol).letter;
  const matrixRef = `${firstTagLetter}3:${lastTagLetter}${s2.rowCount + 50}`;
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
  // Apply initial static fill for pre-populated "有" cells so immediate preview renders cleanly everywhere
  for (let r = 3; r <= s2.rowCount; r += 1) {
    for (let c = firstTagCol; c <= lastTagCol; c += 1) {
      const cell = s2.getRow(r).getCell(c);
      if (cell.value === '有') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        cell.font = { ...FONT_BODY, bold: true, color: { argb: 'FF166534' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
    }
  }

  // =========================================================================
  // Sheet 3: 03_標籤管理 (27 Active Official + 38 Proposals + 6 Dynamic Non-Tag Ref)
  // =========================================================================
  const s3Cols: FieldworkColumnDef[] = [
    {
      header: '標籤中文名稱',
      key: 'label',
      width: 22,
      help: '【必填】繁體中文標籤名稱；新提案請填於下方空白列',
    },
    {
      header: '分類',
      key: 'group',
      width: 16,
      help: '【中文下拉】料理類型 / 口味特色 / 用餐情境 / 學生需求 / 店內環境 / 飲食需求 / 付款方式 / 交通便利性',
    },
    { header: '定義', key: 'definition', width: 38, help: '【必填】清楚可理解之標籤定義' },
    {
      header: '判定條件',
      key: 'criteria',
      width: 42,
      help: '【必填】具體可驗證之實地判定標準（禁止主觀臆測）',
    },
    {
      header: '同義詞',
      key: 'synonyms',
      width: 24,
      help: '【選填】常見別名，多筆以「、」分隔，供避免重複提案',
    },
    { header: '適用情境', key: 'scenarios', width: 26, help: '【選填】學生實際覓食情境說明' },
    {
      header: '是否為系統動態屬性',
      key: 'isDynamic',
      width: 18,
      help: '【中文下拉】系統動態屬性（如百元內／目前營業中）禁止建為靜態標籤',
    },
    {
      header: '審核狀態',
      key: 'reviewStatus',
      width: 18,
      help: '【系統參考】正式啟用 / 待PO審核提案 / 系統動態屬性（不建標籤）',
      readOnly: true,
    },
    {
      header: '使用次數',
      key: 'usageCount',
      width: 11,
      help: '【系統統計】目前正式餐廳套用家數',
      readOnly: true,
    },
    {
      header: '人工操作',
      key: 'action',
      width: 14,
      help: '【中文下拉】保留 / 修改 / 新增提案 / 合併提案 / 停用提案（刪列不會刪除正式標籤）',
    },
    {
      header: '人工備註',
      key: 'notes',
      width: 40,
      help: '【可編輯】語意重疊評估、合併目標或提案理由',
    },
    {
      header: '系統標籤代碼',
      key: 'tagKey',
      width: 24,
      help: '【技術欄位勿改】正式 category:tagId 或提案代碼',
      hiddenTech: true,
    },
  ];
  const s3 = initFieldworkSheet(workbook, FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT, s3Cols);

  // 27 official active tags
  for (const tag of TAG_DICTIONARY_METADATA) {
    const usageCount = input.restaurants.filter((r) =>
      restaurantHasOfficialTag(r, tag.category, tag.tagId),
    ).length;
    s3.addRow({
      label: tag.label,
      group: categoryToZhGroup(tag.category),
      definition: tag.definition,
      criteria: tag.assignmentCriteria,
      synonyms: tag.synonyms.join('、'),
      scenarios: tag.category === 'occasion' ? '依時段／聚餐情境篩選' : '依料理與風味特徵篩選',
      isDynamic: '否',
      reviewStatus: '正式啟用',
      usageCount,
      action: '保留',
      notes:
        tag.assignmentMode === 'semi_auto'
          ? '半自動對照營業時間，仍須人工確認'
          : '既有正式受控標籤',
      tagKey: `${tag.category}:${tag.tagId}`,
    });
  }

  // 38 student-need proposals (strictly pending PO approval!)
  for (const prop of STUDENT_TAG_PROPOSALS) {
    s3.addRow({
      label: prop.label,
      group: prop.group,
      definition: prop.definition,
      criteria: prop.assignmentCriteria,
      synonyms: prop.synonyms.join('、'),
      scenarios: prop.applicableScenarios,
      isDynamic: '否',
      reviewStatus: '待PO審核提案',
      usageCount: 0,
      action: prop.overlapWithOfficialTag ? '合併提案' : '新增提案',
      notes: prop.overlapWithOfficialTag
        ? `重疊比對：${prop.overlapWithOfficialTag}｜${prop.governanceNote}`
        : prop.governanceNote,
      tagKey: prop.proposalId,
    });
  }

  // 6 dynamic system attributes (reference rows — prohibited from static tags)
  const dynamicDemoRows: number[] = [];
  for (const dyn of DYNAMIC_SYSTEM_ATTRIBUTES) {
    const row = s3.addRow({
      label: dyn.label,
      group: '用餐情境',
      definition: dyn.definition,
      criteria: `由系統依「${dyn.computedFrom}」動態計算，不可設為永久人工標籤`,
      synonyms: '',
      scenarios: '未來搜尋／篩選動態計算',
      isDynamic: '是（動態計算，不建靜態標籤）',
      reviewStatus: '系統動態屬性（禁止建為靜態標籤）',
      usageCount: 0,
      action: '保留',
      notes: '參考提醒列：請勿將此類動態條件提出為靜態標籤',
      tagKey: `dynamic:${dyn.label}`,
    });
    dynamicDemoRows.push(row.number);
  }

  styleFieldworkSheet(s3, s3Cols, {
    freezeCols: 2,
    textColumns: ['tagKey'],
    wrapColumns: ['definition', 'criteria', 'synonyms', 'scenarios', 'notes'],
    dropdowns: {
      group: FIELDWORK_TAG_GROUPS,
      isDynamic: ['否', '是（動態計算，不建靜態標籤）'],
      action: FIELDWORK_TAG_ACTION_OPTIONS,
    },
    extraRows: 30,
    demoRowNumbers: dynamicDemoRows,
  });

  // =========================================================================
  // Sheet 4: 04_菜單與照片 (Photo Registry + Simple Optional In-Store Dish Entry)
  // =========================================================================
  const s4Cols: FieldworkColumnDef[] = [
    {
      header: '餐廳名稱',
      key: 'restaurantName',
      width: 26,
      help: '【必填】請填與 01_餐廳總表 相同之店名（同一家店可填多列）',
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
      help: '【選填】免抄整張菜單；必要時可隨手補充重點單品名稱',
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
      help: '【技術欄位勿改】系統轉換自動比對補填',
      hiddenTech: true,
    },
  ];
  const s4 = initFieldworkSheet(workbook, FIELDWORK_SHEET_NAMES.MENU_PHOTOS, s4Cols);

  // Row 3: Clearly labeled demonstration row (auto-skipped by converter!)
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

  // Include any already-recorded authorized photos if present in production JSON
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
    extraRows: 60,
    demoRowNumbers: [demoRow.number],
  });

  // =========================================================================
  // Sheet 5: 05_調查進度 (All 48 Restaurants Prioritized by Real Data Gaps)
  // =========================================================================
  const s5Cols: FieldworkColumnDef[] = [
    {
      header: '調查優先級',
      key: 'priority',
      width: 12,
      help: '【中文下拉】高 / 中 / 低（自動依資料缺漏與巷弄優先順序排定）',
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
      header: '待確認事項',
      key: 'pendingItems',
      width: 36,
      help: '【系統彙整】依實際 JSON 缺漏產生，避免重複抄寫',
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
      header: '標籤調查狀態',
      key: 'tagStatus',
      width: 14,
      help: '【中文下拉】待調查 / 進行中 / 待複核 / 已完成',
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
    const hasPublicPrice = Boolean(getPublicMealRange(r));
    const hasVerifiedHours = r.openingHours?.status === 'verified';
    const hasVerifiedLoc =
      r.provenance.fieldSources?.address?.verificationStatus !== 'conflict' && Boolean(r.address);
    const hasPhotos = (r.menu?.menuPhotos?.length ?? 0) > 0;

    progressEntries.push({
      priorityRank: priority === '高' ? 0 : priority === '中' ? 1 : 2,
      row: {
        priority,
        zone: enumZoneToZh(r.zone),
        name: r.name,
        address: r.address ?? '待確認地址',
        googleMapsUrl: r.contact.googleMapsUrl ?? r.contact.externalMapUrl ?? '',
        recordStatus: '正式已收錄',
        assignee: '',
        pendingItems: missingItems.join('、') || '定期複查即可',
        locStatus: hasVerifiedLoc ? '已完成' : '待調查',
        hoursStatus: hasVerifiedHours ? '已完成' : '待調查',
        priceStatus: hasPublicPrice ? '已完成' : '待調查',
        photoStatus: hasPhotos ? '已完成' : '待調查',
        tagStatus: (r.tags?.cuisines.length ?? 0) > 0 ? '待複核' : '待調查',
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
    progressEntries.push({
      priorityRank: priority === '高' ? 0 : priority === '中' ? 1 : 2,
      row: {
        priority,
        zone: enumZoneToZh(c.confirmedZone ?? c.candidateZone),
        name: c.name,
        address: c.knownInfo?.addressHint ?? '待實地確認地址',
        googleMapsUrl: '',
        recordStatus: '候選待查證',
        assignee: '',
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
    freezeCols: 3,
    textColumns: ['surveyDate', 'stableId'],
    wrapColumns: ['address', 'pendingItems', 'notes'],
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

  // Conditional formatting on Priority column (Col A) in 05_調查進度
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
      proposalTagCount: STUDENT_TAG_PROPOSALS.length,
      highPrioritySurveyCount,
    },
  };
}
