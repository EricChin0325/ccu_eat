import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { DiningZone, Restaurant } from '../data/schema.ts';
import {
  CORE_NON_CUISINE_TAGS,
  FEATURE_TAG_IDS,
  LEGACY_NON_CORE_TAGS,
  OFFICIAL_CUISINE_TAGS,
  TAG_DICTIONARY_METADATA,
} from '../data/tagDictionary.ts';
import {
  DEFERRED_CUISINE_SUBCATEGORIES,
  HIERARCHICAL_CUISINE_CHILDREN,
  HIERARCHICAL_CUISINE_PARENTS,
  RESTAURANT_CUISINE_SUGGESTIONS,
  evaluateProductionCompleteness,
  matchHierarchicalCuisineQuery,
} from './cuisineTaxonomyProposal.ts';
import { validateRestaurantDataset } from './dataValidator.ts';
import { buildCcuEatsWorkbook } from './excelExporter.ts';
import {
  EXCEL_SCHEMA_VERSION,
  EXCEL_SHEET_NAMES,
  extractExcelCellText,
  type PendingCandidatesFile,
} from './excelSchema.ts';
import { convertFieldworkWorkbooks } from './fieldworkConverter.ts';
import { buildFieldworkWorkbook } from './fieldworkExporter.ts';
import {
  FIELDWORK_FORMAT_VERSION,
  FIELDWORK_SHEET_NAMES,
  normalizeFieldworkHeader,
} from './fieldworkSchema.ts';
import { parseNaturalOpeningHours } from './naturalHoursParser.ts';
import {
  APPROVED_TAG_PROPOSALS,
  ARCHIVED_NON_APPROVED_PROPOSALS,
  DYNAMIC_SYSTEM_ATTRIBUTES,
  REJECTED_TAG_PROPOSALS,
  STUDENT_TAG_PROPOSALS,
  checkTagSemanticConflict,
} from './tagProposals.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../../../..');

function loadIsolatedLiveData(): {
  restaurants: Restaurant[];
  diningZones: DiningZone[];
  candidatesFile: PendingCandidatesFile;
} {
  const restaurants = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'restaurants.json'), 'utf8'),
  ) as Restaurant[];
  const diningZones = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'dining-zones.json'), 'utf8'),
  ) as DiningZone[];
  const candidatesFile = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'candidates', 'pending-restaurants.json'), 'utf8'),
  ) as PendingCandidatesFile;
  return { restaurants, diningZones, candidatesFile };
}

async function roundTripXlsx(wb: ExcelJS.Workbook): Promise<ExcelJS.Workbook> {
  const buf = await wb.xlsx.writeBuffer();
  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(buf as unknown as ArrayBuffer);
  return reloaded;
}

function findCol(ws: ExcelJS.Worksheet, headerName: string): number {
  let found = -1;
  ws.getRow(1).eachCell((cell, col) => {
    if (normalizeFieldworkHeader(extractExcelCellText(cell.value)) === headerName) {
      found = col;
    }
  });
  if (found === -1) throw new Error(`Header "${headerName}" not found in sheet ${ws.name}`);
  return found;
}

function findRowByCol(ws: ExcelJS.Worksheet, headerName: string, target: string): ExcelJS.Row {
  const col = findCol(ws, headerName);
  for (let r = 3; r <= ws.rowCount; r += 1) {
    if (extractExcelCellText(ws.getRow(r).getCell(col).value) === target) {
      return ws.getRow(r);
    }
  }
  throw new Error(`Row "${target}" not found in ${ws.name}.${headerName}`);
}

describe('Task 002.3 — Natural-Language Opening Hours Parser', () => {
  it('parses daily, weekday multi-slot, cross-midnight, seasonal, temporary closed, and flags unparseable text', () => {
    const daily = parseNaturalOpeningHours('每天 11:00–20:00');
    expect(daily.kind).toBe('structured');
    expect(daily.needsManualReview).toBe(false);
    expect(daily.isOvernight).toBe(false);
    expect(daily.openingHours?.timezone).toBe('Asia/Taipei');
    expect(daily.openingHours?.regular?.['1']).toEqual([{ open: '11:00', close: '20:00' }]);
    expect(daily.openingHours?.regular?.['0']).toEqual([{ open: '11:00', close: '20:00' }]);

    const multiSlot = parseNaturalOpeningHours('週一至週五 11:00–14:00、17:00–20:00，六日公休');
    expect(multiSlot.kind).toBe('structured');
    expect(multiSlot.needsManualReview).toBe(false);
    expect(multiSlot.openingHours?.regular?.['1']).toEqual([
      { open: '11:00', close: '14:00' },
      { open: '17:00', close: '20:00' },
    ]);
    expect(multiSlot.openingHours?.regular?.['6']).toEqual([]);
    expect(multiSlot.openingHours?.regular?.['0']).toEqual([]);

    const overnight = parseNaturalOpeningHours('週二公休，其餘 17:00–隔日 01:00');
    expect(overnight.kind).toBe('structured');
    expect(overnight.isOvernight).toBe(true);
    expect(overnight.openingHours?.regular?.['2']).toEqual([]);
    expect(overnight.openingHours?.regular?.['3']).toEqual([{ open: '17:00', close: '01:00' }]);

    const seasonal = parseNaturalOpeningHours('寒暑假營業時間待確認');
    expect(seasonal.needsManualReview).toBe(true);
    expect(seasonal.openingHours?.seasonalNote).toContain('寒暑假');
    expect(seasonal.openingHours?.regular).toBeNull();

    const tempClosed = parseNaturalOpeningHours('臨時休業（店內整修至下週）');
    expect(tempClosed.kind).toBe('temporary_closed');
    expect(tempClosed.openingHours?.temporaryClosure?.isClosed).toBe(true);

    const ambiguous = parseNaturalOpeningHours('看老闆心情，中午賣完為止');
    expect(ambiguous.kind).toBe('needs_review');
    expect(ambiguous.needsManualReview).toBe(true);
    expect(ambiguous.rawText).toBe('看老闆心情，中午賣完為止');
    expect(ambiguous.openingHours?.regular).toBeNull();
  });
});

describe('Task 002.3 Revision — PO Tag Governance, Hierarchical Cuisine Proposal & Search Semantics', () => {
  it('enforces exact PO tag audit decisions (33 official tags, 10 core non-cuisine, 38 proposals accounted for, 0 auto-applied to production)', () => {
    const { restaurants } = loadIsolatedLiveData();

    // 27 preserved + 6 newly PO-approved = 33 official controlled tags
    expect(TAG_DICTIONARY_METADATA).toHaveLength(33);
    expect(OFFICIAL_CUISINE_TAGS).toHaveLength(12);
    expect(CORE_NON_CUISINE_TAGS).toHaveLength(10);
    expect(LEGACY_NON_CORE_TAGS).toHaveLength(11);
    expect(FEATURE_TAG_IDS).toEqual([
      'large_portion',
      'free_rice_refill',
      'free_noodle_refill',
      'free_soup_refill',
      'free_drink',
      'open_during_vacations',
    ]);

    // 38 historical proposals exact accounting: 6 approved + 16 rejected + 11 reused + 2 veg deferred + 3 transport structured = 38
    expect(STUDENT_TAG_PROPOSALS).toHaveLength(38);
    expect(APPROVED_TAG_PROPOSALS).toHaveLength(6);
    expect(REJECTED_TAG_PROPOSALS).toHaveLength(16);
    expect(STUDENT_TAG_PROPOSALS.filter((p) => p.reviewStatus === 'reused_existing')).toHaveLength(
      11,
    );
    expect(
      STUDENT_TAG_PROPOSALS.filter((p) => p.reviewStatus === 'deferred_coarse_veg'),
    ).toHaveLength(2);
    expect(
      STUDENT_TAG_PROPOSALS.filter((p) => p.reviewStatus === 'structured_field_transport'),
    ).toHaveLength(3);
    expect(ARCHIVED_NON_APPROVED_PROPOSALS).toHaveLength(32);

    // Approving tag definitions MUST NOT auto-assign any of the 6 new tags to any production restaurant!
    for (const r of restaurants) {
      expect(r.tags?.features ?? []).toEqual([]);
    }

    // Previously rejected proposals are detected cleanly
    expect(checkTagSemanticConflict('有冷氣').kind).toBe('previously_rejected');
    expect(checkTagSemanticConflict('LINE Pay').kind).toBe('previously_rejected');
    expect(checkTagSemanticConflict('百元內').kind).toBe('dynamic_blocked');
  });

  it('provides evidence-grounded local hierarchical cuisine proposals for all 48 stores and deterministic search semantics', () => {
    const { restaurants, candidatesFile } = loadIsolatedLiveData();

    // All proposals strictly pending PO approval
    expect(HIERARCHICAL_CUISINE_PARENTS).toHaveLength(11);
    expect(HIERARCHICAL_CUISINE_CHILDREN).toHaveLength(11);
    expect(DEFERRED_CUISINE_SUBCATEGORIES.length).toBeGreaterThanOrEqual(5);
    for (const node of [...HIERARCHICAL_CUISINE_PARENTS, ...HIERARCHICAL_CUISINE_CHILDREN]) {
      expect(node.reviewStatus).toBe('pending_po_approval');
    }

    // Covers ALL 48 real stores (15 production + 33 candidates) with zero guessing on clue-less stores
    expect(RESTAURANT_CUISINE_SUGGESTIONS).toHaveLength(
      restaurants.length + candidatesFile.candidates.length,
    );
    const ids = new Set(RESTAURANT_CUISINE_SUGGESTIONS.map((s) => s.targetId));
    for (const r of restaurants) expect(ids.has(r.id)).toBe(true);
    for (const c of candidatesFile.candidates) expect(ids.has(c.candidateId!)).toBe(true);

    // Clue-less stores explicitly do NOT guess parent categories
    for (const name of ['七里香（中正神農店）', '嘉農小館', 'CHEESE FUN', '伊卓島']) {
      const s = RESTAURANT_CUISINE_SUGGESTIONS.find((x) => x.name === name)!;
      expect(s.confidence).toBe('insufficient_needs_field');
      expect(s.suggestedParents).toEqual([]);
    }

    // Search contract verification (Section 3):
    // 1. Selecting parent only (`noodles`) matches parent + all children
    expect(matchHierarchicalCuisineQuery(['noodles.beef_noodle'], ['noodles'])).toBe(true);
    expect(matchHierarchicalCuisineQuery(['noodles'], ['noodles'])).toBe(true);
    expect(matchHierarchicalCuisineQuery(['rice.fried_rice'], ['noodles'])).toBe(false);
    // 2. Selecting specific child narrows results
    expect(matchHierarchicalCuisineQuery(['noodles.beef_noodle'], ['noodles.pot_noodle'])).toBe(
      false,
    );
    expect(matchHierarchicalCuisineQuery(['noodles.pot_noodle'], ['noodles.pot_noodle'])).toBe(
      true,
    );
    // 3. Selecting multiple children under same parent = OR
    expect(
      matchHierarchicalCuisineQuery(
        ['noodles.pot_noodle'],
        ['noodles.beef_noodle', 'noodles.pot_noodle'],
      ),
    ).toBe(true);
    // 4. Multi-cuisine restaurant matches any of its branches
    expect(
      matchHierarchicalCuisineQuery(['rice.fried_rice', 'noodles.stir_fried_noodle'], ['rice']),
    ).toBe(true);
    expect(
      matchHierarchicalCuisineQuery(['rice.fried_rice', 'noodles.stir_fried_noodle'], ['noodles']),
    ).toBe(true);

    // Internal completeness level check (Level 1 for current production stores lacking in-store price/menu photo)
    const chiviensComp = evaluateProductionCompleteness(
      restaurants.find((r) => r.id === 'ccu-dachi-chiviens')!,
    );
    expect(chiviensComp.level).toBe('Level 1 基本收錄');
  });

  it('blocks unverified menu items from being marked isRecommended: true in dataValidator', () => {
    const { restaurants, diningZones } = loadIsolatedLiveData();
    const mutated = structuredClone(restaurants);
    const chiv = mutated.find((r) => r.id === 'ccu-dachi-chiviens')!;
    chiv.menu!.items[0]!.isRecommended = true; // Still verificationStatus === 'unverified'!

    const validation = validateRestaurantDataset({
      diningZonesRaw: diningZones,
      restaurantsRaw: mutated,
    });
    expect(validation.valid).toBe(false);
    expect(validation.errors.some((e) => e.code === 'UNVERIFIED_RECOMMENDED_ITEM')).toBe(true);
  });
});

describe('Task 002.3 — Engineering Excel v2.3.0 & Streamlined Fieldwork Excel v1.1.0 Suite', () => {
  it('1. verifies Engineering Excel v2.3.0 (33 controlled tags incl. feature category, full-range AutoFilter, +50 rows, soft protection, fixed hours enum, stable candidateId)', () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });

    const s2 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    expect(String(s2.autoFilter)).toMatch(/^A1:[A-Z]+\d+$/);
    expect(String(s2.autoFilter)).not.toMatch(/^A1:[A-Z]+1$/);
    expect(s2.rowCount).toBeGreaterThanOrEqual(2 + restaurants.length + 50);
    expect(Boolean((s2 as unknown as { sheetProtection?: unknown }).sheetProtection)).toBe(true);

    const s6 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.TAG_DICTIONARY)!;
    let dictCount = 0;
    let featureTagCount = 0;
    for (let r = 3; r <= s6.rowCount; r += 1) {
      const cat = extractExcelCellText(s6.getRow(r).getCell(1).value);
      if (cat) dictCount += 1;
      if (cat === 'feature') featureTagCount += 1;
    }
    expect(dictCount).toBe(33);
    expect(featureTagCount).toBe(6);

    const s10 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.CANDIDATES)!;
    expect(extractExcelCellText(s10.getRow(1).getCell(1).value)).toContain('candidateId');
    for (let r = 3; r < 3 + candidatesFile.candidates.length; r += 1) {
      expect(extractExcelCellText(s10.getRow(r).getCell(1).value)).toMatch(/^cand-/);
    }

    const s14 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.EXAMPLES)!;
    let foundHoursExample = false;
    for (let r = 3; r <= s14.rowCount; r += 1) {
      const target = extractExcelCellText(s14.getRow(r).getCell(2).value);
      const sample = extractExcelCellText(s14.getRow(r).getCell(3).value);
      if (target === '03_營業時間') {
        foundHoursExample = true;
        expect(sample).toContain('status=verified');
        expect(sample).not.toContain('status=field_verified');
      }
    }
    expect(foundHoursExample).toBe(true);
    expect(EXCEL_SCHEMA_VERSION).toBe('2.3.0');
  });

  it('2. exports streamlined 6-sheet Fieldwork XLSX v1.1.0 with 10 core feature columns, AI vs human cuisine columns, cross-sheet new-store dropdowns, zero rejected survey columns & zero delivery prices', async () => {
    const { restaurants, candidatesFile } = loadIsolatedLiveData();
    const built = buildFieldworkWorkbook({ restaurants, candidatesFile });

    expect(built.sheetNames).toEqual([
      FIELDWORK_SHEET_NAMES.GUIDE,
      FIELDWORK_SHEET_NAMES.RESTAURANTS,
      FIELDWORK_SHEET_NAMES.FEATURES,
      FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT,
      FIELDWORK_SHEET_NAMES.MENU_PHOTOS,
      FIELDWORK_SHEET_NAMES.PROGRESS,
    ]);
    expect(built.stats.productionCount).toBe(15);
    expect(built.stats.candidateCount).toBe(33);
    expect(built.stats.totalRestaurants).toBe(48);
    expect(built.stats.officialTagCount).toBe(33);
    expect(built.stats.coreNonCuisineTagCount).toBe(10);
    expect(built.stats.cuisineSubcategoryProposalCount).toBe(11);
    expect(built.stats.archivedDecisionCount).toBe(32);
    expect(DYNAMIC_SYSTEM_ATTRIBUTES).toHaveLength(6);

    const reloaded = await roundTripXlsx(built.workbook);
    const s1 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS)!;
    const s2 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const s3 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT)!;
    const s4 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.MENU_PHOTOS)!;
    const s5 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.PROGRESS)!;

    // Zero prefilled delivery prices
    expect(String(s1.autoFilter)).not.toMatch(/1$/);
    const minCol = findCol(s1, '一般一餐消費下限');
    const maxCol = findCol(s1, '一般一餐消費上限');
    for (let r = 3; r < 3 + 48; r += 1) {
      expect(extractExcelCellText(s1.getRow(r).getCell(minCol).value)).toBe('');
      expect(extractExcelCellText(s1.getRow(r).getCell(maxCol).value)).toBe('');
    }

    // 02_餐廳特色: streamlined headers (5 cuisine cols + 10 core feature cols; zero rejected cols like 有冷氣/LINE Pay!)
    const s2Headers: string[] = [];
    s2.getRow(1).eachCell((cell) => {
      s2Headers.push(normalizeFieldworkHeader(extractExcelCellText(cell.value)));
    });
    expect(s2Headers).toContain('AI建議料理大類（參考）');
    expect(s2Headers).toContain('人工確認料理大類（可多選）');
    expect(s2Headers).toContain('[學生需求] 份量大');
    expect(s2Headers).toContain('[學生需求] 免費加飯');
    expect(s2Headers).toContain('[特殊需求] 寒暑假營業');
    expect(s2Headers.some((h) => h.includes('有冷氣') || h.includes('LINE Pay'))).toBe(false);

    // Blank extra row in 02_餐廳特色 has UNLOCKED `餐廳名稱` + cross-sheet formula dropdown referencing 01_餐廳總表!
    const blankRowInS2 = 3 + 48;
    const s2NameCol = findCol(s2, '餐廳名稱');
    expect(s2.getRow(3).getCell(s2NameCol).protection?.locked).not.toBe(false);
    expect(s2.getRow(blankRowInS2).getCell(s2NameCol).protection?.locked).toBe(false);
    expect(s2.getRow(blankRowInS2).getCell(s2NameCol).dataValidation?.formulae?.[0]).toContain(
      '01_餐廳總表',
    );
    expect(s4.getRow(4).getCell(findCol(s4, '餐廳名稱')).dataValidation?.formulae?.[0]).toContain(
      '01_餐廳總表',
    );

    // 02_餐廳特色: unknown cells stay BLANK (never defaulted to "無"), and all 6 newly approved feature tags start blank!
    const freeRiceCol = findCol(s2, '[學生需求] 免費加飯');
    for (let r = 3; r < 3 + 48; r += 1) {
      expect(extractExcelCellText(s2.getRow(r).getCell(freeRiceCol).value)).toBe('');
    }

    // 03_標籤管理: contains 11 pending cuisine subcategory proposals + 32 archived decision rows + PO審核決定 column
    expect(findCol(s3, 'PO審核決定')).toBeGreaterThan(0);
    const statusCol = findCol(s3, '審核狀態');
    let pendingCuisineCount = 0;
    let rejectedArchivedCount = 0;
    for (let r = 3; r <= s3.rowCount; r += 1) {
      const st = extractExcelCellText(s3.getRow(r).getCell(statusCol).value);
      if (st === '待PO審核提案（料理分類）') pendingCuisineCount += 1;
      if (st === '已駁回（封存紀錄・不納入調查）') rejectedArchivedCount += 1;
    }
    expect(pendingCuisineCount).toBe(11);
    expect(rejectedArchivedCount).toBe(16);

    // 05_調查進度 has Level 1/2/3 completeness column
    expect(findCol(s5, '資料完整度等級')).toBeGreaterThan(0);
    expect(findCol(s5, '人工優先調查重點')).toBeGreaterThan(0);
    expect(FIELDWORK_FORMAT_VERSION).toBe('1.1.0');
  });

  it('3. real edited v1.1.0 conversion: multi-value cuisines, core features incl. new approved tags, preserves legacy tags, and links a brand-new store across sheets 01 -> 02 -> 04 in the SAME workbook!', async () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    const built = buildFieldworkWorkbook({ restaurants, candidatesFile });
    const wb = built.workbook;

    // (a) Edit 食凡（起點店）in 01_餐廳總表
    const s1 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS)!;
    const chiviensRow = findRowByCol(s1, '系統識別碼', 'ccu-dachi-chiviens');
    chiviensRow.getCell(findCol(s1, '精簡顯示名稱')).value = '食凡輕食';
    chiviensRow.getCell(findCol(s1, '一般一餐消費下限')).value = 110;
    chiviensRow.getCell(findCol(s1, '一般一餐消費上限')).value = 165;
    chiviensRow.getCell(findCol(s1, '價格評估依據')).value = '實地拍攝店內菜單';
    chiviensRow.getCell(findCol(s1, '調查日期')).value = '2026-12-03';
    chiviensRow.getCell(findCol(s1, '資料來源或照片檔名')).value = '食凡_菜單_20261203_01.jpg';
    chiviensRow.getCell(findCol(s1, '營業時間')).value = '週二公休，其餘 17:00–隔日 01:00';

    // (b) Candidate promotion request (七里香) — must NOT auto-publish!
    const candRow = findRowByCol(s1, '餐廳名稱', '七里香（中正神農店）');
    candRow.getCell(findCol(s1, '地址')).value = '嘉義縣民雄鄉三興村神農路66號';
    candRow.getCell(findCol(s1, '調查日期')).value = '2026-12-03';
    candRow.getCell(findCol(s1, '是否申請正式收錄')).value = '是（待PO審核）';

    // (c) Append brand-new store in 01_餐廳總表 (no stableId!)
    const newRowIdx = 3 + restaurants.length + candidatesFile.candidates.length;
    const newRow = s1.getRow(newRowIdx);
    newRow.getCell(findCol(s1, '餐廳名稱')).value = '示範實地新發現麵攤';
    newRow.getCell(findCol(s1, '生活圈')).value = '大吃';
    newRow.getCell(findCol(s1, '地址')).value = '嘉義縣民雄鄉神農一街99號';
    newRow.getCell(findCol(s1, '營業時間')).value = '每天 11:00–20:00';

    // (d) 02_餐廳特色:
    //  - Edit 食凡: update multi-value cuisines, add new approved feature `免費續湯` + `寒暑假營業` (with period note) + `適合多人聚餐`
    //  - Edit 8鍋: confirm existing legacy `flavor:warm_soup` is NEVER deleted!
    //  - Tag the BRAND-NEW store `示範實地新發現麵攤` directly in blank row 51 of 02_餐廳特色!
    const s2 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const fRow = findRowByCol(s2, '系統識別碼', 'ccu-dachi-chiviens');
    fRow.getCell(findCol(s2, '人工確認料理大類（可多選）')).value = '健康餐／輕食';
    fRow.getCell(findCol(s2, '人工確認細分類（選填／提案）')).value = '沙拉碗（測試提案）';
    fRow.getCell(findCol(s2, '[特殊需求] 適合多人聚餐')).value = '有';
    fRow.getCell(findCol(s2, '[學生需求] 免費續湯')).value = '有';
    fRow.getCell(findCol(s2, '[特殊需求] 寒暑假營業')).value = '有';
    fRow.getCell(findCol(s2, '寒暑假營業查證期別與依據')).value = '2026暑假｜現場確認照常營業';

    const newStoreFeatureRow = s2.getRow(3 + restaurants.length + candidatesFile.candidates.length);
    newStoreFeatureRow.getCell(findCol(s2, '餐廳名稱')).value = '示範實地新發現麵攤';
    newStoreFeatureRow.getCell(findCol(s2, '人工確認料理大類（可多選）')).value = '麵類、台式小吃';
    newStoreFeatureRow.getCell(findCol(s2, '[學生需求] 免費續麵')).value = '有';
    newStoreFeatureRow.getCell(findCol(s2, '標籤備註')).value = '內用點乾麵可免費加麵一次';

    // (e) 03_標籤管理: PO approves one cuisine subcategory proposal + student proposes a new tag
    const s3 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT)!;
    const beefNoodleRow = findRowByCol(s3, '標籤中文名稱', '牛肉麵');
    beefNoodleRow.getCell(findCol(s3, 'PO審核決定')).value = '核准啟用';

    const newTagRow = s3.getRow(s3.rowCount + 1);
    newTagRow.getCell(findCol(s3, '標籤中文名稱')).value = '提供環保杯折抵';
    newTagRow.getCell(findCol(s3, '分類')).value = '學生需求';
    newTagRow.getCell(findCol(s3, '定義')).value = '自備環保杯享額外折扣';
    newTagRow.getCell(findCol(s3, '判定條件')).value = '現場確認告示';
    newTagRow.getCell(findCol(s3, '人工操作')).value = '新增提案';

    // (f) 04_菜單與照片: register authorized menu photo for 食凡 AND for the BRAND-NEW store `示範實地新發現麵攤`!
    const s4 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.MENU_PHOTOS)!;
    const pRow = s4.getRow(4);
    pRow.getCell(findCol(s4, '餐廳名稱')).value = '食凡（起點店）';
    pRow.getCell(findCol(s4, '照片類型')).value = '菜單';
    pRow.getCell(findCol(s4, '照片檔名')).value = '食凡_菜單_20261203_01.jpg';
    pRow.getCell(findCol(s4, '拍攝日期')).value = '2026-12-03';
    pRow.getCell(findCol(s4, '照片來源')).value = '團隊成員實拍';
    pRow.getCell(findCol(s4, '授權狀態')).value = '團隊實拍（可用）';
    pRow.getCell(findCol(s4, '是否需要AI辨識菜單')).value = '是';
    pRow.getCell(findCol(s4, '辨識及人工審核狀態')).value = '待辨識';
    pRow.getCell(findCol(s4, '餐點名稱（選填）')).value = '嫩煎舒肥雞餐盒';
    pRow.getCell(findCol(s4, '店內單品價格（選填）')).value = 135;

    const pNewRow = s4.getRow(5);
    pNewRow.getCell(findCol(s4, '餐廳名稱')).value = '示範實地新發現麵攤';
    pNewRow.getCell(findCol(s4, '照片類型')).value = '菜單';
    pNewRow.getCell(findCol(s4, '照片檔名')).value = '示範實地新發現麵攤_菜單_20261203_01.jpg';
    pNewRow.getCell(findCol(s4, '拍攝日期')).value = '2026-12-03';
    pNewRow.getCell(findCol(s4, '照片來源')).value = '團隊成員實拍';
    pNewRow.getCell(findCol(s4, '授權狀態')).value = '團隊實拍（可用）';
    pNewRow.getCell(findCol(s4, '是否需要AI辨識菜單')).value = '是';
    pNewRow.getCell(findCol(s4, '辨識及人工審核狀態')).value = '待辨識';

    const reloaded = await roundTripXlsx(wb);
    const res = convertFieldworkWorkbooks({
      workbooks: [{ label: '調查者A_人工版v1.1.xlsx', workbook: reloaded }],
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(res.errors).toEqual([]);
    expect(res.canConvertSafely).toBe(true);
    expect(res.engineeringDryRunPlan?.canApply).toBe(true);
    expect(res.mergedRestaurants).toHaveLength(restaurants.length);
    expect(res.stats.addedCandidates).toBe(1);
    expect(res.stats.promotionRequests).toBe(1);
    expect(res.stats.priceChanges).toBe(1);
    expect(res.stats.hoursChanges).toBe(1);
    expect(res.stats.photoRecords).toBe(2);

    const updated = res.mergedRestaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
    expect(updated.displayName).toBe('食凡輕食');
    expect(updated.pricing?.typicalMealRange?.min).toBe(110);
    expect(updated.pricing?.typicalMealRange?.max).toBe(165);
    expect(updated.tags?.cuisines).toEqual(['healthy']);
    expect(updated.tags?.occasions).toContain('group_dining');
    // Legacy preserved tags (`lunch`, `dinner`, `off_peak`) MUST NEVER be wiped!
    expect(updated.tags?.occasions).toContain('lunch');
    expect(updated.tags?.occasions).toContain('dinner');
    // Newly approved official feature tags cleanly written & vacation basis preserved!
    expect(updated.tags?.features).toContain('free_soup_refill');
    expect(updated.tags?.features).toContain('open_during_vacations');
    expect(updated.tags?.tagMeta?.['feature:open_during_vacations']?.note).toContain('2026暑假');
    // Legacy `flavor:warm_soup` on 8鍋 preserved untouched!
    const pot8 = res.mergedRestaurants.find((r) => r.id === 'ccu-zhongchi-8guo')!;
    expect(pot8.tags?.flavors).toContain('warm_soup');

    // Unapproved subcategory routed to review queue, NOT written into production cuisines
    expect(res.manualReviewItems.some((m) => m.kind === 'cuisine_subcategory_proposal')).toBe(true);
    expect(res.manualReviewItems.some((m) => m.kind === 'po_tag_decision')).toBe(true);

    // Brand-new store added in Sheet 01 is seamlessly linked across Sheet 02 (draft tags) AND Sheet 04 (photo queue) with ZERO not-found warnings!
    const newCand = res.mergedCandidatesFile.candidates.find(
      (c) => c.name === '示範實地新發現麵攤',
    )!;
    expect(newCand.candidateId).toMatch(/^cand-dachi-/);
    expect(newCand.coordinates).toBeNull();
    expect(newCand.fieldworkDraftTags?.cuisines).toEqual(['麵類', '台式小吃']);
    expect(newCand.fieldworkDraftTags?.features).toContain('feature:free_noodle_refill');
    const newStorePhoto = res.photoQueue.find((p) => p.restaurantName === '示範實地新發現麵攤')!;
    expect(newStorePhoto.stableId).toBe(newCand.candidateId);
    expect(res.warnings.some((w) => w.code === 'PHOTO_RESTAURANT_NOT_FOUND')).toBe(false);
    expect(res.warnings.some((w) => w.code === 'FEATURE_RESTAURANT_NOT_FOUND')).toBe(false);
  });

  it('4. multi-user 3-way merge: cleanly merges non-overlapping edits from 2 workbooks AND blocks same-field conflicts', async () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    const wbA = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;
    const wbB = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;

    const s1A = wbA.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS)!;
    const rowA = findRowByCol(s1A, '系統識別碼', 'ccu-dachi-chiviens');
    rowA.getCell(findCol(s1A, '一般一餐消費下限')).value = 100;
    rowA.getCell(findCol(s1A, '一般一餐消費上限')).value = 150;
    rowA.getCell(findCol(s1A, '價格評估依據')).value = '實地拍攝店內菜單';

    const s1B = wbB.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS)!;
    const rowB = findRowByCol(s1B, '系統識別碼', 'ccu-dachi-chiviens');
    rowB.getCell(findCol(s1B, '營業時間')).value = '週一至週五 11:00–14:00、17:00–20:00，六日公休';

    const okMerge = convertFieldworkWorkbooks({
      workbooks: [
        { label: '同學A.xlsx', workbook: await roundTripXlsx(wbA) },
        { label: '同學B.xlsx', workbook: await roundTripXlsx(wbB) },
      ],
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(okMerge.canConvertSafely).toBe(true);
    expect(okMerge.conflicts).toHaveLength(0);
    const mergedChiviens = okMerge.mergedRestaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
    expect(mergedChiviens.pricing?.typicalMealRange?.min).toBe(100);
    expect(mergedChiviens.openingHours?.regular?.['6']).toEqual([]);

    rowA.getCell(findCol(s1A, '電話')).value = '05-272-1111';
    rowB.getCell(findCol(s1B, '電話')).value = '05-272-9999';

    const conflictMerge = convertFieldworkWorkbooks({
      workbooks: [
        { label: '同學A.xlsx', workbook: await roundTripXlsx(wbA) },
        { label: '同學B.xlsx', workbook: await roundTripXlsx(wbB) },
      ],
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(conflictMerge.canConvertSafely).toBe(false);
    expect(conflictMerge.conflicts).toHaveLength(1);
    expect(conflictMerge.conflicts[0]?.field).toBe('電話');
    expect(conflictMerge.errors.some((e) => e.code === 'MULTI_WORKBOOK_CONFLICT')).toBe(true);
  });

  it('5. blocks stale version hash, prohibited delivery prices, dynamic static tags, warns on re-proposed rejected tags & missing vacation period basis, and preserves blank cells', async () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    const wb = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;

    // 5a. Stale version hash conflict
    const s0 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.GUIDE)!;
    for (let r = 2; r <= s0.rowCount; r += 1) {
      if (extractExcelCellText(s0.getRow(r).getCell(1).value) === 'dataHash') {
        s0.getRow(r).getCell(2).value = 'outdated00000000';
      }
    }
    const staleRes = convertFieldworkWorkbooks({
      workbooks: [{ label: '舊版.xlsx', workbook: await roundTripXlsx(wb) }],
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(staleRes.canConvertSafely).toBe(false);
    expect(staleRes.errors.some((e) => e.code === 'VERSION_CONFLICT')).toBe(true);

    // 5b. Guardrails on blank cell, [清除], prohibited price, dynamic tag, previously rejected tag, vacation without period note
    const wb2 = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;
    const s1 = wb2.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS)!;
    const rowChiviens = findRowByCol(s1, '系統識別碼', 'ccu-dachi-chiviens');
    rowChiviens.getCell(findCol(s1, '電話')).value = '';
    rowChiviens.getCell(findCol(s1, '別名')).value = '[清除]';
    rowChiviens.getCell(findCol(s1, '營業時間')).value = '看老闆心情中午賣完為止';

    const rowBafang = findRowByCol(s1, '系統識別碼', 'ccu-dachi-8way');
    rowBafang.getCell(findCol(s1, '一般一餐消費下限')).value = 95;
    rowBafang.getCell(findCol(s1, '一般一餐消費上限')).value = 140;
    rowBafang.getCell(findCol(s1, '價格評估依據')).value = 'Uber Eats 外送參考';

    // Mark 寒暑假營業 = 有 WITHOUT filling 寒暑假營業查證期別與依據 -> emits warning!
    const s2 = wb2.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const fRow = findRowByCol(s2, '系統識別碼', 'ccu-dachi-chiviens');
    fRow.getCell(findCol(s2, '[特殊需求] 寒暑假營業')).value = '有';

    // Dynamic tag blocked + previously rejected tag (`有冷氣`) warns!
    const s3 = wb2.getWorksheet(FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT)!;
    const dynRow = s3.getRow(s3.rowCount + 1);
    dynRow.getCell(findCol(s3, '標籤中文名稱')).value = '百元內';
    dynRow.getCell(findCol(s3, '分類')).value = '學生需求';
    dynRow.getCell(findCol(s3, '人工操作')).value = '新增提案';

    const rejRow = s3.getRow(s3.rowCount + 1);
    rejRow.getCell(findCol(s3, '標籤中文名稱')).value = '有冷氣';
    rejRow.getCell(findCol(s3, '分類')).value = '特殊需求';
    rejRow.getCell(findCol(s3, '人工操作')).value = '新增提案';

    const guardRes = convertFieldworkWorkbooks({
      workbooks: [{ label: '違規測試.xlsx', workbook: await roundTripXlsx(wb2) }],
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(guardRes.canConvertSafely).toBe(false);
    expect(guardRes.errors.some((e) => e.code === 'PROHIBITED_PRICE_SOURCE')).toBe(true);
    expect(guardRes.errors.some((e) => e.code === 'DYNAMIC_TAG_PROHIBITED')).toBe(true);
    expect(guardRes.warnings.some((w) => w.code === 'TAG_PROPOSAL_PREVIOUSLY_REJECTED')).toBe(true);
    expect(guardRes.warnings.some((w) => w.code === 'VACATION_PERIOD_NOTE_RECOMMENDED')).toBe(true);
    expect(guardRes.manualReviewItems.some((m) => m.kind === 'unparseable_hours')).toBe(true);

    const chivAfter = guardRes.mergedRestaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
    expect(chivAfter.contact.phone).toBe('05-272-2299');
    expect(chivAfter.aliases).toEqual([]);
  });

  it('6. flags suspected duplicate new stores, blocks unauthorized photos from public site, and protects verified tags from silent downgrade', async () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    const wb = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;

    const s1 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS)!;
    const dupRow = s1.getRow(3 + restaurants.length + candidatesFile.candidates.length);
    dupRow.getCell(findCol(s1, '餐廳名稱')).value = '食凡';
    dupRow.getCell(findCol(s1, '生活圈')).value = '大吃';

    // Existing tag marked 待確認 on 食凡 -> preserved & flagged for review
    const s2 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const fRow = findRowByCol(s2, '系統識別碼', 'ccu-dachi-chiviens');
    fRow.getCell(findCol(s2, '[用餐時段] 非正餐時段')).value = '待確認';

    const s4 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.MENU_PHOTOS)!;
    const pRow = s4.getRow(4);
    pRow.getCell(findCol(s4, '餐廳名稱')).value = '食凡（起點店）';
    pRow.getCell(findCol(s4, '照片類型')).value = '菜單';
    pRow.getCell(findCol(s4, '照片檔名')).value = '網抓圖片.jpg';
    pRow.getCell(findCol(s4, '照片來源')).value = '網路轉載';
    pRow.getCell(findCol(s4, '授權狀態')).value = '未授權（禁止公開）';

    const res = convertFieldworkWorkbooks({
      workbooks: [{ label: '重複與授權測試.xlsx', workbook: await roundTripXlsx(wb) }],
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(res.warnings.some((w) => w.code === 'POSSIBLE_DUPLICATE_STORE')).toBe(true);
    expect(res.manualReviewItems.some((m) => m.kind === 'duplicate_suspect')).toBe(true);
    expect(res.warnings.some((w) => w.code === 'UNAUTHORIZED_PHOTO_BLOCKED')).toBe(true);
    expect(res.warnings.some((w) => w.code === 'VERIFIED_TAG_PENDING_REVIEW')).toBe(true);
    const chiv = res.mergedRestaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
    expect(chiv.tags?.occasions).toContain('off_peak');
    expect(chiv.photos).toHaveLength(0);
    expect(chiv.menu?.menuPhotos ?? []).toHaveLength(0);
  });
});
