import type {
  CampusZone,
  Coordinates,
  DiningZone,
  GeoJsonPolygon,
  ZoneAssignment,
} from '../data/schema.ts';

/**
 * Threshold in meters for flagging points sitting right on/near a hand-annotated
 * dining zone boundary so the product owner can review edge cases.
 */
export const BOUNDARY_REVIEW_THRESHOLD_METERS = 10;

/**
 * Maximum proximity (meters) to a zone polygon for road/address fallback matching.
 * Prevents assigning distant shops that happen to share a road name (e.g. 大學路一段).
 */
export const ROAD_FALLBACK_MAX_DISTANCE_METERS = 40;

/**
 * CCU main campus approximate bounding box (north of 大學路一段).
 */
export const CCU_ON_CAMPUS_BOUNDS = {
  minLng: 120.4685,
  maxLng: 120.4845,
  minLat: 23.5592,
  maxLat: 23.5695,
} as const;

/**
 * CCU extended service area bounding box (for sanity validation & extended_area classification).
 */
export const CCU_SERVICE_AREA_BOUNDS = {
  minLng: 120.455,
  maxLng: 120.488,
  minLat: 23.545,
  maxLat: 23.574,
} as const;

const METERS_PER_DEG_LAT = 110_750;
const METERS_PER_DEG_LNG_AT_CCU = 101_940;

/**
 * Approximate planar distance in meters between two WGS84 coordinates near CCU (lat ~23.56°N).
 */
export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const dx = (b.lng - a.lng) * METERS_PER_DEG_LNG_AT_CCU;
  const dy = (b.lat - a.lat) * METERS_PER_DEG_LAT;
  return Math.hypot(dx, dy);
}

/**
 * Shortest distance in meters from point P to line segment AB in local CCU planar projection.
 */
function pointToSegmentDistanceMeters(
  p: Coordinates,
  a: [number, number],
  b: [number, number],
): number {
  const px = p.lng * METERS_PER_DEG_LNG_AT_CCU;
  const py = p.lat * METERS_PER_DEG_LAT;
  const ax = a[0] * METERS_PER_DEG_LNG_AT_CCU;
  const ay = a[1] * METERS_PER_DEG_LAT;
  const bx = b[0] * METERS_PER_DEG_LNG_AT_CCU;
  const by = b[1] * METERS_PER_DEG_LAT;

  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  const projX = ax + t * abx;
  const projY = ay + t * aby;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Checks whether a point lies inside (or on the boundary of) a closed GeoJSON LinearRing
 * using ray casting + segment epsilon tolerance.
 */
function isPointInRing(point: Coordinates, ring: ReadonlyArray<[number, number]>): boolean {
  if (ring.length < 4) return false;

  // Treat points strictly on an edge (within 0.2m) as inside
  for (let i = 0; i < ring.length - 1; i += 1) {
    const start = ring[i];
    const end = ring[i + 1];
    if (start && end && pointToSegmentDistanceMeters(point, start, end) <= 0.2) {
      return true;
    }
  }

  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const vi = ring[i];
    const vj = ring[j];
    if (!vi || !vj) continue;
    const xi = vi[0];
    const yi = vi[1];
    const xj = vj[0];
    const yj = vj[1];

    const intersects =
      yi > point.lat !== yj > point.lat &&
      point.lng < ((xj - xi) * (point.lat - yi)) / (yj - yi) + xi;
    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

/**
 * GeoJSON Polygon containment supporting outer ring and optional inner holes.
 */
export function isPointInPolygon(point: Coordinates, polygon: GeoJsonPolygon): boolean {
  const outerRing = polygon.coordinates[0];
  if (!outerRing || !isPointInRing(point, outerRing)) {
    return false;
  }

  for (let holeIdx = 1; holeIdx < polygon.coordinates.length; holeIdx += 1) {
    const hole = polygon.coordinates[holeIdx];
    if (hole && isPointInRing(point, hole)) {
      return false;
    }
  }

  return true;
}

/**
 * Computes minimum distance (in meters) from point to the outer boundary edges of a GeoJSON Polygon.
 */
export function distanceToPolygonBoundaryMeters(
  point: Coordinates,
  polygon: GeoJsonPolygon,
): number {
  const outerRing = polygon.coordinates[0];
  if (!outerRing || outerRing.length < 2) return Number.POSITIVE_INFINITY;

  let minDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < outerRing.length - 1; i += 1) {
    const start = outerRing[i];
    const end = outerRing[i + 1];
    if (!start || !end) continue;
    const dist = pointToSegmentDistanceMeters(point, start, end);
    if (dist < minDist) {
      minDist = dist;
    }
  }
  return minDist;
}

export function isWithinBounds(
  point: Coordinates,
  bounds: { minLng: number; maxLng: number; minLat: number; maxLat: number },
): boolean {
  return (
    point.lng >= bounds.minLng &&
    point.lng <= bounds.maxLng &&
    point.lat >= bounds.minLat &&
    point.lat <= bounds.maxLat
  );
}

export function isOnCampusLocation(point: Coordinates, address?: string | null): boolean {
  if (address && /大學路一段\s*168\s*號|中正大學校內|活動中心/.test(address)) {
    return true;
  }
  return isWithinBounds(point, CCU_ON_CAMPUS_BOUNDS);
}

export interface ZoneClassificationInput {
  coordinates: Coordinates;
  address?: string | null;
  manualOverride?: {
    zoneId: CampusZone;
    reason: string;
    verifiedAt?: string | null;
  } | null;
  verifiedLocalInfo?: {
    zoneId: CampusZone;
    verifiedAt?: string | null;
  } | null;
}

export interface ZoneClassificationResult {
  assignment: ZoneAssignment;
  matchedZoneIds: CampusZone[];
  nearestBoundaryDistanceMeters: number | null;
  note: string;
}

const ROAD_KEYWORDS_BY_ZONE: ReadonlyArray<{ zoneId: CampusZone; patterns: RegExp[] }> = [
  { zoneId: 'xiaochi', patterns: [/升學路/, /升學一街/, /升學二街/] },
  { zoneId: 'zhongchi', patterns: [/裕農路/, /裕農一街/] },
  {
    zoneId: 'dachi',
    patterns: [/神農路/, /神農一街/, /神農二街/, /神農路186巷/, /公園路/],
  },
];

/**
 * Classifies a restaurant into a CCU dining zone following strict priority rules
 * (NEVER falls back to blind nearest-center assignment):
 * 1. Product owner manual override
 * 2. Verified local info
 * 3. Zone GeoJSON geometry containment (+ boundary proximity review check)
 * 4. On-campus detection
 * 5. Proximity-bounded road/address hint (flagged as boundary_review)
 * 6. Extended campus area or explicit unclassified / needs_review
 */
export function classifyRestaurantZone(
  input: ZoneClassificationInput,
  diningZones: readonly DiningZone[],
): ZoneClassificationResult {
  // 1. Manual override always wins
  if (input.manualOverride) {
    return {
      assignment: {
        zoneId: input.manualOverride.zoneId,
        method: 'manual_override',
        status: 'verified',
        overrideReason: input.manualOverride.reason,
        verifiedAt: input.manualOverride.verifiedAt ?? null,
      },
      matchedZoneIds: [input.manualOverride.zoneId],
      nearestBoundaryDistanceMeters: null,
      note: `採產品負責人人工指定（${input.manualOverride.reason}）`,
    };
  }

  // 2. Verified local info
  if (input.verifiedLocalInfo) {
    return {
      assignment: {
        zoneId: input.verifiedLocalInfo.zoneId,
        method: 'verified_local_info',
        status: 'verified',
        overrideReason: null,
        verifiedAt: input.verifiedLocalInfo.verifiedAt ?? null,
      },
      matchedZoneIds: [input.verifiedLocalInfo.zoneId],
      nearestBoundaryDistanceMeters: null,
      note: '依已查證在地生活圈歸屬判定',
    };
  }

  // 3. Geometric polygon containment
  const matchedZones: Array<{ zone: DiningZone; boundaryDist: number }> = [];
  for (const zone of diningZones) {
    if (isPointInPolygon(input.coordinates, zone.geometry)) {
      matchedZones.push({
        zone,
        boundaryDist: distanceToPolygonBoundaryMeters(input.coordinates, zone.geometry),
      });
    }
  }

  if (matchedZones.length === 1) {
    const match = matchedZones[0]!;
    const isNearBoundary = match.boundaryDist < BOUNDARY_REVIEW_THRESHOLD_METERS;
    return {
      assignment: {
        zoneId: match.zone.zoneId,
        method: 'geometry_match',
        status: isNearBoundary ? 'boundary_review' : 'auto_assigned',
        overrideReason: null,
        verifiedAt: null,
      },
      matchedZoneIds: [match.zone.zoneId],
      nearestBoundaryDistanceMeters: Number(match.boundaryDist.toFixed(1)),
      note: isNearBoundary
        ? `位於「${match.zone.name}」幾何範圍內但距邊界僅約 ${match.boundaryDist.toFixed(1)}m，建議人工覆核`
        : `依「${match.zone.name}」手繪幾何範圍自動歸類`,
    };
  }

  if (matchedZones.length > 1) {
    const ids = matchedZones.map((m) => m.zone.zoneId);
    return {
      assignment: {
        zoneId: 'unclassified',
        method: 'needs_review',
        status: 'boundary_review',
        overrideReason: null,
        verifiedAt: null,
      },
      matchedZoneIds: ids,
      nearestBoundaryDistanceMeters: Math.min(...matchedZones.map((m) => m.boundaryDist)),
      note: `座標同時落入多個生活圈幾何（${ids.join(', ')}），需人工覆核`,
    };
  }

  // 4. On-campus check
  if (isOnCampusLocation(input.coordinates, input.address)) {
    return {
      assignment: {
        zoneId: 'on_campus',
        method: 'campus_bounds_match',
        status: 'auto_assigned',
        overrideReason: null,
        verifiedAt: null,
      },
      matchedZoneIds: ['on_campus'],
      nearestBoundaryDistanceMeters: null,
      note: '位於中正大學校內範圍',
    };
  }

  // 5. Proximity-bounded road/address auxiliary match (strictly flags boundary_review)
  if (input.address) {
    for (const rule of ROAD_KEYWORDS_BY_ZONE) {
      if (!rule.patterns.some((pattern) => pattern.test(input.address ?? ''))) {
        continue;
      }
      const zone = diningZones.find((z) => z.zoneId === rule.zoneId);
      if (!zone) continue;
      const dist = distanceToPolygonBoundaryMeters(input.coordinates, zone.geometry);
      if (dist <= ROAD_FALLBACK_MAX_DISTANCE_METERS) {
        return {
          assignment: {
            zoneId: zone.zoneId,
            method: 'road_address_match',
            status: 'boundary_review',
            overrideReason: null,
            verifiedAt: null,
          },
          matchedZoneIds: [zone.zoneId],
          nearestBoundaryDistanceMeters: Number(dist.toFixed(1)),
          note: `地址含「${zone.name}」路段且距幾何邊界約 ${dist.toFixed(1)}m，標記待邊界覆核`,
        };
      }
    }
  }

  // 6. Extended CCU service area vs completely outside / needs review
  if (isWithinBounds(input.coordinates, CCU_SERVICE_AREA_BOUNDS)) {
    return {
      assignment: {
        zoneId: 'extended_area',
        method: 'campus_bounds_match',
        status: 'auto_assigned',
        overrideReason: null,
        verifiedAt: null,
      },
      matchedZoneIds: ['extended_area'],
      nearestBoundaryDistanceMeters: null,
      note: '位於三大主要生活圈外之延伸校園生活圈',
    };
  }

  return {
    assignment: {
      zoneId: 'unclassified',
      method: 'needs_review',
      status: 'needs_review',
      overrideReason: null,
      verifiedAt: null,
    },
    matchedZoneIds: [],
    nearestBoundaryDistanceMeters: null,
    note: '座標超出中正大學既有生活圈與延伸服務範圍，需人工審查',
  };
}
