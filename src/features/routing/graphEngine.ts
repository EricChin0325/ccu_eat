import type { Coordinates } from '../restaurants/data/schema.ts';
import {
  haversineDistanceMeters,
  isInsideCampusInterior,
  isNearCampusBoundary,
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
  walkAccessMetersByDirEdge: Float64Array;
  originSnap: SnappedLocation | null;
  originVertex: {
    node: number;
    timeSec: number;
    distM: number;
    walkAccessM: number;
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
  majorComponentEdgeMask: Record<TravelMode, Uint8Array>;
  gridCellSizeM: number;
  spatialGrid: Map<number, number[]>;
  restrictionsByVia: Map<number, TurnRule[]>;
  hasRestrictionAtNode: Uint8Array;
}

const MAX_DIRECT_VEHICLE_SNAP_M = 50;
const MAX_WALK_TO_VEHICLE_BRIDGE_M = 350;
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

  const computeMajorComponentEdgeMask = (mode: TravelMode): Uint8Array => {
    const parent = new Int32Array(nodeCount);
    const size = new Int32Array(nodeCount);
    for (let i = 0; i < nodeCount; i++) {
      parent[i] = i;
      size[i] = 1;
    }
    const find = (x: number): number => {
      let root = x;
      while (parent[root] !== root) root = parent[root]!;
      let cur = x;
      while (parent[cur] !== root) {
        const next = parent[cur]!;
        parent[cur] = root;
        cur = next;
      }
      return root;
    };
    const unite = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra === rb) return;
      if (size[ra]! < size[rb]!) {
        parent[ra] = rb;
        size[rb] = size[rb]! + size[ra]!;
      } else {
        parent[rb] = ra;
        size[ra] = size[ra]! + size[rb]!;
      }
    };

    const dirEdges = dirEdgesByMode[mode];
    for (let i = 0; i < dirEdges.length; i++) {
      const e = dirEdges[i]!;
      unite(e.from, e.to);
    }

    let maxComp = 0;
    for (let i = 0; i < nodeCount; i++) {
      if (parent[i] === i && size[i]! > maxComp) {
        maxComp = size[i]!;
      }
    }

    // Treat ONLY the primary connected network (>= 50% of largest component) as major so
    // stair-isolated campus courtyard loops or 2-node stubs never trap vehicle snapping.
    const threshold = Math.max(2, Math.floor(maxComp * 0.5));
    const mask = new Uint8Array(segments.length);
    for (let i = 0; i < dirEdges.length; i++) {
      const e = dirEdges[i]!;
      if (size[find(e.from)]! >= threshold) {
        mask[e.edgeIdx] = 1;
      }
    }
    return mask;
  };

  const majorComponentEdgeMask: Record<TravelMode, Uint8Array> = {
    walking: computeMajorComponentEdgeMask('walking'),
    ebike: computeMajorComponentEdgeMask('ebike'),
    scooter: computeMajorComponentEdgeMask('scooter'),
  };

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
    majorComponentEdgeMask,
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
  preferMajorComponent = true,
): SnappedLocation | null {
  const [px, py] = projectToXY(graph, pt);
  const centerGx = Math.floor(px / graph.gridCellSizeM);
  const centerGy = Math.floor(py / graph.gridCellSizeM);
  const cellRadius = Math.ceil(maxRadiusM / graph.gridCellSizeM);
  const majorMask =
    mode !== null && preferMajorComponent ? graph.majorComponentEdgeMask[mode] : null;

  const visited = new Set<number>();
  let bestMajor: SnappedLocation | null = null;
  let bestMajorDist2 = maxRadiusM * maxRadiusM;
  let bestAny: SnappedLocation | null = null;
  let bestAnyDist2 = maxRadiusM * maxRadiusM;

  for (let ring = 0; ring <= cellRadius; ring++) {
    const boundDist2 = majorMask ? bestMajorDist2 : bestAnyDist2;
    const hasBest = majorMask ? Boolean(bestMajor) : Boolean(bestAny);
    if (hasBest && (ring - 1) * graph.gridCellSizeM > Math.sqrt(boundDist2)) {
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

          const isMajor = !majorMask || majorMask[edgeIdx] === 1;
          if (isMajor && d2 < bestMajorDist2) {
            bestMajorDist2 = d2;
            bestMajor = {
              edgeIdx,
              t,
              u: seg.u,
              v: seg.v,
              flags: seg.flags,
              snapX: sx,
              snapY: sy,
              snapDistM: Math.sqrt(d2),
              distToU: seg.distM * t,
              distToV: seg.distM * (1 - t),
              fwdSpeedMps,
              bwdSpeedMps,
              isDismount,
            };
          }
          if (d2 < bestAnyDist2) {
            bestAnyDist2 = d2;
            bestAny = {
              edgeIdx,
              t,
              u: seg.u,
              v: seg.v,
              flags: seg.flags,
              snapX: sx,
              snapY: sy,
              snapDistM: Math.sqrt(d2),
              distToU: seg.distM * t,
              distToV: seg.distM * (1 - t),
              fwdSpeedMps,
              bwdSpeedMps,
              isDismount,
            };
          }
        }
      }
    }
  }

  return majorMask ? (bestMajor ?? bestAny) : bestAny;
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

function relaxEdgeStateDijkstra(
  graph: RuntimeRoadGraph,
  mode: TravelMode,
  heap: MinHeap,
  bestTimeByDirEdge: Float64Array,
  bestDistByDirEdge: Float64Array,
  usedDismountByDirEdge: Uint8Array,
  walkAccessMetersByDirEdge: Float64Array,
): void {
  const dirEdges = graph.dirEdgesByMode[mode];
  const outByNode = graph.outDirEdgesByMode[mode];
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
    const curWalkAccess = walkAccessMetersByDirEdge[curDirIdx]!;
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
        walkAccessMetersByDirEdge[nextDirIdx] = curWalkAccess;
        heap.push(nextT, nextDirIdx);
      }
    }
  }
}

function runDijkstraFromSnap(
  graph: RuntimeRoadGraph,
  originPt: Coordinates,
  mode: TravelMode,
  snap: SnappedLocation,
): EdgeDijkstraTree {
  const dirEdges = graph.dirEdgesByMode[mode];
  const outByNode = graph.outDirEdgesByMode[mode];
  const mCount = dirEdges.length;

  const bestTimeByDirEdge = new Float64Array(mCount).fill(Infinity);
  const bestDistByDirEdge = new Float64Array(mCount).fill(Infinity);
  const usedDismountByDirEdge = new Uint8Array(mCount);
  const walkAccessMetersByDirEdge = new Float64Array(mCount);

  const walkAccessMps = graph.overlay.modelParameters.walkingKmh / 3.6;
  const originAccessTime = snap.snapDistM / walkAccessMps;
  const heap = new MinHeap();

  const originSegDistM = graph.segments[snap.edgeIdx]!.distM;
  const originVertexNode = getVertexSnapNode(snap, originSegDistM);
  const originVertex =
    originVertexNode !== null
      ? {
          node: originVertexNode,
          timeSec: originAccessTime,
          distM: snap.snapDistM,
          walkAccessM: snap.snapDistM,
        }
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
        walkAccessMetersByDirEdge[nextIdx] = originVertex.walkAccessM;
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
        walkAccessMetersByDirEdge[bwdDir.dirIdx] = snap.snapDistM;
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
        walkAccessMetersByDirEdge[fwdDir.dirIdx] = snap.snapDistM;
        heap.push(tV, fwdDir.dirIdx);
      }
    }
  }

  relaxEdgeStateDijkstra(
    graph,
    mode,
    heap,
    bestTimeByDirEdge,
    bestDistByDirEdge,
    usedDismountByDirEdge,
    walkAccessMetersByDirEdge,
  );

  return {
    mode,
    bestTimeByDirEdge,
    bestDistByDirEdge,
    usedDismountByDirEdge,
    walkAccessMetersByDirEdge,
    originSnap: snap,
    originVertex,
    originXY: projectToXY(graph, originPt),
  };
}

function runDijkstraFromOrigin(
  graph: RuntimeRoadGraph,
  originPt: Coordinates,
  mode: TravelMode,
): EdgeDijkstraTree | null {
  const snap = snapLegallyForMode(graph, originPt, mode);
  if (!snap) return null;
  return runDijkstraFromSnap(graph, originPt, mode, snap);
}

/**
 * Reliable, legally honest vehicle origin routing for real student GPS positions (classrooms,
 * dorms, plazas, stairs, or indoor GPS drift > 50m from mapped roads):
 * 1. Tries direct legal vehicle snap (<= 50m) first.
 * 2. If origin is inside a building/courtyard or near stairs, routes a legal walking access leg
 *    along the walking graph (up to 350m, honoring stairs speed factor) to reach connected legal
 *    vehicle road nodes, then transitions into turn-restricted vehicle routing.
 * 3. If no interior walking path is mapped, allows direct pedestrian curb access up to
 *    `maxSnapDistanceMeters` (200m) to the nearest major-component legal road (still rejecting
 *    private/blocked ways).
 */
function runVehicleOriginDijkstraWithWalkAccess(
  graph: RuntimeRoadGraph,
  originPt: Coordinates,
  mode: 'ebike' | 'scooter',
): EdgeDijkstraTree | null {
  const directTree = runDijkstraFromOrigin(graph, originPt, mode);
  if (
    directTree &&
    directTree.originSnap &&
    graph.majorComponentEdgeMask[mode][directTree.originSnap.edgeIdx] === 1
  ) {
    return directTree;
  }

  const maxSnap = graph.overlay.modelParameters.maxSnapDistanceMeters;
  const physicalSnap = snapToNearestSegment(graph, originPt, null, maxSnap, false);
  const directWideModeSnap = snapToNearestSegment(graph, originPt, mode, maxSnap, true);

  // Never trespass across a private/locked road closer to the origin
  if (
    physicalSnap &&
    (physicalSnap.flags & EDGE_FLAG.IS_PRIVATE_OR_BLOCKED) !== 0 &&
    (!directWideModeSnap || physicalSnap.snapDistM + 5 < directWideModeSnap.snapDistM)
  ) {
    return null;
  }

  // Strategy A: Legal walking-graph bridge from origin -> connected vehicle road nodes
  const walkTree = runDijkstraFromOrigin(graph, originPt, 'walking');
  if (walkTree) {
    const dirEdges = graph.dirEdgesByMode[mode];
    const outByNode = graph.outDirEdgesByMode[mode];
    const majorMask = graph.majorComponentEdgeMask[mode];
    const mCount = dirEdges.length;

    const bestTimeByDirEdge = new Float64Array(mCount).fill(Infinity);
    const bestDistByDirEdge = new Float64Array(mCount).fill(Infinity);
    const usedDismountByDirEdge = new Uint8Array(mCount);
    const walkAccessMetersByDirEdge = new Float64Array(mCount);
    const heap = new MinHeap();
    let seededCount = 0;

    const trySeedBridgeNode = (node: number, walkTimeSec: number, walkDistM: number) => {
      if (walkDistM > MAX_WALK_TO_VEHICLE_BRIDGE_M) return;
      const outEdges = outByNode[node]!;
      if (outEdges.length === 0) return;
      for (let i = 0; i < outEdges.length; i++) {
        const nextIdx = outEdges[i]!;
        const ne = dirEdges[nextIdx]!;
        if (majorMask[ne.edgeIdx] !== 1) continue;
        const nt = walkTimeSec + ne.timeSec;
        if (nt < bestTimeByDirEdge[nextIdx]!) {
          bestTimeByDirEdge[nextIdx] = nt;
          bestDistByDirEdge[nextIdx] = walkDistM + ne.distM;
          usedDismountByDirEdge[nextIdx] = ne.isDismount ? 1 : 0;
          walkAccessMetersByDirEdge[nextIdx] = walkDistM;
          heap.push(nt, nextIdx);
          seededCount++;
        }
      }
    };

    if (walkTree.originVertex) {
      trySeedBridgeNode(
        walkTree.originVertex.node,
        walkTree.originVertex.timeSec,
        walkTree.originVertex.distM,
      );
    }

    const walkDirEdges = graph.dirEdgesByMode.walking;
    for (let i = 0; i < walkDirEdges.length; i++) {
      const wt = walkTree.bestTimeByDirEdge[i]!;
      if (!Number.isFinite(wt)) continue;
      const wd = walkTree.bestDistByDirEdge[i]!;
      if (wd > MAX_WALK_TO_VEHICLE_BRIDGE_M) continue;
      trySeedBridgeNode(walkDirEdges[i]!.to, wt, wd);
    }

    if (seededCount > 0) {
      relaxEdgeStateDijkstra(
        graph,
        mode,
        heap,
        bestTimeByDirEdge,
        bestDistByDirEdge,
        usedDismountByDirEdge,
        walkAccessMetersByDirEdge,
      );
      return {
        mode,
        bestTimeByDirEdge,
        bestDistByDirEdge,
        usedDismountByDirEdge,
        walkAccessMetersByDirEdge,
        originSnap: null,
        originVertex: null,
        originXY: projectToXY(graph, originPt),
      };
    }
  }

  // Strategy B: Direct pedestrian curb walk (50m..200m) when inside an unmapped building/apartment lot
  if (directWideModeSnap && directWideModeSnap.snapDistM <= maxSnap) {
    if (
      physicalSnap &&
      (physicalSnap.flags & EDGE_FLAG.IS_STAIRS) !== 0 &&
      physicalSnap.snapDistM + 3 < directWideModeSnap.snapDistM
    ) {
      return null;
    }
    return runDijkstraFromSnap(graph, originPt, mode, directWideModeSnap);
  }

  return null;
}

interface QueryRouteResult {
  distanceMeters: number;
  durationSeconds: number;
  usedDismount: boolean;
  walkAccessMeters: number;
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
  let bestWalkAccess = 0;

  // 1. Same-edge direct route (no intersection transition needed)
  if (tree.originSnap && tree.originSnap.edgeIdx === destSnap.edgeIdx) {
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
      bestWalkAccess = tree.originSnap.snapDistM;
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
        bestWalkAccess = tree.originVertex.walkAccessM;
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
        bestWalkAccess = tree.originVertex.walkAccessM;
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
        bestWalkAccess = tree.originVertex.walkAccessM;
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
        bestWalkAccess = tree.walkAccessMetersByDirEdge[inIdx]!;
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
        bestWalkAccess = tree.walkAccessMetersByDirEdge[inIdx]!;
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
        bestWalkAccess = tree.walkAccessMetersByDirEdge[inIdx]!;
      }
    }
  }

  if (!Number.isFinite(bestTime) || !Number.isFinite(bestDist)) return null;
  return {
    distanceMeters: bestDist,
    durationSeconds: bestTime,
    usedDismount: bestDismount,
    walkAccessMeters: bestWalkAccess,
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
        detailNote: '目前位置超出中正周邊道路計算範圍，僅顯示直線距離參考。',
      };
    }
    return results;
  }

  if (mode === 'walking' || mode === 'ebike') {
    const tree =
      mode === 'ebike'
        ? runVehicleOriginDijkstraWithWalkAccess(graph, origin, 'ebike')
        : runDijkstraFromOrigin(graph, origin, 'walking');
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
          detailNote: '出發位置附近無合法可通行道路，無法計算實際路線。',
        };
        continue;
      }

      let res = queryDestinationFromTree(graph, tree, target.coordinates, mode);
      // 裕農一街旁的步道端點與車道距店面分別約 9 m、8 m。
      // 僅比較可合法到達的路徑，最後一段步行至真實店面，地標移動後不沿用遠端接點。
      if (res && target.id === 'ccu-dachi-simple-fit') {
        const pathEnd = { lng: 120.4710634, lat: 23.5573093 };
        const lastMeters = haversineDistanceMeters(pathEnd, target.coordinates);
        if (lastMeters <= 12) {
          const viaPath = queryDestinationFromTree(graph, tree, pathEnd, mode);
          const lastSeconds = lastMeters / (params.walkingKmh / 3.6);
          if (viaPath && viaPath.durationSeconds + lastSeconds < res.durationSeconds) {
            res = {
              ...viaPath,
              distanceMeters: viaPath.distanceMeters + lastMeters,
              durationSeconds: viaPath.durationSeconds + lastSeconds,
            };
          }
        }
      }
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
              ? '受限於單向道、轉向限制、階梯或私人路段，電動自行車無法直接抵達。'
              : '受限於道路連通性或管制規定，無法取得步行路線。',
        };
        continue;
      }

      const exactDist = res.distanceMeters;
      const finalDist = roundDistanceMeters(exactDist);
      const finalSec = res.durationSeconds;
      const finalMin = roundDurationMinutes(finalSec);
      const walkAccessM = Math.round(res.walkAccessMeters);
      const hasNotableWalkAccess = mode === 'ebike' && walkAccessM > 50;

      let basisLabel = '依道路路網計算';
      let detailNote = '依人行道與校園步道估算。';
      if (mode === 'ebike') {
        if (hasNotableWalkAccess && res.usedDismount) {
          basisLabel = '含步行接駁與紅磚道牽行';
          detailNote = `先步行約 ${walkAccessM} m 至可騎乘路段，校內紅磚道依牽行計算（入校需車證與安全帽）。`;
        } else if (hasNotableWalkAccess) {
          basisLabel = '含步行接駁至車道';
          detailNote = `先步行約 ${walkAccessM} m 至鄰近可騎乘路段，再騎乘電動自行車。`;
        } else if (res.usedDismount) {
          basisLabel = '依道路路網計算（含紅磚道牽行）';
          detailNote = '路線含校內紅磚道牽行路段；入校需辦理車證並配戴安全帽。';
        } else {
          detailNote = '依合法慢車道與單向規範估算；入校需辦理車證並配戴安全帽。';
        }
      }

      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'road_network',
        distanceMeters: finalDist,
        exactDistanceMeters: exactDist,
        durationMinutes: finalMin,
        durationSeconds: finalSec,
        straightLineMeters: straight,
        basisLabel,
        detailNote,
        includesDismountSegment: mode === 'ebike' ? res.usedDismount : false,
        walkAccessMeters: hasNotableWalkAccess ? walkAccessM : undefined,
      };
    }
    return results;
  }

  // Scooter mode: strictly enforce CCU campus motorcycle ban & 4-scenario logic.
  // When user is inside campus OR right at campus gate/perimeter AND explicitly chose a campus
  // parking lot, compute Walk-to-Lot + Pickup + Ride so switching parking lots always works!
  const originInCampus = isInsideCampusInterior(origin, overlay);
  const originInCampusZone = originInCampus || isNearCampusBoundary(origin, overlay, 50);
  const hasExplicitParkingLot = scooterParkingId !== 'auto_nearest_reference';
  const useOriginCampusTransfer = originInCampus || (originInCampusZone && hasExplicitParkingLot);

  const { candidateLots, isAssumedLot, isPermitTierUnconfirmed } = getCandidateParkingLots(
    overlay,
    scooterParkingId,
  );

  const walkTreeFromOrigin = runDijkstraFromOrigin(graph, origin, 'walking');
  const directScooterTree = originInCampus
    ? null
    : runVehicleOriginDijkstraWithWalkAccess(graph, origin, 'scooter');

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

  if (useOriginCampusTransfer && hasAnyDestOutsideCampus) {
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
          detailNote: '起迄皆位於校內，依校規禁行機車，改以步行路線計算。',
        };
      }
      continue;
    }

    // Scenario 1: Outside campus -> Outside campus (direct scooter road network, unless at campus gate with explicit lot)
    if (!useOriginCampusTransfer && !destInCampus) {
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
          detailNote: '受限於單向道、轉向限制或道路連通性，無法計算機車路線。',
        };
      } else {
        const walkAccessM = Math.round(rideRes.walkAccessMeters);
        const hasNotableWalkAccess = walkAccessM > 50;
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'road_network',
          distanceMeters: roundDistanceMeters(rideRes.distanceMeters),
          exactDistanceMeters: rideRes.distanceMeters,
          durationMinutes: roundDurationMinutes(rideRes.durationSeconds),
          durationSeconds: rideRes.durationSeconds,
          straightLineMeters: straight,
          basisLabel: hasNotableWalkAccess ? '含步行接駁至車道' : '依道路路網計算',
          detailNote: hasNotableWalkAccess
            ? `先步行約 ${walkAccessM} m 至鄰近道路，再依合法機車路線估算。`
            : '依校外合法機車道路與單向規範估算（未計入尋位停車時間）。',
          walkAccessMeters: hasNotableWalkAccess ? walkAccessM : undefined,
        };
      }
      continue;
    }

    // Scenario 2: Campus / Gate (with explicit lot) -> Outside campus (Walk to parking + Internal lot transfer + Pickup + Scooter ride)
    if (useOriginCampusTransfer && !destInCampus) {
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
              ? `暫以通用區「${lot.shortName}」估算（車證資格未確認）`
              : `經您指定的「${lot.shortName}」（${lot.permitTiers.join('/')}證）取車`
          }：步行 ${walkM}m＋取車 ${pickupSec} 秒＋騎乘 ${rideM}m。`,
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
        detailNote: `店家位於校內，${
          isAssumedLot
            ? `暫以通用區「${lot.shortName}」估算（車證資格未確認）`
            : `停放「${lot.shortName}」（${lot.permitTiers.join('/')}證）`
        }：騎乘 ${rideM}m＋停車 ${dropSec} 秒＋步行 ${walkM}m。`,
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
