import type ExcelJS from 'exceljs';
import {
  getSubcategoryOfficialCuisineParent,
  type CuisineSubcategoryId,
} from '../data/cuisineTaxonomy.ts';
import type { DiningZone, Restaurant, TagProvenance } from '../data/schema.ts';
import {
  CORE_NON_CUISINE_TAGS,
  TAG_DICTIONARY_METADATA,
  type ControlledTagCategory,
  type CuisineTagId,
  type FeatureTagId,
} from '../data/tagDictionary.ts';
import { validateRestaurantDataset } from './dataValidator.ts';
import { buildCcuEatsWorkbook } from './excelExporter.ts';
import { planExcelWorkbookImport, type ExcelImportPlan } from './excelImporter.ts';
import {
  EXCEL_HELP_ROW_MARKER,
  computeDatasetHash,
  extractExcelCellText,
  generateCandidateId,
  parseAddonOptions,
  parseSpecOptions,
  splitPipeList,
  type CandidateRestaurantEntry,
  type PendingCandidatesFile,
} from './excelSchema.ts';
import {
  FIELDWORK_DEMO_ROW_MARKER,
  FIELDWORK_PHOTO_FILENAME_RE,
  FIELDWORK_SHEET_NAMES,
  SUPPORTED_FIELDWORK_FORMAT_VERSIONS,
  enumOperatingStatusToZh,
  enumPriceSourceToZh,
  enumZoneToZh,
  formatOfficialCuisinesZh,
  formatOfficialSubcategoriesZh,
  getCoreFeatureHeaderLabel,
  getTagMatrixColKey,
  normalizeFieldworkHeader,
  parseFieldworkCellAction,
  parseZhCuisineParents,
  parseZhCuisineSubcategories,
  zhOperatingStatusToEnum,
  zhPhotoLicenseToEnum,
  zhPhotoTypeToEnum,
  zhPriceSourceToEnum,
  zhZoneToEnum,
} from './fieldworkSchema.ts';
import { parseNaturalOpeningHours, type ParsedNaturalHoursResult } from './naturalHoursParser.ts';
import { getPublicMealRange } from './pricePolicy.ts';
import { checkTagSemanticConflict } from './tagProposals.ts';

export interface FieldworkWorkbookInput {
  label: string;
  workbook: ExcelJS.Workbook;
}

export interface ConvertFieldworkInput {
  workbooks: readonly FieldworkWorkbookInput[];
  existingRestaurants: readonly Restaurant[];
  existingCandidatesFile: PendingCandidatesFile;
  diningZones: readonly DiningZone[];
  forceIgnoreHashMismatch?: boolean;
}

export interface FieldworkChangeDiff {
  category:
    | 'restaurant_update'
    | 'candidate_add'
    | 'candidate_update'
    | 'candidate_promote'
    | 'tag_add'
    | 'tag_remove'
    | 'tag_proposal'
    | 'price_change'
    | 'hours_change'
    | 'menu_photo_change'
    | 'source_change';
  targetId: string;
  targetName: string;
  field: string;
  oldValue: unknown;
  newValue: unknown;
  sourceWorkbook: string;
}

export interface FieldworkMergeConflict {
  targetId: string;
  targetName: string;
  sheet: string;
  field: string;
  baselineValue: string;
  entries: Array<{ workbookLabel: string; value: string }>;
  reason: string;
}

export interface FieldworkIssue {
  severity: 'error' | 'warning';
  code: string;
  workbookLabel: string;
  sheet: string;
  row: number;
  target: string;
  message: string;
}

export interface FieldworkManualReviewItem {
  kind:
    | 'unparseable_hours'
    | 'duplicate_suspect'
    | 'verified_tag_downgrade'
    | 'candidate_promotion'
    | 'tag_proposal'
    | 'po_tag_decision'
    | 'cuisine_subcategory_proposal'
    | 'photo_review'
    | 'merge_conflict';
  target: string;
  workbookLabel: string;
  summary: string;
  rawInput?: string;
}

export interface FieldworkPhotoQueueItem {
  restaurantName: string;
  stableId: string | null;
  photoType: string;
  fileName: string;
  capturedAt: string | null;
  photoSource: string;
  licenseStatus: string;
  needsAiOcr: boolean;
  ocrReviewStatus: string;
  workbookLabel: string;
}

export interface FieldworkConversionResult {
  canConvertSafely: boolean;
  metadata: {
    currentDataHash: string;
    workbookMeta: Array<{
      label: string;
      formatVersion: string | null;
      engineeringSchemaVersion: string | null;
      exportedAt: string | null;
      dataHash: string | null;
      hashMatched: boolean;
    }>;
  };
  diffs: FieldworkChangeDiff[];
  conflicts: FieldworkMergeConflict[];
  errors: FieldworkIssue[];
  warnings: FieldworkIssue[];
  manualReviewItems: FieldworkManualReviewItem[];
  parsedHoursLog: Array<{
    targetId: string;
    targetName: string;
    result: ParsedNaturalHoursResult;
  }>;
  photoQueue: FieldworkPhotoQueueItem[];
  mergedRestaurants: Restaurant[];
  mergedCandidatesFile: PendingCandidatesFile;
  /** Resulting changes converted into an Engineering Workbook (v2.2.0) and dry-run verified via existing importer. */
  engineeringWorkbook: ExcelJS.Workbook | null;
  engineeringDryRunPlan: ExcelImportPlan | null;
  datasetValidation: ReturnType<typeof validateRestaurantDataset>;
  stats: {
    modifiedRestaurants: number;
    addedCandidates: number;
    updatedCandidates: number;
    promotionRequests: number;
    tagChanges: number;
    tagProposals: number;
    photoRecords: number;
    hoursChanges: number;
    priceChanges: number;
    mergeConflicts: number;
    manualReviewCount: number;
  };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function readFieldworkRows(
  sheet: ExcelJS.Worksheet | undefined,
): Array<{ rowNumber: number; cells: Record<string, unknown> }> {
  if (!sheet) return [];
  const headerMap = new Map<number, string>();
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const label = normalizeFieldworkHeader(extractExcelCellText(cell.value));
    if (label) headerMap.set(colNumber, label);
  });

  const rows: Array<{ rowNumber: number; cells: Record<string, unknown> }> = [];
  for (let r = 2; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const firstVal = extractExcelCellText(row.getCell(1).value);
    if (
      firstVal.startsWith(EXCEL_HELP_ROW_MARKER) ||
      firstVal.startsWith(FIELDWORK_DEMO_ROW_MARKER)
    ) {
      continue;
    }
    const cells: Record<string, unknown> = {};
    let hasValue = false;
    headerMap.forEach((header, colNumber) => {
      const val = row.getCell(colNumber).value;
      if (extractExcelCellText(val).length > 0) hasValue = true;
      cells[header] = val;
    });
    if (hasValue) rows.push({ rowNumber: r, cells });
  }
  return rows;
}

function readGuideMetadata(wb: ExcelJS.Workbook): Map<string, string> {
  const map = new Map<string, string>();
  const ws = wb.getWorksheet(FIELDWORK_SHEET_NAMES.GUIDE);
  if (!ws) return map;
  for (let r = 2; r <= ws.rowCount; r += 1) {
    const k = extractExcelCellText(ws.getRow(r).getCell(1).value);
    const v = extractExcelCellText(ws.getRow(r).getCell(2).value);
    if (k && !k.startsWith('———')) map.set(k, v);
  }
  return map;
}

function normalizeStoreNameForDuplicateCheck(name: string): string {
  return name
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[\s\-_|｜·・,，.。!！?？]/g, '')
    .trim();
}

function getBaselineRestaurantRow(r: Restaurant): Record<string, string> {
  const publicMeal = getPublicMealRange(r);
  return {
    餐廳名稱: r.name,
    生活圈: enumZoneToZh(r.zone),
    精簡顯示名稱: r.displayName ?? '',
    別名: r.aliases.join(' | '),
    店家營運狀態: enumOperatingStatusToZh(r.operatingStatus),
    地址: r.address ?? '',
    'Google Maps 連結': r.contact.googleMapsUrl ?? r.contact.externalMapUrl ?? '',
    電話: r.contact.phone ?? '',
    官方社群或網站: r.contact.officialUrl ?? r.contact.orderingUrl ?? '',
    營業時間: r.hoursSummary ?? '',
    公休日: r.openingHours?.closedDaysLabel ?? '',
    一般一餐消費下限: publicMeal ? String(publicMeal.min) : '',
    一般一餐消費上限: publicMeal ? String(publicMeal.max) : '',
    價格評估依據: publicMeal ? enumPriceSourceToZh(publicMeal.priceSource) : '',
    招牌餐點: r.signatureDishes.join('、'),
    調查日期: r.provenance.lastVerifiedAt ?? '',
    資料來源或照片檔名: r.provenance.sourceLabel,
    人工備註: r.openingHours?.seasonalNote ?? '',
    是否申請正式收錄: '否',
  };
}

function getBaselineCandidateRow(c: CandidateRestaurantEntry): Record<string, string> {
  return {
    餐廳名稱: c.name,
    生活圈: enumZoneToZh(c.confirmedZone ?? c.candidateZone),
    精簡顯示名稱: '',
    別名: '',
    店家營運狀態: '營業狀態待查證',
    地址: c.knownInfo?.addressHint ?? '',
    'Google Maps 連結': '',
    電話: c.knownInfo?.phone ?? '',
    官方社群或網站: c.knownInfo?.orderingUrl ?? '',
    營業時間: c.knownInfo?.hoursHint ?? '',
    公休日: '',
    一般一餐消費下限: '',
    一般一餐消費上限: '',
    價格評估依據: '',
    招牌餐點: '',
    調查日期: c.verifiedAt ?? '',
    資料來源或照片檔名: c.knownInfo?.sourceHint ?? '',
    人工備註: c.reviewNotes ?? c.reasonNotPublished ?? '',
    是否申請正式收錄: c.promoteRequest && c.promoteRequest !== 'N' ? '是（待PO審核）' : '否',
  };
}

function getTagHeaderName(cat: ControlledTagCategory, label: string): string {
  const grp =
    cat === 'cuisine'
      ? '料理類型'
      : cat === 'flavor'
        ? '口味特色'
        : cat === 'occasion'
          ? '用餐情境'
          : '學生需求';
  return `[${grp}] ${label}`;
}

function restaurantHasTag(r: Restaurant, cat: ControlledTagCategory, tagId: string): boolean {
  if (cat === 'cuisine') return r.tags?.cuisines.includes(tagId as never) ?? false;
  if (cat === 'cuisine_subcategory') {
    return r.tags?.cuisineSubcategories?.includes(tagId as never) ?? false;
  }
  if (cat === 'flavor') return r.tags?.flavors.includes(tagId as never) ?? false;
  if (cat === 'occasion') return r.tags?.occasions.includes(tagId as never) ?? false;
  return r.tags?.features?.includes(tagId as never) ?? false;
}

const EDITABLE_S1_FIELDS = [
  '餐廳名稱',
  '生活圈',
  '精簡顯示名稱',
  '別名',
  '店家營運狀態',
  '地址',
  'Google Maps 連結',
  '電話',
  '官方社群或網站',
  '營業時間',
  '公休日',
  '一般一餐消費下限',
  '一般一餐消費上限',
  '價格評估依據',
  '招牌餐點',
  '調查日期',
  '資料來源或照片檔名',
  '人工備註',
  '是否申請正式收錄',
] as const;

/**
 * Safely converts one or more student-edited `CCU_Eats_人工資料蒐集版.xlsx` workbooks (v1.0.0 / v1.1.0 / v1.2.0):
 * 1. Verifies export version & dataHash (blocks stale overwrites unless explicitly overridden).
 * 2. Performs deterministic 3-way multi-workbook merge against baseline (detects same-field conflicts).
 * 3. Applies strict In-Store Price Policy, natural-language hours parsing (with manual review fallback),
 *    official hierarchical cuisine parents + 15 PO-approved subcategories (blocking deferred `便當`!),
 *    10 core feature tags (preserving legacy tags!), same-workbook new-store cross-sheet linking (`01 -> 02 -> 04`),
 *    tag proposal/PO decision workflow, duplicate detection, and photo/menu intake.
 * 4. Runs the resulting data through the existing Engineering Excel importer (v2.4.0) Dry-run & Data Validator!
 */
export function convertFieldworkWorkbooks(input: ConvertFieldworkInput): FieldworkConversionResult {
  const currentDataHash = computeDatasetHash(
    input.existingRestaurants,
    input.existingCandidatesFile,
  );
  const errors: FieldworkIssue[] = [];
  const warnings: FieldworkIssue[] = [];
  const diffs: FieldworkChangeDiff[] = [];
  const conflicts: FieldworkMergeConflict[] = [];
  const manualReviewItems: FieldworkManualReviewItem[] = [];
  const parsedHoursLog: FieldworkConversionResult['parsedHoursLog'] = [];
  const photoQueue: FieldworkPhotoQueueItem[] = [];

  const workbookMeta: FieldworkConversionResult['metadata']['workbookMeta'] = [];

  // 1. Metadata & Version Conflict Check across ALL input workbooks
  for (const wbItem of input.workbooks) {
    const meta = readGuideMetadata(wbItem.workbook);
    const formatVersion = meta.get('fieldworkFormatVersion') ?? null;
    const engineeringSchemaVersion = meta.get('engineeringSchemaVersion') ?? null;
    const exportedAt = meta.get('exportedAt') ?? null;
    const dataHash = meta.get('dataHash') ?? null;
    const hashMatched = Boolean(dataHash && dataHash === currentDataHash);

    workbookMeta.push({
      label: wbItem.label,
      formatVersion,
      engineeringSchemaVersion,
      exportedAt,
      dataHash,
      hashMatched,
    });

    if (formatVersion && !SUPPORTED_FIELDWORK_FORMAT_VERSIONS.includes(formatVersion)) {
      errors.push({
        severity: 'error',
        code: 'FIELDWORK_VERSION_MISMATCH',
        workbookLabel: wbItem.label,
        sheet: FIELDWORK_SHEET_NAMES.GUIDE,
        row: 2,
        target: 'fieldworkFormatVersion',
        message: `人工版格式版本 (${formatVersion}) 不在支援清單 (${SUPPORTED_FIELDWORK_FORMAT_VERSIONS.join(', ')})，請重新執行 pnpm export:data:fieldwork`,
      });
    }

    if (dataHash && !hashMatched && !input.forceIgnoreHashMismatch) {
      errors.push({
        severity: 'error',
        code: 'VERSION_CONFLICT',
        workbookLabel: wbItem.label,
        sheet: FIELDWORK_SHEET_NAMES.GUIDE,
        row: 5,
        target: 'dataHash',
        message: `工作簿「${wbItem.label}」之匯出版本指紋 (${dataHash}) 與現行正式資料 (${currentDataHash}) 不符，禁止覆蓋較新正式資料！請重新匯出或先進行差異人工審核`,
      });
    }
  }

  // Deep clone datasets for side-effect-free conversion
  const mergedRestaurants: Restaurant[] = input.existingRestaurants.map((r) => structuredClone(r));
  const mergedById = new Map<string, Restaurant>(mergedRestaurants.map((r) => [r.id, r]));
  const mergedCandidatesFile: PendingCandidatesFile = structuredClone(input.existingCandidatesFile);
  for (const c of mergedCandidatesFile.candidates) {
    if (!c.candidateId) c.candidateId = generateCandidateId(c.name, c.candidateZone);
  }
  const candById = new Map<string, CandidateRestaurantEntry>(
    mergedCandidatesFile.candidates.map((c) => [c.candidateId!, c]),
  );

  // Build baseline lookup for 3-way diff & multi-workbook conflict detection
  const baselineS1ById = new Map<string, Record<string, string>>();
  for (const r of input.existingRestaurants) baselineS1ById.set(r.id, getBaselineRestaurantRow(r));
  for (const c of mergedCandidatesFile.candidates) {
    baselineS1ById.set(c.candidateId!, getBaselineCandidateRow(c));
  }

  // Track edits per (targetId -> field -> Array<{ workbookLabel, actionKind, value, rowNumber }>)
  interface FieldEdit {
    workbookLabel: string;
    rowNumber: number;
    kind: 'value' | 'clear';
    value: string;
  }
  const s1EditsByTarget = new Map<string, Map<string, FieldEdit[]>>();
  const newStoreSubmissions: Array<{
    workbookLabel: string;
    rowNumber: number;
    cells: Record<string, unknown>;
  }> = [];

  // 2. Collect Sheet 1 (01_餐廳總表) deltas from all input workbooks
  for (const wbItem of input.workbooks) {
    const ws1 = wbItem.workbook.getWorksheet(FIELDWORK_SHEET_NAMES.RESTAURANTS);
    const rows = readFieldworkRows(ws1);

    for (const row of rows) {
      const stableId = extractExcelCellText(row.cells['系統識別碼']);
      const nameVal = extractExcelCellText(row.cells['餐廳名稱']);
      if (!stableId && !nameVal) continue;

      // New restaurant appended at bottom (no stableId)
      if (!stableId) {
        newStoreSubmissions.push({
          workbookLabel: wbItem.label,
          rowNumber: row.rowNumber,
          cells: row.cells,
        });
        continue;
      }

      const baseline = baselineS1ById.get(stableId);
      if (!baseline) {
        errors.push({
          severity: 'error',
          code: 'UNKNOWN_STABLE_ID',
          workbookLabel: wbItem.label,
          sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
          row: row.rowNumber,
          target: stableId,
          message: `系統識別碼「${stableId}」不存在於目前資料庫，請勿手動修改隱藏技術欄`,
        });
        continue;
      }

      for (const field of EDITABLE_S1_FIELDS) {
        const act = parseFieldworkCellAction(row.cells[field]);
        // Blank cell = strictly NO-OP (never silently deletes!)
        if (act.kind === 'blank') continue;
        const baseVal = (baseline[field] ?? '').trim();
        if (act.kind === 'value' && act.value === baseVal) continue;
        if (act.kind === 'clear' && baseVal === '') continue;

        let targetMap = s1EditsByTarget.get(stableId);
        if (!targetMap) {
          targetMap = new Map();
          s1EditsByTarget.set(stableId, targetMap);
        }
        const list = targetMap.get(field) ?? [];
        list.push({
          workbookLabel: wbItem.label,
          rowNumber: row.rowNumber,
          kind: act.kind,
          value: act.kind === 'value' ? act.value : '[CLEAR]',
        });
        targetMap.set(field, list);
      }
    }
  }

  // 3. Detect multi-workbook conflicts on Sheet 1 & apply conflict-free merged edits!
  const modifiedRestaurantIds = new Set<string>();
  const updatedCandidateIds = new Set<string>();
  let priceChanges = 0;
  let hoursChanges = 0;
  let promotionRequests = 0;

  for (const [targetId, fieldMap] of s1EditsByTarget.entries()) {
    const prod = mergedById.get(targetId);
    const cand = candById.get(targetId);
    const targetName = prod?.name ?? cand?.name ?? targetId;
    const baseline = baselineS1ById.get(targetId) ?? {};

    // First resolve conflicts per field
    const resolvedEdits = new Map<string, FieldEdit>();
    for (const [field, edits] of fieldMap.entries()) {
      const uniqueValues = new Set(edits.map((e) => `${e.kind}:${e.value}`));
      if (uniqueValues.size > 1) {
        const conflict: FieldworkMergeConflict = {
          targetId,
          targetName,
          sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
          field,
          baselineValue: baseline[field] ?? '',
          entries: edits.map((e) => ({ workbookLabel: e.workbookLabel, value: e.value })),
          reason: `多份人工工作簿對「${targetName}」之「${field}」有不同修改，已停止自動合併並交由人工審查`,
        };
        conflicts.push(conflict);
        errors.push({
          severity: 'error',
          code: 'MULTI_WORKBOOK_CONFLICT',
          workbookLabel: edits.map((e) => e.workbookLabel).join(' vs. '),
          sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
          row: edits[0]!.rowNumber,
          target: `${targetName}.${field}`,
          message: conflict.reason,
        });
        manualReviewItems.push({
          kind: 'merge_conflict',
          target: `${targetName}.${field}`,
          workbookLabel: edits.map((e) => e.workbookLabel).join(' vs. '),
          summary: `${conflict.reason}（${edits.map((e) => `${e.workbookLabel}=${e.value}`).join(' / ')}）`,
        });
        continue;
      }
      resolvedEdits.set(field, edits[0]!);
    }

    if (prod) {
      // Apply edits to Production Restaurant safely
      const surveyDateEdit = resolvedEdits.get('調查日期');
      const effectiveDate =
        surveyDateEdit?.kind === 'value' && ISO_DATE_RE.test(surveyDateEdit.value)
          ? surveyDateEdit.value
          : (prod.provenance.lastVerifiedAt ?? null);
      if (surveyDateEdit?.kind === 'value' && !ISO_DATE_RE.test(surveyDateEdit.value)) {
        errors.push({
          severity: 'error',
          code: 'INVALID_DATE',
          workbookLabel: surveyDateEdit.workbookLabel,
          sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
          row: surveyDateEdit.rowNumber,
          target: `${targetName}.調查日期`,
          message: `調查日期必須為 YYYY-MM-DD（收到：${surveyDateEdit.value}）`,
        });
      }

      // Required name cannot be cleared
      const nameEdit = resolvedEdits.get('餐廳名稱');
      if (nameEdit?.kind === 'clear') {
        errors.push({
          severity: 'error',
          code: 'REQUIRED_FIELD_CLEAR_BLOCKED',
          workbookLabel: nameEdit.workbookLabel,
          sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
          row: nameEdit.rowNumber,
          target: `${targetName}.餐廳名稱`,
          message: '餐廳名稱為必填欄位，不可使用 [清除] 清空',
        });
      } else if (nameEdit?.kind === 'value') {
        diffs.push({
          category: 'restaurant_update',
          targetId,
          targetName,
          field: 'name',
          oldValue: prod.name,
          newValue: nameEdit.value,
          sourceWorkbook: nameEdit.workbookLabel,
        });
        prod.name = nameEdit.value;
        modifiedRestaurantIds.add(targetId);
      }

      // displayName
      const dispEdit = resolvedEdits.get('精簡顯示名稱');
      if (dispEdit) {
        const nextVal = dispEdit.kind === 'clear' ? null : dispEdit.value;
        diffs.push({
          category: 'restaurant_update',
          targetId,
          targetName,
          field: 'displayName',
          oldValue: prod.displayName ?? null,
          newValue: nextVal,
          sourceWorkbook: dispEdit.workbookLabel,
        });
        prod.displayName = nextVal;
        modifiedRestaurantIds.add(targetId);
      }

      // aliases
      const aliasEdit = resolvedEdits.get('別名');
      if (aliasEdit) {
        const nextAliases = aliasEdit.kind === 'clear' ? [] : splitPipeList(aliasEdit.value);
        diffs.push({
          category: 'restaurant_update',
          targetId,
          targetName,
          field: 'aliases',
          oldValue: prod.aliases,
          newValue: nextAliases,
          sourceWorkbook: aliasEdit.workbookLabel,
        });
        prod.aliases = nextAliases;
        modifiedRestaurantIds.add(targetId);
      }

      // zone
      const zoneEdit = resolvedEdits.get('生活圈');
      if (zoneEdit?.kind === 'value') {
        const nextZone = zhZoneToEnum(zoneEdit.value);
        if (!nextZone) {
          errors.push({
            severity: 'error',
            code: 'INVALID_ENUM',
            workbookLabel: zoneEdit.workbookLabel,
            sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
            row: zoneEdit.rowNumber,
            target: `${targetName}.生活圈`,
            message: `無法辨識生活圈選項「${zoneEdit.value}」`,
          });
        } else if (prod.zoneAssignment?.method === 'manual_override') {
          warnings.push({
            severity: 'warning',
            code: 'MANUAL_OVERRIDE_ZONE_PROTECTED',
            workbookLabel: zoneEdit.workbookLabel,
            sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
            row: zoneEdit.rowNumber,
            target: `${targetName}.生活圈`,
            message: `「${targetName}」生活圈已受 PO 人工覆寫保護（${enumZoneToZh(prod.zone)}），未自動覆寫為「${zoneEdit.value}」，請 PO 複核`,
          });
        } else {
          diffs.push({
            category: 'restaurant_update',
            targetId,
            targetName,
            field: 'zone',
            oldValue: prod.zone,
            newValue: nextZone,
            sourceWorkbook: zoneEdit.workbookLabel,
          });
          prod.zone = nextZone;
          modifiedRestaurantIds.add(targetId);
        }
      }

      // operatingStatus
      const opEdit = resolvedEdits.get('店家營運狀態');
      if (opEdit?.kind === 'value') {
        const nextOp = zhOperatingStatusToEnum(opEdit.value);
        if (!nextOp) {
          errors.push({
            severity: 'error',
            code: 'INVALID_ENUM',
            workbookLabel: opEdit.workbookLabel,
            sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
            row: opEdit.rowNumber,
            target: `${targetName}.店家營運狀態`,
            message: `無法辨識營運狀態「${opEdit.value}」`,
          });
        } else {
          diffs.push({
            category: 'restaurant_update',
            targetId,
            targetName,
            field: 'operatingStatus',
            oldValue: prod.operatingStatus,
            newValue: nextOp,
            sourceWorkbook: opEdit.workbookLabel,
          });
          prod.operatingStatus = nextOp;
          modifiedRestaurantIds.add(targetId);
        }
      }

      // address / phone / googleMapsUrl / officialUrl / signatureDishes
      const addrEdit = resolvedEdits.get('地址');
      if (addrEdit) {
        const nextAddr = addrEdit.kind === 'clear' ? null : addrEdit.value;
        diffs.push({
          category: 'restaurant_update',
          targetId,
          targetName,
          field: 'address',
          oldValue: prod.address ?? null,
          newValue: nextAddr,
          sourceWorkbook: addrEdit.workbookLabel,
        });
        prod.address = nextAddr;
        modifiedRestaurantIds.add(targetId);
      }

      const phoneEdit = resolvedEdits.get('電話');
      if (phoneEdit) {
        const nextPhone = phoneEdit.kind === 'clear' ? null : phoneEdit.value;
        diffs.push({
          category: 'restaurant_update',
          targetId,
          targetName,
          field: 'contact.phone',
          oldValue: prod.contact.phone ?? null,
          newValue: nextPhone,
          sourceWorkbook: phoneEdit.workbookLabel,
        });
        prod.contact.phone = nextPhone;
        modifiedRestaurantIds.add(targetId);
      }

      const gmapEdit = resolvedEdits.get('Google Maps 連結');
      if (gmapEdit) {
        const nextUrl = gmapEdit.kind === 'clear' ? null : gmapEdit.value;
        if (nextUrl && !/^https?:\/\//i.test(nextUrl)) {
          errors.push({
            severity: 'error',
            code: 'INVALID_URL',
            workbookLabel: gmapEdit.workbookLabel,
            sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
            row: gmapEdit.rowNumber,
            target: `${targetName}.Google Maps 連結`,
            message: `Google Maps 連結必須以 https:// 開頭（收到：${nextUrl}）`,
          });
        } else if (prod.coordinateSource === 'verified_place') {
          warnings.push({
            severity: 'warning',
            code: 'PROTECTED_FIELD_SKIP',
            workbookLabel: gmapEdit.workbookLabel,
            sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
            row: gmapEdit.rowNumber,
            target: targetName + '.Google Maps 連結',
            message: '已確認商家地標，略過連結變更。',
          });
        } else {
          diffs.push({
            category: 'restaurant_update',
            targetId,
            targetName,
            field: 'contact.googleMapsUrl',
            oldValue: prod.contact.googleMapsUrl ?? null,
            newValue: nextUrl,
            sourceWorkbook: gmapEdit.workbookLabel,
          });
          prod.contact.googleMapsUrl = nextUrl;
          modifiedRestaurantIds.add(targetId);
        }
      }

      const offEdit = resolvedEdits.get('官方社群或網站');
      if (offEdit) {
        const nextUrl = offEdit.kind === 'clear' ? null : offEdit.value;
        if (nextUrl && !/^https?:\/\//i.test(nextUrl)) {
          errors.push({
            severity: 'error',
            code: 'INVALID_URL',
            workbookLabel: offEdit.workbookLabel,
            sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
            row: offEdit.rowNumber,
            target: `${targetName}.官方社群或網站`,
            message: `官方網站連結必須以 https:// 開頭（收到：${nextUrl}）`,
          });
        } else {
          diffs.push({
            category: 'restaurant_update',
            targetId,
            targetName,
            field: 'contact.officialUrl',
            oldValue: prod.contact.officialUrl ?? null,
            newValue: nextUrl,
            sourceWorkbook: offEdit.workbookLabel,
          });
          prod.contact.officialUrl = nextUrl;
          modifiedRestaurantIds.add(targetId);
        }
      }

      const dishEdit = resolvedEdits.get('招牌餐點');
      if (dishEdit) {
        const nextDishes =
          dishEdit.kind === 'clear'
            ? []
            : dishEdit.value
                .split(/[、,，|｜\n]/)
                .map((s) => s.trim())
                .filter(Boolean);
        diffs.push({
          category: 'restaurant_update',
          targetId,
          targetName,
          field: 'signatureDishes',
          oldValue: prod.signatureDishes,
          newValue: nextDishes,
          sourceWorkbook: dishEdit.workbookLabel,
        });
        prod.signatureDishes = nextDishes;
        modifiedRestaurantIds.add(targetId);
      }

      // A workbook can also record a web menu. Preserve the evidence channel.
      const basisEdit = resolvedEdits.get('價格評估依據');
      const priceBasis =
        basisEdit?.kind === 'value' ? basisEdit.value : (baseline['價格評估依據'] ?? '');
      const channel = zhPriceSourceToEnum(priceBasis).source;
      const editingPrice =
        basisEdit || resolvedEdits.has('一般一餐消費下限') || resolvedEdits.has('一般一餐消費上限');
      const webMenu =
        editingPrice &&
        (channel === 'team_reviewed' ||
          channel === 'recent_public_in_store_ref' ||
          channel === 'official_store_menu' ||
          channel === 'official_pickup_verified');
      const srcEdit = resolvedEdits.get('資料來源或照片檔名');
      if (srcEdit?.kind === 'value' || surveyDateEdit?.kind === 'value') {
        const label =
          srcEdit?.kind === 'value' ? srcEdit.value : webMenu ? priceBasis : '人工實地調查更新';
        prod.provenance.sources.push({
          label,
          url: null,
          type: webMenu
            ? channel === 'team_reviewed' || channel === 'recent_public_in_store_ref'
              ? 'public_directory'
              : 'official'
            : 'field_visit',
          targetField: 'fieldwork_update',
          checkedAt: effectiveDate,
          usageNote: `由人工資料蒐集版（${(srcEdit ?? surveyDateEdit)!.workbookLabel}）匯入`,
        });
        if (effectiveDate) prod.provenance.lastVerifiedAt = effectiveDate;
        diffs.push({
          category: 'source_change',
          targetId,
          targetName,
          field: 'provenance.sources',
          oldValue: baseline['資料來源或照片檔名'] ?? '',
          newValue: `${label} (${effectiveDate ?? '未填日期'})`,
          sourceWorkbook: (srcEdit ?? surveyDateEdit)!.workbookLabel,
        });
        modifiedRestaurantIds.add(targetId);
      }

      // STRICT IN-STORE PRICE POLICY on priceMin / priceMax / priceBasisSource
      const minEdit = resolvedEdits.get('一般一餐消費下限');
      const maxEdit = resolvedEdits.get('一般一餐消費上限');
      if (minEdit || maxEdit || basisEdit) {
        const wbLabel = (minEdit ?? maxEdit ?? basisEdit)!.workbookLabel;
        const rowNum = (minEdit ?? maxEdit ?? basisEdit)!.rowNumber;

        if (minEdit?.kind === 'clear' || maxEdit?.kind === 'clear') {
          diffs.push({
            category: 'price_change',
            targetId,
            targetName,
            field: 'pricing.typicalMealRange',
            oldValue: prod.pricing?.typicalMealRange ?? null,
            newValue: null,
            sourceWorkbook: wbLabel,
          });
          prod.typicalMealPrice = null;
          if (prod.pricing) prod.pricing.typicalMealRange = null;
          priceChanges += 1;
          modifiedRestaurantIds.add(targetId);
        } else {
          const minStr =
            minEdit?.kind === 'value' ? minEdit.value : (baseline['一般一餐消費下限'] ?? '');
          const maxStr =
            maxEdit?.kind === 'value' ? maxEdit.value : (baseline['一般一餐消費上限'] ?? '');
          const basisStr =
            basisEdit?.kind === 'value' ? basisEdit.value : (baseline['價格評估依據'] ?? '');

          const minNum = Number(minStr);
          const maxNum = Number(maxStr);
          const sourceCheck = zhPriceSourceToEnum(basisStr);

          if (sourceCheck.prohibited) {
            errors.push({
              severity: 'error',
              code: 'PROHIBITED_PRICE_SOURCE',
              workbookLabel: wbLabel,
              sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
              row: rowNum,
              target: `${targetName}.價格評估依據`,
              message: sourceCheck.reason ?? '禁止使用外送或推估價格來源',
            });
          } else if (
            !Number.isInteger(minNum) ||
            !Number.isInteger(maxNum) ||
            minNum <= 0 ||
            maxNum < minNum
          ) {
            errors.push({
              severity: 'error',
              code: 'INVALID_PRICE_RANGE',
              workbookLabel: wbLabel,
              sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
              row: rowNum,
              target: `${targetName}.消費區間`,
              message: `消費區間無效（下限=${minStr}、上限=${maxStr}），必須為正整數且上限 >= 下限`,
            });
          } else if (!sourceCheck.source) {
            errors.push({
              severity: 'error',
              code: 'MISSING_PRICE_SOURCE',
              workbookLabel: wbLabel,
              sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
              row: rowNum,
              target: `${targetName}.價格評估依據`,
              message:
                sourceCheck.reason ??
                '填寫店內消費區間時，必須同時於「價格評估依據」選擇合法的店內實價來源（例：實地拍攝店內菜單）',
            });
          } else {
            const nextRange = {
              min: minNum,
              max: maxNum,
              isEstimated: false,
              priceSource: sourceCheck.source,
              basis: resolvedEdits.get('資料來源或照片檔名')?.value ?? basisStr,
              updatedAt: effectiveDate,
              verificationStatus: webMenu ? ('web_verified' as const) : ('field_verified' as const),
            };
            diffs.push({
              category: 'price_change',
              targetId,
              targetName,
              field: 'pricing.typicalMealRange',
              oldValue: prod.pricing?.typicalMealRange ?? null,
              newValue: { min: minNum, max: maxNum, priceSource: sourceCheck.source },
              sourceWorkbook: wbLabel,
            });
            prod.typicalMealPrice = { min: minNum, max: maxNum, currency: 'TWD' };
            prod.pricing = {
              currency: 'TWD',
              minItemPrice: prod.pricing?.minItemPrice ?? null,
              typicalMealRange: nextRange,
              priceNote: prod.pricing?.priceNote ?? null,
            };
            priceChanges += 1;
            modifiedRestaurantIds.add(targetId);
          }
        }
      }

      // Natural-Language Opening Hours conversion
      const hoursEdit = resolvedEdits.get('營業時間');
      const closedEdit = resolvedEdits.get('公休日');
      if (hoursEdit || closedEdit) {
        const wbLabel = (hoursEdit ?? closedEdit)!.workbookLabel;
        const rowNum = (hoursEdit ?? closedEdit)!.rowNumber;
        const nextHoursRaw =
          hoursEdit?.kind === 'clear'
            ? ''
            : hoursEdit?.kind === 'value'
              ? hoursEdit.value
              : (baseline['營業時間'] ?? '');
        const nextClosedRaw =
          closedEdit?.kind === 'clear'
            ? null
            : closedEdit?.kind === 'value'
              ? closedEdit.value
              : baseline['公休日'] || null;

        const parsed = parseNaturalOpeningHours(nextHoursRaw, nextClosedRaw, effectiveDate);
        parsedHoursLog.push({ targetId, targetName, result: parsed });

        if (parsed.needsManualReview) {
          warnings.push({
            severity: 'warning',
            code: 'HOURS_NEEDS_MANUAL_REVIEW',
            workbookLabel: wbLabel,
            sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
            row: rowNum,
            target: `${targetName}.營業時間`,
            message: `營業時間「${nextHoursRaw}」未能完整解析，已保留原文並送入待審核清單：${parsed.reviewReasons.join('；')}`,
          });
          manualReviewItems.push({
            kind: 'unparseable_hours',
            target: targetName,
            workbookLabel: wbLabel,
            summary: parsed.reviewReasons.join('；'),
            rawInput: nextHoursRaw,
          });
          // Preserve raw summary text without guessing structured regular schedule!
          prod.hoursSummary = nextHoursRaw || null;
          if (parsed.openingHours?.seasonalNote && prod.openingHours) {
            prod.openingHours.seasonalNote = parsed.openingHours.seasonalNote;
          }
        } else if (parsed.openingHours) {
          diffs.push({
            category: 'hours_change',
            targetId,
            targetName,
            field: 'openingHours',
            oldValue: prod.hoursSummary ?? null,
            newValue: {
              summary: parsed.hoursSummary,
              isOvernight: parsed.isOvernight,
              kind: parsed.kind,
            },
            sourceWorkbook: wbLabel,
          });
          prod.hoursSummary = parsed.hoursSummary;
          prod.openingHours = parsed.openingHours;
          if (parsed.isOvernight) prod.servesLateNight = true;
          hoursChanges += 1;
          modifiedRestaurantIds.add(targetId);
        }
      }
    } else if (cand) {
      // Apply edits to Candidate Restaurant safely (NEVER auto-publishes into production!)
      const zoneEdit = resolvedEdits.get('生活圈');
      if (zoneEdit?.kind === 'value') {
        const z = zhZoneToEnum(zoneEdit.value);
        if (z) {
          diffs.push({
            category: 'candidate_update',
            targetId,
            targetName,
            field: 'confirmedZone',
            oldValue: cand.confirmedZone ?? cand.candidateZone,
            newValue: z,
            sourceWorkbook: zoneEdit.workbookLabel,
          });
          cand.confirmedZone = z;
          updatedCandidateIds.add(targetId);
        }
      }

      const addrEdit = resolvedEdits.get('地址');
      if (addrEdit) {
        const nextVal = addrEdit.kind === 'clear' ? null : addrEdit.value;
        cand.knownInfo = { ...(cand.knownInfo ?? {}), addressHint: nextVal };
        diffs.push({
          category: 'candidate_update',
          targetId,
          targetName,
          field: 'knownInfo.addressHint',
          oldValue: baseline['地址'] ?? '',
          newValue: nextVal,
          sourceWorkbook: addrEdit.workbookLabel,
        });
        updatedCandidateIds.add(targetId);
      }

      const phoneEdit = resolvedEdits.get('電話');
      if (phoneEdit) {
        const nextVal = phoneEdit.kind === 'clear' ? null : phoneEdit.value;
        cand.knownInfo = { ...(cand.knownInfo ?? {}), phone: nextVal };
        diffs.push({
          category: 'candidate_update',
          targetId,
          targetName,
          field: 'knownInfo.phone',
          oldValue: baseline['電話'] ?? '',
          newValue: nextVal,
          sourceWorkbook: phoneEdit.workbookLabel,
        });
        updatedCandidateIds.add(targetId);
      }

      const hoursEdit = resolvedEdits.get('營業時間');
      if (hoursEdit?.kind === 'value') {
        cand.knownInfo = { ...(cand.knownInfo ?? {}), hoursHint: hoursEdit.value };
        const parsed = parseNaturalOpeningHours(
          hoursEdit.value,
          resolvedEdits.get('公休日')?.value ?? null,
        );
        parsedHoursLog.push({ targetId, targetName, result: parsed });
        if (parsed.needsManualReview) {
          manualReviewItems.push({
            kind: 'unparseable_hours',
            target: targetName,
            workbookLabel: hoursEdit.workbookLabel,
            summary: parsed.reviewReasons.join('；'),
            rawInput: hoursEdit.value,
          });
        }
        diffs.push({
          category: 'hours_change',
          targetId,
          targetName,
          field: 'knownInfo.hoursHint',
          oldValue: baseline['營業時間'] ?? '',
          newValue: hoursEdit.value,
          sourceWorkbook: hoursEdit.workbookLabel,
        });
        hoursChanges += 1;
        updatedCandidateIds.add(targetId);
      }

      const dateEdit = resolvedEdits.get('調查日期');
      if (dateEdit?.kind === 'value') {
        if (!ISO_DATE_RE.test(dateEdit.value)) {
          errors.push({
            severity: 'error',
            code: 'INVALID_DATE',
            workbookLabel: dateEdit.workbookLabel,
            sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
            row: dateEdit.rowNumber,
            target: `${targetName}.調查日期`,
            message: `調查日期必須為 YYYY-MM-DD（收到：${dateEdit.value}）`,
          });
        } else {
          cand.verifiedAt = dateEdit.value;
          cand.reviewStatus = 'field_verified';
          updatedCandidateIds.add(targetId);
        }
      }

      const noteEdit = resolvedEdits.get('人工備註');
      if (noteEdit) {
        cand.reviewNotes = noteEdit.kind === 'clear' ? null : noteEdit.value;
        updatedCandidateIds.add(targetId);
      }

      const promoteEdit = resolvedEdits.get('是否申請正式收錄');
      if (promoteEdit?.kind === 'value' && promoteEdit.value.startsWith('是')) {
        cand.promoteRequest = '申請升格待PO審核';
        promotionRequests += 1;
        updatedCandidateIds.add(targetId);
        diffs.push({
          category: 'candidate_promote',
          targetId,
          targetName,
          field: 'promoteRequest',
          oldValue: baseline['是否申請正式收錄'] ?? '否',
          newValue: '申請升格待PO審核',
          sourceWorkbook: promoteEdit.workbookLabel,
        });
        warnings.push({
          severity: 'warning',
          code: 'CANDIDATE_PROMOTION_PENDING_PO',
          workbookLabel: promoteEdit.workbookLabel,
          sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
          row: promoteEdit.rowNumber,
          target: targetName,
          message: `候選餐廳「${targetName}」已提出升格正式收錄申請，依安全規範不自動公開，請產品負責人審查確認`,
        });
        manualReviewItems.push({
          kind: 'candidate_promotion',
          target: targetName,
          workbookLabel: promoteEdit.workbookLabel,
          summary: `候選餐廳「${targetName}」申請正式收錄（待 PO 審查核准）`,
        });
      }
    }
  }

  // 4. Process newly appended restaurants from bottom of `01_餐廳總表`
  let addedCandidates = 0;
  const knownNormalizedNames = new Map<string, string>();
  for (const r of mergedRestaurants) {
    knownNormalizedNames.set(normalizeStoreNameForDuplicateCheck(r.name), `正式:${r.name}`);
    if (r.displayName) {
      knownNormalizedNames.set(
        normalizeStoreNameForDuplicateCheck(r.displayName),
        `正式:${r.name}`,
      );
    }
    for (const a of r.aliases) {
      knownNormalizedNames.set(normalizeStoreNameForDuplicateCheck(a), `正式:${r.name}`);
    }
  }
  for (const c of mergedCandidatesFile.candidates) {
    knownNormalizedNames.set(normalizeStoreNameForDuplicateCheck(c.name), `候選:${c.name}`);
  }

  for (const sub of newStoreSubmissions) {
    const rawName = extractExcelCellText(sub.cells['餐廳名稱']);
    if (!rawName) continue;

    // Validate price source if user filled price on new store too!
    const rawPriceMin = extractExcelCellText(sub.cells['一般一餐消費下限']);
    const rawPriceMax = extractExcelCellText(sub.cells['一般一餐消費上限']);
    const rawPriceBasis = extractExcelCellText(sub.cells['價格評估依據']);
    if (rawPriceMin || rawPriceMax || rawPriceBasis) {
      const srcCheck = zhPriceSourceToEnum(rawPriceBasis);
      if (srcCheck.prohibited) {
        errors.push({
          severity: 'error',
          code: 'PROHIBITED_PRICE_SOURCE',
          workbookLabel: sub.workbookLabel,
          sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
          row: sub.rowNumber,
          target: `${rawName}.價格評估依據`,
          message: srcCheck.reason ?? '新增店家禁止使用外送或推估價格來源',
        });
        continue;
      }
    }

    const norm = normalizeStoreNameForDuplicateCheck(rawName);
    const existingMatch = knownNormalizedNames.get(norm);
    if (existingMatch) {
      warnings.push({
        severity: 'warning',
        code: 'POSSIBLE_DUPLICATE_STORE',
        workbookLabel: sub.workbookLabel,
        sheet: FIELDWORK_SHEET_NAMES.RESTAURANTS,
        row: sub.rowNumber,
        target: rawName,
        message: `新增店家「${rawName}」疑似與既有資料「${existingMatch}」重複，未自動合併，請人工確認`,
      });
      manualReviewItems.push({
        kind: 'duplicate_suspect',
        target: rawName,
        workbookLabel: sub.workbookLabel,
        summary: `新增店家「${rawName}」與「${existingMatch}」名稱高度相似，請確認是否為同一家店`,
      });
      continue;
    }

    const zoneEnum = zhZoneToEnum(extractExcelCellText(sub.cells['生活圈'])) ?? 'unclassified';
    const assignedId = generateCandidateId(rawName, zoneEnum);
    const promoteText = extractExcelCellText(sub.cells['是否申請正式收錄']);
    const wantsPromote = promoteText.startsWith('是');
    const newEntry: CandidateRestaurantEntry = {
      candidateId: assignedId,
      name: rawName,
      candidateZone: zoneEnum,
      status: 'pending_coordinates',
      knownInfo: {
        addressHint: extractExcelCellText(sub.cells['地址']) || '待實地確認地址',
        phone: extractExcelCellText(sub.cells['電話']) || null,
        hoursHint: extractExcelCellText(sub.cells['營業時間']) || null,
        orderingUrl: extractExcelCellText(sub.cells['官方社群或網站']) || null,
        sourceHint:
          extractExcelCellText(sub.cells['資料來源或照片檔名']) ||
          `由人工資料蒐集版（${sub.workbookLabel}）新增`,
      },
      coordinates: null,
      verifiedAt: extractExcelCellText(sub.cells['調查日期']) || null,
      reviewStatus: 'pending_review',
      promoteRequest: wantsPromote ? '申請升格待PO審核' : 'N',
      reviewNotes: extractExcelCellText(sub.cells['人工備註']) || null,
      reasonNotPublished:
        '由人工資料蒐集版新增，尚缺正式座標與產品負責人審查核准（不自動公開，亦不捏造座標）。',
    };

    mergedCandidatesFile.candidates.push(newEntry);
    candById.set(assignedId, newEntry);
    knownNormalizedNames.set(norm, `候選:${rawName}`);
    addedCandidates += 1;

    diffs.push({
      category: 'candidate_add',
      targetId: assignedId,
      targetName: rawName,
      field: 'candidate',
      oldValue: null,
      newValue: { name: rawName, zone: zoneEnum, promoteRequest: newEntry.promoteRequest },
      sourceWorkbook: sub.workbookLabel,
    });
    if (wantsPromote) {
      promotionRequests += 1;
      manualReviewItems.push({
        kind: 'candidate_promotion',
        target: rawName,
        workbookLabel: sub.workbookLabel,
        summary: `新增店家「${rawName}」已勾選申請正式收錄（待實地定位與 PO 審核）`,
      });
    }
  }

  // Build lookup map of store name -> stableId (including newly added candidates from Step 4!)
  const storeNameLookupForFeatures = new Map<string, string[]>();
  const registerFeatureLookupName = (raw: string, id: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const arr = storeNameLookupForFeatures.get(trimmed) ?? [];
    if (!arr.includes(id)) arr.push(id);
    storeNameLookupForFeatures.set(trimmed, arr);
  };
  for (const r of mergedRestaurants) {
    registerFeatureLookupName(r.name, r.id);
    if (r.displayName) registerFeatureLookupName(r.displayName, r.id);
  }
  for (const c of mergedCandidatesFile.candidates) {
    if (c.candidateId) registerFeatureLookupName(c.name, c.candidateId);
  }

  // 5. Process Sheet 2 (02_餐廳特色 — supports v1.2.0 official 11 parents + 15 approved subcategories + 10 core features AND legacy v1.1.0/v1.0.0!)
  const tagEditsByTarget = new Map<string, Map<string, FieldEdit[]>>();
  const cuisineEditsByTarget = new Map<string, FieldEdit[]>();
  const cuisineSubcatEditsByTarget = new Map<string, FieldEdit[]>();
  const cuisineConfirmStatusEditsByTarget = new Map<string, FieldEdit[]>();
  const vacationBasisByTarget = new Map<string, { workbookLabel: string; value: string }>();
  const tagNoteByTarget = new Map<string, { workbookLabel: string; value: string }>();

  // Pre-build accepted header lookup for every official tag (v1.2.0/v1.1.0 core header + legacy v1.0.0 header)
  const tagHeadersByKey = new Map<string, string[]>();
  for (const tag of TAG_DICTIONARY_METADATA) {
    const key = `${tag.category}:${tag.tagId}`;
    const headers = [getTagHeaderName(tag.category, tag.label)];
    if (CORE_NON_CUISINE_TAGS.some((c) => c.category === tag.category && c.tagId === tag.tagId)) {
      const coreHeader = getCoreFeatureHeaderLabel(tag);
      if (!headers.includes(coreHeader)) headers.unshift(coreHeader);
    }
    tagHeadersByKey.set(key, headers);
  }

  for (const wbItem of input.workbooks) {
    const ws2 = wbItem.workbook.getWorksheet(FIELDWORK_SHEET_NAMES.FEATURES);
    const rows = readFieldworkRows(ws2);
    for (const row of rows) {
      const explicitStableId = extractExcelCellText(row.cells['系統識別碼']);
      const rowName = extractExcelCellText(row.cells['餐廳名稱']);
      let resolvedId = explicitStableId;

      // Support newly added stores (or name-matched rows) in the SAME workbook!
      if (!resolvedId && rowName) {
        const matched = storeNameLookupForFeatures.get(rowName) ?? [];
        if (matched.length === 1) {
          resolvedId = matched[0]!;
        } else if (matched.length === 0) {
          warnings.push({
            severity: 'warning',
            code: 'FEATURE_RESTAURANT_NOT_FOUND',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.FEATURES,
            row: row.rowNumber,
            target: rowName,
            message: `02_餐廳特色中的「${rowName}」在 01_餐廳總表找不到對應店家，請先確認店名一致`,
          });
          continue;
        } else {
          warnings.push({
            severity: 'warning',
            code: 'FEATURE_AMBIGUOUS_RESTAURANT',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.FEATURES,
            row: row.rowNumber,
            target: rowName,
            message: `02_餐廳特色中的「${rowName}」對應多筆紀錄，請人工確認歸屬`,
          });
          continue;
        }
      }
      if (!resolvedId) continue;

      const prod = mergedById.get(resolvedId);
      const cand = candById.get(resolvedId);
      if (!prod && !cand) continue;

      // Capture optional vacation basis note & general tag note
      const vacBasis = extractExcelCellText(row.cells['寒暑假營業查證期別與依據']);
      if (vacBasis) {
        vacationBasisByTarget.set(resolvedId, { workbookLabel: wbItem.label, value: vacBasis });
      }
      const tagNote = extractExcelCellText(row.cells['標籤備註']);
      if (tagNote) {
        tagNoteByTarget.set(resolvedId, { workbookLabel: wbItem.label, value: tagNote });
      }

      // Multi-value confirmed cuisine parents (`人工確認料理大類（可多選）`)
      const cuisineParentsAct = parseFieldworkCellAction(row.cells['人工確認料理大類（可多選）']);
      if (prod && cuisineParentsAct.kind !== 'blank') {
        const baselineCuisineStr = formatOfficialCuisinesZh(
          (prod.tags?.cuisines ?? []) as CuisineTagId[],
        );
        if (cuisineParentsAct.kind === 'value' && cuisineParentsAct.value !== baselineCuisineStr) {
          const list = cuisineEditsByTarget.get(resolvedId) ?? [];
          list.push({
            workbookLabel: wbItem.label,
            rowNumber: row.rowNumber,
            kind: 'value',
            value: cuisineParentsAct.value,
          });
          cuisineEditsByTarget.set(resolvedId, list);
        } else if (cuisineParentsAct.kind === 'clear' && baselineCuisineStr !== '') {
          const list = cuisineEditsByTarget.get(resolvedId) ?? [];
          list.push({
            workbookLabel: wbItem.label,
            rowNumber: row.rowNumber,
            kind: 'clear',
            value: '[CLEAR]',
          });
          cuisineEditsByTarget.set(resolvedId, list);
        }
      }

      // v1.2.0 PO-approved cuisine subcategories (`人工確認細分類（選填，可多選）` + legacy v1.1.0 header)
      const subcatCellVal =
        '人工確認細分類（選填，可多選）' in row.cells
          ? row.cells['人工確認細分類（選填，可多選）']
          : row.cells['人工確認細分類（選填／提案）'];
      const subcatAct = parseFieldworkCellAction(subcatCellVal);
      if (prod && subcatAct.kind !== 'blank') {
        const baselineSubcatStr = formatOfficialSubcategoriesZh(
          (prod.tags?.cuisineSubcategories ?? []) as CuisineSubcategoryId[],
        );
        if (subcatAct.kind === 'value' && subcatAct.value !== baselineSubcatStr) {
          const list = cuisineSubcatEditsByTarget.get(resolvedId) ?? [];
          list.push({
            workbookLabel: wbItem.label,
            rowNumber: row.rowNumber,
            kind: 'value',
            value: subcatAct.value,
          });
          cuisineSubcatEditsByTarget.set(resolvedId, list);
        } else if (subcatAct.kind === 'clear' && baselineSubcatStr !== '') {
          const list = cuisineSubcatEditsByTarget.get(resolvedId) ?? [];
          list.push({
            workbookLabel: wbItem.label,
            rowNumber: row.rowNumber,
            kind: 'clear',
            value: '[CLEAR]',
          });
          cuisineSubcatEditsByTarget.set(resolvedId, list);
        }
      }

      // Explicit human confirmation of cuisine classification (`料理分類確認狀態 === '已人工確認'`)
      const confirmStatusVal = extractExcelCellText(row.cells['料理分類確認狀態']);
      if (prod && confirmStatusVal === '已人工確認') {
        const alreadyFieldVerified =
          prod.provenance.verificationStatus === 'field_verified' ||
          Object.entries(prod.tags?.tagMeta ?? {}).some(
            ([k, m]) =>
              (k.startsWith('cuisine:') || k.startsWith('cuisine_subcategory:')) &&
              m.verificationStatus === 'field_verified',
          );
        if (!alreadyFieldVerified) {
          const list = cuisineConfirmStatusEditsByTarget.get(resolvedId) ?? [];
          list.push({
            workbookLabel: wbItem.label,
            rowNumber: row.rowNumber,
            kind: 'value',
            value: confirmStatusVal,
          });
          cuisineConfirmStatusEditsByTarget.set(resolvedId, list);
        }
      }

      // If this row belongs to a candidate (existing OR newly added in Step 4!), capture draft fieldwork tags!
      if (cand) {
        const draftCuisines =
          cuisineParentsAct.kind === 'value'
            ? cuisineParentsAct.value
                .split(/[、,，|｜\n]/)
                .map((s) => s.trim())
                .filter(Boolean)
            : [];
        let draftSubcats: string[] = [];
        if (subcatAct.kind === 'value') {
          const parsedSub = parseZhCuisineSubcategories(subcatAct.value);
          if (parsedSub.deferredTokens.length > 0) {
            errors.push({
              severity: 'error',
              code: 'DEFERRED_SUBCATEGORY_PROHIBITED',
              workbookLabel: wbItem.label,
              sheet: FIELDWORK_SHEET_NAMES.FEATURES,
              row: row.rowNumber,
              target: `${cand.name}.人工確認細分類（選填，可多選）`,
              message: `「${parsedSub.deferredTokens.join('、')}」細分類目前為 PO 暫緩項目，尚未核准啟用，禁止直接套用至餐廳（候選店請先標註所屬大類「飯類」即可）`,
            });
          } else if (parsedSub.unknownTokens.length > 0) {
            errors.push({
              severity: 'error',
              code: 'INVALID_CUISINE_SUBCATEGORY',
              workbookLabel: wbItem.label,
              sheet: FIELDWORK_SHEET_NAMES.FEATURES,
              row: row.rowNumber,
              target: `${cand.name}.人工確認細分類（選填，可多選）`,
              message: `無法辨識料理細分類「${parsedSub.unknownTokens.join('、')}」，僅允許填寫 15 個 PO 核准細分類`,
            });
          } else {
            draftSubcats = formatOfficialSubcategoriesZh(parsedSub.ids).split('、').filter(Boolean);
          }
        }
        const draftFeatures: string[] = [];

        for (const tag of CORE_NON_CUISINE_TAGS) {
          const key = `${tag.category}:${tag.tagId}`;
          const headers = tagHeadersByKey.get(key) ?? [];
          let rawText = '';
          for (const h of headers) {
            if (h in row.cells) {
              rawText = extractExcelCellText(row.cells[h]);
              if (rawText) break;
            }
          }
          if (!rawText) continue;
          if (!['有', '無', '待確認', '不適用'].includes(rawText)) {
            errors.push({
              severity: 'error',
              code: 'INVALID_TAG_MATRIX_VALUE',
              workbookLabel: wbItem.label,
              sheet: FIELDWORK_SHEET_NAMES.FEATURES,
              row: row.rowNumber,
              target: `${cand.name}.${headers[0] ?? key}`,
              message: `標籤矩陣僅允許「有 / 無 / 待確認 / 不適用」（收到：${rawText}）`,
            });
            continue;
          }
          if (rawText === '有') {
            draftFeatures.push(key);
            if (key === 'feature:open_during_vacations' && !vacBasis && !tagNote) {
              warnings.push({
                severity: 'warning',
                code: 'VACATION_PERIOD_NOTE_RECOMMENDED',
                workbookLabel: wbItem.label,
                sheet: FIELDWORK_SHEET_NAMES.FEATURES,
                row: row.rowNumber,
                target: `${cand.name}.寒暑假營業`,
                message: `「${cand.name}」標註寒暑假營業，請於「寒暑假營業查證期別與依據」補填年度與寒／暑假期間依據`,
              });
            }
          }
        }

        const hasAnyDraft =
          draftCuisines.length > 0 ||
          draftSubcats.length > 0 ||
          draftFeatures.length > 0 ||
          Boolean(vacBasis) ||
          Boolean(tagNote);

        if (hasAnyDraft) {
          const prevDraft = cand.fieldworkDraftTags ?? {};
          const nextDraft = {
            cuisines: draftCuisines.length > 0 ? draftCuisines : (prevDraft.cuisines ?? []),
            subcategories: draftSubcats.length > 0 ? draftSubcats : (prevDraft.subcategories ?? []),
            features: Array.from(new Set([...(prevDraft.features ?? []), ...draftFeatures])),
            vacationNote: vacBasis || prevDraft.vacationNote || null,
            note: tagNote || prevDraft.note || null,
          };
          if (JSON.stringify(prevDraft) !== JSON.stringify(nextDraft)) {
            cand.fieldworkDraftTags = nextDraft;
            updatedCandidateIds.add(resolvedId);
            diffs.push({
              category: 'candidate_update',
              targetId: resolvedId,
              targetName: cand.name,
              field: 'fieldworkDraftTags',
              oldValue: prevDraft,
              newValue: nextDraft,
              sourceWorkbook: wbItem.label,
            });
          }
        }
        continue;
      }

      if (!prod) continue;

      // Production restaurant: collect edits for any present tag column (supports v1.1.0 10 core cols AND legacy v1.0.0 27 cols; omitted legacy cols are NEVER touched!)
      for (const tag of TAG_DICTIONARY_METADATA) {
        const key = `${tag.category}:${tag.tagId}`;
        const headers = tagHeadersByKey.get(key) ?? [];
        let matchedHeader: string | null = null;
        let rawText = '';
        for (const h of headers) {
          if (h in row.cells) {
            matchedHeader = h;
            rawText = extractExcelCellText(row.cells[h]);
            break;
          }
        }
        if (!matchedHeader || !rawText) continue; // Missing column or blank cell = strictly NO-OP (preserves legacy tags!)

        const hadTag = restaurantHasTag(prod, tag.category, tag.tagId);
        const baselineVal = hadTag ? '有' : '';
        if (rawText === baselineVal) continue;

        if (!['有', '無', '待確認', '不適用'].includes(rawText)) {
          errors.push({
            severity: 'error',
            code: 'INVALID_TAG_MATRIX_VALUE',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.FEATURES,
            row: row.rowNumber,
            target: `${prod.name}.${matchedHeader}`,
            message: `標籤矩陣僅允許「有 / 無 / 待確認 / 不適用」（收到：${rawText}）`,
          });
          continue;
        }

        let tMap = tagEditsByTarget.get(resolvedId);
        if (!tMap) {
          tMap = new Map();
          tagEditsByTarget.set(resolvedId, tMap);
        }
        const arr = tMap.get(key) ?? [];
        arr.push({
          workbookLabel: wbItem.label,
          rowNumber: row.rowNumber,
          kind: 'value',
          value: rawText,
        });
        tMap.set(key, arr);
      }
    }
  }

  let tagChanges = 0;

  // Apply multi-value confirmed cuisine parent edits (with 3-way conflict check)
  for (const [stableId, edits] of cuisineEditsByTarget.entries()) {
    const prod = mergedById.get(stableId);
    if (!prod) continue;
    const uniqueVals = new Set(edits.map((e) => `${e.kind}:${e.value}`));
    if (uniqueVals.size > 1) {
      conflicts.push({
        targetId: stableId,
        targetName: prod.name,
        sheet: FIELDWORK_SHEET_NAMES.FEATURES,
        field: '人工確認料理大類（可多選）',
        baselineValue: formatOfficialCuisinesZh((prod.tags?.cuisines ?? []) as CuisineTagId[]),
        entries: edits.map((e) => ({ workbookLabel: e.workbookLabel, value: e.value })),
        reason: `多份工作簿對「${prod.name}」之料理大類填寫不一致，已停止自動合併`,
      });
      errors.push({
        severity: 'error',
        code: 'MULTI_WORKBOOK_CONFLICT',
        workbookLabel: edits.map((e) => e.workbookLabel).join(' vs. '),
        sheet: FIELDWORK_SHEET_NAMES.FEATURES,
        row: edits[0]!.rowNumber,
        target: `${prod.name}.人工確認料理大類（可多選）`,
        message: `多份工作簿對「${prod.name}」之料理大類修改衝突，已停止自動合併`,
      });
      continue;
    }

    const edit = edits[0]!;
    if (!prod.tags) prod.tags = { cuisines: [], flavors: [], occasions: [] };
    if (edit.kind === 'clear') {
      diffs.push({
        category: 'tag_remove',
        targetId: stableId,
        targetName: prod.name,
        field: 'tags.cuisines',
        oldValue: [...prod.tags.cuisines],
        newValue: [],
        sourceWorkbook: edit.workbookLabel,
      });
      prod.tags.cuisines = [];
      prod.cuisineTypes = [];
      tagChanges += 1;
      modifiedRestaurantIds.add(stableId);
    } else {
      const parsed = parseZhCuisineParents(edit.value);
      if (parsed.unknownTokens.length > 0) {
        errors.push({
          severity: 'error',
          code: 'INVALID_CUISINE_PARENT',
          workbookLabel: edit.workbookLabel,
          sheet: FIELDWORK_SHEET_NAMES.FEATURES,
          row: edit.rowNumber,
          target: `${prod.name}.人工確認料理大類（可多選）`,
          message: `無法辨識料理大類「${parsed.unknownTokens.join('、')}」，請使用正式中文料理大類（例：飯類、麵類、早餐／早午餐、鍋物、台式小吃、炸物、異國料理、飲料、咖啡廳、甜點、健康餐／輕食）`,
        });
        continue;
      }
      for (const note of parsed.notes) {
        warnings.push({
          severity: 'warning',
          code: 'CUISINE_COMPOSITE_PARENT_NOTE',
          workbookLabel: edit.workbookLabel,
          sheet: FIELDWORK_SHEET_NAMES.FEATURES,
          row: edit.rowNumber,
          target: `${prod.name}.人工確認料理大類（可多選）`,
          message: note,
        });
      }
      if (JSON.stringify(prod.tags.cuisines) !== JSON.stringify(parsed.ids)) {
        diffs.push({
          category: 'tag_add',
          targetId: stableId,
          targetName: prod.name,
          field: 'tags.cuisines',
          oldValue: [...prod.tags.cuisines],
          newValue: [...parsed.ids],
          sourceWorkbook: edit.workbookLabel,
        });
        prod.tags.cuisines = parsed.ids;
        prod.cuisineTypes = [...parsed.ids];
        if (!prod.tags.tagMeta) prod.tags.tagMeta = {};
        for (const cId of parsed.ids) {
          prod.tags.tagMeta[`cuisine:${cId}`] = {
            source: `人工料理分類確認（${edit.workbookLabel}）`,
            verificationStatus: 'field_verified',
            lastVerifiedAt: prod.provenance.lastVerifiedAt ?? null,
            note: tagNoteByTarget.get(stableId)?.value ?? null,
          };
        }
        tagChanges += 1;
        modifiedRestaurantIds.add(stableId);
      }
    }
  }

  // Apply v1.2.0 PO-approved cuisine subcategory edits (with 3-way conflict check & deferred blocker!)
  for (const [stableId, edits] of cuisineSubcatEditsByTarget.entries()) {
    const prod = mergedById.get(stableId);
    if (!prod) continue;
    const uniqueVals = new Set(edits.map((e) => `${e.kind}:${e.value}`));
    if (uniqueVals.size > 1) {
      conflicts.push({
        targetId: stableId,
        targetName: prod.name,
        sheet: FIELDWORK_SHEET_NAMES.FEATURES,
        field: '人工確認細分類（選填，可多選）',
        baselineValue: formatOfficialSubcategoriesZh(
          (prod.tags?.cuisineSubcategories ?? []) as CuisineSubcategoryId[],
        ),
        entries: edits.map((e) => ({ workbookLabel: e.workbookLabel, value: e.value })),
        reason: `多份工作簿對「${prod.name}」之料理細分類填寫不一致，已停止自動合併`,
      });
      errors.push({
        severity: 'error',
        code: 'MULTI_WORKBOOK_CONFLICT',
        workbookLabel: edits.map((e) => e.workbookLabel).join(' vs. '),
        sheet: FIELDWORK_SHEET_NAMES.FEATURES,
        row: edits[0]!.rowNumber,
        target: `${prod.name}.人工確認細分類（選填，可多選）`,
        message: `多份工作簿對「${prod.name}」之料理細分類修改衝突，已停止自動合併`,
      });
      continue;
    }

    const edit = edits[0]!;
    if (!prod.tags) prod.tags = { cuisines: [], flavors: [], occasions: [] };
    if (edit.kind === 'clear') {
      const prevSubs = [...(prod.tags.cuisineSubcategories ?? [])];
      if (prevSubs.length > 0) {
        diffs.push({
          category: 'tag_remove',
          targetId: stableId,
          targetName: prod.name,
          field: 'tags.cuisineSubcategories',
          oldValue: prevSubs,
          newValue: [],
          sourceWorkbook: edit.workbookLabel,
        });
        prod.tags.cuisineSubcategories = [];
        tagChanges += 1;
        modifiedRestaurantIds.add(stableId);
      }
    } else {
      const parsed = parseZhCuisineSubcategories(edit.value);
      if (parsed.deferredTokens.length > 0) {
        errors.push({
          severity: 'error',
          code: 'DEFERRED_SUBCATEGORY_PROHIBITED',
          workbookLabel: edit.workbookLabel,
          sheet: FIELDWORK_SHEET_NAMES.FEATURES,
          row: edit.rowNumber,
          target: `${prod.name}.人工確認細分類（選填，可多選）`,
          message: `「${parsed.deferredTokens.join('、')}」細分類目前為 PO 暫緩項目，尚未核准啟用，禁止直接套用至餐廳（請僅標註大類「飯類」即可）`,
        });
        continue;
      }
      if (parsed.unknownTokens.length > 0) {
        errors.push({
          severity: 'error',
          code: 'INVALID_CUISINE_SUBCATEGORY',
          workbookLabel: edit.workbookLabel,
          sheet: FIELDWORK_SHEET_NAMES.FEATURES,
          row: edit.rowNumber,
          target: `${prod.name}.人工確認細分類（選填，可多選）`,
          message: `無法辨識料理細分類「${parsed.unknownTokens.join('、')}」，僅允許 15 個 PO 核准細分類`,
        });
        continue;
      }

      if (!prod.tags.tagMeta) prod.tags.tagMeta = {};
      const nextSubcats: CuisineSubcategoryId[] = [];
      for (const subId of parsed.ids) {
        const parentCuisineId = getSubcategoryOfficialCuisineParent(subId);
        // Ensure parent cuisine ID (or exact reused `cafe`/`dessert` ID) is present in `tags.cuisines`!
        if (!prod.tags.cuisines.includes(parentCuisineId)) {
          prod.tags.cuisines.push(parentCuisineId);
        }
        if (!prod.cuisineTypes.includes(parentCuisineId)) {
          prod.cuisineTypes.push(parentCuisineId);
        }

        if (subId === 'cafe' || subId === 'dessert') {
          // Reuse exact existing ID in `tags.cuisines` without creating a duplicate ID!
          prod.tags.tagMeta[`cuisine:${subId}`] = {
            source: `人工料理細分類確認（${edit.workbookLabel}）`,
            verificationStatus: 'field_verified',
            lastVerifiedAt: prod.provenance.lastVerifiedAt ?? null,
            note: tagNoteByTarget.get(stableId)?.value ?? null,
          };
        } else {
          nextSubcats.push(subId);
          prod.tags.tagMeta[`cuisine_subcategory:${subId}`] = {
            source: `人工料理細分類確認（${edit.workbookLabel}）`,
            verificationStatus: 'field_verified',
            lastVerifiedAt: prod.provenance.lastVerifiedAt ?? null,
            note: tagNoteByTarget.get(stableId)?.value ?? null,
          };
        }
      }

      const prevSubs = prod.tags.cuisineSubcategories ?? [];
      if (JSON.stringify(prevSubs) !== JSON.stringify(nextSubcats)) {
        diffs.push({
          category: 'tag_add',
          targetId: stableId,
          targetName: prod.name,
          field: 'tags.cuisineSubcategories',
          oldValue: [...prevSubs],
          newValue: [...nextSubcats],
          sourceWorkbook: edit.workbookLabel,
        });
        prod.tags.cuisineSubcategories = nextSubcats;
        tagChanges += 1;
        modifiedRestaurantIds.add(stableId);
      } else if (parsed.ids.some((id) => id === 'cafe' || id === 'dessert')) {
        diffs.push({
          category: 'tag_add',
          targetId: stableId,
          targetName: prod.name,
          field: 'tags.cuisines',
          oldValue: [...prod.tags.cuisines],
          newValue: [...prod.tags.cuisines],
          sourceWorkbook: edit.workbookLabel,
        });
        tagChanges += 1;
        modifiedRestaurantIds.add(stableId);
      }
    }
  }

  // Record field_verified provenance when user explicitly upgrades `料理分類確認狀態` -> `已人工確認`
  for (const [stableId, edits] of cuisineConfirmStatusEditsByTarget.entries()) {
    const prod = mergedById.get(stableId);
    if (!prod || !prod.tags || prod.tags.cuisines.length === 0) continue;
    const edit = edits[0]!;
    if (!prod.tags.tagMeta) prod.tags.tagMeta = {};
    for (const cId of prod.tags.cuisines) {
      if (prod.tags.tagMeta[`cuisine:${cId}`]?.verificationStatus !== 'field_verified') {
        prod.tags.tagMeta[`cuisine:${cId}`] = {
          source: `人工實地確認料理分類（${edit.workbookLabel}）`,
          verificationStatus: 'field_verified',
          lastVerifiedAt: prod.provenance.lastVerifiedAt ?? null,
          note: tagNoteByTarget.get(stableId)?.value ?? null,
        };
      }
    }
    diffs.push({
      category: 'source_change',
      targetId: stableId,
      targetName: prod.name,
      field: 'tags.tagMeta.cuisine_verification',
      oldValue: '公開網路資料查證（待實地確認）',
      newValue: '已人工確認',
      sourceWorkbook: edit.workbookLabel,
    });
    modifiedRestaurantIds.add(stableId);
  }

  // Apply 4-state feature/occasion/flavor/legacy matrix edits
  for (const [stableId, tMap] of tagEditsByTarget.entries()) {
    const prod = mergedById.get(stableId);
    if (!prod) continue;

    for (const [tagKey, edits] of tMap.entries()) {
      const uniqueVals = new Set(edits.map((e) => e.value));
      if (uniqueVals.size > 1) {
        conflicts.push({
          targetId: stableId,
          targetName: prod.name,
          sheet: FIELDWORK_SHEET_NAMES.FEATURES,
          field: tagKey,
          baselineValue: '',
          entries: edits.map((e) => ({ workbookLabel: e.workbookLabel, value: e.value })),
          reason: `多份工作簿對「${prod.name}」標籤 ${tagKey} 標註結果衝突`,
        });
        errors.push({
          severity: 'error',
          code: 'MULTI_WORKBOOK_CONFLICT',
          workbookLabel: edits.map((e) => e.workbookLabel).join(' vs. '),
          sheet: FIELDWORK_SHEET_NAMES.FEATURES,
          row: edits[0]!.rowNumber,
          target: `${prod.name}.${tagKey}`,
          message: `多份工作簿對「${prod.name}」標籤 ${tagKey} 標註不一致，已停止自動合併`,
        });
        continue;
      }

      const edit = edits[0]!;
      const [cat, tagId] = tagKey.split(':') as [ControlledTagCategory, string];
      const hadTag = restaurantHasTag(prod, cat, tagId);
      const existingMeta: TagProvenance | undefined = prod.tags?.tagMeta?.[tagKey];
      const wasFieldVerified = existingMeta?.verificationStatus === 'field_verified';

      if (!prod.tags) {
        prod.tags = { cuisines: [], flavors: [], occasions: [], tagMeta: {} };
      }
      if (!prod.tags.tagMeta) prod.tags.tagMeta = {};

      if (edit.value === '有' && !hadTag) {
        if (cat === 'cuisine') {
          prod.tags.cuisines.push(tagId as never);
          if (!prod.cuisineTypes.includes(tagId)) prod.cuisineTypes.push(tagId);
        } else if (cat === 'flavor') {
          prod.tags.flavors.push(tagId as never);
        } else if (cat === 'occasion') {
          prod.tags.occasions.push(tagId as never);
        } else {
          if (!prod.tags.features) prod.tags.features = [];
          prod.tags.features.push(tagId as FeatureTagId);
        }

        const vacNote =
          tagKey === 'feature:open_during_vacations'
            ? (vacationBasisByTarget.get(stableId)?.value ?? null)
            : null;
        const generalNote = tagNoteByTarget.get(stableId)?.value ?? null;

        if (tagKey === 'feature:open_during_vacations' && !vacNote && !generalNote) {
          warnings.push({
            severity: 'warning',
            code: 'VACATION_PERIOD_NOTE_RECOMMENDED',
            workbookLabel: edit.workbookLabel,
            sheet: FIELDWORK_SHEET_NAMES.FEATURES,
            row: edit.rowNumber,
            target: `${prod.name}.寒暑假營業`,
            message: `「${prod.name}」標註寒暑假營業，請於「寒暑假營業查證期別與依據」補填對應年度與寒／暑假期間來源（不可永久假設照常營業）`,
          });
        }

        prod.tags.tagMeta[tagKey] = {
          source: `人工特色確認（${edit.workbookLabel}）`,
          verificationStatus: 'field_verified',
          lastVerifiedAt: prod.provenance.lastVerifiedAt ?? null,
          note: vacNote ?? generalNote ?? null,
        };
        diffs.push({
          category: 'tag_add',
          targetId: stableId,
          targetName: prod.name,
          field: getTagMatrixColKey(cat, tagId),
          oldValue: '',
          newValue: '有',
          sourceWorkbook: edit.workbookLabel,
        });
        tagChanges += 1;
        modifiedRestaurantIds.add(stableId);
      } else if (edit.value === '無' && hadTag) {
        if (wasFieldVerified) {
          warnings.push({
            severity: 'warning',
            code: 'VERIFIED_TAG_DOWNGRADE_REVIEW',
            workbookLabel: edit.workbookLabel,
            sheet: FIELDWORK_SHEET_NAMES.FEATURES,
            row: edit.rowNumber,
            target: `${prod.name}.${tagKey}`,
            message: `「${prod.name}」原已實地查證之標籤 ${tagKey} 被改為「無」，已保留差異紀錄請人工覆核`,
          });
          manualReviewItems.push({
            kind: 'verified_tag_downgrade',
            target: `${prod.name}.${tagKey}`,
            workbookLabel: edit.workbookLabel,
            summary: `已查證標籤被改為「無」，請確認是否確定移除`,
          });
        }
        if (cat === 'cuisine') {
          prod.tags.cuisines = prod.tags.cuisines.filter((x) => x !== tagId);
          prod.cuisineTypes = prod.cuisineTypes.filter((x) => x !== tagId);
        } else if (cat === 'flavor') {
          prod.tags.flavors = prod.tags.flavors.filter((x) => x !== tagId);
        } else if (cat === 'occasion') {
          prod.tags.occasions = prod.tags.occasions.filter((x) => x !== tagId);
        } else if (prod.tags.features) {
          prod.tags.features = prod.tags.features.filter((x) => x !== tagId);
        }
        diffs.push({
          category: 'tag_remove',
          targetId: stableId,
          targetName: prod.name,
          field: getTagMatrixColKey(cat, tagId),
          oldValue: '有',
          newValue: '無',
          sourceWorkbook: edit.workbookLabel,
        });
        tagChanges += 1;
        modifiedRestaurantIds.add(stableId);
      } else if (edit.value === '待確認' && hadTag) {
        warnings.push({
          severity: 'warning',
          code: 'VERIFIED_TAG_PENDING_REVIEW',
          workbookLabel: edit.workbookLabel,
          sheet: FIELDWORK_SHEET_NAMES.FEATURES,
          row: edit.rowNumber,
          target: `${prod.name}.${tagKey}`,
          message: `「${prod.name}」既有標籤 ${tagKey} 被改標為「待確認」，已保留原標籤並列入人工審查`,
        });
        manualReviewItems.push({
          kind: 'verified_tag_downgrade',
          target: `${prod.name}.${tagKey}`,
          workbookLabel: edit.workbookLabel,
          summary: `既有標籤被改為「待確認」（保留原值，待人工覆核）`,
        });
      } else if (edit.value === '不適用') {
        prod.tags.tagMeta[tagKey] = {
          source: `人工特色確認（${edit.workbookLabel}）`,
          verificationStatus: 'field_verified',
          lastVerifiedAt: prod.provenance.lastVerifiedAt ?? null,
          note: '不適用',
        };
        diffs.push({
          category: 'tag_remove',
          targetId: stableId,
          targetName: prod.name,
          field: getTagMatrixColKey(cat, tagId),
          oldValue: hadTag ? '有' : '',
          newValue: '不適用',
          sourceWorkbook: edit.workbookLabel,
        });
        tagChanges += 1;
        modifiedRestaurantIds.add(stableId);
      }
    }
  }

  // 6. Process Sheet 3 (03_標籤管理 — New Proposals, Previously Rejected Guardrail, PO Decisions & Deprecation Safety)
  let tagProposals = 0;
  for (const wbItem of input.workbooks) {
    const ws3 = wbItem.workbook.getWorksheet(FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT);
    const rows = readFieldworkRows(ws3);
    for (const row of rows) {
      const label = extractExcelCellText(row.cells['標籤中文名稱']);
      const tagKey = extractExcelCellText(row.cells['系統標籤代碼']);
      const action = extractExcelCellText(row.cells['人工操作']);
      const group = extractExcelCellText(row.cells['分類']);
      const poDecision = extractExcelCellText(row.cells['PO審核決定']);
      if (!label) continue;
      if (tagKey.startsWith('dynamic:') || tagKey.startsWith('archived:')) continue;

      // Deferred cuisine subcategories (e.g. 便當) MUST NOT be directly activated via Excel!
      if (tagKey.startsWith('deferred-cuisine:')) {
        if (poDecision && poDecision !== '暫緩保留提案' && poDecision !== '待審核') {
          errors.push({
            severity: 'error',
            code: 'DEFERRED_SUBCATEGORY_PROHIBITED',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT,
            row: row.rowNumber,
            target: `${label} (${tagKey})`,
            message: `暫緩細分類「${label}」尚未獲正式啟用授權，禁止直接變更為「${poDecision}」並啟用`,
          });
        }
        continue;
      }

      // PO recorded a decision on a pending cuisine subcategory proposal (`prop-cuisine:*`)
      if (tagKey.startsWith('prop-cuisine:') && poDecision && poDecision !== '待審核') {
        tagProposals += 1;
        diffs.push({
          category: 'tag_proposal',
          targetId: tagKey,
          targetName: label,
          field: '03_標籤管理.PO審核決定',
          oldValue: '待審核',
          newValue: poDecision,
          sourceWorkbook: wbItem.label,
        });
        manualReviewItems.push({
          kind: 'po_tag_decision',
          target: `${label} (${tagKey})`,
          workbookLabel: wbItem.label,
          summary: `PO 對料理細分類提案「${label}」標記決定為「${poDecision}」，請工程端同步更新正式字典`,
        });
        continue;
      }

      // New user-submitted tag proposal (no pre-populated tagKey)
      if (!tagKey && (action === '新增提案' || action === '')) {
        const conflict = checkTagSemanticConflict(label);
        if (conflict.kind === 'dynamic_blocked') {
          errors.push({
            severity: 'error',
            code: 'DYNAMIC_TAG_PROHIBITED',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT,
            row: row.rowNumber,
            target: label,
            message: `「${label}」屬於系統動態屬性（由時間／價格／距離即時計算），禁止新增為靜態人工標籤`,
          });
          continue;
        }
        if (conflict.kind === 'deferred_subcategory') {
          errors.push({
            severity: 'error',
            code: 'DEFERRED_SUBCATEGORY_PROHIBITED',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT,
            row: row.rowNumber,
            target: label,
            message: `「${label}」為 PO 決定暫緩啟用之料理細分類（${conflict.matchedRef}），不可直接提案啟用`,
          });
          continue;
        }
        if (conflict.kind === 'previously_rejected') {
          warnings.push({
            severity: 'warning',
            code: 'TAG_PROPOSAL_PREVIOUSLY_REJECTED',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT,
            row: row.rowNumber,
            target: label,
            message: `提案標籤「${label}」先前已被 PO 駁回（${conflict.matchedRef}），不自動啟用，請於備註說明新理由再請 PO 複審`,
          });
        } else if (conflict.kind === 'official_exact' || conflict.kind === 'official_synonym') {
          warnings.push({
            severity: 'warning',
            code: 'TAG_PROPOSAL_OVERLAP',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT,
            row: row.rowNumber,
            target: label,
            message: `提案標籤「${label}」與既有正式標籤 ${conflict.matchedRef} 重疊，請評估是否沿用既有標籤`,
          });
        }
        tagProposals += 1;
        diffs.push({
          category: 'tag_proposal',
          targetId: `proposal:${label}`,
          targetName: label,
          field: '03_標籤管理',
          oldValue: null,
          newValue: { label, group, action: '新增提案', status: '待PO審核提案' },
          sourceWorkbook: wbItem.label,
        });
        manualReviewItems.push({
          kind: 'tag_proposal',
          target: label,
          workbookLabel: wbItem.label,
          summary: `新增學生標籤提案「${label}」（分類：${group || '未選'}），待產品負責人審核`,
        });
      } else if (tagKey && !tagKey.startsWith('prop-') && action === '停用提案') {
        const [cat, tid] = tagKey.split(':') as [ControlledTagCategory, string];
        const affectedCount = mergedRestaurants.filter((r) => restaurantHasTag(r, cat, tid)).length;
        warnings.push({
          severity: 'warning',
          code: 'TAG_DEPRECATION_PROPOSED',
          workbookLabel: wbItem.label,
          sheet: FIELDWORK_SHEET_NAMES.TAG_MANAGEMENT,
          row: row.rowNumber,
          target: `${label} (${tagKey})`,
          message: `收到正式標籤「${label}」之停用提案（目前影響 ${affectedCount} 家正式餐廳），不會自動刪除，待 PO 審查`,
        });
        manualReviewItems.push({
          kind: 'tag_proposal',
          target: `${label} (${tagKey})`,
          workbookLabel: wbItem.label,
          summary: `正式標籤停用提案，影響 ${affectedCount} 家正式餐廳（待 PO 審查）`,
        });
        tagProposals += 1;
      }
    }
  }

  // 7. Process Sheet 4 (04_菜單與照片 — Photo Registry, License Guardrail & Optional Dish Intake)
  const seenPhotoFilenames = new Set<string>();
  const storeNameToIds = new Map<string, string[]>();
  for (const r of mergedRestaurants) {
    const list = storeNameToIds.get(r.name) ?? [];
    list.push(r.id);
    storeNameToIds.set(r.name, list);
    if (r.displayName && r.displayName !== r.name) {
      const dList = storeNameToIds.get(r.displayName) ?? [];
      dList.push(r.id);
      storeNameToIds.set(r.displayName, dList);
    }
  }
  for (const c of mergedCandidatesFile.candidates) {
    const list = storeNameToIds.get(c.name) ?? [];
    list.push(c.candidateId!);
    storeNameToIds.set(c.name, list);
  }

  for (const wbItem of input.workbooks) {
    const ws4 = wbItem.workbook.getWorksheet(FIELDWORK_SHEET_NAMES.MENU_PHOTOS);
    const rows = readFieldworkRows(ws4);
    for (const row of rows) {
      const rName = extractExcelCellText(row.cells['餐廳名稱']);
      const fileName = extractExcelCellText(row.cells['照片檔名']);
      const dishName = extractExcelCellText(row.cells['餐點名稱（選填）']);
      if (!rName && !fileName && !dishName) continue;

      const explicitId = extractExcelCellText(row.cells['系統識別碼']);
      const matchedIds = explicitId ? [explicitId] : (storeNameToIds.get(rName) ?? []);
      const resolvedId = matchedIds.length === 1 ? matchedIds[0]! : null;

      if (matchedIds.length === 0) {
        warnings.push({
          severity: 'warning',
          code: 'PHOTO_RESTAURANT_NOT_FOUND',
          workbookLabel: wbItem.label,
          sheet: FIELDWORK_SHEET_NAMES.MENU_PHOTOS,
          row: row.rowNumber,
          target: rName || fileName,
          message: `找不到對應餐廳「${rName}」，已列入人工歸檔確認清單`,
        });
        manualReviewItems.push({
          kind: 'photo_review',
          target: rName || fileName,
          workbookLabel: wbItem.label,
          summary: `照片「${fileName}」找不到對應餐廳「${rName}」`,
        });
      } else if (matchedIds.length > 1) {
        warnings.push({
          severity: 'warning',
          code: 'PHOTO_AMBIGUOUS_RESTAURANT',
          workbookLabel: wbItem.label,
          sheet: FIELDWORK_SHEET_NAMES.MENU_PHOTOS,
          row: row.rowNumber,
          target: rName,
          message: `餐廳名稱「${rName}」對應多筆紀錄（${matchedIds.join(', ')}），請人工確認照片歸屬`,
        });
        manualReviewItems.push({
          kind: 'photo_review',
          target: rName,
          workbookLabel: wbItem.label,
          summary: `同名餐廳照片「${fileName}」需人工確認歸屬`,
        });
      }

      const photoTypeZh = extractExcelCellText(row.cells['照片類型']);
      const licenseZh = extractExcelCellText(row.cells['授權狀態']);
      const licenseEnum = zhPhotoLicenseToEnum(licenseZh);
      const capturedAt = extractExcelCellText(row.cells['拍攝日期']) || null;
      const photoSource = extractExcelCellText(row.cells['照片來源']);
      const needsAiOcr = extractExcelCellText(row.cells['是否需要AI辨識菜單']) === '是';
      const ocrReviewStatus = extractExcelCellText(row.cells['辨識及人工審核狀態']) || '待辨識';

      // Existing photo rows are an inventory, not new upload requests.
      const owner = input.existingRestaurants.find((r) => r.id === explicitId);
      const existing =
        owner &&
        [...owner.photos, ...(owner.menu?.menuPhotos ?? [])].find((p) => p.url === fileName);
      if (
        existing &&
        owner?.name === rName &&
        !dishName &&
        !extractExcelCellText(row.cells['店內單品價格（選填）']) &&
        !extractExcelCellText(row.cells['規格或加購備註（選填）']) &&
        existing.type === zhPhotoTypeToEnum(photoTypeZh) &&
        existing.licenseStatus === licenseEnum &&
        (existing.capturedAt ?? null) === capturedAt &&
        existing.source === photoSource &&
        existing.alt === extractExcelCellText(row.cells['人工備註']) &&
        !needsAiOcr &&
        ocrReviewStatus === '不需辨識'
      )
        continue;

      if (fileName) {
        if (seenPhotoFilenames.has(fileName)) {
          warnings.push({
            severity: 'warning',
            code: 'DUPLICATE_PHOTO_FILENAME',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.MENU_PHOTOS,
            row: row.rowNumber,
            target: fileName,
            message: `重複的照片檔名「${fileName}」，請確認是否重複登記`,
          });
        }
        seenPhotoFilenames.add(fileName);

        if (
          !fileName.startsWith('https://') &&
          !fileName.startsWith('/') &&
          !FIELDWORK_PHOTO_FILENAME_RE.test(fileName)
        ) {
          warnings.push({
            severity: 'warning',
            code: 'PHOTO_FILENAME_FORMAT_HINT',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.MENU_PHOTOS,
            row: row.rowNumber,
            target: fileName,
            message: `照片檔名「${fileName}」未符合建議規範（餐廳名稱_照片類型_YYYYMMDD_01.jpg），歸檔前請人工核對`,
          });
        }

        if (licenseEnum === 'unauthorized') {
          warnings.push({
            severity: 'warning',
            code: 'UNAUTHORIZED_PHOTO_BLOCKED',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.MENU_PHOTOS,
            row: row.rowNumber,
            target: fileName,
            message: `照片「${fileName}」標記為未授權，嚴禁進入公開網站`,
          });
          manualReviewItems.push({
            kind: 'photo_review',
            target: fileName,
            workbookLabel: wbItem.label,
            summary: `未授權照片已阻斷公開`,
          });
        }

        if (ocrReviewStatus === '照片無法辨認') {
          manualReviewItems.push({
            kind: 'photo_review',
            target: fileName,
            workbookLabel: wbItem.label,
            summary: `菜單照片「${fileName}」標記無法辨認，需補拍`,
          });
        }

        photoQueue.push({
          restaurantName: rName,
          stableId: resolvedId,
          photoType: zhPhotoTypeToEnum(photoTypeZh) ?? 'other',
          fileName,
          capturedAt,
          photoSource,
          licenseStatus: licenseEnum ?? 'pending_review',
          needsAiOcr,
          ocrReviewStatus,
          workbookLabel: wbItem.label,
        });
        diffs.push({
          category: 'menu_photo_change',
          targetId: resolvedId ?? rName,
          targetName: rName,
          field: 'photo_registry',
          oldValue: null,
          newValue: { fileName, photoType: photoTypeZh, license: licenseZh, needsAiOcr },
          sourceWorkbook: wbItem.label,
        });
      }

      // Optional single in-store dish price entry
      const dishPriceRaw = extractExcelCellText(row.cells['店內單品價格（選填）']);
      if (dishName && resolvedId && mergedById.has(resolvedId)) {
        const prod = mergedById.get(resolvedId)!;
        // Web records need an explicit price source in the engineering workbook.
        if (
          licenseEnum !== 'self_captured' ||
          !capturedAt ||
          /轉載|網路|外送|平台/.test(photoSource)
        ) {
          warnings.push({
            severity: 'warning',
            code: 'DISH_SOURCE_REVIEW',
            workbookLabel: wbItem.label,
            sheet: FIELDWORK_SHEET_NAMES.MENU_PHOTOS,
            row: row.rowNumber,
            target: rName,
            message: '未能確認具日期的團隊實拍。請將已核對的網路品項連同價格來源填入工程版。',
          });
          manualReviewItems.push({
            kind: 'photo_review',
            target: rName,
            workbookLabel: wbItem.label,
            summary: dishName + ' 待核對品項與價格來源',
          });
          continue;
        }
        let dishPrice: number | null = null;
        if (dishPriceRaw) {
          const n = Number(dishPriceRaw);
          if (!Number.isInteger(n) || n <= 0) {
            errors.push({
              severity: 'error',
              code: 'INVALID_DISH_PRICE',
              workbookLabel: wbItem.label,
              sheet: FIELDWORK_SHEET_NAMES.MENU_PHOTOS,
              row: row.rowNumber,
              target: `${rName}.${dishName}`,
              message: `餐點單價必須為正整數元（收到：${dishPriceRaw}）`,
            });
            continue;
          }
          dishPrice = n;
        }
        const optText = extractExcelCellText(row.cells['規格或加購備註（選填）']);
        const parsedOptions = optText
          ? optText.includes('+')
            ? parseAddonOptions(optText).options
            : parseSpecOptions(optText).options
          : [];
        if (!prod.menu) {
          prod.menu = { items: [], menuPhotos: [], lastVerifiedAt: capturedAt, sourceNote: null };
        }
        prod.menu.items.push({
          id: `${prod.id}-fw-${prod.menu.items.length + 1}`,
          name: dishName,
          category: '現場補充品項',
          description: null,
          price: dishPrice,
          priceSource: dishPrice ? 'field_menu_photo' : null,
          options: parsedOptions,
          comboNote: null,
          photo: null,
          isSignature: false,
          isRecommended: false,
          recommendationReason: null,
          source: fileName ? `實拍菜單照片：${fileName}` : photoSource || '人工實地紀錄',
          verificationStatus: dishPrice ? 'field_verified' : 'unverified',
          reviewNote: extractExcelCellText(row.cells['人工備註']) || null,
          lastVerifiedAt: capturedAt,
        });
        diffs.push({
          category: 'menu_photo_change',
          targetId: resolvedId,
          targetName: prod.name,
          field: `menu.items.${dishName}`,
          oldValue: null,
          newValue: { dishName, price: dishPrice, fileName: fileName || null },
          sourceWorkbook: wbItem.label,
        });
        modifiedRestaurantIds.add(resolvedId);
      }
    }
  }

  // 8. Validate through the SINGLE existing Data Validator & Engineering Excel Importer Dry-run!
  const datasetValidation = validateRestaurantDataset({
    diningZonesRaw: input.diningZones,
    restaurantsRaw: mergedRestaurants,
  });
  for (const valErr of datasetValidation.errors) {
    errors.push({
      severity: 'error',
      code: valErr.code,
      workbookLabel: 'validator',
      sheet: 'data/restaurants.json',
      row: 0,
      target: valErr.target,
      message: valErr.message,
    });
  }

  let engineeringWorkbook: ExcelJS.Workbook | null = null;
  let engineeringDryRunPlan: ExcelImportPlan | null = null;

  if (errors.length === 0) {
    const builtEng = buildCcuEatsWorkbook({
      restaurants: mergedRestaurants,
      diningZones: input.diningZones,
      candidatesFile: mergedCandidatesFile,
    });
    // Stamp original baseline dataHash on guide sheet so existing importer dry-run validates against existing JSON!
    const guideWs = builtEng.workbook.getWorksheet('00_使用說明');
    if (guideWs) {
      for (let r = 2; r <= guideWs.rowCount; r += 1) {
        if (extractExcelCellText(guideWs.getRow(r).getCell(1).value) === 'dataHash') {
          guideWs.getRow(r).getCell(2).value = currentDataHash;
          break;
        }
      }
    }
    engineeringWorkbook = builtEng.workbook;
    engineeringDryRunPlan = planExcelWorkbookImport({
      workbook: engineeringWorkbook,
      existingRestaurants: input.existingRestaurants,
      existingCandidatesFile: input.existingCandidatesFile,
      diningZones: input.diningZones,
      forceIgnoreHashMismatch: input.forceIgnoreHashMismatch,
    });
  }

  return {
    canConvertSafely:
      errors.length === 0 && conflicts.length === 0 && (engineeringDryRunPlan?.canApply ?? false),
    metadata: {
      currentDataHash,
      workbookMeta,
    },
    diffs,
    conflicts,
    errors,
    warnings,
    manualReviewItems,
    parsedHoursLog,
    photoQueue,
    mergedRestaurants,
    mergedCandidatesFile,
    engineeringWorkbook,
    engineeringDryRunPlan,
    datasetValidation,
    stats: {
      modifiedRestaurants: modifiedRestaurantIds.size,
      addedCandidates,
      updatedCandidates: updatedCandidateIds.size,
      promotionRequests,
      tagChanges,
      tagProposals,
      photoRecords: photoQueue.length,
      hoursChanges,
      priceChanges,
      mergeConflicts: conflicts.length,
      manualReviewCount: manualReviewItems.length,
    },
  };
}
