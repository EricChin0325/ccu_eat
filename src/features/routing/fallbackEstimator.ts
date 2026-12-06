import type { Coordinates } from '../restaurants/data/schema.ts';
import {
  haversineDistanceMeters,
  isInsideCampusInterior,
  isWithinRoutingServiceArea,
  loadCampusRoutingOverlay,
} from './campusOverlay.ts';
import type { RoadTargetPoint } from './graphEngine.ts';
import type {
  CampusRoutingOverlay,
  ScooterParkingId,
  TravelEstimate,
  TravelMode,
} from './types.ts';

/**
 * Honest fallback estimator when the static road graph has not loaded or failed to fetch.
 * - Strictly distinguishes `straight_line_only` (out of service area) vs `rough_estimate` (detour-factored).
 * - Still respects CCU's campus no-motorcycle policy for on-campus origins/destinations.
 */
export function computeFallbackTravelEstimates(
  origin: Coordinates,
  mode: TravelMode,
  scooterParkingId: ScooterParkingId,
  targets: readonly RoadTargetPoint[],
  overlay: CampusRoutingOverlay = loadCampusRoutingOverlay(),
): Record<string, TravelEstimate> {
  const results: Record<string, TravelEstimate> = {};
  const params = overlay.modelParameters;
  const withinArea = isWithinRoutingServiceArea(origin, overlay);

  if (!withinArea) {
    for (const target of targets) {
      const straight = Math.round(haversineDistanceMeters(origin, target.coordinates));
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'straight_line_only',
        distanceMeters: null,
        durationMinutes: null,
        straightLineMeters: straight,
        basisLabel: '超出服務範圍（僅直線參考）',
        detailNote: '目前出發位置超出中正大學周邊道路計算服務範圍，僅提供純直線距離參考。',
      };
    }
    return results;
  }

  const originInCampus = isInsideCampusInterior(origin, overlay);
  const detour = params.roughFallbackDetourFactor;

  for (const target of targets) {
    const straight = Math.round(haversineDistanceMeters(origin, target.coordinates));
    const destInCampus = isInsideCampusInterior(target.coordinates, overlay);

    if (mode === 'walking') {
      const estDist = Math.max(1, Math.round(straight * detour));
      const estMin = Math.max(1, Math.round(estDist / (params.walkingKmh / 3.6) / 60));
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'rough_estimate',
        distanceMeters: estDist,
        durationMinutes: estMin,
        straightLineMeters: straight,
        basisLabel: '粗略估算（路網未載入）',
        detailNote: `道路圖資暫未載入，以直線距離乘以曲折係數 ${detour} 與步行速率推估，非實際道路距離。`,
      };
      continue;
    }

    if (mode === 'ebike') {
      const estDist = Math.max(1, Math.round(straight * detour));
      const avgKmh =
        originInCampus || destInCampus ? params.ebikeCampusLaneKmh : params.ebikeOutsideKmh;
      const estMin = Math.max(1, Math.round(estDist / (avgKmh / 3.6) / 60));
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'rough_estimate',
        distanceMeters: estDist,
        durationMinutes: estMin,
        straightLineMeters: straight,
        basisLabel: '粗略估算（路網未載入）',
        detailNote: `道路圖資暫未載入，以直線距離乘以曲折係數 ${detour} 粗略估算（校內紅磚道實際須牽行）。`,
      };
      continue;
    }

    // Scooter fallback still honours CCU campus policy
    if (originInCampus && destInCampus) {
      const estDist = Math.max(1, Math.round(straight * detour));
      const estMin = Math.max(1, Math.round(estDist / (params.walkingKmh / 3.6) / 60));
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'campus_walk_override',
        distanceMeters: estDist,
        durationMinutes: estMin,
        straightLineMeters: straight,
        basisLabel: '粗略估算（校內改計步行）',
        detailNote: '起迄皆在校內禁行機車區，於路網未載入期間暫以曲折直線改估步行時間。',
      };
      continue;
    }

    const selectedLot =
      scooterParkingId === 'auto_nearest_reference'
        ? null
        : (overlay.motorcycleParkingLots.find((l) => l.id === scooterParkingId) ?? null);
    const estDist = Math.max(1, Math.round(straight * detour));
    const baseRideSec = estDist / (params.scooterMinorKmh / 3.6);
    const transferExtraSec =
      originInCampus || destInCampus ? params.scooterParkingPickupSeconds + 240 : 0;
    const estMin = Math.max(1, Math.round((baseRideSec + transferExtraSec) / 60));

    results[target.id] = {
      restaurantId: target.id,
      mode,
      status: 'rough_estimate',
      distanceMeters: estDist,
      durationMinutes: estMin,
      straightLineMeters: straight,
      basisLabel:
        originInCampus || destInCampus ? '粗略估算（含校內外轉乘假設）' : '粗略估算（路網未載入）',
      detailNote: `道路圖資暫未載入，以直線距離乘以曲折係數 ${detour} 粗略估算${selectedLot ? `（指定停車場：${selectedLot.name}）` : ''}。`,
      parkingLotId: selectedLot?.id,
      parkingLotName: selectedLot?.name,
    };
  }

  return results;
}
