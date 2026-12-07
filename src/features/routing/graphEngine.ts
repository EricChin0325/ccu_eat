import type { Coordinates } from '../restaurants/data/schema.ts';
import {
  haversineDistanceMeters,
  isInsideCampusInterior,
  isWithinRoutingServiceArea,
} from './campusOverlay.ts';
import { EDGE_FLAG, METERS_PER_DEG_LAT, ROAD_TIER, getMetersPerDegLng } from './constants.ts';
import type {
  CampusRoutingOverlay,
  CompactRoadGraphData,
  MotorcycleParkingLot,
  ScooterParkingId,
  TravelEstimate,
  TravelMode,
} from './types.ts';

export interface RoadTargetPoint {
  id: string;
  coordinates: Coordinates;
}

interface DirectedEdge {
  dirIdx: number;
  edgeIdx: number;
  from: number;
  to: number;
  distM: number;
  timeSec: number;
  isDismount: boolean;
}

interface EdgeSegmentMeta {
  edgeIdx: number;
  u: number;
  v: number;
  distM: number;
  flags: number;
  tier: number;
}

interface SnappedLocation {
  edgeIdx: number;
  t: number;
  u: number;
  v: number;
  flags: number;
  snapX: number;
  snapY: number;
  snapDistM: number;
  distToU: number;
  distToV: number;
  fwdSpeedMps: number;
  bwdSpeedMps: number;
  isDismount: boolean;
}

interface TurnRule {
  fromNode: number;
  toNode: number;
  fromEdgeIdx?: number;
  toEdgeIdx?: number;
  kind: 'no_turn' | 'only_turn';
  appliesToModes?: Array<'ebike' | 'scooter'>;
}

interface EdgeDijkstraTree {
  mode: TravelMode;
  bestTimeByDirEdge: Float64Array;
  bestDistByDirEdge: Float64Array;
  usedDismountByDirEdge: Uint8Array;
  originSnap: SnappedLocation;
  originVertex: {
    node: number;
    timeSec: number;
    distM: number;
  } | null;
  originXY: [number, number];
}

export interface RuntimeRoadGraph {
  overlay: CampusRoutingOverlay;
  originLng: number;
  originLat: number;
  kx: number;
  ky: number;
  nodeCount: number;
  nodesX: Float32Array;
  nodesY: Float32Array;
  segments: EdgeSegmentMeta[];
  dirEdgesByMode: Record<TravelMode, DirectedEdge[]>;
  outDirEdgesByMode: Record<TravelMode, number[][]>;
  inDirEdgesByMode: Record<TravelMode, number[][]>;
  gridCellSizeM: number;
  spatialGrid: Map<number, number[]>;
  restrictionsByVia: Map<number, TurnRule[]>;
  hasRestrictionAtNode: Uint8Array;
}

const MAX_DIRECT_VEHICLE_SNAP_M = 50;
const VERTEX_EPSILON_M = 0.25;

function getVertexSnapNode(snap: SnappedLocation, segDistM: number): number | null {
  const eps = Math.min(VERTEX_EPSILON_M, Math.max(0.05, segDistM * 0.25));
  const nearU = snap.distToU <= eps;
  const nearV = snap.distToV <= eps;
  if (nearU && nearV) return snap.distToU <= snap.distToV ? snap.u : snap.v;
  if (nearU) return snap.u;
  if (nearV) return snap.v;
  return null;
}

function getEdgeDirectionSpeedMps(
  flags: number,
  tier: number,
  direction: 'fwd' | 'bwd',
  mode: TravelMode,
  overlay: CampusRoutingOverlay,
): { speedMps: number; isDismount: boolean } {
  const params = overlay.modelParameters;

  if (mode === 'walking') {
    const ok =
      direction === 'fwd'
        ? Boolean(flags & EDGE_FLAG.WALK_FWD)
        : Boolean(flags & EDGE_FLAG.WALK_BWD);
    if (!ok) return { speedMps: 0, isDismount: false };
    const base = params.walkingKmh / 3.6;
    const speedMps = flags & EDGE_FLAG.IS_STAIRS ? base * params.walkingStepsFactor : base;
    return { speedMps, isDismount: false };
  }

  if (mode === 'ebike') {
    const rideOk =
      direction === 'fwd'
        ? Boolean(flags & EDGE_FLAG.EBIKE_RIDE_FWD)
        : Boolean(flags & EDGE_FLAG.EBIKE_RIDE_BWD);
    if (rideOk) {
      const kmh = flags & EDGE_FLAG.IS_CAMPUS ? params.ebikeCampusLaneKmh : params.ebikeOutsideKmh;
      return { speedMps: kmh / 3.6, isDismount: false };
    }
    const dismountOk =
      direction === 'fwd'
        ? Boolean(flags & EDGE_FLAG.EBIKE_DISMOUNT_FWD)
        : Boolean(flags & EDGE_FLAG.EBIKE_DISMOUNT_BWD);
    if (dismountOk) {
      return { speedMps: params.ebikeDismountKmh / 3.6, isDismount: true };
    }
    return { speedMps: 0, isDismount: false };
  }

  // scooter
  const ok =
    direction === 'fwd'
      ? Boolean(flags & EDGE_FLAG.SCOOTER_FWD)
      : Boolean(flags & EDGE_FLAG.SCOOTER_BWD);
  if (!ok) return { speedMps: 0, isDismount: false };

  let kmh = params.scooterMinorKmh;
  if (tier >= ROAD_TIER.SECONDARY) {
    kmh = params.scooterPrimaryKmh;
  } else if (tier === ROAD_TIER.TERTIARY) {
    kmh = params.scooterTertiaryKmh;
  }
  return { speedMps: kmh / 3.6, isDismount: false };
}

function gridKey(gx: number, gy: number): number {
  return ((gx + 2048) << 12) | (gy + 2048);
}

export function buildRuntimeRoadGraph(
  data: CompactRoadGraphData,
  overlay: CampusRoutingOverlay,
): RuntimeRoadGraph {
  const [originLng, originLat] = data.metadata.origin;
  const kx = getMetersPerDegLng(originLat);
  const ky = METERS_PER_DEG_LAT;
  const scale = data.metadata.coordScaleMeters;
  const nodeCount = data.metadata.nodeCount;

  const nodesX = new Float32Array(nodeCount);
  const nodesY = new Float32Array(nodeCount);
  for (let i = 0; i < nodeCount; i++) {
    nodesX[i] = (data.nodes[i * 2] ?? 0) * scale;
    nodesY[i] = (data.nodes[i * 2 + 1] ?? 0) * scale;
  }

  const dirEdgesByMode: Record<TravelMode, DirectedEdge[]> = {
    walking: [],
    ebike: [],
    scooter: [],
  };
  const outDirEdgesByMode: Record<TravelMode, number[][]> = {
    walking: Array.from({ length: nodeCount }, () => []),
    ebike: Array.from({ length: nodeCount }, () => []),
    scooter: Array.from({ length: nodeCount }, () => []),
  };
  const inDirEdgesByMode: Record<TravelMode, number[][]> = {
    walking: Array.from({ length: nodeCount }, () => []),
    ebike: Array.from({ length: nodeCount }, () => []),
    scooter: Array.from({ length: nodeCount }, () => []),
  };

  const gridCellSizeM = 60;
  const spatialGrid = new Map<number, number[]>();
  const segments: EdgeSegmentMeta[] = new Array(data.edges.length);

  for (let idx = 0; idx < data.edges.length; idx++) {
    const [u, v, distDm, flags, tier] = data.edges[idx]!;
    const distM = distDm * 0.1;
    segments[idx] = { edgeIdx: idx, u, v, distM, flags, tier };

    for (const mode of ['walking', 'ebike', 'scooter'] as const) {
      const dirList = dirEdgesByMode[mode];
      const outList = outDirEdgesByMode[mode];
      const inList = inDirEdgesByMode[mode];

      const fwd = getEdgeDirectionSpeedMps(flags, tier, 'fwd', mode, overlay);
      if (fwd.speedMps > 0) {
        const dirIdx = dirList.length;
        dirList.push({
          dirIdx,
          edgeIdx: idx,
          from: u,
          to: v,
          distM,
          timeSec: distM / fwd.speedMps,
          isDismount: fwd.isDismount,
        });
        outList[u]!.push(dirIdx);
        inList[v]!.push(dirIdx);
      }

      const bwd = getEdgeDirectionSpeedMps(flags, tier, 'bwd', mode, overlay);
      if (bwd.speedMps > 0) {
        const dirIdx = dirList.length;
        dirList.push({
          dirIdx,
          edgeIdx: idx,
          from: v,
          to: u,
          distM,
          timeSec: distM / bwd.speedMps,
          isDismount: bwd.isDismount,
        });
        outList[v]!.push(dirIdx);
        inList[u]!.push(dirIdx);
      }
    }

    const ux = nodesX[u]!;
    const uy = nodesY[u]!;
    const vx = nodesX[v]!;
    const vy = nodesY[v]!;
    const minGx = Math.floor(Math.min(ux, vx) / gridCellSizeM);
    const maxGx = Math.floor(Math.max(ux, vx) / gridCellSizeM);
    const minGy = Math.floor(Math.min(uy, vy) / gridCellSizeM);
    const maxGy = Math.floor(Math.max(uy, vy) / gridCellSizeM);

    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gy = minGy; gy <= maxGy; gy++) {
        const key = gridKey(gx, gy);
        let bucket = spatialGrid.get(key);
        if (!bucket) {
          bucket = [];
          spatialGrid.set(key, bucket);
        }
        bucket.push(idx);
      }
    }
  }

  const restrictionsByVia: RuntimeRoadGraph['restrictionsByVia'] = new Map();
  const hasRestrictionAtNode = new Uint8Array(nodeCount);
  if (data.restrictions) {
    for (const r of data.restrictions) {
      let list = restrictionsByVia.get(r.viaNode);
      if (!list) {
        list = [];
        restrictionsByVia.set(r.viaNode, list);
      }
      hasRestrictionAtNode[r.viaNode] = 1;
      list.push({
        fromNode: r.fromNode,
        toNode: r.toNode,
        fromEdgeIdx: r.fromEdgeIdx,
        toEdgeIdx: r.toEdgeIdx,
        kind: r.kind,
        appliesToModes: r.appliesToModes,
      });
    }
  }

  return {
    overlay,
    originLng,
    originLat,
    kx,
    ky,
    nodeCount,
    nodesX,
    nodesY,
    segments,
    dirEdgesByMode,
    outDirEdgesByMode,
    inDirEdgesByMode,
    gridCellSizeM,
    spatialGrid,
    restrictionsByVia,
    hasRestrictionAtNode,
  };
}

function projectToXY(graph: RuntimeRoadGraph, pt: Coordinates): [number, number] {
  return [(pt.lng - graph.originLng) * graph.kx, (pt.lat - graph.originLat) * graph.ky];
}

function snapToNearestSegment(
  graph: RuntimeRoadGraph,
  pt: Coordinates,
  mode: TravelMode | null,
  maxRadiusM: number,
): SnappedLocation | null {
  const [px, py] = projectToXY(graph, pt);
  const centerGx = Math.floor(px / graph.gridCellSizeM);
  const centerGy = Math.floor(py / graph.gridCellSizeM);
  const cellRadius = Math.ceil(maxRadiusM / graph.gridCellSizeM);

  const visited = new Set<number>();
  let best: SnappedLocation | null = null;
  let bestDist2 = maxRadiusM * maxRadiusM;

  for (let ring = 0; ring <= cellRadius; ring++) {
    if (best && (ring - 1) * graph.gridCellSizeM > Math.sqrt(bestDist2)) {
      break;
    }

    for (let gx = centerGx - ring; gx <= centerGx + ring; gx++) {
      for (let gy = centerGy - ring; gy <= centerGy + ring; gy++) {
        if (Math.max(Math.abs(gx - centerGx), Math.abs(gy - centerGy)) !== ring) continue;
        const bucket = graph.spatialGrid.get(gridKey(gx, gy));
        if (!bucket) continue;

        for (let b = 0; b < bucket.length; b++) {
          const edgeIdx = bucket[b]!;
          if (visited.has(edgeIdx)) continue;
          visited.add(edgeIdx);

          const seg = graph.segments[edgeIdx]!;
          let fwdSpeedMps = 0;
          let bwdSpeedMps = 0;
          let isDismount = false;

          if (mode !== null) {
            const fwd = getEdgeDirectionSpeedMps(seg.flags, seg.tier, 'fwd', mode, graph.overlay);
            const bwd = getEdgeDirectionSpeedMps(seg.flags, seg.tier, 'bwd', mode, graph.overlay);
            if (fwd.speedMps <= 0 && bwd.speedMps <= 0) continue;
            fwdSpeedMps = fwd.speedMps;
            bwdSpeedMps = bwd.speedMps;
            isDismount = fwd.isDismount || bwd.isDismount;
          }

          const ax = graph.nodesX[seg.u]!;
          const ay = graph.nodesY[seg.u]!;
          const bx = graph.nodesX[seg.v]!;
          const by = graph.nodesY[seg.v]!;

          const dx = bx - ax;
          const dy = by - ay;
          const len2 = dx * dx + dy * dy;
          const t =
            len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
          const sx = ax + t * dx;
          const sy = ay + t * dy;
          const d2 = (px - sx) * (px - sx) + (py - sy) * (py - sy);

          if (d2 < bestDist2) {
            bestDist2 = d2;
            const distToU = seg.distM * t;
            const distToV = seg.distM * (1 - t);
            best = {
              edgeIdx,
              t,
              u: seg.u,
              v: seg.v,
              flags: seg.flags,
              snapX: sx,
              snapY: sy,
              snapDistM: Math.sqrt(d2),
              distToU,
              distToV,
              fwdSpeedMps,
              bwdSpeedMps,
              isDismount,
            };
          }
        }
      }
    }
  }

  return best;
}

/**
 * Verifies that snapping `pt` to a road legal for `mode` does not jump across
 * stairs, private/blocked ways, or unconfirmed pedestrian-only corridors.
 */
function snapLegallyForMode(
  graph: RuntimeRoadGraph,
  pt: Coordinates,
  mode: TravelMode,
): SnappedLocation | null {
  const maxSnap = graph.overlay.modelParameters.maxSnapDistanceMeters;
  const searchRadius = mode === 'walking' ? maxSnap : Math.min(maxSnap, MAX_DIRECT_VEHICLE_SNAP_M);
  const physicalSnap = snapToNearestSegment(graph, pt, null, searchRadius);
  const modeSnap = snapToNearestSegment(graph, pt, mode, searchRadius);
  if (!modeSnap) return null;

  // Reject points located closer to a locked/private/access=no physical way
  if (
    physicalSnap &&
    (physicalSnap.flags & EDGE_FLAG.IS_PRIVATE_OR_BLOCKED) !== 0 &&
    physicalSnap.snapDistM + 5 < modeSnap.snapDistM
  ) {
    return null;
  }

  if (mode === 'walking') {
    if (modeSnap.snapDistM > 80 && physicalSnap && physicalSnap.edgeIdx !== modeSnap.edgeIdx) {
      return null;
    }
    return modeSnap;
  }

  // Vehicles (ebike / scooter) cannot teleport off stairs or deep pedestrian-only corridors onto roads
  if (modeSnap.snapDistM > MAX_DIRECT_VEHICLE_SNAP_M) {
    return null;
  }

  if (physicalSnap && physicalSnap.edgeIdx !== modeSnap.edgeIdx) {
    const physicalIsStairs = (physicalSnap.flags & EDGE_FLAG.IS_STAIRS) !== 0;
    const physicalAllowsMode =
      mode === 'ebike'
        ? Boolean(
            physicalSnap.flags &
            (EDGE_FLAG.EBIKE_RIDE_FWD |
              EDGE_FLAG.EBIKE_RIDE_BWD |
              EDGE_FLAG.EBIKE_DISMOUNT_FWD |
              EDGE_FLAG.EBIKE_DISMOUNT_BWD),
          )
        : Boolean(physicalSnap.flags & (EDGE_FLAG.SCOOTER_FWD | EDGE_FLAG.SCOOTER_BWD));

    if (!physicalAllowsMode) {
      // Directly on/adjacent to stairs (steps): strictly forbidden for ebike/scooter direct snap
      if (physicalIsStairs && physicalSnap.snapDistM + 3 < modeSnap.snapDistM) {
        return null;
      }
      // Deep inside a pedestrian-only corridor beyond normal storefront curb setback (>35m from road, >15m nearer to path)
      if (modeSnap.snapDistM > 35 && modeSnap.snapDistM - physicalSnap.snapDistM > 15) {
        return null;
      }
    }
  }

  return modeSnap;
}

function isTurnAllowed(
  graph: RuntimeRoadGraph,
  viaNode: number,
  fromNode: number,
  fromEdgeIdx: number,
  toNode: number,
  toEdgeIdx: number,
  mode: TravelMode,
): boolean {
  if (mode === 'walking') return true;
  const rules = graph.restrictionsByVia.get(viaNode);
  if (!rules || rules.length === 0) return true;

  let hasMatchingOnlyRule = false;
  let matchedAnyOnlyTarget = false;

  for (let i = 0; i < rules.length; i++) {
    const r = rules[i]!;
    if (r.appliesToModes && !r.appliesToModes.includes(mode)) continue;

    const matchesFrom =
      r.fromEdgeIdx !== undefined ? r.fromEdgeIdx === fromEdgeIdx : r.fromNode === fromNode;
    if (!matchesFrom) continue;

    const matchesTo = r.toEdgeIdx !== undefined ? r.toEdgeIdx === toEdgeIdx : r.toNode === toNode;

    if (r.kind === 'only_turn') {
      hasMatchingOnlyRule = true;
      if (matchesTo) matchedAnyOnlyTarget = true;
    } else if (r.kind === 'no_turn' && matchesTo) {
      return false;
    }
  }

  if (hasMatchingOnlyRule && !matchedAnyOnlyTarget) {
    return false;
  }
  return true;
}

class MinHeap {
  private times: number[] = [];
  private states: number[] = [];
  lastPopTime = 0;
  lastPopState = 0;

  get size(): number {
    return this.states.length;
  }

  push(time: number, state: number): void {
    const times = this.times;
    const states = this.states;
    times.push(time);
    states.push(state);
    let idx = states.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      const pTime = times[parent]!;
      const cTime = times[idx]!;
      if (pTime <= cTime) break;
      times[parent] = cTime;
      times[idx] = pTime;
      const pState = states[parent]!;
      states[parent] = states[idx]!;
      states[idx] = pState;
      idx = parent;
    }
  }

  popIntoFields(): void {
    const times = this.times;
    const states = this.states;
    this.lastPopTime = times[0]!;
    this.lastPopState = states[0]!;
    const lastTime = times.pop()!;
    const lastState = states.pop()!;
    const n = states.length;
    if (n > 0) {
      times[0] = lastTime;
      states[0] = lastState;
      let idx = 0;
      while (true) {
        let smallest = idx;
        const left = 2 * idx + 1;
        const right = 2 * idx + 2;
        if (left < n && times[left]! < times[smallest]!) smallest = left;
        if (right < n && times[right]! < times[smallest]!) smallest = right;
        if (smallest === idx) break;
        const t = times[idx]!;
        times[idx] = times[smallest]!;
        times[smallest] = t;
        const s = states[idx]!;
        states[idx] = states[smallest]!;
        states[smallest] = s;
        idx = smallest;
      }
    }
  }
}

function runDijkstraFromOrigin(
  graph: RuntimeRoadGraph,
  originPt: Coordinates,
  mode: TravelMode,
): EdgeDijkstraTree | null {
  const snap = snapLegallyForMode(graph, originPt, mode);
  if (!snap) return null;

  const dirEdges = graph.dirEdgesByMode[mode];
  const outByNode = graph.outDirEdgesByMode[mode];
  const mCount = dirEdges.length;

  const bestTimeByDirEdge = new Float64Array(mCount).fill(Infinity);
  const bestDistByDirEdge = new Float64Array(mCount).fill(Infinity);
  const usedDismountByDirEdge = new Uint8Array(mCount);

  const walkAccessMps = graph.overlay.modelParameters.walkingKmh / 3.6;
  const originAccessTime = snap.snapDistM / walkAccessMps;
  const heap = new MinHeap();

  const originSegDistM = graph.segments[snap.edgeIdx]!.distM;
  const originVertexNode = getVertexSnapNode(snap, originSegDistM);
  const originVertex =
    originVertexNode !== null
      ? { node: originVertexNode, timeSec: originAccessTime, distM: snap.snapDistM }
      : null;

  if (originVertex) {
    // Origin lies directly on intersection node `originVertex.node`:
    // Allow departing along ANY legally outgoing edge from that vertex regardless of
    // whichever incident edge `snap` happened to bind to.
    const outEdges = outByNode[originVertex.node]!;
    for (let i = 0; i < outEdges.length; i++) {
      const nextIdx = outEdges[i]!;
      const ne = dirEdges[nextIdx]!;
      const nt = originVertex.timeSec + ne.timeSec;
      if (nt < bestTimeByDirEdge[nextIdx]!) {
        bestTimeByDirEdge[nextIdx] = nt;
        bestDistByDirEdge[nextIdx] = originVertex.distM + ne.distM;
        usedDismountByDirEdge[nextIdx] = ne.isDismount ? 1 : 0;
        heap.push(nt, nextIdx);
      }
    }
  } else {
    // Mid-segment origin: seed backward directed edge (v -> u) if legally traversable snap -> u
    if (snap.bwdSpeedMps > 0) {
      const tU = originAccessTime + snap.distToU / snap.bwdSpeedMps;
      const dU = snap.snapDistM + snap.distToU;
      const bwdDir = dirEdges.find((d) => d.edgeIdx === snap.edgeIdx && d.to === snap.u);
      if (bwdDir && tU < bestTimeByDirEdge[bwdDir.dirIdx]!) {
        bestTimeByDirEdge[bwdDir.dirIdx] = tU;
        bestDistByDirEdge[bwdDir.dirIdx] = dU;
        usedDismountByDirEdge[bwdDir.dirIdx] = snap.isDismount ? 1 : 0;
        heap.push(tU, bwdDir.dirIdx);
      }
    }

    // Mid-segment origin: seed forward directed edge (u -> v) if legally traversable snap -> v
    if (snap.fwdSpeedMps > 0) {
      const tV = originAccessTime + snap.distToV / snap.fwdSpeedMps;
      const dV = snap.snapDistM + snap.distToV;
      const fwdDir = dirEdges.find((d) => d.edgeIdx === snap.edgeIdx && d.to === snap.v);
      if (fwdDir && tV < bestTimeByDirEdge[fwdDir.dirIdx]!) {
        bestTimeByDirEdge[fwdDir.dirIdx] = tV;
        bestDistByDirEdge[fwdDir.dirIdx] = dV;
        usedDismountByDirEdge[fwdDir.dirIdx] = snap.isDismount ? 1 : 0;
        heap.push(tV, fwdDir.dirIdx);
      }
    }
  }

  const checkTurns = mode !== 'walking';
  const hasRestrictionAtNode = graph.hasRestrictionAtNode;

  // Edge-state Dijkstra enforcing incoming -> outgoing turn restrictions
  while (heap.size > 0) {
    heap.popIntoFields();
    const curT = heap.lastPopTime;
    const curDirIdx = heap.lastPopState;
    if (curT > bestTimeByDirEdge[curDirIdx]!) continue;

    const curEdge = dirEdges[curDirIdx]!;
    const via = curEdge.to;
    const outIndices = outByNode[via]!;
    const curD = bestDistByDirEdge[curDirIdx]!;
    const curDismount = usedDismountByDirEdge[curDirIdx]!;
    const viaRestricted = checkTurns && hasRestrictionAtNode[via] === 1;

    for (let i = 0; i < outIndices.length; i++) {
      const nextDirIdx = outIndices[i]!;
      const nextEdge = dirEdges[nextDirIdx]!;

      if (
        viaRestricted &&
        !isTurnAllowed(
          graph,
          via,
          curEdge.from,
          curEdge.edgeIdx,
          nextEdge.to,
          nextEdge.edgeIdx,
          mode,
        )
      ) {
        continue;
      }

      const nextT = curT + nextEdge.timeSec;
      if (nextT < bestTimeByDirEdge[nextDirIdx]!) {
        bestTimeByDirEdge[nextDirIdx] = nextT;
        bestDistByDirEdge[nextDirIdx] = curD + nextEdge.distM;
        usedDismountByDirEdge[nextDirIdx] = curDismount || nextEdge.isDismount ? 1 : 0;
        heap.push(nextT, nextDirIdx);
      }
    }
  }

  return {
    mode,
    bestTimeByDirEdge,
    bestDistByDirEdge,
    usedDismountByDirEdge,
    originSnap: snap,
    originVertex,
    originXY: projectToXY(graph, originPt),
  };
}

interface QueryRouteResult {
  distanceMeters: number;
  durationSeconds: number;
  usedDismount: boolean;
}

function queryDestinationFromTree(
  graph: RuntimeRoadGraph,
  tree: EdgeDijkstraTree,
  destPt: Coordinates,
  mode: TravelMode,
  precomputedDestSnap?: SnappedLocation | null,
): QueryRouteResult | null {
  const destSnap =
    precomputedDestSnap !== undefined
      ? precomputedDestSnap
      : snapLegallyForMode(graph, destPt, mode);
  if (!destSnap) return null;

  const walkAccessMps = graph.overlay.modelParameters.walkingKmh / 3.6;
  const destAccessTime = destSnap.snapDistM / walkAccessMps;
  const dirEdges = graph.dirEdgesByMode[mode];
  const inByNode = graph.inDirEdgesByMode[mode];
  const destSegDistM = graph.segments[destSnap.edgeIdx]!.distM;
  const destVertexNode = getVertexSnapNode(destSnap, destSegDistM);

  let bestTime = Infinity;
  let bestDist = Infinity;
  let bestDismount = false;

  // 1. Same-edge direct route (no intersection transition needed)
  if (tree.originSnap.edgeIdx === destSnap.edgeIdx) {
    const dt = destSnap.t - tree.originSnap.t;
    const segDist = Math.abs(dt) * destSegDistM;
    const speedMps =
      segDist <= VERTEX_EPSILON_M
        ? destSnap.fwdSpeedMps || destSnap.bwdSpeedMps || walkAccessMps
        : dt >= 0
          ? destSnap.fwdSpeedMps
          : destSnap.bwdSpeedMps;
    if (speedMps > 0) {
      const originAccessTime = tree.originSnap.snapDistM / walkAccessMps;
      const totalD = tree.originSnap.snapDistM + segDist + destSnap.snapDistM;
      const totalT = originAccessTime + segDist / speedMps + destAccessTime;
      bestTime = totalT;
      bestDist = totalD;
      bestDismount = destSnap.isDismount;
    }
  }

  // 2. Origin starts directly at an intersection vertex -> allow same-vertex match or direct start onto destSnap
  if (tree.originVertex) {
    if (destVertexNode !== null && tree.originVertex.node === destVertexNode) {
      const totalT = tree.originVertex.timeSec + destAccessTime;
      const totalD = tree.originVertex.distM + destSnap.snapDistM;
      if (totalT < bestTime) {
        bestTime = totalT;
        bestDist = totalD;
        bestDismount = false;
      }
    }
    if (tree.originVertex.node === destSnap.u && destSnap.fwdSpeedMps > 0) {
      const totalT =
        tree.originVertex.timeSec + destSnap.distToU / destSnap.fwdSpeedMps + destAccessTime;
      const totalD = tree.originVertex.distM + destSnap.distToU + destSnap.snapDistM;
      if (totalT < bestTime) {
        bestTime = totalT;
        bestDist = totalD;
        bestDismount = destSnap.isDismount;
      }
    }
    if (tree.originVertex.node === destSnap.v && destSnap.bwdSpeedMps > 0) {
      const totalT =
        tree.originVertex.timeSec + destSnap.distToV / destSnap.bwdSpeedMps + destAccessTime;
      const totalD = tree.originVertex.distM + destSnap.distToV + destSnap.snapDistM;
      if (totalT < bestTime) {
        bestTime = totalT;
        bestDist = totalD;
        bestDismount = destSnap.isDismount;
      }
    }
  }

  // 3. Destination lies directly on a road vertex/endpoint -> any incoming directed edge reaching that node finishes cleanly
  if (destVertexNode !== null) {
    const incomingToVertex = inByNode[destVertexNode]!;
    for (let i = 0; i < incomingToVertex.length; i++) {
      const inIdx = incomingToVertex[i]!;
      const arrT = tree.bestTimeByDirEdge[inIdx]!;
      if (!Number.isFinite(arrT)) continue;
      const totalT = arrT + destAccessTime;
      const totalD = tree.bestDistByDirEdge[inIdx]! + destSnap.snapDistM;
      if (totalT < bestTime) {
        bestTime = totalT;
        bestDist = totalD;
        bestDismount = Boolean(tree.usedDismountByDirEdge[inIdx]!);
      }
    }
  }

  // 4. Arrive at destSnap.u via any legal incoming directed edge -> continue u -> destSnap
  if (destSnap.fwdSpeedMps > 0 && destVertexNode !== destSnap.u) {
    const incomingToU = inByNode[destSnap.u]!;
    for (let i = 0; i < incomingToU.length; i++) {
      const inIdx = incomingToU[i]!;
      const arrT = tree.bestTimeByDirEdge[inIdx]!;
      if (!Number.isFinite(arrT)) continue;

      const inEdge = dirEdges[inIdx]!;
      if (
        !isTurnAllowed(
          graph,
          destSnap.u,
          inEdge.from,
          inEdge.edgeIdx,
          destSnap.v,
          destSnap.edgeIdx,
          mode,
        )
      ) {
        continue;
      }

      const totalT = arrT + destSnap.distToU / destSnap.fwdSpeedMps + destAccessTime;
      const totalD = tree.bestDistByDirEdge[inIdx]! + destSnap.distToU + destSnap.snapDistM;
      if (totalT < bestTime) {
        bestTime = totalT;
        bestDist = totalD;
        bestDismount = Boolean(tree.usedDismountByDirEdge[inIdx]!) || destSnap.isDismount;
      }
    }
  }

  // 5. Arrive at destSnap.v via any legal incoming directed edge -> continue v -> destSnap
  if (destSnap.bwdSpeedMps > 0 && destVertexNode !== destSnap.v) {
    const incomingToV = inByNode[destSnap.v]!;
    for (let i = 0; i < incomingToV.length; i++) {
      const inIdx = incomingToV[i]!;
      const arrT = tree.bestTimeByDirEdge[inIdx]!;
      if (!Number.isFinite(arrT)) continue;

      const inEdge = dirEdges[inIdx]!;
      if (
        !isTurnAllowed(
          graph,
          destSnap.v,
          inEdge.from,
          inEdge.edgeIdx,
          destSnap.u,
          destSnap.edgeIdx,
          mode,
        )
      ) {
        continue;
      }

      const totalT = arrT + destSnap.distToV / destSnap.bwdSpeedMps + destAccessTime;
      const totalD = tree.bestDistByDirEdge[inIdx]! + destSnap.distToV + destSnap.snapDistM;
      if (totalT < bestTime) {
        bestTime = totalT;
        bestDist = totalD;
        bestDismount = Boolean(tree.usedDismountByDirEdge[inIdx]!) || destSnap.isDismount;
      }
    }
  }

  if (!Number.isFinite(bestTime) || !Number.isFinite(bestDist)) return null;
  return {
    distanceMeters: bestDist,
    durationSeconds: bestTime,
    usedDismount: bestDismount,
  };
}

function roundDistanceMeters(m: number): number {
  return Math.max(1, Math.round(m));
}

function roundDurationMinutes(seconds: number): number {
  return Math.max(1, Math.round(seconds / 60));
}

function getCandidateParkingLots(
  overlay: CampusRoutingOverlay,
  scooterParkingId: ScooterParkingId,
): {
  candidateLots: MotorcycleParkingLot[];
  isAssumedLot: boolean;
  isPermitTierUnconfirmed: boolean;
} {
  if (scooterParkingId !== 'auto_nearest_reference') {
    const selected = overlay.motorcycleParkingLots.find((l) => l.id === scooterParkingId);
    if (selected) {
      return {
        candidateLots: [selected],
        isAssumedLot: false,
        isPermitTierUnconfirmed: false,
      };
    }
  }

  // When user has NOT confirmed permit tier / lot, never silently assume X-only or X/Y-only lots
  const universalLots = overlay.motorcycleParkingLots.filter(
    (l) =>
      l.permitTiers.includes('X') && l.permitTiers.includes('Y') && l.permitTiers.includes('Z'),
  );
  return {
    candidateLots: universalLots.length > 0 ? universalLots : overlay.motorcycleParkingLots,
    isAssumedLot: true,
    isPermitTierUnconfirmed: true,
  };
}

export function computeTravelEstimatesWithGraph(
  graph: RuntimeRoadGraph,
  origin: Coordinates,
  mode: TravelMode,
  scooterParkingId: ScooterParkingId,
  targets: readonly RoadTargetPoint[],
): Record<string, TravelEstimate> {
  const overlay = graph.overlay;
  const params = overlay.modelParameters;
  const results: Record<string, TravelEstimate> = {};

  if (!isWithinRoutingServiceArea(origin, overlay)) {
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
        detailNote: '目前出發位置位於中正大學及民雄車站道路計算範圍外，不提供預估交通時間。',
      };
    }
    return results;
  }

  if (mode === 'walking' || mode === 'ebike') {
    const tree = runDijkstraFromOrigin(graph, origin, mode);
    for (const target of targets) {
      const straight = Math.round(haversineDistanceMeters(origin, target.coordinates));
      if (!tree) {
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'unreachable',
          distanceMeters: null,
          exactDistanceMeters: null,
          durationMinutes: null,
          durationSeconds: null,
          straightLineMeters: straight,
          basisLabel: '起點無合法直接道路',
          detailNote: '出發位置無法合法接駁至可通行道路，無法計算實際道路路線。',
        };
        continue;
      }

      const res = queryDestinationFromTree(graph, tree, target.coordinates, mode);
      if (!res) {
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'unreachable',
          distanceMeters: null,
          exactDistanceMeters: null,
          durationMinutes: null,
          durationSeconds: null,
          straightLineMeters: straight,
          basisLabel: '無合法道路路線',
          detailNote:
            mode === 'ebike'
              ? '受限於轉向限制、單向道、階梯或私人路段，無法以電動自行車合法抵達（未確認停車步行接駁）。'
              : '受限於道路連通性或管制規定，無法取得合法路徑。',
        };
        continue;
      }

      const exactDist = res.distanceMeters;
      const finalDist = roundDistanceMeters(exactDist);
      const finalSec = res.durationSeconds;
      const finalMin = roundDurationMinutes(finalSec);

      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'road_network',
        distanceMeters: finalDist,
        exactDistanceMeters: exactDist,
        durationMinutes: finalMin,
        durationSeconds: finalSec,
        straightLineMeters: straight,
        basisLabel:
          mode === 'ebike' && res.usedDismount
            ? '依道路路網計算（含紅磚道牽行）'
            : '依道路路網計算',
        detailNote:
          mode === 'ebike' && res.usedDismount
            ? `路線包含校園人行紅磚道／人行道，依中正校規以牽行速率（${params.ebikeDismountKmh} km/h）計算；騎乘須配戴安全帽並具校園車證（微電車須依法掛牌）。`
            : mode === 'ebike'
              ? `依校外 ${params.ebikeOutsideKmh} km/h、校內慢車道 ${params.ebikeCampusLaneKmh} km/h 模型推估，嚴格遵守單向道、轉向限制與階梯禁行；入校須辦車證並戴安全帽。`
              : `依行人步道、人行道與校園捷徑（${params.walkingKmh} km/h，階梯係數 ${params.walkingStepsFactor}）計算，不受汽機車單向限制。`,
        includesDismountSegment: mode === 'ebike' ? res.usedDismount : false,
      };
    }
    return results;
  }

  // Scooter mode: strictly enforce CCU campus motorcycle ban & 4-scenario logic
  const originInCampus = isInsideCampusInterior(origin, overlay);
  const { candidateLots, isAssumedLot, isPermitTierUnconfirmed } = getCandidateParkingLots(
    overlay,
    scooterParkingId,
  );

  const walkTreeFromOrigin = runDijkstraFromOrigin(graph, origin, 'walking');
  const directScooterTree = originInCampus ? null : runDijkstraFromOrigin(graph, origin, 'scooter');

  const scooterTreesByLotId = new Map<string, EdgeDijkstraTree | null>();
  const walkTreesByLotId = new Map<string, EdgeDijkstraTree | null>();
  const walkToLotResById = new Map<string, QueryRouteResult | null>();
  const scooterToLotResById = new Map<string, QueryRouteResult | null>();
  const lotInternalById = new Map<string, { meters: number; seconds: number }>();

  const pickupSec = params.scooterParkingPickupSeconds;
  const dropSec = params.scooterParkingDropSeconds;
  const walkSpeedMps = params.walkingKmh / 3.6;

  let hasAnyDestInCampus = false;
  let hasAnyDestOutsideCampus = false;
  for (const t of targets) {
    if (isInsideCampusInterior(t.coordinates, overlay)) {
      hasAnyDestInCampus = true;
    } else {
      hasAnyDestOutsideCampus = true;
    }
    if (hasAnyDestInCampus && hasAnyDestOutsideCampus) break;
  }

  for (const lot of candidateLots) {
    const lotInternalM = haversineDistanceMeters(lot.walkAccessPoint, lot.scooterAccessPoint);
    lotInternalById.set(lot.id, {
      meters: lotInternalM,
      seconds: lotInternalM / walkSpeedMps,
    });
  }

  if (originInCampus && hasAnyDestOutsideCampus) {
    for (const lot of candidateLots) {
      scooterTreesByLotId.set(
        lot.id,
        runDijkstraFromOrigin(graph, lot.scooterAccessPoint, 'scooter'),
      );
      walkToLotResById.set(
        lot.id,
        walkTreeFromOrigin
          ? queryDestinationFromTree(graph, walkTreeFromOrigin, lot.walkAccessPoint, 'walking')
          : null,
      );
    }
  }
  if (!originInCampus && hasAnyDestInCampus) {
    for (const lot of candidateLots) {
      walkTreesByLotId.set(lot.id, runDijkstraFromOrigin(graph, lot.walkAccessPoint, 'walking'));
      scooterToLotResById.set(
        lot.id,
        directScooterTree
          ? queryDestinationFromTree(graph, directScooterTree, lot.scooterAccessPoint, 'scooter')
          : null,
      );
    }
  }

  for (const target of targets) {
    const straight = Math.round(haversineDistanceMeters(origin, target.coordinates));
    const destInCampus = isInsideCampusInterior(target.coordinates, overlay);

    // Scenario 4: Inside campus -> Inside campus (pure legal walking)
    if (originInCampus && destInCampus) {
      const walkRes = walkTreeFromOrigin
        ? queryDestinationFromTree(graph, walkTreeFromOrigin, target.coordinates, 'walking')
        : null;

      if (!walkRes) {
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'unreachable',
          distanceMeters: null,
          exactDistanceMeters: null,
          durationMinutes: null,
          durationSeconds: null,
          straightLineMeters: straight,
          basisLabel: '校內禁行機車・步行無路線',
        };
      } else {
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'campus_walk_override',
          distanceMeters: roundDistanceMeters(walkRes.distanceMeters),
          exactDistanceMeters: walkRes.distanceMeters,
          durationMinutes: roundDurationMinutes(walkRes.durationSeconds),
          durationSeconds: walkRes.durationSeconds,
          straightLineMeters: straight,
          basisLabel: '校內禁行機車・改計步行',
          detailNote: '起迄皆位於中正大學校內，依校規禁止騎乘機車，改以合法步行路線計算。',
        };
      }
      continue;
    }

    // Scenario 1: Outside campus -> Outside campus (direct scooter road network)
    if (!originInCampus && !destInCampus) {
      const rideRes = directScooterTree
        ? queryDestinationFromTree(graph, directScooterTree, target.coordinates, 'scooter')
        : null;

      if (!rideRes) {
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'unreachable',
          distanceMeters: null,
          exactDistanceMeters: null,
          durationMinutes: null,
          durationSeconds: null,
          straightLineMeters: straight,
          basisLabel: '無合法機車路線',
          detailNote: '受限於單向道、轉向限制或道路連通性，無法經合法機車道路抵達。',
        };
      } else {
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'road_network',
          distanceMeters: roundDistanceMeters(rideRes.distanceMeters),
          exactDistanceMeters: rideRes.distanceMeters,
          durationMinutes: roundDurationMinutes(rideRes.durationSeconds),
          durationSeconds: rideRes.durationSeconds,
          straightLineMeters: straight,
          basisLabel: '依道路路網計算',
          detailNote: `依校外合法機車道路（幹道 ${params.scooterPrimaryKmh} / 支道 ${params.scooterTertiaryKmh} / 巷弄 ${params.scooterMinorKmh} km/h）、單向道與轉向規範計算（未計入尋位停車時間）。`,
        };
      }
      continue;
    }

    // Scenario 2: Inside campus -> Outside campus (Walk to parking + Internal lot transfer + Pickup + Scooter ride)
    if (originInCampus && !destInCampus) {
      let bestTotalSec = Infinity;
      let bestChoice: {
        lot: MotorcycleParkingLot;
        walkMetersExact: number;
        walkSecExact: number;
        rideRes: QueryRouteResult;
      } | null = null;

      const targetScooterSnap = snapLegallyForMode(graph, target.coordinates, 'scooter');
      if (targetScooterSnap) {
        for (const lot of candidateLots) {
          const walkRes = walkToLotResById.get(lot.id) ?? null;
          const sTree = scooterTreesByLotId.get(lot.id) ?? null;
          const rideRes = sTree
            ? queryDestinationFromTree(
                graph,
                sTree,
                target.coordinates,
                'scooter',
                targetScooterSnap,
              )
            : null;
          if (!walkRes || !rideRes) continue;

          const lotInternal = lotInternalById.get(lot.id)!;
          const totalWalkM = walkRes.distanceMeters + lotInternal.meters;
          const totalWalkSec = walkRes.durationSeconds + lotInternal.seconds;
          const totalSec = totalWalkSec + pickupSec + rideRes.durationSeconds;

          if (totalSec < bestTotalSec) {
            bestTotalSec = totalSec;
            bestChoice = {
              lot,
              walkMetersExact: totalWalkM,
              walkSecExact: totalWalkSec,
              rideRes,
            };
          }
        }
      }

      if (!bestChoice) {
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'unreachable',
          distanceMeters: null,
          exactDistanceMeters: null,
          durationMinutes: null,
          durationSeconds: null,
          straightLineMeters: straight,
          basisLabel: '無合法機車轉乘路線',
        };
      } else {
        const { lot, walkMetersExact, walkSecExact, rideRes } = bestChoice;
        const walkM = roundDistanceMeters(walkMetersExact);
        const rideM = roundDistanceMeters(rideRes.distanceMeters);
        const walkMin = roundDurationMinutes(walkSecExact);
        const rideMin = roundDurationMinutes(rideRes.durationSeconds);
        const exactTotalM = walkMetersExact + rideRes.distanceMeters;
        const totalM = roundDistanceMeters(exactTotalM);
        const totalMin = roundDurationMinutes(bestTotalSec);

        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'multimodal_parking',
          distanceMeters: totalM,
          exactDistanceMeters: exactTotalM,
          durationMinutes: totalMin,
          durationSeconds: bestTotalSec,
          straightLineMeters: straight,
          basisLabel: isAssumedLot
            ? `含步行轉乘（參考：${lot.shortName}）`
            : `含步行轉乘（${lot.shortName}）`,
          detailNote: `${
            isAssumedLot
              ? `未指定車證／停車區（資格未確認），暫以全車證通用之${lot.name}（${lot.permitTiers.join('/')}證）作參考`
              : `依您指定停放之${lot.name}（${lot.permitTiers.join('/')}證）`
          }：步行含場內接駁 ${walkM}m（約 ${walkMin} 分）＋取車緩衝 ${pickupSec} 秒＋騎乘 ${rideM}m（約 ${rideMin} 分）。`,
          parkingLotId: lot.id,
          parkingLotName: lot.name,
          isAssumedParkingLot: isAssumedLot,
          isPermitTierUnconfirmed,
          legs: {
            walkMeters: walkM,
            walkMinutes: walkMin,
            rideMeters: rideM,
            rideMinutes: rideMin,
            transferOverheadSeconds: pickupSec,
          },
        };
      }
      continue;
    }

    // Scenario 3: Outside campus -> Inside campus (Scooter ride to parking + Drop + Internal lot transfer + Walk into campus)
    let bestTotalSec = Infinity;
    let bestChoice: {
      lot: MotorcycleParkingLot;
      rideRes: QueryRouteResult;
      walkMetersExact: number;
      walkSecExact: number;
    } | null = null;

    const targetWalkSnap = snapLegallyForMode(graph, target.coordinates, 'walking');
    if (targetWalkSnap) {
      for (const lot of candidateLots) {
        const rideRes = scooterToLotResById.get(lot.id) ?? null;
        const wTree = walkTreesByLotId.get(lot.id) ?? null;
        const walkRes = wTree
          ? queryDestinationFromTree(graph, wTree, target.coordinates, 'walking', targetWalkSnap)
          : null;
        if (!rideRes || !walkRes) continue;

        const lotInternal = lotInternalById.get(lot.id)!;
        const totalWalkM = walkRes.distanceMeters + lotInternal.meters;
        const totalWalkSec = walkRes.durationSeconds + lotInternal.seconds;
        const totalSec = rideRes.durationSeconds + dropSec + totalWalkSec;

        if (totalSec < bestTotalSec) {
          bestTotalSec = totalSec;
          bestChoice = {
            lot,
            rideRes,
            walkMetersExact: totalWalkM,
            walkSecExact: totalWalkSec,
          };
        }
      }
    }

    if (!bestChoice) {
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'unreachable',
        distanceMeters: null,
        exactDistanceMeters: null,
        durationMinutes: null,
        durationSeconds: null,
        straightLineMeters: straight,
        basisLabel: '校內禁行機車・無轉乘路線',
      };
    } else {
      const { lot, rideRes, walkMetersExact, walkSecExact } = bestChoice;
      const rideM = roundDistanceMeters(rideRes.distanceMeters);
      const walkM = roundDistanceMeters(walkMetersExact);
      const rideMin = roundDurationMinutes(rideRes.durationSeconds);
      const walkMin = roundDurationMinutes(walkSecExact);
      const exactTotalM = rideRes.distanceMeters + walkMetersExact;
      const totalM = roundDistanceMeters(exactTotalM);
      const totalMin = roundDurationMinutes(bestTotalSec);

      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'multimodal_parking',
        distanceMeters: totalM,
        exactDistanceMeters: exactTotalM,
        durationMinutes: totalMin,
        durationSeconds: bestTotalSec,
        straightLineMeters: straight,
        basisLabel: isAssumedLot
          ? `停外圍步行入校（參考：${lot.shortName}）`
          : `停外圍步行入校（${lot.shortName}）`,
        detailNote: `目標位於校內禁行機車區，${
          isAssumedLot
            ? `未指定車證／停車區（資格未確認），暫以全車證通用之${lot.name}（${lot.permitTiers.join('/')}證）作參考`
            : `依您指定停放之${lot.name}（${lot.permitTiers.join('/')}證）`
        }：騎乘 ${rideM}m（約 ${rideMin} 分）＋停車緩衝 ${dropSec} 秒＋步行含場內接駁 ${walkM}m（約 ${walkMin} 分）。`,
        parkingLotId: lot.id,
        parkingLotName: lot.name,
        isAssumedParkingLot: isAssumedLot,
        isPermitTierUnconfirmed,
        legs: {
          walkMeters: walkM,
          walkMinutes: walkMin,
          rideMeters: rideM,
          rideMinutes: rideMin,
          transferOverheadSeconds: dropSec,
        },
      };
    }
  }

  return results;
}
