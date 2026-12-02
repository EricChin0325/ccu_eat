import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type TransitionEvent,
} from 'react';
import { ChevronLeft, ChevronRight, List, Map as MapIcon, UtensilsCrossed } from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { useMediaQuery } from '@/shared/hooks/useMediaQuery';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import { cn } from '@/shared/lib/cn';
import {
  computeMobileMapBottomInset,
  shouldTemporarilyHideBottomSheet,
  type HomeViewMode,
} from '@/features/map/bottomSheet';
import type { MapViewport, SelectionOrigin } from '@/features/map/CampusMap';
import { getHomeViewSnapshot, updateHomeViewSnapshot } from '@/features/map/homeViewState';
import { MobileBottomSheet } from '@/features/map/MobileBottomSheet';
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
import { QuickPreviewCard } from '@/features/restaurants/components/QuickPreviewCard';
import { RestaurantList } from '@/features/restaurants/components/RestaurantList';

export type { HomeViewMode };

// Lazy-load MapLibre GL JS chunk so direct visits to /restaurant/:slug download ZERO map engine code
const LazyCampusMap = lazy(() => import('@/features/map/CampusMap'));

interface HomePageProps {
  theme: ResolvedTheme;
}

export function HomePage({ theme }: HomePageProps) {
  const dataset = useMemo(() => loadProductionRestaurants(), []);
  const landmarks = useMemo(() => loadCampusLandmarks(), []);
  const diningZones = useMemo(() => loadDiningZones(), []);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const prefersReducedMotion = usePrefersReducedMotion();

  const initialSnapshot = useMemo(() => getHomeViewSnapshot(), []);

  const [viewMode, setViewModeState] = useState<HomeViewMode>(initialSnapshot.viewMode);
  const [selectedId, setSelectedId] = useState<string | null>(initialSnapshot.selectedRestaurantId);
  const [selectionOrigin, setSelectionOrigin] = useState<SelectionOrigin | null>(null);
  const [mobilePreviewState, dispatchPreviewTransition] = useReducer(
    reduceMobilePreviewState,
    initialSnapshot.selectedRestaurantId,
    createInitialMobilePreviewState,
  );
  // Keep latest map viewport & scroll in refs so dragging/zooming/scrolling triggers ZERO React re-renders
  const mapViewportRef = useRef<MapViewport>(initialSnapshot.viewport);
  const desktopListScrollRef = useRef<HTMLDivElement | null>(null);
  const mobilePreviewRef = useRef<HTMLDivElement | null>(null);
  const [mobilePreviewHeight, setMobilePreviewHeight] = useState<number>(188);

  const mainRef = useRef<HTMLElement | null>(null);
  const [mainHeight, setMainHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(480, window.innerHeight - 57) : 755,
  );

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

  const selectedRestaurant = useMemo(
    () => dataset.restaurants.find((item) => item.id === selectedId) ?? null,
    [dataset.restaurants, selectedId],
  );

  // Kept mounted across `opening`, `open`, and `closing` so exit slide-down animation completes cleanly
  const mobileRenderedRestaurant = useMemo(
    () =>
      dataset.restaurants.find((item) => item.id === mobilePreviewState.renderedRestaurantId) ??
      null,
    [dataset.restaurants, mobilePreviewState.renderedRestaurantId],
  );

  const isSheetTemporarilyHidden = shouldTemporarilyHideBottomSheet({
    isDesktop,
    hasSelection: Boolean(selectedRestaurant),
  });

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

  const handleClosePreview = useCallback(() => {
    setSelectedId(null);
    setSelectionOrigin(null);
    updateHomeViewSnapshot({ selectedRestaurantId: null });
    dispatchPreviewTransition({
      type: 'CLOSE',
      reducedMotion: prefersReducedMotion,
    });
  }, [prefersReducedMotion]);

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
    >
      {/* Clean Minimalist Apple-style Top Bar */}
      <header className="glass-surface pt-safe z-30 shrink-0 border-b border-line-subtle">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-2 px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-brand text-brand-fg shadow-[var(--shadow-xs)]">
              <UtensilsCrossed className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="whitespace-nowrap text-[15px] font-semibold tracking-tight text-ink sm:text-base">
                  中正吃什麼？
                </h1>
                {dataset.isUsingMockDataset && (
                  <Badge variant="warning" className="px-2 py-0.5 text-[10px]">
                    測試原型
                  </Badge>
                )}
              </div>
              <p className="hidden truncate text-[11px] text-ink-muted sm:block">
                CCU Eats・中正大學生活圈美食探索
              </p>
            </div>
          </div>

          {/* Desktop subtle panel mode control */}
          {isDesktop && (
            <div className="flex items-center gap-1.5" data-testid="desktop-view-controls">
              {viewMode === 'list' ? (
                <button
                  type="button"
                  onClick={() => setViewMode('split')}
                  data-testid="desktop-return-map-btn"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line-subtle bg-elevated px-3 text-xs font-medium text-ink shadow-[var(--shadow-xs)] transition-colors hover:bg-subtle"
                >
                  <MapIcon className="h-3.5 w-3.5 text-brand" />
                  <span>返回地圖檢視</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  data-testid="desktop-expand-list-btn"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line-subtle bg-elevated px-3 text-xs font-medium text-ink-secondary shadow-[var(--shadow-xs)] transition-colors hover:bg-subtle hover:text-ink"
                >
                  <List className="h-3.5 w-3.5" />
                  <span>展開全清單</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Main Content Area: Mobile = Full-bleed Map + Draggable Bottom Sheet; Desktop = Collapsible Split Drawer */}
      <main
        ref={mainRef}
        className="relative flex min-h-0 flex-1 flex-col overflow-clip lg:flex-row"
      >
        {/* Map Pane: lazy-loaded chunk kept continuously mounted once loaded */}
        <section
          aria-label="校園美食地圖區域"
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
                地圖載入中…
              </div>
            }
          >
            <LazyCampusMap
              restaurants={dataset.restaurants}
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
            />
          </Suspense>

          {/* Desktop Google Maps–style Drawer Edge Collapse / Expand Tab */}
          {isDesktop && viewMode !== 'list' && (
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'map' ? 'split' : 'map')}
              aria-label={viewMode === 'map' ? '展開左側餐廳清單面板' : '收合左側餐廳清單面板'}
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
            <div className="pointer-events-none absolute bottom-8 left-6 z-20 w-[380px]">
              <div className="pointer-events-auto">
                <QuickPreviewCard restaurant={selectedRestaurant} onClose={handleClosePreview} />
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
            restaurantCount={dataset.restaurants.length}
            hasSelection={Boolean(selectedRestaurant)}
            isTemporarilyHidden={isSheetTemporarilyHidden}
            previewPhase={mobilePreviewState.phase}
            onRestoreTransitionEnd={handleBottomSheetRestoreTransitionEnd}
            initialScrollTop={initialSnapshot.listScrollTop}
            onScrollTopChange={handleListScrollTopChange}
          >
            <RestaurantList
              restaurants={dataset.restaurants}
              selectedRestaurantId={selectedId}
              onSelectRestaurant={handleListSelect}
              layout="column"
              warnings={dataset.warnings}
              isVisible={viewMode !== 'map' && !isSheetTemporarilyHidden}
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
                onClose={handleClosePreview}
              />
            </div>
          </div>
        )}

        {/* Desktop Restaurant List Pane (`split` sidebar or `list` fullscreen) */}
        {showDesktopList && (
          <section
            aria-label="餐廳清單區域"
            data-testid="list-pane"
            className={cn(
              'relative flex min-h-0 flex-col bg-canvas',
              viewMode === 'split' &&
                'lg:order-1 lg:h-full lg:w-[420px] lg:flex-none lg:border-r lg:border-line-subtle',
              viewMode === 'list' && 'h-full w-full flex-1',
            )}
          >
            <div
              data-testid="list-pane-header"
              className="flex shrink-0 items-center justify-between gap-2 border-b border-line-subtle bg-elevated/70 px-4 py-2.5"
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-ink">
                  中正周邊清單（{dataset.restaurants.length}）
                </span>
                {dataset.isUsingMockDataset && (
                  <span className="text-[11px] text-warning">皆為模擬測試點位</span>
                )}
              </div>
              {selectedRestaurant && (
                <button
                  type="button"
                  onClick={handleClosePreview}
                  className="cursor-pointer text-xs font-medium text-brand hover:underline"
                >
                  取消選取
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
                restaurants={dataset.restaurants}
                selectedRestaurantId={selectedId}
                onSelectRestaurant={handleListSelect}
                layout={viewMode === 'list' ? 'grid' : 'column'}
                warnings={dataset.warnings}
                isVisible
              />
            </div>

            {viewMode === 'list' && selectedRestaurant && (
              <div className="pointer-events-none absolute right-3 bottom-4 left-3 z-20 mx-auto max-w-md">
                <div className="pointer-events-auto">
                  <QuickPreviewCard restaurant={selectedRestaurant} onClose={handleClosePreview} />
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
