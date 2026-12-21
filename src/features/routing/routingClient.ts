import type { Coordinates } from '../restaurants/data/schema.ts';
import { loadCampusRoutingOverlay } from './campusOverlay.ts';
import { computeFallbackTravelEstimates } from './fallbackEstimator.ts';
import {
  buildRuntimeRoadGraph,
  computeTravelEstimatesWithGraph,
  type RoadTargetPoint,
  type RuntimeRoadGraph,
} from './graphEngine.ts';
import type { WorkerComputeRequest, WorkerComputeResponse } from './routing.worker.ts';
import { CompactRoadGraphSchema } from './schema.ts';
import type { ScooterParkingId, TravelEstimate, TravelMode } from './types.ts';

export const DEFAULT_ROAD_GRAPH_URL = '/routing/ccu-road-graph.v1.json';

export type RoadGraphStatus = 'idle' | 'loading' | 'ready' | 'failed';

export interface BatchRouteOutput {
  estimates: Record<string, TravelEstimate>;
  graphStatus: RoadGraphStatus;
  usedFallback: boolean;
  computeMs?: number;
}

class RoutingClient {
  private worker: Worker | null = null;
  private workerFailed = false;
  private nextRequestId = 1;
  private pending = new Map<
    number,
    {
      resolve: (res: WorkerComputeResponse) => void;
      reject: (err: Error) => void;
    }
  >();

  private mainThreadGraph: RuntimeRoadGraph | null = null;
  private mainThreadGraphPromise: Promise<RuntimeRoadGraph> | null = null;
  private fetchAbortController: AbortController | null = null;
  private graphUnavailable = false;
  private isPageUnloading = false;
  private lifecycleBound = false;

  private bindPageLifecycle(): void {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;
    const handleUnload = () => {
      this.isPageUnloading = true;
      this.fetchAbortController?.abort();
      this.fetchAbortController = null;
      if (this.worker) {
        this.worker.terminate();
        this.worker = null;
      }
      for (const [, entry] of this.pending) {
        entry.reject(new Error('Page unloading'));
      }
      this.pending.clear();
    };
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('pageshow', () => {
      this.isPageUnloading = false;
    });
  }

  private ensureWorker(): Worker | null {
    this.bindPageLifecycle();
    if (this.isPageUnloading || this.workerFailed || typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;

    try {
      const worker = new Worker(new URL('./routing.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.addEventListener('message', (event: MessageEvent<WorkerComputeResponse>) => {
        const msg = event.data;
        if (!msg) return;
        const entry = this.pending.get(msg.requestId);
        if (!entry) return;
        this.pending.delete(msg.requestId);
        entry.resolve(msg);
      });
      worker.addEventListener('error', (event) => {
        event.preventDefault();
        this.workerFailed = true;
        for (const [, entry] of this.pending) {
          entry.reject(new Error('Routing worker error'));
        }
        this.pending.clear();
        worker.terminate();
        if (this.worker === worker) {
          this.worker = null;
        }
      });
      this.worker = worker;
      return worker;
    } catch {
      this.workerFailed = true;
      return null;
    }
  }

  private async ensureMainThreadGraph(graphUrl: string): Promise<RuntimeRoadGraph> {
    if (this.mainThreadGraph) return this.mainThreadGraph;
    if (this.mainThreadGraphPromise) return this.mainThreadGraphPromise;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.fetchAbortController = controller;

    this.mainThreadGraphPromise = (async () => {
      const res = await fetch(graphUrl, controller ? { signal: controller.signal } : undefined);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw: unknown = await res.json();
      const parsed = CompactRoadGraphSchema.parse(raw);
      const runtime = buildRuntimeRoadGraph(parsed, loadCampusRoutingOverlay());
      this.mainThreadGraph = runtime;
      return runtime;
    })();

    try {
      return await this.mainThreadGraphPromise;
    } catch (err) {
      this.mainThreadGraphPromise = null;
      throw err;
    } finally {
      if (this.fetchAbortController === controller) {
        this.fetchAbortController = null;
      }
    }
  }

  async computeBatch(params: {
    origin: Coordinates;
    mode: TravelMode;
    scooterParkingId: ScooterParkingId;
    targets: RoadTargetPoint[];
    graphUrl?: string;
  }): Promise<BatchRouteOutput> {
    this.bindPageLifecycle();
    const graphUrl = params.graphUrl ?? DEFAULT_ROAD_GRAPH_URL;

    if (this.graphUnavailable || this.isPageUnloading) {
      return {
        estimates: computeFallbackTravelEstimates(
          params.origin,
          params.mode,
          params.scooterParkingId,
          params.targets,
        ),
        graphStatus: 'failed',
        usedFallback: true,
      };
    }

    const worker = this.ensureWorker();
    if (worker) {
      try {
        const requestId = this.nextRequestId++;
        const res = await new Promise<WorkerComputeResponse>((resolve, reject) => {
          this.pending.set(requestId, { resolve, reject });
          const req: WorkerComputeRequest = {
            type: 'compute',
            requestId,
            graphUrl,
            origin: params.origin,
            mode: params.mode,
            scooterParkingId: params.scooterParkingId,
            targets: params.targets,
          };
          worker.postMessage(req);
        });

        if (res.type === 'result' && res.estimates) {
          return {
            estimates: res.estimates,
            graphStatus: 'ready',
            usedFallback: false,
            computeMs: res.graphMeta?.computeMs,
          };
        }
        this.graphUnavailable = true;
      } catch {
        // Fall through to main-thread / fallback handling unless page is unloading
      }
    }

    if (this.isPageUnloading) {
      return {
        estimates: computeFallbackTravelEstimates(
          params.origin,
          params.mode,
          params.scooterParkingId,
          params.targets,
        ),
        graphStatus: 'failed',
        usedFallback: true,
      };
    }

    // Fallback: main-thread fetch (e.g., SSR/unit test/older browser) if Worker unavailable & fetch exists
    if (typeof fetch === 'function' && !this.graphUnavailable) {
      try {
        const graph = await this.ensureMainThreadGraph(graphUrl);
        const t0 = performance.now();
        const estimates = computeTravelEstimatesWithGraph(
          graph,
          params.origin,
          params.mode,
          params.scooterParkingId,
          params.targets,
        );
        return {
          estimates,
          graphStatus: 'ready',
          usedFallback: false,
          computeMs: Number((performance.now() - t0).toFixed(2)),
        };
      } catch {
        if (!this.isPageUnloading) {
          this.graphUnavailable = true;
        }
      }
    }

    return {
      estimates: computeFallbackTravelEstimates(
        params.origin,
        params.mode,
        params.scooterParkingId,
        params.targets,
      ),
      graphStatus: 'failed',
      usedFallback: true,
    };
  }

  hasCachedGraph(): boolean {
    return Boolean(this.mainThreadGraph) || (Boolean(this.worker) && !this.workerFailed);
  }

  /** Allows tests or explicit user retry to reset failed graph status. */
  resetForRetry(): void {
    this.graphUnavailable = false;
    this.mainThreadGraphPromise = null;
  }
}

export const routingClient = new RoutingClient();
