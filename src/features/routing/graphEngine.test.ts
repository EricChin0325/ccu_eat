import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadCampusLandmarks,
  loadProductionRestaurants,
} from '../restaurants/data/restaurantRepository';
import {
  loadCampusRoutingOverlay,
  isInsideCampusInterior,
  isWithinRoutingServiceArea,
} from './campusOverlay';
import { computeFallbackTravelEstimates } from './fallbackEstimator';
import { buildRuntimeRoadGraph, computeTravelEstimatesWithGraph } from './graphEngine';
import { CompactRoadGraphSchema } from './schema';

const GRAPH_PATH = path.resolve(process.cwd(), 'public/routing/ccu-road-graph.v1.json');

function loadRealCompiledGraph() {
  const raw = JSON.parse(fs.readFileSync(GRAPH_PATH, 'utf8'));
  const parsed = CompactRoadGraphSchema.parse(raw);
  const overlay = loadCampusRoutingOverlay();
  return {
    graph: buildRuntimeRoadGraph(parsed, overlay),
    overlay,
    rawLength: JSON.stringify(raw).length,
  };
}

describe('Task 004 — CCU Road Network Engine, Legality & Multi-Modal Estimates', () => {
  const { graph, overlay } = loadRealCompiledGraph();
  const { restaurants } = loadProductionRestaurants();
  const landmarks = loadCampusLandmarks();
  const targets = restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates }));

  const gateOrigin = landmarks.find((l) => l.id === 'landmark-ccu-gate')!.coordinates;
  const libraryOrigin = landmarks.find((l) => l.id === 'landmark-ccu-library')!.coordinates;
  const activityOrigin = landmarks.find(
    (l) => l.id === 'landmark-ccu-activity-center',
  )!.coordinates;
  const dormOrigin = landmarks.find((l) => l.id === 'landmark-ccu-undergrad-dorm')!.coordinates;
  const minxiongOrigin = landmarks.find((l) => l.id === 'landmark-minxiong-station')!.coordinates;

  it('reaches all 15 formal restaurants via walking from gate, library, dorms, and Minxiong Station with roadDistance >= straightLine', () => {
    for (const [label, origin] of [
      ['gate', gateOrigin],
      ['library', libraryOrigin],
      ['dorm', dormOrigin],
      ['minxiong', minxiongOrigin],
    ] as const) {
      const results = computeTravelEstimatesWithGraph(
        graph,
        origin,
        'walking',
        'auto_nearest_reference',
        targets,
      );
      for (const t of targets) {
        const est = results[t.id]!;
        expect(est.status, `${label} -> ${t.id}`).toBe('road_network');
        expect(est.distanceMeters).not.toBeNull();
        expect(est.durationMinutes).not.toBeNull();
        // Fixes PoC anomaly (e.g. Presotea 215m < 223m): road distance must physically satisfy triangle inequality
        expect(est.distanceMeters!, `${label} -> ${t.id} road >= straight`).toBeGreaterThanOrEqual(
          est.straightLineMeters,
        );
      }
    }
  });

  it('enforces e-bike dismount speed on campus pedestrian/brick paths and reaches all 15 formal restaurants', () => {
    const libraryWalk = computeTravelEstimatesWithGraph(
      graph,
      libraryOrigin,
      'walking',
      'auto_nearest_reference',
      targets,
    );
    const libraryEbike = computeTravelEstimatesWithGraph(
      graph,
      libraryOrigin,
      'ebike',
      'auto_nearest_reference',
      targets,
    );

    for (const t of targets) {
      const est = libraryEbike[t.id]!;
      expect(est.status).toBe('road_network');
      expect(est.distanceMeters!).toBeGreaterThanOrEqual(est.straightLineMeters);
      expect(est.durationMinutes!).toBeGreaterThanOrEqual(1);
    }

    // Library -> Louisa (entirely inside campus) must detect dismount segments (or slower campus path)
    // and must NOT assume unrealistic 25km/h straight across red-brick plaza
    const louisaEbike = libraryEbike['ccu-campus-louisa']!;
    const louisaWalk = libraryWalk['ccu-campus-louisa']!;
    expect(louisaEbike.includesDismountSegment).toBe(true);
    expect(louisaEbike.durationMinutes!).toBeGreaterThanOrEqual(2);
    expect(louisaEbike.durationMinutes!).toBeLessThanOrEqual(louisaWalk.durationMinutes! + 1);
  });

  it('handles all 4 CCU scooter scenarios without letting motorcycles enter campus interior roads', () => {
    // 1. Outside -> Outside (Gate -> Dachi/Zhongchi/Xiaochi/Dasixi)
    const gateScooter = computeTravelEstimatesWithGraph(
      graph,
      gateOrigin,
      'scooter',
      'auto_nearest_reference',
      targets,
    );
    for (const t of targets) {
      if (t.id === 'ccu-campus-louisa') {
        // 3. Outside -> Inside campus: multimodal_parking (ride to perimeter lot + walk inside)
        expect(gateScooter[t.id]!.status).toBe('multimodal_parking');
        expect(gateScooter[t.id]!.legs?.walkMeters).toBeGreaterThan(50);
      } else {
        expect(gateScooter[t.id]!.status).toBe('road_network');
        expect(gateScooter[t.id]!.distanceMeters!).toBeGreaterThanOrEqual(
          gateScooter[t.id]!.straightLineMeters,
        );
      }
    }

    // 2. Inside -> Outside & 4. Inside -> Inside (Library -> all 15)
    const libScooterAuto = computeTravelEstimatesWithGraph(
      graph,
      libraryOrigin,
      'scooter',
      'auto_nearest_reference',
      targets,
    );
    expect(libScooterAuto['ccu-campus-louisa']!.status).toBe('campus_walk_override');
    expect(libScooterAuto['ccu-dachi-morninghill']!.status).toBe('multimodal_parking');
    expect(libScooterAuto['ccu-dachi-morninghill']!.isAssumedParkingLot).toBe(true);
    expect(libScooterAuto['ccu-dachi-morninghill']!.legs!.walkMeters).toBeGreaterThan(200);
    expect(libScooterAuto['ccu-dachi-morninghill']!.legs!.rideMeters).toBeGreaterThan(100);

    // User-specified parking lot MUST NOT be overridden even if another lot is closer!
    const libScooterEastGate = computeTravelEstimatesWithGraph(
      graph,
      libraryOrigin,
      'scooter',
      'moto-lot-east-gate',
      targets,
    );
    const libScooterDormLot = computeTravelEstimatesWithGraph(
      graph,
      libraryOrigin,
      'scooter',
      'moto-lot-undergrad-dorm',
      targets,
    );
    expect(libScooterEastGate['ccu-dachi-chiviens']!.parkingLotId).toBe('moto-lot-east-gate');
    expect(libScooterEastGate['ccu-dachi-chiviens']!.isAssumedParkingLot).toBe(false);
    expect(libScooterDormLot['ccu-xiaochi-caige']!.parkingLotId).toBe('moto-lot-undergrad-dorm');
    expect(libScooterDormLot['ccu-xiaochi-caige']!.isAssumedParkingLot).toBe(false);
    // East gate vs dorm lot produces distinct distances/routes
    expect(libScooterEastGate['ccu-dachi-chiviens']!.distanceMeters).not.toBe(
      libScooterDormLot['ccu-dachi-chiviens']!.distanceMeters,
    );
  });

  it('routes cleanly from Minxiong Station across all 3 travel modes and detects campus boundaries accurately', () => {
    expect(isWithinRoutingServiceArea(minxiongOrigin, overlay)).toBe(true);
    expect(isInsideCampusInterior(minxiongOrigin, overlay)).toBe(false);
    expect(isInsideCampusInterior(gateOrigin, overlay)).toBe(false);
    expect(isInsideCampusInterior(activityOrigin, overlay)).toBe(true);

    const scooterFromMinxiong = computeTravelEstimatesWithGraph(
      graph,
      minxiongOrigin,
      'scooter',
      'auto_nearest_reference',
      targets,
    );
    const chiviens = scooterFromMinxiong['ccu-dachi-chiviens']!;
    expect(chiviens.status).toBe('road_network');
    expect(chiviens.distanceMeters!).toBeGreaterThan(4200);
    expect(chiviens.distanceMeters!).toBeLessThan(6500);
    expect(chiviens.durationMinutes!).toBeGreaterThanOrEqual(6);
  });

  it('handles out-of-service-area origins and unreachable isolated targets honestly without fabricating routes', () => {
    const chiayiStation = { lng: 120.4411, lat: 23.4791 }; // ~9.4 km south of CCU
    expect(isWithinRoutingServiceArea(chiayiStation, overlay)).toBe(false);

    const outOfArea = computeTravelEstimatesWithGraph(
      graph,
      chiayiStation,
      'scooter',
      'auto_nearest_reference',
      targets,
    );
    expect(outOfArea['ccu-dachi-chiviens']!.status).toBe('straight_line_only');
    expect(outOfArea['ccu-dachi-chiviens']!.distanceMeters).toBeNull();
    expect(outOfArea['ccu-dachi-chiviens']!.durationMinutes).toBeNull();
    expect(outOfArea['ccu-dachi-chiviens']!.straightLineMeters).toBeGreaterThan(8000);

    // Unreachable target inside bbox but > maxSnapDistanceMeters (200m) from any road (369.9m away)
    const isolatedRes = computeTravelEstimatesWithGraph(
      graph,
      gateOrigin,
      'scooter',
      'auto_nearest_reference',
      [{ id: 'isolated-field', coordinates: { lng: 120.484, lat: 23.566 } }],
    );
    expect(isolatedRes['isolated-field']!.status).toBe('unreachable');
    expect(isolatedRes['isolated-field']!.durationMinutes).toBeNull();
  });

  it('strictly blocks illegal e-bike reverse oneway & stairs and never masks prohibited routes with straight-line time', () => {
    // Minimal synthetic graph verifying strict one-way & steps rules:
    // Node 0 -> Node 1: oneway road (e-bike ride fwd only, scooter fwd only, walk both)
    // Node 1 -> Node 2: steps (walk only; ebike & scooter strictly forbidden)
    const syntheticRaw = CompactRoadGraphSchema.parse({
      metadata: {
        version: 'test',
        generatedAt: '2026-12-06T00:00:00Z',
        osmSourceNote: 'synthetic test',
        osmTimestampRange: '2026-12-06',
        license: 'ODbL',
        attribution: 'OSM',
        bbox: { west: 120.46, south: 23.55, east: 120.48, north: 23.57 },
        origin: [120.47186, 23.55852],
        coordScaleMeters: 0.1,
        nodeCount: 3,
        edgeCount: 2,
      },
      nodes: [0, 0, 1000, 0, 1500, 0], // 0m, 100m, 150m east
      edges: [
        // 0 -> 1: walk both (1|2), ebike ride fwd ONLY (4), scooter fwd ONLY (64)
        [0, 1, 1000, 1 | 2 | 4 | 64, 6],
        // 1 -> 2: steps walk both (1|2|512)
        [1, 2, 500, 1 | 2 | 512, 1],
      ],
    });
    const synGraph = buildRuntimeRoadGraph(syntheticRaw, overlay);
    const pt0 = { lng: 120.47186, lat: 23.55852 };
    const pt1 = { lng: 120.47284, lat: 23.55852 };
    const pt2 = { lng: 120.47333, lat: 23.55852 };

    // Reverse oneway from pt1 -> pt0 must fail for ebike & scooter (NOT merely penalized!)
    const revEbike = computeTravelEstimatesWithGraph(
      synGraph,
      pt1,
      'ebike',
      'auto_nearest_reference',
      [{ id: 'back', coordinates: pt0 }],
    );
    expect(revEbike['back']!.status).toBe('unreachable');
    expect(revEbike['back']!.durationMinutes).toBeNull();

    // Forward pt0 -> pt2 over steps works for walking, fails for ebike (cannot ride/push on stairs)
    const fwdWalk = computeTravelEstimatesWithGraph(
      synGraph,
      pt0,
      'walking',
      'auto_nearest_reference',
      [{ id: 'stairs', coordinates: pt2 }],
    );
    expect(fwdWalk['stairs']!.status).toBe('road_network');
    // Note pt2 snaps to node 1 (the only ebike-legal node) which is ~50m away; test a truly >200m stair-only node:
    const farStairGraph = buildRuntimeRoadGraph(
      CompactRoadGraphSchema.parse({
        ...syntheticRaw,
        metadata: { ...syntheticRaw.metadata, nodeCount: 3, edgeCount: 2 },
        nodes: [0, 0, 1000, 0, 4000, 0], // node 2 is 300m east via steps only
        edges: [
          [0, 1, 1000, 1 | 2 | 4 | 64, 6],
          [1, 2, 3000, 1 | 2 | 512, 1],
        ],
      }),
      overlay,
    );
    const ptFarStair = { lng: 120.47186 + 400 / 102000, lat: 23.55852 };
    const ebikeStair = computeTravelEstimatesWithGraph(
      farStairGraph,
      pt0,
      'ebike',
      'auto_nearest_reference',
      [{ id: 'far-stair', coordinates: ptFarStair }],
    );
    expect(ebikeStair['far-stair']!.status).toBe('unreachable');
    expect(ebikeStair['far-stair']!.durationMinutes).toBeNull();
  });

  it('provides honest rough_estimate fallback when road graph is unavailable', () => {
    const fb = computeFallbackTravelEstimates(
      gateOrigin,
      'walking',
      'auto_nearest_reference',
      targets,
      overlay,
    );
    expect(fb['ccu-dachi-chiviens']!.status).toBe('rough_estimate');
    expect(fb['ccu-dachi-chiviens']!.basisLabel).toContain('粗略估算');
    expect(fb['ccu-dachi-chiviens']!.distanceMeters!).toBeGreaterThan(
      fb['ccu-dachi-chiviens']!.straightLineMeters,
    );
  });

  it('completes 100-restaurant batch routing within strict latency budget across all 3 modes', () => {
    const targets100 = Array.from({ length: 100 }, (_, i) => {
      const r = restaurants[i % restaurants.length]!;
      return {
        id: `mock-batch-${i}`,
        coordinates: {
          lng: r.coordinates.lng + ((i % 5) - 2) * 0.0002,
          lat: r.coordinates.lat + ((Math.floor(i / 5) % 5) - 2) * 0.0002,
        },
      };
    });

    for (const mode of ['walking', 'ebike', 'scooter'] as const) {
      const t0 = performance.now();
      const res = computeTravelEstimatesWithGraph(
        graph,
        libraryOrigin,
        mode,
        'auto_nearest_reference',
        targets100,
      );
      const elapsed = performance.now() - t0;
      expect(Object.keys(res)).toHaveLength(100);
      expect(elapsed).toBeLessThan(150);
    }
  });
});
