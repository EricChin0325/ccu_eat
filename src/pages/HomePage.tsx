import { streetMatches } from '@/features/restaurants/domain/streetDirectory';
import { StreetListings } from '@/features/restaurants/components/StreetListings';
import {
  Suspense,
  lazy,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type TransitionEvent,
} from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMediaQuery } from '@/shared/hooks/useMediaQuery';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import { getLocalizedOriginLabel } from '@/shared/i18n/restaurantLocale';
import { cn } from '@/shared/lib/cn';
import {
  computeMobileMapBottomInset,
  shouldTemporarilyHideBottomSheet,
  type HomeViewMode,
} from '@/features/map/bottomSheet';
import type { MapViewport, SelectionOrigin } from '@/features/map/CampusMap';
import {
  getHomeViewSnapshot,
  updateHomeViewSnapshot,
  type ActiveRadarSession,
} from '@/features/map/homeViewState';
import { MobileBottomSheet } from '@/features/map/MobileBottomSheet';
import { candidates, drawOne, poolKey, type Draw } from '@/features/radar/draw';
import {
  PREVIEW_TRANSITION_FALLBACK_MS,
  createInitialMobilePreviewState,
  getQuickPreviewMotionStyle,
  reduceMobilePreviewState,
} from '@/features/map/previewTransition';
import {
  loadCampusLandmarks,
  loadDiningZones,
  loadProductionRestaurants,
} from '@/features/restaurants/data/restaurantRepository';
import type { CampusZone } from '@/features/restaurants/data/schema';
import {
  classifyEmptySearchReason,
  cloneSearchState,
  computeAvailableCuisineTaxonomy,
  createDefaultSearchState,
  filterAndSortRestaurants,
  hasAnyActiveSearchOrFilter,
  type RestaurantSearchState,
} from '@/features/restaurants/domain/searchEngine';
import { QuickPreviewCard } from '@/features/restaurants/components/QuickPreviewCard';
import { RestaurantList } from '@/features/restaurants/components/RestaurantList';
import { PreferencesModal } from '@/features/preferences/PreferencesModal';
import { WhatToEatPanel } from '@/features/preferences/WhatToEatPanel';
import { hasAnySavedPreferenceSettings } from '@/features/preferences/preferencesStorage';
import {
  clearAllUserPreferences,
  toggleFavoriteRestaurant,
  updateUserPreferences,
  usePreferences,
} from '@/features/preferences/preferencesStore';
import { scoreRestaurantForPersonalization } from '@/features/preferences/recommendationEngine';
import type { EditableUserPreferences } from '@/features/preferences/types';
import { FilterModal } from '@/features/search/FilterModal';
import { SearchControlBar } from '@/features/search/SearchControlBar';
import {
  applyInitialPreferenceDefaults,
  applySavedPreferenceDefaults,
  clearGpsNotice,
  dismissOutOfAreaPrompt,
  getMatchingTravelEstimates,
  requestInitialGpsLocationIfNeeded,
  requestUserGpsLocation,
  retryRoadGraph,
  selectDefaultGateOrigin,
  selectLandmarkOrigin,
  selectManualMapOrigin,
  setMapPickOriginMode,
  setScooterParkingId,
  setTravelMode,
  syncRoutingTargets,
  useTravelSession,
} from '@/features/routing/travelSessionStore';

export type { HomeViewMode };

// Lazy-load MapLibre GL JS chunk so direct visits to /restaurant/:slug download ZERO map engine code
const RadarDialog = lazy(() => import('@/features/radar/RadarDialog'));
const LazyCampusMap = lazy(() => import('@/features/map/CampusMap'));

interface HomePageProps {
  theme: ResolvedTheme;
}

export function HomePage({ theme }: HomePageProps) {
  const locale = useLocale();
  const msg = useMessages();
  const dataset = useMemo(() => loadProductionRestaurants(), []);
  const landmarks = useMemo(() => loadCampusLandmarks(), []);
  const diningZones = useMemo(() => loadDiningZones(), []);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const prefersReducedMotion = usePrefersReducedMotion();
  const preferences = usePreferences();
  const travelSession = useTravelSession();
  const localizedOriginLabel = useMemo(
    () => getLocalizedOriginLabel(travelSession.origin, locale),
    [locale, travelSession.origin],
  );
  const validEstimatesById = useMemo(
    () => getMatchingTravelEstimates(travelSession),
    [travelSession],
  );
  const isTravelUpdating =
    travelSession.isCalculating ||
    travelSession.estimatesConditionKey !== travelSession.conditionKey;

  useEffect(() => {
    applyInitialPreferenceDefaults({
      preferredTravelMode: preferences.preferredTravelMode,
      preferredScooterParkingId: preferences.preferredScooterParkingId,
      preferredDefaultLandmarkId: preferences.preferredDefaultLandmarkId,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on initial mount before GPS/routing
  }, []);

  useEffect(() => {
    syncRoutingTargets(dataset.restaurants);
  }, [dataset.restaurants]);

  useEffect(() => {
    requestInitialGpsLocationIfNeeded();
  }, []);

  const initialSnapshot = useMemo(() => getHomeViewSnapshot(), []);

  const [viewMode, setViewModeState] = useState<HomeViewMode>(initialSnapshot.viewMode);
  const [searchState, setSearchStateInternal] = useState<RestaurantSearchState>(() =>
    cloneSearchState(initialSnapshot.searchState),
  );
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [isPreferencesModalOpen, setIsPreferencesModalOpen] = useState(false);
  const [preferencesInitialTab, setPreferencesInitialTab] = useState<'settings' | 'favorites'>(
    'settings',
  );
  const [burst, setBurst] = useState<DOMRect>();
  const [radarModal, setRadarModal] = useState<
    | null
    | { mode: 'choose'; filters: RestaurantSearchState }
    | { mode: 'scan'; filters: RestaurantSearchState; draw: Draw }
  >(null);
  const [activeRadarSession, setActiveRadarSession] = useState<ActiveRadarSession | null>(
    () => initialSnapshot.radarSession,
  );
  const lastRedrawTapRef = useRef(-Infinity);
  const radarMap = useRef<import('maplibre-gl').Map | null>(null);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  const [selectedId, setSelectedId] = useState<string | null>(initialSnapshot.selectedRestaurantId);
  const [selectionOrigin, setSelectionOrigin] = useState<SelectionOrigin | null>(() =>
    initialSnapshot.radarSession &&
    initialSnapshot.selectedRestaurantId === initialSnapshot.radarSession.winnerId
      ? 'radar'
      : null,
  );
  const [mobilePreviewState, dispatchPreviewTransition] = useReducer(
    reduceMobilePreviewState,
    initialSnapshot.selectedRestaurantId,
    createInitialMobilePreviewState,
  );
  // Keep latest map viewport & scroll in refs so dragging/zooming/scrolling triggers ZERO React re-renders
  const mapViewportRef = useRef<MapViewport>(initialSnapshot.viewport);
  const desktopListScrollRef = useRef<HTMLDivElement | null>(null);
  const mobilePreviewRef = useRef<HTMLDivElement | null>(null);
  const filterButtonRef = useRef<HTMLButtonElement | null>(null);
  const preferencesButtonRef = useRef<HTMLButtonElement | null>(null);
  const [mobilePreviewHeight, setMobilePreviewHeight] = useState<number>(188);

  const mainRef = useRef<HTMLElement | null>(null);
  const [mainHeight, setMainHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(480, window.innerHeight - 78) : 734,
  );

  // Periodic 60s + tab visibility/focus refresh so 「目前營業中」 stays accurate in real time
  useEffect(() => {
    const refreshNow = () => setNowTick(new Date());
    const intervalId = window.setInterval(refreshNow, 60_000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshNow();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', refreshNow);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', refreshNow);
    };
  }, []);

  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;

    const updateHeight = () => {
      const nextHeight = Math.round(el.getBoundingClientRect().height);
      if (nextHeight > 0) {
        setMainHeight(nextHeight);
      }
    };

    updateHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Restore desktop list scrollTop when returning from detail page
  useEffect(() => {
    const el = desktopListScrollRef.current;
    if (el && initialSnapshot.listScrollTop > 0) {
      el.scrollTop = initialSnapshot.listScrollTop;
    }
  }, [initialSnapshot.listScrollTop, isDesktop]);

  // Reset mobile transition cleanly if viewport crosses to desktop mid-animation
  useEffect(() => {
    if (isDesktop) {
      dispatchPreviewTransition({ type: 'SYNC_DESKTOP', isDesktop: true, selectedId });
    }
  }, [isDesktop, selectedId]);

  // Immediately settle any in-flight mobile animation if the user enables reduced motion
  useEffect(() => {
    if (prefersReducedMotion) {
      dispatchPreviewTransition({
        type: 'REDUCED_MOTION_CHANGED',
        reducedMotion: true,
        selectedId,
      });
    }
  }, [prefersReducedMotion, selectedId]);

  // Commit Frame 0 off-screen layout then trigger smooth upward glide on the very next paint frame
  // (works reliably in both Chromium and WebKit/Safari without double-rAF latency).
  useEffect(() => {
    if (
      isDesktop ||
      prefersReducedMotion ||
      mobilePreviewState.phase !== 'opening' ||
      mobilePreviewState.isPreviewEntered
    ) {
      return undefined;
    }

    if (mobilePreviewRef.current) {
      // Force browser to commit initial translate3d(0, calc(100% + 28px), 0) before starting transition
      void mobilePreviewRef.current.offsetHeight;
    }

    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      dispatchPreviewTransition({ type: 'ENTER_FRAME_READY' });
      return undefined;
    }

    const frameId = window.requestAnimationFrame(() => {
      dispatchPreviewTransition({ type: 'ENTER_FRAME_READY' });
    });

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [
    isDesktop,
    mobilePreviewState.isPreviewEntered,
    mobilePreviewState.phase,
    prefersReducedMotion,
  ]);

  // Safety backup ONLY if `transitionend` is dropped (e.g., tab backgrounded mid-transition)
  useEffect(() => {
    if (
      isDesktop ||
      prefersReducedMotion ||
      (mobilePreviewState.phase !== 'opening' && mobilePreviewState.phase !== 'closing')
    ) {
      return undefined;
    }

    const timerId = window.setTimeout(() => {
      dispatchPreviewTransition({
        type: mobilePreviewState.phase === 'opening' ? 'OPEN_COMPLETE' : 'CLOSE_COMPLETE',
      });
    }, PREVIEW_TRANSITION_FALLBACK_MS);

    return () => window.clearTimeout(timerId);
  }, [isDesktop, mobilePreviewState.phase, prefersReducedMotion]);

  const setViewMode = useCallback((nextMode: HomeViewMode) => {
    setViewModeState(nextMode);
    updateHomeViewSnapshot({ viewMode: nextMode });
  }, []);

  const handleSearchStateChange = useCallback((next: RestaurantSearchState) => {
    const cloned = cloneSearchState(next);
    setActiveRadarSession(null);
    setSearchStateInternal(cloned);
    updateHomeViewSnapshot({ searchState: cloned, radarSession: null });
  }, []);

  const handleResetAllFilters = useCallback(() => {
    handleSearchStateChange(createDefaultSearchState());
  }, [handleSearchStateChange]);

  const handleApplyRelaxPatch = useCallback((patch: Partial<RestaurantSearchState>) => {
    setActiveRadarSession(null);
    setSearchStateInternal((prev) => {
      const next = cloneSearchState({ ...prev, ...patch });
      updateHomeViewSnapshot({ searchState: next, radarSession: null });
      return next;
    });
  }, []);

  // Decouple heavy downstream filtering & map/list renders from urgent slider drag frames
  const deferredSearchState = useDeferredValue(searchState);

  // Transparent deterministic personal-preference scores (used ONLY when sortBy === 'personal_preference')
  const preferenceScoreById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const restaurant of dataset.restaurants) {
      map[restaurant.id] = scoreRestaurantForPersonalization(
        restaurant,
        preferences,
        validEstimatesById[restaurant.id],
        nowTick,
      ).score;
    }
    return map;
  }, [dataset.restaurants, nowTick, preferences, validEstimatesById]);

  // Single Source of Truth shared across CampusMap, MobileBottomSheet, Desktop List, and counters
  const filteredRestaurants = useMemo(
    () =>
      filterAndSortRestaurants(
        dataset.restaurants,
        deferredSearchState,
        nowTick,
        validEstimatesById,
        {
          favoriteIds: preferences.favorites,
          preferenceScoreById,
        },
      ),
    [
      dataset.restaurants,
      deferredSearchState,
      nowTick,
      preferenceScoreById,
      preferences.favorites,
      validEstimatesById,
    ],
  );

  const streetResults = useMemo(
    () => streetMatches(deferredSearchState, nowTick),
    [deferredSearchState, nowTick],
  );
  const streetSlot = streetResults.length ? (
    <StreetListings shops={streetResults} query={deferredSearchState.query} />
  ) : null;
  const availableCuisines = useMemo(
    () =>
      computeAvailableCuisineTaxonomy(
        dataset.restaurants,
        searchState.selectedCuisineSubcategories,
      ),
    [dataset.restaurants, searchState.selectedCuisineSubcategories],
  );

  const isFiltered = useMemo(() => hasAnyActiveSearchOrFilter(searchState), [searchState]);

  const emptyDiagnostic = useMemo(
    () =>
      filteredRestaurants.length === 0
        ? classifyEmptySearchReason(
            dataset.restaurants,
            deferredSearchState,
            nowTick,
            preferences.favorites,
          )
        : null,
    [
      dataset.restaurants,
      deferredSearchState,
      filteredRestaurants.length,
      nowTick,
      preferences.favorites,
    ],
  );

  const hasSavedPreferences = useMemo(
    () => hasAnySavedPreferenceSettings(preferences),
    [preferences],
  );

  const handleOpenPreferences = useCallback((tab: 'settings' | 'favorites' = 'settings') => {
    setPreferencesInitialTab(tab);
    setIsPreferencesModalOpen(true);
  }, []);

  const handleSavePreferences = useCallback((next: EditableUserPreferences) => {
    updateUserPreferences(next);
    applySavedPreferenceDefaults({
      preferredTravelMode: next.preferredTravelMode,
      preferredScooterParkingId: next.preferredScooterParkingId,
      preferredDefaultLandmarkId: next.preferredDefaultLandmarkId,
    });
  }, []);

  const handleShowFavoritesOnly = useCallback(() => {
    handleApplyRelaxPatch({ favoritesOnly: true });
  }, [handleApplyRelaxPatch]);

  const isShowingRadarWinner = Boolean(
    activeRadarSession && selectedId && activeRadarSession.winnerId === selectedId,
  );

  // If currently selected restaurant is filtered out (and NOT an independent radar draw winner), safely clear selection
  useEffect(() => {
    if (!selectedId || isShowingRadarWinner) return;
    const stillMatches = filteredRestaurants.some((item) => item.id === selectedId);
    if (!stillMatches) {
      setSelectedId(null);
      setSelectionOrigin(null);
      updateHomeViewSnapshot({ selectedRestaurantId: null });
      dispatchPreviewTransition({
        type: 'CLOSE',
        reducedMotion: prefersReducedMotion,
      });
    }
  }, [filteredRestaurants, isShowingRadarWinner, prefersReducedMotion, selectedId]);

  const selectedRestaurant = useMemo(() => {
    if (!selectedId) return null;
    if (isShowingRadarWinner) {
      return dataset.restaurants.find((item) => item.id === selectedId) ?? null;
    }
    return filteredRestaurants.find((item) => item.id === selectedId) ?? null;
  }, [dataset.restaurants, filteredRestaurants, isShowingRadarWinner, selectedId]);

  // Ensure an independently drawn radar winner renders its pin on CampusMap even when HomePage filters differ
  const mapRestaurants = useMemo(() => {
    if (
      isShowingRadarWinner &&
      selectedRestaurant &&
      !filteredRestaurants.some((item) => item.id === selectedRestaurant.id)
    ) {
      return [...filteredRestaurants, selectedRestaurant];
    }
    return filteredRestaurants;
  }, [filteredRestaurants, isShowingRadarWinner, selectedRestaurant]);

  // Kept mounted across `opening`, `open`, and `closing` so exit slide-down animation completes cleanly
  const mobileRenderedRestaurant = useMemo(
    () =>
      dataset.restaurants.find((item) => item.id === mobilePreviewState.renderedRestaurantId) ??
      null,
    [dataset.restaurants, mobilePreviewState.renderedRestaurantId],
  );

  const isSheetTemporarilyHidden =
    shouldTemporarilyHideBottomSheet({
      isDesktop,
      hasSelection: Boolean(selectedRestaurant),
    }) ||
    (!isDesktop && radarModal?.mode === 'scan');

  // Measure live mobile QuickPreviewCard height via offsetHeight (immune to CSS translate3d)
  // so MapLibre attribution & camera padding stay cleanly above the card without jitter.
  useEffect(() => {
    if (!isSheetTemporarilyHidden) return;
    const el = mobilePreviewRef.current;
    if (!el) return;

    const measure = () => {
      const nextHeight = el.offsetHeight || Math.round(el.getBoundingClientRect().height);
      if (nextHeight > 0) {
        setMobilePreviewHeight(nextHeight);
      }
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isSheetTemporarilyHidden, mobilePreviewState.renderedRestaurantId]);

  const handleSelectRestaurant = useCallback(
    (id: string | null, origin: SelectionOrigin) => {
      if (origin !== 'radar') {
        setActiveRadarSession(null);
        updateHomeViewSnapshot({ radarSession: null });
      }
      setSelectedId(id);
      setSelectionOrigin(id ? origin : null);
      updateHomeViewSnapshot({ selectedRestaurantId: id });
      if (id) {
        dispatchPreviewTransition({
          type: 'SELECT',
          restaurantId: id,
          reducedMotion: prefersReducedMotion,
        });
      } else {
        dispatchPreviewTransition({
          type: 'CLOSE',
          reducedMotion: prefersReducedMotion,
        });
      }
    },
    [prefersReducedMotion],
  );

  const handleListSelect = useCallback(
    (id: string) => {
      handleSelectRestaurant(id, 'list');
    },
    [handleSelectRestaurant],
  );

  const handleSelectFromFavorites = useCallback(
    (id: string) => {
      // Ensure restaurant is visible if current filters would hide it
      const visibleNow = filteredRestaurants.some((r) => r.id === id);
      if (!visibleNow) {
        handleResetAllFilters();
      }
      handleSelectRestaurant(id, 'list');
    },
    [filteredRestaurants, handleResetAllFilters, handleSelectRestaurant],
  );

  const handleClosePreview = useCallback(() => {
    setSelectedId(null);
    setSelectionOrigin(null);
    setActiveRadarSession(null);
    updateHomeViewSnapshot({ selectedRestaurantId: null, radarSession: null });
    dispatchPreviewTransition({
      type: 'CLOSE',
      reducedMotion: prefersReducedMotion,
    });
  }, [prefersReducedMotion]);

  const handleOpenRadarChooser = useCallback(() => {
    setBurst(undefined);
    setRadarModal({
      mode: 'choose',
      filters: cloneSearchState(activeRadarSession ? activeRadarSession.filters : searchState),
    });
  }, [activeRadarSession, searchState]);

  const handleRadarComplete = useCallback(
    ({ draw, filters, burst }: { draw: Draw; filters: RestaurantSearchState; burst?: DOMRect }) => {
      setBurst(burst);
      const nextSession: ActiveRadarSession = {
        winnerId: draw.winner.id,
        filters: cloneSearchState(filters),
        round: draw.round,
        total: draw.total,
      };
      setRadarModal(null);
      setActiveRadarSession(nextSession);
      setSelectedId(draw.winner.id);
      setSelectionOrigin('radar');
      updateHomeViewSnapshot({
        selectedRestaurantId: draw.winner.id,
        radarSession: nextSession,
      });
      dispatchPreviewTransition({
        type: 'SELECT',
        restaurantId: draw.winner.id,
        reducedMotion: prefersReducedMotion,
      });
    },
    [prefersReducedMotion],
  );

  const handleRadarRedraw = useCallback(() => {
    if (!activeRadarSession || radarModal || performance.now() - lastRedrawTapRef.current < 300) {
      return;
    }
    setBurst(undefined);
    lastRedrawTapRef.current = performance.now();
    const pool = candidates(
      dataset.restaurants,
      activeRadarSession.filters,
      preferences.favorites,
      nowTick,
    );
    const next = drawOne(pool, activeRadarSession.round);
    if (!next) {
      setRadarModal({ mode: 'choose', filters: cloneSearchState(activeRadarSession.filters) });
      return;
    }
    setSelectedId(null);
    setSelectionOrigin(null);
    dispatchPreviewTransition({ type: 'CLOSE', reducedMotion: true });
    setRadarModal({
      mode: 'scan',
      filters: cloneSearchState(activeRadarSession.filters),
      draw: next,
    });
  }, [activeRadarSession, dataset.restaurants, nowTick, preferences.favorites, radarModal]);

  const getRedrawProps = useCallback(
    (restaurantId: string) => {
      if (!activeRadarSession || activeRadarSession.winnerId !== restaurantId) {
        return { onRedraw: undefined, redrawLabel: undefined };
      }
      const pool = candidates(
        dataset.restaurants,
        activeRadarSession.filters,
        preferences.favorites,
        nowTick,
      );
      if (pool.length <= 1) {
        return { onEditRadar: handleOpenRadarChooser };
      }
      const samePool = poolKey(pool) === activeRadarSession.round.key;
      const exhausted =
        samePool && activeRadarSession.round.drawn.length >= activeRadarSession.total;
      return {
        onEditRadar: handleOpenRadarChooser,
        onRedraw: handleRadarRedraw,
        redrawLabel: exhausted ? msg.radar.restartRoundBtn : msg.radar.redrawBtn,
      };
    },
    [
      activeRadarSession,
      dataset.restaurants,
      handleOpenRadarChooser,
      handleRadarRedraw,
      msg.radar.redrawBtn,
      msg.radar.restartRoundBtn,
      nowTick,
      preferences.favorites,
    ],
  );

  const handleMobilePreviewTransitionEnd = useCallback(
    (event: TransitionEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;
      if (mobilePreviewState.phase === 'opening' && mobilePreviewState.isPreviewEntered) {
        dispatchPreviewTransition({ type: 'OPEN_COMPLETE' });
      }
    },
    [mobilePreviewState.isPreviewEntered, mobilePreviewState.phase],
  );

  const handleBottomSheetRestoreTransitionEnd = useCallback(() => {
    if (mobilePreviewState.phase === 'closing') {
      dispatchPreviewTransition({ type: 'CLOSE_COMPLETE' });
    }
  }, [mobilePreviewState.phase]);

  const handleViewportChange = useCallback((nextViewport: MapViewport) => {
    mapViewportRef.current = nextViewport;
    updateHomeViewSnapshot({ viewport: nextViewport });
  }, []);

  const handleActiveZoneChange = useCallback((zoneId: CampusZone | null) => {
    updateHomeViewSnapshot({ activeZoneId: zoneId });
  }, []);

  const handleListScrollTopChange = useCallback((scrollTop: number) => {
    updateHomeViewSnapshot({ listScrollTop: scrollTop });
  }, []);

  // On mobile, map stays mounted at 100% height behind the draggable bottom sheet (zero flicker!)
  const showDesktopMap = isDesktop ? viewMode !== 'list' : true;
  const showDesktopList = isDesktop && viewMode !== 'map';

  const mobilePreviewMotion = useMemo(
    () =>
      getQuickPreviewMotionStyle({
        phase: mobilePreviewState.phase,
        isEntered: mobilePreviewState.isPreviewEntered,
        reducedMotion: prefersReducedMotion,
      }),
    [mobilePreviewState.isPreviewEntered, mobilePreviewState.phase, prefersReducedMotion],
  );

  // Mobile bottom inset keeps camera center & compact (i) attribution cleanly above either QuickPreviewCard or Bottom Sheet
  const mobileMapBottomInset = useMemo(
    () =>
      computeMobileMapBottomInset({
        isDesktop,
        viewMode,
        isSheetTemporarilyHidden,
        containerHeight: mainHeight,
        quickPreviewHeight: mobilePreviewHeight,
      }),
    [isDesktop, isSheetTemporarilyHidden, mainHeight, mobilePreviewHeight, viewMode],
  );

  return (
    <div
      className="flex h-dvh w-full flex-col overflow-clip bg-canvas text-ink"
      data-testid="home-page"
      data-view-mode={viewMode}
      data-sheet-temporarily-hidden={isSheetTemporarilyHidden ? 'true' : 'false'}
      data-filtered-count={String(filteredRestaurants.length)}
    >
      {burst && isShowingRadarWinner && !radarModal && (
        <div
          aria-hidden
          className="radar-burst"
          style={{ left: burst.x, top: burst.y }}
          onAnimationEnd={(event) => {
            if (event.currentTarget === event.target) setBurst(undefined);
          }}
        >
          {Array.from({ length: 12 }, (_, i) => (
            <b key={i} style={{ transform: `rotate(${30 * i}deg)` }} />
          ))}
        </div>
      )}
      {radarModal && (
        <Suspense fallback={null}>
          <RadarDialog
            key={
              radarModal.mode === 'scan'
                ? `${radarModal.draw.winner.id}-${radarModal.draw.round.drawn.length}`
                : 'choose'
            }
            initialFilters={radarModal.filters}
            initialRound={activeRadarSession?.round}
            autoDraw={radarModal.mode === 'scan' ? radarModal.draw : undefined}
            restaurants={dataset.restaurants}
            favorites={preferences.favorites}
            now={nowTick}
            theme={theme}
            isDesktop={isDesktop}
            quickPreviewHeight={mobilePreviewHeight}
            mapRef={radarMap}
            onComplete={handleRadarComplete}
            onClose={() => setRadarModal(null)}
          />
        </Suspense>
      )}
      {/* Semantic page title preserved for screen readers without occupying visual banner space */}
      <h1 className="sr-only">{msg.app.srTitle}</h1>

      {/* Compact Top Search & Single-line Quick Filter Bar (replaces legacy standalone brand banner) */}
      <SearchControlBar
        searchState={searchState}
        onSearchStateChange={handleSearchStateChange}
        onResetAll={handleResetAllFilters}
        availableCuisines={availableCuisines}
        isDesktop={isDesktop}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        isFilterModalOpen={isFilterModalOpen}
        onOpenFilterModal={() => setIsFilterModalOpen(true)}
        filterButtonRef={filterButtonRef}
        onOpenPreferences={() => handleOpenPreferences('settings')}
        preferencesButtonRef={preferencesButtonRef}
        favoriteCount={preferences.favorites.length}
        hasSavedPreferences={hasSavedPreferences}
      />

      {/* Mobile: Slim Default-Collapsed Smart Meal Picker directly beneath Search & Quick Filter Bar */}
      {!isDesktop && (
        <WhatToEatPanel
          onDraw={handleOpenRadarChooser}
          allRestaurants={dataset.restaurants}
          searchState={deferredSearchState}
          preferences={preferences}
          estimatesById={validEstimatesById}
          travelMode={travelSession.travelMode}
          isCalculating={isTravelUpdating}
          now={nowTick}
          forceClose={isFilterModalOpen || isPreferencesModalOpen || Boolean(radarModal)}
          onSelectRestaurant={handleListSelect}
          onToggleFavorite={toggleFavoriteRestaurant}
          onOpenPreferences={() => handleOpenPreferences('settings')}
        />
      )}

      {/* Main Content Area: Mobile = Full-bleed Map + Draggable Bottom Sheet; Desktop = Collapsible Split Drawer */}
      <main
        ref={mainRef}
        className="relative flex min-h-0 flex-1 flex-col overflow-clip lg:flex-row"
      >
        {/* Map Pane: lazy-loaded chunk kept continuously mounted once loaded */}
        <section
          aria-label={msg.app.mapRegionAria}
          data-campus-pane=""
          data-testid="map-pane"
          aria-hidden={!showDesktopMap}
          className={cn(
            'relative z-0 overflow-hidden',
            !isDesktop && 'absolute inset-0 h-full w-full',
            isDesktop && !showDesktopMap && 'hidden',
            isDesktop && showDesktopMap && 'h-full flex-1 lg:order-2',
          )}
        >
          <Suspense
            fallback={
              <div
                data-testid="map-loading-skeleton"
                className="flex h-full w-full items-center justify-center bg-subtle text-xs text-ink-muted"
              >
                {msg.app.mapLoading}
              </div>
            }
          >
            <LazyCampusMap
              radarMap={radarMap}
              restaurants={mapRestaurants}
              landmarks={landmarks}
              diningZones={diningZones}
              selectedRestaurantId={selectedId}
              selectionOrigin={selectionOrigin}
              onSelectRestaurant={handleSelectRestaurant}
              theme={theme}
              isVisible={showDesktopMap}
              isCompactAttribution={!isDesktop}
              showZoomControls={isDesktop}
              bottomInsetPx={mobileMapBottomInset}
              initialViewport={mapViewportRef.current}
              onViewportChange={handleViewportChange}
              initialActiveZoneId={initialSnapshot.activeZoneId}
              onActiveZoneChange={handleActiveZoneChange}
              onSwitchToListMode={() => setViewMode('list')}
              origin={travelSession.origin}
              travelMode={travelSession.travelMode}
              scooterParkingId={travelSession.scooterParkingId}
              gpsStatus={travelSession.gpsStatus}
              gpsMessage={travelSession.gpsMessage}
              isPickingMapOrigin={travelSession.isPickingMapOrigin}
              isOutOfServiceArea={travelSession.isOutOfServiceArea}
              outOfAreaDismissed={travelSession.outOfAreaDismissed}
              onSelectTravelMode={(mode) =>
                setTravelMode(mode, preferences.preferredScooterParkingId)
              }
              onSelectScooterParking={setScooterParkingId}
              onRequestGps={() => requestUserGpsLocation('manual')}
              onSelectLandmarkOrigin={selectLandmarkOrigin}
              onSetMapPickOriginMode={setMapPickOriginMode}
              onPickMapOriginCoordinates={selectManualMapOrigin}
              onConfirmSwitchToGateOrigin={selectDefaultGateOrigin}
              onDismissOutOfArea={dismissOutOfAreaPrompt}
              onDismissGpsMessage={clearGpsNotice}
              favoriteIds={preferences.favorites}
            />
          </Suspense>

          {/* Desktop Google Maps–style Drawer Edge Collapse / Expand Tab */}
          {isDesktop && viewMode !== 'list' && (
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'map' ? 'split' : 'map')}
              aria-label={
                viewMode === 'map' ? msg.app.expandDrawerAria : msg.app.collapseDrawerAria
              }
              data-testid="desktop-drawer-toggle"
              className="glass-surface absolute top-1/2 left-0 z-20 flex h-12 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-r-xl border border-l-0 border-line text-ink-secondary shadow-[var(--shadow-sm)] transition-colors hover:bg-elevated hover:text-ink"
            >
              {viewMode === 'map' ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          )}

          {/* Desktop Floating Quick Preview on Map */}
          {isDesktop && selectedRestaurant && viewMode !== 'list' && (
            <div className="pointer-events-none absolute bottom-8 left-6 z-40 w-[380px]">
              <div className="pointer-events-auto">
                <QuickPreviewCard
                  restaurant={selectedRestaurant}
                  estimate={validEstimatesById[selectedRestaurant.id]}
                  originLabel={localizedOriginLabel}
                  isCalculating={isTravelUpdating}
                  isFavorite={preferences.favorites.includes(selectedRestaurant.id)}
                  onToggleFavorite={toggleFavoriteRestaurant}
                  onClose={handleClosePreview}
                  {...getRedrawProps(selectedRestaurant.id)}
                />
              </div>
            </div>
          )}
        </section>

        {/* Mobile Google Maps–style Draggable Bottom Sheet (`map` / `split` / `list`), temporarily hidden while QuickPreview is open */}
        {!isDesktop && (
          <MobileBottomSheet
            mode={viewMode}
            onModeChange={setViewMode}
            containerHeight={mainHeight}
            restaurantCount={filteredRestaurants.length}
            streetCount={streetResults.length}
            totalCount={dataset.restaurants.length}
            isFiltered={isFiltered}
            hasSelection={Boolean(selectedRestaurant)}
            isTemporarilyHidden={isSheetTemporarilyHidden}
            skipHideTransition={selectionOrigin === 'radar' || radarModal?.mode === 'scan'}
            previewPhase={mobilePreviewState.phase}
            onRestoreTransitionEnd={handleBottomSheetRestoreTransitionEnd}
            initialScrollTop={initialSnapshot.listScrollTop}
            onScrollTopChange={handleListScrollTopChange}
          >
            <RestaurantList
              topSlot={streetSlot}
              restaurants={filteredRestaurants}
              selectedRestaurantId={selectedId}
              onSelectRestaurant={handleListSelect}
              layout="column"
              warnings={dataset.warnings}
              estimatesById={validEstimatesById}
              originLabel={localizedOriginLabel}
              isCalculating={isTravelUpdating}
              usedFallback={travelSession.usedFallback}
              graphStatus={travelSession.graphStatus}
              onRetryRoadGraph={retryRoadGraph}
              isVisible={viewMode !== 'map' && !isSheetTemporarilyHidden}
              now={nowTick}
              emptyDiagnostic={emptyDiagnostic}
              onClearAllFilters={handleResetAllFilters}
              onApplyRelaxPatch={handleApplyRelaxPatch}
              favoriteIds={preferences.favorites}
              onToggleFavorite={toggleFavoriteRestaurant}
            />
          </MobileBottomSheet>
        )}

        {/* Mobile Animated Quick Preview (stays mounted across opening/open/closing for smooth bidirectional glide) */}
        {!isDesktop && mobileRenderedRestaurant && mobilePreviewState.phase !== 'closed' && (
          <div
            ref={mobilePreviewRef}
            data-testid="mobile-quick-preview-container"
            data-preview-phase={mobilePreviewState.phase}
            data-preview-entered={mobilePreviewState.isPreviewEntered ? 'true' : 'false'}
            aria-hidden={!mobilePreviewMotion.isInteractive}
            onTransitionEnd={handleMobilePreviewTransitionEnd}
            style={{
              transform: mobilePreviewMotion.transform,
              opacity: mobilePreviewMotion.opacity,
              transition: mobilePreviewMotion.transition,
            }}
            className="pb-safe pointer-events-none absolute right-3 bottom-3 left-3 z-30 mx-auto max-w-md will-change-transform"
          >
            <div
              className={
                mobilePreviewMotion.isInteractive ? 'pointer-events-auto' : 'pointer-events-none'
              }
            >
              <QuickPreviewCard
                restaurant={mobileRenderedRestaurant}
                estimate={validEstimatesById[mobileRenderedRestaurant.id]}
                originLabel={localizedOriginLabel}
                isCalculating={isTravelUpdating}
                isFavorite={preferences.favorites.includes(mobileRenderedRestaurant.id)}
                onToggleFavorite={toggleFavoriteRestaurant}
                onClose={handleClosePreview}
                {...getRedrawProps(mobileRenderedRestaurant.id)}
              />
            </div>
          </div>
        )}

        {/* Desktop Restaurant List Pane (`split` sidebar or `list` fullscreen) */}
        {showDesktopList && (
          <section
            aria-label={msg.app.listRegionAria}
            data-testid="list-pane"
            className={cn(
              'relative flex min-h-0 flex-col bg-canvas',
              viewMode === 'split' &&
                'lg:order-1 lg:h-full lg:w-[420px] lg:flex-none lg:border-r lg:border-line-subtle',
              viewMode === 'list' && 'h-full w-full flex-1',
            )}
          >
            {/* Desktop: Slim Smart Meal Picker directly beneath top-left Search & Filter bar */}
            <WhatToEatPanel
              onDraw={handleOpenRadarChooser}
              allRestaurants={dataset.restaurants}
              searchState={deferredSearchState}
              preferences={preferences}
              estimatesById={validEstimatesById}
              travelMode={travelSession.travelMode}
              isCalculating={isTravelUpdating}
              now={nowTick}
              forceClose={isFilterModalOpen || isPreferencesModalOpen || Boolean(radarModal)}
              onSelectRestaurant={handleListSelect}
              onToggleFavorite={toggleFavoriteRestaurant}
              onOpenPreferences={() => handleOpenPreferences('settings')}
            />

            <div
              data-testid="list-pane-header"
              className="flex shrink-0 items-center justify-between gap-2 border-b border-line-subtle bg-elevated/70 px-4 py-2.5"
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-ink">
                  {streetResults.length
                    ? msg.sheet.listHeaderStreetCombined(
                        filteredRestaurants.length,
                        streetResults.length,
                      )
                    : isFiltered
                      ? msg.sheet.listHeaderFiltered(
                          filteredRestaurants.length,
                          dataset.restaurants.length,
                        )
                      : msg.sheet.listHeaderAll(filteredRestaurants.length)}
                </span>
                {dataset.isUsingMockDataset && (
                  <span className="text-[11px] text-warning">{msg.app.mockNotice}</span>
                )}
              </div>
              {selectedRestaurant && (
                <button
                  type="button"
                  onClick={handleClosePreview}
                  className="cursor-pointer text-xs font-medium text-brand hover:underline"
                >
                  {msg.app.clearSelection}
                </button>
              )}
            </div>

            <div
              ref={desktopListScrollRef}
              data-scroll-container="true"
              onScroll={(event) => handleListScrollTopChange(event.currentTarget.scrollTop)}
              className={cn(
                'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3',
                viewMode === 'list' && selectedRestaurant && 'pb-52',
                viewMode === 'list' && 'mx-auto w-full max-w-6xl',
              )}
            >
              <RestaurantList
                topSlot={streetSlot}
                restaurants={filteredRestaurants}
                selectedRestaurantId={selectedId}
                onSelectRestaurant={handleListSelect}
                layout={viewMode === 'list' ? 'grid' : 'column'}
                warnings={dataset.warnings}
                estimatesById={validEstimatesById}
                originLabel={localizedOriginLabel}
                isCalculating={isTravelUpdating}
                usedFallback={travelSession.usedFallback}
                graphStatus={travelSession.graphStatus}
                onRetryRoadGraph={retryRoadGraph}
                isVisible
                now={nowTick}
                emptyDiagnostic={emptyDiagnostic}
                onClearAllFilters={handleResetAllFilters}
                onApplyRelaxPatch={handleApplyRelaxPatch}
                favoriteIds={preferences.favorites}
                onToggleFavorite={toggleFavoriteRestaurant}
              />
            </div>

            {viewMode === 'list' && selectedRestaurant && (
              <div className="pointer-events-none absolute right-3 bottom-4 left-3 z-20 mx-auto max-w-md">
                <div className="pointer-events-auto">
                  <QuickPreviewCard
                    restaurant={selectedRestaurant}
                    estimate={validEstimatesById[selectedRestaurant.id]}
                    originLabel={localizedOriginLabel}
                    isCalculating={isTravelUpdating}
                    isFavorite={preferences.favorites.includes(selectedRestaurant.id)}
                    onToggleFavorite={toggleFavoriteRestaurant}
                    onClose={handleClosePreview}
                    {...getRedrawProps(selectedRestaurant.id)}
                  />
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Fullscreen Mobile Filter Overlay / Centered Desktop Filter Dialog */}
      <FilterModal
        isOpen={isFilterModalOpen}
        isDesktop={isDesktop}
        appliedState={searchState}
        allRestaurants={dataset.restaurants}
        now={nowTick}
        travelEstimatesById={validEstimatesById}
        travelMode={travelSession.travelMode}
        originLabel={localizedOriginLabel}
        favoriteIds={preferences.favorites}
        preferenceScoreById={preferenceScoreById}
        onApply={handleSearchStateChange}
        onClose={() => setIsFilterModalOpen(false)}
        returnFocusRef={filterButtonRef}
      />

      {/* Local Preferences & Favorites Management Modal */}
      <PreferencesModal
        isOpen={isPreferencesModalOpen}
        isDesktop={isDesktop}
        initialTab={preferencesInitialTab}
        preferences={preferences}
        allRestaurants={dataset.restaurants}
        estimatesById={validEstimatesById}
        now={nowTick}
        onSavePreferences={handleSavePreferences}
        onToggleFavorite={toggleFavoriteRestaurant}
        onClearAll={clearAllUserPreferences}
        onSelectRestaurantFromFavorites={handleSelectFromFavorites}
        onShowFavoritesOnly={handleShowFavoritesOnly}
        onClose={() => setIsPreferencesModalOpen(false)}
        returnFocusRef={preferencesButtonRef}
      />
    </div>
  );
}
