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
import { compileRoadGraph, type OsmExtract } from '../../../scripts/build-road-graph';
import { getMetersPerDegLng, METERS_PER_DEG_LAT } from './constants';
import { computeFallbackTravelEstimates } from './fallbackEstimator';
import { formatCompactTravelSummary } from './formatters';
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

  it('reaches all 35 formal restaurants via walking from gate, library, dorms, and Minxiong Station with roadDistance >= straightLine', () => {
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

  it('enforces e-bike dismount speed on campus pedestrian/brick paths and reaches all 35 formal restaurants', () => {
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
      if (t.id === 'ccu-campus-louisa' || t.id === 'ccu-on_campus-lake') {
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

    // 2. Inside -> Outside & 4. Inside -> Inside (Library -> all 35)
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

describe('Task 004 Audit Revision — Turn Restrictions, Legal Snapping, Parking Transfer & SSOT', () => {
  const overlay = loadCampusRoutingOverlay();
  const landmarks = loadCampusLandmarks();
  const { restaurants } = loadProductionRestaurants();
  const library = landmarks.find((l) => l.id === 'landmark-ccu-library')!;
  const shifan = restaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;

  const DLNG_100M = 0.0009794;
  const DLAT_100M = 0.0009046;
  const BASE_LNG = 120.46;
  const BASE_LAT = 23.56;

  function buildSyntheticRuntimeGraph(
    nodes: OsmExtract['nodes'],
    ways: OsmExtract['ways'],
    restrictions: OsmExtract['restrictions'],
  ) {
    const extract: OsmExtract = {
      fetchedAt: '2026-12-06T00:00:00Z',
      source: 'synthetic-audit-test',
      license: 'ODbL (OpenStreetMap contributors)',
      bbox: { west: 120.45, south: 23.55, east: 120.49, north: 23.57 },
      nodes,
      ways,
      restrictions,
    };
    const compiled = compileRoadGraph(extract, overlay);
    return {
      compiled,
      runtime: buildRuntimeRoadGraph(compiled, overlay),
    };
  }

  it('rejects synthetic A->B->C turn-restricted counterexample for scooter & ebike while allowing walking', () => {
    const { compiled, runtime } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
        { id: 'nC', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M, tags: {} },
      ],
      [
        {
          id: 'wAB',
          nds: ['nA', 'nB'],
          tags: { highway: 'tertiary', oneway: 'yes' },
        },
        {
          id: 'wBC',
          nds: ['nB', 'nC'],
          tags: { highway: 'tertiary', oneway: 'yes' },
        },
      ],
      [
        {
          id: 'rNoLeft',
          members: [
            { type: 'way', ref: 'wAB', role: 'from' },
            { type: 'node', ref: 'nB', role: 'via' },
            { type: 'way', ref: 'wBC', role: 'to' },
          ],
          tags: { type: 'restriction', restriction: 'no_left_turn' },
        },
      ],
    );

    expect(compiled.metadata.restrictionDiagnostics?.validCompiledCount).toBe(1);

    // Origin 20m along A->B, target 60m along B->C (straight off the road by 0m)
    const origin = { lng: BASE_LNG + DLNG_100M * 0.2, lat: BASE_LAT };
    const dest = { lng: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M * 0.6 };
    const tList = [{ id: 'target-bc', coordinates: dest }];

    const scooterRes = computeTravelEstimatesWithGraph(
      runtime,
      origin,
      'scooter',
      'auto_nearest_reference',
      tList,
    )['target-bc']!;
    expect(scooterRes.status).toBe('unreachable');
    expect(scooterRes.distanceMeters).toBeNull();

    const ebikeRes = computeTravelEstimatesWithGraph(
      runtime,
      origin,
      'ebike',
      'auto_nearest_reference',
      tList,
    )['target-bc']!;
    expect(ebikeRes.status).toBe('unreachable');
    expect(ebikeRes.distanceMeters).toBeNull();

    // Walking is exempt from vehicle turn restrictions and completes the 140m route
    const walkRes = computeTravelEstimatesWithGraph(
      runtime,
      origin,
      'walking',
      'auto_nearest_reference',
      tList,
    )['target-bc']!;
    expect(walkRes.status).toBe('road_network');
    expect(walkRes.distanceMeters).toBeGreaterThanOrEqual(130);
    expect(walkRes.distanceMeters).toBeLessThanOrEqual(150);
  });

  it('supports legal jug-handle detours, entering-direction specificity, only_turn, restriction:motorcycle, and except=bicycle', () => {
    // 1. Add alternative detour B -> D -> C so A->B->D->C works cleanly despite no_left_turn(A->B->C)
    const { runtime: detourGraph } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
        { id: 'nC', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M, tags: {} },
        { id: 'nD', lon: BASE_LNG + DLNG_100M * 2, lat: BASE_LAT, tags: {} },
        { id: 'nE', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT - DLAT_100M, tags: {} },
      ],
      [
        { id: 'wAB', nds: ['nA', 'nB'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBC', nds: ['nB', 'nC'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBD', nds: ['nB', 'nD'], tags: { highway: 'residential' } },
        { id: 'wDC', nds: ['nD', 'nC'], tags: { highway: 'residential' } },
        { id: 'wEB', nds: ['nE', 'nB'], tags: { highway: 'tertiary', oneway: 'yes' } },
      ],
      [
        {
          id: 'rNoLeftAB',
          members: [
            { type: 'way', ref: 'wAB', role: 'from' },
            { type: 'node', ref: 'nB', role: 'via' },
            { type: 'way', ref: 'wBC', role: 'to' },
          ],
          tags: { type: 'restriction', restriction: 'no_left_turn' },
        },
      ],
    );

    const destC = [
      { id: 'dest-c', coordinates: { lng: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M * 0.6 } },
    ];
    // From A->B: cannot turn directly B->C (~140m), must detour B->D->C (~80+100+141+40 = ~361m)
    const fromAB = computeTravelEstimatesWithGraph(
      detourGraph,
      { lng: BASE_LNG + DLNG_100M * 0.2, lat: BASE_LAT },
      'scooter',
      'auto_nearest_reference',
      destC,
    )['dest-c']!;
    expect(fromAB.status).toBe('road_network');
    expect(fromAB.exactDistanceMeters!).toBeGreaterThan(250);

    // From E->B (different entering way): CAN proceed straight through B->C directly (~140m)
    const fromEB = computeTravelEstimatesWithGraph(
      detourGraph,
      { lng: BASE_LNG + DLNG_100M, lat: BASE_LAT - DLAT_100M * 0.8 },
      'scooter',
      'auto_nearest_reference',
      destC,
    )['dest-c']!;
    expect(fromEB.status).toBe('road_network');
    expect(fromEB.exactDistanceMeters!).toBeLessThan(180);

    // 2. only_straight_on (A->B->D only): blocks A->B->C while allowing A->B->D and E->B->C
    const { runtime: onlyTurnGraph } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
        { id: 'nC', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M, tags: {} },
        { id: 'nD', lon: BASE_LNG + DLNG_100M * 2, lat: BASE_LAT, tags: {} },
        { id: 'nE', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT - DLAT_100M, tags: {} },
      ],
      [
        { id: 'wAB', nds: ['nA', 'nB'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBC', nds: ['nB', 'nC'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBD', nds: ['nB', 'nD'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wEB', nds: ['nE', 'nB'], tags: { highway: 'tertiary', oneway: 'yes' } },
      ],
      [
        {
          id: 'rOnlyStraight',
          members: [
            { type: 'way', ref: 'wAB', role: 'from' },
            { type: 'node', ref: 'nB', role: 'via' },
            { type: 'way', ref: 'wBD', role: 'to' },
          ],
          tags: { type: 'restriction', restriction: 'only_straight_on' },
        },
      ],
    );

    const originAB = { lng: BASE_LNG + DLNG_100M * 0.2, lat: BASE_LAT };
    const resOnlyBlocked = computeTravelEstimatesWithGraph(
      onlyTurnGraph,
      originAB,
      'scooter',
      'auto_nearest_reference',
      destC,
    )['dest-c']!;
    expect(resOnlyBlocked.status).toBe('unreachable');

    const resOnlyAllowedD = computeTravelEstimatesWithGraph(
      onlyTurnGraph,
      originAB,
      'scooter',
      'auto_nearest_reference',
      [{ id: 'dest-d', coordinates: { lng: BASE_LNG + DLNG_100M * 1.6, lat: BASE_LAT } }],
    )['dest-d']!;
    expect(resOnlyAllowedD.status).toBe('road_network');

    const resEBUnrestricted = computeTravelEstimatesWithGraph(
      onlyTurnGraph,
      { lng: BASE_LNG + DLNG_100M, lat: BASE_LAT - DLAT_100M * 0.8 },
      'scooter',
      'auto_nearest_reference',
      destC,
    )['dest-c']!;
    expect(resEBUnrestricted.status).toBe('road_network');

    // 3. except=bicycle and restriction:motorcycle apply to scooter but exempt ebike
    const { runtime: exceptBikeGraph } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
        { id: 'nC', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M, tags: {} },
      ],
      [
        { id: 'wAB', nds: ['nA', 'nB'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBC', nds: ['nB', 'nC'], tags: { highway: 'tertiary', oneway: 'yes' } },
      ],
      [
        {
          id: 'rMotoOnly',
          members: [
            { type: 'way', ref: 'wAB', role: 'from' },
            { type: 'node', ref: 'nB', role: 'via' },
            { type: 'way', ref: 'wBC', role: 'to' },
          ],
          tags: { type: 'restriction', restriction: 'no_left_turn', except: 'bicycle' },
        },
      ],
    );

    expect(
      computeTravelEstimatesWithGraph(
        exceptBikeGraph,
        originAB,
        'scooter',
        'auto_nearest_reference',
        destC,
      )['dest-c']!.status,
    ).toBe('unreachable');
    expect(
      computeTravelEstimatesWithGraph(
        exceptBikeGraph,
        originAB,
        'ebike',
        'auto_nearest_reference',
        destC,
      )['dest-c']!.status,
    ).toBe('road_network');

    // 4. Incomplete relation missing from/to is cleanly accounted in restrictionDiagnostics
    const { compiled: incompleteCompiled } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
      ],
      [{ id: 'wAB', nds: ['nA', 'nB'], tags: { highway: 'tertiary' } }],
      [
        {
          id: 'rBroken',
          members: [{ type: 'node', ref: 'nB', role: 'via' }],
          tags: { type: 'restriction', restriction: 'no_left_turn' },
        },
      ],
    );
    expect(incompleteCompiled.metadata.restrictionDiagnostics?.rawRelationCount).toBe(1);
    expect(incompleteCompiled.metadata.restrictionDiagnostics?.validCompiledCount).toBe(0);
  });

  it('blocks ebike/scooter from blind snapping onto pedestrian stairs or private ways while preserving curb setback access', () => {
    const { runtime: snapGraph } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
        { id: 'nC', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M, tags: {} },
        { id: 'nP1', lon: BASE_LNG + DLNG_100M * 3, lat: BASE_LAT, tags: {} },
        { id: 'nP2', lon: BASE_LNG + DLNG_100M * 3, lat: BASE_LAT + DLAT_100M, tags: {} },
        { id: 'nR1', lon: BASE_LNG + DLNG_100M * 2.7, lat: BASE_LAT, tags: {} },
        { id: 'nR2', lon: BASE_LNG + DLNG_100M * 2.7, lat: BASE_LAT + DLAT_100M, tags: {} },
      ],
      [
        { id: 'wRoad', nds: ['nA', 'nB'], tags: { highway: 'unclassified' } },
        { id: 'wSteps', nds: ['nB', 'nC'], tags: { highway: 'steps' } },
        { id: 'wPublic', nds: ['nR1', 'nR2'], tags: { highway: 'unclassified' } },
        { id: 'wPrivate', nds: ['nP1', 'nP2'], tags: { highway: 'service', access: 'private' } },
      ],
      [],
    );

    const originAB = { lng: BASE_LNG + DLNG_100M * 0.2, lat: BASE_LAT };
    // Even at 30m or 60m up the steps (<=50m straight to A->B road!), ebike MUST NOT claim road_network!
    const targetsOnSteps = [
      {
        id: 'stairs-30m',
        coordinates: { lng: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M * 0.3 },
      },
      {
        id: 'stairs-60m',
        coordinates: { lng: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M * 0.6 },
      },
    ];

    const ebikeSteps = computeTravelEstimatesWithGraph(
      snapGraph,
      originAB,
      'ebike',
      'auto_nearest_reference',
      targetsOnSteps,
    );
    expect(ebikeSteps['stairs-30m']!.status).toBe('unreachable');
    expect(ebikeSteps['stairs-60m']!.status).toBe('unreachable');

    // Walking handles stairs cleanly with walkingStepsFactor speed penalty
    const walkSteps = computeTravelEstimatesWithGraph(
      snapGraph,
      originAB,
      'walking',
      'auto_nearest_reference',
      targetsOnSteps,
    );
    expect(walkSteps['stairs-60m']!.status).toBe('road_network');
    expect(walkSteps['stairs-60m']!.distanceMeters).toBeGreaterThanOrEqual(130);

    // Private locked/gated service road prevents blind snapping onto nearby public road
    const originPublic = { lng: BASE_LNG + DLNG_100M * 2.7, lat: BASE_LAT + DLAT_100M * 0.1 };
    const privateTarget = [
      {
        id: 'behind-private',
        coordinates: { lng: BASE_LNG + DLNG_100M * 3.0, lat: BASE_LAT + DLAT_100M * 0.5 },
      },
    ];
    expect(
      computeTravelEstimatesWithGraph(
        snapGraph,
        originPublic,
        'scooter',
        'auto_nearest_reference',
        privateTarget,
      )['behind-private']!.status,
    ).toBe('unreachable');

    // Legitimate storefront curb setback (~25m off public road, no closer stairs/private fence) succeeds cleanly
    const storefrontCurb = [
      {
        id: 'storefront-25m',
        coordinates: { lng: BASE_LNG + DLNG_100M * 0.5, lat: BASE_LAT - DLAT_100M * 0.25 },
      },
    ];
    expect(
      computeTravelEstimatesWithGraph(
        snapGraph,
        originAB,
        'ebike',
        'auto_nearest_reference',
        storefrontCurb,
      )['storefront-25m']!.status,
    ).toBe('road_network');
  });

  it('makes fallbackEstimator respect scooterParkingId, includes lot internal transfer, and rejects unconfirmed permit tiers in auto mode', () => {
    const realData = loadRealCompiledGraph();
    const target = [{ id: shifan.id, coordinates: shifan.coordinates }];

    const fbEast = computeFallbackTravelEstimates(
      library.coordinates,
      'scooter',
      'moto-lot-east-gate',
      target,
    )[shifan.id]!;
    const fbDorm = computeFallbackTravelEstimates(
      library.coordinates,
      'scooter',
      'moto-lot-undergrad-dorm',
      target,
    )[shifan.id]!;
    const fbAuto = computeFallbackTravelEstimates(
      library.coordinates,
      'scooter',
      'auto_nearest_reference',
      target,
    )[shifan.id]!;

    // Chosen parking lot must meaningfully change fallback distance, time, and legs
    expect(fbEast.parkingLotId).toBe('moto-lot-east-gate');
    expect(fbDorm.parkingLotId).toBe('moto-lot-undergrad-dorm');
    expect(fbEast.exactDistanceMeters).not.toBe(fbDorm.exactDistanceMeters);
    expect(fbEast.legs!.walkMeters).not.toBe(fbDorm.legs!.walkMeters);
    expect(fbEast.legs!.rideMeters).not.toBe(fbDorm.legs!.rideMeters);
    expect(fbEast.legs!.transferOverheadSeconds).toBe(
      overlay.modelParameters.scooterParkingPickupSeconds,
    );
    expect(fbEast.isPermitTierUnconfirmed).toBe(false);

    // Auto nearest reference must ONLY evaluate X/Y/Z universal lots (never X-only undergrad-dorm), and flag permit unconfirmed
    expect(fbAuto.parkingLotId).not.toBe('moto-lot-undergrad-dorm');
    expect(fbAuto.isAssumedParkingLot).toBe(true);
    expect(fbAuto.isPermitTierUnconfirmed).toBe(true);

    const graphAuto = computeTravelEstimatesWithGraph(
      realData.graph,
      library.coordinates,
      'scooter',
      'auto_nearest_reference',
      target,
    )[shifan.id]!;
    expect(graphAuto.parkingLotId).not.toBe('moto-lot-undergrad-dorm');
    expect(graphAuto.isAssumedParkingLot).toBe(true);
    expect(graphAuto.isPermitTierUnconfirmed).toBe(true);
    expect(graphAuto.detailNote).toContain('資格未確認');
    // Verify internal lot walk transfer (~94m for east gate or ~103m for sw gate) is included
    expect(graphAuto.legs!.walkMeters).toBeGreaterThan(200);

    // Verify SSOT model parameters honesty
    expect(overlay.modelParameters.isCalibratedFieldTiming).toBe(false);
    expect(overlay.modelParameters.walkingStepsFactor).toBe(0.7);
    expect(overlay.modelParameters.ebikeOutsideKmh).toBe(20);
    expect(overlay.modelParameters.ebikeCampusLaneKmh).toBe(15);
    expect(overlay.modelParameters.scooterTertiaryKmh).toBe(30);
    expect(overlay.modelParameters.scooterMinorKmh).toBe(22);
    expect(overlay.modelParameters.scooterParkingPickupSeconds).toBe(60);
    expect(overlay.modelParameters.scooterParkingDropSeconds).toBe(60);
  });

  it('2.1 handles exact & decimeter-reconstructed junction vertices on oneway chains, endpoints, same-point, and turn restrictions cleanly', () => {
    const { compiled, runtime } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
        { id: 'nC', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M, tags: {} },
        { id: 'nD', lon: BASE_LNG + DLNG_100M * 2, lat: BASE_LAT, tags: {} },
      ],
      [
        { id: 'wAB', nds: ['nA', 'nB'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBC', nds: ['nB', 'nC'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBD', nds: ['nB', 'nD'], tags: { highway: 'tertiary', oneway: 'yes' } },
      ],
      [],
    );

    const exactB = { lng: BASE_LNG + DLNG_100M, lat: BASE_LAT };
    // Reconstruct node B directly from compiled integer decimeters (node index 1)
    const [originLng, originLat] = compiled.metadata.origin;
    const kx = getMetersPerDegLng(originLat);
    const scale = compiled.metadata.coordScaleMeters;
    const quantizedB = {
      lng: originLng + (compiled.nodes[2]! * scale) / kx,
      lat: originLat + (compiled.nodes[3]! * scale) / METERS_PER_DEG_LAT,
    };
    const destOnBC = [
      { id: 'bc-60', coordinates: { lng: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M * 0.6 } },
    ];
    const destAtEndpointC = [
      { id: 'end-c', coordinates: { lng: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M } },
    ];

    for (const originB of [exactB, quantizedB]) {
      const scooterBC = computeTravelEstimatesWithGraph(
        runtime,
        originB,
        'scooter',
        'auto_nearest_reference',
        destOnBC,
      )['bc-60']!;
      expect(scooterBC.status).toBe('road_network');
      expect(scooterBC.distanceMeters).toBeGreaterThanOrEqual(55);
      expect(scooterBC.distanceMeters).toBeLessThanOrEqual(65);

      const scooterBD = computeTravelEstimatesWithGraph(
        runtime,
        originB,
        'scooter',
        'auto_nearest_reference',
        [{ id: 'bd-50', coordinates: { lng: BASE_LNG + DLNG_100M * 1.5, lat: BASE_LAT } }],
      )['bd-50']!;
      expect(scooterBD.status).toBe('road_network');
    }

    // Endpoint C as destination starting from A->B mid-segment
    const destCRes = computeTravelEstimatesWithGraph(
      runtime,
      { lng: BASE_LNG + DLNG_100M * 0.2, lat: BASE_LAT },
      'scooter',
      'auto_nearest_reference',
      destAtEndpointC,
    )['end-c']!;
    expect(destCRes.status).toBe('road_network');
    expect(destCRes.distanceMeters).toBeGreaterThanOrEqual(170);

    // Identical origin === destination on intersection B
    const samePointRes = computeTravelEstimatesWithGraph(
      runtime,
      exactB,
      'scooter',
      'auto_nearest_reference',
      [{ id: 'same-b', coordinates: exactB }],
    )['same-b']!;
    expect(samePointRes.status).toBe('road_network');
    expect(samePointRes.exactDistanceMeters).toBeLessThanOrEqual(0.5);

    // Verify turn restriction no_left_turn(A->B->C) still blocks A -> B -> C while departing at B itself is allowed
    const { runtime: restrictedRuntime } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
        { id: 'nC', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M, tags: {} },
      ],
      [
        { id: 'wAB', nds: ['nA', 'nB'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBC', nds: ['nB', 'nC'], tags: { highway: 'tertiary', oneway: 'yes' } },
      ],
      [
        {
          id: 'rNoLeftAtB',
          members: [
            { type: 'way', ref: 'wAB', role: 'from' },
            { type: 'node', ref: 'nB', role: 'via' },
            { type: 'way', ref: 'wBC', role: 'to' },
          ],
          tags: { type: 'restriction', restriction: 'no_left_turn' },
        },
      ],
    );
    expect(
      computeTravelEstimatesWithGraph(
        restrictedRuntime,
        { lng: BASE_LNG, lat: BASE_LAT },
        'scooter',
        'auto_nearest_reference',
        destOnBC,
      )['bc-60']!.status,
    ).toBe('unreachable');
    expect(
      computeTravelEstimatesWithGraph(
        restrictedRuntime,
        exactB,
        'scooter',
        'auto_nearest_reference',
        destOnBC,
      )['bc-60']!.status,
    ).toBe('road_network');
  });

  it('2.2 preserves straight travel along A—B—C on single bidirectional way with restriction=no_u_turn at B', () => {
    const { compiled, runtime } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
        { id: 'nC', lon: BASE_LNG + DLNG_100M * 2, lat: BASE_LAT, tags: {} },
      ],
      [
        // Single two-way OSM way passing through A — B — C
        { id: 'wMain', nds: ['nA', 'nB', 'nC'], tags: { highway: 'tertiary' } },
      ],
      [
        {
          id: 'rNoUturnSameWay',
          members: [
            { type: 'way', ref: 'wMain', role: 'from' },
            { type: 'node', ref: 'nB', role: 'via' },
            { type: 'way', ref: 'wMain', role: 'to' },
          ],
          tags: { type: 'restriction', restriction: 'no_u_turn' },
        },
      ],
    );

    // Only A->B->A and C->B->C reversal edges are banned (2), never A->B->C or C->B->A!
    expect(compiled.metadata.restrictionDiagnostics?.validCompiledCount).toBe(2);

    const originAB20 = { lng: BASE_LNG + DLNG_100M * 0.2, lat: BASE_LAT };
    const destBC60 = [
      { id: 'straight-bc', coordinates: { lng: BASE_LNG + DLNG_100M * 1.6, lat: BASE_LAT } },
    ];

    const scooterRes = computeTravelEstimatesWithGraph(
      runtime,
      originAB20,
      'scooter',
      'auto_nearest_reference',
      destBC60,
    )['straight-bc']!;
    expect(scooterRes.status).toBe('road_network');
    expect(scooterRes.distanceMeters).toBeGreaterThanOrEqual(135);
    expect(scooterRes.distanceMeters).toBeLessThanOrEqual(145);

    const ebikeRes = computeTravelEstimatesWithGraph(
      runtime,
      originAB20,
      'ebike',
      'auto_nearest_reference',
      destBC60,
    )['straight-bc']!;
    expect(ebikeRes.status).toBe('road_network');
  });

  it('2.3 handles coexisting restriction + restriction:motorcycle without shadowing ebike, and records unsupported restriction types honestly', () => {
    const { runtime: bothBlockedRuntime } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
        { id: 'nC', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M, tags: {} },
      ],
      [
        { id: 'wAB', nds: ['nA', 'nB'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBC', nds: ['nB', 'nC'], tags: { highway: 'tertiary', oneway: 'yes' } },
      ],
      [
        {
          id: 'rBothGeneralAndMoto',
          members: [
            { type: 'way', ref: 'wAB', role: 'from' },
            { type: 'node', ref: 'nB', role: 'via' },
            { type: 'way', ref: 'wBC', role: 'to' },
          ],
          tags: {
            type: 'restriction',
            restriction: 'no_left_turn',
            'restriction:motorcycle': 'no_left_turn',
          },
        },
      ],
    );

    const originAB20 = { lng: BASE_LNG + DLNG_100M * 0.2, lat: BASE_LAT };
    const destBC60 = [
      { id: 'bc-60', coordinates: { lng: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M * 0.6 } },
    ];

    expect(
      computeTravelEstimatesWithGraph(
        bothBlockedRuntime,
        originAB20,
        'scooter',
        'auto_nearest_reference',
        destBC60,
      )['bc-60']!.status,
    ).toBe('unreachable');
    expect(
      computeTravelEstimatesWithGraph(
        bothBlockedRuntime,
        originAB20,
        'ebike',
        'auto_nearest_reference',
        destBC60,
      )['bc-60']!.status,
    ).toBe('unreachable');

    // Coexisting differing rules: restriction=only_straight_on + restriction:bicycle=no_left_turn + unsupported relations
    const { compiled: mixedCompiled, runtime: mixedRuntime } = buildSyntheticRuntimeGraph(
      [
        { id: 'nA', lon: BASE_LNG, lat: BASE_LAT, tags: {} },
        { id: 'nB', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT, tags: {} },
        { id: 'nC', lon: BASE_LNG + DLNG_100M, lat: BASE_LAT + DLAT_100M, tags: {} },
        { id: 'nD', lon: BASE_LNG + DLNG_100M * 2, lat: BASE_LAT, tags: {} },
      ],
      [
        { id: 'wAB', nds: ['nA', 'nB'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBC', nds: ['nB', 'nC'], tags: { highway: 'tertiary', oneway: 'yes' } },
        { id: 'wBD', nds: ['nB', 'nD'], tags: { highway: 'tertiary', oneway: 'yes' } },
      ],
      [
        {
          id: 'rMixed',
          members: [
            { type: 'way', ref: 'wAB', role: 'from' },
            { type: 'node', ref: 'nB', role: 'via' },
            { type: 'way', ref: 'wBD', role: 'to' },
          ],
          tags: {
            type: 'restriction',
            restriction: 'only_straight_on',
            'restriction:bicycle': 'no_right_turn',
          },
        },
        {
          id: 'rViaWay',
          members: [
            { type: 'way', ref: 'wAB', role: 'from' },
            { type: 'way', ref: 'wBC', role: 'via' },
            { type: 'way', ref: 'wBD', role: 'to' },
          ],
          tags: { type: 'restriction', restriction: 'no_u_turn' },
        },
        {
          id: 'rTimeConditional',
          members: [
            { type: 'way', ref: 'wAB', role: 'from' },
            { type: 'node', ref: 'nB', role: 'via' },
            { type: 'way', ref: 'wBC', role: 'to' },
          ],
          tags: { type: 'restriction', 'restriction:conditional': 'no_left_turn @ (07:00-09:00)' },
        },
        {
          id: 'rUnknownType',
          members: [
            { type: 'way', ref: 'wAB', role: 'from' },
            { type: 'node', ref: 'nB', role: 'via' },
            { type: 'way', ref: 'wBC', role: 'to' },
          ],
          tags: { type: 'restriction', restriction: 'no_custom_maneuver' },
        },
      ],
    );

    expect(mixedCompiled.metadata.restrictionDiagnostics?.skippedReasons).toEqual({
      missingMembers: 0,
      unsupportedViaWay: 1,
      unsupportedConditional: 1,
      unrecognizedType: 1,
      notApplicableMode: 0,
      noAdjacentGraphEdge: 0,
    });
    // Scooter gets only_straight_on(wAB->wBD), so wAB->wBC is blocked; ebike gets no_right_turn(wAB->wBD), so wAB->wBC is allowed
    expect(
      computeTravelEstimatesWithGraph(
        mixedRuntime,
        originAB20,
        'scooter',
        'auto_nearest_reference',
        destBC60,
      )['bc-60']!.status,
    ).toBe('unreachable');
    expect(
      computeTravelEstimatesWithGraph(
        mixedRuntime,
        originAB20,
        'ebike',
        'auto_nearest_reference',
        destBC60,
      )['bc-60']!.status,
    ).toBe('road_network');
  });

  it('3.x marks fallback campus walk override honestly as rough_estimate with 步行 and 粗略估算 formatting', () => {
    const louisa = restaurants.find((r) => r.id === 'ccu-campus-louisa')!;
    const fb = computeFallbackTravelEstimates(
      library.coordinates,
      'scooter',
      'auto_nearest_reference',
      [{ id: louisa.id, coordinates: louisa.coordinates }],
    )[louisa.id]!;

    expect(fb.status).toBe('rough_estimate');
    expect(fb.isCampusWalkOverride).toBe(true);
    expect(fb.basisLabel).toContain('粗略估算');

    const summary = formatCompactTravelSummary(fb);
    expect(summary.primaryText).toContain('約');
    expect(summary.primaryText).toContain('步行');
    expect(summary.badgeText).toBe('粗略估算（校內改計步行）');
    expect(summary.isEstimatedOrFallback).toBe(true);
  });

  it('Simple Fit 步行接駁保留實際店面，避免繞至車道', () => {
    const { graph } = loadRealCompiledGraph();
    const gate = landmarks.find((l) => l.id === 'landmark-ccu-gate')!;
    const shop = restaurants.find((r) => r.slug === 'simple-fit-ccu')!;
    const original = { ...shop.coordinates };
    const route = computeTravelEstimatesWithGraph(
      graph,
      gate.coordinates,
      'walking',
      'auto_nearest_reference',
      [shop],
    )[shop.id]!;
    expect(route.distanceMeters).toBeGreaterThanOrEqual(route.straightLineMeters);
    expect(route.distanceMeters).toBeLessThan(250);
    expect(shop.coordinates).toEqual(original);
  });

  it('6.2 verifies full 1218-combination matrix (7 landmarks × 3 modes × 58 formal restaurants) with zero sub-straight-line anomalies', () => {
    const realData = loadRealCompiledGraph();
    expect(landmarks).toHaveLength(7);
    expect(restaurants).toHaveLength(58);

    const targetList = restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates }));
    let verifiedPairs = 0;

    for (const lm of landmarks) {
      for (const mode of ['walking', 'ebike', 'scooter'] as const) {
        const res = computeTravelEstimatesWithGraph(
          realData.graph,
          lm.coordinates,
          mode,
          'auto_nearest_reference',
          targetList,
        );
        for (const t of targetList) {
          const est = res[t.id]!;
          expect(
            ['road_network', 'multimodal_parking', 'campus_walk_override'],
            `Failed at ${lm.id} -> ${t.id} (${mode}): ${est.status}`,
          ).toContain(est.status);
          expect(est.distanceMeters).not.toBeNull();
          expect(est.durationMinutes).not.toBeNull();
          expect(est.distanceMeters!).toBeGreaterThanOrEqual(est.straightLineMeters);
          verifiedPairs += 1;
        }
      }
    }
    expect(verifiedPairs).toBe(1218);
  });

  describe('Task 004 Rev 4 — Gate Scooter Parking Semantics & E-bike Walk-to-Vehicle Origin Reliability', () => {
    it('applies explicit motorcycle parking lot transfer from default CCU Main Gate (perimeter) so every lot produces distinct distance/time, while distant off-campus origins stay direct', () => {
      const realData = loadRealCompiledGraph();
      const gate = landmarks.find((l) => l.id === 'landmark-ccu-gate')!;
      const minxiong = landmarks.find((l) => l.id === 'landmark-minxiong-station')!;
      const shifan = restaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
      const target = [{ id: shifan.id, coordinates: shifan.coordinates }];

      const autoEst = computeTravelEstimatesWithGraph(
        realData.graph,
        gate.coordinates,
        'scooter',
        'auto_nearest_reference',
        target,
      )[shifan.id]!;
      const mainGateEst = computeTravelEstimatesWithGraph(
        realData.graph,
        gate.coordinates,
        'scooter',
        'moto-lot-main-gate',
        target,
      )[shifan.id]!;
      const dormEst = computeTravelEstimatesWithGraph(
        realData.graph,
        gate.coordinates,
        'scooter',
        'moto-lot-undergrad-dorm',
        target,
      )[shifan.id]!;
      const swGateEst = computeTravelEstimatesWithGraph(
        realData.graph,
        gate.coordinates,
        'scooter',
        'moto-lot-sw-gate',
        target,
      )[shifan.id]!;
      const eastGateEst = computeTravelEstimatesWithGraph(
        realData.graph,
        gate.coordinates,
        'scooter',
        'moto-lot-east-gate',
        target,
      )[shifan.id]!;

      // Auto from gate stays direct road_network; every explicit lot triggers multimodal walk+pickup+ride
      expect(autoEst.status).toBe('road_network');
      for (const est of [mainGateEst, dormEst, swGateEst, eastGateEst]) {
        expect(est.status).toBe('multimodal_parking');
        expect(est.legs).toBeDefined();
        expect(est.legs!.walkMeters).toBeGreaterThan(0);
        expect(est.legs!.rideMeters).toBeGreaterThan(0);
      }

      // All 5 parking configurations must produce distinct distances
      const uniqueDistances = new Set([
        autoEst.distanceMeters,
        mainGateEst.distanceMeters,
        dormEst.distanceMeters,
        swGateEst.distanceMeters,
        eastGateEst.distanceMeters,
      ]);
      expect(uniqueDistances.size).toBe(5);

      // Fallback estimator matches the same gate-perimeter explicit parking semantics
      const fbMainGate = computeFallbackTravelEstimates(
        gate.coordinates,
        'scooter',
        'moto-lot-main-gate',
        target,
      )[shifan.id]!;
      const fbEastGate = computeFallbackTravelEstimates(
        gate.coordinates,
        'scooter',
        'moto-lot-east-gate',
        target,
      )[shifan.id]!;
      expect(fbMainGate.parkingLotId).toBe('moto-lot-main-gate');
      expect(fbEastGate.parkingLotId).toBe('moto-lot-east-gate');
      expect(fbMainGate.exactDistanceMeters).not.toBe(fbEastGate.exactDistanceMeters);

      // Distant off-campus origin (Minxiong Station) heading to off-campus store stays direct scooter ride
      const minxiongEst = computeTravelEstimatesWithGraph(
        realData.graph,
        minxiong.coordinates,
        'scooter',
        'moto-lot-east-gate',
        target,
      )[shifan.id]!;
      expect(minxiongEst.status).toBe('road_network');
    });

    it('bridges indoor campus buildings, plazas, and stair-isolated courtyards to legal e-bike roads via walking access without fabricating illegal bikeways', () => {
      const realData = loadRealCompiledGraph();
      const targetList = restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates }));

      const realisticCampusGpsPoints = [
        { name: '文學院／共教大樓內', lng: 120.4748, lat: 23.5625 },
        { name: '大禮堂／行政大樓廣場', lng: 120.473, lat: 23.5622 },
        { name: '管理學院大樓內（原階梯孤島）', lng: 120.4758, lat: 23.5612 },
        { name: '工學院中庭', lng: 120.4712, lat: 23.5638 },
        { name: '體育館前廣場', lng: 120.4718, lat: 23.565 },
        { name: '學士班宿舍中庭', lng: 120.4785, lat: 23.5632 },
        { name: '大吃套房巷內', lng: 120.4728, lat: 23.5562 },
      ];

      for (const pt of realisticCampusGpsPoints) {
        const res = computeTravelEstimatesWithGraph(
          realData.graph,
          { lng: pt.lng, lat: pt.lat },
          'ebike',
          'auto_nearest_reference',
          targetList,
        );
        for (const t of targetList) {
          const est = res[t.id]!;
          expect(
            est.status,
            `Expected road_network for ebike from ${pt.name} -> ${t.id}, got ${est.status} (${est.basisLabel})`,
          ).toBe('road_network');
          expect(est.basisLabel).not.toContain('起點無合法直接道路');
          expect(est.distanceMeters!).toBeGreaterThanOrEqual(est.straightLineMeters);
        }
      }

      // Campus-wide 195-point interior grid reliability check (no regression back to 75% / 42 failures)
      let campusTotal = 0;
      let ebikeOk = 0;
      let walkOk = 0;
      let originSnapFailures = 0;
      const sampleTargets = targetList.slice(0, 3);
      for (let lat = 23.559; lat <= 23.567; lat += 0.0005) {
        for (let lng = 120.469; lng <= 120.481; lng += 0.0005) {
          const pt = { lng, lat };
          if (!isInsideCampusInterior(pt, realData.graph.overlay)) continue;
          campusTotal += 1;
          const eRes = computeTravelEstimatesWithGraph(
            realData.graph,
            pt,
            'ebike',
            'auto_nearest_reference',
            sampleTargets,
          );
          const wRes = computeTravelEstimatesWithGraph(
            realData.graph,
            pt,
            'walking',
            'auto_nearest_reference',
            sampleTargets,
          );
          const eList = Object.values(eRes);
          if (eList.every((e) => e.status === 'road_network')) ebikeOk += 1;
          if (eList.some((e) => e.basisLabel.includes('起點無合法直接道路'))) {
            originSnapFailures += 1;
          }
          if (Object.values(wRes).every((e) => e.status === 'road_network')) walkOk += 1;
        }
      }

      expect(campusTotal).toBeGreaterThanOrEqual(180);
      expect(originSnapFailures).toBe(0);
      expect(ebikeOk / campusTotal).toBeGreaterThanOrEqual(0.99);
      expect(walkOk / campusTotal).toBeGreaterThanOrEqual(0.99);
    }, 25_000);
  });
});
