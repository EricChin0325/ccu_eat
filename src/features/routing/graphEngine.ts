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
  edgeIdx: number;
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
  snapX: number;
  snapY: number;
  snapDistM: number;
  distToU: number;
  distToV: number;
  fwdSpeedMps: number;
  bwdSpeedMps: number;
  isDismount: boolean;
}

interface DijkstraTreeResult {
  distFromOrigin: Float64Array;
  timeFromOrigin: Float64Array;
  usedDismount: Uint8Array;
  originSnap: SnappedLocation;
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
  adjByMode: Record<TravelMode, DirectedEdge[][]>;
  gridCellSizeM: number;
  spatialGrid: Map<number, number[]>;
  restrictionsByVia: Map<
    number,
    Array<{ fromNode: number; toNode: number; kind: 'no_turn' | 'only_turn' }>
  >;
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

  const adjWalk: DirectedEdge[][] = Array.from({ length: nodeCount }, () => []);
  const adjEbike: DirectedEdge[][] = Array.from({ length: nodeCount }, () => []);
  const adjScooter: DirectedEdge[][] = Array.from({ length: nodeCount }, () => []);

  const gridCellSizeM = 60;
  const spatialGrid = new Map<number, number[]>();
  const segments: EdgeSegmentMeta[] = new Array(data.edges.length);

  for (let idx = 0; idx < data.edges.length; idx++) {
    const [u, v, distDm, flags, tier] = data.edges[idx]!;
    const distM = distDm * 0.1;
    segments[idx] = { edgeIdx: idx, u, v, distM, flags, tier };

    for (const mode of ['walking', 'ebike', 'scooter'] as const) {
      const targetAdj = mode === 'walking' ? adjWalk : mode === 'ebike' ? adjEbike : adjScooter;
      const fwd = getEdgeDirectionSpeedMps(flags, tier, 'fwd', mode, overlay);
      if (fwd.speedMps > 0) {
        targetAdj[u]!.push({
          edgeIdx: idx,
          to: v,
          distM,
          timeSec: distM / fwd.speedMps,
          isDismount: fwd.isDismount,
        });
      }
      const bwd = getEdgeDirectionSpeedMps(flags, tier, 'bwd', mode, overlay);
      if (bwd.speedMps > 0) {
        targetAdj[v]!.push({
          edgeIdx: idx,
          to: u,
          distM,
          timeSec: distM / bwd.speedMps,
          isDismount: bwd.isDismount,
        });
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
  if (data.restrictions) {
    for (const r of data.restrictions) {
      let list = restrictionsByVia.get(r.viaNode);
      if (!list) {
        list = [];
        restrictionsByVia.set(r.viaNode, list);
      }
      list.push({ fromNode: r.fromNode, toNode: r.toNode, kind: r.kind });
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
    adjByMode: {
      walking: adjWalk,
      ebike: adjEbike,
      scooter: adjScooter,
    },
    gridCellSizeM,
    spatialGrid,
    restrictionsByVia,
  };
}

function projectToXY(graph: RuntimeRoadGraph, pt: Coordinates): [number, number] {
  return [(pt.lng - graph.originLng) * graph.kx, (pt.lat - graph.originLat) * graph.ky];
}

function snapToNearestLegalEdge(
  graph: RuntimeRoadGraph,
  pt: Coordinates,
  mode: TravelMode,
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
    // Early exit if already found a snap closer than the nearest possible boundary of the next ring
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
          const fwd = getEdgeDirectionSpeedMps(seg.flags, seg.tier, 'fwd', mode, graph.overlay);
          const bwd = getEdgeDirectionSpeedMps(seg.flags, seg.tier, 'bwd', mode, graph.overlay);
          if (fwd.speedMps <= 0 && bwd.speedMps <= 0) continue;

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
              snapX: sx,
              snapY: sy,
              snapDistM: Math.sqrt(d2),
              distToU,
              distToV,
              fwdSpeedMps: fwd.speedMps,
              bwdSpeedMps: bwd.speedMps,
              isDismount: fwd.isDismount || bwd.isDismount,
            };
          }
        }
      }
    }
  }

  return best;
}

class MinHeap {
  private times: number[] = [];
  private nodes: number[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(time: number, node: number): void {
    this.times.push(time);
    this.nodes.push(node);
    let idx = this.nodes.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.times[parent]! <= this.times[idx]!) break;
      [this.times[parent], this.times[idx]] = [this.times[idx]!, this.times[parent]!];
      [this.nodes[parent], this.nodes[idx]] = [this.nodes[idx]!, this.nodes[parent]!];
      idx = parent;
    }
  }

  pop(): [number, number] {
    const topTime = this.times[0]!;
    const topNode = this.nodes[0]!;
    const lastTime = this.times.pop()!;
    const lastNode = this.nodes.pop()!;
    if (this.nodes.length > 0) {
      this.times[0] = lastTime;
      this.nodes[0] = lastNode;
      let idx = 0;
      const n = this.nodes.length;
      while (true) {
        let smallest = idx;
        const left = 2 * idx + 1;
        const right = 2 * idx + 2;
        if (left < n && this.times[left]! < this.times[smallest]!) smallest = left;
        if (right < n && this.times[right]! < this.times[smallest]!) smallest = right;
        if (smallest === idx) break;
        [this.times[idx], this.times[smallest]] = [this.times[smallest]!, this.times[idx]!];
        [this.nodes[idx], this.nodes[smallest]] = [this.nodes[smallest]!, this.nodes[idx]!];
        idx = smallest;
      }
    }
    return [topTime, topNode];
  }
}

function runDijkstraFromOrigin(
  graph: RuntimeRoadGraph,
  originPt: Coordinates,
  mode: TravelMode,
): DijkstraTreeResult | null {
  const maxSnap = graph.overlay.modelParameters.maxSnapDistanceMeters;
  const snap = snapToNearestLegalEdge(graph, originPt, mode, maxSnap);
  if (!snap) return null;

  const n = graph.nodeCount;
  const distFromOrigin = new Float64Array(n).fill(Infinity);
  const timeFromOrigin = new Float64Array(n).fill(Infinity);
  const usedDismount = new Uint8Array(n);
  const prevNode = new Int32Array(n).fill(-1);

  const walkAccessMps = graph.overlay.modelParameters.walkingKmh / 3.6;
  const originAccessTime = snap.snapDistM / walkAccessMps;
  const heap = new MinHeap();

  // Virtual edge from Origin -> snapped point -> u (backward along segment u->v)
  if (snap.bwdSpeedMps > 0) {
    const tU = originAccessTime + snap.distToU / snap.bwdSpeedMps;
    const dU = snap.snapDistM + snap.distToU;
    timeFromOrigin[snap.u] = tU;
    distFromOrigin[snap.u] = dU;
    usedDismount[snap.u] = snap.isDismount ? 1 : 0;
    heap.push(tU, snap.u);
  }

  // Virtual edge from Origin -> snapped point -> v (forward along segment u->v)
  if (snap.fwdSpeedMps > 0) {
    const tV = originAccessTime + snap.distToV / snap.fwdSpeedMps;
    const dV = snap.snapDistM + snap.distToV;
    if (tV < timeFromOrigin[snap.v]!) {
      timeFromOrigin[snap.v] = tV;
      distFromOrigin[snap.v] = dV;
      usedDismount[snap.v] = snap.isDismount ? 1 : 0;
      heap.push(tV, snap.v);
    }
  }

  const adj = graph.adjByMode[mode];
  while (heap.size > 0) {
    const [curT, u] = heap.pop();
    if (curT > timeFromOrigin[u]!) continue;

    const edges = adj[u]!;
    const uRestrictions = graph.restrictionsByVia.get(u);
    const parentOfU = prevNode[u]!;

    for (let i = 0; i < edges.length; i++) {
      const e = edges[i]!;
      if (uRestrictions && parentOfU >= 0) {
        let blockedByTurn = false;
        for (let r = 0; r < uRestrictions.length; r++) {
          const rule = uRestrictions[r]!;
          if (rule.fromNode === parentOfU) {
            if (rule.kind === 'no_turn' && rule.toNode === e.to) {
              blockedByTurn = true;
              break;
            }
            if (rule.kind === 'only_turn' && rule.toNode !== e.to) {
              blockedByTurn = true;
              break;
            }
          }
        }
        if (blockedByTurn) continue;
      }

      const nextT = curT + e.timeSec;
      if (nextT < timeFromOrigin[e.to]!) {
        timeFromOrigin[e.to] = nextT;
        distFromOrigin[e.to] = distFromOrigin[u]! + e.distM;
        usedDismount[e.to] = usedDismount[u]! || (e.isDismount ? 1 : 0) ? 1 : 0;
        prevNode[e.to] = u;
        heap.push(nextT, e.to);
      }
    }
  }

  return {
    distFromOrigin,
    timeFromOrigin,
    usedDismount,
    originSnap: snap,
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
  tree: DijkstraTreeResult,
  destPt: Coordinates,
  mode: TravelMode,
): QueryRouteResult | null {
  const maxSnap = graph.overlay.modelParameters.maxSnapDistanceMeters;
  const destSnap = snapToNearestLegalEdge(graph, destPt, mode, maxSnap);
  if (!destSnap) return null;

  const walkAccessMps = graph.overlay.modelParameters.walkingKmh / 3.6;
  const destAccessTime = destSnap.snapDistM / walkAccessMps;

  let bestTime = Infinity;
  let bestDist = Infinity;
  let bestDismount = false;

  // 1. Check same-edge direct route (when origin and destination lie on the exact same road segment)
  if (tree.originSnap.edgeIdx === destSnap.edgeIdx) {
    const dt = destSnap.t - tree.originSnap.t;
    const segDist = Math.abs(dt) * graph.segments[destSnap.edgeIdx]!.distM;
    const speedMps = dt >= 0 ? destSnap.fwdSpeedMps : destSnap.bwdSpeedMps;
    if (speedMps > 0) {
      const originAccessTime = tree.originSnap.snapDistM / walkAccessMps;
      const totalD = tree.originSnap.snapDistM + segDist + destSnap.snapDistM;
      const totalT = originAccessTime + segDist / speedMps + destAccessTime;
      bestTime = totalT;
      bestDist = totalD;
      bestDismount = destSnap.isDismount;
    }
  }

  // 2. Arrive at snapped point from u -> destination (requires forward traversal u -> snap)
  if (destSnap.fwdSpeedMps > 0 && Number.isFinite(tree.timeFromOrigin[destSnap.u]!)) {
    const totalT =
      tree.timeFromOrigin[destSnap.u]! + destSnap.distToU / destSnap.fwdSpeedMps + destAccessTime;
    const totalD = tree.distFromOrigin[destSnap.u]! + destSnap.distToU + destSnap.snapDistM;
    if (totalT < bestTime) {
      bestTime = totalT;
      bestDist = totalD;
      bestDismount = Boolean(tree.usedDismount[destSnap.u]!) || destSnap.isDismount;
    }
  }

  // 3. Arrive at snapped point from v -> destination (requires backward traversal v -> snap)
  if (destSnap.bwdSpeedMps > 0 && Number.isFinite(tree.timeFromOrigin[destSnap.v]!)) {
    const totalT =
      tree.timeFromOrigin[destSnap.v]! + destSnap.distToV / destSnap.bwdSpeedMps + destAccessTime;
    const totalD = tree.distFromOrigin[destSnap.v]! + destSnap.distToV + destSnap.snapDistM;
    if (totalT < bestTime) {
      bestTime = totalT;
      bestDist = totalD;
      bestDismount = Boolean(tree.usedDismount[destSnap.v]!) || destSnap.isDismount;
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

export function computeTravelEstimatesWithGraph(
  graph: RuntimeRoadGraph,
  origin: Coordinates,
  mode: TravelMode,
  scooterParkingId: ScooterParkingId,
  targets: readonly RoadTargetPoint[],
): Record<string, TravelEstimate> {
  const overlay = graph.overlay;
  const results: Record<string, TravelEstimate> = {};

  // Check if origin is inside service area first
  if (!isWithinRoutingServiceArea(origin, overlay)) {
    for (const target of targets) {
      const straight = Math.round(haversineDistanceMeters(origin, target.coordinates));
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'straight_line_only',
        distanceMeters: null,
        durationMinutes: null,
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
          durationMinutes: null,
          straightLineMeters: straight,
          basisLabel: '起點無法吸附至合法道路',
          detailNote: '出發位置附近無可通行路段，無法計算實際道路路線。',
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
          durationMinutes: null,
          straightLineMeters: straight,
          basisLabel: '無合法道路路線',
          detailNote: '受限於道路連通性或該運具禁行規定，無法取得合法路徑。',
        };
        continue;
      }

      const finalDist = Math.max(straight, roundDistanceMeters(res.distanceMeters));
      const finalMin = roundDurationMinutes(res.durationSeconds);

      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'road_network',
        distanceMeters: finalDist,
        durationMinutes: finalMin,
        straightLineMeters: straight,
        basisLabel:
          mode === 'ebike' && res.usedDismount
            ? '依道路路網計算（含紅磚道牽行）'
            : '依道路路網計算',
        detailNote:
          mode === 'ebike' && res.usedDismount
            ? '路線包含校園人行紅磚道／人行道，依中正校規以牽行速率（4.5 km/h）計算；騎乘須配戴安全帽並具校園車證（微電車須依法掛牌）。'
            : mode === 'ebike'
              ? '依校外 20 km/h、校內慢車道 15 km/h 模型推估，嚴格遵守單向道與階梯禁行；入校須辦車證並戴安全帽。'
              : '依行人步道、人行道與校園捷徑模型計算（不受汽機車單向道限制）。',
        includesDismountSegment: mode === 'ebike' ? res.usedDismount : false,
      };
    }
    return results;
  }

  // Scooter mode: strictly enforce CCU campus motorcycle ban & 4-scenario logic
  const originInCampus = isInsideCampusInterior(origin, overlay);
  const selectedLot: MotorcycleParkingLot | null =
    scooterParkingId === 'auto_nearest_reference'
      ? null
      : (overlay.motorcycleParkingLots.find((l) => l.id === scooterParkingId) ?? null);
  const candidateLots = selectedLot ? [selectedLot] : overlay.motorcycleParkingLots;
  const isAssumedLot = !selectedLot;

  const walkTreeFromOrigin = runDijkstraFromOrigin(graph, origin, 'walking');
  const directScooterTree = originInCampus ? null : runDijkstraFromOrigin(graph, origin, 'scooter');

  // Pre-compute scooter trees from candidate parking lots (needed when origin is inside campus)
  const scooterTreesByLotId = new Map<string, DijkstraTreeResult | null>();
  // Pre-compute walk trees from candidate parking lots (needed when destination is inside campus)
  const walkTreesByLotId = new Map<string, DijkstraTreeResult | null>();

  const hasAnyDestInCampus = targets.some((t) => isInsideCampusInterior(t.coordinates, overlay));

  if (originInCampus) {
    for (const lot of candidateLots) {
      scooterTreesByLotId.set(
        lot.id,
        runDijkstraFromOrigin(graph, lot.scooterAccessPoint, 'scooter'),
      );
    }
  }
  if (hasAnyDestInCampus) {
    for (const lot of candidateLots) {
      walkTreesByLotId.set(lot.id, runDijkstraFromOrigin(graph, lot.walkAccessPoint, 'walking'));
    }
  }

  const pickupSec = overlay.modelParameters.scooterParkingPickupSeconds;
  const dropSec = overlay.modelParameters.scooterParkingDropSeconds;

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
          durationMinutes: null,
          straightLineMeters: straight,
          basisLabel: '校內禁行機車・步行無路線',
        };
      } else {
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'campus_walk_override',
          distanceMeters: Math.max(straight, roundDistanceMeters(walkRes.distanceMeters)),
          durationMinutes: roundDurationMinutes(walkRes.durationSeconds),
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
          durationMinutes: null,
          straightLineMeters: straight,
          basisLabel: '無合法機車路線',
          detailNote: '無法經合法機車道路連通起迄位置。',
        };
      } else {
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'road_network',
          distanceMeters: Math.max(straight, roundDistanceMeters(rideRes.distanceMeters)),
          durationMinutes: roundDurationMinutes(rideRes.durationSeconds),
          straightLineMeters: straight,
          basisLabel: '依道路路網計算',
          detailNote: '依校外合法機車道路與單向道規範計算（未計入尋位停車時間）。',
        };
      }
      continue;
    }

    // Scenario 2: Inside campus -> Outside campus (Walk to parking + Pickup + Scooter ride)
    if (originInCampus && !destInCampus) {
      let bestTotalSec = Infinity;
      let bestChoice: {
        lot: MotorcycleParkingLot;
        walkRes: QueryRouteResult;
        rideRes: QueryRouteResult;
      } | null = null;

      for (const lot of candidateLots) {
        const walkRes = walkTreeFromOrigin
          ? queryDestinationFromTree(graph, walkTreeFromOrigin, lot.walkAccessPoint, 'walking')
          : null;
        const sTree = scooterTreesByLotId.get(lot.id) ?? null;
        const rideRes = sTree
          ? queryDestinationFromTree(graph, sTree, target.coordinates, 'scooter')
          : null;
        if (!walkRes || !rideRes) continue;
        const totalSec = walkRes.durationSeconds + pickupSec + rideRes.durationSeconds;
        if (totalSec < bestTotalSec) {
          bestTotalSec = totalSec;
          bestChoice = { lot, walkRes, rideRes };
        }
      }

      if (!bestChoice) {
        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'unreachable',
          distanceMeters: null,
          durationMinutes: null,
          straightLineMeters: straight,
          basisLabel: '無合法機車轉乘路線',
        };
      } else {
        const { lot, walkRes, rideRes } = bestChoice;
        const walkM = roundDistanceMeters(walkRes.distanceMeters);
        const rideM = roundDistanceMeters(rideRes.distanceMeters);
        const walkMin = roundDurationMinutes(walkRes.durationSeconds);
        const rideMin = roundDurationMinutes(rideRes.durationSeconds);
        const totalM = Math.max(straight, walkM + rideM);
        const totalMin = roundDurationMinutes(bestTotalSec);

        results[target.id] = {
          restaurantId: target.id,
          mode,
          status: 'multimodal_parking',
          distanceMeters: totalM,
          durationMinutes: totalMin,
          straightLineMeters: straight,
          basisLabel: isAssumedLot
            ? `含步行轉乘（參考：${lot.shortName}）`
            : `含步行轉乘（${lot.shortName}）`,
          detailNote: `${isAssumedLot ? `未指定停車區，暫假設停於${lot.name}（${lot.permitTiers.join('/')}證）` : `依您指定停放之${lot.name}`}：步行 ${walkM}m（約 ${walkMin} 分）＋取車約 ${Math.round(pickupSec / 60)} 分＋騎乘 ${rideM}m（約 ${rideMin} 分）。`,
          parkingLotId: lot.id,
          parkingLotName: lot.name,
          isAssumedParkingLot: isAssumedLot,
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

    // Scenario 3: Outside campus -> Inside campus (Scooter ride to parking + Drop + Walk into campus)
    let bestTotalSec = Infinity;
    let bestChoice: {
      lot: MotorcycleParkingLot;
      rideRes: QueryRouteResult;
      walkRes: QueryRouteResult;
    } | null = null;

    for (const lot of candidateLots) {
      const rideRes = directScooterTree
        ? queryDestinationFromTree(graph, directScooterTree, lot.scooterAccessPoint, 'scooter')
        : null;
      const wTree = walkTreesByLotId.get(lot.id) ?? null;
      const walkRes = wTree
        ? queryDestinationFromTree(graph, wTree, target.coordinates, 'walking')
        : null;
      if (!rideRes || !walkRes) continue;
      const totalSec = rideRes.durationSeconds + dropSec + walkRes.durationSeconds;
      if (totalSec < bestTotalSec) {
        bestTotalSec = totalSec;
        bestChoice = { lot, rideRes, walkRes };
      }
    }

    if (!bestChoice) {
      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'unreachable',
        distanceMeters: null,
        durationMinutes: null,
        straightLineMeters: straight,
        basisLabel: '校內禁行機車・無轉乘路線',
      };
    } else {
      const { lot, rideRes, walkRes } = bestChoice;
      const rideM = roundDistanceMeters(rideRes.distanceMeters);
      const walkM = roundDistanceMeters(walkRes.distanceMeters);
      const rideMin = roundDurationMinutes(rideRes.durationSeconds);
      const walkMin = roundDurationMinutes(walkRes.durationSeconds);
      const totalM = Math.max(straight, rideM + walkM);
      const totalMin = roundDurationMinutes(bestTotalSec);

      results[target.id] = {
        restaurantId: target.id,
        mode,
        status: 'multimodal_parking',
        distanceMeters: totalM,
        durationMinutes: totalMin,
        straightLineMeters: straight,
        basisLabel: isAssumedLot
          ? `停外圍步行入校（參考：${lot.shortName}）`
          : `停外圍步行入校（${lot.shortName}）`,
        detailNote: `目標位於校內禁行機車區，${isAssumedLot ? `暫假設停於${lot.name}（${lot.permitTiers.join('/')}證）` : `依您指定停於${lot.name}`}：騎乘 ${rideM}m（約 ${rideMin} 分）＋停車約 ${Math.round(dropSec / 60)} 分＋步行入校 ${walkM}m（約 ${walkMin} 分）。`,
        parkingLotId: lot.id,
        parkingLotName: lot.name,
        isAssumedParkingLot: isAssumedLot,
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
