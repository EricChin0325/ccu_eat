import { z } from 'zod';

export const CampusZoneSchema = z.enum([
  'on_campus',
  'dachi',
  'zhongchi',
  'xiaochi',
  'shennong_rd',
  'daxue_rd',
  'extended_area',
  'unclassified',
]);

export type CampusZone = z.infer<typeof CampusZoneSchema>;

export const CAMPUS_ZONE_LABELS: Record<CampusZone, string> = {
  on_campus: '校內',
  dachi: '大吃',
  zhongchi: '中吃',
  xiaochi: '小吃',
  shennong_rd: '神農路周邊',
  daxue_rd: '大學路周邊',
  extended_area: '延伸校園生活圈',
  unclassified: '待確認生活圈',
};

export const CoordinatesSchema = z.object({
  lng: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
});

export type Coordinates = z.infer<typeof CoordinatesSchema>;

export const GeoJsonPositionSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);

export const GeoJsonPolygonSchema = z.object({
  type: z.literal('Polygon'),
  coordinates: z
    .array(
      z
        .array(GeoJsonPositionSchema)
        .min(4)
        .refine(
          (ring) => {
            const first = ring[0];
            const last = ring[ring.length - 1];
            return Boolean(first && last && first[0] === last[0] && first[1] === last[1]);
          },
          { message: 'GeoJSON Polygon ring must be closed (first and last positions equal)' },
        ),
    )
    .min(1),
});

export type GeoJsonPolygon = z.infer<typeof GeoJsonPolygonSchema>;

export const GeoJsonLineStringSchema = z.object({
  type: z.literal('LineString'),
  coordinates: z.array(GeoJsonPositionSchema).min(2),
});

export type GeoJsonLineString = z.infer<typeof GeoJsonLineStringSchema>;

export const ZoneBoundaryStatusSchema = z.enum([
  'hand_annotated_approximate',
  'field_verified',
  'draft',
]);

export type ZoneBoundaryStatus = z.infer<typeof ZoneBoundaryStatusSchema>;

export const ZoneAssignmentMethodSchema = z.enum([
  'manual_override',
  'verified_local_info',
  'geometry_match',
  'road_address_match',
  'campus_bounds_match',
  'needs_review',
]);

export type ZoneAssignmentMethod = z.infer<typeof ZoneAssignmentMethodSchema>;

export const ZoneAssignmentStatusSchema = z.enum([
  'verified',
  'auto_assigned',
  'boundary_review',
  'needs_review',
]);

export type ZoneAssignmentStatus = z.infer<typeof ZoneAssignmentStatusSchema>;

export const ZoneAssignmentSchema = z.object({
  zoneId: CampusZoneSchema,
  method: ZoneAssignmentMethodSchema,
  status: ZoneAssignmentStatusSchema,
  overrideReason: z.string().min(1).nullable().optional(),
  verifiedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD')
    .nullable()
    .optional(),
});

export type ZoneAssignment = z.infer<typeof ZoneAssignmentSchema>;

export const PriceRangeSchema = z
  .object({
    min: z.number().int().nonnegative(),
    max: z.number().int().nonnegative(),
    currency: z.literal('TWD').default('TWD'),
  })
  .refine((val) => val.max >= val.min, {
    message: 'Price max must be greater than or equal to min',
  });

export const RestaurantContactSchema = z.object({
  phone: z.string().min(1).nullable().optional(),
  externalMapUrl: z.string().url().nullable().optional(),
});

export const RestaurantProvenanceSchema = z.object({
  sourceLabel: z.string().min(1),
  lastVerifiedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD')
    .nullable()
    .optional(),
});

/**
 * Core Restaurant Schema (Phase C baseline; expandable in Week 2+ without breaking nullable fields).
 * Missing/unverified fields explicitly accept null/undefined rather than forcing fabricated values.
 */
export const RestaurantSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  isMockData: z.boolean().default(false),
  name: z.string().min(1),
  zone: CampusZoneSchema,
  address: z.string().min(1).nullable().optional(),
  coordinates: CoordinatesSchema,
  contact: RestaurantContactSchema.optional().default({}),
  cuisineTypes: z.array(z.string().min(1)).default([]),
  featureTags: z.array(z.string().min(1)).default([]),
  typicalMealPrice: PriceRangeSchema.nullable().optional(),
  hoursSummary: z.string().min(1).nullable().optional(),
  signatureDishes: z.array(z.string().min(1)).default([]),
  groupDiningSuitable: z.boolean().nullable().optional(),
  servesLateNight: z.boolean().nullable().optional(),
  travelSummary: z.string().min(1).nullable().optional(),
  provenance: RestaurantProvenanceSchema,
});

export type Restaurant = z.infer<typeof RestaurantSchema>;

export const LandmarkSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(['campus', 'campus_gate', 'dining_hub', 'dormitory']),
  coordinates: CoordinatesSchema,
  isDefaultOrigin: z.boolean().optional(),
  note: z.string().optional(),
});

export type Landmark = z.infer<typeof LandmarkSchema>;

export const DiningZoneReferenceSchema = z.object({
  name: z.string().min(1),
  address: z.string().min(1),
  coordinates: CoordinatesSchema,
  purpose: z.literal('location_anchor_only_not_listed_as_restaurant'),
});

export const DiningZoneSchema = z.object({
  zoneId: CampusZoneSchema,
  name: z.string().min(1),
  center: CoordinatesSchema,
  zoom: z.number().min(12.5).max(18.5),
  labelCoordinates: CoordinatesSchema,
  bounds: z.object({
    minLng: z.number(),
    maxLng: z.number(),
    minLat: z.number(),
    maxLat: z.number(),
  }),
  geometry: GeoJsonPolygonSchema,
  corridorLine: GeoJsonLineStringSchema.nullable().optional(),
  boundaryStatus: ZoneBoundaryStatusSchema.default('hand_annotated_approximate'),
  boundaryUncertainties: z.array(z.string().min(1)).default([]),
  axisRoads: z.array(z.string().min(1)).min(1),
  description: z.string().min(1),
  notes: z.string().min(1).nullable().optional(),
  referenceLandmarks: z.array(DiningZoneReferenceSchema).default([]),
  verification: z.object({
    source: z.string().min(1),
    verifiedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
});

export type DiningZone = z.infer<typeof DiningZoneSchema>;

export interface RestaurantDatasetResult {
  restaurants: Restaurant[];
  invalidCount: number;
  warnings: string[];
  isUsingMockDataset: boolean;
}
