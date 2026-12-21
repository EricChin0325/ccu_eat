import type { Coordinates } from '../restaurants/data/schema.ts';

export type TravelMode = 'walking' | 'ebike' | 'scooter';

export const DEFAULT_SCOOTER_PARKING = 'moto-lot-undergrad-dorm';

export type ScooterParkingId =
  | 'auto_nearest_reference'
  | 'moto-lot-main-gate'
  | 'moto-lot-undergrad-dorm'
  | 'moto-lot-sw-gate'
  | 'moto-lot-east-gate';

export type OriginState =
  | {
      kind: 'landmark';
      landmarkId: string;
      label: string;
      coordinates: Coordinates;
    }
  | {
      kind: 'gps';
      coordinates: Coordinates;
      accuracyMeters: number;
      acquiredAt: number;
      label: string;
    }
  | {
      kind: 'manual_map';
      coordinates: Coordinates;
      label: string;
    };

export type GpsLocationStatus =
  | 'idle'
  | 'locating'
  | 'active'
  | 'denied'
  | 'timeout'
  | 'unavailable'
  | 'unsupported'
  | 'low_accuracy';

export type RouteCalculationMethod =
  | 'road_network'
  | 'multimodal_parking'
  | 'campus_walk_override'
  | 'rough_estimate'
  | 'straight_line_only'
  | 'prohibited'
  | 'unreachable';

export interface TravelEstimate {
  restaurantId: string;
  mode: TravelMode;
  status: RouteCalculationMethod;
  /** Total distance in meters along the active route model (null when prohibited/unreachable or straight-line-only without road route). */
  distanceMeters: number | null;
  /** Unrounded distance in meters for deterministic tie-free distance sorting. */
  exactDistanceMeters?: number | null;
  /** Estimated duration in minutes (null when not meaningfully estimable / prohibited / out-of-area without road route). */
  durationMinutes: number | null;
  /** Unrounded duration in seconds for accurate travel_time_asc sorting without integer rounding inversions. */
  durationSeconds?: number | null;
  /** True geodesic straight-line distance in meters (always available for honest comparison). */
  straightLineMeters: number;
  /** Short UI disclosure label describing how this value was obtained. */
  basisLabel: string;
  /** Detailed human-readable explanation (e.g. parking transfer legs, dismount rule, or model disclaimer). */
  detailNote?: string;
  /** For scooter multimodal trips: which lot was used (either user-selected or assumed reference). */
  parkingLotId?: string;
  parkingLotName?: string;
  /** True when the system picked a reference lot because user did not specify one. */
  isAssumedParkingLot?: boolean;
  /** True when user has not confirmed campus motorcycle permit tier (e.g. auto mode uses X/Y/Z universal lots only). */
  isPermitTierUnconfirmed?: boolean;
  /** True when e-bike trip traverses campus red-brick/pedestrian dismount segments at walking speed. */
  includesDismountSegment?: boolean;
  /** Walking access meters from an indoor/pedestrian-only origin to the nearest legal vehicle lane when > 50m or via stairs/paths. */
  walkAccessMeters?: number;
  /** True when campus no-motorcycle rule converted scooter request to walking (even in fallback mode). */
  isCampusWalkOverride?: boolean;
  /** Canonical calculation condition key (`origin|mode|parking`) this estimate belongs to. */
  conditionKey?: string;
  /** Breakdown of multimodal scooter legs when applicable. */
  legs?: {
    walkMeters: number;
    walkMinutes: number;
    rideMeters: number;
    rideMinutes: number;
    transferOverheadSeconds: number;
  };
}

export interface CompactRoadGraphMetadata {
  version: string;
  generatedAt: string;
  osmSourceNote: string;
  osmTimestampRange: string;
  license: string;
  attribution: string;
  bbox: {
    west: number;
    south: number;
    east: number;
    north: number;
  };
  origin: [number, number];
  /** Coordinates in nodes array are integer decimeters (0.1m) relative to `origin`. */
  coordScaleMeters: number;
  nodeCount: number;
  edgeCount: number;
  restrictionDiagnostics?: {
    rawRelationCount: number;
    validCompiledCount: number;
    skippedReasons?: {
      missingMembers: number;
      unsupportedViaWay: number;
      unsupportedConditional: number;
      unrecognizedType: number;
      notApplicableMode: number;
      noAdjacentGraphEdge: number;
    };
    note?: string;
  };
}

export interface CompactRoadGraphData {
  metadata: CompactRoadGraphMetadata;
  /** Flat array `[x0, y0, x1, y1, ...]` in integer decimeters relative to `metadata.origin`. */
  nodes: number[];
  /** Edge tuples `[u, v, distDm, flags, tier]` */
  edges: Array<[number, number, number, number, number]>;
  /** Turn restrictions keyed by viaNode and incident nodes / edge indices + mode applicability. */
  restrictions?: Array<{
    viaNode: number;
    fromNode: number;
    toNode: number;
    kind: 'no_turn' | 'only_turn';
    fromEdgeIdx?: number;
    toEdgeIdx?: number;
    appliesToModes?: Array<'ebike' | 'scooter'>;
  }>;
}

export interface MotorcycleParkingLot {
  id: Exclude<ScooterParkingId, 'auto_nearest_reference'>;
  name: string;
  shortName: string;
  permitTiers: Array<'X' | 'Y' | 'Z'>;
  permitNote: string;
  center: Coordinates;
  /** Verified junction on external public road network reachable by scooter. */
  scooterAccessPoint: Coordinates;
  /** Verified pedestrian entrance onto campus walkways. */
  walkAccessPoint: Coordinates;
  source: string;
}

export interface CampusRoutingOverlay {
  version: string;
  verifiedAt: string;
  serviceArea: {
    bbox: {
      west: number;
      south: number;
      east: number;
      north: number;
    };
    campusCenter: Coordinates;
    maxServiceRadiusMeters: number;
    description: string;
  };
  campusInteriorPolygon: Array<[number, number]>;
  campusZoneNotes: {
    walking: string;
    ebike: string;
    scooter: string;
  };
  motorcycleParkingLots: MotorcycleParkingLot[];
  modelParameters: {
    isCalibratedFieldTiming: boolean;
    disclaimer: string;
    walkingKmh: number;
    walkingStepsFactor: number;
    ebikeOutsideKmh: number;
    ebikeCampusLaneKmh: number;
    ebikeDismountKmh: number;
    scooterPrimaryKmh: number;
    scooterTertiaryKmh: number;
    scooterMinorKmh: number;
    scooterParkingPickupSeconds: number;
    scooterParkingDropSeconds: number;
    roughFallbackDetourFactor: number;
    maxSnapDistanceMeters: number;
  };
}
