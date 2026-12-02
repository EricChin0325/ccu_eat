import ExcelJS from 'exceljs';
import {
  CAMPUS_ZONE_LABELS,
  type DiningZone,
  type Restaurant,
  type WeekdayKey,
} from '../data/schema.ts';
import {
  TAG_DICTIONARY_METADATA,
  getCuisineLabel,
  getFlavorLabel,
  getOccasionLabel,
} from '../data/tagDictionary.ts';
import { validateRestaurantDataset } from './dataValidator.ts';
import {
  EXCEL_CLEAR_TOKEN,
  EXCEL_SCHEMA_VERSION,
  EXCEL_SHEET_NAMES,
  TRANSPORT_MODE_LABELS,
  WEEKDAY_LABELS,
  computeDatasetHash,
  formatExcelBoolean,
  type PendingCandidatesFile,
} from './excelSchema.ts';

export interface BuildWorkbookInput {
  restaurants: readonly Restaurant[];
  diningZones: readonly DiningZone[];
  candidatesFile: PendingCandidatesFile;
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

// 6-color semantic palette for status cells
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

const HEADER_FONT: Partial<ExcelJS.Font> = {
  name: 'Noto Sans TC',
  size: 10,
  bold: true,
  color: { argb: 'FFFFFFFF' },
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
  if (!v || v === 'n/a' || v === '待補') return 'gray';
  if (
    [
      'field_verified',
      'verified',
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

function styleTableSheet(
  sheet: ExcelJS.Worksheet,
  options: {
    statusColumns?: readonly string[];
    textColumns?: readonly string[];
    coordColumns?: readonly string[];
    currencyColumns?: readonly string[];
    wrapColumns?: readonly string[];
    dropdowns?: Record<string, readonly string[]>;
    freezeRows?: number;
    enableAutoFilter?: boolean;
  } = {},
): void {
  const freezeRows = options.freezeRows ?? 1;
  sheet.views = [{ state: 'frozen', ySplit: freezeRows }];

  const headerRow = sheet.getRow(1);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = THIN_BORDER;
  });

  const colIndexByKey = new Map<string, number>();
  sheet.columns.forEach((col, index) => {
    if (col.key) colIndexByKey.set(col.key, index + 1);
  });

  if (options.enableAutoFilter !== false && sheet.columnCount > 0) {
    const lastColLetter = sheet.getColumn(sheet.columnCount).letter;
    sheet.autoFilter = `A1:${lastColLetter}1`;
  }

  const maxRow = Math.max(sheet.rowCount, 2);
  for (let r = 2; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = BODY_FONT;
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'top', horizontal: 'left' };
    });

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
        row.getCell(idx).numFmt = '0.00000';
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

  // Add Excel data-validation dropdowns (rows 2..maxRow + 30 extra blank rows for easy editing)
  if (options.dropdowns) {
    const validationEndRow = maxRow + 30;
    for (const [key, values] of Object.entries(options.dropdowns)) {
      const idx = colIndexByKey.get(key);
      if (!idx || values.length === 0) continue;
      const formula = `"${values.join(',')}"`;
      for (let r = 2; r <= validationEndRow; r += 1) {
        sheet.getRow(r).getCell(idx).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [formula],
          showErrorMessage: true,
          errorTitle: '受控欄位值無效',
          error: `請選擇有效選項：${values.join(' / ')}`,
        };
      }
    }
  }

  // Attach Excel-native conditional formatting rules for status columns (preserved even after user edits!)
  for (const key of options.statusColumns ?? []) {
    const idx = colIndexByKey.get(key);
    if (!idx) continue;
    const letter = sheet.getColumn(idx).letter;
    const ref = `${letter}2:${letter}${maxRow + 30}`;
    const rules: Array<{ val: string; style: { fill: string; font: string } }> = [
      { val: 'field_verified', style: STATUS_STYLES.green },
      { val: 'verified', style: STATUS_STYLES.green },
      { val: 'in_store_verified', style: STATUS_STYLES.green },
      { val: 'web_verified', style: STATUS_STYLES.blue },
      { val: 'delivery_reference', style: STATUS_STYLES.yellow },
      { val: 'unverified', style: STATUS_STYLES.orange },
      { val: 'unknown', style: STATUS_STYLES.orange },
      { val: 'conflict', style: STATUS_STYLES.red },
      { val: 'permanently_closed', style: STATUS_STYLES.red },
    ];
    sheet.addConditionalFormatting({
      ref,
      rules: rules.map((item, ruleIndex) => ({
        type: 'cellIs',
        operator: 'equal',
        formulae: [`"${item.val}"`],
        priority: ruleIndex + 1,
        style: {
          fill: {
            type: 'pattern',
            pattern: 'solid',
            bgColor: { argb: item.style.fill },
          },
          font: {
            color: { argb: item.style.font },
          },
        },
      })),
    });
  }
}

/**
 * Pure, reusable workbook builder reading live from CCU Eats data structures.
 * Produces all 13 structured worksheets ready for human editing and round-trip import.
 */
export function buildCcuEatsWorkbook(input: BuildWorkbookInput): BuildWorkbookResult {
  const now = input.now ?? new Date();
  const exportedAt = input.exportedAt ?? now.toISOString();
  const gitCommit = input.gitCommit ?? 'local-dev';
  const dataHash = computeDatasetHash(input.restaurants, input.candidatesFile);

  const validationSummary = validateRestaurantDataset({
    diningZonesRaw: input.diningZones,
    restaurantsRaw: input.restaurants,
    now,
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CCU Eats Data Tooling';
  workbook.created = now;
  workbook.modified = now;

  // =========================================================================
  // Sheet 00: 00_使用說明 (Metadata, Rules, 6-Color Legend)
  // =========================================================================
  const s00 = workbook.addWorksheet(EXCEL_SHEET_NAMES.GUIDE);
  s00.columns = [
    { header: '項目鍵（系統讀取）', key: 'key', width: 28 },
    { header: '設定值 / 說明', key: 'value', width: 76 },
    { header: '備註', key: 'note', width: 42 },
  ];

  s00.addRows([
    {
      key: 'excelSchemaVersion',
      value: EXCEL_SCHEMA_VERSION,
      note: '請勿修改，匯入程式用來核對工作簿格式版本',
    },
    { key: 'exportedAt', value: exportedAt, note: '本次匯出時間（ISO-8601）' },
    { key: 'gitCommit', value: gitCommit, note: '匯出當時之 Git Commit SHA' },
    { key: 'dataHash', value: dataHash, note: '資料集指紋，用來偵測版本衝突（請勿手動修改）' },
    {
      key: 'publishedCount',
      value: input.restaurants.length,
      note: '目前正式上架餐廳數（data/restaurants.json）',
    },
    {
      key: 'candidateCount',
      value: input.candidatesFile.candidates.length,
      note: '隔離候選餐廳數（data/candidates/pending-restaurants.json）',
    },
    {
      key: 'excludedClosedCount',
      value: input.candidatesFile.excludedClosed.length,
      note: '確認永久歇業排除數',
    },
    { key: '', value: '', note: '' },
    {
      key: '編輯規則 1｜三態儲存格語意',
      value: `留白＝保留原值不異動；填入新值＝更新；填入 ${EXCEL_CLEAR_TOKEN}＝明確清空該欄位`,
      note: '避免誤刪原本已查證的資料',
    },
    {
      key: '編輯規則 2｜系統主鍵不可更動',
      value: '02_餐廳總表之 id 與 slug 為正式網址與關聯主鍵，既有餐廳請勿修改 id 與 slug',
      note: '更改店名可維持原 slug，確保網址不失效',
    },
    {
      key: '編輯規則 3｜高可信度資料保護',
      value:
        '已標記 field_verified（實地查證）或 manual_override（手動覆蓋生活圈）之欄位，不會被低可信度資料覆寫',
      note: '須於同列填入 field_verified 或 manual_override 才可覆寫',
    },
    {
      key: '編輯規則 4｜不允許誤刪餐廳',
      value:
        '從 Excel 刪除一整列不會刪除 JSON 內的餐廳；若店家歇業請將 operatingStatus 改為 permanently_closed',
      note: '防止誤刪列導致資料遺失',
    },
    {
      key: '編輯規則 5｜新增餐廳分流',
      value:
        '於 02_餐廳總表新增完整資料（含名稱、地址、有效經緯度、查證日）會進入正式清單；缺漏欄位會自動分流至 10_候選餐廳',
      note: '不完整資料絕不污染正式地圖',
    },
    {
      key: '編輯規則 6｜標籤字典治理',
      value:
        '05_餐廳標籤僅接受 06_標籤字典內已定義的 tagId；新標籤建議請在 06_標籤字典將 proposalStatus 設為 proposed，系統會自動檢查重複、同義詞與動態屬性（如百元內、營業中）',
      note: '禁止將動態價格／即時狀態寫成靜態標籤',
    },
    {
      key: '標準回寫流程',
      value:
        '1) 編輯本檔後先執行 pnpm import:data:xlsx --input exports/CCU_Eats_餐廳資料總表.xlsx --dry-run 預覽差異；2) 確認 0 Errors 後再加 --apply 寫入；3) 最後執行 pnpm validate:data 與 pnpm export:data:xlsx',
      note: '預設為 --dry-run，安全無副作用',
    },
    { key: '', value: '', note: '' },
    {
      key: '色碼圖例｜綠色',
      value: 'field_verified',
      note: '已實地查證／店內實價／正常營運／授權明確',
    },
    { key: '色碼圖例｜藍色', value: 'web_verified', note: '公開來源交叉查證／Google 商家搜尋連結' },
    {
      key: '色碼圖例｜黃色',
      value: 'delivery_reference',
      note: '外送參考價（非店內實價）／推估值／候補清單',
    },
    { key: '色碼圖例｜橘色', value: 'unverified', note: '待實地查證／未知／邊界待確認' },
    { key: '色碼圖例｜紅色', value: 'conflict', note: '來源有衝突／暫停或永久歇業／高優先調查' },
    { key: '色碼圖例｜灰色', value: '待補', note: '目前空白或尚無資料' },
  ]);
  styleTableSheet(s00, {
    statusColumns: ['value'],
    textColumns: ['key', 'value'],
    wrapColumns: ['value', 'note'],
    enableAutoFilter: false,
  });

  // =========================================================================
  // Sheet 01: 01_資料完整度總覽
  // =========================================================================
  const s01 = workbook.addWorksheet(EXCEL_SHEET_NAMES.SUMMARY);
  s01.columns = [
    { header: '指標類別', key: 'category', width: 20 },
    { header: '項目名稱', key: 'metric', width: 32 },
    { header: '已完成數', key: 'completed', width: 12 },
    { header: '總數', key: 'total', width: 10 },
    { header: '完整度 (%)', key: 'rate', width: 14 },
    { header: '狀態分類', key: 'status', width: 18 },
    { header: '說明', key: 'note', width: 52 },
  ];

  const total = input.restaurants.length || 1;
  const pct = (n: number) => Number(((n / total) * 100).toFixed(1));
  const count = (fn: (r: Restaurant) => boolean) => input.restaurants.filter(fn).length;

  const withAddress = count((r) => Boolean(r.address));
  const withPhone = count((r) => Boolean(r.contact.phone));
  const withHours = count((r) => Boolean(r.openingHours && r.openingHours.status !== 'unknown'));
  const withVerifiedHours = count((r) => r.openingHours?.status === 'verified');
  const withAnyPrice = count((r) => Boolean(r.pricing?.typicalMealRange || r.typicalMealPrice));
  const withInStorePrice = count(
    (r) => r.pricing?.typicalMealRange?.priceSource === 'in_store_verified',
  );
  const withDeliveryPrice = count(
    (r) => r.pricing?.typicalMealRange?.priceSource === 'delivery_reference',
  );
  const withMenuItems = count((r) => (r.menu?.items.length ?? 0) > 0);
  const totalMenuItems = input.restaurants.reduce((sum, r) => sum + (r.menu?.items.length ?? 0), 0);
  const withPhotos = count((r) => r.photos.length > 0 || (r.menu?.menuPhotos.length ?? 0) > 0);
  const withOrderingOrOfficial = count((r) =>
    Boolean(r.contact.officialUrl || r.contact.orderingUrl),
  );
  const withTransportNotes = count((r) =>
    Boolean(r.transport?.walk?.note || r.transport?.ebike?.note || r.transport?.scooter?.note),
  );
  const withGroupDining = count((r) =>
    Boolean(r.groupDining && r.groupDining.status !== 'unknown'),
  );
  const withVerifiedPlaceId = count((r) => Boolean(r.contact.googlePlaceId));
  const withConflictNotes = count((r) => r.provenance.conflictNotes.length > 0);

  s01.addRows([
    {
      category: '核心定位',
      metric: '已查證地址',
      completed: withAddress,
      total: input.restaurants.length,
      rate: pct(withAddress),
      status: 'verified',
      note: '100% 具完整門牌與經緯度',
    },
    {
      category: '核心定位',
      metric: 'Google Place ID（已驗證商家頁）',
      completed: withVerifiedPlaceId,
      total: input.restaurants.length,
      rate: pct(withVerifiedPlaceId),
      status: 'query_fallback',
      note: '目前皆以官方「店名＋分店＋地址」搜尋／導航 URL，無捏造 Place ID',
    },
    {
      category: '聯絡資訊',
      metric: '聯絡電話',
      completed: withPhone,
      total: input.restaurants.length,
      rate: pct(withPhone),
      status: 'web_verified',
      note: '14/15 有公開電話（財哥鹹酥雞接聽情形待確認）',
    },
    {
      category: '聯絡資訊',
      metric: '官方頁或線上點餐連結',
      completed: withOrderingOrOfficial,
      total: input.restaurants.length,
      rate: pct(withOrderingOrOfficial),
      status: 'web_verified',
      note: '食凡、八方雲集、早安山丘、鮮茶道、A-bao、路易莎',
    },
    {
      category: '營業時間',
      metric: '具結構化營業時間（含衝突標註）',
      completed: withHours,
      total: input.restaurants.length,
      rate: pct(withHours),
      status: 'web_verified',
      note: `其中 ${withVerifiedHours} 家已一致查證、${withHours - withVerifiedHours} 家標示時段待核對`,
    },
    {
      category: '價位與菜單',
      metric: '具消費價位參考（全部來源）',
      completed: withAnyPrice,
      total: input.restaurants.length,
      rate: pct(withAnyPrice),
      status: 'delivery_reference',
      note: `外送參考價 ${withDeliveryPrice} 家、食記推估 ${withAnyPrice - withDeliveryPrice - withInStorePrice} 家、店內實價 ${withInStorePrice} 家`,
    },
    {
      category: '價位與菜單',
      metric: '店內門市實價已實地查證',
      completed: withInStorePrice,
      total: input.restaurants.length,
      rate: pct(withInStorePrice),
      status: 'unverified',
      note: '待實地拍攝現場菜單補完，外送價已於 UI 明確標註',
    },
    {
      category: '價位與菜單',
      metric: '具結構化菜單品項',
      completed: withMenuItems,
      total: input.restaurants.length,
      rate: pct(withMenuItems),
      status: 'delivery_reference',
      note: `共收錄 ${totalMenuItems} 筆可追溯品項`,
    },
    {
      category: '用餐情境',
      metric: '多人聚餐適性已查證',
      completed: withGroupDining,
      total: input.restaurants.length,
      rate: pct(withGroupDining),
      status: 'web_verified',
      note: '其餘待實地確認座位數',
    },
    {
      category: '交通與照片',
      metric: '三種交通備註（步行／電輔車／機車）',
      completed: withTransportNotes,
      total: input.restaurants.length,
      rate: pct(withTransportNotes),
      status: 'unverified',
      note: '不推估未驗證分鐘數，待實地補完停車與步行備註',
    },
    {
      category: '交通與照片',
      metric: '已授權店面或菜單照片',
      completed: withPhotos,
      total: input.restaurants.length,
      rate: pct(withPhotos),
      status: 'unverified',
      note: '嚴禁盜圖或 AI 生成照，待實地拍攝',
    },
    {
      category: '資料品質',
      metric: '資料驗證 Fatal Errors',
      completed: validationSummary.errors.length,
      total: 0,
      rate: 0,
      status: validationSummary.errors.length === 0 ? 'verified' : 'conflict',
      note: '透過 validateRestaurantDataset 即時計算',
    },
    {
      category: '資料品質',
      metric: '資料驗證 Warnings（待補完／待覆核）',
      completed: validationSummary.warnings.length,
      total: input.restaurants.length,
      rate: 0,
      status: validationSummary.warnings.length > 0 ? 'unverified' : 'verified',
      note: `含 ${withConflictNotes} 家有來源衝突備註（詳見 12_待實地調查）`,
    },
    {
      category: '候選與排除',
      metric: '隔離候選餐廳數（10_候選餐廳）',
      completed: input.candidatesFile.candidates.length,
      total: input.candidatesFile.candidates.length,
      rate: 100,
      status: 'ready_for_batch_2',
      note: '嚴格隔離，不進入正式地圖與 dist/',
    },
    {
      category: '候選與排除',
      metric: '永久歇業排除數（11_歇業與排除）',
      completed: input.candidatesFile.excludedClosed.length,
      total: input.candidatesFile.excludedClosed.length,
      rate: 100,
      status: 'permanently_closed',
      note: '已複查確認永久歇業',
    },
  ]);
  styleTableSheet(s01, {
    statusColumns: ['status'],
    wrapColumns: ['note'],
  });

  // =========================================================================
  // Sheet 02: 02_餐廳總表
  // =========================================================================
  const s02 = workbook.addWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS);
  s02.columns = [
    { header: 'id（系統鍵勿改）', key: 'id', width: 26 },
    { header: 'slug（系統鍵勿改）', key: 'slug', width: 24 },
    { header: 'name', key: 'name', width: 28 },
    { header: 'aliases（|分隔）', key: 'aliases', width: 22 },
    { header: 'zone', key: 'zone', width: 15 },
    { header: 'zoneLabel', key: 'zoneLabel', width: 14 },
    { header: 'zoneMethod', key: 'zoneMethod', width: 18 },
    { header: 'operatingStatus', key: 'operatingStatus', width: 18 },
    { header: 'address', key: 'address', width: 38 },
    { header: 'lng', key: 'lng', width: 13 },
    { header: 'lat', key: 'lat', width: 13 },
    { header: 'phone', key: 'phone', width: 16 },
    { header: 'googlePlaceId', key: 'googlePlaceId', width: 22 },
    { header: 'googleMapsUrl', key: 'googleMapsUrl', width: 42 },
    { header: 'googleMapsVerificationStatus', key: 'googleMapsVerificationStatus', width: 24 },
    { header: 'officialUrl', key: 'officialUrl', width: 34 },
    { header: 'orderingUrl', key: 'orderingUrl', width: 34 },
    { header: 'priceMin', key: 'priceMin', width: 11 },
    { header: 'priceMax', key: 'priceMax', width: 11 },
    { header: 'priceSource', key: 'priceSource', width: 18 },
    { header: 'minItemPrice', key: 'minItemPrice', width: 13 },
    { header: 'priceNote', key: 'priceNote', width: 38 },
    { header: 'hoursSummary', key: 'hoursSummary', width: 38 },
    { header: 'openingHoursStatus', key: 'openingHoursStatus', width: 18 },
    { header: 'servesLateNight', key: 'servesLateNight', width: 15 },
    { header: 'groupDiningStatus', key: 'groupDiningStatus', width: 18 },
    { header: 'groupDiningHint', key: 'groupDiningHint', width: 34 },
    { header: 'signatureDishes（|分隔）', key: 'signatureDishes', width: 32 },
    { header: 'verificationStatus', key: 'verificationStatus', width: 18 },
    { header: 'lastVerifiedAt', key: 'lastVerifiedAt', width: 14 },
    { header: 'conflictNotes（|分隔）', key: 'conflictNotes', width: 42 },
  ];

  for (const r of input.restaurants) {
    const range = r.pricing?.typicalMealRange ?? null;
    s02.addRow({
      id: r.id,
      slug: r.slug,
      name: r.name,
      aliases: r.aliases.join(' | '),
      zone: r.zone,
      zoneLabel: CAMPUS_ZONE_LABELS[r.zone],
      zoneMethod: r.zoneAssignment?.method ?? '',
      operatingStatus: r.operatingStatus,
      address: r.address ?? '',
      lng: r.coordinates.lng,
      lat: r.coordinates.lat,
      phone: r.contact.phone ?? '',
      googlePlaceId: r.contact.googlePlaceId ?? '',
      googleMapsUrl: r.contact.googleMapsUrl ?? r.contact.externalMapUrl ?? '',
      googleMapsVerificationStatus: r.contact.googleMapsVerificationStatus ?? 'query_fallback',
      officialUrl: r.contact.officialUrl ?? '',
      orderingUrl: r.contact.orderingUrl ?? '',
      priceMin: range?.min ?? r.typicalMealPrice?.min ?? '',
      priceMax: range?.max ?? r.typicalMealPrice?.max ?? '',
      priceSource: range?.priceSource ?? '',
      minItemPrice: r.pricing?.minItemPrice ?? '',
      priceNote: r.pricing?.priceNote ?? '',
      hoursSummary: r.hoursSummary ?? '',
      openingHoursStatus: r.openingHours?.status ?? 'unknown',
      servesLateNight: formatExcelBoolean(r.servesLateNight),
      groupDiningStatus: r.groupDining?.status ?? 'unknown',
      groupDiningHint: r.groupDining?.hint ?? '',
      signatureDishes: r.signatureDishes.join(' | '),
      verificationStatus: r.provenance.verificationStatus,
      lastVerifiedAt: r.provenance.lastVerifiedAt ?? '',
      conflictNotes: r.provenance.conflictNotes.join(' | '),
    });
  }

  styleTableSheet(s02, {
    statusColumns: [
      'operatingStatus',
      'googleMapsVerificationStatus',
      'priceSource',
      'openingHoursStatus',
      'groupDiningStatus',
      'verificationStatus',
    ],
    textColumns: ['id', 'slug', 'phone', 'googlePlaceId', 'lastVerifiedAt'],
    coordColumns: ['lng', 'lat'],
    currencyColumns: ['priceMin', 'priceMax', 'minItemPrice'],
    wrapColumns: ['address', 'priceNote', 'hoursSummary', 'groupDiningHint', 'conflictNotes'],
    dropdowns: {
      zone: [
        'on_campus',
        'dachi',
        'zhongchi',
        'xiaochi',
        'shennong_rd',
        'daxue_rd',
        'extended_area',
        'unclassified',
      ],
      zoneMethod: [
        'manual_override',
        'verified_local_info',
        'geometry_match',
        'road_address_match',
        'campus_bounds_match',
        'needs_review',
      ],
      operatingStatus: ['open', 'temporarily_closed', 'permanently_closed', 'unverified'],
      googleMapsVerificationStatus: [
        'verified_place',
        'query_fallback',
        'coordinate_fallback',
        'needs_review',
      ],
      priceSource: ['in_store_verified', 'delivery_reference', 'estimated'],
      openingHoursStatus: ['verified', 'estimated', 'unknown', 'conflict'],
      servesLateNight: ['Y', 'N'],
      groupDiningStatus: ['suitable', 'limited', 'unsuitable', 'unknown'],
      verificationStatus: ['field_verified', 'web_verified', 'unverified', 'conflict'],
    },
  });

  // =========================================================================
  // Sheet 03: 03_營業時間 (15 × 7 = 105 rows)
  // =========================================================================
  const s03 = workbook.addWorksheet(EXCEL_SHEET_NAMES.HOURS);
  s03.columns = [
    { header: 'restaurantId', key: 'restaurantId', width: 26 },
    { header: 'restaurantName', key: 'restaurantName', width: 26 },
    { header: 'dayOfWeek', key: 'dayOfWeek', width: 12 },
    { header: 'dayLabel', key: 'dayLabel', width: 10 },
    { header: 'hoursStatus', key: 'hoursStatus', width: 14 },
    { header: 'isClosed', key: 'isClosed', width: 10 },
    { header: 'slot1Open', key: 'slot1Open', width: 12 },
    { header: 'slot1Close', key: 'slot1Close', width: 12 },
    { header: 'slot2Open', key: 'slot2Open', width: 12 },
    { header: 'slot2Close', key: 'slot2Close', width: 12 },
    { header: 'closedDaysLabel', key: 'closedDaysLabel', width: 24 },
    { header: 'seasonalNote', key: 'seasonalNote', width: 26 },
    { header: 'verifiedAt', key: 'verifiedAt', width: 14 },
    { header: 'sourceNote', key: 'sourceNote', width: 42 },
  ];

  const weekdays: WeekdayKey[] = ['1', '2', '3', '4', '5', '6', '0'];
  for (const r of input.restaurants) {
    const oh = r.openingHours;
    for (const day of weekdays) {
      const slots = oh?.regular?.[day];
      const isClosed = oh?.regular ? (slots === null ? 'Y' : 'N') : '';
      s03.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        dayOfWeek: day,
        dayLabel: WEEKDAY_LABELS[day] ?? day,
        hoursStatus: oh?.status ?? 'unknown',
        isClosed,
        slot1Open: slots?.[0]?.open ?? '',
        slot1Close: slots?.[0]?.close ?? '',
        slot2Open: slots?.[1]?.open ?? '',
        slot2Close: slots?.[1]?.close ?? '',
        closedDaysLabel: oh?.closedDaysLabel ?? '',
        seasonalNote: oh?.seasonalNote ?? '',
        verifiedAt: oh?.verifiedAt ?? '',
        sourceNote: oh?.sourceNote ?? '',
      });
    }
  }
  styleTableSheet(s03, {
    statusColumns: ['hoursStatus'],
    textColumns: [
      'restaurantId',
      'dayOfWeek',
      'slot1Open',
      'slot1Close',
      'slot2Open',
      'slot2Close',
      'verifiedAt',
    ],
    wrapColumns: ['closedDaysLabel', 'seasonalNote', 'sourceNote'],
    dropdowns: {
      dayOfWeek: ['0', '1', '2', '3', '4', '5', '6'],
      hoursStatus: ['verified', 'estimated', 'unknown', 'conflict'],
      isClosed: ['Y', 'N'],
    },
  });

  // =========================================================================
  // Sheet 04: 04_菜單與餐點
  // =========================================================================
  const s04 = workbook.addWorksheet(EXCEL_SHEET_NAMES.MENU);
  s04.columns = [
    { header: 'restaurantId', key: 'restaurantId', width: 26 },
    { header: 'restaurantName', key: 'restaurantName', width: 26 },
    { header: 'itemId', key: 'itemId', width: 24 },
    { header: 'category', key: 'category', width: 22 },
    { header: 'itemName', key: 'itemName', width: 26 },
    { header: 'price', key: 'price', width: 11 },
    { header: 'description', key: 'description', width: 36 },
    { header: 'comboNote', key: 'comboNote', width: 28 },
    { header: 'isSignature', key: 'isSignature', width: 12 },
    { header: 'isRecommended', key: 'isRecommended', width: 14 },
    { header: 'recommendationReason', key: 'recommendationReason', width: 28 },
    { header: 'source', key: 'source', width: 32 },
    { header: 'lastVerifiedAt', key: 'lastVerifiedAt', width: 14 },
  ];

  for (const r of input.restaurants) {
    for (const item of r.menu?.items ?? []) {
      s04.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        itemId: item.id,
        category: item.category,
        itemName: item.name,
        price: item.price ?? '',
        description: item.description ?? '',
        comboNote: item.comboNote ?? '',
        isSignature: formatExcelBoolean(item.isSignature),
        isRecommended: formatExcelBoolean(item.isRecommended),
        recommendationReason: item.recommendationReason ?? '',
        source: item.source ?? '',
        lastVerifiedAt: item.lastVerifiedAt ?? '',
      });
    }
  }
  styleTableSheet(s04, {
    textColumns: ['restaurantId', 'itemId', 'lastVerifiedAt'],
    currencyColumns: ['price'],
    wrapColumns: ['description', 'comboNote', 'recommendationReason', 'source'],
    dropdowns: {
      isSignature: ['Y', 'N'],
      isRecommended: ['Y', 'N'],
    },
  });

  // =========================================================================
  // Sheet 05: 05_餐廳標籤
  // =========================================================================
  const s05 = workbook.addWorksheet(EXCEL_SHEET_NAMES.TAGS);
  s05.columns = [
    { header: 'restaurantId', key: 'restaurantId', width: 26 },
    { header: 'restaurantName', key: 'restaurantName', width: 26 },
    { header: 'tagCategory', key: 'tagCategory', width: 14 },
    { header: 'tagId', key: 'tagId', width: 22 },
    { header: 'tagLabel', key: 'tagLabel', width: 20 },
    { header: 'action', key: 'action', width: 12 },
  ];

  const tagUsageCounts = new Map<string, number>();
  for (const r of input.restaurants) {
    const cuisines = r.tags?.cuisines ?? [];
    const flavors = r.tags?.flavors ?? [];
    const occasions = r.tags?.occasions ?? [];

    for (const id of cuisines) {
      tagUsageCounts.set(`cuisine:${id}`, (tagUsageCounts.get(`cuisine:${id}`) ?? 0) + 1);
      s05.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        tagCategory: 'cuisine',
        tagId: id,
        tagLabel: getCuisineLabel(id),
        action: 'keep',
      });
    }
    for (const id of flavors) {
      tagUsageCounts.set(`flavor:${id}`, (tagUsageCounts.get(`flavor:${id}`) ?? 0) + 1);
      s05.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        tagCategory: 'flavor',
        tagId: id,
        tagLabel: getFlavorLabel(id),
        action: 'keep',
      });
    }
    for (const id of occasions) {
      tagUsageCounts.set(`occasion:${id}`, (tagUsageCounts.get(`occasion:${id}`) ?? 0) + 1);
      s05.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        tagCategory: 'occasion',
        tagId: id,
        tagLabel: getOccasionLabel(id),
        action: 'keep',
      });
    }
  }
  styleTableSheet(s05, {
    textColumns: ['restaurantId', 'tagId'],
    dropdowns: {
      tagCategory: ['cuisine', 'flavor', 'occasion'],
      action: ['keep', 'add', 'remove'],
    },
  });

  // =========================================================================
  // Sheet 06: 06_標籤字典 (ALL 27 controlled tags including unused tags!)
  // =========================================================================
  const s06 = workbook.addWorksheet(EXCEL_SHEET_NAMES.TAG_DICTIONARY);
  s06.columns = [
    { header: 'tagCategory', key: 'tagCategory', width: 14 },
    { header: 'tagId', key: 'tagId', width: 22 },
    { header: 'label', key: 'label', width: 20 },
    { header: 'usageCount', key: 'usageCount', width: 12 },
    { header: 'definition', key: 'definition', width: 42 },
    { header: 'synonyms（|分隔）', key: 'synonyms', width: 32 },
    { header: 'assignmentCriteria', key: 'assignmentCriteria', width: 36 },
    { header: 'assignmentMode', key: 'assignmentMode', width: 16 },
    { header: 'proposalStatus', key: 'proposalStatus', width: 16 },
  ];

  for (const entry of TAG_DICTIONARY_METADATA) {
    s06.addRow({
      tagCategory: entry.category,
      tagId: entry.tagId,
      label: entry.label,
      usageCount: tagUsageCounts.get(`${entry.category}:${entry.tagId}`) ?? 0,
      definition: entry.definition,
      synonyms: entry.synonyms.join(' | '),
      assignmentCriteria: entry.assignmentCriteria,
      assignmentMode: entry.assignmentMode,
      proposalStatus: 'existing',
    });
  }
  styleTableSheet(s06, {
    statusColumns: ['assignmentMode', 'proposalStatus'],
    textColumns: ['tagId'],
    wrapColumns: ['definition', 'synonyms', 'assignmentCriteria'],
    dropdowns: {
      tagCategory: ['cuisine', 'flavor', 'occasion'],
      assignmentMode: ['manual', 'semi_auto'],
      proposalStatus: ['existing', 'proposed'],
    },
  });

  // =========================================================================
  // Sheet 07: 07_交通與便利性 (15 × 3 = 45 rows)
  // =========================================================================
  const s07 = workbook.addWorksheet(EXCEL_SHEET_NAMES.TRANSPORT);
  s07.columns = [
    { header: 'restaurantId', key: 'restaurantId', width: 26 },
    { header: 'restaurantName', key: 'restaurantName', width: 26 },
    { header: 'mode', key: 'mode', width: 12 },
    { header: 'modeLabel', key: 'modeLabel', width: 14 },
    { header: 'accessibility', key: 'accessibility', width: 16 },
    { header: 'note', key: 'note', width: 44 },
    { header: 'travelSummary', key: 'travelSummary', width: 34 },
  ];

  const modes: Array<'walk' | 'ebike' | 'scooter'> = ['walk', 'ebike', 'scooter'];
  for (const r of input.restaurants) {
    for (const mode of modes) {
      const entry = r.transport?.[mode];
      s07.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        mode,
        modeLabel: TRANSPORT_MODE_LABELS[mode],
        accessibility: entry?.accessibility ?? 'unknown',
        note: entry?.note ?? '',
        travelSummary: mode === 'walk' ? (r.travelSummary ?? '') : '',
      });
    }
  }
  styleTableSheet(s07, {
    statusColumns: ['accessibility'],
    textColumns: ['restaurantId', 'mode'],
    wrapColumns: ['note', 'travelSummary'],
    dropdowns: {
      mode: ['walk', 'ebike', 'scooter'],
      accessibility: ['convenient', 'moderate', 'inconvenient', 'unknown'],
    },
  });

  // =========================================================================
  // Sheet 08: 08_照片與授權
  // =========================================================================
  const s08 = workbook.addWorksheet(EXCEL_SHEET_NAMES.PHOTOS);
  s08.columns = [
    { header: 'restaurantId', key: 'restaurantId', width: 26 },
    { header: 'restaurantName', key: 'restaurantName', width: 26 },
    { header: 'photoScope', key: 'photoScope', width: 16 },
    { header: 'photoId', key: 'photoId', width: 22 },
    { header: 'photoType', key: 'photoType', width: 14 },
    { header: 'url', key: 'url', width: 44 },
    { header: 'alt', key: 'alt', width: 28 },
    { header: 'source', key: 'source', width: 26 },
    { header: 'licenseStatus', key: 'licenseStatus', width: 20 },
    { header: 'capturedAt', key: 'capturedAt', width: 14 },
  ];

  for (const r of input.restaurants) {
    for (const p of r.photos) {
      s08.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        photoScope: 'restaurant',
        photoId: p.id,
        photoType: p.type,
        url: p.url,
        alt: p.alt,
        source: p.source,
        licenseStatus: p.licenseStatus,
        capturedAt: p.capturedAt ?? '',
      });
    }
    for (const p of r.menu?.menuPhotos ?? []) {
      s08.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        photoScope: 'menu',
        photoId: p.id,
        photoType: p.type,
        url: p.url,
        alt: p.alt,
        source: p.source,
        licenseStatus: p.licenseStatus,
        capturedAt: p.capturedAt ?? '',
      });
    }
  }
  styleTableSheet(s08, {
    statusColumns: ['licenseStatus'],
    textColumns: ['restaurantId', 'photoId', 'capturedAt'],
    wrapColumns: ['url', 'alt', 'source'],
    dropdowns: {
      photoScope: ['restaurant', 'menu'],
      photoType: ['storefront', 'interior', 'food', 'menu'],
      licenseStatus: ['self_captured', 'official_authorized', 'cc_licensed', 'pending_review'],
    },
  });

  // =========================================================================
  // Sheet 09: 09_資料來源
  // =========================================================================
  const s09 = workbook.addWorksheet(EXCEL_SHEET_NAMES.SOURCES);
  s09.columns = [
    { header: 'restaurantId', key: 'restaurantId', width: 26 },
    { header: 'restaurantName', key: 'restaurantName', width: 26 },
    { header: 'sourceLabel', key: 'sourceLabel', width: 32 },
    { header: 'sourceType', key: 'sourceType', width: 20 },
    { header: 'url', key: 'url', width: 46 },
    { header: 'publishedAt', key: 'publishedAt', width: 14 },
    { header: 'checkedAt', key: 'checkedAt', width: 14 },
    { header: 'usageNote', key: 'usageNote', width: 44 },
  ];

  for (const r of input.restaurants) {
    for (const src of r.provenance.sources) {
      s09.addRow({
        restaurantId: r.id,
        restaurantName: r.name,
        sourceLabel: src.label,
        sourceType: src.type,
        url: src.url ?? '',
        publishedAt: src.publishedAt ?? '',
        checkedAt: src.checkedAt ?? '',
        usageNote: src.usageNote ?? '',
      });
    }
  }
  styleTableSheet(s09, {
    textColumns: ['restaurantId', 'publishedAt', 'checkedAt'],
    wrapColumns: ['sourceLabel', 'url', 'usageNote'],
    dropdowns: {
      sourceType: [
        'official',
        'government_registry',
        'osm',
        'delivery_platform',
        'public_directory',
        'field_visit',
        'po_override',
      ],
    },
  });

  // =========================================================================
  // Sheet 10: 10_候選餐廳
  // =========================================================================
  const s10 = workbook.addWorksheet(EXCEL_SHEET_NAMES.CANDIDATES);
  s10.columns = [
    { header: 'name', key: 'name', width: 28 },
    { header: 'candidateZone', key: 'candidateZone', width: 22 },
    { header: 'status', key: 'status', width: 24 },
    { header: 'addressHint', key: 'addressHint', width: 40 },
    { header: 'phone', key: 'phone', width: 16 },
    { header: 'hoursHint', key: 'hoursHint', width: 38 },
    { header: 'orderingUrl', key: 'orderingUrl', width: 38 },
    { header: 'sourceHint', key: 'sourceHint', width: 36 },
    { header: 'reasonNotPublished', key: 'reasonNotPublished', width: 44 },
  ];

  for (const c of input.candidatesFile.candidates) {
    s10.addRow({
      name: c.name,
      candidateZone: c.candidateZone,
      status: c.status,
      addressHint: c.knownInfo?.addressHint ?? '',
      phone: c.knownInfo?.phone ?? '',
      hoursHint: c.knownInfo?.hoursHint ?? '',
      orderingUrl: c.knownInfo?.orderingUrl ?? '',
      sourceHint: c.knownInfo?.sourceHint ?? '',
      reasonNotPublished: c.reasonNotPublished ?? '',
    });
  }
  styleTableSheet(s10, {
    statusColumns: ['status'],
    textColumns: ['phone'],
    wrapColumns: ['addressHint', 'hoursHint', 'sourceHint', 'reasonNotPublished'],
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
      status: [
        'ready_for_batch_2',
        'pending_field_check',
        'pending_coordinates',
        'pending_operating_status',
        'boundary_review',
        'conflict',
      ],
    },
  });

  // =========================================================================
  // Sheet 11: 11_歇業與排除
  // =========================================================================
  const s11 = workbook.addWorksheet(EXCEL_SHEET_NAMES.CLOSED);
  s11.columns = [
    { header: 'name', key: 'name', width: 30 },
    { header: 'addressHint', key: 'addressHint', width: 36 },
    { header: 'checkedAt', key: 'checkedAt', width: 14 },
    { header: 'status', key: 'status', width: 20 },
    { header: 'reason', key: 'reason', width: 52 },
  ];

  for (const ex of input.candidatesFile.excludedClosed) {
    s11.addRow({
      name: ex.name,
      addressHint: ex.addressHint ?? '',
      checkedAt: ex.checkedAt ?? '',
      status: 'permanently_closed',
      reason: ex.reason,
    });
  }
  styleTableSheet(s11, {
    statusColumns: ['status'],
    textColumns: ['checkedAt'],
    wrapColumns: ['addressHint', 'reason'],
  });

  // =========================================================================
  // Sheet 12: 12_待實地調查 (Actionable Field Survey Checklist)
  // =========================================================================
  const s12 = workbook.addWorksheet(EXCEL_SHEET_NAMES.FIELD_SURVEY);
  s12.columns = [
    { header: '優先級', key: 'priority', width: 12 },
    { header: '分類', key: 'category', width: 18 },
    { header: '目標店家 / ID', key: 'target', width: 32 },
    { header: '生活圈', key: 'zone', width: 14 },
    { header: '需實地確認事項', key: 'task', width: 54 },
    { header: '建議回填工作表', key: 'targetSheet', width: 22 },
  ];

  // 1. Auto-populate from live validation warnings
  for (const w of validationSummary.warnings) {
    const matched = input.restaurants.find((r) => w.target.startsWith(r.id));
    s12.addRow({
      priority: w.code === 'HAS_CONFLICT_NOTES' ? 'high' : 'medium',
      category: w.code,
      target: w.target,
      zone: matched ? CAMPUS_ZONE_LABELS[matched.zone] : '',
      task: w.message,
      targetSheet:
        w.code === 'HOURS_UNKNOWN'
          ? EXCEL_SHEET_NAMES.HOURS
          : w.code === 'PRICE_UNKNOWN'
            ? EXCEL_SHEET_NAMES.RESTAURANTS
            : EXCEL_SHEET_NAMES.RESTAURANTS,
    });
  }

  // 2. Delivery-reference stores needing in-store menu photo & actual price verification
  for (const r of input.restaurants) {
    if (r.pricing?.typicalMealRange?.priceSource === 'delivery_reference') {
      s12.addRow({
        priority: 'medium',
        category: 'IN_STORE_PRICE',
        target: `${r.id} (${r.name})`,
        zone: CAMPUS_ZONE_LABELS[r.zone],
        task: '目前僅有外送平台參考價，請實地拍攝現場菜單並確認店內實價',
        targetSheet: `${EXCEL_SHEET_NAMES.RESTAURANTS} / ${EXCEL_SHEET_NAMES.MENU}`,
      });
    }
    if (r.photos.length === 0 && (r.menu?.menuPhotos.length ?? 0) === 0) {
      s12.addRow({
        priority: 'low',
        category: 'PHOTO_MISSING',
        target: `${r.id} (${r.name})`,
        zone: CAMPUS_ZONE_LABELS[r.zone],
        task: '尚無自拍／授權之店面與現場菜單照片',
        targetSheet: EXCEL_SHEET_NAMES.PHOTOS,
      });
    }
  }

  // 3. Top priority candidates ready for batch 2 or needing conflict resolution
  for (const c of input.candidatesFile.candidates) {
    if (
      c.status === 'ready_for_batch_2' ||
      c.status === 'conflict' ||
      c.status === 'boundary_review'
    ) {
      s12.addRow({
        priority: c.status === 'conflict' ? 'high' : 'medium',
        category: `CANDIDATE_${c.status.toUpperCase()}`,
        target: c.name,
        zone: c.candidateZone,
        task: `${c.knownInfo?.addressHint ?? ''}｜${c.reasonNotPublished ?? '待實地定位與菜單核對'}`,
        targetSheet: EXCEL_SHEET_NAMES.CANDIDATES,
      });
    }
  }

  styleTableSheet(s12, {
    statusColumns: ['priority'],
    wrapColumns: ['target', 'task', 'targetSheet'],
  });

  return {
    workbook,
    dataHash,
    sheetNames: workbook.worksheets.map((ws) => ws.name),
    validationSummary,
  };
}
