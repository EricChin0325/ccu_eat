import type { CampusZone } from '@/features/restaurants/data/schema';
import type { HomeViewMode } from './bottomSheet';
import { CCU_DEFAULT_VIEWPORT } from './tileSource';

export interface HomeViewport {
  center: [number, number];
  zoom: number;
}

export interface HomeViewSnapshot {
  viewport: HomeViewport;
  selectedRestaurantId: string | null;
  viewMode: HomeViewMode;
  activeZoneId: CampusZone | null;
  listScrollTop: number;
}

const DEFAULT_SNAPSHOT: HomeViewSnapshot = {
  viewport: {
    center: [...CCU_DEFAULT_VIEWPORT.center],
    zoom: CCU_DEFAULT_VIEWPORT.zoom,
  },
  selectedRestaurantId: null,
  viewMode: 'split',
  activeZoneId: null,
  listScrollTop: 0,
};

let currentSnapshot: HomeViewSnapshot = {
  ...DEFAULT_SNAPSHOT,
  viewport: {
    center: [...DEFAULT_SNAPSHOT.viewport.center],
    zoom: DEFAULT_SNAPSHOT.viewport.zoom,
  },
};

/**
 * In-memory state store preserving HomePage camera viewport, selected restaurant,
 * mobile bottom sheet mode, active dining zone, and list scroll position across
 * SPA route transitions (`/ <-> /restaurant/:slug`).
 */
export function getHomeViewSnapshot(): HomeViewSnapshot {
  return {
    ...currentSnapshot,
    viewport: {
      center: [...currentSnapshot.viewport.center],
      zoom: currentSnapshot.viewport.zoom,
    },
  };
}

export function updateHomeViewSnapshot(patch: Partial<HomeViewSnapshot>): void {
  currentSnapshot = {
    ...currentSnapshot,
    ...patch,
    viewport: patch.viewport
      ? {
          center: [...patch.viewport.center],
          zoom: patch.viewport.zoom,
        }
      : currentSnapshot.viewport,
  };
}

export function resetHomeViewSnapshot(): void {
  currentSnapshot = {
    ...DEFAULT_SNAPSHOT,
    viewport: {
      center: [...DEFAULT_SNAPSHOT.viewport.center],
      zoom: DEFAULT_SNAPSHOT.viewport.zoom,
    },
  };
}
