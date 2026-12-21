import type { CampusZone } from '@/features/restaurants/data/schema';
import type { Round } from '@/features/radar/draw';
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

export interface ActiveRadarSession {
  winnerId: string;
  filters: RestaurantSearchState;
  round: Round;
  total: number;
}

export interface HomeViewSnapshot {
  viewport: HomeViewport;
  selectedRestaurantId: string | null;
  viewMode: HomeViewMode;
  activeZoneId: CampusZone | null;
  listScrollTop: number;
  searchState: RestaurantSearchState;
  radarSession: ActiveRadarSession | null;
}

function createDefaultSnapshot(): HomeViewSnapshot {
  return {
    viewport: {
      center: [...CCU_DEFAULT_VIEWPORT.center],
      zoom: CCU_DEFAULT_VIEWPORT.zoom,
    },
    selectedRestaurantId: null,
    viewMode:
      typeof window !== 'undefined' &&
      window.matchMedia?.('(max-width: 767px) and (orientation: portrait)').matches
        ? 'map'
        : 'split',
    activeZoneId: null,
    listScrollTop: 0,
    searchState: createDefaultSearchState(),
    radarSession: null,
  };
}

let currentSnapshot: HomeViewSnapshot = createDefaultSnapshot();

function cloneRadarSession(session: ActiveRadarSession | null): ActiveRadarSession | null {
  if (!session) return null;
  return {
    winnerId: session.winnerId,
    filters: cloneSearchState(session.filters),
    round: { key: session.round.key, drawn: [...session.round.drawn] },
    total: session.total,
  };
}

/**
 * In-memory state store preserving HomePage camera viewport, selected restaurant,
 * mobile bottom sheet mode, active dining zone, list scroll position, applied
 * search/filter/sort state, and active radar draw session across SPA route transitions.
 */
export function getHomeViewSnapshot(): HomeViewSnapshot {
  return {
    ...currentSnapshot,
    viewport: {
      center: [...currentSnapshot.viewport.center],
      zoom: currentSnapshot.viewport.zoom,
    },
    searchState: cloneSearchState(currentSnapshot.searchState),
    radarSession: cloneRadarSession(currentSnapshot.radarSession),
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
    radarSession:
      patch.radarSession !== undefined
        ? cloneRadarSession(patch.radarSession)
        : currentSnapshot.radarSession,
  };
}

export function resetHomeViewSnapshot(): void {
  currentSnapshot = createDefaultSnapshot();
  resetTravelSessionStore();
}
