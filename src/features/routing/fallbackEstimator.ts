import type { Coordinates } from '../restaurants/data/schema.ts';
import {
  haversineDistanceMeters,
  isInsideCampusInterior,
  isNearCampusBoundary,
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
        detailNote: '目前位置超出中正周邊道路計算範圍，僅提供直線距離參考。',
      };
    }
    return results;
  }

  const originInCampus = isInsideCampusInterior(origin, overlay);
  const originInCampusZone = originInCampus || isNearCampusBoundary(origin, overlay, 50);
  const hasExplicitParkingLot = scooterParkingId !== 'auto_nearest_reference';
  const useOriginCampusTransfer = originInCampus || (originInCampusZone && hasExplicitParkingLot);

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
        detailNote: '路網暫時無法載入，目前依直線距離粗略估算步行時間。',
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
        detailNote: '路網暫時無法載入，目前依直線距離粗略估算（校內紅磚道須下車牽行）。',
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
        detailNote: '起迄皆位於校內禁行機車區，路網未載入期間暫以步行粗略估算。',
      };
      continue;
    }

    // Scooter Scenario 1: Outside -> Outside direct fallback (unless at campus gate with explicit parking lot)
    if (!useOriginCampusTransfer && !destInCampus) {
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
        detailNote: '路網暫時無法載入，目前依直線距離粗略估算機車騎乘時間。',
      };
      continue;
    }

    // Scooter Scenarios 2 & 3: Multimodal via explicitly selected lot (or X/Y/Z universal reference lot)
    const isOutFromCampus = useOriginCampusTransfer && !destInCampus;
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
        ? `粗略估算（參考${picked.lot.shortName}）`
        : `粗略估算（經${picked.lot.shortName}）`,
      detailNote: `路網暫未載入，粗估經${picked.lot.shortName}停車場轉乘（步行約 ${walkM}m＋騎乘約 ${rideM}m）。`,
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
