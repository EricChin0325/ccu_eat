import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { DiningZone, Restaurant } from '../data/schema';
import { TAG_DICTIONARY_METADATA } from '../data/tagDictionary';
import { buildCcuEatsWorkbook } from './excelExporter';
import { planExcelWorkbookImport } from './excelImporter';
import {
  ALL_EXCEL_SHEET_NAMES,
  EXCEL_CLEAR_TOKEN,
  EXCEL_HELP_ROW_MARKER,
  EXCEL_SCHEMA_VERSION,
  EXCEL_SHEET_NAMES,
  normalizeExcelHeaderKey,
  type InternalPriceResearchFile,
  type PendingCandidatesFile,
} from './excelSchema';

const ROOT = path.resolve(__dirname, '../../../..');

function loadLiveFixtureData() {
  const restaurants = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data/restaurants.json'), 'utf8'),
  ) as Restaurant[];
  const diningZones = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data/dining-zones.json'), 'utf8'),
  ) as DiningZone[];
  const candidatesFile = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data/candidates/pending-restaurants.json'), 'utf8'),
  ) as PendingCandidatesFile;
  const internalPriceResearch = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data/research/internal-price-research.json'), 'utf8'),
  ) as InternalPriceResearchFile;
  return { restaurants, diningZones, candidatesFile, internalPriceResearch };
}

async function roundTripThroughXlsxBuffer(workbook: ExcelJS.Workbook): Promise<ExcelJS.Workbook> {
  const buf = await workbook.xlsx.writeBuffer();
  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(buf as ArrayBuffer);
  return reloaded;
}

function findColumnIndex(sheet: ExcelJS.Worksheet, key: string): number {
  const header = sheet.getRow(1);
  let found = -1;
  header.eachCell((cell, colNumber) => {
    const clean = normalizeExcelHeaderKey(String(cell.value ?? ''));
    if (clean === key) found = colNumber;
  });
  return found;
}

function findRowByFirstCol(sheet: ExcelJS.Worksheet, value: string): ExcelJS.Row {
  for (let r = 2; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    if (String(row.getCell(1).value ?? '').trim() === value) {
      return row;
    }
  }
  throw new Error(`Row with key "${value}" not found in sheet ${sheet.name}`);
}

describe('Excel v2.0.0 bi-directional export & import (24-scenario Round-Trip & Real Edited suite)', () => {
  it('1. exports all 15 canonical sheets with v2.0.0 metadata, frozen headers + ID cols, 27 controlled tags, and internal research isolation', () => {
    const { restaurants, diningZones, candidatesFile, internalPriceResearch } =
      loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({
      restaurants,
      diningZones,
      candidatesFile,
      internalPriceResearch,
      gitCommit: 'test-sha',
      exportedAt: '2026-12-02T00:00:00.000Z',
    });

    expect(built.sheetNames).toEqual(ALL_EXCEL_SHEET_NAMES);
    expect(built.sheetNames).toHaveLength(15);
    expect(built.validationSummary.errors).toHaveLength(0);

    // Every sheet has frozen header row(s)
    for (const ws of built.workbook.worksheets) {
      expect(ws.views[0]?.state).toBe('frozen');
    }

    // 06_標籤字典 contains ALL 27 controlled tags (skipping Row 2 help row)
    const dictSheet = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.TAG_DICTIONARY)!;
    const tagIdCol = findColumnIndex(dictSheet, 'tagId');
    const usageCol = findColumnIndex(dictSheet, 'usageCount');
    const usages: number[] = [];
    let populatedTagRows = 0;
    for (let r = 3; r <= dictSheet.rowCount; r += 1) {
      const tagIdVal = String(dictSheet.getRow(r).getCell(tagIdCol).value ?? '').trim();
      if (!tagIdVal) continue;
      populatedTagRows += 1;
      usages.push(Number(dictSheet.getRow(r).getCell(usageCol).value ?? 0));
    }
    expect(populatedTagRows).toBe(TAG_DICTIONARY_METADATA.length);
    expect(usages.some((u) => u === 0)).toBe(true);
    expect(usages.some((u) => u > 0)).toBe(true);

    // 13_內部研究價格參考 holds moved non-public research records cleanly
    const researchSheet = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.INTERNAL_PRICE_RESEARCH)!;
    expect(String(researchSheet.getRow(2).getCell(1).value)).toContain(EXCEL_HELP_ROW_MARKER);
    expect(researchSheet.rowCount).toBeGreaterThan(20);
  });

  it('2. unedited XLSX binary buffer round-trips with zero diffs, zero errors, and matching dataHash', async () => {
    const { restaurants, diningZones, candidatesFile, internalPriceResearch } =
      loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({
      restaurants,
      diningZones,
      candidatesFile,
      internalPriceResearch,
    });
    const reloaded = await roundTripThroughXlsxBuffer(built.workbook);

    const plan = planExcelWorkbookImport({
      workbook: reloaded,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(true);
    expect(plan.metadata.excelSchemaVersion).toBe(EXCEL_SCHEMA_VERSION);
    expect(plan.metadata.hashMatched).toBe(true);
    expect(plan.errors).toHaveLength(0);
    expect(plan.warnings).toHaveLength(0);
    expect(plan.diffs).toHaveLength(0);
  });

  it('3. updates restaurant name, phone, and in-store verified pricing while preserving stable id & slug', async () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;

    const row = findRowByFirstCol(s02, 'ccu-dachi-haowei');
    row.getCell(findColumnIndex(s02, 'name')).value = '豪緯麵食館（中正大吃）';
    row.getCell(findColumnIndex(s02, 'phone')).value = '05-272-9999';
    row.getCell(findColumnIndex(s02, 'minItemPrice')).value = 40;
    row.getCell(findColumnIndex(s02, 'priceMin')).value = 70;
    row.getCell(findColumnIndex(s02, 'priceMax')).value = 120;
    row.getCell(findColumnIndex(s02, 'priceSource')).value = 'field_menu_photo';
    row.getCell(findColumnIndex(s02, 'priceBasis')).value = '實地拍攝門市菜單，乾麵加湯約 $70–$120';
    row.getCell(findColumnIndex(s02, 'priceVerifiedAt')).value = '2026-12-02';
    row.getCell(findColumnIndex(s02, 'priceVerificationStatus')).value = 'field_verified';

    const reloaded = await roundTripThroughXlsxBuffer(built.workbook);
    const plan = planExcelWorkbookImport({
      workbook: reloaded,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(true);
    expect(plan.stats.updatedRestaurants).toBe(1);
    const updated = plan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-haowei')!;
    expect(updated.slug).toBe('haowei-noodles');
    expect(updated.name).toBe('豪緯麵食館（中正大吃）');
    expect(updated.contact.phone).toBe('05-272-9999');
    expect(updated.pricing?.minItemPrice).toBe(40);
    expect(updated.pricing?.typicalMealRange?.min).toBe(70);
    expect(updated.pricing?.typicalMealRange?.max).toBe(120);
    expect(updated.pricing?.typicalMealRange?.priceSource).toBe('field_menu_photo');
    expect(updated.pricing?.typicalMealRange?.verificationStatus).toBe('field_verified');
  });

  it('4. blocks mutating an existing restaurant slug with SLUG_IMMUTABLE error', async () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    const row = findRowByFirstCol(s02, 'ccu-dachi-chiviens');
    row.getCell(findColumnIndex(s02, 'slug')).value = 'mutated-slug-bad';

    const plan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(false);
    expect(plan.errors.some((e) => e.code === 'SLUG_IMMUTABLE')).toBe(true);
  });

  it('5. treats blank cells strictly as no-op and never silently wipes existing fields', async () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    const row = findRowByFirstCol(s02, 'ccu-dachi-chiviens');
    row.getCell(findColumnIndex(s02, 'phone')).value = '';
    row.getCell(findColumnIndex(s02, 'address')).value = null;
    row.getCell(findColumnIndex(s02, 'hoursSummary')).value = '';

    const plan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(true);
    expect(plan.diffs).toHaveLength(0);
    const untouched = plan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
    expect(untouched.contact.phone).toBe('05-272-2299');
    expect(untouched.address).toContain('神農路58號');
  });

  it('6. honors [CLEAR] token for nullable fields and blocks [CLEAR] on required name', async () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;

    const row = findRowByFirstCol(s02, 'ccu-dachi-haowei');
    row.getCell(findColumnIndex(s02, 'phone')).value = EXCEL_CLEAR_TOKEN;
    row.getCell(findColumnIndex(s02, 'signatureDishes')).value = EXCEL_CLEAR_TOKEN;

    const okPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(okPlan.canApply).toBe(true);
    const cleared = okPlan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-haowei')!;
    expect(cleared.contact.phone).toBeNull();
    expect(cleared.signatureDishes).toEqual([]);

    // Attempt to [CLEAR] required name -> blocked
    row.getCell(findColumnIndex(s02, 'name')).value = EXCEL_CLEAR_TOKEN;
    const badPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(badPlan.canApply).toBe(false);
    expect(badPlan.errors.some((e) => e.code === 'REQUIRED_FIELD_CLEAR')).toBe(true);
  });

  it('7. protects against accidental deletion when a row is removed from 02_餐廳總表', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    s02.spliceRows(3, 1); // Delete first restaurant row (Row 2 is help row)

    const plan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(true);
    expect(plan.mergedRestaurants).toHaveLength(restaurants.length);
    expect(plan.warnings.some((w) => w.code === 'ROW_MISSING_PROTECTED')).toBe(true);
  });

  it('8. protects field_verified records from lower-trust overwrites while allowing field_verified updates', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const modifiedBase = structuredClone(restaurants);
    const target = modifiedBase.find((r) => r.id === 'ccu-dachi-haowei')!;
    target.provenance.verificationStatus = 'field_verified';

    const built = buildCcuEatsWorkbook({
      restaurants: modifiedBase,
      diningZones,
      candidatesFile,
    });
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    const row = findRowByFirstCol(s02, 'ccu-dachi-haowei');
    row.getCell(findColumnIndex(s02, 'verificationStatus')).value = 'web_verified';
    row.getCell(findColumnIndex(s02, 'phone')).value = '05-999-9999';

    const protectedPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: modifiedBase,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(protectedPlan.warnings.some((w) => w.code === 'PROTECTED_FIELD_SKIP')).toBe(true);
    expect(
      protectedPlan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-haowei')?.contact.phone,
    ).toBe('05-272-3636');

    // Now set incoming verificationStatus to field_verified -> allowed
    row.getCell(findColumnIndex(s02, 'verificationStatus')).value = 'field_verified';
    const allowedPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: modifiedBase,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(allowedPlan.canApply).toBe(true);
    expect(
      allowedPlan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-haowei')?.contact.phone,
    ).toBe('05-999-9999');
  });

  it('9. protects manual_override zone assignment unless zoneMethod is also manual_override', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const modifiedBase = structuredClone(restaurants);
    const target = modifiedBase.find((r) => r.id === 'ccu-dachi-chiviens')!;
    target.zoneAssignment = {
      zoneId: 'dachi',
      method: 'manual_override',
      status: 'verified',
      overrideReason: 'PO 手動確認',
      verifiedAt: '2026-12-01',
    };

    const built = buildCcuEatsWorkbook({
      restaurants: modifiedBase,
      diningZones,
      candidatesFile,
    });
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    const row = findRowByFirstCol(s02, 'ccu-dachi-chiviens');
    row.getCell(findColumnIndex(s02, 'zone')).value = 'zhongchi';
    row.getCell(findColumnIndex(s02, 'zoneMethod')).value = 'geometry_match';

    const plan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: modifiedBase,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.warnings.some((w) => w.code === 'PROTECTED_MANUAL_OVERRIDE')).toBe(true);
    expect(plan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-chiviens')?.zone).toBe('dachi');
  });

  it('10. adds a complete valid new restaurant and auto-classifies zone when unclassified', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;

    s02.addRow({
      id: 'ccu-dachi-new-test',
      slug: 'new-dachi-verified-shop',
      name: '大吃實測新餐廳',
      zone: 'unclassified',
      operatingStatus: 'open',
      address: '嘉義縣民雄鄉三興村神農路83號',
      lng: 120.47165,
      lat: 23.55535,
      phone: '05-272-8888',
      verificationStatus: 'web_verified',
      lastVerifiedAt: '2026-12-01',
      poApprovedPublish: 'Y',
    });

    const plan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(true);
    expect(plan.stats.addedRestaurants).toBe(1);
    const added = plan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-new-test')!;
    expect(added).toBeDefined();
    expect(added.zone).toBe('dachi');
  });

  it('11. routes incomplete new restaurants automatically into 10_候選餐廳 without polluting production', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;

    s02.addRow({
      name: '巷弄新發現豆花攤',
      zone: 'dachi',
      address: '神農二街一帶',
      verificationStatus: 'unverified',
    });

    const plan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(true);
    expect(plan.mergedRestaurants).toHaveLength(restaurants.length);
    expect(plan.routedToCandidates).toHaveLength(1);
    expect(plan.routedToCandidates[0]?.name).toBe('巷弄新發現豆花攤');
    expect(plan.warnings.some((w) => w.code === 'ROUTED_TO_CANDIDATES')).toBe(true);
  });

  it('12. detects VERSION_CONFLICT when JSON changed since Excel export and allows explicit override', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });

    // Mutate underlying JSON after export
    const drifted = structuredClone(restaurants);
    drifted[0]!.name = '背景已變更店名';

    const conflictPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: drifted,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(conflictPlan.canApply).toBe(false);
    expect(conflictPlan.metadata.hashMatched).toBe(false);
    expect(conflictPlan.errors.some((e) => e.code === 'VERSION_CONFLICT')).toBe(true);

    const forcedPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: drifted,
      existingCandidatesFile: candidatesFile,
      diningZones,
      forceIgnoreHashMismatch: true,
    });
    expect(forcedPlan.errors.some((e) => e.code === 'VERSION_CONFLICT')).toBe(false);
  });

  it('13. updates cross-midnight weekly hours in 03_營業時間 and rejects invalid HH:MM slots', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s03 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.HOURS)!;

    // Update 豪緯麵食館 Monday row to cross-midnight slot
    for (let r = 3; r <= s03.rowCount; r += 1) {
      const row = s03.getRow(r);
      if (
        String(row.getCell(1).value) === 'ccu-dachi-haowei' &&
        String(row.getCell(3).value) === '1'
      ) {
        row.getCell(findColumnIndex(s03, 'status')).value = 'verified';
        row.getCell(findColumnIndex(s03, 'isClosed')).value = 'N';
        row.getCell(findColumnIndex(s03, 'slot1Open')).value = '17:30';
        row.getCell(findColumnIndex(s03, 'slot1Close')).value = '01:00';
        row.getCell(findColumnIndex(s03, 'slot2Open')).value = null;
        row.getCell(findColumnIndex(s03, 'slot2Close')).value = null;
      }
    }

    const okPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(okPlan.canApply).toBe(true);
    const haowei = okPlan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-haowei')!;
    expect(haowei.openingHours?.regular?.['1']).toEqual([{ open: '17:30', close: '01:00' }]);

    // Now write invalid HH:MM -> rejected
    for (let r = 3; r <= s03.rowCount; r += 1) {
      const row = s03.getRow(r);
      if (
        String(row.getCell(1).value) === 'ccu-dachi-haowei' &&
        String(row.getCell(3).value) === '2'
      ) {
        row.getCell(findColumnIndex(s03, 'slot1Open')).value = '25:99';
        row.getCell(findColumnIndex(s03, 'slot1Close')).value = '26:00';
      }
    }
    const badPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(badPlan.canApply).toBe(false);
    expect(badPlan.errors.some((e) => e.code === 'INVALID_TIME_SLOT')).toBe(true);
  });

  it('14. adds/updates menu items in 04_菜單與餐點 and blocks negative or non-integer prices', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s04 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.MENU)!;

    s04.addRow({
      restaurantId: 'ccu-dachi-haowei',
      restaurantName: '豪緯麵食館',
      itemId: 'haowei-beef-noodle',
      category: '麵類',
      name: '紅燒牛肉麵',
      price: 110,
      priceSource: 'field_menu_photo',
      isSignature: 'Y',
      isRecommended: 'N',
      source: '實地拍攝菜單',
      verificationStatus: 'field_verified',
      lastVerifiedAt: '2026-12-02',
    });

    const okPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(okPlan.canApply).toBe(true);
    const haowei = okPlan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-haowei')!;
    expect(haowei.menu?.items.some((i) => i.id === 'haowei-beef-noodle' && i.price === 110)).toBe(
      true,
    );

    // Negative price -> rejected
    s04.addRow({
      restaurantId: 'ccu-dachi-haowei',
      restaurantName: '豪緯麵食館',
      itemId: 'haowei-bad-price',
      category: '測試',
      name: '異常價格品項',
      price: -50,
      priceSource: 'field_menu_photo',
    });
    const badPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(badPlan.canApply).toBe(false);
    expect(badPlan.errors.some((e) => e.code === 'INVALID_MENU_PRICE')).toBe(true);
  });

  it('15. adds/removes valid controlled tags in 05_餐廳標籤 and blocks unregistered tags', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s05 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.TAGS)!;

    s05.addRow({
      restaurantId: 'ccu-dachi-haowei',
      restaurantName: '豪緯麵食館',
      tagCategory: 'flavor',
      tagId: 'warm_soup',
      tagLabel: '湯品暖胃',
      action: 'keep',
    });

    const okPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(okPlan.canApply).toBe(true);
    expect(
      okPlan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-haowei')?.tags?.flavors,
    ).toContain('warm_soup');

    // Invalid unregistered tag -> rejected
    s05.addRow({
      restaurantId: 'ccu-dachi-haowei',
      restaurantName: '豪緯麵食館',
      tagCategory: 'flavor',
      tagId: 'super_yummy_unverified',
      action: 'keep',
    });
    const badPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(badPlan.canApply).toBe(false);
    expect(badPlan.errors.some((e) => e.code === 'INVALID_CONTROLLED_TAG')).toBe(true);
  });

  it('16. enforces 06_標籤字典 proposal guardrails (blocks duplicates, synonyms, dynamic attributes; queues valid proposals)', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s06 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.TAG_DICTIONARY)!;

    s06.addRow({ category: 'occasion', tagId: 'under_100', label: '百元內', status: 'proposed' });
    s06.addRow({ category: 'cuisine', tagId: 'hotpot', label: '鍋物', status: 'proposed' });
    s06.addRow({
      category: 'cuisine',
      tagId: 'salty_fried_syn',
      label: '鹽酥雞',
      status: 'proposed',
    });
    s06.addRow({
      category: 'cuisine_subcategory',
      tagId: 'rice.bento',
      label: '便當',
      status: 'proposed',
    });
    s06.addRow({
      category: 'cuisine',
      tagId: 'japanese_donburi',
      label: '日式定食',
      status: 'proposed',
    });

    const plan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(false);
    expect(plan.tagProposals.find((p) => p.tagId === 'under_100')?.status).toBe('rejected_dynamic');
    expect(plan.tagProposals.find((p) => p.tagId === 'hotpot')?.status).toBe('rejected_duplicate');
    expect(plan.tagProposals.find((p) => p.tagId === 'salty_fried_syn')?.status).toBe(
      'rejected_synonym',
    );
    expect(plan.errors.some((e) => e.code === 'DEFERRED_SUBCATEGORY_PROHIBITED')).toBe(true);
    expect(plan.tagProposals.find((p) => p.tagId === 'japanese_donburi')?.status).toBe(
      'accepted_for_review',
    );
  });

  it('17. syncs 07_交通與便利性, blocks unapproved 08_照片與授權, accepts licensed photos, and appends 10/11 candidates & closed stores', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });

    const s07 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.TRANSPORT)!;
    for (let r = 3; r <= s07.rowCount; r += 1) {
      const row = s07.getRow(r);
      if (
        String(row.getCell(1).value) === 'ccu-xiaochi-caige' &&
        String(row.getCell(3).value) === 'scooter'
      ) {
        row.getCell(findColumnIndex(s07, 'accessibility')).value = 'convenient';
        row.getCell(findColumnIndex(s07, 'note')).value = '升學一街路旁可臨停機車';
      }
    }

    const s08 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.PHOTOS)!;
    s08.addRow({
      restaurantId: 'ccu-xiaochi-caige',
      restaurantName: '財哥鹹酥雞',
      scope: 'gallery',
      photoId: 'caige-storefront-1',
      type: 'storefront',
      url: '/images/caige-storefront.webp',
      alt: '財哥鹹酥雞攤位實拍',
      source: '團隊實地拍攝',
      licenseStatus: 'self_captured',
      capturedAt: '2026-12-01',
    });

    const s10 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.CANDIDATES)!;
    s10.addRow({
      name: '測試新增候選麵攤',
      candidateZone: 'dachi',
      status: 'pending_field_check',
      addressHint: '神農二街口',
      reasonNotPublished: '待實地查證',
    });
    const s11 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.CLOSED)!;
    s11.addRow({
      name: '測試已歇業舊店',
      addressHint: '神農路某號',
      checkedAt: '2026-12-01',
      reason: '實地確認已撤牌歇業',
    });

    const okPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(okPlan.canApply).toBe(true);
    const caige = okPlan.mergedRestaurants.find((r) => r.id === 'ccu-xiaochi-caige')!;
    expect(caige.transport?.scooter?.accessibility).toBe('convenient');
    expect(caige.transport?.scooter?.note).toContain('臨停機車');
    expect(caige.photos.some((p) => p.id === 'caige-storefront-1')).toBe(true);
    expect(okPlan.mergedCandidatesFile.candidates.some((c) => c.name === '測試新增候選麵攤')).toBe(
      true,
    );
    expect(
      okPlan.mergedCandidatesFile.excludedClosed.some((e) => e.name === '測試已歇業舊店'),
    ).toBe(true);

    s08.addRow({
      restaurantId: 'ccu-xiaochi-caige',
      restaurantName: '財哥鹹酥雞',
      scope: 'gallery',
      photoId: 'caige-unapproved',
      type: 'food',
      url: 'https://example.com/unlicensed.jpg',
      alt: '未授權圖片',
      source: '網路轉載',
      licenseStatus: 'pending_review',
    });
    const blockedPlan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(blockedPlan.canApply).toBe(false);
    expect(blockedPlan.errors.some((e) => e.code === 'PHOTO_LICENSE_UNAPPROVED')).toBe(true);
  });

  it('18. blocks delivery_reference, outdated_menu, and ai_estimated prices from being imported into 02_餐廳總表 or 04_菜單與餐點, and ignores 13_內部研究價格參考', async () => {
    const { restaurants, diningZones, candidatesFile, internalPriceResearch } =
      loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({
      restaurants,
      diningZones,
      candidatesFile,
      internalPriceResearch,
    });

    // Attempt to import delivery_reference into 02_餐廳總表
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    const row = findRowByFirstCol(s02, 'ccu-zhongchi-abao');
    row.getCell(findColumnIndex(s02, 'priceMin')).value = 55;
    row.getCell(findColumnIndex(s02, 'priceMax')).value = 110;
    row.getCell(findColumnIndex(s02, 'priceSource')).value = 'delivery_reference';

    // Attempt to import delivery_reference into 04_菜單與餐點
    const s04 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.MENU)!;
    s04.addRow({
      restaurantId: 'ccu-zhongchi-abao',
      itemId: 'abao-delivery-sneak',
      category: '蛋餅類',
      name: '外送偷渡價',
      price: 55,
      priceSource: 'delivery_reference',
    });

    // Mutate 13_內部研究價格參考 -> must be completely ignored!
    const s13 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.INTERNAL_PRICE_RESEARCH)!;
    s13.addRow({
      targetType: '正式餐廳',
      restaurantId: 'ccu-dachi-haowei',
      restaurantName: '豪緯麵食館',
      researchCategory: 'delivery_reference',
      itemOrRange: '外送試算',
      referenceAmount: '$999',
    });

    const reloaded = await roundTripThroughXlsxBuffer(built.workbook);
    const plan = planExcelWorkbookImport({
      workbook: reloaded,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(false);
    expect(plan.errors.some((e) => e.code === 'PROHIBITED_PUBLIC_PRICE_SOURCE')).toBe(true);
    expect(plan.errors.some((e) => e.code === 'PROHIBITED_MENU_ITEM_PRICE_SOURCE')).toBe(true);
    // 13_內部研究價格參考 produced zero diffs
    expect(
      plan.diffs.filter((d) => d.sheet === EXCEL_SHEET_NAMES.INTERNAL_PRICE_RESEARCH),
    ).toHaveLength(0);
  });

  it('19. real edited multi-sheet XLSX Round-Trip (02 in-store price + 04 spec/addon/review + 05 tag provenance + 09 fieldSources) persists losslessly', async () => {
    const { restaurants, diningZones, candidatesFile, internalPriceResearch } =
      loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({
      restaurants,
      diningZones,
      candidatesFile,
      internalPriceResearch,
    });

    // Edit 02_餐廳總表: PO sets verified in-store pricing for A-bao
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    const abaoRow = findRowByFirstCol(s02, 'ccu-zhongchi-abao');
    abaoRow.getCell(findColumnIndex(s02, 'minItemPrice')).value = 35;
    abaoRow.getCell(findColumnIndex(s02, 'priceMin')).value = 60;
    abaoRow.getCell(findColumnIndex(s02, 'priceMax')).value = 95;
    abaoRow.getCell(findColumnIndex(s02, 'priceSource')).value = 'field_menu_photo';
    abaoRow.getCell(findColumnIndex(s02, 'priceBasis')).value =
      '2026-12-02 實拍店內菜單，蛋餅＋飲料約 $60–$95';
    abaoRow.getCell(findColumnIndex(s02, 'priceVerifiedAt')).value = '2026-12-02';
    abaoRow.getCell(findColumnIndex(s02, 'priceVerificationStatus')).value = 'field_verified';
    abaoRow.getCell(findColumnIndex(s02, 'priceReviewNote')).value = 'PO 現場複核無誤';

    // Edit 04_菜單與餐點: add specOptions + addonOptions + priceSource + reviewNote
    const s04 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.MENU)!;
    s04.addRow({
      restaurantId: 'ccu-zhongchi-abao',
      restaurantName: 'A-bao 阿寶早午餐（民雄中正大學店）',
      itemId: 'abao-instore-eggroll',
      category: '蛋餅類',
      name: '原味蛋餅',
      price: 35,
      priceSource: 'field_menu_photo',
      specOptions: '一般:35 | 大份:50',
      addonOptions: '加起司:+15 | 加蛋:+15',
      isSignature: 'Y',
      isRecommended: 'Y',
      source: '2026-12-02 門市實拍菜單',
      verificationStatus: 'field_verified',
      lastVerifiedAt: '2026-12-02',
      reviewNote: '實地確認與現場價目表一致',
    });

    // Edit 05_餐廳標籤: attach tag provenance
    const s05 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.TAGS)!;
    s05.addRow({
      restaurantId: 'ccu-zhongchi-abao',
      restaurantName: 'A-bao 阿寶早午餐（民雄中正大學店）',
      tagCategory: 'occasion',
      tagId: 'solo_friendly',
      action: 'keep',
      tagSource: '實地確認吧台單人座位充足',
      verificationStatus: 'field_verified',
      lastVerifiedAt: '2026-12-02',
      reviewNote: '早八前單人快吃很方便',
    });

    // Edit 09_資料來源: add field-level audit entry
    const s09 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.SOURCES)!;
    s09.addRow({
      restaurantId: 'ccu-zhongchi-abao',
      restaurantName: 'A-bao 阿寶早午餐（民雄中正大學店）',
      targetField: 'pricing',
      recordKind: 'field_audit',
      sourceLabel: '2026-12-02 團隊實拍門市菜單',
      sourceType: 'field_visit',
      verificationStatus: 'field_verified',
      checkedAt: '2026-12-02',
      usageNote: '已核對裕農路 189 號現場紙本菜單',
    });

    // First binary XLSX round-trip -> apply in memory
    const reloaded1 = await roundTripThroughXlsxBuffer(built.workbook);
    const plan1 = planExcelWorkbookImport({
      workbook: reloaded1,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(plan1.canApply).toBe(true);
    expect(plan1.errors).toHaveLength(0);

    const abao = plan1.mergedRestaurants.find((r) => r.id === 'ccu-zhongchi-abao')!;
    expect(abao.pricing?.minItemPrice).toBe(35);
    expect(abao.pricing?.typicalMealRange?.priceSource).toBe('field_menu_photo');
    expect(abao.pricing?.typicalMealRange?.reviewNote).toBe('PO 現場複核無誤');
    const eggroll = abao.menu?.items.find((i) => i.id === 'abao-instore-eggroll');
    expect(eggroll).toBeDefined();
    expect(eggroll?.price).toBe(35);
    expect(eggroll?.priceSource).toBe('field_menu_photo');
    expect(eggroll?.options).toHaveLength(4);
    expect(eggroll?.options[1]).toMatchObject({
      name: '大份',
      optionType: 'spec',
      absolutePrice: 50,
    });
    expect(eggroll?.options[2]).toMatchObject({
      name: '加起司',
      optionType: 'addon',
      priceDelta: 15,
    });
    expect(eggroll?.reviewNote).toBe('實地確認與現場價目表一致');
    expect(abao.tags?.occasions).toContain('solo_friendly');
    expect(abao.tags?.tagMeta?.['occasion:solo_friendly']?.verificationStatus).toBe(
      'field_verified',
    );
    expect(abao.provenance.fieldSources?.pricing?.verificationStatus).toBe('field_verified');

    // Second round-trip: re-export the updated state & re-import -> MUST produce 0 diffs!
    const rebuilt = buildCcuEatsWorkbook({
      restaurants: plan1.mergedRestaurants,
      diningZones,
      candidatesFile: plan1.mergedCandidatesFile,
      internalPriceResearch,
    });
    const reloaded2 = await roundTripThroughXlsxBuffer(rebuilt.workbook);
    const plan2 = planExcelWorkbookImport({
      workbook: reloaded2,
      existingRestaurants: plan1.mergedRestaurants,
      existingCandidatesFile: plan1.mergedCandidatesFile,
      diningZones,
    });
    expect(plan2.canApply).toBe(true);
    expect(plan2.diffs).toHaveLength(0);
  });

  it('20. supports 3+ daily opening slots (slot3 + extraSlots), specialDates, and temporaryClosure in 03_營業時間', async () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s03 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.HOURS)!;

    for (let r = 3; r <= s03.rowCount; r += 1) {
      const row = s03.getRow(r);
      if (
        String(row.getCell(1).value) === 'ccu-dachi-haowei' &&
        String(row.getCell(3).value) === '1'
      ) {
        row.getCell(findColumnIndex(s03, 'isClosed')).value = 'N';
        row.getCell(findColumnIndex(s03, 'slot1Open')).value = '07:00';
        row.getCell(findColumnIndex(s03, 'slot1Close')).value = '10:30';
        row.getCell(findColumnIndex(s03, 'slot2Open')).value = '11:30';
        row.getCell(findColumnIndex(s03, 'slot2Close')).value = '14:00';
        row.getCell(findColumnIndex(s03, 'slot3Open')).value = '17:00';
        row.getCell(findColumnIndex(s03, 'slot3Close')).value = '20:30';
        row.getCell(findColumnIndex(s03, 'extraSlots')).value = '21:30-23:30';
        row.getCell(findColumnIndex(s03, 'tempClosed')).value = 'Y';
        row.getCell(findColumnIndex(s03, 'tempClosedStart')).value = '2027-01-20';
        row.getCell(findColumnIndex(s03, 'tempClosedEnd')).value = '2027-02-10';
        row.getCell(findColumnIndex(s03, 'tempClosedNote')).value = '寒假店休';
        row.getCell(findColumnIndex(s03, 'specialDates')).value =
          '2027-01-01=元旦公休=公休 ; 2026-12-31=跨年加開=17:00-23:59';
      }
    }

    const reloaded = await roundTripThroughXlsxBuffer(built.workbook);
    const plan = planExcelWorkbookImport({
      workbook: reloaded,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(plan.canApply).toBe(true);
    const haowei = plan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-haowei')!;
    expect(haowei.openingHours?.regular?.['1']).toHaveLength(4);
    expect(haowei.openingHours?.regular?.['1']?.[2]).toEqual({ open: '17:00', close: '20:30' });
    expect(haowei.openingHours?.regular?.['1']?.[3]).toEqual({ open: '21:30', close: '23:30' });
    expect(haowei.openingHours?.temporaryClosure).toMatchObject({
      isClosed: true,
      startDate: '2027-01-20',
      endDate: '2027-02-10',
      note: '寒假店休',
    });
    expect(haowei.openingHours?.specialDates).toHaveLength(2);
    expect(haowei.openingHours?.specialDates[0]).toMatchObject({
      date: '2027-01-01',
      label: '元旦公休',
      isClosed: true,
    });
  });

  it('21. enforces PO approval guardrail: complete new restaurant without poApprovedPublish=Y routes to candidates instead of auto-publishing', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;

    s02.addRow({
      slug: 'unapproved-complete-shop',
      name: '未經PO核准新店',
      zone: 'dachi',
      operatingStatus: 'open',
      address: '嘉義縣民雄鄉三興村神農路101號',
      lng: 120.4716,
      lat: 23.5554,
      verificationStatus: 'field_verified',
      lastVerifiedAt: '2026-12-02',
      poApprovedPublish: 'N',
    });

    const plan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(true);
    expect(plan.stats.addedRestaurants).toBe(0);
    expect(plan.mergedRestaurants).toHaveLength(restaurants.length);
    expect(plan.routedToCandidates.some((c) => c.name === '未經PO核准新店')).toBe(true);
    expect(plan.warnings.some((w) => w.code === 'NEW_RESTAURANT_REQUIRES_PO_APPROVAL')).toBe(true);
  });

  it('22. updates candidate coords, confirmedZone, verifiedAt, reviewStatus, promoteRequest, and reviewNotes in 10_候選餐廳 without auto-publishing', async () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    candidatesFile.candidates.push({
      candidateId: 'cand-dachi-test-tea',
      name: '測試待定位茶坊',
      candidateZone: 'dachi',
      status: 'pending_coordinates',
      coordinates: null,
      knownInfo: { addressHint: '神農路' },
    });
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s10 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.CANDIDATES)!;

    const nameCol = findColumnIndex(s10, 'name');
    let row: ExcelJS.Row | null = null;
    for (let r = 3; r <= s10.rowCount; r += 1) {
      if (String(s10.getRow(r).getCell(nameCol).value ?? '').trim() === '測試待定位茶坊') {
        row = s10.getRow(r);
        break;
      }
    }
    expect(row).not.toBeNull();
    const targetRow = row!;
    targetRow.getCell(findColumnIndex(s10, 'lng')).value = 120.47155;
    targetRow.getCell(findColumnIndex(s10, 'lat')).value = 23.5553;
    targetRow.getCell(findColumnIndex(s10, 'confirmedZone')).value = 'dachi';
    targetRow.getCell(findColumnIndex(s10, 'verifiedAt')).value = '2026-12-02';
    targetRow.getCell(findColumnIndex(s10, 'reviewStatus')).value = 'field_verified';
    targetRow.getCell(findColumnIndex(s10, 'promoteRequest')).value = '申請升格待PO審核';
    targetRow.getCell(findColumnIndex(s10, 'reviewNotes')).value = '測試核對神農路攤位並拍菜單';

    const reloaded = await roundTripThroughXlsxBuffer(built.workbook);
    const plan = planExcelWorkbookImport({
      workbook: reloaded,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.canApply).toBe(true);
    // Must NEVER auto-publish into production!
    expect(plan.mergedRestaurants).toHaveLength(restaurants.length);
    expect(plan.warnings.some((w) => w.code === 'CANDIDATE_PROMOTION_PENDING_PO')).toBe(true);
    const cand = plan.mergedCandidatesFile.candidates.find((c) => c.name === '測試待定位茶坊')!;
    expect(cand.candidateId).toMatch(/^cand-/);
    expect(cand.coordinates).toEqual({ lng: 120.47155, lat: 23.5553 });
    expect(cand.confirmedZone).toBe('dachi');
    expect(cand.verifiedAt).toBe('2026-12-02');
    expect(cand.reviewStatus).toBe('field_verified');
    expect(cand.promoteRequest).toBe('申請升格待PO審核');
    expect(cand.reviewNotes).toBe('測試核對神農路攤位並拍菜單');
  });

  it('23. covers ALL 32/32 candidates and ALL 13/13 restaurants lacking in-store price in 12_待實地調查', () => {
    const { restaurants, diningZones, candidatesFile, internalPriceResearch } =
      loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({
      restaurants,
      diningZones,
      candidatesFile,
      internalPriceResearch,
    });
    const s12 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.FIELD_SURVEY)!;
    const typeCol = findColumnIndex(s12, 'targetType');
    const nameCol = findColumnIndex(s12, 'name');
    const catCol = findColumnIndex(s12, 'issueCategory');
    const addrCol = findColumnIndex(s12, 'address');
    const importableCol = findColumnIndex(s12, 'importableTarget');

    expect(addrCol).toBeGreaterThan(0);
    expect(findColumnIndex(s12, 'surveyResult')).toBeGreaterThan(0);
    expect(findColumnIndex(s12, 'surveyDate')).toBeGreaterThan(0);
    expect(findColumnIndex(s12, 'completionStatus')).toBeGreaterThan(0);
    expect(findColumnIndex(s12, 'photoFilenameOrSource')).toBeGreaterThan(0);
    expect(importableCol).toBeGreaterThan(0);

    const candidateNamesInSurvey = new Set<string>();
    const priceSurveyIds = new Set<string>();
    for (let r = 3; r <= s12.rowCount; r += 1) {
      const row = s12.getRow(r);
      const t = String(row.getCell(typeCol).value ?? '').trim();
      const n = String(row.getCell(nameCol).value ?? '').trim();
      const c = String(row.getCell(catCol).value ?? '').trim();
      if (t === '候選餐廳' && n) candidateNamesInSurvey.add(n);
      if (t === '正式餐廳' && c.includes('店內價位')) priceSurveyIds.add(n);
    }

    // ZERO missing candidates (all 32/32 covered!)
    expect(candidateNamesInSurvey.size).toBe(candidatesFile.candidates.length);
    for (const cand of candidatesFile.candidates) {
      expect(candidateNamesInSurvey.has(cand.name)).toBe(true);
    }
    // ALL 13/13 published restaurants lacking in-store price have a dedicated price survey task!
    expect(priceSurveyIds).toEqual(
      new Set(restaurants.filter((r) => !r.pricing?.typicalMealRange).map((r) => r.name)),
    );
  });

  it('24. rejects incompatible legacy v1.0.0 workbooks with SCHEMA_VERSION_MISMATCH', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
    const s00 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.GUIDE)!;
    const verRow = findRowByFirstCol(s00, 'excelSchemaVersion');
    verRow.getCell(2).value = '1.0.0';

    const plan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(plan.canApply).toBe(false);
    expect(plan.errors.some((e) => e.code === 'SCHEMA_VERSION_MISMATCH')).toBe(true);
  });

  it('25. edits and clears curated displayName in 02_餐廳總表 via real XLSX Round-Trip while preserving full official name, id, slug, and navigation links', async () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });

    // Verify 02_餐廳總表 exposes official name, displayName, and aliases side by side
    const s02 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    const nameCol = findColumnIndex(s02, 'name');
    const displayNameCol = findColumnIndex(s02, 'displayName');
    const aliasesCol = findColumnIndex(s02, 'aliases');
    expect(displayNameCol).toBe(nameCol + 1);
    expect(aliasesCol).toBe(displayNameCol + 1);

    const morningHillRow = findRowByFirstCol(s02, 'ccu-dachi-morninghill');
    expect(String(morningHillRow.getCell(nameCol).value)).toBe('早安山丘（嘉義中正大學店）');
    expect(String(morningHillRow.getCell(displayNameCol).value)).toBe('早安山丘');

    // Edit displayName on Morning Hill & [CLEAR] displayName on Haowei
    morningHillRow.getCell(displayNameCol).value = '早安山丘早午餐';
    const haoweiRow = findRowByFirstCol(s02, 'ccu-dachi-haowei');
    haoweiRow.getCell(displayNameCol).value = EXCEL_CLEAR_TOKEN;

    // Serialize through real binary .xlsx buffer
    const buf = Buffer.from(await built.workbook.xlsx.writeBuffer());
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(buf as unknown as ArrayBuffer);

    const plan = planExcelWorkbookImport({
      workbook: reloaded,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });

    expect(plan.errors).toEqual([]);
    expect(plan.canApply).toBe(true);
    expect(
      plan.diffs.some(
        (d) =>
          d.restaurantId === 'ccu-dachi-morninghill' &&
          d.field === 'displayName' &&
          d.newValue === '早安山丘早午餐',
      ),
    ).toBe(true);
    expect(
      plan.diffs.some(
        (d) =>
          d.restaurantId === 'ccu-dachi-haowei' &&
          d.field === 'displayName' &&
          d.action === 'clear',
      ),
    ).toBe(true);

    const updatedMorningHill = plan.mergedRestaurants.find(
      (r) => r.id === 'ccu-dachi-morninghill',
    )!;
    expect(updatedMorningHill.name).toBe('早安山丘（嘉義中正大學店）');
    expect(updatedMorningHill.displayName).toBe('早安山丘早午餐');
    expect(updatedMorningHill.slug).toBe('morning-hill-ccu');

    const updatedHaowei = plan.mergedRestaurants.find((r) => r.id === 'ccu-dachi-haowei')!;
    expect(updatedHaowei.name).toBe('豪緯麵食館');
    expect(updatedHaowei.displayName).toBeNull();
  });
});

it('地址可獨立維護，舊表不得覆蓋已校正的地標、座標與來源', () => {
  const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
  const r = restaurants.find((r) => r.slug === 'chiviens-ccu')!;
  const { workbook } = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
  const sheet = workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
  const row = findRowByFirstCol(sheet, r.id);
  for (const [key, value] of Object.entries({
    address: '嘉義縣民雄鄉神農路58號',
    lng: 120.47195,
    lat: 23.55471,
    googlePlaceId: EXCEL_CLEAR_TOKEN,
    googleMapsUrl: 'https://maps.google.com/?q=old',
    googleMapsVerificationStatus: 'query_fallback',
  })) {
    row.getCell(findColumnIndex(sheet, key)).value = value;
  }
  const plan = planExcelWorkbookImport({
    workbook,
    existingRestaurants: restaurants,
    existingCandidatesFile: candidatesFile,
    diningZones,
  });
  expect(plan.canApply).toBe(true);
  const updated = plan.mergedRestaurants.find((t) => t.id === r.id)!;
  expect(updated.address).toBe('嘉義縣民雄鄉神農路58號');
  expect(updated.coordinates).toEqual(r.coordinates);
  expect(updated.contact).toEqual(r.contact);
  expect(plan.warnings.filter((w) => w.code === 'PROTECTED_FIELD_SKIP')).toHaveLength(4);
});
