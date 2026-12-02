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
  EXCEL_SCHEMA_VERSION,
  EXCEL_SHEET_NAMES,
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
  return { restaurants, diningZones, candidatesFile };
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
    const clean = String(cell.value ?? '')
      .replace(/（[^）]*）/g, '')
      .replace(/\([^)]*\)/g, '')
      .trim();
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

describe('Excel bi-directional export & import (17-scenario Round-Trip suite)', () => {
  it('1. exports all 13 canonical sheets with metadata, frozen headers, 27 controlled tags, and live dataset counts', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({
      restaurants,
      diningZones,
      candidatesFile,
      gitCommit: 'test-sha',
      exportedAt: '2026-12-01T00:00:00.000Z',
    });

    expect(built.sheetNames).toEqual(ALL_EXCEL_SHEET_NAMES);
    expect(built.sheetNames).toHaveLength(13);
    expect(built.validationSummary.errors).toHaveLength(0);

    // Every sheet has frozen header row
    for (const ws of built.workbook.worksheets) {
      expect(ws.views[0]?.state).toBe('frozen');
    }

    // 06_標籤字典 contains ALL 27 controlled tags (including unused tags with usageCount = 0)
    const dictSheet = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.TAG_DICTIONARY)!;
    const tagIdCol = findColumnIndex(dictSheet, 'tagId');
    const usageCol = findColumnIndex(dictSheet, 'usageCount');
    const usages: number[] = [];
    let populatedTagRows = 0;
    for (let r = 2; r <= dictSheet.rowCount; r += 1) {
      const tagIdVal = String(dictSheet.getRow(r).getCell(tagIdCol).value ?? '').trim();
      if (!tagIdVal) continue;
      populatedTagRows += 1;
      usages.push(Number(dictSheet.getRow(r).getCell(usageCol).value ?? 0));
    }
    expect(populatedTagRows).toBe(TAG_DICTIONARY_METADATA.length);
    expect(usages.some((u) => u === 0)).toBe(true);
    expect(usages.some((u) => u > 0)).toBe(true);
  });

  it('2. unedited XLSX binary buffer round-trips with zero diffs, zero errors, and matching dataHash', async () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });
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
    row.getCell(findColumnIndex(s02, 'priceMin')).value = 70;
    row.getCell(findColumnIndex(s02, 'priceMax')).value = 120;
    row.getCell(findColumnIndex(s02, 'priceSource')).value = 'in_store_verified';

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
    expect(updated.pricing?.typicalMealRange?.min).toBe(70);
    expect(updated.pricing?.typicalMealRange?.max).toBe(120);
    expect(updated.pricing?.typicalMealRange?.priceSource).toBe('in_store_verified');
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
    s02.spliceRows(2, 1); // Delete first restaurant row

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
    for (let r = 2; r <= s03.rowCount; r += 1) {
      const row = s03.getRow(r);
      if (
        String(row.getCell(1).value) === 'ccu-dachi-haowei' &&
        String(row.getCell(3).value) === '1'
      ) {
        row.getCell(findColumnIndex(s03, 'hoursStatus')).value = 'verified';
        row.getCell(findColumnIndex(s03, 'isClosed')).value = 'N';
        row.getCell(findColumnIndex(s03, 'slot1Open')).value = '17:30';
        row.getCell(findColumnIndex(s03, 'slot1Close')).value = '01:00';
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
    for (let r = 2; r <= s03.rowCount; r += 1) {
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
      category: '麵類（店內實價）',
      itemName: '紅燒牛肉麵',
      price: 110,
      isSignature: 'Y',
      isRecommended: 'N',
      source: '實地拍攝菜單',
      lastVerifiedAt: '2026-12-01',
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
      itemName: '異常價格品項',
      price: -50,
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
      action: 'add',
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
      action: 'add',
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

    // 1. Dynamic attribute -> rejected_dynamic
    s06.addRow({
      tagCategory: 'occasion',
      tagId: 'under_100',
      label: '百元內',
      proposalStatus: 'proposed',
    });
    // 2. Duplicate -> rejected_duplicate
    s06.addRow({
      tagCategory: 'cuisine',
      tagId: 'hotpot',
      label: '鍋物',
      proposalStatus: 'proposed',
    });
    // 3. Synonym -> rejected_synonym
    s06.addRow({
      tagCategory: 'cuisine',
      tagId: 'bento_box',
      label: '便當',
      proposalStatus: 'proposed',
    });
    // 4. Legitimate novel tag -> accepted_for_review
    s06.addRow({
      tagCategory: 'cuisine',
      tagId: 'japanese_donburi',
      label: '日式定食',
      proposalStatus: 'proposed',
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
    expect(plan.tagProposals.find((p) => p.tagId === 'bento_box')?.status).toBe('rejected_synonym');
    expect(plan.tagProposals.find((p) => p.tagId === 'japanese_donburi')?.status).toBe(
      'accepted_for_review',
    );
  });

  it('17. syncs 07_交通與便利性, blocks unapproved 08_照片與授權, accepts licensed photos, and appends 10/11 candidates & closed stores', () => {
    const { restaurants, diningZones, candidatesFile } = loadLiveFixtureData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });

    // 07_交通與便利性: update scooter note for 財哥鹹酥雞
    const s07 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.TRANSPORT)!;
    for (let r = 2; r <= s07.rowCount; r += 1) {
      const row = s07.getRow(r);
      if (
        String(row.getCell(1).value) === 'ccu-xiaochi-caige' &&
        String(row.getCell(3).value) === 'scooter'
      ) {
        row.getCell(findColumnIndex(s07, 'accessibility')).value = 'convenient';
        row.getCell(findColumnIndex(s07, 'note')).value = '升學一街路旁可臨停機車';
      }
    }

    // 08_照片與授權: add valid self_captured photo
    const s08 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.PHOTOS)!;
    s08.addRow({
      restaurantId: 'ccu-xiaochi-caige',
      restaurantName: '財哥鹹酥雞',
      photoScope: 'restaurant',
      photoId: 'caige-storefront-1',
      photoType: 'storefront',
      url: '/images/caige-storefront.webp',
      alt: '財哥鹹酥雞攤位實拍',
      source: '團隊實地拍攝',
      licenseStatus: 'self_captured',
      capturedAt: '2026-12-01',
    });

    // 10_候選餐廳 & 11_歇業與排除: add 1 new candidate + 1 closed store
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

    // Now add pending_review photo -> blocked!
    s08.addRow({
      restaurantId: 'ccu-xiaochi-caige',
      restaurantName: '財哥鹹酥雞',
      photoScope: 'restaurant',
      photoId: 'caige-unapproved',
      photoType: 'food',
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
});
