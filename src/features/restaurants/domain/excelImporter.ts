import type ExcelJS from 'exceljs';
import {
  CampusZoneSchema,
  GoogleMapsVerificationStatusSchema,
  IsoDateSchema,
  OperatingStatusSchema,
  OpeningHoursStatusSchema,
  PhotoLicenseStatusSchema,
  PriceSourceTypeSchema,
  RestaurantSchema,
  SourceRecordSchema,
  TransportAccessibilitySchema,
  VerificationStatusSchema,
  ZoneAssignmentMethodSchema,
  type CampusZone,
  type DiningZone,
  type OpeningHoursStatus,
  type Restaurant,
  type RestaurantPhoto,
  type TimeSlot,
  type VerificationStatus,
  type WeekdayKey,
} from '../data/schema.ts';
import {
  DEFERRED_CUISINE_SUBCATEGORIES,
  type CuisineSubcategoryId,
} from '../data/cuisineTaxonomy.ts';
import {
  DYNAMIC_NON_TAG_KEYWORDS,
  TAG_DICTIONARY_METADATA,
  isValidControlledTag,
  type ControlledTagCategory,
  type CuisineTagId,
  type DiningOccasionId,
  type FeatureTagId,
  type FlavorTagId,
} from '../data/tagDictionary.ts';
import { validateRestaurantDataset, type DatasetValidationResult } from './dataValidator.ts';
import {
  EXCEL_HELP_ROW_MARKER,
  EXCEL_SCHEMA_VERSION,
  EXCEL_SHEET_NAMES,
  SUPPORTED_EXCEL_SCHEMA_VERSIONS,
  computeDatasetHash,
  extractExcelCellText,
  generateCandidateId,
  normalizeExcelHeaderKey,
  parseAddonOptions,
  parseExcelBoolean,
  parseExcelCellAction,
  parseExtraTimeSlots,
  parseSpecOptions,
  parseSpecialDates,
  slugifyRestaurantName,
  splitPipeList,
  type CandidateRestaurantEntry,
  type PendingCandidatesFile,
} from './excelSchema.ts';
import { isPublicPriceSource } from './pricePolicy.ts';
import { classifyRestaurantZone } from './zoneClassification.ts';

export interface ExcelImportIssue {
  severity: 'error' | 'warning';
  code: string;
  sheet: string;
  row: number;
  target: string;
  message: string;
}

export interface ExcelFieldDiff {
  sheet: string;
  restaurantId: string;
  field: string;
  oldValue: unknown;
  newValue: unknown;
  action: 'update' | 'clear' | 'add' | 'remove';
}

export interface ExcelTagProposal {
  category: string;
  tagId: string;
  label: string;
  status:
    | 'accepted_for_review'
    | 'rejected_duplicate'
    | 'rejected_synonym'
    | 'rejected_dynamic'
    | 'rejected_invalid';
  reason: string;
}

export interface ExcelImportPlan {
  canApply: boolean;
  metadata: {
    excelSchemaVersion: string | null;
    exportedAt: string | null;
    excelDataHash: string | null;
    currentDataHash: string;
    hashMatched: boolean;
  };
  diffs: ExcelFieldDiff[];
  errors: ExcelImportIssue[];
  warnings: ExcelImportIssue[];
  routedToCandidates: CandidateRestaurantEntry[];
  tagProposals: ExcelTagProposal[];
  mergedRestaurants: Restaurant[];
  mergedCandidatesFile: PendingCandidatesFile;
  postValidation: DatasetValidationResult;
  stats: {
    updatedRestaurants: number;
    addedRestaurants: number;
    routedCandidates: number;
    updatedCandidates: number;
    addedClosed: number;
    totalDiffs: number;
  };
}

const VERIFICATION_RANK: Record<VerificationStatus, number> = {
  field_verified: 3,
  web_verified: 2,
  unverified: 1,
  conflict: 0,
};

const TIME_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function readSheetRows(
  sheet: ExcelJS.Worksheet | undefined,
): Array<{ rowNumber: number; cells: Record<string, unknown> }> {
  if (!sheet || sheet.rowCount < 2) return [];
  const headerRow = sheet.getRow(1);
  const headers: Array<{ col: number; key: string }> = [];
  headerRow.eachCell((cell, colNumber) => {
    const key = normalizeExcelHeaderKey(extractExcelCellText(cell.value));
    if (key) headers.push({ col: colNumber, key });
  });

  const rows: Array<{ rowNumber: number; cells: Record<string, unknown> }> = [];
  for (let r = 2; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    // Skip Row 2 human-friendly column help/permission row cleanly
    if (r === 2) {
      const firstVal = extractExcelCellText(row.getCell(1).value);
      if (firstVal.startsWith(EXCEL_HELP_ROW_MARKER)) continue;
    }
    const cells: Record<string, unknown> = {};
    let hasAnyValue = false;
    for (const h of headers) {
      const val = row.getCell(h.col).value;
      cells[h.key] = val;
      if (extractExcelCellText(val).length > 0) {
        hasAnyValue = true;
      }
    }
    if (hasAnyValue) {
      rows.push({ rowNumber: r, cells });
    }
  }
  return rows;
}

function isProtectedOverwrite(
  existing: Restaurant,
  incomingStatus: VerificationStatus,
  field?: string,
): boolean {
  const existingStatus =
    (field ? existing.provenance.fieldSources?.[field]?.verificationStatus : undefined) ??
    existing.provenance.verificationStatus;
  return (
    existingStatus === 'field_verified' &&
    VERIFICATION_RANK[incomingStatus] < VERIFICATION_RANK.field_verified
  );
}

function normalizeTagToken(val: string): string {
  return val
    .trim()
    .toLowerCase()
    .replace(/[\s／/・\-_]/g, '');
}

/**
 * Pure bi-directional Excel importer: parses an edited CCU Eats `.xlsx` workbook,
 * detects version conflicts, computes granular diffs, enforces 3-way cell semantics,
 * protects verified/override fields, routes incomplete new restaurants to candidates,
 * validates controlled tags & tag proposals, and runs full `validateRestaurantDataset`.
 */
export function planExcelWorkbookImport(input: {
  workbook: ExcelJS.Workbook;
  existingRestaurants: readonly Restaurant[];
  existingCandidatesFile: PendingCandidatesFile;
  diningZones: readonly DiningZone[];
  now?: Date;
  forceIgnoreHashMismatch?: boolean;
}): ExcelImportPlan {
  const now = input.now ?? new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const currentDataHash = computeDatasetHash(
    input.existingRestaurants,
    input.existingCandidatesFile,
  );

  const errors: ExcelImportIssue[] = [];
  const warnings: ExcelImportIssue[] = [];
  const diffs: ExcelFieldDiff[] = [];
  const routedToCandidates: CandidateRestaurantEntry[] = [];
  const tagProposals: ExcelTagProposal[] = [];

  // 1. Parse metadata from 00_使用說明
  const guideSheet = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.GUIDE);
  const guideRows = readSheetRows(guideSheet);
  const metaMap = new Map<string, string>();
  for (const row of guideRows) {
    const k = extractExcelCellText(row.cells['項目鍵'] ?? row.cells['key']);
    const v = extractExcelCellText(row.cells['設定值 / 說明'] ?? row.cells['value']);
    if (k) metaMap.set(k, v);
  }

  const excelSchemaVersion = metaMap.get('excelSchemaVersion') ?? null;
  const exportedAt = metaMap.get('exportedAt') ?? null;
  const excelDataHash = metaMap.get('dataHash') ?? null;
  const hashMatched = Boolean(excelDataHash && excelDataHash === currentDataHash);

  if (excelSchemaVersion && !SUPPORTED_EXCEL_SCHEMA_VERSIONS.includes(excelSchemaVersion)) {
    errors.push({
      severity: 'error',
      code: 'SCHEMA_VERSION_MISMATCH',
      sheet: EXCEL_SHEET_NAMES.GUIDE,
      row: 2,
      target: 'excelSchemaVersion',
      message: `工作簿版本 (${excelSchemaVersion}) 與工具支援版本 (${SUPPORTED_EXCEL_SCHEMA_VERSIONS.join(' / ')}) 不符，請重新匯出最新版本後再編輯`,
    });
  } else if (excelSchemaVersion && excelSchemaVersion !== EXCEL_SCHEMA_VERSION) {
    warnings.push({
      severity: 'warning',
      code: 'LEGACY_MINOR_SCHEMA',
      sheet: EXCEL_SHEET_NAMES.GUIDE,
      row: 2,
      target: 'excelSchemaVersion',
      message: `偵測到向下相容之舊版工作簿 (${excelSchemaVersion})，建議匯入後重新執行 pnpm export:data:xlsx 升級至 ${EXCEL_SCHEMA_VERSION}`,
    });
  }

  if (excelDataHash && !hashMatched && !input.forceIgnoreHashMismatch) {
    errors.push({
      severity: 'error',
      code: 'VERSION_CONFLICT',
      sheet: EXCEL_SHEET_NAMES.GUIDE,
      row: 5,
      target: 'dataHash',
      message: `偵測到資料版本衝突：Excel 匯出指紋 (${excelDataHash}) 與現行 JSON 指紋 (${currentDataHash}) 不符，可能已有其他更新；請先確認差異或重新匯出（若確認覆蓋可加 --force-hash）`,
    });
  }

  // Deep clone existing state so planning is 100% side-effect free
  const mergedRestaurants: Restaurant[] = input.existingRestaurants.map((r) => structuredClone(r));
  const mergedById = new Map<string, Restaurant>(mergedRestaurants.map((r) => [r.id, r]));
  const mergedCandidatesFile: PendingCandidatesFile = structuredClone(input.existingCandidatesFile);

  const updatedRestaurantIds = new Set<string>();
  const addedRestaurantIds = new Set<string>();
  const seenSheetRestaurantIds = new Set<string>();
  let updatedCandidates = 0;
  let addedClosed = 0;

  const recordDiff = (
    sheet: string,
    restaurantId: string,
    field: string,
    oldValue: unknown,
    newValue: unknown,
    action: ExcelFieldDiff['action'],
  ) => {
    if (JSON.stringify(oldValue) === JSON.stringify(newValue)) return;
    diffs.push({ sheet, restaurantId, field, oldValue, newValue, action });
    if (!addedRestaurantIds.has(restaurantId)) {
      updatedRestaurantIds.add(restaurantId);
    }
  };

  // =========================================================================
  // 2. Parse Sheet 02: 02_餐廳總表
  // =========================================================================
  const s02 = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.RESTAURANTS);
  if (!s02) {
    errors.push({
      severity: 'error',
      code: 'MISSING_REQUIRED_SHEET',
      sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
      row: 1,
      target: EXCEL_SHEET_NAMES.RESTAURANTS,
      message: `缺少必要工作表「${EXCEL_SHEET_NAMES.RESTAURANTS}」`,
    });
  }

  for (const row of readSheetRows(s02)) {
    const rNum = row.rowNumber;
    const rawId = extractExcelCellText(row.cells['id']);
    const rawSlug = extractExcelCellText(row.cells['slug']);
    const rawName = extractExcelCellText(row.cells['name']);
    const targetLabel = rawId || rawName || `Row ${rNum}`;

    const existing = rawId ? mergedById.get(rawId) : undefined;

    // -----------------------------------------------------------------------
    // Case A: Existing restaurant -> 3-way cell update with protections
    // -----------------------------------------------------------------------
    if (existing) {
      seenSheetRestaurantIds.add(existing.id);

      // Slug immutability check
      if (rawSlug && rawSlug !== existing.slug) {
        errors.push({
          severity: 'error',
          code: 'SLUG_IMMUTABLE',
          sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
          row: rNum,
          target: existing.id,
          message: `既有餐廳 ${existing.id} 的 slug 不可由「${existing.slug}」更改為「${rawSlug}」，以免破壞正式網址`,
        });
      }

      // Determine incoming verification trust level
      const verAction = parseExcelCellAction(row.cells['verificationStatus']);
      let incomingVerStatus: VerificationStatus = existing.provenance.verificationStatus;
      if (verAction.kind === 'value') {
        const parsedVer = VerificationStatusSchema.safeParse(verAction.value);
        if (!parsedVer.success) {
          errors.push({
            severity: 'error',
            code: 'INVALID_ENUM',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.verificationStatus`,
            message: `verificationStatus 值「${verAction.value}」無效`,
          });
        } else {
          incomingVerStatus = parsedVer.data;
        }
      }

      // Helper for protected text field update
      const applyTextField = (
        colKey: string,
        fieldPath: string,
        getCurrent: () => string | null | undefined,
        setNext: (val: string | null) => void,
        validator?: (val: string) => string | null,
      ) => {
        const act = parseExcelCellAction(row.cells[colKey]);
        if (act.kind === 'blank') return; // Blank cell = NO-OP!
        const prev = getCurrent() ?? null;
        if (
          existing.coordinateSource === 'verified_place' &&
          ['googlePlaceId', 'googleMapsUrl', 'googleMapsVerificationStatus'].includes(colKey) &&
          (act.kind === 'clear' ? null : act.value) !== prev
        ) {
          warnings.push({
            severity: 'warning',
            code: 'PROTECTED_FIELD_SKIP',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: existing.id + '.' + fieldPath,
            message: '已確認的商家地標須與座標一起校正，略過工作簿變更。',
          });
          return;
        }
        if (act.kind === 'clear') {
          if (prev === null) return;
          if (isProtectedOverwrite(existing, incomingVerStatus, fieldPath)) {
            warnings.push({
              severity: 'warning',
              code: 'PROTECTED_FIELD_SKIP',
              sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
              row: rNum,
              target: `${existing.id}.${fieldPath}`,
              message: `欄位 ${fieldPath} 已為 field_verified，低可信度清空操作已保護略過`,
            });
            return;
          }
          setNext(null);
          recordDiff(EXCEL_SHEET_NAMES.RESTAURANTS, existing.id, fieldPath, prev, null, 'clear');
          return;
        }
        if (act.value === prev) return;
        if (validator) {
          const errMsg = validator(act.value);
          if (errMsg) {
            errors.push({
              severity: 'error',
              code: 'INVALID_FIELD_VALUE',
              sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
              row: rNum,
              target: `${existing.id}.${fieldPath}`,
              message: errMsg,
            });
            return;
          }
        }
        if (isProtectedOverwrite(existing, incomingVerStatus, fieldPath)) {
          warnings.push({
            severity: 'warning',
            code: 'PROTECTED_FIELD_SKIP',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.${fieldPath}`,
            message: `欄位 ${fieldPath} 已受 field_verified 保護，保留原值「${prev ?? ''}」，略過新值「${act.value}」`,
          });
          return;
        }
        setNext(act.value);
        recordDiff(
          EXCEL_SHEET_NAMES.RESTAURANTS,
          existing.id,
          fieldPath,
          prev,
          act.value,
          'update',
        );
      };

      // Name (never clearable)
      const nameAct = parseExcelCellAction(row.cells['name']);
      if (nameAct.kind === 'clear') {
        errors.push({
          severity: 'error',
          code: 'REQUIRED_FIELD_CLEAR',
          sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
          row: rNum,
          target: `${existing.id}.name`,
          message: '餐廳名稱為必填欄位，不可使用 [CLEAR] 清空',
        });
      } else if (nameAct.kind === 'value' && nameAct.value !== existing.name) {
        if (isProtectedOverwrite(existing, incomingVerStatus, 'name')) {
          warnings.push({
            severity: 'warning',
            code: 'PROTECTED_FIELD_SKIP',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.name`,
            message: `名稱已受 field_verified 保護，保留「${existing.name}」`,
          });
        } else {
          const prev = existing.name;
          existing.name = nameAct.value;
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'name',
            prev,
            nameAct.value,
            'update',
          );
        }
      }

      // Curated concise displayName (map / home list / quick preview; clearable with [CLEAR])
      applyTextField(
        'displayName',
        'displayName',
        () => existing.displayName ?? null,
        (v) => {
          existing.displayName = v;
        },
      );

      // Aliases
      const aliasAct = parseExcelCellAction(row.cells['aliases']);
      if (aliasAct.kind === 'clear' && existing.aliases.length > 0) {
        const prev = [...existing.aliases];
        existing.aliases = [];
        recordDiff(EXCEL_SHEET_NAMES.RESTAURANTS, existing.id, 'aliases', prev, [], 'clear');
      } else if (aliasAct.kind === 'value') {
        const nextAliases = splitPipeList(aliasAct.value);
        if (JSON.stringify(nextAliases) !== JSON.stringify(existing.aliases)) {
          const prev = [...existing.aliases];
          existing.aliases = nextAliases;
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'aliases',
            prev,
            nextAliases,
            'update',
          );
        }
      }

      // Zone + manual_override protection
      const zoneAct = parseExcelCellAction(row.cells['zone']);
      const zoneMethodAct = parseExcelCellAction(row.cells['zoneMethod']);
      const incomingZoneMethod =
        zoneMethodAct.kind === 'value' ? zoneMethodAct.value : existing.zoneAssignment?.method;
      if (zoneAct.kind === 'value' && zoneAct.value !== existing.zone) {
        const parsedZone = CampusZoneSchema.safeParse(zoneAct.value);
        if (!parsedZone.success) {
          errors.push({
            severity: 'error',
            code: 'INVALID_ENUM',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.zone`,
            message: `生活圈 zone「${zoneAct.value}」無效`,
          });
        } else if (
          existing.zoneAssignment?.method === 'manual_override' &&
          incomingZoneMethod !== 'manual_override'
        ) {
          warnings.push({
            severity: 'warning',
            code: 'PROTECTED_MANUAL_OVERRIDE',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.zone`,
            message: `生活圈已由人工鎖定 (manual_override: ${existing.zone})，若確定更改請同時將 zoneMethod 標示為 manual_override`,
          });
        } else {
          const prev = existing.zone;
          existing.zone = parsedZone.data;
          if (existing.zoneAssignment) {
            existing.zoneAssignment = {
              ...existing.zoneAssignment,
              zoneId: parsedZone.data,
              method: ZoneAssignmentMethodSchema.safeParse(incomingZoneMethod).success
                ? ZoneAssignmentMethodSchema.parse(incomingZoneMethod)
                : existing.zoneAssignment.method,
            };
          }
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'zone',
            prev,
            parsedZone.data,
            'update',
          );
        }
      }

      // operatingStatus
      const opAct = parseExcelCellAction(row.cells['operatingStatus']);
      if (opAct.kind === 'value' && opAct.value !== existing.operatingStatus) {
        const parsedOp = OperatingStatusSchema.safeParse(opAct.value);
        if (!parsedOp.success) {
          errors.push({
            severity: 'error',
            code: 'INVALID_ENUM',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.operatingStatus`,
            message: `operatingStatus「${opAct.value}」無效`,
          });
        } else {
          const prev = existing.operatingStatus;
          existing.operatingStatus = parsedOp.data;
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'operatingStatus',
            prev,
            parsedOp.data,
            'update',
          );
        }
      }

      // Address
      applyTextField(
        'address',
        'address',
        () => existing.address,
        (v) => {
          existing.address = v;
        },
      );

      // Coordinates (lng / lat)
      const lngAct = parseExcelCellAction(row.cells['lng']);
      const latAct = parseExcelCellAction(row.cells['lat']);
      if (lngAct.kind === 'value' || latAct.kind === 'value') {
        const nextLng = lngAct.kind === 'value' ? Number(lngAct.value) : existing.coordinates.lng;
        const nextLat = latAct.kind === 'value' ? Number(latAct.value) : existing.coordinates.lat;
        if (!Number.isFinite(nextLng) || !Number.isFinite(nextLat)) {
          errors.push({
            severity: 'error',
            code: 'INVALID_COORDINATES',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.coordinates`,
            message: `經緯度格式無效 (lng=${lngAct.kind === 'value' ? lngAct.value : ''}, lat=${latAct.kind === 'value' ? latAct.value : ''})`,
          });
        } else if (
          Math.abs(nextLng - existing.coordinates.lng) > 1e-7 ||
          Math.abs(nextLat - existing.coordinates.lat) > 1e-7
        ) {
          if (existing.coordinateSource === 'verified_place') {
            warnings.push({
              severity: 'warning',
              code: 'PROTECTED_FIELD_SKIP',
              sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
              row: rNum,
              target: existing.id + '.coordinates',
              message: '已確認的商家座標獨立維護，略過工作簿變更。',
            });
          } else {
            const prev = { ...existing.coordinates };
            existing.coordinates = { lng: nextLng, lat: nextLat };
            recordDiff(
              EXCEL_SHEET_NAMES.RESTAURANTS,
              existing.id,
              'coordinates',
              prev,
              existing.coordinates,
              'update',
            );
          }
        }
      }
      // Contact fields
      const urlValidator = (val: string) =>
        /^https?:\/\/\S+$/i.test(val) ? null : `網址格式無效（必須為 http(s)://）：${val}`;

      applyTextField(
        'phone',
        'contact.phone',
        () => existing.contact.phone,
        (v) => {
          existing.contact.phone = v;
        },
      );
      applyTextField(
        'googlePlaceId',
        'contact.googlePlaceId',
        () => existing.contact.googlePlaceId,
        (v) => {
          existing.contact.googlePlaceId = v;
        },
      );
      applyTextField(
        'googleMapsUrl',
        'contact.googleMapsUrl',
        () => existing.contact.googleMapsUrl ?? existing.contact.externalMapUrl,
        (v) => {
          existing.contact.googleMapsUrl = v;
          existing.contact.externalMapUrl = v;
        },
        urlValidator,
      );
      applyTextField(
        'googleMapsVerificationStatus',
        'contact.googleMapsVerificationStatus',
        () => existing.contact.googleMapsVerificationStatus,
        (v) => {
          existing.contact.googleMapsVerificationStatus = v
            ? GoogleMapsVerificationStatusSchema.parse(v)
            : null;
        },
        (v) =>
          GoogleMapsVerificationStatusSchema.safeParse(v).success
            ? null
            : `googleMapsVerificationStatus「${v}」無效`,
      );
      applyTextField(
        'officialUrl',
        'contact.officialUrl',
        () => existing.contact.officialUrl,
        (v) => {
          existing.contact.officialUrl = v;
        },
        urlValidator,
      );
      applyTextField(
        'orderingUrl',
        'contact.orderingUrl',
        () => existing.contact.orderingUrl,
        (v) => {
          existing.contact.orderingUrl = v;
        },
        urlValidator,
      );

      // Pricing (minItemPrice / priceMin / priceMax / priceSource / priceBasis / priceVerifiedAt / priceVerificationStatus / priceReviewNote / priceNote)
      const pMinAct = parseExcelCellAction(row.cells['priceMin']);
      const pMaxAct = parseExcelCellAction(row.cells['priceMax']);
      const pSrcAct = parseExcelCellAction(row.cells['priceSource']);
      const pBasisAct = parseExcelCellAction(row.cells['priceBasis']);
      const pVerDateAct = parseExcelCellAction(row.cells['priceVerifiedAt']);
      const pVerStatusAct = parseExcelCellAction(row.cells['priceVerificationStatus']);
      const pReviewNoteAct = parseExcelCellAction(row.cells['priceReviewNote']);
      const minItemAct = parseExcelCellAction(row.cells['minItemPrice']);
      const pNoteAct = parseExcelCellAction(row.cells['priceNote']);

      if (pMinAct.kind === 'clear' || pMaxAct.kind === 'clear') {
        if (existing.pricing?.typicalMealRange) {
          const prev = structuredClone(existing.pricing.typicalMealRange);
          existing.pricing = { ...existing.pricing, typicalMealRange: null };
          existing.typicalMealPrice = null;
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'pricing.typicalMealRange',
            prev,
            null,
            'clear',
          );
        }
      } else if (
        pMinAct.kind === 'value' ||
        pMaxAct.kind === 'value' ||
        pSrcAct.kind === 'value' ||
        pBasisAct.kind === 'value' ||
        pVerDateAct.kind === 'value' ||
        pReviewNoteAct.kind === 'value'
      ) {
        const curRange = existing.pricing?.typicalMealRange;
        const nextMin = pMinAct.kind === 'value' ? Number(pMinAct.value) : (curRange?.min ?? NaN);
        const nextMax = pMaxAct.kind === 'value' ? Number(pMaxAct.value) : (curRange?.max ?? NaN);
        const rawSrc = pSrcAct.kind === 'value' ? pSrcAct.value : (curRange?.priceSource ?? '');
        const parsedSrc = PriceSourceTypeSchema.safeParse(rawSrc);

        if (pSrcAct.kind === 'value' && (!parsedSrc.success || !isPublicPriceSource(rawSrc))) {
          errors.push({
            severity: 'error',
            code: 'PROHIBITED_PUBLIC_PRICE_SOURCE',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.priceSource`,
            message: `priceSource「${rawSrc}」不符店內實價政策（僅允許 field_menu_photo / merchant_provided / official_store_menu / official_pickup_verified / recent_public_in_store_ref / team_reviewed / in_store_verified，嚴禁外送價或過期估算）`,
          });
        } else if (
          (pMinAct.kind === 'value' || pMaxAct.kind === 'value') &&
          (!Number.isInteger(nextMin) || nextMin <= 0 || !Number.isInteger(nextMax) || nextMax <= 0)
        ) {
          errors.push({
            severity: 'error',
            code: 'INVALID_PRICE',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.pricing`,
            message: `價位必須為正整數 (priceMin=${pMinAct.kind === 'value' ? pMinAct.value : ''}, priceMax=${pMaxAct.kind === 'value' ? pMaxAct.value : ''})`,
          });
        } else if (Number.isInteger(nextMin) && Number.isInteger(nextMax) && nextMax < nextMin) {
          errors.push({
            severity: 'error',
            code: 'INVALID_PRICE_RANGE',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.pricing`,
            message: `priceMax (${nextMax}) 不可小於 priceMin (${nextMin})`,
          });
        } else if (
          (pMinAct.kind === 'value' || pMaxAct.kind === 'value') &&
          (!parsedSrc.success || !isPublicPriceSource(parsedSrc.data))
        ) {
          errors.push({
            severity: 'error',
            code: 'PROHIBITED_PUBLIC_PRICE_SOURCE',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.priceSource`,
            message: `設定公開店內價位時必須同時填寫合規的店內 priceSource（目前為「${rawSrc || '空白'}」）`,
          });
        } else if (
          Number.isInteger(nextMin) &&
          Number.isInteger(nextMax) &&
          parsedSrc.success &&
          isPublicPriceSource(parsedSrc.data)
        ) {
          const nextBasis =
            pBasisAct.kind === 'value'
              ? pBasisAct.value
              : pBasisAct.kind === 'clear'
                ? null
                : (curRange?.basis ?? '由 Excel 維護表更新');
          const nextUpdatedAt =
            pVerDateAct.kind === 'value' && IsoDateSchema.safeParse(pVerDateAct.value).success
              ? pVerDateAct.value
              : (curRange?.updatedAt ?? todayIso);
          const parsedPriceVer =
            pVerStatusAct.kind === 'value'
              ? VerificationStatusSchema.safeParse(pVerStatusAct.value)
              : null;
          const nextPriceVerStatus = parsedPriceVer?.success
            ? parsedPriceVer.data
            : (curRange?.verificationStatus ?? incomingVerStatus);
          const nextReviewNote =
            pReviewNoteAct.kind === 'value'
              ? pReviewNoteAct.value
              : pReviewNoteAct.kind === 'clear'
                ? null
                : (curRange?.reviewNote ?? null);

          const prevRange = curRange
            ? {
                min: curRange.min,
                max: curRange.max,
                priceSource: curRange.priceSource,
                basis: curRange.basis ?? null,
                updatedAt: curRange.updatedAt ?? null,
                verificationStatus: curRange.verificationStatus ?? null,
                reviewNote: curRange.reviewNote ?? null,
              }
            : null;
          const nextRangeVal = {
            min: nextMin,
            max: nextMax,
            priceSource: parsedSrc.data,
            basis: nextBasis,
            updatedAt: nextUpdatedAt,
            verificationStatus: nextPriceVerStatus,
            reviewNote: nextReviewNote,
          };

          if (JSON.stringify(prevRange) !== JSON.stringify(nextRangeVal)) {
            const effectiveIncomingPriceTrust = parsedPriceVer?.success
              ? parsedPriceVer.data
              : incomingVerStatus;
            const existingPriceProtected =
              curRange?.verificationStatus === 'field_verified' &&
              VERIFICATION_RANK[effectiveIncomingPriceTrust] < VERIFICATION_RANK.field_verified;
            if (
              existingPriceProtected ||
              isProtectedOverwrite(existing, effectiveIncomingPriceTrust, 'pricing')
            ) {
              warnings.push({
                severity: 'warning',
                code: 'PROTECTED_FIELD_SKIP',
                sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
                row: rNum,
                target: `${existing.id}.pricing`,
                message: '店內價位已受 field_verified 保護，略過低可信度覆寫',
              });
            } else {
              existing.pricing = {
                ...existing.pricing,
                currency: 'TWD',
                minItemPrice: existing.pricing?.minItemPrice ?? null,
                priceNote: existing.pricing?.priceNote ?? null,
                typicalMealRange: {
                  min: nextMin,
                  max: nextMax,
                  isEstimated: parsedSrc.data === 'recent_public_in_store_ref',
                  priceSource: parsedSrc.data,
                  basis: nextBasis,
                  updatedAt: nextUpdatedAt,
                  verificationStatus: nextPriceVerStatus,
                  reviewNote: nextReviewNote,
                },
              };
              recordDiff(
                EXCEL_SHEET_NAMES.RESTAURANTS,
                existing.id,
                'pricing.typicalMealRange',
                prevRange,
                nextRangeVal,
                'update',
              );
            }
          }
        }
      }

      if (minItemAct.kind === 'clear' && existing.pricing?.minItemPrice) {
        const prev = existing.pricing.minItemPrice;
        existing.pricing.minItemPrice = null;
        recordDiff(
          EXCEL_SHEET_NAMES.RESTAURANTS,
          existing.id,
          'pricing.minItemPrice',
          prev,
          null,
          'clear',
        );
      } else if (minItemAct.kind === 'value') {
        const num = Number(minItemAct.value);
        if (!Number.isInteger(num) || num <= 0) {
          errors.push({
            severity: 'error',
            code: 'INVALID_PRICE',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.minItemPrice`,
            message: `minItemPrice 必須為正整數：${minItemAct.value}`,
          });
        } else if (num !== existing.pricing?.minItemPrice) {
          const prev = existing.pricing?.minItemPrice ?? null;
          existing.pricing = {
            currency: 'TWD',
            typicalMealRange: existing.pricing?.typicalMealRange ?? null,
            priceNote: existing.pricing?.priceNote ?? null,
            minItemPrice: num,
          };
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'pricing.minItemPrice',
            prev,
            num,
            'update',
          );
        }
      }

      if (pNoteAct.kind === 'clear' && existing.pricing?.priceNote) {
        const prev = existing.pricing.priceNote;
        existing.pricing.priceNote = null;
        recordDiff(
          EXCEL_SHEET_NAMES.RESTAURANTS,
          existing.id,
          'pricing.priceNote',
          prev,
          null,
          'clear',
        );
      } else if (
        pNoteAct.kind === 'value' &&
        pNoteAct.value !== (existing.pricing?.priceNote ?? null)
      ) {
        const prev = existing.pricing?.priceNote ?? null;
        existing.pricing = {
          currency: 'TWD',
          minItemPrice: existing.pricing?.minItemPrice ?? null,
          typicalMealRange: existing.pricing?.typicalMealRange ?? null,
          priceNote: pNoteAct.value,
        };
        recordDiff(
          EXCEL_SHEET_NAMES.RESTAURANTS,
          existing.id,
          'pricing.priceNote',
          prev,
          pNoteAct.value,
          'update',
        );
      }

      // Hours summary & openingHoursStatus
      applyTextField(
        'hoursSummary',
        'hoursSummary',
        () => existing.hoursSummary,
        (v) => {
          existing.hoursSummary = v;
        },
      );
      const ohStatusAct = parseExcelCellAction(row.cells['openingHoursStatus']);
      if (ohStatusAct.kind === 'value') {
        const parsedOh = OpeningHoursStatusSchema.safeParse(ohStatusAct.value);
        if (!parsedOh.success) {
          errors.push({
            severity: 'error',
            code: 'INVALID_ENUM',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.openingHoursStatus`,
            message: `openingHoursStatus「${ohStatusAct.value}」無效`,
          });
        } else if (parsedOh.data !== (existing.openingHours?.status ?? 'unknown')) {
          const prev = existing.openingHours?.status ?? 'unknown';
          existing.openingHours = {
            timezone: 'Asia/Taipei',
            status: parsedOh.data,
            regular: existing.openingHours?.regular ?? null,
            closedDaysLabel: existing.openingHours?.closedDaysLabel ?? null,
            specialDates: existing.openingHours?.specialDates ?? [],
            temporaryClosure: existing.openingHours?.temporaryClosure ?? null,
            seasonalNote: existing.openingHours?.seasonalNote ?? null,
            verifiedAt: existing.openingHours?.verifiedAt ?? todayIso,
            sourceNote: existing.openingHours?.sourceNote ?? null,
          };
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'openingHours.status',
            prev,
            parsedOh.data,
            'update',
          );
        }
      }

      // servesLateNight
      const lateAct = parseExcelCellAction(row.cells['servesLateNight']);
      if (lateAct.kind === 'clear' && existing.servesLateNight !== null) {
        const prev = existing.servesLateNight;
        existing.servesLateNight = null;
        recordDiff(
          EXCEL_SHEET_NAMES.RESTAURANTS,
          existing.id,
          'servesLateNight',
          prev,
          null,
          'clear',
        );
      } else if (lateAct.kind === 'value') {
        const parsedBool = parseExcelBoolean(lateAct.value);
        if (parsedBool === null) {
          errors.push({
            severity: 'error',
            code: 'INVALID_BOOLEAN',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.servesLateNight`,
            message: `servesLateNight 請填 Y / N：${lateAct.value}`,
          });
        } else if (parsedBool !== existing.servesLateNight) {
          const prev = existing.servesLateNight ?? null;
          existing.servesLateNight = parsedBool;
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'servesLateNight',
            prev,
            parsedBool,
            'update',
          );
        }
      }

      // groupDiningStatus / hint
      const gdStatusAct = parseExcelCellAction(row.cells['groupDiningStatus']);
      const gdHintAct = parseExcelCellAction(row.cells['groupDiningHint']);
      if (gdStatusAct.kind === 'value') {
        if (!['suitable', 'limited', 'unsuitable', 'unknown'].includes(gdStatusAct.value)) {
          errors.push({
            severity: 'error',
            code: 'INVALID_ENUM',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.groupDiningStatus`,
            message: `groupDiningStatus「${gdStatusAct.value}」無效`,
          });
        } else if (gdStatusAct.value !== (existing.groupDining?.status ?? 'unknown')) {
          const prev = existing.groupDining?.status ?? 'unknown';
          existing.groupDining = {
            status: gdStatusAct.value as 'suitable' | 'limited' | 'unsuitable' | 'unknown',
            hint: existing.groupDining?.hint ?? null,
            source: existing.groupDining?.source ?? 'Excel 維護表更新',
          };
          existing.groupDiningSuitable =
            gdStatusAct.value === 'suitable'
              ? true
              : gdStatusAct.value === 'unsuitable'
                ? false
                : null;
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'groupDining.status',
            prev,
            gdStatusAct.value,
            'update',
          );
        }
      }
      if (gdHintAct.kind === 'clear' && existing.groupDining?.hint) {
        const prev = existing.groupDining.hint;
        existing.groupDining.hint = null;
        recordDiff(
          EXCEL_SHEET_NAMES.RESTAURANTS,
          existing.id,
          'groupDining.hint',
          prev,
          null,
          'clear',
        );
      } else if (
        gdHintAct.kind === 'value' &&
        gdHintAct.value !== (existing.groupDining?.hint ?? null)
      ) {
        const prev = existing.groupDining?.hint ?? null;
        existing.groupDining = {
          status: existing.groupDining?.status ?? 'unknown',
          hint: gdHintAct.value,
          source: existing.groupDining?.source ?? 'Excel 維護表更新',
        };
        recordDiff(
          EXCEL_SHEET_NAMES.RESTAURANTS,
          existing.id,
          'groupDining.hint',
          prev,
          gdHintAct.value,
          'update',
        );
      }

      // signatureDishes
      const sigAct = parseExcelCellAction(row.cells['signatureDishes']);
      if (sigAct.kind === 'clear' && existing.signatureDishes.length > 0) {
        const prev = [...existing.signatureDishes];
        existing.signatureDishes = [];
        recordDiff(
          EXCEL_SHEET_NAMES.RESTAURANTS,
          existing.id,
          'signatureDishes',
          prev,
          [],
          'clear',
        );
      } else if (sigAct.kind === 'value') {
        const nextSig = splitPipeList(sigAct.value);
        if (JSON.stringify(nextSig) !== JSON.stringify(existing.signatureDishes)) {
          const prev = [...existing.signatureDishes];
          existing.signatureDishes = nextSig;
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'signatureDishes',
            prev,
            nextSig,
            'update',
          );
        }
      }

      // verificationStatus (only upgrade or explicit match; never downgrade field_verified silently)
      if (
        verAction.kind === 'value' &&
        incomingVerStatus !== existing.provenance.verificationStatus
      ) {
        if (
          existing.provenance.verificationStatus === 'field_verified' &&
          VERIFICATION_RANK[incomingVerStatus] < VERIFICATION_RANK.field_verified
        ) {
          warnings.push({
            severity: 'warning',
            code: 'PROTECTED_FIELD_SKIP',
            sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
            row: rNum,
            target: `${existing.id}.verificationStatus`,
            message: `既有餐廳已為 field_verified，保留原查證等級，不降級為 ${incomingVerStatus}`,
          });
        } else {
          const prev = existing.provenance.verificationStatus;
          existing.provenance.verificationStatus = incomingVerStatus;
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'provenance.verificationStatus',
            prev,
            incomingVerStatus,
            'update',
          );
        }
      }

      // lastVerifiedAt
      applyTextField(
        'lastVerifiedAt',
        'provenance.lastVerifiedAt',
        () => existing.provenance.lastVerifiedAt,
        (v) => {
          existing.provenance.lastVerifiedAt = v;
        },
        (v) => (ISO_DATE_RE.test(v) ? null : `日期必須為 YYYY-MM-DD 格式：${v}`),
      );

      // conflictNotes
      const conflictAct = parseExcelCellAction(row.cells['conflictNotes']);
      if (conflictAct.kind === 'clear' && existing.provenance.conflictNotes.length > 0) {
        const prev = [...existing.provenance.conflictNotes];
        existing.provenance.conflictNotes = [];
        recordDiff(
          EXCEL_SHEET_NAMES.RESTAURANTS,
          existing.id,
          'provenance.conflictNotes',
          prev,
          [],
          'clear',
        );
      } else if (conflictAct.kind === 'value') {
        const nextNotes = splitPipeList(conflictAct.value);
        if (JSON.stringify(nextNotes) !== JSON.stringify(existing.provenance.conflictNotes)) {
          const prev = [...existing.provenance.conflictNotes];
          existing.provenance.conflictNotes = nextNotes;
          recordDiff(
            EXCEL_SHEET_NAMES.RESTAURANTS,
            existing.id,
            'provenance.conflictNotes',
            prev,
            nextNotes,
            'update',
          );
        }
      }

      continue;
    }

    // -----------------------------------------------------------------------
    // Case B: New restaurant row -> publish if complete, else route to candidates!
    // -----------------------------------------------------------------------
    if (!rawName) {
      errors.push({
        severity: 'error',
        code: 'NEW_ROW_MISSING_NAME',
        sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
        row: rNum,
        target: targetLabel,
        message: '新增列缺少餐廳名稱 (name)',
      });
      continue;
    }

    const rawAddress = extractExcelCellText(row.cells['address']);
    const rawLng = extractExcelCellText(row.cells['lng']);
    const rawLat = extractExcelCellText(row.cells['lat']);
    const lngNum = rawLng ? Number(rawLng) : NaN;
    const latNum = rawLat ? Number(rawLat) : NaN;
    const rawZone = extractExcelCellText(row.cells['zone']) || 'unclassified';
    const rawVerStatus = extractExcelCellText(row.cells['verificationStatus']) || 'unverified';
    const rawVerDate = extractExcelCellText(row.cells['lastVerifiedAt']);
    const rawPhone = extractExcelCellText(row.cells['phone']) || null;
    const rawHours = extractExcelCellText(row.cells['hoursSummary']) || null;

    const missingForPublish: string[] = [];
    if (!rawAddress) missingForPublish.push('address');
    if (!Number.isFinite(lngNum) || !Number.isFinite(latNum)) missingForPublish.push('coordinates');
    if (!rawVerDate || !ISO_DATE_RE.test(rawVerDate)) missingForPublish.push('lastVerifiedAt');
    if (rawVerStatus === 'unverified' || rawVerStatus === 'conflict') {
      missingForPublish.push(`verificationStatus(${rawVerStatus})`);
    }

    // Incomplete new restaurant -> automatically route to data/candidates/ (never pollute production!)
    if (missingForPublish.length > 0) {
      const candidateEntry: CandidateRestaurantEntry = {
        candidateId: generateCandidateId(rawName, rawZone),
        name: rawName,
        candidateZone: rawZone,
        status:
          !Number.isFinite(lngNum) || !Number.isFinite(latNum)
            ? 'pending_coordinates'
            : 'pending_field_check',
        knownInfo: {
          addressHint: rawAddress || '待實地確認地址',
          phone: rawPhone,
          hoursHint: rawHours,
          orderingUrl: extractExcelCellText(row.cells['orderingUrl']) || null,
          sourceHint: '由 Excel 02_餐廳總表新增並自動分流至候選清單',
        },
        coordinates:
          Number.isFinite(lngNum) && Number.isFinite(latNum) ? { lng: lngNum, lat: latNum } : null,
        reviewStatus: 'pending_review',
        promoteRequest: 'N',
        reasonNotPublished: `新增餐廳缺少正式上架必要欄位（${missingForPublish.join('、')}），已自動分流至 data/candidates/。`,
      };
      if (!mergedCandidatesFile.candidates.some((c) => c.name === rawName)) {
        mergedCandidatesFile.candidates.push(candidateEntry);
        routedToCandidates.push(candidateEntry);
        warnings.push({
          severity: 'warning',
          code: 'ROUTED_TO_CANDIDATES',
          sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
          row: rNum,
          target: rawName,
          message: `新增餐廳「${rawName}」缺少正式上架必要欄位（${missingForPublish.join('、')}），已自動分流至 10_候選餐廳，不會污染正式地圖`,
        });
      }
      continue;
    }

    // PO Approval Guardrail: complete new restaurant STILL requires explicit poApprovedPublish = Y
    const poApproved =
      parseExcelBoolean(extractExcelCellText(row.cells['poApprovedPublish'])) === true;
    if (!poApproved) {
      const candidateEntry: CandidateRestaurantEntry = {
        candidateId: generateCandidateId(rawName, rawZone),
        name: rawName,
        candidateZone: rawZone,
        status: 'ready_for_batch_2',
        knownInfo: {
          addressHint: rawAddress,
          phone: rawPhone,
          hoursHint: rawHours,
          orderingUrl: extractExcelCellText(row.cells['orderingUrl']) || null,
          sourceHint: '由 Excel 02_餐廳總表新增（資料齊全，待產品負責人核准公開）',
        },
        coordinates: { lng: lngNum, lat: latNum },
        verifiedAt: rawVerDate,
        reviewStatus: 'pending_review',
        promoteRequest: '申請升格待PO審核',
        reasonNotPublished:
          '資料格式已完整，但尚未填寫 poApprovedPublish = Y（須經產品負責人確認後方可公開上架）。',
      };
      if (!mergedCandidatesFile.candidates.some((c) => c.name === rawName)) {
        mergedCandidatesFile.candidates.push(candidateEntry);
        routedToCandidates.push(candidateEntry);
        warnings.push({
          severity: 'warning',
          code: 'NEW_RESTAURANT_REQUIRES_PO_APPROVAL',
          sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
          row: rNum,
          target: rawName,
          message: `新增餐廳「${rawName}」資料已齊全，但 poApprovedPublish 非 Y，已依安全規範暫存至 10_候選餐廳等待產品負責人核准（不自動公開）`,
        });
      }
      continue;
    }

    // Complete & PO-approved new restaurant -> auto-classify zone if unclassified, enforce price policy
    const generatedSlug = rawSlug || slugifyRestaurantName(rawName);
    const generatedId =
      rawId || `ccu-${rawZone === 'unclassified' ? 'area' : rawZone}-${generatedSlug}`;
    let resolvedZone: CampusZone = CampusZoneSchema.safeParse(rawZone).success
      ? CampusZoneSchema.parse(rawZone)
      : 'unclassified';
    let zoneAssignment = undefined;
    if (resolvedZone === 'unclassified' && input.diningZones.length > 0) {
      const classified = classifyRestaurantZone(
        { coordinates: { lng: lngNum, lat: latNum }, address: rawAddress },
        input.diningZones,
      );
      resolvedZone = classified.assignment.zoneId;
      zoneAssignment = classified.assignment;
    }

    const pMinRaw = extractExcelCellText(row.cells['priceMin']);
    const pMaxRaw = extractExcelCellText(row.cells['priceMax']);
    const pMinItemRaw = extractExcelCellText(row.cells['minItemPrice']);
    const pSrcRaw = extractExcelCellText(row.cells['priceSource']);
    const pBasisRaw = extractExcelCellText(row.cells['priceBasis']);
    const pVerDateRaw = extractExcelCellText(row.cells['priceVerifiedAt']);
    const pVerStatusRaw = extractExcelCellText(row.cells['priceVerificationStatus']);
    const pReviewNoteRaw = extractExcelCellText(row.cells['priceReviewNote']);
    const hasPrice = Boolean(pMinRaw && pMaxRaw);

    if (hasPrice && !isPublicPriceSource(pSrcRaw)) {
      errors.push({
        severity: 'error',
        code: 'PROHIBITED_PUBLIC_PRICE_SOURCE',
        sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
        row: rNum,
        target: `${rawName}.priceSource`,
        message: `新增正式餐廳設定價格時必須填寫合規店內 priceSource（目前為「${pSrcRaw || '空白'}」），不可使用外送或推估價`,
      });
      continue;
    }

    const newCandidateObj = {
      id: generatedId,
      slug: generatedSlug,
      isMockData: false,
      name: rawName,
      displayName: extractExcelCellText(row.cells['displayName']) || null,
      aliases: splitPipeList(extractExcelCellText(row.cells['aliases'])),
      operatingStatus: extractExcelCellText(row.cells['operatingStatus']) || 'open',
      zone: resolvedZone,
      zoneAssignment,
      address: rawAddress,
      coordinates: { lng: lngNum, lat: latNum },
      contact: {
        phone: rawPhone,
        googlePlaceId: extractExcelCellText(row.cells['googlePlaceId']) || null,
        googleMapsUrl: extractExcelCellText(row.cells['googleMapsUrl']) || null,
        googleMapsVerificationStatus:
          extractExcelCellText(row.cells['googleMapsVerificationStatus']) || 'query_fallback',
        officialUrl: extractExcelCellText(row.cells['officialUrl']) || null,
        orderingUrl: extractExcelCellText(row.cells['orderingUrl']) || null,
      },
      cuisineTypes: [],
      tags: { cuisines: [], flavors: [], occasions: [] },
      pricing: hasPrice
        ? {
            currency: 'TWD',
            minItemPrice: pMinItemRaw ? Number(pMinItemRaw) : null,
            priceNote: extractExcelCellText(row.cells['priceNote']) || null,
            typicalMealRange: {
              min: Number(pMinRaw),
              max: Number(pMaxRaw),
              isEstimated: pSrcRaw === 'recent_public_in_store_ref',
              priceSource: pSrcRaw,
              basis: pBasisRaw || 'Excel 維護表新增（店內價格）',
              updatedAt:
                pVerDateRaw && IsoDateSchema.safeParse(pVerDateRaw).success
                  ? pVerDateRaw
                  : rawVerDate,
              verificationStatus: VerificationStatusSchema.safeParse(pVerStatusRaw).success
                ? VerificationStatusSchema.parse(pVerStatusRaw)
                : rawVerStatus,
              reviewNote: pReviewNoteRaw || null,
            },
          }
        : null,
      hoursSummary: rawHours,
      signatureDishes: splitPipeList(extractExcelCellText(row.cells['signatureDishes'])),
      provenance: {
        sourceLabel: extractExcelCellText(row.cells['sourceLabel']) || 'Excel 維護表新增',
        verificationStatus: rawVerStatus,
        lastVerifiedAt: rawVerDate,
        fetchedAt: todayIso,
        sources: [
          {
            label: extractExcelCellText(row.cells['sourceLabel']) || 'Excel 維護表新增',
            type: rawVerStatus === 'field_verified' ? 'field_visit' : 'public_directory',
            checkedAt: rawVerDate,
          },
        ],
        conflictNotes: splitPipeList(extractExcelCellText(row.cells['conflictNotes'])),
      },
    };

    const parsedNew = RestaurantSchema.safeParse(newCandidateObj);
    if (!parsedNew.success) {
      errors.push({
        severity: 'error',
        code: 'NEW_RESTAURANT_INVALID',
        sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
        row: rNum,
        target: rawName,
        message: parsedNew.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
    } else {
      mergedRestaurants.push(parsedNew.data);
      mergedById.set(parsedNew.data.id, parsedNew.data);
      addedRestaurantIds.add(parsedNew.data.id);
      seenSheetRestaurantIds.add(parsedNew.data.id);
      diffs.push({
        sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
        restaurantId: parsedNew.data.id,
        field: '*',
        oldValue: null,
        newValue: parsedNew.data.name,
        action: 'add',
      });
    }
  }

  // Guard against accidental row deletion in 02_餐廳總表
  if (s02 && seenSheetRestaurantIds.size > 0) {
    for (const existing of input.existingRestaurants) {
      if (!seenSheetRestaurantIds.has(existing.id)) {
        warnings.push({
          severity: 'warning',
          code: 'ROW_MISSING_PROTECTED',
          sheet: EXCEL_SHEET_NAMES.RESTAURANTS,
          row: 0,
          target: existing.id,
          message: `餐廳 ${existing.id}（${existing.name}）在 Excel 中被移除列，基於防誤刪保護已保留於 JSON；若已歇業請將 operatingStatus 改為 permanently_closed`,
        });
      }
    }
  }

  // =========================================================================
  // 3. Parse Sheet 03: 03_營業時間 (3+ daily slots, special dates, temporary closure)
  // =========================================================================
  const s03 = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.HOURS);
  const hoursUpdatesById = new Map<
    string,
    {
      regular: Partial<Record<WeekdayKey, TimeSlot[] | null>>;
      status?: OpeningHoursStatus;
      closedDaysLabel?: string | null;
      seasonalNote?: string | null;
      sourceNote?: string | null;
      specialDates?: ReturnType<typeof parseSpecialDates>['dates'] | 'CLEAR';
      temporaryClosure?:
        | {
            isClosed: boolean;
            startDate: string | null;
            endDate: string | null;
            note: string | null;
          }
        | 'CLEAR';
    }
  >();

  for (const row of readSheetRows(s03)) {
    const rNum = row.rowNumber;
    const rId = extractExcelCellText(row.cells['restaurantId']);
    const dayStr =
      extractExcelCellText(row.cells['weekday']) || extractExcelCellText(row.cells['dayOfWeek']);
    const target = mergedById.get(rId);
    if (!target) continue;
    if (!['0', '1', '2', '3', '4', '5', '6'].includes(dayStr)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_DAY_OF_WEEK',
        sheet: EXCEL_SHEET_NAMES.HOURS,
        row: rNum,
        target: rId,
        message: `weekday 必須為 0–6：${dayStr}`,
      });
      continue;
    }
    const dayKey = dayStr as WeekdayKey;
    const closedAct = parseExcelCellAction(row.cells['isClosed']);
    const s1Open = extractExcelCellText(row.cells['slot1Open']);
    const s1Close = extractExcelCellText(row.cells['slot1Close']);
    const s2Open = extractExcelCellText(row.cells['slot2Open']);
    const s2Close = extractExcelCellText(row.cells['slot2Close']);
    const s3Open = extractExcelCellText(row.cells['slot3Open']);
    const s3Close = extractExcelCellText(row.cells['slot3Close']);
    const extraSlotsText = extractExcelCellText(row.cells['extraSlots']);

    let bucket = hoursUpdatesById.get(rId);
    if (!bucket) {
      bucket = { regular: {} };
      hoursUpdatesById.set(rId, bucket);
    }

    const statusText =
      extractExcelCellText(row.cells['status']) || extractExcelCellText(row.cells['hoursStatus']);
    if (statusText && OpeningHoursStatusSchema.safeParse(statusText).success) {
      bucket.status = OpeningHoursStatusSchema.parse(statusText);
    }

    // Restaurant-level special dates & temporary closure fields (editable on any weekday row)
    const tempClosedAct = parseExcelCellAction(row.cells['tempClosed']);
    if (tempClosedAct.kind === 'clear') {
      bucket.temporaryClosure = 'CLEAR';
    } else if (tempClosedAct.kind === 'value') {
      const boolVal = parseExcelBoolean(tempClosedAct.value);
      if (boolVal === null) {
        errors.push({
          severity: 'error',
          code: 'INVALID_BOOLEAN',
          sheet: EXCEL_SHEET_NAMES.HOURS,
          row: rNum,
          target: `${rId}.tempClosed`,
          message: `tempClosed 必須為 Y 或 N：${tempClosedAct.value}`,
        });
      } else {
        const startRaw = extractExcelCellText(row.cells['tempClosedStart']) || null;
        const endRaw = extractExcelCellText(row.cells['tempClosedEnd']) || null;
        const noteRaw = extractExcelCellText(row.cells['tempClosedNote']) || null;
        if (startRaw && !ISO_DATE_RE.test(startRaw)) {
          errors.push({
            severity: 'error',
            code: 'INVALID_DATE',
            sheet: EXCEL_SHEET_NAMES.HOURS,
            row: rNum,
            target: `${rId}.tempClosedStart`,
            message: `tempClosedStart 必須為 YYYY-MM-DD：${startRaw}`,
          });
        } else if (endRaw && !ISO_DATE_RE.test(endRaw)) {
          errors.push({
            severity: 'error',
            code: 'INVALID_DATE',
            sheet: EXCEL_SHEET_NAMES.HOURS,
            row: rNum,
            target: `${rId}.tempClosedEnd`,
            message: `tempClosedEnd 必須為 YYYY-MM-DD：${endRaw}`,
          });
        } else {
          bucket.temporaryClosure = {
            isClosed: boolVal,
            startDate: startRaw,
            endDate: endRaw,
            note: noteRaw,
          };
        }
      }
    }

    const specialAct = parseExcelCellAction(row.cells['specialDates']);
    if (specialAct.kind === 'clear') {
      bucket.specialDates = 'CLEAR';
    } else if (specialAct.kind === 'value') {
      const parsedSpecial = parseSpecialDates(specialAct.value);
      if (parsedSpecial.error) {
        errors.push({
          severity: 'error',
          code: 'INVALID_SPECIAL_DATES',
          sheet: EXCEL_SHEET_NAMES.HOURS,
          row: rNum,
          target: `${rId}.specialDates`,
          message: parsedSpecial.error,
        });
      } else {
        bucket.specialDates = parsedSpecial.dates;
      }
    }

    const closedDaysAct = parseExcelCellAction(row.cells['closedDaysLabel']);
    if (closedDaysAct.kind === 'clear') bucket.closedDaysLabel = null;
    else if (closedDaysAct.kind === 'value') bucket.closedDaysLabel = closedDaysAct.value;

    const seasonalAct = parseExcelCellAction(row.cells['seasonalNote']);
    if (seasonalAct.kind === 'clear') bucket.seasonalNote = null;
    else if (seasonalAct.kind === 'value') bucket.seasonalNote = seasonalAct.value;

    const sourceNoteAct = parseExcelCellAction(row.cells['sourceNote']);
    if (sourceNoteAct.kind === 'clear') bucket.sourceNote = null;
    else if (sourceNoteAct.kind === 'value') bucket.sourceNote = sourceNoteAct.value;

    if (closedAct.kind === 'value' && parseExcelBoolean(closedAct.value) === true) {
      bucket.regular[dayKey] = [];
    } else if (s1Open || s1Close || s2Open || s2Close || s3Open || s3Close || extraSlotsText) {
      const slots: TimeSlot[] = [];
      const pairs: Array<[string, string, string]> = [
        [s1Open, s1Close, 'slot1'],
        [s2Open, s2Close, 'slot2'],
        [s3Open, s3Close, 'slot3'],
      ];
      let slotFailed = false;
      for (const [open, close, label] of pairs) {
        if (!open && !close) continue;
        if (!TIME_HHMM_RE.test(open) || !TIME_HHMM_RE.test(close) || open === close) {
          errors.push({
            severity: 'error',
            code: 'INVALID_TIME_SLOT',
            sheet: EXCEL_SHEET_NAMES.HOURS,
            row: rNum,
            target: `${rId}.day${dayKey}.${label}`,
            message: `時間格式無效（須為 HH:MM 且開關店不可相同）：${open}–${close}`,
          });
          slotFailed = true;
        } else {
          slots.push({ open, close });
        }
      }
      if (extraSlotsText) {
        const parsedExtra = parseExtraTimeSlots(extraSlotsText);
        if (parsedExtra.error) {
          errors.push({
            severity: 'error',
            code: 'INVALID_TIME_SLOT',
            sheet: EXCEL_SHEET_NAMES.HOURS,
            row: rNum,
            target: `${rId}.day${dayKey}.extraSlots`,
            message: parsedExtra.error,
          });
          slotFailed = true;
        } else {
          slots.push(...parsedExtra.slots);
        }
      }
      if (!slotFailed && slots.length > 0) {
        bucket.regular[dayKey] = slots;
      }
    }
  }

  for (const [rId, update] of hoursUpdatesById.entries()) {
    const target = mergedById.get(rId);
    if (!target) continue;
    const prevOh = target.openingHours;
    const prevRegular = prevOh?.regular ?? null;
    const nextRegular: Record<WeekdayKey, TimeSlot[] | null> = {
      '0': update.regular['0'] !== undefined ? update.regular['0'] : (prevRegular?.['0'] ?? null),
      '1': update.regular['1'] !== undefined ? update.regular['1'] : (prevRegular?.['1'] ?? null),
      '2': update.regular['2'] !== undefined ? update.regular['2'] : (prevRegular?.['2'] ?? null),
      '3': update.regular['3'] !== undefined ? update.regular['3'] : (prevRegular?.['3'] ?? null),
      '4': update.regular['4'] !== undefined ? update.regular['4'] : (prevRegular?.['4'] ?? null),
      '5': update.regular['5'] !== undefined ? update.regular['5'] : (prevRegular?.['5'] ?? null),
      '6': update.regular['6'] !== undefined ? update.regular['6'] : (prevRegular?.['6'] ?? null),
    };
    const hasRegularChange =
      Object.keys(update.regular).length > 0 &&
      JSON.stringify(prevRegular) !== JSON.stringify(nextRegular);

    const nextSpecialDates =
      update.specialDates === 'CLEAR'
        ? []
        : update.specialDates !== undefined
          ? update.specialDates
          : (prevOh?.specialDates ?? []);
    const hasSpecialChange =
      JSON.stringify(prevOh?.specialDates ?? []) !== JSON.stringify(nextSpecialDates);

    const nextTempClosure =
      update.temporaryClosure === 'CLEAR'
        ? null
        : update.temporaryClosure !== undefined
          ? update.temporaryClosure
          : (prevOh?.temporaryClosure ?? null);
    const hasTempChange =
      JSON.stringify(prevOh?.temporaryClosure ?? null) !== JSON.stringify(nextTempClosure);

    const nextClosedDaysLabel =
      update.closedDaysLabel !== undefined
        ? update.closedDaysLabel
        : (prevOh?.closedDaysLabel ?? null);
    const nextSeasonalNote =
      update.seasonalNote !== undefined ? update.seasonalNote : (prevOh?.seasonalNote ?? null);
    const nextSourceNote =
      update.sourceNote !== undefined ? update.sourceNote : (prevOh?.sourceNote ?? null);
    const hasMetaChange =
      nextClosedDaysLabel !== (prevOh?.closedDaysLabel ?? null) ||
      nextSeasonalNote !== (prevOh?.seasonalNote ?? null) ||
      nextSourceNote !== (prevOh?.sourceNote ?? null);

    if (hasRegularChange || hasSpecialChange || hasTempChange || hasMetaChange) {
      const nextStatus: OpeningHoursStatus =
        update.status && update.status !== 'unknown'
          ? update.status
          : prevOh?.status && prevOh.status !== 'unknown'
            ? prevOh.status
            : 'verified';
      target.openingHours = {
        timezone: 'Asia/Taipei',
        status: nextStatus,
        regular: Object.keys(update.regular).length > 0 ? nextRegular : (prevRegular ?? null),
        closedDaysLabel: nextClosedDaysLabel,
        specialDates: nextSpecialDates,
        temporaryClosure: nextTempClosure,
        seasonalNote: nextSeasonalNote,
        verifiedAt: todayIso,
        sourceNote: nextSourceNote ?? 'Excel 03_營業時間更新',
      };
      if (hasRegularChange) {
        recordDiff(
          EXCEL_SHEET_NAMES.HOURS,
          rId,
          'openingHours.regular',
          prevRegular,
          nextRegular,
          'update',
        );
      }
      if (hasSpecialChange) {
        recordDiff(
          EXCEL_SHEET_NAMES.HOURS,
          rId,
          'openingHours.specialDates',
          prevOh?.specialDates ?? [],
          nextSpecialDates,
          'update',
        );
      }
      if (hasTempChange) {
        recordDiff(
          EXCEL_SHEET_NAMES.HOURS,
          rId,
          'openingHours.temporaryClosure',
          prevOh?.temporaryClosure ?? null,
          nextTempClosure,
          'update',
        );
      }
      if (hasMetaChange) {
        recordDiff(
          EXCEL_SHEET_NAMES.HOURS,
          rId,
          'openingHours.notes',
          {
            closedDaysLabel: prevOh?.closedDaysLabel ?? null,
            seasonalNote: prevOh?.seasonalNote ?? null,
            sourceNote: prevOh?.sourceNote ?? null,
          },
          {
            closedDaysLabel: nextClosedDaysLabel,
            seasonalNote: nextSeasonalNote,
            sourceNote: nextSourceNote,
          },
          'update',
        );
      }
    }
  }

  // =========================================================================
  // 4. Parse Sheet 04: 04_菜單與餐點 (In-store priceSource, specs, addons, verificationStatus, reviewNote)
  // =========================================================================
  const s04 = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.MENU);
  for (const row of readSheetRows(s04)) {
    const rNum = row.rowNumber;
    const rId = extractExcelCellText(row.cells['restaurantId']);
    const target = mergedById.get(rId);
    if (!target) {
      if (rId) {
        errors.push({
          severity: 'error',
          code: 'UNKNOWN_RESTAURANT_ID',
          sheet: EXCEL_SHEET_NAMES.MENU,
          row: rNum,
          target: rId,
          message: `菜單列參照不存在的 restaurantId：${rId}`,
        });
      }
      continue;
    }

    const itemId = extractExcelCellText(row.cells['itemId']);
    const itemName =
      extractExcelCellText(row.cells['name']) || extractExcelCellText(row.cells['itemName']);
    const category = extractExcelCellText(row.cells['category']);
    if (!itemId || !itemName || !category) {
      errors.push({
        severity: 'error',
        code: 'MENU_ITEM_INCOMPLETE',
        sheet: EXCEL_SHEET_NAMES.MENU,
        row: rNum,
        target: `${rId}.${itemId || '(missing)'}`,
        message: '菜單列缺少必填欄位（itemId / name / category）',
      });
      continue;
    }

    const priceAct = parseExcelCellAction(row.cells['price']);
    const priceSrcAct = parseExcelCellAction(row.cells['priceSource']);
    const existingItem = target.menu?.items.find((i) => i.id === itemId);

    let parsedPrice: number | null = null;
    if (priceAct.kind === 'value') {
      const p = Number(priceAct.value);
      if (!Number.isInteger(p) || p <= 0) {
        errors.push({
          severity: 'error',
          code: 'INVALID_MENU_PRICE',
          sheet: EXCEL_SHEET_NAMES.MENU,
          row: rNum,
          target: `${rId}.${itemId}`,
          message: `餐點價格必須為正整數或留白：${priceAct.value}`,
        });
        continue;
      }
      parsedPrice = p;
    }

    // Enforce strict In-Store Actual Price Policy on menu items
    const effectivePrice = priceAct.kind === 'blank' ? (existingItem?.price ?? null) : parsedPrice;
    const effectivePriceSrc =
      priceSrcAct.kind === 'value'
        ? priceSrcAct.value
        : priceSrcAct.kind === 'clear'
          ? null
          : (existingItem?.priceSource ?? null);

    if (priceSrcAct.kind === 'value' && !isPublicPriceSource(priceSrcAct.value)) {
      errors.push({
        severity: 'error',
        code: 'PROHIBITED_MENU_ITEM_PRICE_SOURCE',
        sheet: EXCEL_SHEET_NAMES.MENU,
        row: rNum,
        target: `${rId}.${itemId}.priceSource`,
        message: `菜單品項「${itemName}」價格來源「${priceSrcAct.value}」不符店內實價政策（外送價／過期菜單／AI 推估禁止匯入公開菜單）`,
      });
      continue;
    }
    if (effectivePrice !== null && !isPublicPriceSource(effectivePriceSrc)) {
      errors.push({
        severity: 'error',
        code: 'PROHIBITED_MENU_ITEM_PRICE_SOURCE',
        sheet: EXCEL_SHEET_NAMES.MENU,
        row: rNum,
        target: `${rId}.${itemId}.priceSource`,
        message: `菜單品項「${itemName}」設定店內價格 $${effectivePrice} 時，必須填寫合規店內 priceSource（例 field_menu_photo）`,
      });
      continue;
    }

    // Parse specOptions & addonOptions
    const specAct = parseExcelCellAction(row.cells['specOptions']);
    const addonAct = parseExcelCellAction(row.cells['addonOptions']);
    let nextOptions = existingItem?.options ?? [];
    if (specAct.kind !== 'blank' || addonAct.kind !== 'blank' || !existingItem) {
      const existingSpecs = (existingItem?.options ?? []).filter((o) => o.optionType === 'spec');
      const existingAddons = (existingItem?.options ?? []).filter((o) => o.optionType !== 'spec');
      let specs = existingSpecs;
      let addons = existingAddons;
      let optFailed = false;
      if (specAct.kind === 'clear') {
        specs = [];
      } else if (specAct.kind === 'value') {
        const res = parseSpecOptions(specAct.value);
        if (res.error) {
          errors.push({
            severity: 'error',
            code: 'INVALID_MENU_OPTIONS',
            sheet: EXCEL_SHEET_NAMES.MENU,
            row: rNum,
            target: `${rId}.${itemId}.specOptions`,
            message: res.error,
          });
          optFailed = true;
        } else {
          specs = res.options;
        }
      }
      if (addonAct.kind === 'clear') {
        addons = [];
      } else if (addonAct.kind === 'value') {
        const res = parseAddonOptions(addonAct.value);
        if (res.error) {
          errors.push({
            severity: 'error',
            code: 'INVALID_MENU_OPTIONS',
            sheet: EXCEL_SHEET_NAMES.MENU,
            row: rNum,
            target: `${rId}.${itemId}.addonOptions`,
            message: res.error,
          });
          optFailed = true;
        } else {
          addons = res.options;
        }
      }
      if (optFailed) continue;
      nextOptions = [...specs, ...addons];
    }

    const verStatusAct = parseExcelCellAction(row.cells['verificationStatus']);
    let nextItemVerStatus = existingItem?.verificationStatus ?? null;
    if (verStatusAct.kind === 'clear') {
      nextItemVerStatus = null;
    } else if (verStatusAct.kind === 'value') {
      const parsedVer = VerificationStatusSchema.safeParse(verStatusAct.value);
      if (!parsedVer.success) {
        errors.push({
          severity: 'error',
          code: 'INVALID_ENUM',
          sheet: EXCEL_SHEET_NAMES.MENU,
          row: rNum,
          target: `${rId}.${itemId}.verificationStatus`,
          message: `verificationStatus「${verStatusAct.value}」無效`,
        });
        continue;
      }
      nextItemVerStatus = parsedVer.data;
    }

    if (!target.menu) {
      target.menu = {
        items: [],
        menuPhotos: [],
        lastVerifiedAt: todayIso,
        sourceNote: 'Excel 04_菜單與餐點更新',
      };
    }

    const sigVal = parseExcelBoolean(extractExcelCellText(row.cells['isSignature'])) ?? false;
    const recVal = parseExcelBoolean(extractExcelCellText(row.cells['isRecommended'])) ?? false;
    const descAct = parseExcelCellAction(row.cells['description']);
    const comboAct = parseExcelCellAction(row.cells['comboNote']);
    const reasonAct = parseExcelCellAction(row.cells['recommendationReason']);
    const srcAct = parseExcelCellAction(row.cells['source']);
    const verAct = parseExcelCellAction(row.cells['lastVerifiedAt']);
    const reviewNoteAct = parseExcelCellAction(row.cells['reviewNote']);

    const resolveNullableText = (
      act: ReturnType<typeof parseExcelCellAction>,
      fallback: string | null | undefined,
    ): string | null =>
      act.kind === 'blank' ? (fallback ?? null) : act.kind === 'clear' ? null : act.value;

    if (!existingItem) {
      const created = {
        id: itemId,
        name: itemName,
        category,
        description: descAct.kind === 'value' ? descAct.value : null,
        price: effectivePrice,
        priceSource: effectivePriceSrc ? PriceSourceTypeSchema.parse(effectivePriceSrc) : null,
        options: nextOptions,
        comboNote: comboAct.kind === 'value' ? comboAct.value : null,
        photo: null,
        isSignature: sigVal,
        isRecommended: recVal,
        recommendationReason: reasonAct.kind === 'value' ? reasonAct.value : null,
        source: srcAct.kind === 'value' ? srcAct.value : 'Excel 04_菜單與餐點新增',
        verificationStatus: nextItemVerStatus ?? 'unverified',
        reviewNote: reviewNoteAct.kind === 'value' ? reviewNoteAct.value : null,
        lastVerifiedAt:
          verAct.kind === 'value' && IsoDateSchema.safeParse(verAct.value).success
            ? verAct.value
            : todayIso,
      };
      target.menu.items.push(created);
      recordDiff(EXCEL_SHEET_NAMES.MENU, rId, `menu.items.${itemId}`, null, created, 'add');
    } else {
      const nextDesc = resolveNullableText(descAct, existingItem.description);
      const nextCombo = resolveNullableText(comboAct, existingItem.comboNote);
      const nextReason = resolveNullableText(reasonAct, existingItem.recommendationReason);
      const nextSource = resolveNullableText(srcAct, existingItem.source);
      const nextReviewNote = resolveNullableText(reviewNoteAct, existingItem.reviewNote);
      const nextLastVerifiedAt =
        verAct.kind === 'value' && IsoDateSchema.safeParse(verAct.value).success
          ? verAct.value
          : verAct.kind === 'clear'
            ? null
            : (existingItem.lastVerifiedAt ?? null);
      const parsedPriceSrcEnum = effectivePriceSrc
        ? PriceSourceTypeSchema.parse(effectivePriceSrc)
        : null;

      const normOpts = (
        opts: readonly {
          name: string;
          optionType?: string;
          absolutePrice?: number | null;
          priceDelta?: number | null;
        }[],
      ) =>
        opts.map((o) => ({
          name: o.name,
          optionType: o.optionType ?? 'addon',
          absolutePrice: o.absolutePrice ?? null,
          priceDelta: o.priceDelta ?? null,
        }));

      const prevSnap = {
        name: existingItem.name,
        category: existingItem.category,
        price: existingItem.price,
        priceSource: existingItem.priceSource ?? null,
        options: normOpts(existingItem.options ?? []),
        description: existingItem.description ?? null,
        comboNote: existingItem.comboNote ?? null,
        isSignature: existingItem.isSignature,
        isRecommended: existingItem.isRecommended,
        recommendationReason: existingItem.recommendationReason ?? null,
        source: existingItem.source ?? null,
        verificationStatus: existingItem.verificationStatus ?? null,
        reviewNote: existingItem.reviewNote ?? null,
        lastVerifiedAt: existingItem.lastVerifiedAt ?? null,
      };
      const nextSnap = {
        name: itemName,
        category,
        price: effectivePrice,
        priceSource: parsedPriceSrcEnum,
        options: normOpts(nextOptions),
        description: nextDesc,
        comboNote: nextCombo,
        isSignature: sigVal,
        isRecommended: recVal,
        recommendationReason: nextReason,
        source: nextSource,
        verificationStatus: nextItemVerStatus,
        reviewNote: nextReviewNote,
        lastVerifiedAt: nextLastVerifiedAt,
      };
      if (JSON.stringify(prevSnap) !== JSON.stringify(nextSnap)) {
        existingItem.name = itemName;
        existingItem.category = category;
        existingItem.price = effectivePrice;
        existingItem.priceSource = parsedPriceSrcEnum;
        existingItem.options = nextOptions;
        existingItem.description = nextDesc;
        existingItem.comboNote = nextCombo;
        existingItem.isSignature = sigVal;
        existingItem.isRecommended = recVal;
        existingItem.recommendationReason = nextReason;
        existingItem.source = nextSource;
        existingItem.verificationStatus = nextItemVerStatus;
        existingItem.reviewNote = nextReviewNote;
        existingItem.lastVerifiedAt = nextLastVerifiedAt;
        recordDiff(
          EXCEL_SHEET_NAMES.MENU,
          rId,
          `menu.items.${itemId}`,
          prevSnap,
          nextSnap,
          'update',
        );
      }
    }
  }

  // =========================================================================
  // 5. Parse Sheet 05: 05_餐廳標籤 (strictly validated + tagMeta provenance)
  // =========================================================================
  const s05 = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.TAGS);
  for (const row of readSheetRows(s05)) {
    const rNum = row.rowNumber;
    const rId = extractExcelCellText(row.cells['restaurantId']);
    const cat = extractExcelCellText(row.cells['tagCategory']) as ControlledTagCategory;
    const tagId = extractExcelCellText(row.cells['tagId']);
    const action = (extractExcelCellText(row.cells['action']) || 'keep').toLowerCase();

    const target = mergedById.get(rId);
    if (!target) continue;

    if (
      !['cuisine', 'cuisine_subcategory', 'flavor', 'occasion', 'feature'].includes(cat) ||
      !isValidControlledTag(cat, tagId)
    ) {
      errors.push({
        severity: 'error',
        code: 'INVALID_CONTROLLED_TAG',
        sheet: EXCEL_SHEET_NAMES.TAGS,
        row: rNum,
        target: `${rId}.${cat}:${tagId}`,
        message: `未定義於 06_標籤字典的受控標籤：${cat}/${tagId}（如需新增標籤，請至 06_標籤字典提出 proposed）`,
      });
      continue;
    }

    if (!target.tags) {
      target.tags = { cuisines: [], flavors: [], occasions: [] };
    }

    const metaKey = `${cat}:${tagId}`;
    const tagSrcAct = parseExcelCellAction(row.cells['tagSource']);
    const tagVerAct = parseExcelCellAction(row.cells['verificationStatus']);
    const tagDateAct = parseExcelCellAction(row.cells['lastVerifiedAt']);
    const tagNoteAct = parseExcelCellAction(row.cells['reviewNote']);

    if (action === 'remove') {
      if (cat === 'cuisine' && target.tags.cuisines.includes(tagId as CuisineTagId)) {
        target.tags.cuisines = target.tags.cuisines.filter((x) => x !== tagId);
        target.cuisineTypes = target.cuisineTypes.filter((x) => x !== tagId);
        recordDiff(EXCEL_SHEET_NAMES.TAGS, rId, 'tags.cuisines', tagId, null, 'remove');
      } else if (
        cat === 'cuisine_subcategory' &&
        target.tags.cuisineSubcategories?.includes(tagId as CuisineSubcategoryId)
      ) {
        target.tags.cuisineSubcategories = target.tags.cuisineSubcategories.filter(
          (x) => x !== tagId,
        );
        recordDiff(EXCEL_SHEET_NAMES.TAGS, rId, 'tags.cuisineSubcategories', tagId, null, 'remove');
      } else if (cat === 'flavor' && target.tags.flavors.includes(tagId as FlavorTagId)) {
        target.tags.flavors = target.tags.flavors.filter((x) => x !== tagId);
        recordDiff(EXCEL_SHEET_NAMES.TAGS, rId, 'tags.flavors', tagId, null, 'remove');
      } else if (cat === 'occasion' && target.tags.occasions.includes(tagId as DiningOccasionId)) {
        target.tags.occasions = target.tags.occasions.filter((x) => x !== tagId);
        recordDiff(EXCEL_SHEET_NAMES.TAGS, rId, 'tags.occasions', tagId, null, 'remove');
      } else if (cat === 'feature' && target.tags.features?.includes(tagId as FeatureTagId)) {
        target.tags.features = target.tags.features.filter((x) => x !== tagId);
        recordDiff(EXCEL_SHEET_NAMES.TAGS, rId, 'tags.features', tagId, null, 'remove');
      }
      if (target.tags.tagMeta?.[metaKey]) {
        delete target.tags.tagMeta[metaKey];
      }
      continue;
    }

    if (cat === 'cuisine') {
      const id = tagId as CuisineTagId;
      if (!target.tags.cuisines.includes(id)) {
        target.tags.cuisines.push(id);
        if (!target.cuisineTypes.includes(id)) target.cuisineTypes.push(id);
        recordDiff(EXCEL_SHEET_NAMES.TAGS, rId, 'tags.cuisines', null, id, 'add');
      }
    } else if (cat === 'cuisine_subcategory') {
      const id = tagId as CuisineSubcategoryId;
      if (!target.tags.cuisineSubcategories) target.tags.cuisineSubcategories = [];
      if (!target.tags.cuisineSubcategories.includes(id)) {
        target.tags.cuisineSubcategories.push(id);
        recordDiff(EXCEL_SHEET_NAMES.TAGS, rId, 'tags.cuisineSubcategories', null, id, 'add');
      }
    } else if (cat === 'flavor') {
      const id = tagId as FlavorTagId;
      if (!target.tags.flavors.includes(id)) {
        target.tags.flavors.push(id);
        recordDiff(EXCEL_SHEET_NAMES.TAGS, rId, 'tags.flavors', null, id, 'add');
      }
    } else if (cat === 'occasion') {
      const id = tagId as DiningOccasionId;
      if (!target.tags.occasions.includes(id)) {
        target.tags.occasions.push(id);
        recordDiff(EXCEL_SHEET_NAMES.TAGS, rId, 'tags.occasions', null, id, 'add');
      }
    } else {
      const id = tagId as FeatureTagId;
      if (!target.tags.features) target.tags.features = [];
      if (!target.tags.features.includes(id)) {
        target.tags.features.push(id);
        recordDiff(EXCEL_SHEET_NAMES.TAGS, rId, 'tags.features', null, id, 'add');
      }
    }

    // Sync tag provenance metadata (tagSource / verificationStatus / lastVerifiedAt / reviewNote)
    if (
      tagSrcAct.kind !== 'blank' ||
      tagVerAct.kind !== 'blank' ||
      tagDateAct.kind !== 'blank' ||
      tagNoteAct.kind !== 'blank'
    ) {
      const prevMeta = target.tags.tagMeta?.[metaKey] ?? null;
      const nextSource =
        tagSrcAct.kind === 'clear'
          ? null
          : tagSrcAct.kind === 'value'
            ? tagSrcAct.value
            : (prevMeta?.source ?? null);
      let nextVerStatus = prevMeta?.verificationStatus ?? null;
      if (tagVerAct.kind === 'clear') {
        nextVerStatus = null;
      } else if (tagVerAct.kind === 'value') {
        const parsed = VerificationStatusSchema.safeParse(tagVerAct.value);
        if (!parsed.success) {
          errors.push({
            severity: 'error',
            code: 'INVALID_ENUM',
            sheet: EXCEL_SHEET_NAMES.TAGS,
            row: rNum,
            target: `${rId}.${metaKey}.verificationStatus`,
            message: `標籤 verificationStatus「${tagVerAct.value}」無效`,
          });
          continue;
        }
        nextVerStatus = parsed.data;
      }
      const nextDate =
        tagDateAct.kind === 'clear'
          ? null
          : tagDateAct.kind === 'value' && IsoDateSchema.safeParse(tagDateAct.value).success
            ? tagDateAct.value
            : (prevMeta?.lastVerifiedAt ?? null);
      const nextNote =
        tagNoteAct.kind === 'clear'
          ? null
          : tagNoteAct.kind === 'value'
            ? tagNoteAct.value
            : (prevMeta?.note ?? null);

      const nextMeta = {
        source: nextSource,
        verificationStatus: nextVerStatus,
        lastVerifiedAt: nextDate,
        note: nextNote,
      };
      if (JSON.stringify(prevMeta) !== JSON.stringify(nextMeta)) {
        if (!target.tags.tagMeta) target.tags.tagMeta = {};
        target.tags.tagMeta[metaKey] = nextMeta;
        recordDiff(
          EXCEL_SHEET_NAMES.TAGS,
          rId,
          `tags.tagMeta.${metaKey}`,
          prevMeta,
          nextMeta,
          'update',
        );
      }
    }
  }

  // =========================================================================
  // 6. Parse Sheet 06: 06_標籤字典 (Tag Proposal Guardrails)
  // =========================================================================
  const s06 = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.TAG_DICTIONARY);
  const existingTagIds = new Set(TAG_DICTIONARY_METADATA.map((t) => normalizeTagToken(t.tagId)));
  const existingTagLabels = new Set(TAG_DICTIONARY_METADATA.map((t) => normalizeTagToken(t.label)));
  const synonymToTag = new Map<string, string>();
  for (const t of TAG_DICTIONARY_METADATA) {
    for (const syn of t.synonyms) {
      synonymToTag.set(normalizeTagToken(syn), `${t.category}:${t.tagId} (${t.label})`);
    }
  }
  const dynamicBlocked = new Set(DYNAMIC_NON_TAG_KEYWORDS.map(normalizeTagToken));
  const deferredSubcats = new Map<string, string>();
  for (const d of DEFERRED_CUISINE_SUBCATEGORIES) {
    deferredSubcats.set(normalizeTagToken(d.proposedId), d.label);
    deferredSubcats.set(normalizeTagToken(d.label), d.label);
  }

  for (const row of readSheetRows(s06)) {
    const rNum = row.rowNumber;
    const status = (
      extractExcelCellText(row.cells['status']) || extractExcelCellText(row.cells['proposalStatus'])
    ).toLowerCase();
    if (status !== 'proposed') continue;

    const cat =
      extractExcelCellText(row.cells['category']) || extractExcelCellText(row.cells['tagCategory']);
    const tagId = extractExcelCellText(row.cells['tagId']);
    const label = extractExcelCellText(row.cells['label']);
    const normId = normalizeTagToken(tagId);
    const normLabel = normalizeTagToken(label);

    if (
      !['cuisine', 'cuisine_subcategory', 'flavor', 'occasion', 'feature'].includes(cat) ||
      !tagId ||
      !label
    ) {
      tagProposals.push({
        category: cat,
        tagId,
        label,
        status: 'rejected_invalid',
        reason: '新標籤提案缺少有效 category / tagId / label',
      });
      errors.push({
        severity: 'error',
        code: 'TAG_PROPOSAL_INVALID',
        sheet: EXCEL_SHEET_NAMES.TAG_DICTIONARY,
        row: rNum,
        target: tagId || label,
        message: '新標籤提案缺少有效 category / tagId / label',
      });
      continue;
    }

    const matchedDeferred = deferredSubcats.get(normId) ?? deferredSubcats.get(normLabel);
    if (matchedDeferred) {
      const reason = `細分類「${matchedDeferred}」目前為 PO 決議暫緩狀態（deferred），禁止直接啟用`;
      tagProposals.push({ category: cat, tagId, label, status: 'rejected_invalid', reason });
      errors.push({
        severity: 'error',
        code: 'DEFERRED_SUBCATEGORY_PROHIBITED',
        sheet: EXCEL_SHEET_NAMES.TAG_DICTIONARY,
        row: rNum,
        target: `${cat}:${tagId}`,
        message: reason,
      });
      continue;
    }

    // Dynamic attribute guardrail (e.g. 百元內, 營業中, 大吃)
    if (
      dynamicBlocked.has(normLabel) ||
      dynamicBlocked.has(normId) ||
      DYNAMIC_NON_TAG_KEYWORDS.some((kw) => label.includes(kw))
    ) {
      const reason = `「${label}」屬動態條件或地理區域屬性，應由價格／營業時間／生活圈欄位即時計算，禁止加入靜態標籤字典`;
      tagProposals.push({ category: cat, tagId, label, status: 'rejected_dynamic', reason });
      errors.push({
        severity: 'error',
        code: 'TAG_PROPOSAL_DYNAMIC_FORBIDDEN',
        sheet: EXCEL_SHEET_NAMES.TAG_DICTIONARY,
        row: rNum,
        target: `${cat}:${tagId}`,
        message: reason,
      });
      continue;
    }

    // Duplicate guardrail
    if (existingTagIds.has(normId) || existingTagLabels.has(normLabel)) {
      const reason = `標籤「${tagId} / ${label}」與既有受控字典重複`;
      tagProposals.push({ category: cat, tagId, label, status: 'rejected_duplicate', reason });
      errors.push({
        severity: 'error',
        code: 'TAG_PROPOSAL_DUPLICATE',
        sheet: EXCEL_SHEET_NAMES.TAG_DICTIONARY,
        row: rNum,
        target: `${cat}:${tagId}`,
        message: reason,
      });
      continue;
    }

    // Synonym guardrail
    const matchedSyn = synonymToTag.get(normLabel) ?? synonymToTag.get(normId);
    if (matchedSyn) {
      const reason = `新標籤「${label}」與既有標籤 ${matchedSyn} 為同義詞，請直接使用既有標籤`;
      tagProposals.push({ category: cat, tagId, label, status: 'rejected_synonym', reason });
      errors.push({
        severity: 'error',
        code: 'TAG_PROPOSAL_SYNONYM',
        sheet: EXCEL_SHEET_NAMES.TAG_DICTIONARY,
        row: rNum,
        target: `${cat}:${tagId}`,
        message: reason,
      });
      continue;
    }

    // Valid proposal -> queue for PO / schema review (never silently mutate TS enum!)
    const reason = `新標籤提案「${cat}:${tagId}（${label}）」已通過重複／同義詞／動態屬性檢查，待產品負責人核准後更新 tagDictionary.ts`;
    tagProposals.push({ category: cat, tagId, label, status: 'accepted_for_review', reason });
    warnings.push({
      severity: 'warning',
      code: 'TAG_PROPOSAL_PENDING_APPROVAL',
      sheet: EXCEL_SHEET_NAMES.TAG_DICTIONARY,
      row: rNum,
      target: `${cat}:${tagId}`,
      message: reason,
    });
  }

  // =========================================================================
  // 7. Parse Sheet 07: 07_交通與便利性
  // =========================================================================
  const s07 = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.TRANSPORT);
  for (const row of readSheetRows(s07)) {
    const rNum = row.rowNumber;
    const rId = extractExcelCellText(row.cells['restaurantId']);
    const mode = extractExcelCellText(row.cells['mode']) as 'walk' | 'ebike' | 'scooter';
    const target = mergedById.get(rId);
    if (!target || !['walk', 'ebike', 'scooter'].includes(mode)) continue;

    const accAct = parseExcelCellAction(row.cells['accessibility']);
    const noteAct = parseExcelCellAction(row.cells['note']);
    const summaryAct = parseExcelCellAction(row.cells['travelSummary']);
    const curMode = target.transport?.[mode];

    let nextAcc = curMode?.accessibility ?? 'unknown';
    if (accAct.kind === 'value') {
      const parsedAcc = TransportAccessibilitySchema.safeParse(accAct.value);
      if (!parsedAcc.success) {
        errors.push({
          severity: 'error',
          code: 'INVALID_ENUM',
          sheet: EXCEL_SHEET_NAMES.TRANSPORT,
          row: rNum,
          target: `${rId}.transport.${mode}`,
          message: `accessibility 無效：${accAct.value}`,
        });
        continue;
      }
      nextAcc = parsedAcc.data;
    }

    const nextNote =
      noteAct.kind === 'blank'
        ? (curMode?.note ?? null)
        : noteAct.kind === 'clear'
          ? null
          : noteAct.value;

    const prevSnap = {
      accessibility: curMode?.accessibility ?? 'unknown',
      note: curMode?.note ?? null,
    };
    const nextSnap = { accessibility: nextAcc, note: nextNote };
    if (JSON.stringify(prevSnap) !== JSON.stringify(nextSnap)) {
      target.transport = {
        ...(target.transport ?? {}),
        [mode]: nextSnap,
      };
      recordDiff(
        EXCEL_SHEET_NAMES.TRANSPORT,
        rId,
        `transport.${mode}`,
        prevSnap,
        nextSnap,
        'update',
      );
    }

    if (summaryAct.kind === 'clear' && target.travelSummary) {
      const prev = target.travelSummary;
      target.travelSummary = null;
      recordDiff(EXCEL_SHEET_NAMES.TRANSPORT, rId, 'travelSummary', prev, null, 'clear');
    } else if (summaryAct.kind === 'value' && summaryAct.value !== (target.travelSummary ?? null)) {
      const prev = target.travelSummary ?? null;
      target.travelSummary = summaryAct.value;
      recordDiff(
        EXCEL_SHEET_NAMES.TRANSPORT,
        rId,
        'travelSummary',
        prev,
        summaryAct.value,
        'update',
      );
    }
  }

  // =========================================================================
  // 8. Parse Sheet 08: 08_照片與授權 (block pending_review & invalid URLs)
  // =========================================================================
  const s08 = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.PHOTOS);
  for (const row of readSheetRows(s08)) {
    const rNum = row.rowNumber;
    const rId = extractExcelCellText(row.cells['restaurantId']);
    const target = mergedById.get(rId);
    if (!target) continue;

    const scope =
      extractExcelCellText(row.cells['scope']) ||
      extractExcelCellText(row.cells['photoScope']) ||
      'gallery';
    const photoId = extractExcelCellText(row.cells['photoId']);
    const photoType =
      extractExcelCellText(row.cells['type']) || extractExcelCellText(row.cells['photoType']);
    const url = extractExcelCellText(row.cells['url']);
    const alt = extractExcelCellText(row.cells['alt']);
    const source = extractExcelCellText(row.cells['source']);
    const licenseStatus = extractExcelCellText(row.cells['licenseStatus']);
    const capturedAt = extractExcelCellText(row.cells['capturedAt']) || null;

    if (!photoId || !url || !alt || !source) {
      errors.push({
        severity: 'error',
        code: 'PHOTO_INCOMPLETE',
        sheet: EXCEL_SHEET_NAMES.PHOTOS,
        row: rNum,
        target: `${rId}.${photoId || '(missing)'}`,
        message: '照片列缺少必填欄位（photoId / url / alt / source）',
      });
      continue;
    }

    if (
      !PhotoLicenseStatusSchema.safeParse(licenseStatus).success ||
      licenseStatus === 'pending_review'
    ) {
      errors.push({
        severity: 'error',
        code: 'PHOTO_LICENSE_UNAPPROVED',
        sheet: EXCEL_SHEET_NAMES.PHOTOS,
        row: rNum,
        target: `${rId}.${photoId}`,
        message: `照片授權狀態為「${licenseStatus}」，未通過授權審查禁止寫入正式資料`,
      });
      continue;
    }

    if (!(url.startsWith('https://') || url.startsWith('/'))) {
      errors.push({
        severity: 'error',
        code: 'PHOTO_URL_INVALID',
        sheet: EXCEL_SHEET_NAMES.PHOTOS,
        row: rNum,
        target: `${rId}.${photoId}`,
        message: `照片網址必須為 https:// 或站內相對路徑 /...：${url}`,
      });
      continue;
    }

    const photoObj: RestaurantPhoto = {
      id: photoId,
      url,
      type: (['storefront', 'interior', 'food', 'menu'].includes(photoType)
        ? photoType
        : 'storefront') as RestaurantPhoto['type'],
      alt,
      source,
      licenseStatus: PhotoLicenseStatusSchema.parse(licenseStatus),
      capturedAt,
    };

    if (scope === 'menu') {
      if (!target.menu) {
        target.menu = { items: [], menuPhotos: [], lastVerifiedAt: todayIso };
      }
      const existingPhoto = target.menu.menuPhotos.find((p) => p.id === photoId);
      if (!existingPhoto) {
        target.menu.menuPhotos.push(photoObj);
        recordDiff(
          EXCEL_SHEET_NAMES.PHOTOS,
          rId,
          `menu.menuPhotos.${photoId}`,
          null,
          photoObj,
          'add',
        );
      }
    } else {
      const existingPhoto = target.photos.find((p) => p.id === photoId);
      if (!existingPhoto) {
        target.photos.push(photoObj);
        recordDiff(EXCEL_SHEET_NAMES.PHOTOS, rId, `photos.${photoId}`, null, photoObj, 'add');
      }
    }
  }

  // =========================================================================
  // 9. Parse Sheet 09: 09_資料來源 (sources + fieldSources field-level provenance)
  // =========================================================================
  const s09 = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.SOURCES);
  for (const row of readSheetRows(s09)) {
    const rNum = row.rowNumber;
    const rId = extractExcelCellText(row.cells['restaurantId']);
    const target = mergedById.get(rId);
    if (!target) continue;

    const targetField = extractExcelCellText(row.cells['targetField']) || '整體';
    const recordKind = (
      extractExcelCellText(row.cells['recordKind']) || 'source_url'
    ).toLowerCase();
    const label = extractExcelCellText(row.cells['sourceLabel']);
    const type = extractExcelCellText(row.cells['sourceType']);
    const verStatusRaw = extractExcelCellText(row.cells['verificationStatus']);
    const url = extractExcelCellText(row.cells['url']) || null;
    const publishedAt = extractExcelCellText(row.cells['publishedAt']) || null;
    const checkedAt = extractExcelCellText(row.cells['checkedAt']) || null;
    const usageNote = extractExcelCellText(row.cells['usageNote']) || null;

    if (recordKind === 'field_audit' && targetField && targetField !== '整體') {
      const parsedVer = VerificationStatusSchema.safeParse(verStatusRaw || 'unverified');
      if (!parsedVer.success) {
        errors.push({
          severity: 'error',
          code: 'INVALID_ENUM',
          sheet: EXCEL_SHEET_NAMES.SOURCES,
          row: rNum,
          target: `${rId}.fieldSources.${targetField}`,
          message: `欄位查證狀態無效：${verStatusRaw}`,
        });
        continue;
      }
      const existingFp = target.provenance.fieldSources?.[targetField];
      const nextFp = {
        verificationStatus: parsedVer.data,
        lastVerifiedAt:
          checkedAt && IsoDateSchema.safeParse(checkedAt).success
            ? checkedAt
            : (existingFp?.lastVerifiedAt ?? null),
        sourceLabel: label || existingFp?.sourceLabel || null,
        note: usageNote ?? existingFp?.note ?? null,
      };
      const existingNorm = existingFp
        ? {
            verificationStatus: existingFp.verificationStatus,
            lastVerifiedAt: existingFp.lastVerifiedAt ?? null,
            sourceLabel: existingFp.sourceLabel ?? null,
            note: existingFp.note ?? null,
          }
        : null;
      if (JSON.stringify(existingNorm) !== JSON.stringify(nextFp)) {
        if (
          (target.coordinateSource === 'verified_place' && targetField === 'coordinates') ||
          (existingFp?.verificationStatus === 'field_verified' &&
            VERIFICATION_RANK[parsedVer.data] < VERIFICATION_RANK.field_verified)
        ) {
          warnings.push({
            severity: 'warning',
            code: 'PROTECTED_FIELD_SKIP',
            sheet: EXCEL_SHEET_NAMES.SOURCES,
            row: rNum,
            target: `${rId}.fieldSources.${targetField}`,
            message: `欄位 ${targetField} 已受查證保護，略過覆寫`,
          });
        } else {
          if (!target.provenance.fieldSources) target.provenance.fieldSources = {};
          target.provenance.fieldSources[targetField] = nextFp;
          recordDiff(
            EXCEL_SHEET_NAMES.SOURCES,
            rId,
            `provenance.fieldSources.${targetField}`,
            existingNorm,
            nextFp,
            existingNorm ? 'update' : 'add',
          );
        }
      }
      continue;
    }

    if (!label) continue;
    const parsedSrc = SourceRecordSchema.safeParse({
      label,
      type: type || 'public_directory',
      targetField: targetField === '整體' ? null : targetField,
      url,
      publishedAt,
      checkedAt,
      usageNote,
    });
    if (!parsedSrc.success) continue;

    const existingSrc = target.provenance.sources.find(
      (s) => s.label === parsedSrc.data.label && (s.url ?? null) === (parsedSrc.data.url ?? null),
    );
    if (!existingSrc) {
      target.provenance.sources.push(parsedSrc.data);
      recordDiff(
        EXCEL_SHEET_NAMES.SOURCES,
        rId,
        'provenance.sources',
        null,
        parsedSrc.data.label,
        'add',
      );
    } else if (
      (parsedSrc.data.targetField ?? null) !== (existingSrc.targetField ?? null) &&
      parsedSrc.data.targetField
    ) {
      const prevField = existingSrc.targetField ?? null;
      existingSrc.targetField = parsedSrc.data.targetField;
      recordDiff(
        EXCEL_SHEET_NAMES.SOURCES,
        rId,
        `provenance.sources.${label}.targetField`,
        prevField,
        parsedSrc.data.targetField,
        'update',
      );
    }
  }

  // =========================================================================
  // 10. Parse Sheet 10: 10_候選餐廳 (coords, confirmedZone, verifiedAt, reviewStatus, promoteRequest, reviewNotes)
  // =========================================================================
  const s10 = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.CANDIDATES);
  for (const row of readSheetRows(s10)) {
    const rNum = row.rowNumber;
    const name = extractExcelCellText(row.cells['name']);
    if (!name) continue;
    const candidateZone = extractExcelCellText(row.cells['candidateZone']) || 'unclassified';
    const status = extractExcelCellText(row.cells['status']) || 'pending_field_check';
    const addressHint = extractExcelCellText(row.cells['addressHint']) || null;
    const phone = extractExcelCellText(row.cells['phone']) || null;
    const hoursHint = extractExcelCellText(row.cells['hoursHint']) || null;
    const orderingUrl = extractExcelCellText(row.cells['orderingUrl']) || null;
    const sourceHint = extractExcelCellText(row.cells['sourceHint']) || null;
    const reasonNotPublished = extractExcelCellText(row.cells['reasonNotPublished']) || null;

    const lngText = extractExcelCellText(row.cells['lng']);
    const latText = extractExcelCellText(row.cells['lat']);
    let incomingCoords: { lng: number; lat: number } | null = null;
    if (lngText || latText) {
      const lngVal = Number(lngText);
      const latVal = Number(latText);
      if (
        !Number.isFinite(lngVal) ||
        !Number.isFinite(latVal) ||
        lngVal < 118 ||
        lngVal > 123 ||
        latVal < 21 ||
        latVal > 26.5
      ) {
        errors.push({
          severity: 'error',
          code: 'INVALID_CANDIDATE_COORDS',
          sheet: EXCEL_SHEET_NAMES.CANDIDATES,
          row: rNum,
          target: name,
          message: `候選餐廳座標超出台灣範圍或格式錯誤：(lng=${lngText}, lat=${latText})`,
        });
        continue;
      }
      incomingCoords = { lng: lngVal, lat: latVal };
    }

    const confirmedZone = extractExcelCellText(row.cells['confirmedZone']) || null;
    if (confirmedZone && !CampusZoneSchema.safeParse(confirmedZone).success) {
      errors.push({
        severity: 'error',
        code: 'INVALID_ENUM',
        sheet: EXCEL_SHEET_NAMES.CANDIDATES,
        row: rNum,
        target: `${name}.confirmedZone`,
        message: `候選餐廳 confirmedZone 無效：${confirmedZone}`,
      });
      continue;
    }

    const verifiedAt = extractExcelCellText(row.cells['verifiedAt']) || null;
    if (verifiedAt && !ISO_DATE_RE.test(verifiedAt)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_DATE',
        sheet: EXCEL_SHEET_NAMES.CANDIDATES,
        row: rNum,
        target: `${name}.verifiedAt`,
        message: `候選餐廳 verifiedAt 必須為 YYYY-MM-DD：${verifiedAt}`,
      });
      continue;
    }

    const reviewStatus = extractExcelCellText(row.cells['reviewStatus']) || null;
    const promoteRequest = extractExcelCellText(row.cells['promoteRequest']) || null;
    const reviewNotes = extractExcelCellText(row.cells['reviewNotes']) || null;

    // Promotion request never auto-publishes; it flags PO review cleanly
    if (promoteRequest && promoteRequest !== 'N') {
      warnings.push({
        severity: 'warning',
        code: 'CANDIDATE_PROMOTION_PENDING_PO',
        sheet: EXCEL_SHEET_NAMES.CANDIDATES,
        row: rNum,
        target: name,
        message: `候選餐廳「${name}」已標記升格狀態「${promoteRequest}」，為維護資料安全不會自動公開；請由產品負責人確認後移入 02_餐廳總表 並設 poApprovedPublish=Y`,
      });
    }

    const rawCandidateId = extractExcelCellText(row.cells['candidateId']);
    const existingCand =
      (rawCandidateId
        ? mergedCandidatesFile.candidates.find((c) => c.candidateId === rawCandidateId)
        : undefined) ?? mergedCandidatesFile.candidates.find((c) => c.name === name);
    if (!existingCand) {
      const assignedCandidateId = rawCandidateId || generateCandidateId(name, candidateZone);
      mergedCandidatesFile.candidates.push({
        candidateId: assignedCandidateId,
        name,
        candidateZone,
        status,
        knownInfo: { addressHint, phone, hoursHint, orderingUrl, sourceHint },
        ...(incomingCoords ? { coordinates: incomingCoords } : {}),
        ...(confirmedZone ? { confirmedZone } : {}),
        ...(verifiedAt ? { verifiedAt } : {}),
        ...(reviewStatus && reviewStatus !== 'pending_review' ? { reviewStatus } : {}),
        ...(promoteRequest && promoteRequest !== 'N' ? { promoteRequest } : {}),
        ...(reviewNotes ? { reviewNotes } : {}),
        reasonNotPublished,
      });
      updatedCandidates += 1;
      diffs.push({
        sheet: EXCEL_SHEET_NAMES.CANDIDATES,
        restaurantId: assignedCandidateId,
        field: 'candidate',
        oldValue: null,
        newValue: status,
        action: 'add',
      });
    } else {
      if (!existingCand.candidateId) {
        existingCand.candidateId =
          rawCandidateId || generateCandidateId(existingCand.name, existingCand.candidateZone);
      }
      const prevInfo = existingCand.knownInfo ?? {};
      const norm = (val: string | null | undefined): string | null =>
        val && val.trim().length > 0 ? val.trim() : null;

      const changedFields: Array<{ field: string; oldVal: unknown; newVal: unknown }> = [];
      const checkField = (
        field: string,
        oldVal: string | null | undefined,
        incomingVal: string | null,
      ) => {
        if (incomingVal !== null && norm(oldVal) !== incomingVal) {
          changedFields.push({ field, oldVal: norm(oldVal), newVal: incomingVal });
        }
      };

      checkField('candidateZone', existingCand.candidateZone, candidateZone);
      checkField('status', existingCand.status, status);
      checkField('knownInfo.addressHint', prevInfo.addressHint, addressHint);
      checkField('knownInfo.phone', prevInfo.phone, phone);
      checkField('knownInfo.hoursHint', prevInfo.hoursHint, hoursHint);
      checkField('knownInfo.orderingUrl', prevInfo.orderingUrl, orderingUrl);
      checkField('knownInfo.sourceHint', prevInfo.sourceHint, sourceHint);
      checkField('confirmedZone', existingCand.confirmedZone, confirmedZone);
      checkField('verifiedAt', existingCand.verifiedAt, verifiedAt);
      if (reviewStatus && norm(existingCand.reviewStatus ?? 'pending_review') !== reviewStatus) {
        changedFields.push({
          field: 'reviewStatus',
          oldVal: existingCand.reviewStatus ?? 'pending_review',
          newVal: reviewStatus,
        });
      }
      if (promoteRequest && norm(existingCand.promoteRequest ?? 'N') !== promoteRequest) {
        changedFields.push({
          field: 'promoteRequest',
          oldVal: existingCand.promoteRequest ?? 'N',
          newVal: promoteRequest,
        });
      }
      checkField('reviewNotes', existingCand.reviewNotes, reviewNotes);
      checkField('reasonNotPublished', existingCand.reasonNotPublished, reasonNotPublished);

      if (
        incomingCoords &&
        JSON.stringify(existingCand.coordinates ?? null) !== JSON.stringify(incomingCoords)
      ) {
        changedFields.push({
          field: 'coordinates',
          oldVal: existingCand.coordinates ?? null,
          newVal: incomingCoords,
        });
      }

      if (changedFields.length > 0) {
        existingCand.candidateZone = candidateZone;
        existingCand.status = status;
        existingCand.knownInfo = {
          ...prevInfo,
          ...(addressHint !== null ? { addressHint } : {}),
          ...(phone !== null ? { phone } : {}),
          ...(hoursHint !== null ? { hoursHint } : {}),
          ...(orderingUrl !== null ? { orderingUrl } : {}),
          ...(sourceHint !== null ? { sourceHint } : {}),
        };
        if (incomingCoords) existingCand.coordinates = incomingCoords;
        if (confirmedZone !== null) existingCand.confirmedZone = confirmedZone;
        if (verifiedAt !== null) existingCand.verifiedAt = verifiedAt;
        if (reviewStatus !== null && reviewStatus !== 'pending_review') {
          existingCand.reviewStatus = reviewStatus;
        }
        if (promoteRequest !== null && promoteRequest !== 'N') {
          existingCand.promoteRequest = promoteRequest;
        }
        if (reviewNotes !== null) existingCand.reviewNotes = reviewNotes;
        if (reasonNotPublished !== null) {
          existingCand.reasonNotPublished = reasonNotPublished;
        }
        updatedCandidates += 1;
        for (const ch of changedFields) {
          diffs.push({
            sheet: EXCEL_SHEET_NAMES.CANDIDATES,
            restaurantId: name,
            field: ch.field,
            oldValue: ch.oldVal,
            newValue: ch.newVal,
            action: 'update',
          });
        }
      }
    }
  }

  // =========================================================================
  // 11. Parse Sheet 11: 11_歇業與排除
  // =========================================================================
  const s11 = input.workbook.getWorksheet(EXCEL_SHEET_NAMES.CLOSED);
  for (const row of readSheetRows(s11)) {
    const name = extractExcelCellText(row.cells['name']);
    const reason = extractExcelCellText(row.cells['reason']);
    if (!name || !reason) continue;
    if (!mergedCandidatesFile.excludedClosed.some((ex) => ex.name === name)) {
      mergedCandidatesFile.excludedClosed.push({
        name,
        addressHint: extractExcelCellText(row.cells['addressHint']) || null,
        checkedAt: extractExcelCellText(row.cells['checkedAt']) || todayIso,
        reason,
      });
      addedClosed += 1;
      diffs.push({
        sheet: EXCEL_SHEET_NAMES.CLOSED,
        restaurantId: name,
        field: 'excludedClosed',
        oldValue: null,
        newValue: name,
        action: 'add',
      });
    }
  }

  // =========================================================================
  // 12. Full dataset post-validation using existing production validator!
  // =========================================================================
  const postValidation = validateRestaurantDataset({
    diningZonesRaw: input.diningZones,
    restaurantsRaw: mergedRestaurants,
    now,
  });

  for (const err of postValidation.errors) {
    errors.push({
      severity: 'error',
      code: err.code,
      sheet: 'POST_VALIDATION',
      row: 0,
      target: err.target,
      message: err.message,
    });
  }

  return {
    canApply: errors.length === 0 && postValidation.valid,
    metadata: {
      excelSchemaVersion,
      exportedAt,
      excelDataHash,
      currentDataHash,
      hashMatched,
    },
    diffs,
    errors,
    warnings,
    routedToCandidates,
    tagProposals,
    mergedRestaurants,
    mergedCandidatesFile,
    postValidation,
    stats: {
      updatedRestaurants: updatedRestaurantIds.size,
      addedRestaurants: addedRestaurantIds.size,
      routedCandidates: routedToCandidates.length,
      updatedCandidates,
      addedClosed,
      totalDiffs: diffs.length,
    },
  };
}
