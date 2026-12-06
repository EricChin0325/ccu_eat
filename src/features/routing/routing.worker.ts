import { loadCampusRoutingOverlay } from './campusOverlay.ts';
import {
  buildRuntimeRoadGraph,
  computeTravelEstimatesWithGraph,
  type RoadTargetPoint,
  type RuntimeRoadGraph,
} from './graphEngine.ts';
import { CompactRoadGraphSchema } from './schema.ts';
import type { Coordinates } from '../restaurants/data/schema.ts';
import type { ScooterParkingId, TravelEstimate, TravelMode } from './types.ts';

export interface WorkerComputeRequest {
  type: 'compute';
  requestId: number;
  graphUrl: string;
  rawGraphJson?: unknown;
  origin: Coordinates;
  mode: TravelMode;
  scooterParkingId: ScooterParkingId;
  targets: RoadTargetPoint[];
}

export interface WorkerComputeResponse {
  type: 'result' | 'error';
  requestId: number;
  graphReady: boolean;
  graphMeta?: {
    nodeCount: number;
    edgeCount: number;
    initMs: number;
    computeMs: number;
  };
  estimates?: Record<string, TravelEstimate>;
  errorMessage?: string;
}

let cachedGraph: RuntimeRoadGraph | null = null;
let graphLoadPromise: Promise<RuntimeRoadGraph> | null = null;
let lastInitMs = 0;

async function ensureGraphLoaded(
  graphUrl: string,
  rawGraphJson?: unknown,
): Promise<RuntimeRoadGraph> {
  if (cachedGraph) return cachedGraph;
  if (graphLoadPromise) return graphLoadPromise;

  graphLoadPromise = (async () => {
    const t0 = performance.now();
    let raw: unknown = rawGraphJson;
    if (raw === undefined) {
      const res = await fetch(graphUrl);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching road graph`);
      }
      raw = await res.json();
    }
    const parsed = CompactRoadGraphSchema.parse(raw);
    const overlay = loadCampusRoutingOverlay();
    const runtime = buildRuntimeRoadGraph(parsed, overlay);
    lastInitMs = Number((performance.now() - t0).toFixed(2));
    cachedGraph = runtime;
    return runtime;
  })();

  try {
    return await graphLoadPromise;
  } catch (err) {
    graphLoadPromise = null;
    throw err;
  }
}

self.addEventListener('message', async (event: MessageEvent<WorkerComputeRequest>) => {
  const req = event.data;
  if (!req || req.type !== 'compute') return;

  try {
    const graph = await ensureGraphLoaded(req.graphUrl, req.rawGraphJson);
    const t0 = performance.now();
    const estimates = computeTravelEstimatesWithGraph(
      graph,
      req.origin,
      req.mode,
      req.scooterParkingId,
      req.targets,
    );
    const computeMs = Number((performance.now() - t0).toFixed(2));
    const response: WorkerComputeResponse = {
      type: 'result',
      requestId: req.requestId,
      graphReady: true,
      graphMeta: {
        nodeCount: graph.nodeCount,
        edgeCount: graph.segments.length,
        initMs: lastInitMs,
        computeMs,
      },
      estimates,
    };
    self.postMessage(response);
  } catch (err) {
    const response: WorkerComputeResponse = {
      type: 'error',
      requestId: req.requestId,
      graphReady: false,
      errorMessage: err instanceof Error ? err.message : 'Road graph load failed',
    };
    self.postMessage(response);
  }
});
