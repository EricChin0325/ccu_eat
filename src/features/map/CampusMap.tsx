import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { AlertTriangle, Compass, List, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import {
  formatPriceRange,
  toLandmarksGeoJson,
  toRestaurantsGeoJson,
} from '@/features/restaurants/data/restaurantRepository';
import type { Landmark, Restaurant } from '@/features/restaurants/data/schema';
import {
  FAILURE_MESSAGES,
  INITIAL_MAP_HEALTH,
  MapErrorTracker,
  detectWebGLSupport,
  type MapHealthState,
} from './mapHealth';
import { buildMinimalMapStyle } from './styleBuilder';
import { CCU_DEFAULT_VIEWPORT, CCU_MAP_BOUNDS, DEFAULT_TILE_SOURCE } from './tileSource';

export interface MapViewport {
  center: [number, number];
  zoom: number;
}

export type SelectionOrigin = 'map' | 'list';

interface CampusMapProps {
  restaurants: readonly Restaurant[];
  landmarks: readonly Landmark[];
  selectedRestaurantId: string | null;
  selectionOrigin: SelectionOrigin | null;
  onSelectRestaurant: (id: string | null, origin: SelectionOrigin) => void;
  theme: ResolvedTheme;
  isVisible: boolean;
  viewport: MapViewport;
  onViewportChange: (viewport: MapViewport) => void;
  onSwitchToListMode: () => void;
}

const LANDMARKS_SOURCE_ID = 'ccu-landmarks-source';
const RESTAURANTS_SOURCE_ID = 'ccu-restaurants-source';

function attachIndependentOverlayLayers(
  map: maplibregl.Map,
  landmarks: readonly Landmark[],
  restaurants: readonly Restaurant[],
  theme: ResolvedTheme,
): void {
  const landmarkGeoJson = toLandmarksGeoJson(landmarks);
  const restaurantGeoJson = toRestaurantsGeoJson(restaurants);

  if (!map.getSource(LANDMARKS_SOURCE_ID)) {
    map.addSource(LANDMARKS_SOURCE_ID, {
      type: 'geojson',
      data: landmarkGeoJson,
    });
  } else {
    const src = map.getSource(LANDMARKS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    src?.setData(landmarkGeoJson);
  }

  if (!map.getSource(RESTAURANTS_SOURCE_ID)) {
    map.addSource(RESTAURANTS_SOURCE_ID, {
      type: 'geojson',
      data: restaurantGeoJson,
    });
  } else {
    const src = map.getSource(RESTAURANTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    src?.setData(restaurantGeoJson);
  }

  const isDark = theme === 'dark';

  if (!map.getLayer('ccu-landmarks-dot')) {
    map.addLayer({
      id: 'ccu-landmarks-dot',
      type: 'circle',
      source: LANDMARKS_SOURCE_ID,
      paint: {
        'circle-radius': 4,
        'circle-color': isDark ? '#7B8FA8' : '#64748B',
        'circle-stroke-width': 1.5,
        'circle-stroke-color': isDark ? '#11161F' : '#FFFFFF',
      },
    });
  }

  if (!map.getLayer('ccu-landmarks-label')) {
    map.addLayer({
      id: 'ccu-landmarks-label',
      type: 'symbol',
      source: LANDMARKS_SOURCE_ID,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 11.5,
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': isDark ? '#CBD5E1' : '#334155',
        'text-halo-color': isDark ? '#11161F' : '#F8FAFC',
        'text-halo-width': 1.6,
      },
    });
  }
}

export function CampusMap({
  restaurants,
  landmarks,
  selectedRestaurantId,
  selectionOrigin,
  onSelectRestaurant,
  theme,
  isVisible,
  viewport,
  onViewportChange,
  onSwitchToListMode,
}: CampusMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, { marker: maplibregl.Marker; el: HTMLButtonElement }>>(
    new Map(),
  );
  const errorTrackerRef = useRef(new MapErrorTracker());
  const basemapLoadedRef = useRef(false);
  const basemapFailedRef = useRef(false);
  const themeRef = useRef<ResolvedTheme>(theme);
  const viewportRef = useRef<MapViewport>(viewport);
  const onViewportChangeRef = useRef(onViewportChange);
  const onSelectRef = useRef(onSelectRestaurant);
  const restaurantsRef = useRef(restaurants);
  const landmarksRef = useRef(landmarks);

  const [health, setHealth] = useState<MapHealthState>(INITIAL_MAP_HEALTH);
  const [retryToken, setRetryToken] = useState(0);

  themeRef.current = theme;
  viewportRef.current = viewport;
  onViewportChangeRef.current = onViewportChange;
  onSelectRef.current = onSelectRestaurant;
  restaurantsRef.current = restaurants;
  landmarksRef.current = landmarks;

  const handleRetry = useCallback(() => {
    errorTrackerRef.current.reset();
    basemapLoadedRef.current = false;
    basemapFailedRef.current = false;
    setHealth(INITIAL_MAP_HEALTH);
    setRetryToken((prev) => prev + 1);
  }, []);

  const handleRecenterCcu = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      center: CCU_DEFAULT_VIEWPORT.center,
      zoom: CCU_DEFAULT_VIEWPORT.zoom,
      duration: 450,
    });
  }, []);

  // Initialize MapLibre once (or on explicit retry)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    errorTrackerRef.current.reset();
    basemapLoadedRef.current = false;
    basemapFailedRef.current = false;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      basemapFailedRef.current = true;
      setHealth({
        status: 'unavailable',
        reason: 'network_offline',
        message: FAILURE_MESSAGES.network_offline,
        transientTileErrors: 0,
      });
      return;
    }

    if (!detectWebGLSupport()) {
      basemapFailedRef.current = true;
      setHealth({
        status: 'unavailable',
        reason: 'webgl_unsupported',
        message: FAILURE_MESSAGES.webgl_unsupported,
        transientTileErrors: 0,
      });
      return;
    }

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container,
        style: buildMinimalMapStyle(themeRef.current, DEFAULT_TILE_SOURCE),
        center: viewportRef.current.center,
        zoom: viewportRef.current.zoom,
        minZoom: 12.5,
        maxZoom: 18.5,
        maxBounds: CCU_MAP_BOUNDS,
        attributionControl: false,
        localIdeographFontFamily: "'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', sans-serif",
      });
    } catch {
      basemapFailedRef.current = true;
      setHealth({
        status: 'unavailable',
        reason: 'init_failed',
        message: FAILURE_MESSAGES.init_failed,
        transientTileErrors: 0,
      });
      return;
    }

    mapRef.current = map;

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(
      new maplibregl.AttributionControl({
        compact: false,
        customAttribution: DEFAULT_TILE_SOURCE.attribution,
      }),
      'bottom-right',
    );

    const styleTimeoutId = window.setTimeout(() => {
      if (!basemapLoadedRef.current) {
        basemapFailedRef.current = true;
        setHealth({
          status: 'unavailable',
          reason: 'style_load_failed',
          message: FAILURE_MESSAGES.style_load_failed,
          transientTileErrors: 0,
        });
      }
    }, 12_000);

    const handleStyleLoad = () => {
      try {
        attachIndependentOverlayLayers(
          map,
          landmarksRef.current,
          restaurantsRef.current,
          themeRef.current,
        );
      } catch {
        // Ignore transient style transition errors; next style.load will re-attach
      }
    };

    const handleLoad = () => {
      handleStyleLoad();
      if (
        !basemapFailedRef.current &&
        map.getSource('openmaptiles') &&
        map.isSourceLoaded('openmaptiles')
      ) {
        basemapLoadedRef.current = true;
        window.clearTimeout(styleTimeoutId);
        setHealth({
          status: 'ready',
          reason: null,
          message: null,
          transientTileErrors: 0,
        });
      }
    };

    const handleMoveEnd = () => {
      const center = map.getCenter();
      const nextViewport: MapViewport = {
        center: [Number(center.lng.toFixed(5)), Number(center.lat.toFixed(5))],
        zoom: Number(map.getZoom().toFixed(2)),
      };
      viewportRef.current = nextViewport;
      onViewportChangeRef.current(nextViewport);
    };

    const handleMapError = (event: maplibregl.ErrorEvent & { sourceId?: string }) => {
      const nextHealth = errorTrackerRef.current.recordMapError(event.error, {
        isStyleLoaded: basemapLoadedRef.current,
        isOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
        sourceId: event.sourceId,
      });
      if (nextHealth.status === 'unavailable') {
        basemapFailedRef.current = true;
        window.clearTimeout(styleTimeoutId);
      }
      setHealth(nextHealth);
    };

    const handleSourceData = (event: maplibregl.MapSourceDataEvent) => {
      if (
        event.sourceId === 'openmaptiles' &&
        event.isSourceLoaded &&
        !basemapFailedRef.current &&
        event.sourceDataType !== 'metadata'
      ) {
        basemapLoadedRef.current = true;
        window.clearTimeout(styleTimeoutId);
        setHealth((prev) =>
          prev.status === 'loading' || prev.status === 'degraded'
            ? { status: 'ready', reason: null, message: null, transientTileErrors: 0 }
            : prev,
        );
      }
    };

    const canvas = map.getCanvas();
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      setHealth({
        status: 'unavailable',
        reason: 'webgl_context_lost',
        message: FAILURE_MESSAGES.webgl_context_lost,
        transientTileErrors: 0,
      });
    };

    const handleContextRestored = () => {
      errorTrackerRef.current.reset();
      setHealth({
        status: 'ready',
        reason: null,
        message: null,
        transientTileErrors: 0,
      });
      map.resize();
    };

    const handleOffline = () => {
      setHealth({
        status: 'unavailable',
        reason: 'network_offline',
        message: FAILURE_MESSAGES.network_offline,
        transientTileErrors: 0,
      });
    };

    const handleOnline = () => {
      setHealth((prev) => (prev.reason === 'network_offline' ? INITIAL_MAP_HEALTH : prev));
    };

    map.on('style.load', handleStyleLoad);
    map.on('load', handleLoad);
    map.on('moveend', handleMoveEnd);
    map.on('error', handleMapError);
    map.on('sourcedata', handleSourceData);
    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    const resizeObserver = new ResizeObserver(() => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        map.resize();
      }
    });
    resizeObserver.observe(container);

    const markersMap = markersRef.current;

    return () => {
      window.clearTimeout(styleTimeoutId);
      resizeObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      markersMap.forEach(({ marker }) => marker.remove());
      markersMap.clear();
      map.remove();
      mapRef.current = null;
    };
  }, [retryToken]);

  // Switch light / dark minimalist style while preserving camera & selected state
  const appliedThemeRef = useRef<ResolvedTheme>(theme);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedThemeRef.current === theme) return;
    appliedThemeRef.current = theme;

    const currentCenter = map.getCenter();
    const currentZoom = map.getZoom();
    map.setStyle(buildMinimalMapStyle(theme, DEFAULT_TILE_SOURCE));
    map.jumpTo({ center: currentCenter, zoom: currentZoom });
  }, [theme]);

  // Handle map hidden -> re-shown (e.g. list -> split / map) without blank canvas or camera reset
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isVisible) return;

    map.resize();
    const rafId = window.requestAnimationFrame(() => {
      map.resize();
      map.jumpTo({
        center: viewportRef.current.center,
        zoom: viewportRef.current.zoom,
      });
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [isVisible]);

  // Render independent interactive restaurant pill markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const markersMap = markersRef.current;
    markersMap.forEach(({ marker }) => marker.remove());
    markersMap.clear();

    restaurants.forEach((restaurant) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ccu-marker-btn';
      btn.dataset.testid = `map-marker-${restaurant.id}`;
      btn.dataset.restaurantId = restaurant.id;
      btn.dataset.selected = restaurant.id === selectedRestaurantId ? 'true' : 'false';
      btn.setAttribute('aria-label', `選擇餐廳 ${restaurant.name}`);
      btn.setAttribute('aria-pressed', restaurant.id === selectedRestaurantId ? 'true' : 'false');

      const dot = document.createElement('span');
      dot.className = 'ccu-marker-dot';
      dot.setAttribute('aria-hidden', 'true');

      const label = document.createElement('span');
      label.textContent = formatPriceRange(restaurant.typicalMealPrice);

      btn.append(dot, label);

      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        onSelectRef.current(restaurant.id, 'map');
      });

      const marker = new maplibregl.Marker({ element: btn, anchor: 'center' })
        .setLngLat([restaurant.coordinates.lng, restaurant.coordinates.lat])
        .addTo(map);

      markersMap.set(restaurant.id, { marker, el: btn });
    });

    return () => {
      markersMap.forEach(({ marker }) => marker.remove());
      markersMap.clear();
    };
    // Marker selection styling is updated in the dedicated effect below to avoid re-mounting markers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurants, retryToken]);

  // Sync selected marker styling & smoothly pan map when selected from the list
  useEffect(() => {
    const map = mapRef.current;
    markersRef.current.forEach(({ el }, id) => {
      const isSelected = id === selectedRestaurantId;
      el.dataset.selected = isSelected ? 'true' : 'false';
      el.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      el.style.zIndex = isSelected ? '20' : '1';
    });

    if (!map || !selectedRestaurantId || !isVisible) return;
    const selected = restaurants.find((item) => item.id === selectedRestaurantId);
    if (!selected) return;

    if (selectionOrigin === 'list') {
      map.easeTo({
        center: [selected.coordinates.lng, selected.coordinates.lat],
        zoom: Math.max(map.getZoom(), 15.6),
        duration: 420,
      });
    }
  }, [selectedRestaurantId, selectionOrigin, restaurants, isVisible]);

  const isUnavailable = health.status === 'unavailable';

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-subtle"
      data-testid="campus-map-shell"
      data-map-status={health.status}
      data-map-theme={theme}
      data-map-center={`${viewport.center[0]},${viewport.center[1]}`}
      data-map-zoom={String(viewport.zoom)}
    >
      <div
        ref={containerRef}
        className="h-full w-full"
        role="region"
        aria-label="國立中正大學周邊餐廳地圖"
      />

      {/* Recenter Campus Quick Control */}
      {!isUnavailable && (
        <div className="pointer-events-auto absolute top-3 left-3 z-10 flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleRecenterCcu}
            className="glass-surface border-line-subtle text-xs shadow-[var(--shadow-sm)]"
            aria-label="回到中正大學預設視角"
            data-testid="map-recenter-btn"
          >
            <Compass className="h-3.5 w-3.5 text-brand" />
            <span>中正大學</span>
          </Button>
        </div>
      )}

      {/* Non-blocking transient tile warning (does NOT kick user out of map) */}
      {health.status === 'degraded' && health.message && (
        <div
          role="status"
          data-testid="map-degraded-banner"
          className="glass-surface pointer-events-auto absolute top-14 left-3 z-20 max-w-xs rounded-[var(--radius-md)] border border-line px-3 py-2 text-xs text-ink shadow-[var(--shadow-sm)]"
        >
          <span className="font-medium text-warning">{health.message}</span>
        </div>
      )}

      {/* Fatal Map Unavailable Fallback Overlay */}
      {isUnavailable && (
        <div
          role="alert"
          data-testid="map-fallback-overlay"
          className="absolute inset-0 z-30 flex items-center justify-center bg-canvas/95 p-4"
        >
          <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-[var(--radius-xl)] border border-line bg-elevated p-5 text-center shadow-[var(--shadow-md)]">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-warning-bg text-warning">
              {health.reason === 'network_offline' ? (
                <WifiOff className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-ink">地圖暫時無法顯示</h2>
              <p className="text-xs leading-relaxed text-ink-secondary">
                {health.message ?? FAILURE_MESSAGES.init_failed}
              </p>
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              <Button variant="primary" size="sm" onClick={handleRetry} data-testid="map-retry-btn">
                <RefreshCw className="h-3.5 w-3.5" />
                <span>重試載入地圖</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={onSwitchToListMode}
                data-testid="map-fallback-list-btn"
              >
                <List className="h-3.5 w-3.5" />
                <span>切換全螢幕清單</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
