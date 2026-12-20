import ExcelJS from 'exceljs';
import {
  CAMPUS_ZONE_LABELS,
  PUBLIC_PRICE_SOURCE_TYPES,
  type DiningZone,
  type Restaurant,
  type WeekdayKey,
} from '../data/schema.ts';
import {
  TAG_DICTIONARY_METADATA,
  getCuisineLabel,
  getCuisineSubcategoryLabel,
  getFeatureLabel,
  getFlavorLabel,
  getOccasionLabel,
} from '../data/tagDictionary.ts';
import { validateRestaurantDataset } from './dataValidator.ts';
import { getPublicMealRange } from './pricePolicy.ts';
import {
  EXCEL_CLEAR_TOKEN,
  EXCEL_HELP_ROW_MARKER,
  EXCEL_SCHEMA_VERSION,
  EXCEL_SHEET_NAMES,
  TRANSPORT_MODE_LABELS,
  WEEKDAY_LABELS,
  computeDatasetHash,
  formatAddonOptions,
  formatExcelBoolean,
  formatExtraTimeSlots,
  formatSpecOptions,
  formatSpecialDates,
  generateCandidateId,
  type InternalPriceResearchFile,
  type PendingCandidatesFile,
} from './excelSchema.ts';

export interface BuildWorkbookInput {
  restaurants: readonly Restaurant[];
  diningZones: readonly DiningZone[];
  candidatesFile: PendingCandidatesFile;
  internalPriceResearch?: InternalPriceResearchFile | null;
  gitCommit?: string;
  exportedAt?: string;
  now?: Date;
}

export interface BuildWorkbookResult {
  workbook: ExcelJS.Workbook;
  dataHash: string;
  sheetNames: string[];
  validationSummary: ReturnType<typeof validateRestaurantDataset>;
}

interface SheetColumnDef {
  header: string;
  key: string;
  width: number;
  help: string;
  readOnly?: boolean;
}

const STATUS_STYLES = {
  green: { fill: 'FFDCFCE7', font: 'FF166534' },
  blue: { fill: 'FFDBEAFE', font: 'FF1E40AF' },
  yellow: { fill: 'FFFEF9C3', font: 'FF854D0E' },
  orange: { fill: 'FFFFEDD5', font: 'FF9A3412' },
  red: { fill: 'FFFEE2E2', font: 'FF991B1B' },
  gray: { fill: 'FFF3F4F6', font: 'FF4B5563' },
} as const;

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E293B' },
};

const HELP_ROW_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const READONLY_COL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' },
};

const HEADER_FONT: Partial<ExcelJS.Font> = {
  name: 'Noto Sans TC',
  size: 10,
  bold: true,
  color: { argb: 'FFFFFFFF' },
};

const HELP_FONT: Partial<ExcelJS.Font> = {
  name: 'Noto Sans TC',
  size: 9,
  italic: true,
  color: { argb: 'FF475569' },
};

const BODY_FONT: Partial<ExcelJS.Font> = {
  name: 'Noto Sans TC',
  size: 10,
  color: { argb: 'FF111827' },
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

function classifyStatusColor(value: string): keyof typeof STATUS_STYLES | null {
  const v = value.trim().toLowerCase();
  if (!v || v === 'n/a' || v === '待補' || v === '待調查') return 'gray';
  if (
    [
      'field_verified',
      'verified',
      'field_menu_photo',
      'merchant_provided',
      'official_store_menu',
      'official_pickup_verified',
      'in_store_verified',
      'verified_place',
      'open',
      'suitable',
      'convenient',
      'self_captured',
      'official_authorized',
      'cc_licensed',
      'active',
      'existing',
      '已完成',
      'po核准升格',
    ].includes(v)
  ) {
    return 'green';
  }
  if (
    [
      'web_verified',
      'query_fallback',
      'moderate',
      'manual_override',
      'verified_local_info',
      'recent_public_in_store_ref',
      'team_reviewed',
      '進行中',
      '已完成待回寫',
    ].includes(v)
  ) {
    return 'blue';
  }
  if (
    [
      'delivery_reference',
      'estimated',
      'limited',
      'pending_review',
      'ready_for_batch_2',
      'auto_assigned',
      'proposed',
      'semi_auto',
      '申請升格待po審核',
    ].includes(v)
  ) {
    return 'yellow';
  }
  if (
    [
      'unverified',
      'unknown',
      'pending_field_check',
      'pending_coordinates',
      'pending_operating_status',
      'boundary_review',
      'coordinate_fallback',
      'needs_review',
      'manual',
      'outdated_menu',
      'online_unverified',
      '店內價格待更新',
    ].includes(v)
  ) {
    return 'orange';
  }
  if (
    [
      'conflict',
      'temporarily_closed',
      'permanently_closed',
      'inconvenient',
      'unsuitable',
      'high',
      'ai_estimated',
      '已確認歇業',
    ].includes(v)
  ) {
    return 'red';
  }
  return null;
}

function applyStatusCellStyle(cell: ExcelJS.Cell, text: string): void {
  const tone = classifyStatusColor(text);
  if (!tone) return;
  const style = STATUS_STYLES[tone];
  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: style.fill },
  };
  cell.font = {
    ...BODY_FONT,
    bold: tone === 'red' || tone === 'green',
    color: { argb: style.font },
  };
}

function initTableSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  columnDefs: readonly SheetColumnDef[],
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = columnDefs.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));

  // Row 2: Friendly Traditional Chinese explanation & read-only/editable permissions row
  const helpRowValues: Record<string, string> = {};
  columnDefs.forEach((c, idx) => {
    const prefix = idx === 0 ? `${EXCEL_HELP_ROW_MARKER} ` : '';
    helpRowValues[c.key] = `${prefix}${c.help}`;
  });
  sheet.addRow(helpRowValues);
  return sheet;
}

function styleTableSheet(
  sheet: ExcelJS.Worksheet,
  columnDefs: readonly SheetColumnDef[],
  options: {
    statusColumns?: readonly string[];
    textColumns?: readonly string[];
    coordColumns?: readonly string[];
    currencyColumns?: readonly string[];
    wrapColumns?: readonly string[];
    dropdowns?: Record<string, readonly string[]>;
    freezeRows?: number;
    freezeCols?: number;
    enableAutoFilter?: boolean;
    extraValidationRows?: number;
  } = {},
): void {
  const freezeRows = options.freezeRows ?? 2;
  const freezeCols = options.freezeCols ?? 0;
  sheet.views = [{ state: 'frozen', ySplit: freezeRows, xSplit: freezeCols }];

  // Style Header Row (Row 1)
  const headerRow = sheet.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = THIN_BORDER;
  });

  // Style Help Row (Row 2) when freezeRows >= 2
  if (freezeRows >= 2) {
    const helpRow = sheet.getRow(2);
    helpRow.height = 30;
    helpRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.fill = HELP_ROW_FILL;
      cell.font = HELP_FONT;
      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      cell.border = THIN_BORDER;
    });
  }

  const colIndexByKey = new Map<string, number>();
  const readOnlyCols = new Set<number>();
  columnDefs.forEach((col, index) => {
    const colNum = index + 1;
    colIndexByKey.set(col.key, colNum);
    if (col.readOnly) readOnlyCols.add(colNum);
  });

  const dataStartRow = freezeRows + 1;
  const maxDataRow = Math.max(sheet.rowCount, dataStartRow);
  const extraRows = options.extraValidationRows ?? 50;
  const validationEndRow = maxDataRow + extraRows;

  // Header & help rows stay locked under soft sheet protection
  headerRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.protection = { locked: true };
  });
  if (freezeRows >= 2) {
    sheet.getRow(2).eachCell({ includeEmpty: true }, (cell) => {
      cell.protection = { locked: true };
    });
  }

  for (let r = dataStartRow; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    for (let colNumber = 1; colNumber <= columnDefs.length; colNumber += 1) {
      const cell = row.getCell(colNumber);
      cell.font = BODY_FONT;
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'top', horizontal: 'left' };
      const isReadOnlyCol = readOnlyCols.has(colNumber);
      if (isReadOnlyCol) {
        cell.fill = READONLY_COL_FILL;
      }
      cell.protection = { locked: isReadOnlyCol };
    }

    for (const key of options.wrapColumns ?? []) {
      const idx = colIndexByKey.get(key);
      if (idx) {
        row.getCell(idx).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
      }
    }
    for (const key of options.textColumns ?? []) {
      const idx = colIndexByKey.get(key);
      if (idx) {
        row.getCell(idx).numFmt = '@';
      }
    }
    for (const key of options.coordColumns ?? []) {
      const idx = colIndexByKey.get(key);
      if (idx) {
        row.getCell(idx).numFmt = '0.0000000';
      }
    }
    for (const key of options.currencyColumns ?? []) {
      const idx = colIndexByKey.get(key);
      if (idx) {
        row.getCell(idx).numFmt = '#,##0';
      }
    }
    for (const key of options.statusColumns ?? []) {
      const idx = colIndexByKey.get(key);
      if (idx) {
        const cell = row.getCell(idx);
        applyStatusCellStyle(cell, String(cell.value ?? ''));
      }
    }
  }

  // Pre-format +50 blank editable buffer rows so newly added rows inherit formats, borders & dropdowns
  if (options.dropdowns) {
    for (let r = maxDataRow + 1; r <= validationEndRow; r += 1) {
      const row = sheet.getRow(r);
      for (let colNumber = 1; colNumber <= columnDefs.length; colNumber += 1) {
        const cell = row.getCell(colNumber);
        cell.font = BODY_FONT;
        cell.border = THIN_BORDER;
        cell.alignment = { vertical: 'top', horizontal: 'left' };
        cell.protection = { locked: false };
      }
      for (const key of options.wrapColumns ?? []) {
        const idx = colIndexByKey.get(key);
        if (idx)
          row.getCell(idx).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
      }
      for (const key of options.textColumns ?? []) {
        const idx = colIndexByKey.get(key);
        if (idx) row.getCell(idx).numFmt = '@';
      }
      for (const key of options.coordColumns ?? []) {
        const idx = colIndexByKey.get(key);
        if (idx) row.getCell(idx).numFmt = '0.0000000';
      }
      for (const key of options.currencyColumns ?? []) {
        const idx = colIndexByKey.get(key);
        if (idx) row.getCell(idx).numFmt = '#,##0';
      }
    }

    for (const [key, values] of Object.entries(options.dropdowns)) {
      const idx = colIndexByKey.get(key);
      if (!idx || values.length === 0) continue;
      const formula = `"${values.join(',')}"`;
      for (let r = dataStartRow; r <= validationEndRow; r += 1) {
        sheet.getRow(r).getCell(idx).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [formula],
          showErrorMessage: true,
          errorTitle: '無效選項',
          error: `請從下拉選單選擇有效值（${values.join(' / ')}）`,
        };
      }
    }
  }

  // Full-table AutoFilter covering header + all data rows (Section 7 Item 1 fix)
  if (options.enableAutoFilter !== false && sheet.columnCount > 0) {
    const lastColLetter = sheet.getColumn(sheet.columnCount).letter;
    const filterEndRow = Math.max(sheet.rowCount, dataStartRow);
    sheet.autoFilter = `A1:${lastColLetter}${filterEndRow}`;
  }

  // Soft passwordless protection guards read-only system ID columns while allowing editing/filtering/sorting/inserting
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

  // Native Excel conditional formatting for status columns
  for (const key of options.statusColumns ?? []) {
    const idx = colIndexByKey.get(key);
    if (!idx) continue;
    const colLetter = sheet.getColumn(idx).letter;
    const ref = `${colLetter}${dataStartRow}:${colLetter}${validationEndRow}`;
    sheet.addConditionalFormatting({
      ref,
      rules: [
        {
          type: 'containsText',
          operator: 'containsText',
          text: 'conflict',
          priority: 1,
          style: {
            fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: STATUS_STYLES.red.fill } },
            font: { color: { argb: STATUS_STYLES.red.font }, bold: true },
          },
        },
        {
          type: 'containsText',
          operator: 'containsText',
          text: 'field_verified',
          priority: 2,
          style: {
            fill: {
              type: 'pattern',
              pattern: 'solid',
              bgColor: { argb: STATUS_STYLES.green.fill },
            },
            font: { color: { argb: STATUS_STYLES.green.font }, bold: true },
          },
        },
        {
          type: 'containsText',
          operator: 'containsText',
          text: 'field_menu_photo',
          priority: 3,
          style: {
            fill: {
              type: 'pattern',
              pattern: 'solid',
              bgColor: { argb: STATUS_STYLES.green.fill },
            },
            font: { color: { argb: STATUS_STYLES.green.font }, bold: true },
          },
        },
        {
          type: 'containsText',
          operator: 'containsText',
          text: '待更新',
          priority: 4,
          style: {
            fill: {
              type: 'pattern',
              pattern: 'solid',
              bgColor: { argb: STATUS_STYLES.orange.fill },
            },
            font: { color: { argb: STATUS_STYLES.orange.font } },
          },
        },
      ],
    });
  }
}

/**
 * Pure ExcelJS workbook generator (Excel Schema v2.0.0 — 15 canonical worksheets).
 * Strictly enforces CCU Eats In-Store Actual Price Policy, bilingual human-friendly headers,
 * PO approval guardrails, full candidate survey coverage, and isolated internal price research.
 */
export function buildCcuEatsWorkbook(input: BuildWorkbookInput): BuildWorkbookResult {
  const now = input.now ?? new Date();
  const exportedAt = input.exportedAt ?? now.toISOString();
  const gitCommit = input.gitCommit ?? 'local';
  const dataHash = computeDatasetHash(input.restaurants, input.candidatesFile);

  const validationSummary = validateRestaurantDataset({
    diningZonesRaw: input.diningZones,
    restaurantsRaw: input.restaurants,
    now,
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CCU Eats Data Pipeline (v2.0.0)';
  workbook.created = now;
  workbook.modified = now;

  // =========================================================================
  // Sheet 00: 00_使用說明
  // =========================================================================
  const s00 = workbook.addWorksheet(EXCEL_SHEET_NAMES.GUIDE);
  s00.columns = [
    { header: '項目鍵 (key)', key: 'key', width: 28 },
    { header: '設定值 / 說明 (value)', key: 'value', width: 78 },
    { header: '備註與操作指南 (note)', key: 'note', width: 52 },
  ];
  const guideRows: Array<{ key: string; value: string; note: string }> = [
    { key: 'excelSchemaVersion', value: EXCEL_SCHEMA_VERSION, note: '系統相容版本（請勿修改）' },
    { key: 'exportedAt', value: exportedAt, note: '本次匯出時間（ISO 8601）' },
    { key: 'gitCommit', value: gitCommit, note: '匯出時對應之 Git Commit' },
    { key: 'dataHash', value: dataHash, note: '防版本衝突 SHA-256 指紋（請勿修改）' },
    { key: 'publishedCount', value: String(input.restaurants.length), note: '正式公開餐廳家數' },
    {
      key: 'candidateCount',
      value: String(input.candidatesFile.candidates.length),
      note: '隔離候選餐廳家數（不進公開網站）',
    },
    {
      key: 'closedExcludedCount',
      value: String(input.candidatesFile.excludedClosed.length),
      note: '永久歇業排除家數',
    },
    {
      key: 'internalResearchCount',
      value: String(input.internalPriceResearch?.records.length ?? 0),
      note: '內部研究價格參考筆數（僅供 13 表對照，絕不進公開 dist/）',
    },
    {
      key: 'validationSummary',
      value: `${validationSummary.errors.length} Errors / ${validationSummary.warnings.length} Warnings`,
      note: '匯出時 pnpm validate:data 結果',
    },
    {
      key: 'RULE_PRICE_POLICY',
      value:
        '【店內實價政策】公開價格包含團隊整理 team_reviewed 等合規店內來源：field_menu_photo（實拍店內菜單）/ merchant_provided（店家提供）/ official_store_menu（官方門市菜單）/ official_pickup_verified（官方自取同價）/ recent_public_in_store_ref（近期公開店內參考）。',
      note: '嚴禁填入 Uber Eats / Foodpanda 外送價、過期菜單或 AI 推估價！外送參考已隔離於 13_內部研究價格參考，匯入工具會自動阻擋違規來源。',
    },
    {
      key: 'RULE_MEAL_EVAL',
      value:
        '【人工價格評估原則】一般一餐消費區間（priceMin–priceMax）代表學生買一份主餐或合理餐點組合的店內實付金額，不等於最低單點配料到最高價；非正餐（飲料／甜點）採合理單次消費區間，並請填寫 priceBasis 與 priceVerifiedAt。',
      note: '未知數值請保持空白，切勿在數字欄填寫「待確認」或 0。',
    },
    {
      key: 'RULE_3WAY_CELL',
      value: `【三態儲存格規則】空白＝維持原值不變更；輸入 ${EXCEL_CLEAR_TOKEN}＝明確清除可空欄位；填寫新值＝覆蓋更新。`,
      note: '空白格絕不會誤刪既有資料；灰色欄位（id / slug 等）為系統唯讀。',
    },
    {
      key: 'RULE_PO_APPROVAL',
      value:
        '【產品負責人確認機制】於 02_餐廳總表 新增餐廳或於 10_候選餐廳 申請升格時，須將 poApprovedPublish 設為 Y 才會進入正式公開清單；未核准者即使格式完整也會先暫存於 10_候選餐廳。',
      note: '杜絕未經產品負責人審核即自動公開。',
    },
    {
      key: 'RULE_PROTECTION',
      value:
        '【人工保護與穩定 ID】既有的 field_verified 紀錄不會被低可信度 web_verified 覆蓋；manual_override 生活圈需同為 manual_override 才可改；slug 鎖定不可變更；刪除整列會觸發防誤刪阻斷。',
      note: '詳見 docs/EXCEL_MAINTENANCE_GUIDE.md 與 14_填寫範例。',
    },
    {
      key: 'RULE_SURVEY_IMPORT',
      value:
        '【12_待實地調查 匯入說明】12 表為實地調查追蹤清單（預設不直接寫入正式 JSON）；實地完成後，請依「可匯入正式欄位」指引填入 02_餐廳總表、03_營業時間、04_菜單與餐點、05_餐廳標籤、07_交通與便利性、08_照片與授權或 09_資料來源。',
      note: '確保每一筆正式欄位異動皆通過嚴格 Schema 與店內價位防呆檢查。',
    },
    {
      key: 'ENUM_ZONES',
      value:
        'dachi=大吃｜zhongchi=中吃｜xiaochi=小吃｜on_campus=校內｜extended_area=延伸校園生活圈｜unclassified=待確認生活圈',
      note: '生活圈代碼對照（已提供下拉選單）',
    },
    {
      key: 'ENUM_VERIFY',
      value:
        'field_verified=已實地查證（最高保護）｜web_verified=公開來源交叉查證｜unverified=待查證｜conflict=來源衝突待覆核',
      note: '查證狀態對照（已提供下拉選單）',
    },
    {
      key: 'ENUM_OPERATING',
      value:
        'open=正常營運｜temporarily_closed=暫停營業｜permanently_closed=已歇業｜unverified=待查證',
      note: '營運狀態對照（已提供下拉選單）',
    },
    {
      key: 'CLI_COMMANDS',
      value:
        '匯出：pnpm export:data:xlsx ｜ 預覽差異：pnpm import:data:xlsx --input exports/CCU_Eats_餐廳資料總表.xlsx --dry-run ｜ 正式寫入：加 --apply',
      note: '每次修改後請先執行 --dry-run 檢視完整差異報告。',
    },
  ];
  for (const r of guideRows) s00.addRow(r);
  styleTableSheet(
    s00,
    [
      { header: '項目鍵 (key)', key: 'key', width: 28, help: '' },
      { header: '設定值 / 說明 (value)', key: 'value', width: 78, help: '' },
      { header: '備註與操作指南 (note)', key: 'note', width: 52, help: '' },
    ],
    {
      freezeRows: 1,
      enableAutoFilter: false,
      wrapColumns: ['value', 'note'],
      textColumns: ['key', 'value'],
      extraValidationRows: 0,
    },
  );

  // =========================================================================
  // Sheet 01: 01_資料完整度總覽 (Read-Only Dashboard)
  // =========================================================================
  const s01Cols: SheetColumnDef[] = [
    { header: '餐廳編號 (id)', key: 'id', width: 24, help: '[系統唯讀] 穩定主鍵', readOnly: true },
    {
      header: '餐廳名稱 (name)',
      key: 'name',
      width: 28,
      help: '[系統唯讀] 正式名稱',
      readOnly: true,
    },
    { header: '生活圈 (zone)', key: 'zone', width: 12, help: '[系統唯讀]', readOnly: true },
    {
      header: '整體查證狀態 (verificationStatus)',
      key: 'verificationStatus',
      width: 18,
      help: '[系統唯讀]',
      readOnly: true,
    },
    {
      header: '店內價位狀態 (priceStatus)',
      key: 'priceStatus',
      width: 18,
      help: '[系統唯讀] 僅計入合規店內價',
      readOnly: true,
    },
    {
      header: '營業時間狀態 (hoursStatus)',
      key: 'hoursStatus',
      width: 16,
      help: '[系統唯讀]',
      readOnly: true,
    },
    {
      header: '菜單品項／已定價數 (menuStats)',
      key: 'menuStats',
      width: 20,
      help: '[系統唯讀] 總品項 / 店內已定價',
      readOnly: true,
    },
    {
      header: '授權照片數 (photoCount)',
      key: 'photoCount',
      width: 14,
      help: '[系統唯讀]',
      readOnly: true,
    },
    {
      header: '待補缺漏摘要 (missingSummary)',
      key: 'missingSummary',
      width: 46,
      help: '[系統唯讀] 自動彙整缺漏',
      readOnly: true,
    },
  ];
  const s01 = initTableSheet(workbook, EXCEL_SHEET_NAMES.SUMMARY, s01Cols);
  for (const r of input.restaurants) {
    const publicRange = getPublicMealRange(r);
    const totalItems = r.menu?.items.length ?? 0;
    const pricedItems =
      r.menu?.items.filter(
        (i) =>
          i.price !== null &&
          i.priceSource &&
          PUBLIC_PRICE_SOURCE_TYPES.includes(
            i.priceSource as (typeof PUBLIC_PRICE_SOURCE_TYPES)[number],
          ),
      ).length ?? 0;
    const photoCount = r.photos.length + (r.menu?.menuPhotos.length ?? 0);
    const missing: string[] = [];
    if (!publicRange) missing.push('店內價位待更新');
    if (!r.openingHours || r.openingHours.status === 'unknown') missing.push('營業時間未知');
    else if (r.openingHours.status === 'conflict') missing.push('營業時段有來源衝突');
    if (pricedItems === 0) missing.push('菜單店內價待補');
    if (photoCount === 0) missing.push('尚無授權照片');
    if (!r.contact.googlePlaceId) missing.push('未核對 Google Place ID');
    if (r.provenance.conflictNotes.length > 0) missing.push('有門牌/細節衝突');

    s01.addRow({
      id: r.id,
      name: r.name,
      zone: CAMPUS_ZONE_LABELS[r.zone],
      verificationStatus: r.provenance.verificationStatus,
      priceStatus: publicRange ? publicRange.priceSource : '店內價格待更新',
      hoursStatus: r.openingHours?.status ?? 'unknown',
      menuStats: `${totalItems} 項 / ${pricedItems} 項有店內價`,
      photoCount,
      missingSummary: missing.length > 0 ? missing.join('、') : '核心欄位已完備',
    });
  }
  styleTableSheet(s01, s01Cols, {
    freezeRows: 2,
    freezeCols: 2,
    statusColumns: ['verificationStatus', 'priceStatus', 'hoursStatus'],
    wrapColumns: ['missingSummary'],
    extraValidationRows: 0,
  });

  // =========================================================================
  // Sheet 02: 02_餐廳總表
  // =========================================================================
  const s02Cols: SheetColumnDef[] = [
    {
      header: '餐廳編號 (id)',
      key: 'id',
      width: 24,
      help: '[系統唯讀] 穩定主鍵（新增留空自動產生）',
      readOnly: true,
    },
    {
      header: '網址代碼 (slug)',
      key: 'slug',
      width: 22,
      help: '[系統唯讀] 既有不可改（新增請填小寫英文連字號）',
      readOnly: true,
    },
    {
      header: '正式完整名稱 (name)',
      key: 'name',
      width: 28,
      help: '[可編輯][必填] 正式完整名稱（含分店，用於詳細頁與 Google Maps 導航）',
    },
    {
      header: '精簡顯示名稱 (displayName)',
      key: 'displayName',
      width: 20,
      help: '[可編輯] 地圖標記、首頁清單與快速預覽用簡潔名稱（逐家人工設定，留空時沿用正式名稱）',
    },
    {
      header: '別稱 (aliases)',
      key: 'aliases',
      width: 22,
      help: '[可編輯] 搜尋用別稱，多個以 | 分隔（空白不覆寫）',
    },
    {
      header: '營運狀態 (operatingStatus)',
      key: 'operatingStatus',
      width: 18,
      help: '[下拉選單] open/temporarily_closed/permanently_closed/unverified',
    },
    {
      header: '生活圈 (zone)',
      key: 'zone',
      width: 16,
      help: '[下拉選單] dachi/zhongchi/xiaochi/on_campus/extended_area',
    },
    {
      header: '生活圈判定方式 (zoneMethod)',
      key: 'zoneMethod',
      width: 18,
      help: '[下拉選單] 人工指定請選 manual_override',
    },
    {
      header: '生活圈狀態 (zoneStatus)',
      key: 'zoneStatus',
      width: 16,
      help: '[系統唯讀] 自動依規則更新',
      readOnly: true,
    },
    {
      header: '地址 (address)',
      key: 'address',
      width: 34,
      help: '[可編輯] 完整嘉義縣民雄鄉門牌地址',
    },
    {
      header: '經度 (lng)',
      key: 'lng',
      width: 17,
      help: '商家地標已確認時不回寫。台灣東經約 120.46–120.49',
    },
    {
      header: '緯度 (lat)',
      key: 'lat',
      width: 17,
      help: '商家地標已確認時不回寫。台灣北緯約 23.54–23.57',
    },
    {
      header: '電話 (phone)',
      key: 'phone',
      width: 16,
      help: '[可編輯][文字] 例 05-272-2299（保留前導 0）',
    },
    {
      header: 'Google Place ID (googlePlaceId)',
      key: 'googlePlaceId',
      width: 26,
      help: '[可編輯] 僅填已實地查證之 Place ID，嚴禁捏造',
    },
    {
      header: 'Google Maps 網址 (googleMapsUrl)',
      key: 'googleMapsUrl',
      width: 36,
      help: '[可編輯] 官方商家搜尋／連結',
    },
    {
      header: '地圖驗證狀態 (googleMapsVerificationStatus)',
      key: 'googleMapsVerificationStatus',
      width: 22,
      help: '[下拉選單] verified_place / query_fallback / needs_review',
    },
    {
      header: '官方網站 (officialUrl)',
      key: 'officialUrl',
      width: 30,
      help: '[可編輯] 官方網站或 FB/IG（須 https://）',
    },
    {
      header: '線上點餐連結 (orderingUrl)',
      key: 'orderingUrl',
      width: 30,
      help: '[可編輯] 官方點餐頁（須 https://）',
    },
    {
      header: '店內最低餐點價 (minItemPrice)',
      key: 'minItemPrice',
      width: 16,
      help: '[可編輯][數字] 店內最低單品正整數，未知留空',
    },
    {
      header: '一般一餐下限 (priceMin)',
      key: 'priceMin',
      width: 15,
      help: '[可編輯][數字] 學生一般一餐店內下限，未知留空',
    },
    {
      header: '一般一餐上限 (priceMax)',
      key: 'priceMax',
      width: 15,
      help: '[可編輯][數字] 學生一般一餐店內上限，未知留空',
    },
    {
      header: '價格來源類型 (priceSource)',
      key: 'priceSource',
      width: 24,
      help: '[下拉選單] 包含團隊整理 team_reviewed 等合規店內來源（嚴禁外送價！）',
    },
    {
      header: '價格評估依據 (priceBasis)',
      key: 'priceBasis',
      width: 32,
      help: '[可編輯] 例：實拍菜單，一份主餐加飲料約 $80–$120',
    },
    {
      header: '價格查證日期 (priceVerifiedAt)',
      key: 'priceVerifiedAt',
      width: 16,
      help: '[可編輯] YYYY-MM-DD',
    },
    {
      header: '價格查證狀態 (priceVerificationStatus)',
      key: 'priceVerificationStatus',
      width: 18,
      help: '[下拉選單] field_verified/web_verified/unverified/conflict',
    },
    {
      header: '價格人工審查備註 (priceReviewNote)',
      key: 'priceReviewNote',
      width: 28,
      help: '[人工覆核] PO 評估與核對備註',
    },
    {
      header: '價格公開備註 (priceNote)',
      key: 'priceNote',
      width: 28,
      help: '[可編輯] 顯示於詳情頁之消費說明（如內用免費加湯）',
    },
    {
      header: '營業時間摘要 (hoursSummary)',
      key: 'hoursSummary',
      width: 32,
      help: '[可編輯] 列表與預覽顯示之精簡時段文字',
    },
    {
      header: '營業時間狀態 (openingHoursStatus)',
      key: 'openingHoursStatus',
      width: 18,
      help: '[下拉選單] verified/estimated/unknown/conflict',
    },
    {
      header: '是否宵夜 (servesLateNight)',
      key: 'servesLateNight',
      width: 14,
      help: '[下拉選單] Y / N（未知留空）',
    },
    {
      header: '多人聚餐適性 (groupDiningStatus)',
      key: 'groupDiningStatus',
      width: 18,
      help: '[下拉選單] suitable/limited/unsuitable/unknown',
    },
    {
      header: '聚餐座位備註 (groupDiningHint)',
      key: 'groupDiningHint',
      width: 28,
      help: '[可編輯] 例：空間寬敞可併桌',
    },
    {
      header: '招牌品項 (signatureDishes)',
      key: 'signatureDishes',
      width: 28,
      help: '[可編輯] 多道以 | 分隔',
    },
    {
      header: '整體查證狀態 (verificationStatus)',
      key: 'verificationStatus',
      width: 18,
      help: '[下拉選單] field_verified 受保護不被低信任覆蓋',
    },
    {
      header: '最後查證日期 (lastVerifiedAt)',
      key: 'lastVerifiedAt',
      width: 16,
      help: '[可編輯] YYYY-MM-DD',
    },
    {
      header: '主要資料來源 (sourceLabel)',
      key: 'sourceLabel',
      width: 28,
      help: '[可編輯] 簡述主要查證依據',
    },
    {
      header: '待確認衝突備註 (conflictNotes)',
      key: 'conflictNotes',
      width: 36,
      help: '[可編輯] 多筆以 | 分隔',
    },
    {
      header: 'PO核准公開 (poApprovedPublish)',
      key: 'poApprovedPublish',
      width: 16,
      help: '[人工覆核] 新增餐廳須為 Y 始可上架，否則暫存候選區',
    },
  ];
  const s02 = initTableSheet(workbook, EXCEL_SHEET_NAMES.RESTAURANTS, s02Cols);
  for (const r of input.restaurants) {
    const publicRange = getPublicMealRange(r);
    s02.addRow({
      id: r.id,
      slug: r.slug,
      name: r.name,
      displayName: r.displayName ?? '',
      aliases: r.aliases.join(' | '),
      operatingStatus: r.operatingStatus,
      zone: r.zone,
      zoneMethod: r.zoneAssignment?.method ?? '',
      zoneStatus: r.zoneAssignment?.status ?? '',
      address: r.address ?? '',
      lng: r.coordinates.lng,
      lat: r.coordinates.lat,
      phone: r.contact.phone ?? '',
      googlePlaceId: r.contact.googlePlaceId ?? '',
      googleMapsUrl: r.contact.googleMapsUrl ?? r.contact.externalMapUrl ?? '',
      googleMapsVerificationStatus: r.contact.googleMapsVerificationStatus ?? '',
      officialUrl: r.contact.officialUrl ?? '',
      orderingUrl: r.contact.orderingUrl ?? '',
      minItemPrice: publicRange ? (r.pricing?.minItemPrice ?? '') : '',
      priceMin: publicRange ? publicRange.min : '',
      priceMax: publicRange ? publicRange.max : '',
      priceSource: publicRange ? publicRange.priceSource : '',
      priceBasis: publicRange ? (publicRange.basis ?? '') : '',
      priceVerifiedAt: publicRange ? (publicRange.updatedAt ?? '') : '',
      priceVerificationStatus: publicRange
        ? (publicRange.verificationStatus ?? '')
        : (r.provenance.fieldSources?.pricing?.verificationStatus ?? ''),
      priceReviewNote: r.pricing?.typicalMealRange?.reviewNote ?? '',
      priceNote: publicRange ? (r.pricing?.priceNote ?? '') : '',
      hoursSummary: r.hoursSummary ?? '',
      openingHoursStatus: r.openingHours?.status ?? 'unknown',
      servesLateNight: formatExcelBoolean(r.servesLateNight),
      groupDiningStatus:
        r.groupDining?.status ??
        (r.groupDiningSuitable === true
          ? 'suitable'
          : r.groupDiningSuitable === false
            ? 'unsuitable'
            : 'unknown'),
      groupDiningHint: r.groupDining?.hint ?? '',
      signatureDishes: r.signatureDishes.join(' | '),
      verificationStatus: r.provenance.verificationStatus,
      lastVerifiedAt: r.provenance.lastVerifiedAt ?? '',
      sourceLabel: r.provenance.sourceLabel,
      conflictNotes: r.provenance.conflictNotes.join(' | '),
      poApprovedPublish: 'Y',
    });
  }
  styleTableSheet(s02, s02Cols, {
    freezeRows: 2,
    freezeCols: 3,
    statusColumns: [
      'operatingStatus',
      'zoneStatus',
      'googleMapsVerificationStatus',
      'priceSource',
      'priceVerificationStatus',
      'openingHoursStatus',
      'groupDiningStatus',
      'verificationStatus',
    ],
    textColumns: ['id', 'slug', 'phone', 'lastVerifiedAt', 'priceVerifiedAt'],
    coordColumns: ['lng', 'lat'],
    currencyColumns: ['minItemPrice', 'priceMin', 'priceMax'],
    wrapColumns: [
      'address',
      'priceBasis',
      'priceReviewNote',
      'priceNote',
      'hoursSummary',
      'conflictNotes',
    ],
    dropdowns: {
      operatingStatus: ['open', 'temporarily_closed', 'permanently_closed', 'unverified'],
      zone: ['dachi', 'zhongchi', 'xiaochi', 'on_campus', 'extended_area', 'unclassified'],
      zoneMethod: [
        'manual_override',
        'verified_local_info',
        'geometry_match',
        'road_address_match',
        'campus_bounds_match',
        'needs_review',
      ],
      googleMapsVerificationStatus: [
        'verified_place',
        'query_fallback',
        'coordinate_fallback',
        'needs_review',
      ],
      priceSource: [...PUBLIC_PRICE_SOURCE_TYPES],
      priceVerificationStatus: ['field_verified', 'web_verified', 'unverified', 'conflict'],
      openingHoursStatus: ['verified', 'estimated', 'unknown', 'conflict'],
      servesLateNight: ['Y', 'N'],
      groupDiningStatus: ['suitable', 'limited', 'unsuitable', 'unknown'],
      verificationStatus: ['field_verified', 'web_verified', 'unverified', 'conflict'],
      poApprovedPublish: ['Y', 'N'],
    },
  });

  // =========================================================================
  // Sheet 03: 03_營業時間 (Supports 3+ slots, special dates, temporary closure)
  // =========================================================================
  const s03Cols: SheetColumnDef[] = [
    {
      header: '餐廳編號 (restaurantId)',
      key: 'restaurantId',
      width: 24,
      help: '[系統唯讀] 對應 02 表 id',
      readOnly: true,
    },
    {
      header: '餐廳名稱 (restaurantName)',
      key: 'restaurantName',
      width: 24,
      help: '[系統唯讀] 參考顯示',
      readOnly: true,
    },
    {
      header: '星期代碼 (weekday)',
      key: 'weekday',
      width: 12,
      help: '[系統唯讀] 0=週日 .. 6=週六',
      readOnly: true,
    },
    {
      header: '星期 (weekdayLabel)',
      key: 'weekdayLabel',
      width: 10,
      help: '[系統唯讀]',
      readOnly: true,
    },
    {
      header: '是否公休 (isClosed)',
      key: 'isClosed',
      width: 12,
      help: '[下拉選單] Y=當日公休 / N=營業 / 空白=未知',
    },
    {
      header: '第1段開門 (slot1Open)',
      key: 'slot1Open',
      width: 12,
      help: '[可編輯] HH:MM 例 07:00',
    },
    {
      header: '第1段打烊 (slot1Close)',
      key: 'slot1Close',
      width: 12,
      help: '[可編輯] 跨午夜例 02:00',
    },
    {
      header: '第2段開門 (slot2Open)',
      key: 'slot2Open',
      width: 12,
      help: '[可編輯] HH:MM 例 16:30',
    },
    {
      header: '第2段打烊 (slot2Close)',
      key: 'slot2Close',
      width: 12,
      help: '[可編輯] HH:MM 例 20:00',
    },
    {
      header: '第3段開門 (slot3Open)',
      key: 'slot3Open',
      width: 12,
      help: '[可編輯] 支援每日3段營業',
    },
    { header: '第3段打烊 (slot3Close)', key: 'slot3Close', width: 12, help: '[可編輯] HH:MM' },
    {
      header: '第4段起額外時段 (extraSlots)',
      key: 'extraSlots',
      width: 22,
      help: '[可編輯] 超過3段用 HH:MM-HH:MM | 分隔',
    },
    {
      header: '營業查證狀態 (status)',
      key: 'status',
      width: 14,
      help: '[下拉選單] verified/estimated/unknown/conflict',
    },
    {
      header: '臨時休業中 (tempClosed)',
      key: 'tempClosed',
      width: 12,
      help: '[下拉選單] Y/N（全店通用，填任一列即可）',
    },
    {
      header: '臨休起日 (tempClosedStart)',
      key: 'tempClosedStart',
      width: 14,
      help: '[可編輯] YYYY-MM-DD',
    },
    {
      header: '臨休迄日 (tempClosedEnd)',
      key: 'tempClosedEnd',
      width: 14,
      help: '[可編輯] YYYY-MM-DD',
    },
    {
      header: '臨休備註 (tempClosedNote)',
      key: 'tempClosedNote',
      width: 24,
      help: '[可編輯] 例：寒假店休／內部整修',
    },
    {
      header: '特殊日期營業 (specialDates)',
      key: 'specialDates',
      width: 34,
      help: '[可編輯] YYYY-MM-DD=說明=公休或HH:MM-HH:MM（多筆以 ; 分隔）',
    },
    {
      header: '公休日說明 (closedDaysLabel)',
      key: 'closedDaysLabel',
      width: 20,
      help: '[可編輯] 例：每週六公休',
    },
    {
      header: '寒暑假／備註 (seasonalNote)',
      key: 'seasonalNote',
      width: 26,
      help: '[可編輯] 寒暑假營業時間變動說明',
    },
    {
      header: '來源備註 (sourceNote)',
      key: 'sourceNote',
      width: 30,
      help: '[可編輯] 查證來源說明',
    },
  ];
  const s03 = initTableSheet(workbook, EXCEL_SHEET_NAMES.HOURS, s03Cols);
  const weekdayOrder: WeekdayKey[] = ['1', '2', '3', '4', '5', '6', '0'];
  for (const r of input.restaurants) {
    const oh = r.openingHours;
    const temp = oh?.temporaryClosure;
    const specialText = oh?.specialDates?.length ? formatSpecialDates(oh.specialDates) : '';
    weekdayOrder.forEach((day, idx) => {
      const slots = oh?.regular?.[day];
      const isClosed = slots === null ? '' : slots && slots.length === 0 ? 'Y' : slots ? 'N' : '';
      const extraSlots = slots && slots.length > 3 ? formatExtraTimeSlots(slots.slice(3)) : '';
      s03.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        weekday: day,
        weekdayLabel: WEEKDAY_LABELS[day],
        isClosed,
        slot1Open: slots?.[0]?.open ?? '',
        slot1Close: slots?.[0]?.close ?? '',
        slot2Open: slots?.[1]?.open ?? '',
        slot2Close: slots?.[1]?.close ?? '',
        slot3Open: slots?.[2]?.open ?? '',
        slot3Close: slots?.[2]?.close ?? '',
        extraSlots,
        status: oh?.status ?? 'unknown',
        // Show restaurant-level closure/specialDates cleanly on Monday row (idx === 0)
        tempClosed: idx === 0 && temp ? formatExcelBoolean(temp.isClosed) : '',
        tempClosedStart: idx === 0 && temp?.startDate ? temp.startDate : '',
        tempClosedEnd: idx === 0 && temp?.endDate ? temp.endDate : '',
        tempClosedNote: idx === 0 && temp?.note ? temp.note : '',
        specialDates: idx === 0 ? specialText : '',
        closedDaysLabel: idx === 0 ? (oh?.closedDaysLabel ?? '') : '',
        seasonalNote: idx === 0 ? (oh?.seasonalNote ?? '') : '',
        sourceNote: idx === 0 ? (oh?.sourceNote ?? '') : '',
      });
    });
  }
  styleTableSheet(s03, s03Cols, {
    freezeRows: 2,
    freezeCols: 4,
    statusColumns: ['status'],
    textColumns: [
      'weekday',
      'slot1Open',
      'slot1Close',
      'slot2Open',
      'slot2Close',
      'slot3Open',
      'slot3Close',
      'extraSlots',
      'tempClosedStart',
      'tempClosedEnd',
    ],
    wrapColumns: ['specialDates', 'tempClosedNote', 'seasonalNote', 'sourceNote'],
    dropdowns: {
      isClosed: ['Y', 'N'],
      status: ['verified', 'estimated', 'unknown', 'conflict'],
      tempClosed: ['Y', 'N'],
    },
  });

  // =========================================================================
  // Sheet 04: 04_菜單與餐點 (Enhanced: priceSource, specOptions, addonOptions, verificationStatus, reviewNote)
  // =========================================================================
  const s04Cols: SheetColumnDef[] = [
    {
      header: '餐廳編號 (restaurantId)',
      key: 'restaurantId',
      width: 24,
      help: '[可編輯][必填] 對應 02 表 id',
    },
    {
      header: '餐廳名稱 (restaurantName)',
      key: 'restaurantName',
      width: 24,
      help: '[系統唯讀] 參考顯示',
      readOnly: true,
    },
    {
      header: '品項編號 (itemId)',
      key: 'itemId',
      width: 24,
      help: '[可編輯][必填] 餐廳內唯一代碼（例 abao-egg-roll）',
    },
    {
      header: '餐點分類 (category)',
      key: 'category',
      width: 16,
      help: '[可編輯][必填] 例：主餐／蛋餅類／飲品',
    },
    { header: '餐點名稱 (name)', key: 'name', width: 24, help: '[可編輯][必填] 菜單正式品名' },
    {
      header: '店內實際價格 (price)',
      key: 'price',
      width: 15,
      help: '[可編輯][數字] 僅填店內實價正整數，未知留空（禁填外送價）',
    },
    {
      header: '價格來源類型 (priceSource)',
      key: 'priceSource',
      width: 24,
      help: '[下拉選單] 有填價格時必填 5 種合規店內來源',
    },
    {
      header: '規格與價格選項 (specOptions)',
      key: 'specOptions',
      width: 26,
      help: '[可編輯] 例：小碗:70 | 大碗:90',
    },
    {
      header: '加購價格選項 (addonOptions)',
      key: 'addonOptions',
      width: 26,
      help: '[可編輯] 例：加起司:+15 | 加蛋:+15',
    },
    {
      header: '餐點說明 (description)',
      key: 'description',
      width: 26,
      help: '[可編輯] 餐點內容簡述',
    },
    {
      header: '套餐備註 (comboNote)',
      key: 'comboNote',
      width: 22,
      help: '[可編輯] 例：加購紅茶折 $5',
    },
    { header: '是否招牌 (isSignature)', key: 'isSignature', width: 12, help: '[下拉選單] Y / N' },
    {
      header: '是否推薦 (isRecommended)',
      key: 'isRecommended',
      width: 12,
      help: '[下拉選單] Y / N',
    },
    {
      header: '推薦原因 (recommendationReason)',
      key: 'recommendationReason',
      width: 24,
      help: '[可編輯] 學生推薦亮點',
    },
    {
      header: '品項來源說明 (source)',
      key: 'source',
      width: 28,
      help: '[可編輯] 菜單拍攝／官方頁來源',
    },
    {
      header: '查證狀態 (verificationStatus)',
      key: 'verificationStatus',
      width: 16,
      help: '[下拉選單] field_verified/web_verified/unverified/conflict',
    },
    {
      header: '查證日期 (lastVerifiedAt)',
      key: 'lastVerifiedAt',
      width: 14,
      help: '[可編輯] YYYY-MM-DD',
    },
    {
      header: '人工審查備註 (reviewNote)',
      key: 'reviewNote',
      width: 32,
      help: '[人工覆核] 價目核對或停售備註',
    },
  ];
  const s04 = initTableSheet(workbook, EXCEL_SHEET_NAMES.MENU, s04Cols);
  for (const r of input.restaurants) {
    for (const item of r.menu?.items ?? []) {
      s04.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        itemId: item.id,
        category: item.category,
        name: item.name,
        price: item.price ?? '',
        priceSource: item.priceSource ?? '',
        specOptions: formatSpecOptions(item.options),
        addonOptions: formatAddonOptions(item.options),
        description: item.description ?? '',
        comboNote: item.comboNote ?? '',
        isSignature: formatExcelBoolean(item.isSignature),
        isRecommended: formatExcelBoolean(item.isRecommended),
        recommendationReason: item.recommendationReason ?? '',
        source: item.source ?? '',
        verificationStatus: item.verificationStatus ?? 'unverified',
        lastVerifiedAt: item.lastVerifiedAt ?? '',
        reviewNote: item.reviewNote ?? '',
      });
    }
  }
  styleTableSheet(s04, s04Cols, {
    freezeRows: 2,
    freezeCols: 3,
    statusColumns: ['priceSource', 'verificationStatus'],
    textColumns: ['restaurantId', 'itemId', 'lastVerifiedAt'],
    currencyColumns: ['price'],
    wrapColumns: ['specOptions', 'addonOptions', 'description', 'source', 'reviewNote'],
    dropdowns: {
      priceSource: [...PUBLIC_PRICE_SOURCE_TYPES],
      isSignature: ['Y', 'N'],
      isRecommended: ['Y', 'N'],
      verificationStatus: ['field_verified', 'web_verified', 'unverified', 'conflict'],
    },
  });

  // =========================================================================
  // Sheet 05: 05_餐廳標籤 (Enhanced: tagSource, verificationStatus, lastVerifiedAt, reviewNote)
  // =========================================================================
  const s05Cols: SheetColumnDef[] = [
    {
      header: '餐廳編號 (restaurantId)',
      key: 'restaurantId',
      width: 24,
      help: '[可編輯][必填] 對應 02 表 id',
    },
    {
      header: '餐廳名稱 (restaurantName)',
      key: 'restaurantName',
      width: 24,
      help: '[系統唯讀] 參考顯示',
      readOnly: true,
    },
    {
      header: '標籤分類 (tagCategory)',
      key: 'tagCategory',
      width: 16,
      help: '[下拉選單] cuisine / flavor / occasion',
    },
    {
      header: '標籤代碼 (tagId)',
      key: 'tagId',
      width: 20,
      help: '[可編輯][必填] 須為 06_標籤字典 既有代碼',
    },
    {
      header: '中文顯示名 (tagLabel)',
      key: 'tagLabel',
      width: 18,
      help: '[系統唯讀] 依字典顯示',
      readOnly: true,
    },
    {
      header: '操作 (action)',
      key: 'action',
      width: 12,
      help: '[下拉選單] keep=保留新增 / remove=移除',
    },
    {
      header: '標籤來源 (tagSource)',
      key: 'tagSource',
      width: 24,
      help: '[可編輯] 例：實地菜單確認／官網分類',
    },
    {
      header: '查證狀態 (verificationStatus)',
      key: 'verificationStatus',
      width: 16,
      help: '[下拉選單] field_verified/web_verified/unverified/conflict',
    },
    {
      header: '最後查證日期 (lastVerifiedAt)',
      key: 'lastVerifiedAt',
      width: 14,
      help: '[可編輯] YYYY-MM-DD',
    },
    {
      header: '人工備註 (reviewNote)',
      key: 'reviewNote',
      width: 28,
      help: '[人工覆核] 標註理由或審查備註',
    },
  ];
  const s05 = initTableSheet(workbook, EXCEL_SHEET_NAMES.TAGS, s05Cols);
  const tagUsageCounts = new Map<string, number>();
  for (const r of input.restaurants) {
    const metaMap = r.tags?.tagMeta ?? {};
    const addTagRow = (
      category: 'cuisine' | 'cuisine_subcategory' | 'flavor' | 'occasion' | 'feature',
      tagId: string,
      label: string,
    ) => {
      const mapKey = `${category}:${tagId}`;
      tagUsageCounts.set(mapKey, (tagUsageCounts.get(mapKey) ?? 0) + 1);
      const meta = metaMap[mapKey];
      s05.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        tagCategory: category,
        tagId,
        tagLabel: label,
        action: 'keep',
        tagSource: meta?.source ?? '',
        verificationStatus: meta?.verificationStatus ?? '',
        lastVerifiedAt: meta?.lastVerifiedAt ?? '',
        reviewNote: meta?.note ?? '',
      });
    };
    for (const c of r.tags?.cuisines ?? []) addTagRow('cuisine', c, getCuisineLabel(c));
    for (const sub of r.tags?.cuisineSubcategories ?? []) {
      addTagRow('cuisine_subcategory', sub, getCuisineSubcategoryLabel(sub));
    }
    for (const f of r.tags?.flavors ?? []) addTagRow('flavor', f, getFlavorLabel(f));
    for (const o of r.tags?.occasions ?? []) addTagRow('occasion', o, getOccasionLabel(o));
    for (const feat of r.tags?.features ?? []) addTagRow('feature', feat, getFeatureLabel(feat));
  }
  styleTableSheet(s05, s05Cols, {
    freezeRows: 2,
    freezeCols: 3,
    statusColumns: ['verificationStatus'],
    textColumns: ['restaurantId', 'tagId', 'lastVerifiedAt'],
    wrapColumns: ['tagSource', 'reviewNote'],
    dropdowns: {
      tagCategory: ['cuisine', 'cuisine_subcategory', 'flavor', 'occasion', 'feature'],
      action: ['keep', 'remove'],
      verificationStatus: ['field_verified', 'web_verified', 'unverified', 'conflict'],
    },
  });

  // =========================================================================
  // Sheet 06: 06_標籤字典 (46 Official Controlled Tags incl. 15 PO-approved cuisine subcategories)
  // =========================================================================
  const s06Cols: SheetColumnDef[] = [
    {
      header: '標籤分類 (category)',
      key: 'category',
      width: 19,
      help: '[下拉選單] cuisine / cuisine_subcategory / flavor / occasion / feature',
    },
    {
      header: '標籤代碼 (tagId)',
      key: 'tagId',
      width: 30,
      help: '[系統唯讀] 既有不可改（咖啡廳/甜點沿用 cafe/dessert）',
    },
    { header: '中文名稱 (label)', key: 'label', width: 18, help: '[可編輯] 正式中文顯示名稱' },
    {
      header: '父分類 (parentId)',
      key: 'parentId',
      width: 16,
      help: '[階層料理用] 所屬料理大類代碼（例：rice / noodles / taiwanese_snacks / exotic / cafe_dessert）',
      readOnly: true,
    },
    {
      header: '既有ID對照 (existingIdMapping)',
      key: 'existingIdMapping',
      width: 22,
      help: '[系統參考] 對應既有正式 cuisine ID（確保零破壞相容）',
      readOnly: true,
    },
    {
      header: '狀態 (status)',
      key: 'status',
      width: 14,
      help: '[下拉選單] existing / proposed（新標籤請選 proposed；便當細分類暫緩不可直接啟用）',
    },
    {
      header: '公開角色 (publicRole)',
      key: 'publicRole',
      width: 24,
      help: '[系統參考] 核心公開（料理大類／核准細分類／學生需求／時段／特殊需求）或既有保留',
      readOnly: true,
    },
    {
      header: '判定方式 (assignmentMode)',
      key: 'assignmentMode',
      width: 14,
      help: '[下拉選單] manual / semi_auto',
    },
    {
      header: '定義說明 (definition)',
      key: 'definition',
      width: 34,
      help: '[可編輯] 標籤語意界線',
    },
    {
      header: '同義詞 (synonyms)',
      key: 'synonyms',
      width: 24,
      help: '[可編輯] 以 | 分隔（防同義重複）',
    },
    {
      header: '判定標準 (criteria)',
      key: 'criteria',
      width: 34,
      help: '[可編輯] 賦予此標籤的條件',
    },
    {
      header: '使用次數 (usageCount)',
      key: 'usageCount',
      width: 12,
      help: '[系統唯讀] 目前正式餐廳使用數',
      readOnly: true,
    },
    {
      header: '治理備註 (dispositionNote)',
      key: 'dispositionNote',
      width: 38,
      help: '[系統參考] Task 002.3 核准／拆分／改名與相容性說明',
      readOnly: true,
    },
  ];
  const s06 = initTableSheet(workbook, EXCEL_SHEET_NAMES.TAG_DICTIONARY, s06Cols);
  const publicFacetLabels: Record<string, string> = {
    cuisine: 'A. 食物種類大類（核心公開）',
    cuisine_subcategory: 'A. 食物種類細分類（PO核准・選填）',
    student_need: 'B. 學生需求（核心公開）',
    dining_time: 'C. 適合用餐時段（核心公開）',
    special_need: 'D. 特殊需求（核心公開）',
    legacy_hidden: '既有保留（隱藏不列必查）',
    derived_from_hours: '既有保留（改由營業時間推導）',
  };
  for (const meta of TAG_DICTIONARY_METADATA) {
    const key = `${meta.category}:${meta.tagId}`;
    s06.addRow({
      category: meta.category,
      tagId: meta.tagId,
      label: meta.label,
      parentId: meta.parentId ?? '',
      existingIdMapping: meta.existingIdMapping ?? '',
      status: 'existing',
      publicRole: publicFacetLabels[meta.publicFacet] ?? meta.publicFacet,
      assignmentMode: meta.assignmentMode,
      definition: meta.definition,
      synonyms: meta.synonyms.join(' | '),
      criteria: meta.assignmentCriteria,
      usageCount: tagUsageCounts.get(key) ?? 0,
      dispositionNote: meta.dispositionNote,
    });
  }
  styleTableSheet(s06, s06Cols, {
    freezeRows: 2,
    freezeCols: 3,
    statusColumns: ['status', 'assignmentMode'],
    textColumns: ['tagId', 'parentId', 'existingIdMapping'],
    wrapColumns: ['definition', 'synonyms', 'criteria', 'dispositionNote'],
    dropdowns: {
      category: ['cuisine', 'cuisine_subcategory', 'flavor', 'occasion', 'feature'],
      status: ['existing', 'proposed'],
      assignmentMode: ['manual', 'semi_auto'],
    },
  });

  // =========================================================================
  // Sheet 07: 07_交通與便利性
  // =========================================================================
  const s07Cols: SheetColumnDef[] = [
    {
      header: '餐廳編號 (restaurantId)',
      key: 'restaurantId',
      width: 24,
      help: '[系統唯讀] 對應 02 表 id',
      readOnly: true,
    },
    {
      header: '餐廳名稱 (restaurantName)',
      key: 'restaurantName',
      width: 24,
      help: '[系統唯讀] 參考顯示',
      readOnly: true,
    },
    {
      header: '交通方式 (mode)',
      key: 'mode',
      width: 12,
      help: '[系統唯讀] walk / ebike / scooter',
      readOnly: true,
    },
    {
      header: '交通中文 (modeLabel)',
      key: 'modeLabel',
      width: 14,
      help: '[系統唯讀]',
      readOnly: true,
    },
    {
      header: '便利程度 (accessibility)',
      key: 'accessibility',
      width: 16,
      help: '[下拉選單] convenient/moderate/inconvenient/unknown',
    },
    {
      header: '交通與停車備註 (note)',
      key: 'note',
      width: 42,
      help: '[可編輯] 例：巷口好停機車、雨天步行較遠',
    },
    {
      header: '摘要總覽 (travelSummary)',
      key: 'travelSummary',
      width: 30,
      help: '[可編輯] 僅填於 walk 列即可',
    },
  ];
  const s07 = initTableSheet(workbook, EXCEL_SHEET_NAMES.TRANSPORT, s07Cols);
  const modes: Array<'walk' | 'ebike' | 'scooter'> = ['walk', 'ebike', 'scooter'];
  for (const r of input.restaurants) {
    modes.forEach((mode, idx) => {
      const m = r.transport?.[mode];
      s07.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        mode,
        modeLabel: TRANSPORT_MODE_LABELS[mode],
        accessibility: m?.accessibility ?? 'unknown',
        note: m?.note ?? '',
        travelSummary: idx === 0 ? (r.travelSummary ?? '') : '',
      });
    });
  }
  styleTableSheet(s07, s07Cols, {
    freezeRows: 2,
    freezeCols: 4,
    statusColumns: ['accessibility'],
    wrapColumns: ['note', 'travelSummary'],
    dropdowns: {
      accessibility: ['convenient', 'moderate', 'inconvenient', 'unknown'],
    },
  });

  // =========================================================================
  // Sheet 08: 08_照片與授權
  // =========================================================================
  const s08Cols: SheetColumnDef[] = [
    {
      header: '餐廳編號 (restaurantId)',
      key: 'restaurantId',
      width: 24,
      help: '[可編輯][必填] 對應 02 表 id',
    },
    {
      header: '餐廳名稱 (restaurantName)',
      key: 'restaurantName',
      width: 24,
      help: '[系統唯讀] 參考顯示',
      readOnly: true,
    },
    {
      header: '照片位置 (scope)',
      key: 'scope',
      width: 14,
      help: '[下拉選單] gallery=店面餐點 / menu=菜單照',
    },
    { header: '照片編號 (photoId)', key: 'photoId', width: 22, help: '[可編輯][必填] 唯一代碼' },
    {
      header: '照片類型 (type)',
      key: 'type',
      width: 14,
      help: '[下拉選單] storefront/interior/food/menu',
    },
    {
      header: '圖片網址或路徑 (url)',
      key: 'url',
      width: 38,
      help: '[可編輯][必填] 須為 https:// 或 /images/...',
    },
    { header: '替代文字 (alt)', key: 'alt', width: 26, help: '[可編輯][必填] 無障礙圖片說明' },
    {
      header: '來源／拍攝者 (source)',
      key: 'source',
      width: 24,
      help: '[可編輯][必填] 團隊實拍／店家授權',
    },
    {
      header: '授權狀態 (licenseStatus)',
      key: 'licenseStatus',
      width: 20,
      help: '[下拉選單] pending_review 會遭系統阻斷不得公開',
    },
    { header: '拍攝日期 (capturedAt)', key: 'capturedAt', width: 14, help: '[可編輯] YYYY-MM-DD' },
  ];
  const s08 = initTableSheet(workbook, EXCEL_SHEET_NAMES.PHOTOS, s08Cols);
  for (const r of input.restaurants) {
    for (const p of r.photos) {
      s08.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        scope: 'gallery',
        photoId: p.id,
        type: p.type,
        url: p.url,
        alt: p.alt,
        source: p.source,
        licenseStatus: p.licenseStatus,
        capturedAt: p.capturedAt ?? '',
      });
    }
    for (const mp of r.menu?.menuPhotos ?? []) {
      s08.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        scope: 'menu',
        photoId: mp.id,
        type: mp.type,
        url: mp.url,
        alt: mp.alt,
        source: mp.source,
        licenseStatus: mp.licenseStatus,
        capturedAt: mp.capturedAt ?? '',
      });
    }
  }
  styleTableSheet(s08, s08Cols, {
    freezeRows: 2,
    freezeCols: 3,
    statusColumns: ['licenseStatus'],
    textColumns: ['restaurantId', 'photoId', 'capturedAt'],
    dropdowns: {
      scope: ['gallery', 'menu'],
      type: ['storefront', 'interior', 'food', 'menu'],
      licenseStatus: ['self_captured', 'official_authorized', 'cc_licensed', 'pending_review'],
    },
  });

  // =========================================================================
  // Sheet 09: 09_資料來源 (Enhanced: targetField + fieldSources field-level provenance)
  // =========================================================================
  const s09Cols: SheetColumnDef[] = [
    {
      header: '餐廳編號 (restaurantId)',
      key: 'restaurantId',
      width: 24,
      help: '[可編輯][必填] 對應 02 表 id',
    },
    {
      header: '餐廳名稱 (restaurantName)',
      key: 'restaurantName',
      width: 24,
      help: '[系統唯讀] 參考顯示',
      readOnly: true,
    },
    {
      header: '對應資料欄位 (targetField)',
      key: 'targetField',
      width: 18,
      help: '[下拉選單] 整體 / address / openingHours / pricing / contact / menu / zone',
    },
    {
      header: '紀錄層級 (recordKind)',
      key: 'recordKind',
      width: 16,
      help: '[下拉選單] source_url=來源網址 / field_audit=欄位查證紀錄',
    },
    {
      header: '來源名稱 (sourceLabel)',
      key: 'sourceLabel',
      width: 28,
      help: '[可編輯][必填] 來源名稱或說明',
    },
    {
      header: '來源類型 (sourceType)',
      key: 'sourceType',
      width: 18,
      help: '[下拉選單] official/government_registry/osm/delivery_platform/public_directory/field_visit/po_override',
    },
    {
      header: '欄位查證狀態 (verificationStatus)',
      key: 'verificationStatus',
      width: 16,
      help: '[下拉選單] field_verified/web_verified/unverified/conflict',
    },
    {
      header: '來源網址 (url)',
      key: 'url',
      width: 38,
      help: '[可編輯] 完整 https:// 網址（無網址留空）',
    },
    {
      header: '發布日期 (publishedAt)',
      key: 'publishedAt',
      width: 14,
      help: '[可編輯] 來源原始發布日',
    },
    { header: '查證日期 (checkedAt)', key: 'checkedAt', width: 14, help: '[可編輯] YYYY-MM-DD' },
    {
      header: '使用權限／查證備註 (usageNote)',
      key: 'usageNote',
      width: 36,
      help: '[可編輯] 授權備註或欄位衝突細節',
    },
  ];
  const s09 = initTableSheet(workbook, EXCEL_SHEET_NAMES.SOURCES, s09Cols);
  for (const r of input.restaurants) {
    for (const s of r.provenance.sources) {
      s09.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        targetField: s.targetField ?? '整體',
        recordKind: 'source_url',
        sourceLabel: s.label,
        sourceType: s.type,
        verificationStatus: r.provenance.verificationStatus,
        url: s.url ?? '',
        publishedAt: s.publishedAt ?? '',
        checkedAt: s.checkedAt ?? '',
        usageNote: s.usageNote ?? '',
      });
    }
    for (const [fieldKey, fp] of Object.entries(r.provenance.fieldSources ?? {})) {
      s09.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        targetField: fieldKey,
        recordKind: 'field_audit',
        sourceLabel: fp.sourceLabel ?? '',
        sourceType: fp.verificationStatus === 'field_verified' ? 'field_visit' : 'public_directory',
        verificationStatus: fp.verificationStatus,
        url: '',
        publishedAt: '',
        checkedAt: fp.lastVerifiedAt ?? '',
        usageNote: fp.note ?? '',
      });
    }
  }
  styleTableSheet(s09, s09Cols, {
    freezeRows: 2,
    freezeCols: 3,
    statusColumns: ['verificationStatus'],
    textColumns: ['restaurantId', 'publishedAt', 'checkedAt'],
    wrapColumns: ['url', 'usageNote'],
    dropdowns: {
      targetField: [
        '整體',
        'address',
        'openingHours',
        'pricing',
        'contact',
        'menu',
        'zone',
        'coordinates',
      ],
      recordKind: ['source_url', 'field_audit'],
      sourceType: [
        'official',
        'government_registry',
        'osm',
        'delivery_platform',
        'public_directory',
        'field_visit',
        'po_override',
      ],
      verificationStatus: ['field_verified', 'web_verified', 'unverified', 'conflict'],
    },
  });

  // =========================================================================
  // Sheet 10: 10_候選餐廳 (Enhanced: lng, lat, confirmedZone, verifiedAt, reviewStatus, promoteRequest, reviewNotes)
  // =========================================================================
  const s10Cols: SheetColumnDef[] = [
    {
      header: '候選編號 (candidateId)',
      key: 'candidateId',
      width: 24,
      help: '[系統唯讀] 候選餐廳穩定識別碼；新增候選請留空由系統自動產生',
      readOnly: true,
    },
    {
      header: '餐廳名稱 (name)',
      key: 'name',
      width: 28,
      help: '[可編輯][必填] 候選店家名稱（嚴格隔離不進公開網站）',
    },
    {
      header: '初判生活圈 (candidateZone)',
      key: 'candidateZone',
      width: 20,
      help: '[下拉選單] 網路研究初步生活圈',
    },
    {
      header: '候選狀態 (status)',
      key: 'status',
      width: 22,
      help: '[下拉選單] ready_for_batch_2/pending_field_check/pending_coordinates/boundary_review/conflict',
    },
    {
      header: '地址線索 (addressHint)',
      key: 'addressHint',
      width: 32,
      help: '[可編輯] 目前已知門牌或路段',
    },
    {
      header: '經度 (lng)',
      key: 'lng',
      width: 13,
      help: '[可編輯] 實地定位東經（約 120.46–120.49）',
    },
    {
      header: '緯度 (lat)',
      key: 'lat',
      width: 13,
      help: '[可編輯] 實地定位北緯（約 23.54–23.57）',
    },
    {
      header: '人工確認生活圈 (confirmedZone)',
      key: 'confirmedZone',
      width: 18,
      help: '[下拉選單] 實地或 PO 確認後之正式生活圈',
    },
    { header: '電話 (phone)', key: 'phone', width: 16, help: '[可編輯][文字] 保留前導 0' },
    {
      header: '營業時間線索 (hoursHint)',
      key: 'hoursHint',
      width: 30,
      help: '[可編輯] 初步時段資訊',
    },
    {
      header: '點餐連結 (orderingUrl)',
      key: 'orderingUrl',
      width: 28,
      help: '[可編輯] 官方點餐網址',
    },
    {
      header: '來源線索 (sourceHint)',
      key: 'sourceHint',
      width: 30,
      help: '[可編輯] 公開研究來源（不含外送價）',
    },
    {
      header: '人工查證日期 (verifiedAt)',
      key: 'verifiedAt',
      width: 14,
      help: '[可編輯] YYYY-MM-DD',
    },
    {
      header: '人工審查狀態 (reviewStatus)',
      key: 'reviewStatus',
      width: 18,
      help: '[下拉選單] pending_review/field_verified/approved_for_publish/rejected',
    },
    {
      header: '升格正式申請 (promoteRequest)',
      key: 'promoteRequest',
      width: 18,
      help: '[下拉選單] 申請升格待PO審核 / PO核准升格（絕不自動公開）',
    },
    {
      header: '人工調查備註 (reviewNotes)',
      key: 'reviewNotes',
      width: 32,
      help: '[人工覆核] 現場勘查心得與備註',
    },
    {
      header: '尚未上架原因 (reasonNotPublished)',
      key: 'reasonNotPublished',
      width: 34,
      help: '[可編輯] 說明缺漏或待確認項目',
    },
  ];
  const s10 = initTableSheet(workbook, EXCEL_SHEET_NAMES.CANDIDATES, s10Cols);
  for (const c of input.candidatesFile.candidates) {
    s10.addRow({
      candidateId: c.candidateId ?? generateCandidateId(c.name, c.candidateZone),
      name: c.name,
      candidateZone: c.candidateZone,
      status: c.status,
      addressHint: c.knownInfo?.addressHint ?? '',
      lng: c.coordinates?.lng ?? '',
      lat: c.coordinates?.lat ?? '',
      confirmedZone: c.confirmedZone ?? '',
      phone: c.knownInfo?.phone ?? '',
      hoursHint: c.knownInfo?.hoursHint ?? '',
      orderingUrl: c.knownInfo?.orderingUrl ?? '',
      sourceHint: c.knownInfo?.sourceHint ?? '',
      verifiedAt: c.verifiedAt ?? '',
      reviewStatus: c.reviewStatus ?? 'pending_review',
      promoteRequest: c.promoteRequest ?? 'N',
      reviewNotes: c.reviewNotes ?? '',
      reasonNotPublished: c.reasonNotPublished ?? '',
    });
  }
  styleTableSheet(s10, s10Cols, {
    freezeRows: 2,
    freezeCols: 2,
    statusColumns: ['status', 'reviewStatus', 'promoteRequest'],
    textColumns: ['candidateId', 'phone', 'verifiedAt'],
    coordColumns: ['lng', 'lat'],
    wrapColumns: ['addressHint', 'hoursHint', 'sourceHint', 'reviewNotes', 'reasonNotPublished'],
    dropdowns: {
      candidateZone: [
        'dachi',
        'zhongchi',
        'xiaochi',
        'on_campus',
        'extended_area',
        'dachi_boundary_review',
        'unclassified',
      ],
      confirmedZone: ['dachi', 'zhongchi', 'xiaochi', 'on_campus', 'extended_area'],
      status: [
        'ready_for_batch_2',
        'pending_field_check',
        'pending_coordinates',
        'pending_operating_status',
        'boundary_review',
        'conflict',
      ],
      reviewStatus: ['pending_review', 'field_verified', 'approved_for_publish', 'rejected'],
      promoteRequest: ['N', '申請升格待PO審核', 'PO核准升格'],
    },
  });

  // =========================================================================
  // Sheet 11: 11_歇業與排除
  // =========================================================================
  const s11Cols: SheetColumnDef[] = [
    {
      header: '店家名稱 (name)',
      key: 'name',
      width: 30,
      help: '[可編輯][必填] 確認歇業或排除之店家',
    },
    { header: '舊址線索 (addressHint)', key: 'addressHint', width: 32, help: '[可編輯] 原址備忘' },
    { header: '複查日期 (checkedAt)', key: 'checkedAt', width: 14, help: '[可編輯] YYYY-MM-DD' },
    { header: '排除原因 (reason)', key: 'reason', width: 46, help: '[可編輯][必填] 確認歇業依據' },
  ];
  const s11 = initTableSheet(workbook, EXCEL_SHEET_NAMES.CLOSED, s11Cols);
  for (const ex of input.candidatesFile.excludedClosed) {
    s11.addRow({
      name: ex.name,
      addressHint: ex.addressHint ?? '',
      checkedAt: ex.checkedAt ?? '',
      reason: ex.reason,
    });
  }
  styleTableSheet(s11, s11Cols, {
    freezeRows: 2,
    freezeCols: 1,
    textColumns: ['checkedAt'],
    wrapColumns: ['reason'],
  });

  // =========================================================================
  // Sheet 12: 12_待實地調查 (Covers ALL 15 published price/hours/conflict tasks + ALL 33/33 candidates!)
  // =========================================================================
  const s12Cols: SheetColumnDef[] = [
    {
      header: '優先級 (priority)',
      key: 'priority',
      width: 10,
      help: '[系統產生] high / medium',
      readOnly: true,
    },
    {
      header: '對象類型 (targetType)',
      key: 'targetType',
      width: 14,
      help: '[系統產生] 正式餐廳 / 候選餐廳',
      readOnly: true,
    },
    {
      header: '餐廳編號 (restaurantId)',
      key: 'restaurantId',
      width: 24,
      help: '[系統唯讀] 候選店為空',
      readOnly: true,
    },
    { header: '店家名稱 (name)', key: 'name', width: 28, help: '[系統唯讀]', readOnly: true },
    { header: '生活圈 (zone)', key: 'zone', width: 14, help: '[系統唯讀]', readOnly: true },
    {
      header: '店家地址 (address)',
      key: 'address',
      width: 34,
      help: '[系統產生] 現場拜訪地址參考',
      readOnly: true,
    },
    {
      header: '調查類別 (issueCategory)',
      key: 'issueCategory',
      width: 18,
      help: '[系統產生] 店內價位 / 營業時間 / 衝突核對 / 候選實地調查',
      readOnly: true,
    },
    {
      header: '待查項目說明 (issueSummary)',
      key: 'issueSummary',
      width: 44,
      help: '[系統產生] 明確需確認之內容',
      readOnly: true,
    },
    {
      header: '調查結果 (surveyResult)',
      key: 'surveyResult',
      width: 32,
      help: '[可編輯] 現場查證結果紀錄',
    },
    { header: '調查日期 (surveyDate)', key: 'surveyDate', width: 14, help: '[可編輯] YYYY-MM-DD' },
    {
      header: '完成狀態 (completionStatus)',
      key: 'completionStatus',
      width: 16,
      help: '[下拉選單] 待調查/進行中/已完成待回寫/已完成/已確認歇業',
    },
    {
      header: '照片檔名或來源備註 (photoFilenameOrSource)',
      key: 'photoFilenameOrSource',
      width: 28,
      help: '[可編輯] 例：IMG_20261205_menu.jpg',
    },
    {
      header: '可匯入正式欄位說明 (importableTarget)',
      key: 'importableTarget',
      width: 38,
      help: '[系統指引] 標示應回填至哪張工作表與欄位才能寫入正式 JSON',
      readOnly: true,
    },
  ];
  const s12 = initTableSheet(workbook, EXCEL_SHEET_NAMES.FIELD_SURVEY, s12Cols);

  // 12A: All 15 published restaurants' price, hours, conflict, and Place ID tasks
  for (const r of input.restaurants) {
    const publicRange = getPublicMealRange(r);
    const zoneName = CAMPUS_ZONE_LABELS[r.zone];
    if (!publicRange) {
      s12.addRow({
        priority: 'high',
        targetType: '正式餐廳',
        restaurantId: r.id,
        name: r.name,
        zone: zoneName,
        address: r.address ?? '待查地址',
        issueCategory: '店內價位調查',
        issueSummary:
          '缺乏合規店內實際價格（不採用外送平台價）：請實拍最新門市菜單並由 PO 評估一般一餐消費區間與單品價格',
        surveyResult: '',
        surveyDate: '',
        completionStatus: '待調查',
        photoFilenameOrSource: '',
        importableTarget:
          '請回填至 02_餐廳總表 (minItemPrice/priceMin/priceMax/priceSource/priceBasis/priceVerifiedAt) 與 04_菜單與餐點 (price/priceSource)',
      });
    }
    if (!r.openingHours || r.openingHours.status === 'unknown') {
      s12.addRow({
        priority: 'high',
        targetType: '正式餐廳',
        restaurantId: r.id,
        name: r.name,
        zone: zoneName,
        address: r.address ?? '待查地址',
        issueCategory: '營業時間調查',
        issueSummary: '尚缺結構化每日營業時間與固定公休日，請現場確認門市招牌與公告',
        surveyResult: '',
        surveyDate: '',
        completionStatus: '待調查',
        photoFilenameOrSource: '',
        importableTarget:
          '請回填至 03_營業時間 (slot1/slot2/isClosed/status) 與 02_餐廳總表 (hoursSummary/openingHoursStatus)',
      });
    }
    if (r.provenance.conflictNotes.length > 0) {
      s12.addRow({
        priority: 'high',
        targetType: '正式餐廳',
        restaurantId: r.id,
        name: r.name,
        zone: zoneName,
        address: r.address ?? '待查地址',
        issueCategory: '來源衝突核對',
        issueSummary: r.provenance.conflictNotes.join('；'),
        surveyResult: '',
        surveyDate: '',
        completionStatus: '待調查',
        photoFilenameOrSource: '',
        importableTarget:
          '請回填至 02_餐廳總表 (address/phone/conflictNotes 填 [CLEAR] 清除) 與 09_資料來源 (field_audit)',
      });
    }
  }

  // 12B: ALL 33/33 candidate restaurants (ZERO missing candidates!)
  for (const c of input.candidatesFile.candidates) {
    const priority =
      c.status === 'conflict' || c.status === 'boundary_review' || c.status === 'ready_for_batch_2'
        ? 'high'
        : 'medium';
    s12.addRow({
      priority,
      targetType: '候選餐廳',
      restaurantId: '',
      name: c.name,
      zone: c.candidateZone,
      address: c.knownInfo?.addressHint ?? '尚缺精確門牌（需實地定位）',
      issueCategory: `候選實地調查 (${c.status})`,
      issueSummary:
        c.reasonNotPublished ?? '待實地核對營業狀態、精確門牌座標、店內菜單實價與生活圈歸屬',
      surveyResult: c.reviewNotes ?? '',
      surveyDate: c.verifiedAt ?? '',
      completionStatus: c.reviewStatus === 'field_verified' ? '已完成待回寫' : '待調查',
      photoFilenameOrSource: '',
      importableTarget:
        '請先回填至 10_候選餐廳 (lng/lat/confirmedZone/verifiedAt/promoteRequest)；經 PO 核准後再移入 02_餐廳總表 並設 poApprovedPublish=Y',
    });
  }

  styleTableSheet(s12, s12Cols, {
    freezeRows: 2,
    freezeCols: 4,
    statusColumns: ['priority', 'completionStatus'],
    textColumns: ['restaurantId', 'surveyDate'],
    wrapColumns: [
      'address',
      'issueSummary',
      'surveyResult',
      'photoFilenameOrSource',
      'importableTarget',
    ],
    dropdowns: {
      completionStatus: ['待調查', '進行中', '已完成待回寫', '已完成', '已確認歇業'],
    },
  });

  // =========================================================================
  // Sheet 13: 13_內部研究價格參考 (STRICTLY READ-ONLY — NEVER IMPORTED INTO PUBLIC!)
  // =========================================================================
  const s13Cols: SheetColumnDef[] = [
    {
      header: '對象類型 (targetType)',
      key: 'targetType',
      width: 14,
      help: '[系統唯讀] 僅供內部參考，匯入工具完全忽略本表',
      readOnly: true,
    },
    {
      header: '餐廳編號 (restaurantId)',
      key: 'restaurantId',
      width: 22,
      help: '[系統唯讀]',
      readOnly: true,
    },
    {
      header: '店家名稱 (restaurantName)',
      key: 'restaurantName',
      width: 26,
      help: '[系統唯讀]',
      readOnly: true,
    },
    {
      header: '原研究類別 (researchCategory)',
      key: 'researchCategory',
      width: 22,
      help: '[系統唯讀] 外送參考／過期食記（不可公開）',
      readOnly: true,
    },
    {
      header: '參考品項或區間 (itemOrRange)',
      key: 'itemOrRange',
      width: 26,
      help: '[系統唯讀]',
      readOnly: true,
    },
    {
      header: '原參考金額 (referenceAmount)',
      key: 'referenceAmount',
      width: 18,
      help: '[系統唯讀] 僅供實地比對，嚴禁直接填入 02/04 表',
      readOnly: true,
    },
    {
      header: '原始來源與說明 (originalSource)',
      key: 'originalSource',
      width: 42,
      help: '[系統唯讀]',
      readOnly: true,
    },
    {
      header: '移出公開原因 (reasonExcluded)',
      key: 'reasonExcluded',
      width: 44,
      help: '[系統唯讀]',
      readOnly: true,
    },
    { header: '移轉日期 (movedAt)', key: 'movedAt', width: 14, help: '[系統唯讀]', readOnly: true },
  ];
  const s13 = initTableSheet(workbook, EXCEL_SHEET_NAMES.INTERNAL_PRICE_RESEARCH, s13Cols);
  for (const rec of input.internalPriceResearch?.records ?? []) {
    if (rec.originalMealRange || rec.originalPriceNote) {
      s13.addRow({
        targetType: rec.targetType === 'published_restaurant' ? '正式餐廳' : '候選餐廳',
        restaurantId: rec.restaurantId ?? '',
        restaurantName: rec.restaurantName,
        researchCategory: rec.researchCategory,
        itemOrRange: rec.originalMealRange
          ? '一般一餐參考區間（已移出公開）'
          : '研究價位備註（已移出公開）',
        referenceAmount: rec.originalMealRange
          ? `$${rec.originalMealRange.min}–$${rec.originalMealRange.max}${rec.originalMinItemPrice ? `（單品最低 $${rec.originalMinItemPrice}）` : ''}`
          : '見來源說明',
        originalSource: rec.originalMealRange?.basis ?? rec.originalPriceNote ?? '',
        reasonExcluded: rec.reasonExcludedFromPublic,
        movedAt: rec.movedAt,
      });
    }
    for (const item of rec.movedMenuItems) {
      s13.addRow({
        targetType: '正式餐廳',
        restaurantId: rec.restaurantId ?? '',
        restaurantName: rec.restaurantName,
        researchCategory: rec.researchCategory,
        itemOrRange: `[${item.category}] ${item.name}`,
        referenceAmount: `$${item.originalPrice}`,
        originalSource: item.originalSource ?? '',
        reasonExcluded: rec.reasonExcludedFromPublic,
        movedAt: rec.movedAt,
      });
    }
  }
  styleTableSheet(s13, s13Cols, {
    freezeRows: 2,
    freezeCols: 3,
    statusColumns: ['researchCategory'],
    wrapColumns: ['originalSource', 'reasonExcluded'],
    extraValidationRows: 0,
  });

  // =========================================================================
  // Sheet 14: 14_填寫範例 (STRICTLY READ-ONLY — Copy-pasteable Human Examples)
  // =========================================================================
  const s14Cols: SheetColumnDef[] = [
    {
      header: '範例情境 (scenario)',
      key: 'scenario',
      width: 22,
      help: '[範例唯讀] 匯入工具忽略本表，請複製格式至對應工作表',
      readOnly: true,
    },
    {
      header: '目標工作表 (targetSheet)',
      key: 'targetSheet',
      width: 18,
      help: '[範例唯讀]',
      readOnly: true,
    },
    {
      header: '關鍵欄位填寫範例 (sampleValues)',
      key: 'sampleValues',
      width: 72,
      help: '[範例唯讀] 直接對照欄位名稱填寫',
      readOnly: true,
    },
    {
      header: '系統匯入行為說明 (expectedBehavior)',
      key: 'expectedBehavior',
      width: 44,
      help: '[範例唯讀]',
      readOnly: true,
    },
  ];
  const s14 = initTableSheet(workbook, EXCEL_SHEET_NAMES.EXAMPLES, s14Cols);
  const exampleRows = [
    {
      scenario: '1. 新增正式餐廳（含實拍店內價）',
      targetSheet: '02_餐廳總表',
      sampleValues:
        'id=(留空自動產生)｜slug=new-dachi-noodle｜name=示範麵店（民雄中正店）｜displayName=示範麵店｜aliases=示範乾麵｜operatingStatus=open｜zone=unclassified｜address=嘉義縣民雄鄉三興村神農路100號｜lng=120.47165｜lat=23.55580｜minItemPrice=40｜priceMin=75｜priceMax=120｜priceSource=field_menu_photo｜priceBasis=實地拍攝店內菜單，主餐加小菜約 $75–$120｜priceVerifiedAt=2026-12-05｜priceVerificationStatus=field_verified｜verificationStatus=field_verified｜lastVerifiedAt=2026-12-05｜sourceLabel=團隊實地拍攝菜單｜poApprovedPublish=Y',
      expectedBehavior:
        '自動依幾何座標歸類至 dachi（大吃），檢查 poApprovedPublish=Y 後寫入 data/restaurants.json；若 poApprovedPublish 未設 Y，則先安全暫存於 10_候選餐廳。',
    },
    {
      scenario: '2. 新增菜單品項（含規格與加購價）',
      targetSheet: '04_菜單與餐點',
      sampleValues:
        'restaurantId=ccu-zhongchi-abao｜itemId=abao-kimchi-eggroll｜category=蛋餅類｜name=泡菜蛋餅｜price=45｜priceSource=field_menu_photo｜specOptions=一般:45 | 大份:60｜addonOptions=加起司:+15 | 加蛋:+15｜isSignature=Y｜isRecommended=Y｜source=2026-12-05 實拍店內菜單｜verificationStatus=field_verified｜lastVerifiedAt=2026-12-05｜reviewNote=門市菜單核對無誤',
      expectedBehavior:
        '通過店內實價來源檢查後寫入該店 menu.items，詳情頁自動顯示 $45 及「一般 $45、大份 $60、加起司 +$15、加蛋 +$15」；若填 delivery_reference 會直接阻斷。',
    },
    {
      scenario: '3. 新增／移除受控標籤（含查證紀錄）',
      targetSheet: '05_餐廳標籤',
      sampleValues:
        'restaurantId=ccu-dachi-chiviens｜tagCategory=occasion｜tagId=group_dining｜action=keep｜tagSource=現場確認有 6 人長桌｜verificationStatus=field_verified｜lastVerifiedAt=2026-12-05｜reviewNote=適合社團聚餐',
      expectedBehavior:
        '驗證 tagId 存在於 06_標籤字典 後寫入餐廳 tags 與 tags.tagMeta；若需移除請將 action 改為 remove；未登記的自由詞彙會被阻斷。',
    },
    {
      scenario: '4. 多段營業時段＋特殊日期／臨時休業',
      targetSheet: '03_營業時間',
      sampleValues:
        'slot1Open=07:00｜slot1Close=10:30｜slot2Open=11:30｜slot2Close=14:00｜slot3Open=17:00｜slot3Close=20:30｜extraSlots=21:30-23:30｜tempClosed=N｜specialDates=2027-01-01=元旦公休=公休 ; 2026-12-31=跨年延長=17:00-23:30｜status=verified',
      expectedBehavior:
        '支援單日 3 段以上營業時段，並自動將 specialDates 與 tempClosed 寫入 openingHours，供跨午夜營業推算引擎即時判讀（status 合法值為 verified/estimated/unknown/conflict）。',
    },
    {
      scenario: '5. 候選餐廳實地定位與申請升格',
      targetSheet: '10_候選餐廳',
      sampleValues:
        'candidateId=(既有保留原值／新增留空)｜name=蔬芙 Sufood Salad（中正店）｜lng=120.47155｜lat=23.55530｜confirmedZone=dachi｜verifiedAt=2026-12-05｜reviewStatus=field_verified｜promoteRequest=申請升格待PO審核｜reviewNotes=已實地確認營業中並拍完店內菜單',
      expectedBehavior:
        '依穩定 candidateId 回寫經緯度、生活圈與實地狀態至 data/candidates/pending-restaurants.json，系統發出待 PO 審核升格通知，不會自動公開。',
    },
    {
      scenario: '6. 明確清除可空欄位（使用 [CLEAR]）',
      targetSheet: '02_餐廳總表',
      sampleValues:
        'conflictNotes=[CLEAR]（門牌衝突已實地確認解決時）｜phone=[CLEAR]（確認無電話時）',
      expectedBehavior:
        '僅在儲存格明確輸入 [CLEAR] 時才清除既有欄位；若儲存格保持空白則 100% 保留系統原值不覆寫。',
    },
  ];
  for (const row of exampleRows) s14.addRow(row);
  styleTableSheet(s14, s14Cols, {
    freezeRows: 2,
    freezeCols: 1,
    wrapColumns: ['sampleValues', 'expectedBehavior'],
    extraValidationRows: 0,
  });

  return {
    workbook,
    dataHash,
    sheetNames: workbook.worksheets.map((ws) => ws.name),
    validationSummary,
  };
}
