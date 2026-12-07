import { z } from 'zod';
import {
  CoordinatesSchema,
  GeoJsonPositionSchema,
  IsoDateSchema,
} from '../restaurants/data/schema.ts';

export const MotorcycleParkingLotSchema = z.object({
  id: z.enum([
    'moto-lot-main-gate',
    'moto-lot-undergrad-dorm',
    'moto-lot-sw-gate',
    'moto-lot-east-gate',
  ]),
  name: z.string().min(1),
  shortName: z.string().min(1),
  permitTiers: z.array(z.enum(['X', 'Y', 'Z'])).min(1),
  permitNote: z.string().min(1),
  center: CoordinatesSchema,
  scooterAccessPoint: CoordinatesSchema,
  walkAccessPoint: CoordinatesSchema,
  source: z.string().min(1),
});

export const CampusRoutingOverlaySchema = z.object({
  version: z.string().min(1),
  verifiedAt: IsoDateSchema,
  serviceArea: z.object({
    bbox: z.object({
      west: z.number(),
      south: z.number(),
      east: z.number(),
      north: z.number(),
    }),
    campusCenter: CoordinatesSchema,
    maxServiceRadiusMeters: z.number().positive(),
    description: z.string().min(1),
  }),
  campusInteriorPolygon: z.array(GeoJsonPositionSchema).min(4),
  campusZoneNotes: z.object({
    walking: z.string().min(1),
    ebike: z.string().min(1),
    scooter: z.string().min(1),
  }),
  motorcycleParkingLots: z.array(MotorcycleParkingLotSchema).min(1),
  modelParameters: z.object({
    isCalibratedFieldTiming: z.boolean(),
    disclaimer: z.string().min(1),
    walkingKmh: z.number().positive(),
    walkingStepsFactor: z.number().positive().max(1),
    ebikeOutsideKmh: z.number().positive(),
    ebikeCampusLaneKmh: z.number().positive(),
    ebikeDismountKmh: z.number().positive(),
    scooterPrimaryKmh: z.number().positive(),
    scooterTertiaryKmh: z.number().positive(),
    scooterMinorKmh: z.number().positive(),
    scooterParkingPickupSeconds: z.number().nonnegative(),
    scooterParkingDropSeconds: z.number().nonnegative(),
    roughFallbackDetourFactor: z.number().min(1),
    maxSnapDistanceMeters: z.number().positive(),
  }),
});

export const CompactRoadGraphSchema = z.object({
  metadata: z.object({
    version: z.string().min(1),
    generatedAt: z.string().min(1),
    osmSourceNote: z.string().min(1),
    osmTimestampRange: z.string().min(1),
    license: z.string().min(1),
    attribution: z.string().min(1),
    bbox: z.object({
      west: z.number(),
      south: z.number(),
      east: z.number(),
      north: z.number(),
    }),
    origin: z.tuple([z.number(), z.number()]),
    coordScaleMeters: z.number().positive(),
    nodeCount: z.number().int().positive(),
    edgeCount: z.number().int().positive(),
    restrictionDiagnostics: z
      .object({
        rawRelationCount: z.number().int().nonnegative(),
        validCompiledCount: z.number().int().nonnegative(),
        skippedReasons: z
          .object({
            missingMembers: z.number().int().nonnegative(),
            unsupportedViaWay: z.number().int().nonnegative(),
            unsupportedConditional: z.number().int().nonnegative(),
            unrecognizedType: z.number().int().nonnegative(),
            notApplicableMode: z.number().int().nonnegative(),
            noAdjacentGraphEdge: z.number().int().nonnegative(),
          })
          .optional(),
        note: z.string().optional(),
      })
      .optional(),
  }),
  nodes: z.array(z.number().int()),
  edges: z.array(
    z.tuple([
      z.number().int(),
      z.number().int(),
      z.number().int(),
      z.number().int(),
      z.number().int(),
    ]),
  ),
  restrictions: z
    .array(
      z.object({
        viaNode: z.number().int(),
        fromNode: z.number().int(),
        toNode: z.number().int(),
        kind: z.enum(['no_turn', 'only_turn']),
        fromEdgeIdx: z.number().int().nonnegative().optional(),
        toEdgeIdx: z.number().int().nonnegative().optional(),
        appliesToModes: z.array(z.enum(['ebike', 'scooter'])).optional(),
      }),
    )
    .optional(),
});
