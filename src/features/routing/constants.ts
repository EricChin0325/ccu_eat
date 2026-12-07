export const EDGE_FLAG = {
  WALK_FWD: 1 << 0,
  WALK_BWD: 1 << 1,
  EBIKE_RIDE_FWD: 1 << 2,
  EBIKE_RIDE_BWD: 1 << 3,
  EBIKE_DISMOUNT_FWD: 1 << 4,
  EBIKE_DISMOUNT_BWD: 1 << 5,
  SCOOTER_FWD: 1 << 6,
  SCOOTER_BWD: 1 << 7,
  IS_CAMPUS: 1 << 8,
  IS_STAIRS: 1 << 9,
  IS_DISMOUNT: 1 << 10,
  IS_PRIVATE_OR_BLOCKED: 1 << 11,
} as const;

export const ROAD_TIER = {
  FOOTWAY_PATH: 0,
  STEPS: 1,
  PEDESTRIAN: 2,
  CYCLEWAY: 3,
  LIVING_STREET: 4,
  RESIDENTIAL_SERVICE: 5,
  UNCLASSIFIED_MINOR: 6,
  TERTIARY: 7,
  SECONDARY: 8,
  PRIMARY: 9,
} as const;

export type RoadTier = (typeof ROAD_TIER)[keyof typeof ROAD_TIER];

export const METERS_PER_DEG_LAT = 110_540;

export function getMetersPerDegLng(originLat: number): number {
  return 111_320 * Math.cos((originLat * Math.PI) / 180);
}
