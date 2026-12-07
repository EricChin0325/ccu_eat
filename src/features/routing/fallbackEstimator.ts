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
  MotorcycleParkingLot,
  ScooterParkingId,
  TravelEstimate,
  TravelMode,
} from './types.ts';

function selectFallbackParkingLots(
  overlay: CampusRoutingOverlay,
  scooterParkingId: ScooterParkingId,
): {
  lots: MotorcycleParkingLot[];
  isAssumedLot: boolean;
  isPermitTierUnconfirmed: boolean;
} {
  if (scooterParkingId !== 'auto_nearest_reference') {
    const selected = overlay.motorcycleParkingLots.find((l) => l.id === scooterParkingId);
    if (selected) {
      return {
        lots: [selected],
        isAssumedLot: false,
        isPermitTierUnconfirmed: false,
      };
    }
  }
  const universal = overlay.motorcycleParkingLots.filter(
    (l) =>
      l.permitTiers.includes('X') && l.permitTiers.includes('Y') && l.permitTiers.includes('Z'),
  );
  return {
    lots: universal.length > 0 ? universal : overlay.motorcycleParkingLots,
    isAssumedLot: true,
    isPermitTierUnconfirmed: true,
  };
}

/**
 * Honest fallback estimator when the static road graph has not loaded or failed to fetch.
 * - Strictly distinguishes `straight_line_only` (out of service area) vs `rough_estimate` (detour-factored).
 * - Still respects CCU's campus no-motorcycle policy and explicit parking lot geometry for multimodal legs.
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
        exactDistanceMeters: null,
        durationMinutes: null,
        durationSeconds: null,
        straightLineMeters: straight,
        basisLabel: '超出服務範圍（僅直線參考）',
        detailNote: '目前出發位置超出中正大學周邊道路計算服務範圍，僅提供純直線距離參考。',
      };
    }
    return results;
  }

  const originInCampus = isInsideCampusInterior(origin, overlay);
  const detour = params.roughFallbackDetourFactor;
  const walkMps = params.walkingKmh / 3.6;
  const scooterFallbackMps = params.scooterMinorKmh / 3.6;
  const { lots, isAssumedLot, isPermitTierUnconfirmed } = selectFallbackParkingLots(
    overlay,
    scooterParkingId,
  );

  for (const target of targets) {
    const rawStraight = haversineDistanceMeters(origin, target.coordinates);
    const straight = Math.round(rawStraight);
    const destInCampus = isInsideCampusInterior(target.coordinates, overlay);

    if (mode === 'walking') {
      const exactDist = Math.max(1, rawStraight * detour);
      const estDist = Math.max(1, Math.round(exactDist));
      const exactSec = exactDist / walkMps;
      const estMin = Math.max(1, Math.round(exactSec / 60));
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'rough_estimate',
        distanceMeters: estDist,
        exactDistanceMeters: exactDist,
        durationMinutes: estMin,
        durationSeconds: exactSec,
        straightLineMeters: straight,
        basisLabel: '粗略估算（路網未載入）',
        detailNote: `道路圖資暫未載入，以直線距離乘以曲折係數 ${detour} 與步行速率（${params.walkingKmh} km/h）推估，非實際道路距離。`,
      };
      continue;
    }

    if (mode === 'ebike') {
      const exactDist = Math.max(1, rawStraight * detour);
      const estDist = Math.max(1, Math.round(exactDist));
      const avgKmh =
        originInCampus || destInCampus ? params.ebikeCampusLaneKmh : params.ebikeOutsideKmh;
      const exactSec = exactDist / (avgKmh / 3.6);
      const estMin = Math.max(1, Math.round(exactSec / 60));
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'rough_estimate',
        distanceMeters: estDist,
        exactDistanceMeters: exactDist,
        durationMinutes: estMin,
        durationSeconds: exactSec,
        straightLineMeters: straight,
        basisLabel: '粗略估算（路網未載入）',
        detailNote: `道路圖資暫未載入，以直線距離乘以曲折係數 ${detour} 粗略估算（校內紅磚道實際須改以 ${params.ebikeDismountKmh} km/h 牽行）。`,
      };
      continue;
    }

    // Scooter Scenario 4: Inside -> Inside campus walk override (still a detour-factored rough estimate!)
    if (originInCampus && destInCampus) {
      const exactDist = Math.max(1, rawStraight * detour);
      const estDist = Math.max(1, Math.round(exactDist));
      const exactSec = exactDist / walkMps;
      const estMin = Math.max(1, Math.round(exactSec / 60));
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'rough_estimate',
        distanceMeters: estDist,
        exactDistanceMeters: exactDist,
        durationMinutes: estMin,
        durationSeconds: exactSec,
        straightLineMeters: straight,
        isCampusWalkOverride: true,
        basisLabel: '粗略估算（校內改計步行）',
        detailNote:
          '起迄皆在校內禁行機車區，於路網未載入期間暫以曲折直線改估步行時間（非正式道路計算）。',
      };
      continue;
    }

    // Scooter Scenario 1: Outside -> Outside direct fallback
    if (!originInCampus && !destInCampus) {
      const exactDist = Math.max(1, rawStraight * detour);
      const estDist = Math.max(1, Math.round(exactDist));
      const exactSec = exactDist / scooterFallbackMps;
      const estMin = Math.max(1, Math.round(exactSec / 60));
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'rough_estimate',
        distanceMeters: estDist,
        exactDistanceMeters: exactDist,
        durationMinutes: estMin,
        durationSeconds: exactSec,
        straightLineMeters: straight,
        basisLabel: '粗略估算（路網未載入）',
        detailNote: `道路圖資暫未載入，以直線距離乘以曲折係數 ${detour} 與機車巷弄基準速率（${params.scooterMinorKmh} km/h）粗略估算。`,
      };
      continue;
    }

    // Scooter Scenarios 2 & 3: Multimodal via explicitly selected lot (or X/Y/Z universal reference lot)
    const isOutFromCampus = originInCampus && !destInCampus;
    const overheadSec = isOutFromCampus
      ? params.scooterParkingPickupSeconds
      : params.scooterParkingDropSeconds;

    let bestSec = Infinity;
    let bestPick: {
      lot: MotorcycleParkingLot;
      walkExactM: number;
      walkSec: number;
      rideExactM: number;
      rideSec: number;
    } | null = null;

    for (const lot of lots) {
      const lotInternalM = haversineDistanceMeters(lot.walkAccessPoint, lot.scooterAccessPoint);
      const walkExternalM = isOutFromCampus
        ? haversineDistanceMeters(origin, lot.walkAccessPoint) * detour
        : haversineDistanceMeters(lot.walkAccessPoint, target.coordinates) * detour;
      const walkExactM = Math.max(1, walkExternalM + lotInternalM);
      const rideExactM = Math.max(
        1,
        (isOutFromCampus
          ? haversineDistanceMeters(lot.scooterAccessPoint, target.coordinates)
          : haversineDistanceMeters(origin, lot.scooterAccessPoint)) * detour,
      );
      const walkSec = walkExactM / walkMps;
      const rideSec = rideExactM / scooterFallbackMps;
      const totalSec = walkSec + overheadSec + rideSec;

      if (totalSec < bestSec) {
        bestSec = totalSec;
        bestPick = { lot, walkExactM, walkSec, rideExactM, rideSec };
      }
    }

    const picked = bestPick!;
    const totalExactM = picked.walkExactM + picked.rideExactM;
    const walkM = Math.max(1, Math.round(picked.walkExactM));
    const rideM = Math.max(1, Math.round(picked.rideExactM));
    const walkMin = Math.max(1, Math.round(picked.walkSec / 60));
    const rideMin = Math.max(1, Math.round(picked.rideSec / 60));

    results[target.id] = {
      restaurantId: target.id,
      mode,
      status: 'rough_estimate',
      distanceMeters: Math.max(1, Math.round(totalExactM)),
      exactDistanceMeters: totalExactM,
      durationMinutes: Math.max(1, Math.round(bestSec / 60)),
      durationSeconds: bestSec,
      straightLineMeters: straight,
      basisLabel: isAssumedLot
        ? `粗略估算（參考${picked.lot.shortName}轉乘）`
        : `粗略估算（經${picked.lot.shortName}轉乘）`,
      detailNote: `道路圖資暫未載入，改經${
        isAssumedLot
          ? `未指定車證暫設之${picked.lot.name}（${picked.lot.permitTiers.join('/')}證通用）`
          : `您指定之${picked.lot.name}（${picked.lot.permitTiers.join('/')}證）`
      }以兩段曲折直線粗估：步行含場內接駁約 ${walkM}m＋緩衝 ${overheadSec} 秒＋騎乘約 ${rideM}m。`,
      parkingLotId: picked.lot.id,
      parkingLotName: picked.lot.name,
      isAssumedParkingLot: isAssumedLot,
      isPermitTierUnconfirmed,
      legs: {
        walkMeters: walkM,
        walkMinutes: walkMin,
        rideMeters: rideM,
        rideMinutes: rideMin,
        transferOverheadSeconds: overheadSec,
      },
    };
  }

  return results;
}
