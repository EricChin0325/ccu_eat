import {
  DiningZoneSchema,
  RestaurantSchema,
  type DiningZone,
  type Restaurant,
} from '../data/schema.ts';
import {
  CCU_SERVICE_AREA_BOUNDS,
  classifyRestaurantZone,
  distanceMeters,
  isWithinBounds,
} from './zoneClassification.ts';
import { DEFAULT_FRESHNESS_THRESHOLD_DAYS, evaluateDataFreshness } from './freshness.ts';
import { getPublicMealRange, isPublicPriceSource } from './pricePolicy.ts';

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  target: string;
  message: string;
}

export interface DatasetValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  stats: {
    diningZoneCount: number;
    restaurantCount: number;
    byZone: Record<string, number>;
    verifiedCount: number;
    staleCount: number;
  };
}

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s()（）\-－_·・]/g, '')
    .trim();
}

function isTaiwanLngLat(lng: number, lat: number): boolean {
  return lng >= 118 && lng <= 123 && lat >= 21 && lat <= 26.5;
}

/**
 * Pure, comprehensive validator for CCU Eats production data (`data/restaurants.json` + `data/dining-zones.json`).
 * Strictly separates fatal Errors from informational/review Warnings.
 */
export function validateRestaurantDataset(input: {
  diningZonesRaw: unknown;
  restaurantsRaw: unknown;
  now?: Date;
  freshnessThresholdDays?: number;
  allowEmptyProduction?: boolean;
}): DatasetValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const now = input.now ?? new Date();
  const freshnessThresholdDays = input.freshnessThresholdDays ?? DEFAULT_FRESHNESS_THRESHOLD_DAYS;

  // 1. Validate dining-zones.json
  const diningZones: DiningZone[] = [];
  const seenZoneIds = new Set<string>();

  if (!Array.isArray(input.diningZonesRaw)) {
    errors.push({
      severity: 'error',
      code: 'ZONES_NOT_ARRAY',
      target: 'dining-zones.json',
      message: 'dining-zones.json 必須為 JSON 陣列',
    });
  } else {
    input.diningZonesRaw.forEach((entry, idx) => {
      const parsed = DiningZoneSchema.safeParse(entry);
      if (!parsed.success) {
        errors.push({
          severity: 'error',
          code: 'ZONE_SCHEMA_INVALID',
          target: `dining-zones[${idx}]`,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        });
        return;
      }

      const zone = parsed.data;
      if (seenZoneIds.has(zone.zoneId)) {
        errors.push({
          severity: 'error',
          code: 'ZONE_DUPLICATE_ID',
          target: zone.zoneId,
          message: `重複的生活圈 zoneId: ${zone.zoneId}`,
        });
      }
      seenZoneIds.add(zone.zoneId);

      // Verify GeoJSON [lng, lat] coordinate order (not swapped [lat, lng])
      const outerRing = zone.geometry.coordinates[0] ?? [];
      for (const pos of outerRing) {
        if (!isTaiwanLngLat(pos[0], pos[1])) {
          errors.push({
            severity: 'error',
            code: 'ZONE_GEOJSON_COORD_ORDER',
            target: zone.zoneId,
            message: `生活圈幾何座標 [${pos[0]}, ${pos[1]}] 不在嘉義／台灣經緯度範圍，請確認是否為 [lng, lat] 順序`,
          });
          break;
        }
      }

      diningZones.push(zone);
    });
  }

  // 2. Validate restaurants.json
  const restaurants: Restaurant[] = [];
  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();
  const byZone: Record<string, number> = {};
  let staleCount = 0;

  if (!Array.isArray(input.restaurantsRaw)) {
    errors.push({
      severity: 'error',
      code: 'RESTAURANTS_NOT_ARRAY',
      target: 'restaurants.json',
      message: 'restaurants.json 必須為 JSON 陣列',
    });
  } else {
    if (input.restaurantsRaw.length === 0 && !input.allowEmptyProduction) {
      warnings.push({
        severity: 'warning',
        code: 'PRODUCTION_EMPTY',
        target: 'restaurants.json',
        message: '正式餐廳資料集目前為空陣列',
      });
    }

    input.restaurantsRaw.forEach((entry, idx) => {
      const parsed = RestaurantSchema.safeParse(entry);
      if (!parsed.success) {
        const rawId =
          typeof entry === 'object' && entry !== null && 'id' in entry
            ? String((entry as { id: unknown }).id)
            : `restaurants[${idx}]`;
        errors.push({
          severity: 'error',
          code: 'RESTAURANT_SCHEMA_INVALID',
          target: rawId,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        });
        return;
      }

      const r = parsed.data;
      const target = `${r.id} (${r.name})`;

      // Fatal: no mock data in production dataset
      if (r.isMockData) {
        errors.push({
          severity: 'error',
          code: 'MOCK_IN_PRODUCTION',
          target,
          message: '正式資料集禁止混入 isMockData: true 模擬資料',
        });
      }

      // Fatal: unique id & slug
      if (seenIds.has(r.id)) {
        errors.push({
          severity: 'error',
          code: 'DUPLICATE_ID',
          target,
          message: `重複的餐廳 id: ${r.id}`,
        });
      }
      seenIds.add(r.id);

      if (seenSlugs.has(r.slug)) {
        errors.push({
          severity: 'error',
          code: 'DUPLICATE_SLUG',
          target,
          message: `重複的餐廳 slug: ${r.slug}`,
        });
      }
      seenSlugs.add(r.slug);

      // Fatal: coordinates inside CCU extended service area and valid Taiwan [lng, lat]
      if (!isTaiwanLngLat(r.coordinates.lng, r.coordinates.lat)) {
        errors.push({
          severity: 'error',
          code: 'COORDS_INVALID_ORDER',
          target,
          message: `座標 (${r.coordinates.lng}, ${r.coordinates.lat}) 非台灣經緯度，請確認 lng/lat 是否顛倒`,
        });
      } else if (!isWithinBounds(r.coordinates, CCU_SERVICE_AREA_BOUNDS)) {
        errors.push({
          severity: 'error',
          code: 'COORDS_OUT_OF_CCU_BOUNDS',
          target,
          message: `座標 (${r.coordinates.lng}, ${r.coordinates.lat}) 超出中正大學延伸生活圈服務範圍`,
        });
      }

      // Fatal: publication minimum criteria (Section 6.4)
      if (!r.address) {
        errors.push({
          severity: 'error',
          code: 'MISSING_ADDRESS',
          target,
          message: '正式上架餐廳缺少已查證地址（若尚未確認請移至 data/candidates/）',
        });
      }
      if (r.operatingStatus === 'permanently_closed') {
        errors.push({
          severity: 'error',
          code: 'PERMANENTLY_CLOSED_IN_PRODUCTION',
          target,
          message: '已永久歇業之店家不應置於正式公開餐廳清單',
        });
      }
      // Publication quality recommendation: curated concise displayName for map & home list
      if (!r.displayName || r.displayName.trim().length === 0) {
        warnings.push({
          severity: 'warning',
          code: 'MISSING_DISPLAY_NAME',
          target,
          message: '缺少人工設定的精簡顯示名稱 (displayName)，目前將暫以正式完整名稱顯示',
        });
      }
      if (r.provenance.verificationStatus === 'conflict') {
        errors.push({
          severity: 'error',
          code: 'CONFLICT_IN_PRODUCTION',
          target,
          message: '資料狀態為 conflict（存在來源衝突），應移至 data/candidates/ 待覆核',
        });
      }
      if (!r.provenance.lastVerifiedAt) {
        errors.push({
          severity: 'error',
          code: 'MISSING_VERIFIED_DATE',
          target,
          message: '正式上架餐廳缺少 provenance.lastVerifiedAt 查證日期',
        });
      }
      if (r.provenance.sources.length === 0) {
        errors.push({
          severity: 'error',
          code: 'MISSING_SOURCES',
          target,
          message: '正式上架餐廳至少需記錄 1 筆可追溯資料來源（provenance.sources）',
        });
      }

      // Fatal: zoneAssignment consistency
      if (r.zoneAssignment && r.zoneAssignment.zoneId !== r.zone) {
        errors.push({
          severity: 'error',
          code: 'ZONE_ASSIGNMENT_MISMATCH',
          target,
          message: `zone (${r.zone}) 與 zoneAssignment.zoneId (${r.zoneAssignment.zoneId}) 不一致`,
        });
      }

      // Fatal: Strict In-Store Actual Price Policy (zero delivery / outdated / AI prices in public data)
      if (
        r.pricing?.typicalMealRange &&
        !isPublicPriceSource(r.pricing.typicalMealRange.priceSource)
      ) {
        errors.push({
          severity: 'error',
          code: 'PROHIBITED_PUBLIC_PRICE_SOURCE',
          target,
          message: `公開一般一餐價位來源「${r.pricing.typicalMealRange.priceSource}」不符店內實價政策（外送平台／過期菜單／AI 推估禁止公開，請移至內部研究區）`,
        });
      }
      if (r.typicalMealPrice && !getPublicMealRange(r)) {
        errors.push({
          severity: 'error',
          code: 'PROHIBITED_LEGACY_UNVERIFIED_PRICE',
          target,
          message:
            '不可於正式資料僅保留未標示店內來源的 typicalMealPrice，請透過 pricing.typicalMealRange 填寫合規店內價格或留空',
        });
      }
      if (r.pricing?.minItemPrice != null && !r.pricing.typicalMealRange) {
        // minItemPrice without a public-eligible meal range must also not sneak in delivery pricing
        const hasPublicMenuPrice =
          r.menu?.items.some(
            (item) => item.price !== null && isPublicPriceSource(item.priceSource),
          ) ?? false;
        if (!hasPublicMenuPrice) {
          errors.push({
            severity: 'error',
            code: 'UNVERIFIED_MIN_ITEM_PRICE',
            target,
            message:
              'pricing.minItemPrice 缺乏合規店內價格來源佐證，請移至內部研究區或補齊店內來源',
          });
        }
      }
      if (r.menu) {
        const picks = r.menu.editorialItemIds ?? [];
        if (
          new Set(picks).size !== picks.length ||
          picks.some(
            (id) =>
              !r.menu?.items.some(
                (item) =>
                  item.id === id &&
                  (item.verificationStatus === 'web_verified' ||
                    item.verificationStatus === 'field_verified'),
              ),
          )
        ) {
          errors.push({
            severity: 'error',
            code: 'INVALID_EDITORIAL_PICKS',
            target,
            message: '編輯選餐須指向同店、可查證且不重複的品項',
          });
        }
        const menuItemIds = new Set<string>();
        for (const item of r.menu.items) {
          if (menuItemIds.has(item.id)) {
            errors.push({
              severity: 'error',
              code: 'DUPLICATE_MENU_ITEM_ID',
              target,
              message: `菜單內出現重複品項 id: ${item.id}`,
            });
          }
          menuItemIds.add(item.id);

          if (item.price !== null && !isPublicPriceSource(item.priceSource)) {
            errors.push({
              severity: 'error',
              code: 'PROHIBITED_MENU_ITEM_PRICE_SOURCE',
              target,
              message: `菜單品項「${item.name}」標示公開價格 $${item.price}，但 priceSource（${item.priceSource ?? '未填'}）不符店內實價政策`,
            });
          }

          if (item.isRecommended && item.verificationStatus !== 'field_verified') {
            errors.push({
              severity: 'error',
              code: 'UNVERIFIED_RECOMMENDED_ITEM',
              target,
              message: `菜單品項「${item.name}」尚未實地查證（verificationStatus=${item.verificationStatus ?? '未填'}），禁止標示為正式推薦（isRecommended）`,
            });
          }

          if (item.isSignature && item.verificationStatus !== 'field_verified') {
            errors.push({
              severity: 'error',
              code: 'UNVERIFIED_SIGNATURE_ITEM',
              target,
              message: `菜單品項「${item.name}」尚未實地查證（verificationStatus=${item.verificationStatus ?? '未填'}），禁止將外送平台或歷史食記品項標示為正式招牌（isSignature）`,
            });
          }

          if (
            item.description &&
            /外送平台人氣|人氣第\s*\d+|uber\s*eats.*人氣|foodpanda.*人氣/i.test(item.description)
          ) {
            errors.push({
              severity: 'error',
              code: 'DELIVERY_POPULARITY_CLAIM',
              target,
              message: `菜單品項「${item.name}」描述含外送平台人氣排名宣稱（「${item.description}」），不得公開為店內正式介紹`,
            });
          }
        }
      }

      if (r.signatureDishes.length > 0 && r.provenance.verificationStatus !== 'field_verified') {
        const hasFieldVerifiedMenu =
          r.menu?.items.some((i) => i.verificationStatus === 'field_verified') ?? false;
        if (!hasFieldVerifiedMenu) {
          warnings.push({
            severity: 'warning',
            code: 'UNVERIFIED_SIGNATURE_DISHES',
            target,
            message: `餐廳尚未完成實地菜單查證卻列有 ${r.signatureDishes.length} 筆 signatureDishes，請確認非未查證之外送或舊食記清單`,
          });
        }
      }

      // Fatal: photo license status check in production
      const allPhotos = [
        ...r.photos,
        ...(r.menu?.menuPhotos ?? []),
        ...(r.menu?.items.flatMap((i) => (i.photo ? [i.photo] : [])) ?? []),
      ];
      for (const photo of allPhotos) {
        if (photo.licenseStatus === 'pending_review') {
          errors.push({
            severity: 'error',
            code: 'PHOTO_UNVERIFIED_LICENSE',
            target,
            message: `圖片 ${photo.id} 授權狀態為 pending_review，不得發布於正式資料`,
          });
        }
      }

      // Warning: verify zone classification against geometry (skip if manual_override)
      if (diningZones.length > 0 && r.zoneAssignment?.method !== 'manual_override') {
        const classified = classifyRestaurantZone(
          { coordinates: r.coordinates, address: r.address },
          diningZones,
        );
        if (classified.assignment.zoneId !== r.zone) {
          warnings.push({
            severity: 'warning',
            code: 'ZONE_GEOMETRY_MISMATCH',
            target,
            message: `標記生活圈為 ${r.zone}，但幾何自動判定為 ${classified.assignment.zoneId}（${classified.note}）`,
          });
        } else if (classified.assignment.status === 'boundary_review') {
          warnings.push({
            severity: 'warning',
            code: 'ZONE_BOUNDARY_REVIEW',
            target,
            message: classified.note,
          });
        }
      }

      // Warning: freshness check (90-day tentative threshold)
      const freshness = evaluateDataFreshness(r, { now, thresholdDays: freshnessThresholdDays });
      if (freshness.isStale) {
        staleCount += 1;
        warnings.push({
          severity: 'warning',
          code: 'DATA_STALE',
          target,
          message: freshness.summary ?? '資料超過新鮮度門檻',
        });
      }

      // Warning: completeness tracking (non-blocking)
      if (!r.openingHours || r.openingHours.status === 'unknown') {
        warnings.push({
          severity: 'warning',
          code: 'HOURS_UNKNOWN',
          target,
          message: '營業時間待實地查證',
        });
      }
      if (!getPublicMealRange(r)) {
        warnings.push({
          severity: 'warning',
          code: 'PRICE_UNKNOWN',
          target,
          message: '店內實際消費價位待實地查證（不顯示外送平台價格）',
        });
      }
      if (r.provenance.conflictNotes.length > 0) {
        warnings.push({
          severity: 'warning',
          code: 'HAS_CONFLICT_NOTES',
          target,
          message: `待實地確認細節：${r.provenance.conflictNotes.join('；')}`,
        });
      }

      byZone[r.zone] = (byZone[r.zone] ?? 0) + 1;
      restaurants.push(r);
    });

    // Warning: potential duplicate detection across restaurants (same normalized name or ultra-close coords)
    for (let i = 0; i < restaurants.length; i += 1) {
      for (let j = i + 1; j < restaurants.length; j += 1) {
        const a = restaurants[i]!;
        const b = restaurants[j]!;
        const sameName = normalizeName(a.name) === normalizeName(b.name);
        const dist = distanceMeters(a.coordinates, b.coordinates);
        if (sameName) {
          warnings.push({
            severity: 'warning',
            code: 'POTENTIAL_DUPLICATE_NAME',
            target: `${a.id} vs ${b.id}`,
            message: `餐廳名稱高度相似（${a.name} / ${b.name}，距離約 ${dist.toFixed(0)}m）`,
          });
        } else if (dist < 6) {
          warnings.push({
            severity: 'warning',
            code: 'POTENTIAL_DUPLICATE_COORDS',
            target: `${a.id} vs ${b.id}`,
            message: `兩家餐廳座標相距僅 ${dist.toFixed(1)}m（${a.name} / ${b.name}），請確認門牌與點位`,
          });
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      diningZoneCount: diningZones.length,
      restaurantCount: restaurants.length,
      byZone,
      verifiedCount: restaurants.filter(
        (r) =>
          r.provenance.verificationStatus === 'field_verified' ||
          r.provenance.verificationStatus === 'web_verified',
      ).length,
      staleCount,
    },
  };
}
