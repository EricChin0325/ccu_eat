import { z } from 'zod';
import { CuisineSubcategoryIdSchema } from './cuisineTaxonomy.ts';
import {
  CuisineTagIdSchema,
  DiningOccasionIdSchema,
  FeatureTagIdSchema,
  FlavorTagIdSchema,
} from './tagDictionary.ts';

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

export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD');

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
  verifiedAt: IsoDateSchema.nullable().optional(),
});

export type ZoneAssignment = z.infer<typeof ZoneAssignmentSchema>;

export const OperatingStatusSchema = z.enum([
  'open',
  'temporarily_closed',
  'permanently_closed',
  'unverified',
]);

export type OperatingStatus = z.infer<typeof OperatingStatusSchema>;

export const OPERATING_STATUS_LABELS: Record<OperatingStatus, string> = {
  open: '正常營運',
  temporarily_closed: '暫停營業',
  permanently_closed: '已歇業',
  unverified: '營業狀態待查證',
};

const TimeHHMMSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Must be HH:MM (00:00–24:00)');

export const TimeSlotSchema = z
  .object({
    open: TimeHHMMSchema,
    close: TimeHHMMSchema,
  })
  .refine((slot) => slot.open !== slot.close, {
    message: 'Time slot open and close cannot be identical',
  });

export type TimeSlot = z.infer<typeof TimeSlotSchema>;

export const SpecialDateHoursSchema = z.object({
  date: IsoDateSchema,
  label: z.string().min(1),
  isClosed: z.boolean(),
  slots: z.array(TimeSlotSchema).default([]),
});

export type SpecialDateHours = z.infer<typeof SpecialDateHoursSchema>;

export const TemporaryClosureSchema = z.object({
  isClosed: z.boolean(),
  startDate: IsoDateSchema.nullable().optional(),
  endDate: IsoDateSchema.nullable().optional(),
  note: z.string().min(1).nullable().optional(),
});

export const DayScheduleSchema = z.array(TimeSlotSchema).nullable();

export const WeeklyRegularHoursSchema = z.object({
  '0': DayScheduleSchema,
  '1': DayScheduleSchema,
  '2': DayScheduleSchema,
  '3': DayScheduleSchema,
  '4': DayScheduleSchema,
  '5': DayScheduleSchema,
  '6': DayScheduleSchema,
});

export type WeekdayKey = keyof z.infer<typeof WeeklyRegularHoursSchema>;

export const OpeningHoursStatusSchema = z.enum(['verified', 'estimated', 'unknown', 'conflict']);
export type OpeningHoursStatus = z.infer<typeof OpeningHoursStatusSchema>;

export const OpeningHoursSchema = z.object({
  timezone: z.literal('Asia/Taipei').default('Asia/Taipei'),
  status: OpeningHoursStatusSchema,
  regular: WeeklyRegularHoursSchema.nullable().optional(),
  closedDaysLabel: z.string().min(1).nullable().optional(),
  specialDates: z.array(SpecialDateHoursSchema).default([]),
  temporaryClosure: TemporaryClosureSchema.nullable().optional(),
  seasonalNote: z.string().min(1).nullable().optional(),
  verifiedAt: IsoDateSchema.nullable().optional(),
  sourceNote: z.string().min(1).nullable().optional(),
});

export type OpeningHours = z.infer<typeof OpeningHoursSchema>;

export const PriceRangeSchema = z
  .object({
    min: z.number().int().positive(),
    max: z.number().int().positive(),
    currency: z.literal('TWD').default('TWD'),
  })
  .refine((val) => val.max >= val.min, {
    message: 'Price max must be greater than or equal to min',
  });

export const PUBLIC_PRICE_SOURCE_TYPES = [
  'field_menu_photo',
  'merchant_provided',
  'official_store_menu',
  'official_pickup_verified',
  'recent_public_in_store_ref',
  'team_reviewed',
  'in_store_verified',
] as const;

export const PROHIBITED_PUBLIC_PRICE_SOURCE_TYPES = [
  'delivery_reference',
  'online_unverified',
  'outdated_menu',
  'ai_estimated',
  'estimated',
] as const;

export const PriceSourceTypeSchema = z.enum([
  ...PUBLIC_PRICE_SOURCE_TYPES,
  ...PROHIBITED_PUBLIC_PRICE_SOURCE_TYPES,
]);

export type PriceSourceType = z.infer<typeof PriceSourceTypeSchema>;
export type PublicPriceSourceType = (typeof PUBLIC_PRICE_SOURCE_TYPES)[number];

export const PRICE_SOURCE_LABELS: Record<PriceSourceType, string> = {
  field_menu_photo: '實地拍攝店內菜單',
  merchant_provided: '店家直接提供',
  official_store_menu: '官方門市菜單',
  official_pickup_verified: '官方自取同價菜單',
  recent_public_in_store_ref: '近期公開店內參考',
  team_reviewed: '團隊整理參考價',
  in_store_verified: '已查證店內實價',
  delivery_reference: '外送平台參考（不可公開）',
  online_unverified: '未核對線上點餐（不可公開）',
  outdated_menu: '已過期菜單（不可公開）',
  ai_estimated: 'AI 推估（不可公開）',
  estimated: '未確認估算（不可公開）',
};

export const TypicalMealRangeSchema = z
  .object({
    min: z.number().int().positive(),
    max: z.number().int().positive(),
    isEstimated: z.boolean().default(false),
    priceSource: PriceSourceTypeSchema,
    basis: z.string().min(1).nullable().optional(),
    updatedAt: IsoDateSchema.nullable().optional(),
    verificationStatus: z
      .enum(['field_verified', 'web_verified', 'unverified', 'conflict'])
      .nullable()
      .optional(),
    reviewNote: z.string().min(1).nullable().optional(),
  })
  .refine((val) => val.max >= val.min, {
    message: 'Typical meal max must be greater than or equal to min',
  });

export const RestaurantPricingSchema = z.object({
  consumptionType: z.enum(['meal', 'drink', 'dessert']).optional(),
  currency: z.literal('TWD').default('TWD'),
  minItemPrice: z.number().int().positive().nullable().optional(),
  typicalMealRange: TypicalMealRangeSchema.nullable().optional(),
  priceNote: z.string().min(1).nullable().optional(),
});

export type RestaurantPricing = z.infer<typeof RestaurantPricingSchema>;

export const PhotoLicenseStatusSchema = z.enum([
  'self_captured',
  'official_authorized',
  'cc_licensed',
  'pending_review',
]);

export const RestaurantPhotoSchema = z.object({
  id: z.string().min(1),
  url: z
    .string()
    .min(1)
    .refine((val) => val.startsWith('https://') || val.startsWith('/'), {
      message: 'Photo URL must be an https:// URL or relative site asset path',
    }),
  type: z.enum(['storefront', 'interior', 'food', 'menu']),
  alt: z.string().min(1),
  source: z.string().min(1),
  licenseStatus: PhotoLicenseStatusSchema,
  capturedAt: IsoDateSchema.nullable().optional(),
});

export type RestaurantPhoto = z.infer<typeof RestaurantPhotoSchema>;

export const MenuItemOptionSchema = z.object({
  name: z.string().min(1),
  optionType: z.enum(['spec', 'addon']).default('addon'),
  absolutePrice: z.number().int().positive().nullable().optional(),
  priceDelta: z.number().int().nullable().optional(),
});

export const MenuItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().min(1),
  description: z.string().min(1).nullable().optional(),
  price: z.number().int().positive().nullable(),
  priceSource: PriceSourceTypeSchema.nullable().optional(),
  options: z.array(MenuItemOptionSchema).default([]),
  comboNote: z.string().min(1).nullable().optional(),
  photo: RestaurantPhotoSchema.nullable().optional(),
  isSignature: z.boolean().default(false),
  isRecommended: z.boolean().default(false),
  recommendationReason: z.string().min(1).nullable().optional(),
  source: z.string().min(1).nullable().optional(),
  verificationStatus: z
    .enum(['field_verified', 'web_verified', 'unverified', 'conflict'])
    .nullable()
    .optional(),
  reviewNote: z.string().min(1).nullable().optional(),
  lastVerifiedAt: IsoDateSchema.nullable().optional(),
});

export type MenuItem = z.infer<typeof MenuItemSchema>;

export const RestaurantMenuSchema = z.object({
  // Ordered display choices, independent of field-verified endorsement flags.
  editorialItemIds: z.array(z.string().min(1)).min(1).max(5).optional(),
  items: z.array(MenuItemSchema).default([]),
  menuPhotos: z.array(RestaurantPhotoSchema).default([]),
  lastVerifiedAt: IsoDateSchema.nullable().optional(),
  sourceNote: z.string().min(1).nullable().optional(),
});

export type RestaurantMenu = z.infer<typeof RestaurantMenuSchema>;

export const TagProvenanceSchema = z.object({
  source: z.string().min(1).nullable().optional(),
  verificationStatus: z
    .enum(['field_verified', 'web_verified', 'unverified', 'conflict'])
    .nullable()
    .optional(),
  lastVerifiedAt: IsoDateSchema.nullable().optional(),
  note: z.string().min(1).nullable().optional(),
});

export type TagProvenance = z.infer<typeof TagProvenanceSchema>;

export const RestaurantTagsSchema = z.object({
  cuisines: z.array(CuisineTagIdSchema).default([]),
  cuisineSubcategories: z.array(CuisineSubcategoryIdSchema).optional(),
  flavors: z.array(FlavorTagIdSchema).default([]),
  occasions: z.array(DiningOccasionIdSchema).default([]),
  features: z.array(FeatureTagIdSchema).optional(),
  tagMeta: z.record(z.string(), TagProvenanceSchema).optional(),
});

export type RestaurantTags = z.infer<typeof RestaurantTagsSchema>;

export const GroupDiningSchema = z.object({
  status: z.enum(['suitable', 'limited', 'unsuitable', 'unknown']).default('unknown'),
  hint: z.string().min(1).nullable().optional(),
  source: z.string().min(1).nullable().optional(),
});

export type GroupDining = z.infer<typeof GroupDiningSchema>;

export const TransportAccessibilitySchema = z.enum([
  'convenient',
  'moderate',
  'inconvenient',
  'unknown',
]);

export const TransportModeNoteSchema = z.object({
  accessibility: TransportAccessibilitySchema.default('unknown'),
  note: z.string().min(1).nullable().optional(),
});

export type TransportModeNote = z.infer<typeof TransportModeNoteSchema>;

export const RestaurantTransportSchema = z.object({
  walk: TransportModeNoteSchema.nullable().optional(),
  ebike: TransportModeNoteSchema.nullable().optional(),
  scooter: TransportModeNoteSchema.nullable().optional(),
});

export type RestaurantTransport = z.infer<typeof RestaurantTransportSchema>;

export const GoogleMapsVerificationStatusSchema = z.enum([
  'verified_place',
  'query_fallback',
  'coordinate_fallback',
  'needs_review',
]);

export type GoogleMapsVerificationStatus = z.infer<typeof GoogleMapsVerificationStatusSchema>;

export const RestaurantContactSchema = z.object({
  phone: z.string().min(1).nullable().optional(),
  externalMapUrl: z.string().url().nullable().optional(),
  googlePlaceId: z.string().min(1).nullable().optional(),
  googleMapsUrl: z.string().url().nullable().optional(),
  googleMapsVerifiedAt: IsoDateSchema.nullable().optional(),
  googleMapsVerificationStatus: GoogleMapsVerificationStatusSchema.nullable().optional(),
  officialUrl: z.string().url().nullable().optional(),
  orderingUrl: z.string().url().nullable().optional(),
});

export const VerificationStatusSchema = z.enum([
  'field_verified',
  'web_verified',
  'unverified',
  'conflict',
]);

export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const VERIFICATION_STATUS_LABELS: Record<VerificationStatus, string> = {
  field_verified: '已實地查證',
  web_verified: '公開來源交叉查證',
  unverified: '待查證',
  conflict: '來源有差異待覆核',
};

export const SourceRecordSchema = z.object({
  label: z.string().min(1),
  url: z.string().url().nullable().optional(),
  type: z.enum([
    'official',
    'government_registry',
    'osm',
    'delivery_platform',
    'public_directory',
    'field_visit',
    'po_override',
    'prototype_fixture',
  ]),
  targetField: z.string().min(1).nullable().optional(),
  publishedAt: z.string().min(1).nullable().optional(),
  checkedAt: IsoDateSchema.nullable().optional(),
  usageNote: z.string().min(1).nullable().optional(),
});

export type SourceRecord = z.infer<typeof SourceRecordSchema>;

export const FieldProvenanceSchema = z.object({
  verificationStatus: VerificationStatusSchema,
  lastVerifiedAt: IsoDateSchema.nullable().optional(),
  sourceLabel: z.string().min(1).nullable().optional(),
  note: z.string().min(1).nullable().optional(),
});

export type FieldProvenance = z.infer<typeof FieldProvenanceSchema>;

export const RestaurantProvenanceSchema = z.object({
  sourceLabel: z.string().min(1),
  verificationStatus: VerificationStatusSchema.default('unverified'),
  lastVerifiedAt: IsoDateSchema.nullable().optional(),
  fetchedAt: IsoDateSchema.nullable().optional(),
  sources: z.array(SourceRecordSchema).default([]),
  fieldSources: z.record(z.string(), FieldProvenanceSchema).optional(),
  conflictNotes: z.array(z.string().min(1)).default([]),
});

/**
 * Production Restaurant Schema (Task 002 Rev.2).
 * Backwards-compatible with prototype fixtures in data/fixtures/ while enforcing
 * structured hours, pricing, menu, controlled tags, transport notes, and provenance.
 * Missing/unverified fields explicitly accept null/undefined rather than fabricating defaults.
 */
export const RestaurantSchema = z.object({
  id: z.string().min(1),
  slug: z
    .string()
    .min(1)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase kebab-case'),
  isMockData: z.boolean().default(false),
  name: z.string().min(1),
  displayName: z.string().min(1).nullable().optional(),
  aliases: z.array(z.string().min(1)).default([]),
  operatingStatus: OperatingStatusSchema.default('unverified'),
  zone: CampusZoneSchema,
  zoneAssignment: ZoneAssignmentSchema.nullable().optional(),
  address: z.string().min(1).nullable().optional(),
  coordinates: CoordinatesSchema,
  // Storefront pins are maintained independently of addresses and bulk workbooks.
  coordinateSource: z.literal('verified_place').optional(),
  contact: RestaurantContactSchema.optional().default({}),
  cuisineTypes: z.array(z.string().min(1)).default([]),
  featureTags: z.array(z.string().min(1)).default([]),
  tags: RestaurantTagsSchema.optional(),
  typicalMealPrice: PriceRangeSchema.nullable().optional(),
  pricing: RestaurantPricingSchema.nullable().optional(),
  hoursSummary: z.string().min(1).nullable().optional(),
  openingHours: OpeningHoursSchema.nullable().optional(),
  signatureDishes: z.array(z.string().min(1)).default([]),
  menu: RestaurantMenuSchema.nullable().optional(),
  groupDiningSuitable: z.boolean().nullable().optional(),
  groupDining: GroupDiningSchema.nullable().optional(),
  servesLateNight: z.boolean().nullable().optional(),
  travelSummary: z.string().min(1).nullable().optional(),
  transport: RestaurantTransportSchema.nullable().optional(),
  photos: z.array(RestaurantPhotoSchema).default([]),
  provenance: RestaurantProvenanceSchema,
});

export type Restaurant = z.infer<typeof RestaurantSchema>;

export const LandmarkSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(['campus', 'campus_gate', 'dining_hub', 'dormitory', 'transit_hub']),
  coordinates: CoordinatesSchema,
  isDefaultOrigin: z.boolean().optional(),
  isOriginOption: z.boolean().optional(),
  isInsideCampus: z.boolean().optional(),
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
    verifiedAt: IsoDateSchema,
  }),
});

export type DiningZone = z.infer<typeof DiningZoneSchema>;

export interface RestaurantDatasetResult {
  restaurants: Restaurant[];
  invalidCount: number;
  warnings: string[];
  isUsingMockDataset: boolean;
}
