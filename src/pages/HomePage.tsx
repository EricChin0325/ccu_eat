import { useCallback, useMemo, useRef, useState } from 'react';
import { Columns2, List, Map as MapIcon, UtensilsCrossed } from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { useMediaQuery } from '@/shared/hooks/useMediaQuery';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import { cn } from '@/shared/lib/cn';
import { CampusMap, type MapViewport, type SelectionOrigin } from '@/features/map/CampusMap';
import { CCU_DEFAULT_VIEWPORT } from '@/features/map/tileSource';
import {
  loadCampusLandmarks,
  loadDiningZones,
  loadPrototypeRestaurants,
} from '@/features/restaurants/data/restaurantRepository';
import { QuickPreviewCard } from '@/features/restaurants/components/QuickPreviewCard';
import { RestaurantList } from '@/features/restaurants/components/RestaurantList';

export type HomeViewMode = 'split' | 'map' | 'list';

interface HomePageProps {
  theme: ResolvedTheme;
}

const VIEW_MODES: Array<{
  id: HomeViewMode;
  label: string;
  icon: typeof Columns2;
}> = [
  { id: 'split', label: '整合', icon: Columns2 },
  { id: 'map', label: '地圖', icon: MapIcon },
  { id: 'list', label: '清單', icon: List },
];

export function HomePage({ theme }: HomePageProps) {
  const dataset = useMemo(() => loadPrototypeRestaurants(), []);
  const landmarks = useMemo(() => loadCampusLandmarks(), []);
  const diningZones = useMemo(() => loadDiningZones(), []);
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  const [viewMode, setViewMode] = useState<HomeViewMode>('split');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectionOrigin, setSelectionOrigin] = useState<SelectionOrigin | null>(null);
  // Keep latest map viewport in a ref so dragging/zooming triggers ZERO React re-renders
  const mapViewportRef = useRef<MapViewport>(CCU_DEFAULT_VIEWPORT);

  const selectedRestaurant = useMemo(
    () => dataset.restaurants.find((item) => item.id === selectedId) ?? null,
    [dataset.restaurants, selectedId],
  );

  const handleSelectRestaurant = useCallback((id: string | null, origin: SelectionOrigin) => {
    setSelectedId(id);
    setSelectionOrigin(id ? origin : null);
  }, []);

  const handleListSelect = useCallback(
    (id: string) => {
      handleSelectRestaurant(id, 'list');
    },
    [handleSelectRestaurant],
  );

  const handleClosePreview = useCallback(() => {
    setSelectedId(null);
    setSelectionOrigin(null);
  }, []);

  const handleViewportChange = useCallback((nextViewport: MapViewport) => {
    mapViewportRef.current = nextViewport;
  }, []);

  const showMap = viewMode !== 'list';
  const showList = viewMode !== 'map';
  const isMobileSplit = viewMode === 'split' && !isDesktop;
  const showListHeader = !isMobileSplit;
  const showPreviewOnMap = Boolean(
    selectedRestaurant && (viewMode === 'map' || (viewMode === 'split' && isDesktop)),
  );
  const showPreviewInList = Boolean(selectedRestaurant && !showPreviewOnMap);

  return (
    <div
      className="flex h-dvh w-full flex-col overflow-hidden bg-canvas text-ink"
      data-testid="home-page"
      data-view-mode={viewMode}
    >
      {/* Frosted Apple-style Top Bar */}
      <header className="glass-surface pt-safe z-30 shrink-0 border-b border-line-subtle">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-2 px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-brand text-brand-fg shadow-[var(--shadow-xs)]">
              <UtensilsCrossed className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="whitespace-nowrap text-[15px] font-semibold tracking-tight text-ink sm:text-base">
                  中正吃什麼？
                </h1>
                {dataset.isUsingMockDataset && (
                  <Badge
                    variant="warning"
                    className="hidden px-2 py-0.5 text-[10px] sm:inline-flex"
                  >
                    測試原型
                  </Badge>
                )}
              </div>
              <p className="hidden truncate text-[11px] text-ink-muted sm:block">
                CCU Eats・中正大學生活圈美食探索（技術驗證版）
              </p>
            </div>
          </div>

          {/* Segmented View Mode Switcher */}
          <nav
            aria-label="首頁檢視模式切換"
            className="flex shrink-0 items-center rounded-full border border-line-subtle bg-subtle p-0.5"
            data-testid="view-mode-switcher"
          >
            {VIEW_MODES.map(({ id, label, icon: Icon }) => {
              const active = viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setViewMode(id)}
                  aria-pressed={active}
                  data-testid={`mode-btn-${id}`}
                  className={cn(
                    'inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-2 text-xs font-medium transition-all duration-150 sm:px-3.5',
                    active
                      ? 'bg-elevated text-ink shadow-[var(--shadow-xs)]'
                      : 'text-ink-secondary hover:text-ink',
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content Area: Mobile-first flex column, Desktop split row */}
      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/*
          Map Pane: kept mounted across list <-> split <-> map switches so WebGL context,
          center, zoom, and selected state are preserved seamlessly.
          On mobile split mode, freed vertical space from removing the list header bar and
          full-width attribution bar is allocated directly to the map (52.5% height).
        */}
        <section
          aria-label="校園美食地圖區域"
          data-testid="map-pane"
          aria-hidden={!showMap}
          className={cn(
            'relative overflow-hidden transition-none',
            !showMap && 'hidden',
            viewMode === 'split' &&
              'h-[52.5%] w-full shrink-0 border-b border-line-subtle lg:order-2 lg:h-full lg:flex-1 lg:border-b-0',
            viewMode === 'map' && 'h-full w-full flex-1',
          )}
        >
          <CampusMap
            restaurants={dataset.restaurants}
            landmarks={landmarks}
            diningZones={diningZones}
            selectedRestaurantId={selectedId}
            selectionOrigin={selectionOrigin}
            onSelectRestaurant={handleSelectRestaurant}
            theme={theme}
            isVisible={showMap}
            isCompactAttribution={!isDesktop}
            initialViewport={mapViewportRef.current}
            onViewportChange={handleViewportChange}
            onSwitchToListMode={() => setViewMode('list')}
          />

          {/* Floating Quick Preview on Map */}
          {showPreviewOnMap && selectedRestaurant && (
            <div className="pb-safe pointer-events-none absolute right-3 bottom-10 left-3 z-20 mx-auto max-w-md lg:right-auto lg:bottom-8 lg:left-4 lg:mx-0 lg:w-[380px]">
              <div className="pointer-events-auto">
                <QuickPreviewCard restaurant={selectedRestaurant} onClose={handleClosePreview} />
              </div>
            </div>
          )}
        </section>

        {/* Restaurant List Pane */}
        {showList && (
          <section
            aria-label="餐廳清單區域"
            data-testid="list-pane"
            className={cn(
              'relative flex min-h-0 flex-col bg-canvas',
              viewMode === 'split' &&
                'min-h-0 flex-1 lg:order-1 lg:h-full lg:w-[420px] lg:flex-none lg:border-r lg:border-line-subtle',
              viewMode === 'list' && 'h-full w-full flex-1',
            )}
          >
            {/* List Header Summary: shown on Desktop and Fullscreen List; omitted in Mobile Split to maximize map area */}
            {showListHeader && (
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
            )}

            {/* Scrollable List Content */}
            <div
              className={cn(
                'pb-safe min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2.5 sm:px-4 sm:py-3',
                showPreviewInList && 'pb-52',
                viewMode === 'list' && 'mx-auto w-full max-w-6xl',
              )}
            >
              <RestaurantList
                restaurants={dataset.restaurants}
                selectedRestaurantId={selectedId}
                onSelectRestaurant={handleListSelect}
                layout={viewMode === 'list' ? 'grid' : 'column'}
                warnings={dataset.warnings}
              />
            </div>

            {/* Pinned Bottom Quick Preview Sheet for Mobile Split & Fullscreen List Mode */}
            {showPreviewInList && selectedRestaurant && (
              <div className="pb-safe pointer-events-none absolute right-3 bottom-3 left-3 z-20 mx-auto max-w-md">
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
