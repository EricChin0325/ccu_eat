import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  getCuisineSubcategoryLabel,
  CUISINE_PROPOSAL_MIGRATION_LOG,
  CUISINE_SUBCATEGORY_DICTIONARY,
  DEFERRED_CUISINE_SUBCATEGORIES as OFFICIAL_DEFERRED_SUBCATEGORIES,
  OFFICIAL_CUISINE_PARENTS,
  OFFICIAL_CUISINE_SUBCATEGORIES,
  matchHierarchicalCuisineFilter,
  matchRestaurantFilterQuery,
} from '../data/cuisineTaxonomy.ts';
import type { DiningZone, Restaurant } from '../data/schema.ts';
import {
  CORE_NON_CUISINE_TAGS,
  FEATURE_TAG_IDS,
  LEGACY_NON_CORE_TAGS,
  OFFICIAL_CUISINE_SUBCATEGORY_TAGS,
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
import { planExcelWorkbookImport } from './excelImporter.ts';
import {
  EXCEL_SCHEMA_VERSION,
  EXCEL_SHEET_NAMES,
  SUPPORTED_EXCEL_SCHEMA_VERSIONS,
  extractExcelCellText,
  type PendingCandidatesFile,
} from './excelSchema.ts';
import { convertFieldworkWorkbooks } from './fieldworkConverter.ts';
import { buildFieldworkWorkbook } from './fieldworkExporter.ts';
import {
  FIELDWORK_FORMAT_VERSION,
  FIELDWORK_SHEET_NAMES,
  SUPPORTED_FIELDWORK_FORMAT_VERSIONS,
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

describe('Task 002.3 Final — Official 11 Parents + 15 Approved Subcategories, Search Contract & Data Hygiene', () => {
  it('enforces exact PO decisions (45 official controlled tags, 15 approved subcategories, cafe/dessert ID reuse, 便當 deferred, 0 auto-applied to production)', () => {
    const { restaurants } = loadIsolatedLiveData();

    // 12 cuisine + 13 new cuisine_subcategory + 6 flavor + 9 occasion + 5 feature = 45 official tags
    expect(TAG_DICTIONARY_METADATA).toHaveLength(45);
    expect(OFFICIAL_CUISINE_TAGS).toHaveLength(12);
    expect(OFFICIAL_CUISINE_SUBCATEGORY_TAGS).toHaveLength(13);
    expect(CORE_NON_CUISINE_TAGS).toHaveLength(9);
    expect(LEGACY_NON_CORE_TAGS).toHaveLength(11);
    expect(FEATURE_TAG_IDS).toEqual([
      'large_portion',
      'free_rice_refill',
      'free_noodle_refill',
      'free_soup_refill',
      'free_drink',
    ]);

    // Official 11 parents + exact 15 PO-approved subcategories
    expect(OFFICIAL_CUISINE_PARENTS).toHaveLength(11);
    expect(OFFICIAL_CUISINE_SUBCATEGORIES).toHaveLength(15);
    expect(Object.keys(CUISINE_SUBCATEGORY_DICTIONARY)).toEqual([
      'rice.fried_rice',
      'rice.donburi',
      'rice.curry_rice',
      'noodles.dry_soup_noodle',
      'noodles.beef_noodle',
      'noodles.pot_noodle',
      'noodles.stir_fried_noodle',
      'noodles.pasta',
      'taiwanese_snacks.potsticker_dumpling',
      'taiwanese_snacks.soup_dumpling',
      'taiwanese_snacks.luwei',
      'taiwanese_snacks.salty_chicken',
      'exotic.western_steak',
      'cafe',
      'dessert',
    ]);

    // cafe & dessert MUST reuse exact existing IDs — NO duplicate `cafe_dessert.cafe` or `cuisine_subcategory:cafe`!
    expect(
      OFFICIAL_CUISINE_SUBCATEGORY_TAGS.some((t) => t.tagId === 'cafe' || t.tagId === 'dessert'),
    ).toBe(false);
    const cafeMeta = TAG_DICTIONARY_METADATA.find(
      (t) => t.category === 'cuisine' && t.tagId === 'cafe',
    );
    const dessertMeta = TAG_DICTIONARY_METADATA.find(
      (t) => t.category === 'cuisine' && t.tagId === 'dessert',
    );
    expect(cafeMeta?.parentId).toBe('cafe_dessert');
    expect(dessertMeta?.parentId).toBe('cafe_dessert');

    // 便當 (`rice.bento`) strictly deferred and NOT in active subcategory dictionary!
    expect('rice.bento' in CUISINE_SUBCATEGORY_DICTIONARY).toBe(false);
    expect(
      OFFICIAL_DEFERRED_SUBCATEGORIES.some(
        (d) => d.proposedId === 'rice.bento' && d.label === '便當',
      ),
    ).toBe(true);
    expect(checkTagSemanticConflict('便當').kind).toBe('deferred_subcategory');

    // Historical split/rename/reuse migration log recorded completely
    expect(
      CUISINE_PROPOSAL_MIGRATION_LOG.some(
        (m) => m.previousLabel === '丼飯／蓋飯／咖哩飯' && m.decision === 'split',
      ),
    ).toBe(true);
    expect(
      CUISINE_PROPOSAL_MIGRATION_LOG.some(
        (m) => m.previousLabel === '鍋貼／水餃／湯包' && m.decision === 'split',
      ),
    ).toBe(true);
    expect(
      CUISINE_PROPOSAL_MIGRATION_LOG.some(
        (m) => m.previousLabel === '滷味／鹹水雞' && m.decision === 'split',
      ),
    ).toBe(true);
    expect(
      CUISINE_PROPOSAL_MIGRATION_LOG.some(
        (m) => m.previousLabel === '西式簡餐／平價牛排' && m.decision === 'renamed',
      ),
    ).toBe(true);
    expect(
      CUISINE_PROPOSAL_MIGRATION_LOG.some(
        (m) => m.previousLabel === '便當' && m.decision === 'deferred',
      ),
    ).toBe(true);

    // 37 active proposals exact accounting
    expect(STUDENT_TAG_PROPOSALS).toHaveLength(37);
    expect(APPROVED_TAG_PROPOSALS).toHaveLength(5);
    expect(REJECTED_TAG_PROPOSALS).toHaveLength(16);
    expect(ARCHIVED_NON_APPROVED_PROPOSALS).toHaveLength(32);

    // Approving definitions MUST NOT auto-assign ANY new feature or cuisine subcategory to ANY production restaurant!
    for (const r of restaurants) {
      const expected: Record<string, string[]> = {
        'ccu-ext-dasixi': ['free_noodle_refill', 'free_soup_refill', 'free_drink'],
        'ccu-xiaochi-honest-pot': ['free_rice_refill', 'free_drink'],
        'ccu-dachi-a-steak': [
          'large_portion',
          'free_rice_refill',
          'free_noodle_refill',
          'free_soup_refill',
          'free_drink',
        ],
        'ccu-dachi-korean': ['large_portion', 'free_rice_refill', 'free_soup_refill', 'free_drink'],
        'ccu-dachi-don': ['free_soup_refill', 'free_drink', 'large_portion'],
        'ccu-dachi-med': ['free_drink'],
        'ccu-dachi-hydra': ['large_portion'],
        'ccu-dachi-simple-fit': ['free_rice_refill'],
        'ccu-dachi-six': ['free_drink', 'free_soup_refill'],
        'ccu-extended_area-jin21': ['free_rice_refill', 'free_drink'],
        'ccu-dachi-hongthai': ['free_rice_refill', 'free_soup_refill', 'free_drink'],
        'ccu-dachi-guoxu': ['large_portion', 'free_rice_refill', 'free_soup_refill', 'free_drink'],
        'ccu-dachi-gangyin': ['large_portion'],
        'ccu-extended_area-haole': ['large_portion'],
        'ccu-dachi-amina': ['free_rice_refill'],
        'ccu-dachi-fuchengwu': ['free_drink'],
      };
      expect(r.tags?.features ?? []).toEqual(expected[r.id] ?? []);
      expect(Boolean(r.tags?.cuisineSubcategories?.length)).toBe(
        [
          'ccu-dachi-8way',
          'ccu-dachi-shennong',
          'ccu-dachi-pinwei',
          'ccu-dachi-igabi',
          'ccu-dachi-hydra',
          'ccu-dachi-lamorning',
          'ccu-dachi-morninghill',
          'ccu-dachi-luchu',
          'ccu-dachi-haowei',
          'ccu-zhongchi-abao',
          'ccu-zhongchi-samira',
          'ccu-xiaochi-123breakfast',
          'ccu-dachi-yang',
          'ccu-zhongchi-cheese-fun',
          'ccu-xiaochi-maixiangbao',
          'ccu-campus-louisa',
          'ccu-ext-dasixi',
          'ccu-dachi-banyan',
          'ccu-xiaochi-baitian',
          'ccu-dachi-a-steak',
          'ccu-dachi-sake',
          'ccu-extended_area-veggie-house',
          'ccu-zhongchi-taro',
          'ccu-xiaochi-haoji-small',
          'ccu-on_campus-lake',
          'ccu-dachi-don',
          'ccu-dachi-med',
          'ccu-dachi-master',
          'ccu-dachi-six',
          'ccu-dachi-nanfang',
          'ccu-dachi-saltchicken',
          'ccu-dachi-hongthai',
          'ccu-dachi-haoji-large',
          'ccu-dachi-xiansheng',
          'ccu-dachi-lanjie',
          'ccu-extended_area-aji',
          'ccu-dachi-gangyin',
          'ccu-dachi-amina',
          'ccu-dachi-fuchengwu',
        ].includes(r.id),
      );
    }
    // Previously rejected & dynamic conflicts detected cleanly
    expect(checkTagSemanticConflict('有冷氣').kind).toBe('previously_rejected');
    expect(checkTagSemanticConflict('LINE Pay').kind).toBe('previously_rejected');
    expect(checkTagSemanticConflict('百元內').kind).toBe('dynamic_blocked');
  });

  it('verifies official hierarchical cuisine search contract (parent-only, no forced child, sibling OR, cross-facet AND, cafe_dessert reuse)', () => {
    // Store A: confirmed parent `noodles` ONLY (NO confirmed subcategory!) -> still matches parent `noodles`!
    const storeParentOnly = {
      cuisines: ['noodles'],
      features: ['free_noodle_refill'],
      occasions: ['late_night'],
    };
    // Store B: noodles + beef_noodle
    const storeBeef = {
      cuisines: ['noodles'],
      cuisineSubcategories: ['noodles.beef_noodle'],
      features: ['free_soup_refill'],
    };
    // Store C: noodles + pot_noodle
    const storePot = {
      cuisines: ['noodles'],
      cuisineSubcategories: ['noodles.pot_noodle'],
      features: ['free_drink'],
    };
    // Store D: rice + donburi + curry_rice
    const storeDonCurry = {
      cuisines: ['rice'],
      cuisineSubcategories: ['rice.donburi', 'rice.curry_rice'],
    };
    // Store E: reused existing ID `cafe` (directly in `cuisines`, NO duplicate subcategory needed!)
    const storeCafe = { cuisines: ['cafe'] };
    const storeDessert = { cuisines: ['dessert'] };

    // 1. Selecting parent `noodles` matches parent-only store AND all child stores (does NOT force child!)
    expect(matchHierarchicalCuisineFilter(storeParentOnly, ['noodles'])).toBe(true);
    expect(matchHierarchicalCuisineFilter(storeBeef, ['noodles'])).toBe(true);
    expect(matchHierarchicalCuisineFilter(storePot, ['noodles'])).toBe(true);
    expect(matchHierarchicalCuisineFilter(storeDonCurry, ['noodles'])).toBe(false);

    // 2. Selecting specific child narrows results cleanly
    expect(matchHierarchicalCuisineFilter(storeParentOnly, ['noodles.beef_noodle'])).toBe(false);
    expect(matchHierarchicalCuisineFilter(storeBeef, ['noodles.beef_noodle'])).toBe(true);
    expect(matchHierarchicalCuisineFilter(storePot, ['noodles.beef_noodle'])).toBe(false);

    // 3. Selecting multiple sibling children under SAME parent = OR
    expect(
      matchHierarchicalCuisineFilter(storeBeef, ['noodles.beef_noodle', 'noodles.pot_noodle']),
    ).toBe(true);
    expect(
      matchHierarchicalCuisineFilter(storePot, ['noodles.beef_noodle', 'noodles.pot_noodle']),
    ).toBe(true);
    expect(
      matchHierarchicalCuisineFilter(storeParentOnly, [
        'noodles.beef_noodle',
        'noodles.pot_noodle',
      ]),
    ).toBe(false);

    // 4. `cafe_dessert` parent matches both `cafe` and `dessert`; selecting `cafe` matches only `cafe`
    expect(matchHierarchicalCuisineFilter(storeCafe, ['cafe_dessert'])).toBe(true);
    expect(matchHierarchicalCuisineFilter(storeDessert, ['cafe_dessert'])).toBe(true);
    expect(matchHierarchicalCuisineFilter(storeCafe, ['cafe'])).toBe(true);
    expect(matchHierarchicalCuisineFilter(storeDessert, ['cafe'])).toBe(false);

    // 5. Cross-facet query (cuisine AND student need AND dining time) = AND
    expect(
      matchRestaurantFilterQuery(storeParentOnly, {
        cuisineNodes: ['noodles'],
        requiredTags: ['feature:free_noodle_refill', 'occasion:late_night'],
      }),
    ).toBe(true);
    expect(
      matchRestaurantFilterQuery(storeBeef, {
        cuisineNodes: ['noodles'],
        requiredTags: ['feature:free_noodle_refill'],
      }),
    ).toBe(false);

    // Legacy proposal helper & 58-store coverage still consistent
    const { restaurants, candidatesFile } = loadIsolatedLiveData();
    expect(HIERARCHICAL_CUISINE_PARENTS).toHaveLength(11);
    expect(HIERARCHICAL_CUISINE_CHILDREN).toHaveLength(11);
    expect(DEFERRED_CUISINE_SUBCATEGORIES.length).toBeGreaterThanOrEqual(5);
    expect(RESTAURANT_CUISINE_SUGGESTIONS).toHaveLength(
      restaurants.length + candidatesFile.candidates.length,
    );
    expect(matchHierarchicalCuisineQuery(['noodles.pot_noodle'], ['noodles'])).toBe(true);
    const chiviensComp = evaluateProductionCompleteness(
      restaurants.find((r) => r.id === 'ccu-dachi-chiviens')!,
    );
    expect(chiviensComp.level).toBe('Level 1 基本收錄');
  });

  it('enforces Section 5 menu/signature hygiene on live data/restaurants.json, archives originals, and blocks violations in dataValidator', () => {
    const { restaurants, diningZones } = loadIsolatedLiveData();

    // Live data/restaurants.json MUST have 0 unverified isSignature, 0 unverified isRecommended, 0 unverified signatureDishes, and 0 delivery popularity claims!
    for (const r of restaurants) {
      if (r.provenance.verificationStatus !== 'field_verified') {
        expect(r.signatureDishes).toEqual([]);
      }
      for (const item of r.menu?.items ?? []) {
        if (item.verificationStatus !== 'field_verified') {
          expect(item.isSignature).toBe(false);
          expect(item.isRecommended).toBe(false);
        }
        expect(item.description ?? '').not.toMatch(/外送平台人氣|人氣第\s*\d+/);
      }
    }

    // Internal archive preserves all 8 cleared stores' traceability
    const researchFile = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'data', 'research', 'internal-price-research.json'), 'utf8'),
    ) as { unverifiedMenuSignatureArchive?: unknown[] };
    expect(researchFile.unverifiedMenuSignatureArchive).toHaveLength(8);

    // Validator blocks unverified isRecommended, unverified isSignature, and delivery popularity claims!
    const mutated = structuredClone(restaurants);
    const chiv = mutated.find((r) => r.id === 'ccu-dachi-chiviens')!;
    chiv.menu!.items[0]!.isRecommended = true;
    chiv.menu!.items[1]!.isSignature = true;
    chiv.menu!.items[0]!.description = '外送平台人氣第 1 名';

    const validation = validateRestaurantDataset({
      diningZonesRaw: diningZones,
      restaurantsRaw: mutated,
    });
    expect(validation.valid).toBe(false);
    expect(validation.errors.some((e) => e.code === 'UNVERIFIED_RECOMMENDED_ITEM')).toBe(true);
    expect(validation.errors.some((e) => e.code === 'UNVERIFIED_SIGNATURE_ITEM')).toBe(true);
    expect(validation.errors.some((e) => e.code === 'DELIVERY_POPULARITY_CLAIM')).toBe(true);
  });
});

describe('Task 002.3 Final — Engineering Excel v2.4.0 & Student Fieldwork Excel v1.2.0 Suite', () => {
  it('1. verifies Engineering Excel v2.4.0 (45 controlled tags incl. 13 cuisine_subcategory + parentId hierarchy, backward compatibility, and deferred 便當 blocker)', () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    const built = buildCcuEatsWorkbook({ restaurants, diningZones, candidatesFile });

    expect(EXCEL_SCHEMA_VERSION).toBe('2.4.0');
    expect(SUPPORTED_EXCEL_SCHEMA_VERSIONS).toEqual(['2.1.0', '2.2.0', '2.3.0', '2.4.0']);

    const s2 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS)!;
    expect(String(s2.autoFilter)).toMatch(/^A1:[A-Z]+\d+$/);
    expect(s2.rowCount).toBeGreaterThanOrEqual(2 + restaurants.length + 50);

    const s6 = built.workbook.getWorksheet(EXCEL_SHEET_NAMES.TAG_DICTIONARY)!;
    let dictCount = 0;
    let featureTagCount = 0;
    let subcatTagCount = 0;
    for (let r = 3; r <= s6.rowCount; r += 1) {
      const cat = extractExcelCellText(s6.getRow(r).getCell(1).value);
      if (cat) dictCount += 1;
      if (cat === 'feature') featureTagCount += 1;
      if (cat === 'cuisine_subcategory') subcatTagCount += 1;
    }
    expect(dictCount).toBe(45);
    expect(featureTagCount).toBe(5);
    expect(subcatTagCount).toBe(13);

    // Attempting to add deferred `便當` in Engineering Sheet 06 is blocked!
    s6.addRow({
      category: 'cuisine_subcategory',
      tagId: 'rice.bento',
      label: '便當',
      status: 'proposed',
    });
    const plan = planExcelWorkbookImport({
      workbook: built.workbook,
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(plan.canApply).toBe(false);
    expect(plan.errors.some((e) => e.code === 'DEFERRED_SUBCATEGORY_PROHIBITED')).toBe(true);
  });

  it('2. exports Fieldwork XLSX v1.2.0 with honest cuisine confirmation status (0 已人工確認, 45 公開網路資料查證, 13 待實地確認), 15 approved subcategories & 3 deferred (incl. 便當)', async () => {
    const { restaurants, candidatesFile } = loadIsolatedLiveData();
    const built = buildFieldworkWorkbook({ restaurants, candidatesFile });

    expect(FIELDWORK_FORMAT_VERSION).toBe('1.2.0');
    expect(SUPPORTED_FIELDWORK_FORMAT_VERSIONS).toEqual(['1.0.0', '1.1.0', '1.2.0']);
    expect(built.sheetNames).toEqual([
      FIELDWORK_SHEET_NAMES.GUIDE,
      FIELDWORK_SHEET_NAMES.RESTAURANTS,
      FIELDWORK_SHEET_NAMES.FEATURES,
      FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT,
      FIELDWORK_SHEET_NAMES.MENU_PHOTOS,
      FIELDWORK_SHEET_NAMES.PROGRESS,
    ]);
    expect(built.stats.productionCount).toBe(58);
    expect(built.stats.candidateCount).toBe(0);
    expect(built.stats.totalRestaurants).toBe(58);
    expect(built.stats.officialTagCount).toBe(45);
    expect(built.stats.coreNonCuisineTagCount).toBe(9);
    expect(built.stats.approvedSubcategoryCount).toBe(15);
    expect(built.stats.deferredSubcategoryCount).toBe(3);
    expect(built.stats.archivedDecisionCount).toBe(32);
    expect(DYNAMIC_SYSTEM_ATTRIBUTES).toHaveLength(6);

    const reloaded = await roundTripXlsx(built.workbook);
    const s1 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS)!;
    const s2 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const s3 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT)!;
    const s4 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.MENU_PHOTOS)!;
    const s5 = reloaded.getWorksheet(FIELDWORK_SHEET_NAMES.PROGRESS)!;

    // Zero prefilled delivery prices
    const minCol = findCol(s1, '一般一餐消費下限');
    const maxCol = findCol(s1, '一般一餐消費上限');
    for (let r = 3; r < 3 + 58; r += 1) {
      expect(extractExcelCellText(s1.getRow(r).getCell(minCol).value)).toBe(
        String(restaurants[r - 3]?.pricing?.typicalMealRange?.min ?? ''),
      );
      expect(extractExcelCellText(s1.getRow(r).getCell(maxCol).value)).toBe(
        String(restaurants[r - 3]?.pricing?.typicalMealRange?.max ?? ''),
      );
    }

    // Section 4 Check: 0 / 58 production stores marked 已人工確認; 45 公開網路資料查證（待實地確認）; 13 待實地確認!
    const confirmCol = findCol(s2, '料理分類確認狀態');
    const confirmedSubCol = findCol(s2, '人工確認細分類（選填，可多選）');
    const statusCounts: Record<string, number> = {};
    for (let r = 3; r < 3 + 58; r += 1) {
      const st = extractExcelCellText(s2.getRow(r).getCell(confirmCol).value);
      statusCounts[st] = (statusCounts[st] ?? 0) + 1;
      // Export exactly the reviewed subcategories.
      expect(extractExcelCellText(s2.getRow(r).getCell(confirmedSubCol).value)).toBe(
        (restaurants[r - 3]!.tags?.cuisineSubcategories ?? [])
          .map(getCuisineSubcategoryLabel)
          .join('、'),
      );
    }
    expect(statusCounts['已人工確認'] ?? 0).toBe(0);
    expect(statusCounts['公開網路資料查證（待實地確認）']).toBe(45);
    expect(statusCounts['待實地確認']).toBe(13);

    // 02_餐廳特色 keeps 9 core features & zero rejected columns
    const s2Headers: string[] = [];
    s2.getRow(1).eachCell((cell) => {
      s2Headers.push(normalizeFieldworkHeader(extractExcelCellText(cell.value)));
    });
    expect(s2Headers).toContain('人工確認細分類（選填，可多選）');
    expect(s2Headers).toContain('[學生需求] 份量大');
    expect(s2Headers).not.toContain('[特殊需求] 寒暑假營業');
    expect(s2Headers.some((h) => h.includes('有冷氣') || h.includes('LINE Pay'))).toBe(false);

    // Cross-sheet formula dropdowns intact on blank rows & 04_菜單與照片
    const blankRowInS2 = 3 + 58;
    const s2NameCol = findCol(s2, '餐廳名稱');
    expect(s2.getRow(blankRowInS2).getCell(s2NameCol).protection?.locked).toBe(false);
    expect(s2.getRow(blankRowInS2).getCell(s2NameCol).dataValidation?.formulae?.[0]).toContain(
      '01_餐廳總表',
    );
    expect(s4.getRow(4).getCell(findCol(s4, '餐廳名稱')).dataValidation?.formulae?.[0]).toContain(
      '01_餐廳總表',
    );

    // 03_標籤管理: 13 newly approved subcategories + 2 reused (cafe/dessert) = 15, plus 3 deferred (incl. `便當`) & 16 rejected archived
    const statusCol = findCol(s3, '審核狀態');
    let approvedSubCount = 0;
    let assigned = 0;
    let reusedSubCount = 0;
    let deferredCount = 0;
    let rejectedArchivedCount = 0;
    for (let r = 3; r <= s3.rowCount; r += 1) {
      const st = extractExcelCellText(s3.getRow(r).getCell(statusCol).value);
      if (st === '正式啟用（PO核准・尚未套用至餐廳）') approvedSubCount += 1;
      if (st === '正式啟用（PO核准細分類）') assigned += 1;
      if (st === '正式啟用（核准細分類・沿用既有ID）') reusedSubCount += 1;
      if (st === '暫緩啟用（未核准・不可直接套用）') deferredCount += 1;
      if (st === '已駁回（封存紀錄・不納入調查）') rejectedArchivedCount += 1;
    }
    expect(approvedSubCount).toBe(0);
    expect(assigned).toBe(13);
    expect(reusedSubCount).toBe(2);
    expect(deferredCount).toBe(3);
    expect(rejectedArchivedCount).toBe(16);

    expect(findCol(s5, '資料完整度等級')).toBeGreaterThan(0);
  });

  it('3. real edited v1.2.0 conversion: multi-value cuisines, PO-approved subcategories, explicit human verification, core features, preserves legacy tags, and links a brand-new store across 01 -> 02 -> 04!', async () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    candidatesFile.candidates.push({
      candidateId: 'cand-dachi-test-tea',
      name: '測試待定位茶坊',
      candidateZone: 'dachi',
      status: 'pending_coordinates',
      coordinates: null,
      knownInfo: { addressHint: '神農路' },
    });
    restaurants.find((r) => r.id === 'ccu-dachi-8way')!.tags!.cuisineSubcategories = [];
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

    // (b) Candidate promotion request (測試待定位茶坊) — must NOT auto-publish!
    const candRow = findRowByCol(s1, '餐廳名稱', '測試待定位茶坊');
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
    //  - Edit 食凡: confirm parent + explicit 已人工確認 + add core features (`免費續湯`, `適合多人聚餐`)
    //  - Edit 八方雲集: assign PO-approved subcategory `鍋貼／水餃` -> written cleanly to `tags.cuisineSubcategories`!
    //  - Tag the BRAND-NEW store `示範實地新發現麵攤` directly in blank row 51 with parent `麵類` + approved subcategory `乾麵／湯麵` + `免費續麵`!
    const s2 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const fRow = findRowByCol(s2, '系統識別碼', 'ccu-dachi-chiviens');
    fRow.getCell(findCol(s2, '人工確認料理大類（可多選）')).value = '健康餐／輕食';
    fRow.getCell(findCol(s2, '料理分類確認狀態')).value = '已人工確認';
    fRow.getCell(findCol(s2, '[特殊需求] 適合多人聚餐')).value = '有';
    fRow.getCell(findCol(s2, '[學生需求] 免費續湯')).value = '有';

    const bafangFeatureRow = findRowByCol(s2, '系統識別碼', 'ccu-dachi-8way');
    bafangFeatureRow.getCell(findCol(s2, '人工確認細分類（選填，可多選）')).value = '鍋貼／水餃';
    bafangFeatureRow.getCell(findCol(s2, '料理分類確認狀態')).value = '已人工確認';

    const newStoreFeatureRow = s2.getRow(3 + restaurants.length + candidatesFile.candidates.length);
    newStoreFeatureRow.getCell(findCol(s2, '餐廳名稱')).value = '示範實地新發現麵攤';
    newStoreFeatureRow.getCell(findCol(s2, '人工確認料理大類（可多選）')).value = '麵類、台式小吃';
    newStoreFeatureRow.getCell(findCol(s2, '人工確認細分類（選填，可多選）')).value =
      '乾麵／湯麵、滷味';
    newStoreFeatureRow.getCell(findCol(s2, '[學生需求] 免費續麵')).value = '有';
    newStoreFeatureRow.getCell(findCol(s2, '標籤備註')).value = '內用點乾麵可免費加麵一次';

    // (e) 03_標籤管理: student proposes a clean new tag
    const s3 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT)!;
    const newTagRow = s3.getRow(s3.rowCount + 1);
    newTagRow.getCell(findCol(s3, '標籤中文名稱')).value = '提供環保杯折抵';
    newTagRow.getCell(findCol(s3, '分類')).value = '學生需求';
    newTagRow.getCell(findCol(s3, '定義')).value = '自備環保杯享額外折扣';
    newTagRow.getCell(findCol(s3, '判定條件')).value = '現場確認告示';
    newTagRow.getCell(findCol(s3, '人工操作')).value = '新增提案';

    // (f) 04_菜單與照片: register authorized menu photo for 食凡 AND for the BRAND-NEW store `示範實地新發現麵攤`!
    const s4 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.MENU_PHOTOS)!;
    const pRow = s4.getRow(s4.rowCount + 1);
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

    const pNewRow = s4.getRow(s4.rowCount + 1);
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
      workbooks: [{ label: '調查者A_人工版v1.2.xlsx', workbook: reloaded }],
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
    expect(updated.tags?.tagMeta?.['cuisine:healthy']?.verificationStatus).toBe('field_verified');
    expect(updated.tags?.occasions).toContain('group_dining');
    // Legacy preserved tags (`lunch`, `dinner`, `off_peak`) MUST NEVER be wiped!
    expect(updated.tags?.occasions).toContain('lunch');
    expect(updated.tags?.occasions).toContain('dinner');
    // Newly approved official feature tags cleanly written!
    expect(updated.tags?.features).toContain('free_soup_refill');

    // PO-approved subcategory cleanly applied to 八方雲集 with field_verified tagMeta & verified through Engineering Dry-run!
    const bafang = res.mergedRestaurants.find((r) => r.id === 'ccu-dachi-8way')!;
    expect(bafang.tags?.cuisineSubcategories).toEqual(['taiwanese_snacks.potsticker_dumpling']);
    expect(
      bafang.tags?.tagMeta?.['cuisine_subcategory:taiwanese_snacks.potsticker_dumpling']
        ?.verificationStatus,
    ).toBe('field_verified');
    expect(
      res.engineeringDryRunPlan?.mergedRestaurants.find((r) => r.id === 'ccu-dachi-8way')?.tags
        ?.cuisineSubcategories,
    ).toEqual(['taiwanese_snacks.potsticker_dumpling']);

    // Legacy `flavor:warm_soup` on 8鍋 preserved untouched!
    const pot8 = res.mergedRestaurants.find((r) => r.id === 'ccu-zhongchi-8guo')!;
    expect(pot8.tags?.flavors).toContain('warm_soup');

    // Brand-new store added in Sheet 01 is seamlessly linked across Sheet 02 (approved parent + subcategories + features) AND Sheet 04 (photo queue)!
    const newCand = res.mergedCandidatesFile.candidates.find(
      (c) => c.name === '示範實地新發現麵攤',
    )!;
    expect(newCand.candidateId).toMatch(/^cand-dachi-/);
    expect(newCand.coordinates).toBeNull();
    expect(newCand.fieldworkDraftTags?.cuisines).toEqual(['麵類', '台式小吃']);
    expect(newCand.fieldworkDraftTags?.subcategories).toEqual(['乾麵／湯麵', '滷味']);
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
    rowA.getCell(findCol(s1A, '價格評估依據')).value = '近期公開店內參考';
    rowA.getCell(findCol(s1A, '資料來源或照片檔名')).value = '網路店內菜單';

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
    expect(mergedChiviens.pricing?.typicalMealRange?.verificationStatus).toBe('web_verified');
    expect(mergedChiviens.provenance.sources.at(-1)?.type).toBe('public_directory');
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

  it('5. blocks stale version hash, prohibited delivery prices, dynamic static tags, warns on re-proposed rejected tags, and preserves blank cells', async () => {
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

    // Existing tag marked 待確認 on 鮮茶道 -> preserved & flagged for review
    const s2 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const fRow = findRowByCol(s2, '系統識別碼', 'ccu-dachi-presotea');
    fRow.getCell(findCol(s2, '[用餐時段] 非正餐時段')).value = '待確認';

    const s4 = wb.getWorksheet(FIELDWORK_SHEET_NAMES.MENU_PHOTOS)!;
    const pRow = s4.getRow(s4.rowCount + 1);
    pRow.getCell(findCol(s4, '餐廳名稱')).value = '食凡（起點店）';
    pRow.getCell(findCol(s4, '照片類型')).value = '菜單';
    pRow.getCell(findCol(s4, '照片檔名')).value = '網抓圖片.jpg';
    pRow.getCell(findCol(s4, '照片來源')).value = '網路轉載';
    pRow.getCell(findCol(s4, '餐點名稱（選填）')).value = '網路未核餐盒';
    pRow.getCell(findCol(s4, '店內單品價格（選填）')).value = 123;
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
    expect(
      res.mergedRestaurants.find((r) => r.id === 'ccu-dachi-presotea')?.tags?.occasions,
    ).toContain('off_peak');
    expect(res.warnings.some((w) => w.code === 'DISH_SOURCE_REVIEW')).toBe(true);
    expect(chiv.menu?.items.some((x) => x.name === '網路未核餐盒')).toBe(false);
    expect(chiv.photos).toHaveLength(0);
    expect(chiv.menu?.menuPhotos ?? []).toEqual(
      restaurants.find((r) => r.id === chiv.id)?.menu?.menuPhotos,
    );
  });

  it('7. blocks deferred 便當 subcategory everywhere, reuses exact cafe/dessert IDs without duplication, and prevents same-name misassignment across sheets 02 & 04', async () => {
    const { restaurants, diningZones, candidatesFile } = loadIsolatedLiveData();
    candidatesFile.candidates.push({
      candidateId: 'cand-dachi-test-tea',
      name: '測試待定位茶坊',
      candidateZone: 'dachi',
      status: 'pending_coordinates',
      coordinates: null,
      knownInfo: { addressHint: '神農路' },
    });

    // 7a. Deferred `便當` blocked on production row, candidate row, AND 03_標籤管理!
    const wbBlocked = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;
    const s2b = wbBlocked.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const prodRow = findRowByCol(s2b, '系統識別碼', 'ccu-dachi-chiviens');
    prodRow.getCell(findCol(s2b, '人工確認細分類（選填，可多選）')).value = '便當';
    const candFeatureRow = findRowByCol(s2b, '餐廳名稱', '測試待定位茶坊');
    candFeatureRow.getCell(findCol(s2b, '人工確認細分類（選填，可多選）')).value = '便當';
    const s3b = wbBlocked.getWorksheet(FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT)!;
    const bentoRow = findRowByCol(s3b, '標籤中文名稱', '便當');
    bentoRow.getCell(findCol(s3b, 'PO審核決定')).value = '核准啟用';

    const blockedRes = convertFieldworkWorkbooks({
      workbooks: [{ label: '暫緩便當測試.xlsx', workbook: await roundTripXlsx(wbBlocked) }],
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(blockedRes.canConvertSafely).toBe(false);
    const deferredErrors = blockedRes.errors.filter(
      (e) => e.code === 'DEFERRED_SUBCATEGORY_PROHIBITED',
    );
    expect(deferredErrors.length).toBe(3);

    // 7b. Reusing `咖啡廳` / `甜點` in 02_餐廳特色 writes into existing `tags.cuisines` ID without duplicating into `cuisineSubcategories`
    const wbReuse = buildFieldworkWorkbook({ restaurants, candidatesFile }).workbook;
    const s2r = wbReuse.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const reuseRow = findRowByCol(s2r, '系統識別碼', 'ccu-dachi-chiviens');
    reuseRow.getCell(findCol(s2r, '人工確認細分類（選填，可多選）')).value = '咖啡廳、甜點';
    const reuseRes = convertFieldworkWorkbooks({
      workbooks: [{ label: '咖啡甜點沿用ID測試.xlsx', workbook: await roundTripXlsx(wbReuse) }],
      existingRestaurants: restaurants,
      existingCandidatesFile: candidatesFile,
      diningZones,
    });
    expect(reuseRes.canConvertSafely).toBe(true);
    const chivReused = reuseRes.mergedRestaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
    expect(chivReused.tags?.cuisines).toContain('cafe');
    expect(chivReused.tags?.cuisines).toContain('dessert');
    expect(chivReused.tags?.cuisineSubcategories ?? []).toEqual([]);

    // 7c. Same-name restaurant ambiguity in 02_餐廳特色 & 04_菜單與照片 emits warning and NEVER misassigns to either store!
    const dupCandidates = structuredClone(candidatesFile);
    dupCandidates.candidates.push(
      {
        candidateId: 'cand-dachi-samename-a',
        name: '同名測試小館',
        candidateZone: 'dachi',
        status: 'pending_coordinates',
        coordinates: null,
        knownInfo: { addressHint: '神農路1號' },
      },
      {
        candidateId: 'cand-zhongchi-samename-b',
        name: '同名測試小館',
        candidateZone: 'zhongchi',
        status: 'pending_coordinates',
        coordinates: null,
        knownInfo: { addressHint: '大吃中吃街2號' },
      },
    );
    const wbDup = buildFieldworkWorkbook({ restaurants, candidatesFile: dupCandidates }).workbook;
    const s2d = wbDup.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES)!;
    const extraFeatRow = s2d.getRow(3 + restaurants.length + dupCandidates.candidates.length);
    extraFeatRow.getCell(findCol(s2d, '餐廳名稱')).value = '同名測試小館';
    extraFeatRow.getCell(findCol(s2d, '[學生需求] 免費加飯')).value = '有';

    const s4d = wbDup.getWorksheet(FIELDWORK_SHEET_NAMES.MENU_PHOTOS)!;
    const photoRow = s4d.getRow(s4d.rowCount + 1);
    photoRow.getCell(findCol(s4d, '餐廳名稱')).value = '同名測試小館';
    photoRow.getCell(findCol(s4d, '照片類型')).value = '菜單';
    photoRow.getCell(findCol(s4d, '照片檔名')).value = '同名測試小館_菜單_20261203_01.jpg';
    photoRow.getCell(findCol(s4d, '拍攝日期')).value = '2026-12-03';
    photoRow.getCell(findCol(s4d, '照片來源')).value = '團隊成員實拍';
    photoRow.getCell(findCol(s4d, '授權狀態')).value = '團隊實拍（可用）';

    const dupRes = convertFieldworkWorkbooks({
      workbooks: [{ label: '同名店家歧義測試.xlsx', workbook: await roundTripXlsx(wbDup) }],
      existingRestaurants: restaurants,
      existingCandidatesFile: dupCandidates,
      diningZones,
    });
    expect(dupRes.warnings.some((w) => w.code === 'FEATURE_AMBIGUOUS_RESTAURANT')).toBe(true);
    expect(dupRes.warnings.some((w) => w.code === 'PHOTO_AMBIGUOUS_RESTAURANT')).toBe(true);
    const sameA = dupRes.mergedCandidatesFile.candidates.find(
      (c) => c.candidateId === 'cand-dachi-samename-a',
    )!;
    const sameB = dupRes.mergedCandidatesFile.candidates.find(
      (c) => c.candidateId === 'cand-zhongchi-samename-b',
    )!;
    expect(sameA.fieldworkDraftTags).toBeUndefined();
    expect(sameB.fieldworkDraftTags).toBeUndefined();
    const ambigPhoto = dupRes.photoQueue.find((p) => p.restaurantName === '同名測試小館')!;
    expect(ambigPhoto.stableId).toBeNull();
  });
});
