import rawOverlay from '../../../data/campus-routing-overlay.json';
import type { Coordinates } from '../restaurants/data/schema.ts';
import { CampusRoutingOverlaySchema } from './schema.ts';
import type { CampusRoutingOverlay, MotorcycleParkingLot, ScooterParkingId } from './types.ts';

let cachedOverlay: CampusRoutingOverlay | null = null;

export function loadCampusRoutingOverlay(): CampusRoutingOverlay {
  if (!cachedOverlay) {
    cachedOverlay = CampusRoutingOverlaySchema.parse(rawOverlay);
  }
  return cachedOverlay;
}

export function haversineDistanceMeters(a: Coordinates, b: Coordinates): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isPointInPolygon(pt: Coordinates, polygon: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i]![0];
    const yi = polygon[i]![1];
    const xj = polygon[j]![0];
    const yj = polygon[j]![1];
    const intersect =
      yi > pt.lat !== yj > pt.lat && pt.lng < ((xj - xi) * (pt.lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isInsideCampusInterior(
  pt: Coordinates,
  overlay: CampusRoutingOverlay = loadCampusRoutingOverlay(),
): boolean {
  return isPointInPolygon(pt, overlay.campusInteriorPolygon);
}

export function isWithinRoutingServiceArea(
  pt: Coordinates,
  overlay: CampusRoutingOverlay = loadCampusRoutingOverlay(),
): boolean {
  const { bbox, campusCenter, maxServiceRadiusMeters } = overlay.serviceArea;
  const inBbox =
    pt.lng >= bbox.west && pt.lng <= bbox.east && pt.lat >= bbox.south && pt.lat <= bbox.north;
  if (!inBbox) return false;
  return haversineDistanceMeters(pt, campusCenter) <= maxServiceRadiusMeters;
}

export function resolveParkingLotById(
  parkingId: ScooterParkingId,
  overlay: CampusRoutingOverlay = loadCampusRoutingOverlay(),
): MotorcycleParkingLot | null {
  if (parkingId === 'auto_nearest_reference') return null;
  return overlay.motorcycleParkingLots.find((lot) => lot.id === parkingId) ?? null;
}
