import type { CampusZone } from '@/features/restaurants/data/schema';
import {
  cloneSearchState,
  createDefaultSearchState,
  type RestaurantSearchState,
} from '@/features/restaurants/domain/searchEngine';
import { resetTravelSessionStore } from '@/features/routing/travelSessionStore';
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
  searchState: RestaurantSearchState;
}

function createDefaultSnapshot(): HomeViewSnapshot {
  return {
    viewport: {
      center: [...CCU_DEFAULT_VIEWPORT.center],
      zoom: CCU_DEFAULT_VIEWPORT.zoom,
    },
    selectedRestaurantId: null,
    viewMode: 'split',
    activeZoneId: null,
    listScrollTop: 0,
    searchState: createDefaultSearchState(),
  };
}

let currentSnapshot: HomeViewSnapshot = createDefaultSnapshot();

/**
 * In-memory state store preserving HomePage camera viewport, selected restaurant,
 * mobile bottom sheet mode, active dining zone, list scroll position, and applied
 * search/filter/sort state across SPA route transitions (`/ <-> /restaurant/:slug`).
 */
export function getHomeViewSnapshot(): HomeViewSnapshot {
  return {
    ...currentSnapshot,
    viewport: {
      center: [...currentSnapshot.viewport.center],
      zoom: currentSnapshot.viewport.zoom,
    },
    searchState: cloneSearchState(currentSnapshot.searchState),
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
    searchState: patch.searchState
      ? cloneSearchState(patch.searchState)
      : currentSnapshot.searchState,
  };
}

export function resetHomeViewSnapshot(): void {
  currentSnapshot = createDefaultSnapshot();
  resetTravelSessionStore();
}
