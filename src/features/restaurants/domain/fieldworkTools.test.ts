import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { DiningZone, Restaurant } from '../data/schema.ts';
import { TAG_DICTIONARY_METADATA } from '../data/tagDictionary.ts';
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
import { DYNAMIC_SYSTEM_ATTRIBUTES, STUDENT_TAG_PROPOSALS } from './tagProposals.ts';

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

describe('Task 002.3 — Engineering Excel v2.2.0 Fixes & Fieldwork Excel Export / Conversion Suite', () => {
  it('1. verifies Engineering Excel v2.2.0 fixes (full-range AutoFilter, +50 rows, soft protection, fixed hours enum example, stable candidateId)', () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });

    // Full-range AutoFilter (no longer A1:XX1!)
    const s2 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    expect(String(s2.autoFilter)).toMatch(/^A1:[A-Z]+\d+$/);
    expect(String(s2.autoFilter)).not.toMatch(/^A1:[A-Z]+1$/);
    expect(s2.rowCount).toBeGreaterThanOrEqual(2 + restaurants.length + 50);
    expect(Boolean((s2 as unknown as { sheetProtection?: unknown }).sheetProtection)).toBe(true);

    // 10_候選餐廳 has stable candidateId on all 33/33 rows
    const s10 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.CANDIDATES)!;
    const cidHeader = extractExcelCellText(s10.getRow(1).getCell(1).value);
    expect(cidHeader).toContain('candidateId');
    for (let r = 3; r < 3 + candidatesFile.candidates.length; r += 1) {
      expect(extractExcelCellText(s10.getRow(r).getCell(1).value)).toMatch(/^cand-/);
    }

    // 14_填寫範例 Row 6 uses valid Enum `status=verified` (not invalid `status=field_verified`)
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
    expect(EXCEL_SCHEMA_VERSION).toBe('2.2.0');
  });

  it('2. exports 6-sheet student-friendly Fieldwork XLSX with 48 restaurants, 27 official tags, 38 proposals, zero delivery prices, valid filters & dropdowns', async () => {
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
    expect(built.stats.officialTagCount).toBe(TAG_DICTIONARY_METADATA.length);
    expect(built.stats.proposalTagCount).toBe(STUDENT_TAG_PROPOSALS.length);
    expect(STUDENT_TAG_PROPOSALS.length).toBe(38);
    expect(DYNAMIC_SYSTEM_ATTRIBUTES.length).toBe(6);

    const reloaded = await roundTripXlsx(built.workbook);
    const s1 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS)!;
    const s2 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const s3 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT)!;

    // Verify full-range AutoFilter and zero prefilled delivery prices
    expect(String(s1.autoFilter)).not.toMatch(/1$/);
    const minCol = findCol(s1, '一般一餐消費下限');
    const maxCol = findCol(s1, '一般一餐消費上限');
    for (let r = 3; r < 3 + 48; r += 1) {
      expect(extractExcelCellText(s1.getRow(r).getCell(minCol).value)).toBe('');
      expect(extractExcelCellText(s1.getRow(r).getCell(maxCol).value)).toBe('');
    }

    // Editable cells explicitly unlocked (`locked: false`); read-only system ID remains locked (OOXML default)
    const nameCol = findCol(s1, '餐廳名稱');
    const idCol = findCol(s1, '系統識別碼');
    expect(s1.getRow(3).getCell(nameCol).protection?.locked).toBe(false);
    expect(s1.getRow(3).getCell(idCol).protection?.locked).not.toBe(false);
    expect(Boolean((s1 as unknown as { sheetProtection?: unknown }).sheetProtection)).toBe(true);

    // Tag matrix has Chinese dropdown 有/無/待確認/不適用
    const firstTagDv = s2.getRow(3).getCell(4).dataValidation;
    expect(firstTagDv?.type).toBe('list');
    expect(firstTagDv?.formulae?.[0]).toContain('有,無,待確認,不適用');

    // Tag management lists 27 active + 38 pending proposals + 6 dynamic non-tag reminders
    const statusCol = findCol(s3, '審核狀態');
    let activeCount = 0;
    let proposalCount = 0;
    for (let r = 3; r <= s3.rowCount; r += 1) {
      const st = extractExcelCellText(s3.getRow(r).getCell(statusCol).value);
      if (st === '正式啟用') activeCount += 1;
      if (st === '待PO審核提案') proposalCount += 1;
    }
    expect(activeCount).toBe(27);
    expect(proposalCount).toBe(38);
    expect(FIELDWORK_FORMAT_VERSION).toBe('1.0.0');
  });

  it('3. real edited XLSX conversion: displayName, verified in-store price, field source, multi-slot overnight hours, tag matrix, tag proposal, photo/dish, new candidate & promotion', async () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    const built = buildFieldworkWorkbook({ restaurants, candidatesFile });
    const wb = built.workbook;

    // (a) Edit 食凡（起點店）in 01_餐廳總表: displayName, in-store price, source, overnight hours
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

    // (c) Append brand-new store at bottom (no stableId!)
    const newRowIdx = 3 + restaurants.length + candidatesFile.candidates.length;
    const newRow = s1.getRow(newRowIdx);
    newRow.getCell(findCol(s1, '餐廳名稱')).value = '示範實地新發現麵攤';
    newRow.getCell(findCol(s1, '生活圈')).value = '大吃';
    newRow.getCell(findCol(s1, '地址')).value = '嘉義縣民雄鄉神農一街99號';
    newRow.getCell(findCol(s1, '營業時間')).value = '每天 11:00–20:00';

    // (d) 02_餐廳特色: add tag `有` (多人聚餐) & remove tag `無` (異國料理) on 食凡
    const s2 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const fRow = findRowByCol(s2, '系統識別碼', 'ccu-dachi-chiviens');
    fRow.getCell(findCol(s2, '[用餐情境] 多人聚餐')).value = '有';
    fRow.getCell(findCol(s2, '[料理類型] 異國料理')).value = '無';
    fRow.getCell(findCol(s2, '[口味特色] 甜食取向')).value = '不適用';

    // (e) 03_標籤管理: propose a brand-new student tag at bottom
    const s3 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT)!;
    const newTagRow = s3.getRow(3 + 27 + 38 + 6);
    newTagRow.getCell(findCol(s3, '標籤中文名稱')).value = '提供環保杯折抵';
    newTagRow.getCell(findCol(s3, '分類')).value = '學生需求';
    newTagRow.getCell(findCol(s3, '定義')).value = '自備環保杯享額外折扣';
    newTagRow.getCell(findCol(s3, '判定條件')).value = '現場確認告示';
    newTagRow.getCell(findCol(s3, '人工操作')).value = '新增提案';

    // (f) 04_菜單與照片: register authorized menu photo + single in-store dish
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

    const reloaded = await roundTripXlsx(wb);
    const res = convertFieldworkWorkbooks({
      workbooks: [{ label: '調查者A_人工版.xlsx', workbook: reloaded }],
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(res.errors).toEqual([]);
    expect(res.canConvertSafely).toBe(true);
    expect(res.engineeringDryRunPlan?.canApply).toBe(true);
    // Production count unchanged (candidate & new store NEVER auto-published!)
    expect(res.mergedRestaurants).toHaveLength(restaurants.length);
    expect(res.stats.addedCandidates).toBe(1);
    expect(res.stats.promotionRequests).toBe(1);
    expect(res.stats.priceChanges).toBe(1);
    expect(res.stats.hoursChanges).toBe(1);
    expect(res.stats.tagChanges).toBe(3);
    expect(res.stats.tagProposals).toBe(1);
    expect(res.stats.photoRecords).toBe(1);

    const updated = res.mergedRestaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
    expect(updated.displayName).toBe('食凡輕食');
    expect(updated.pricing?.typicalMealRange?.min).toBe(110);
    expect(updated.pricing?.typicalMealRange?.max).toBe(165);
    expect(updated.pricing?.typicalMealRange?.priceSource).toBe('field_menu_photo');
    expect(updated.servesLateNight).toBe(true);
    expect(updated.openingHours?.regular?.['2']).toEqual([]);
    expect(updated.openingHours?.regular?.['3']).toEqual([{ open: '17:00', close: '01:00' }]);
    expect(updated.tags?.occasions).toContain('group_dining');
    expect(updated.tags?.cuisines).not.toContain('exotic');
    expect(updated.menu?.items.some((i) => i.name === '嫩煎舒肥雞餐盒' && i.price === 135)).toBe(
      true,
    );

    const newCand = res.mergedCandidatesFile.candidates.find(
      (c) => c.name === '示範實地新發現麵攤',
    )!;
    expect(newCand.candidateId).toMatch(/^cand-dachi-/);
    expect(newCand.coordinates).toBeNull(); // Never fabricates coordinates!
  });

  it('4. multi-user 3-way merge: cleanly merges non-overlapping edits from 2 workbooks AND blocks same-field conflicts', async () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    const wbA = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;
    const wbB = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;

    // (a) Different fields on same restaurant -> clean auto-merge!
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

    // (b) Same field modified differently by A and B -> MUST stop auto-merge and report conflict!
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

  it('5. blocks stale version hash, prohibited delivery/AI prices, dynamic static tags, blank-cell non-deletion, and flags unparseable hours for manual review', async () => {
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

    // 5b. Blank cell preserves original data, [清除] clears nullable field, prohibited price & dynamic tag blocked, unparseable hours queued
    const wb2 = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;
    const s1 = wb2.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS)!;
    const rowChiviens = findRowByCol(s1, '系統識別碼', 'ccu-dachi-chiviens');
    // Blank out phone cell -> MUST NOT delete existing phone!
    rowChiviens.getCell(findCol(s1, '電話')).value = '';
    // Explicit [清除] on aliases -> clears aliases cleanly
    rowChiviens.getCell(findCol(s1, '別名')).value = '[清除]';
    // Unparseable hours -> manual review (not guessed!)
    rowChiviens.getCell(findCol(s1, '營業時間')).value = '看老闆心情中午賣完為止';

    const rowBafang = findRowByCol(s1, '系統識別碼', 'ccu-dachi-8way');
    rowBafang.getCell(findCol(s1, '一般一餐消費下限')).value = 95;
    rowBafang.getCell(findCol(s1, '一般一餐消費上限')).value = 140;
    rowBafang.getCell(findCol(s1, '價格評估依據')).value = 'Uber Eats 外送參考';

    // Dynamic attribute proposed as static tag -> blocked!
    const s3 = wb2.getWorksheet(FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT)!;
    const dynRow = s3.getRow(3 + 27 + 38 + 6);
    dynRow.getCell(findCol(s3, '標籤中文名稱')).value = '百元內';
    dynRow.getCell(findCol(s3, '分類')).value = '學生需求';
    dynRow.getCell(findCol(s3, '人工操作')).value = '新增提案';

    const guardRes = convertFieldworkWorkbooks({
      workbooks: [{ label: '違規測試.xlsx', workbook: await roundTripXlsx(wb2) }],
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(guardRes.canConvertSafely).toBe(false);
    expect(guardRes.errors.some((e) => e.code === 'PROHIBITED_PRICE_SOURCE')).toBe(true);
    expect(guardRes.errors.some((e) => e.code === 'DYNAMIC_TAG_PROHIBITED')).toBe(true);
    expect(guardRes.manualReviewItems.some((m) => m.kind === 'unparseable_hours')).toBe(true);

    // Confirm blank cell did NOT wipe Chiviens phone, while [清除] cleared aliases
    const chivAfter = guardRes.mergedRestaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
    expect(chivAfter.contact.phone).toBe('05-272-2299');
    expect(chivAfter.aliases).toEqual([]);
  });

  it('6. flags suspected duplicate new stores, blocks unauthorized photos from public site, and protects verified tags from silent downgrade', async () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    const wb = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;

    // Duplicate new store appended at bottom ("食凡")
    const s1 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS)!;
    const dupRow = s1.getRow(3 + restaurants.length + candidatesFile.candidates.length);
    dupRow.getCell(findCol(s1, '餐廳名稱')).value = '食凡';
    dupRow.getCell(findCol(s1, '生活圈')).value = '大吃';

    // Existing tag marked 待確認 on 食凡 -> preserved & flagged for review
    const s2 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const fRow = findRowByCol(s2, '系統識別碼', 'ccu-dachi-chiviens');
    fRow.getCell(findCol(s2, '[料理類型] 異國料理')).value = '待確認';

    // Unauthorized photo in 04_菜單與照片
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
    // Existing tag NOT deleted when changed to 待確認!
    const chiv = res.mergedRestaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
    expect(chiv.tags?.cuisines).toContain('exotic');
    // Unauthorized photo NOT added to production restaurant photos!
    expect(chiv.photos).toHaveLength(0);
    expect(chiv.menu?.menuPhotos ?? []).toHaveLength(0);
  });
});
