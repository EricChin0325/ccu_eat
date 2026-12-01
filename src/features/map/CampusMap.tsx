import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { AlertTriangle, Compass, List, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import {
  toDiningZonesGeoJson,
  toLandmarksGeoJson,
  toRestaurantsGeoJson,
} from '@/features/restaurants/data/restaurantRepository';
import type { DiningZone, Landmark, Restaurant } from '@/features/restaurants/data/schema';
import {
  FAILURE_MESSAGES,
  INITIAL_MAP_HEALTH,
  MapErrorTracker,
  detectWebGLSupport,
  type MapHealthState,
} from './mapHealth';
import { ensureRestaurantPillImages } from './markerImages';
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
  diningZones?: readonly DiningZone[];
  selectedRestaurantId: string | null;
  selectionOrigin: SelectionOrigin | null;
  onSelectRestaurant: (id: string | null, origin: SelectionOrigin) => void;
  theme: ResolvedTheme;
  isVisible: boolean;
  isCompactAttribution?: boolean;
  initialViewport?: MapViewport;
  onViewportChange?: (viewport: MapViewport) => void;
  onSwitchToListMode: () => void;
}

const LANDMARKS_SOURCE_ID = 'ccu-landmarks-source';
const DINING_ZONES_SOURCE_ID = 'ccu-dining-zones-source';
const RESTAURANTS_SOURCE_ID = 'ccu-restaurants-source';
export const RESTAURANTS_PILL_LAYER_ID = 'ccu-restaurants-pill';

function syncDatasetAttributes(shell: HTMLDivElement | null, map: maplibregl.Map): MapViewport {
  const center = map.getCenter();
  const zoom = Number(map.getZoom().toFixed(2));
  const nextViewport: MapViewport = {
    center: [Number(center.lng.toFixed(5)), Number(center.lat.toFixed(5))],
    zoom,
  };

  if (shell) {
    shell.dataset.mapCenter = `${nextViewport.center[0]},${nextViewport.center[1]}`;
    shell.dataset.mapZoom = String(nextViewport.zoom);
    const bounds = map.getBounds();
    shell.dataset.mapBounds = `${bounds.getWest().toFixed(5)},${bounds.getSouth().toFixed(5)},${bounds.getEast().toFixed(5)},${bounds.getNorth().toFixed(5)}`;
  }

  return nextViewport;
}

function attachIndependentOverlayLayers(
  map: maplibregl.Map,
  landmarks: readonly Landmark[],
  diningZones: readonly DiningZone[],
  restaurants: readonly Restaurant[],
  selectedRestaurantId: string | null,
  theme: ResolvedTheme,
): void {
  ensureRestaurantPillImages(map, restaurants, theme);

  const landmarkGeoJson = toLandmarksGeoJson(landmarks);
  const diningZoneGeoJson = toDiningZonesGeoJson(diningZones);
  const restaurantGeoJson = toRestaurantsGeoJson(restaurants, selectedRestaurantId);

  if (!map.getSource(LANDMARKS_SOURCE_ID)) {
    map.addSource(LANDMARKS_SOURCE_ID, { type: 'geojson', data: landmarkGeoJson });
  } else {
    (map.getSource(LANDMARKS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
      landmarkGeoJson,
    );
  }

  if (!map.getSource(DINING_ZONES_SOURCE_ID)) {
    map.addSource(DINING_ZONES_SOURCE_ID, { type: 'geojson', data: diningZoneGeoJson });
  } else {
    (map.getSource(DINING_ZONES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
      diningZoneGeoJson,
    );
  }

  if (!map.getSource(RESTAURANTS_SOURCE_ID)) {
    map.addSource(RESTAURANTS_SOURCE_ID, { type: 'geojson', data: restaurantGeoJson });
  } else {
    (map.getSource(RESTAURANTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
      restaurantGeoJson,
    );
  }

  const isDark = theme === 'dark';

  // 1. Campus anchor landmarks (low-contrast reference dots + labels)
  if (!map.getLayer('ccu-landmarks-dot')) {
    map.addLayer({
      id: 'ccu-landmarks-dot',
      type: 'circle',
      source: LANDMARKS_SOURCE_ID,
      paint: {
        'circle-radius': 3.5,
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
        'text-size': 11,
        'text-offset': [0, 1.05],
        'text-anchor': 'top',
        'text-allow-overlap': false,
        'symbol-sort-key': 8,
      },
      paint: {
        'text-color': isDark ? '#B7C4D6' : '#475569',
        'text-halo-color': isDark ? '#11161F' : '#F8FAFC',
        'text-halo-width': 1.6,
      },
    });
  }

  // 2. Uniform dining zone labels (小吃 / 中吃 / 大吃): lower visual weight than price pills, zero polygon fills
  if (!map.getLayer('ccu-dining-zones-label')) {
    map.addLayer({
      id: 'ccu-dining-zones-label',
      type: 'symbol',
      source: DINING_ZONES_SOURCE_ID,
      minzoom: 13.5,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 11.5, 16, 13],
        'text-letter-spacing': 0.14,
        'text-allow-overlap': true,
        'text-ignore-placement': false,
        'symbol-sort-key': 5,
      },
      paint: {
        'text-color': isDark ? 'rgba(203, 213, 225, 0.78)' : 'rgba(71, 85, 105, 0.76)',
        'text-halo-color': isDark ? 'rgba(17, 22, 31, 0.92)' : 'rgba(248, 250, 252, 0.94)',
        'text-halo-width': 2.2,
      },
    });
  }

  // 3. Native WebGL GeoJSON + Symbol Layer restaurant price pills (1 GPU quad per marker, zero DOM lag)
  if (!map.getLayer(RESTAURANTS_PILL_LAYER_ID)) {
    map.addLayer({
      id: RESTAURANTS_PILL_LAYER_ID,
      type: 'symbol',
      source: RESTAURANTS_SOURCE_ID,
      layout: {
        'icon-image': [
          'concat',
          'ccu-pill:',
          theme,
          ':',
          ['case', ['==', ['get', 'isSelected'], true], 'sel', 'def'],
          ':',
          ['get', 'priceLabel'],
        ],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ['case', ['==', ['get', 'isSelected'], true], 100, 20],
      },
    });
  }
}

function collapseCompactAttribution(container: HTMLElement | null): void {
  if (!container) return;
  const details = container.querySelector<HTMLDetailsElement>(
    'details.maplibregl-ctrl-attrib.maplibregl-compact',
  );
  if (details) {
    details.removeAttribute('open');
    details.classList.remove('maplibregl-compact-show');
  }
}

export function CampusMap({
  restaurants,
  landmarks,
  diningZones = [],
  selectedRestaurantId,
  selectionOrigin,
  onSelectRestaurant,
  theme,
  isVisible,
  isCompactAttribution = false,
  initialViewport = CCU_DEFAULT_VIEWPORT,
  onViewportChange,
  onSwitchToListMode,
}: CampusMapProps) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const attribControlRef = useRef<maplibregl.AttributionControl | null>(null);
  const errorTrackerRef = useRef(new MapErrorTracker());
  const basemapLoadedRef = useRef(false);
  const basemapFailedRef = useRef(false);
  const themeRef = useRef<ResolvedTheme>(theme);
  const viewportRef = useRef<MapViewport>(initialViewport);
  const onViewportChangeRef = useRef(onViewportChange);
  const onSelectRef = useRef(onSelectRestaurant);
  const restaurantsRef = useRef(restaurants);
  const landmarksRef = useRef(landmarks);
  const diningZonesRef = useRef(diningZones);
  const selectedIdRef = useRef(selectedRestaurantId);
  const isCompactAttribRef = useRef(isCompactAttribution);

  const [health, setHealth] = useState<MapHealthState>(INITIAL_MAP_HEALTH);
  const [retryToken, setRetryToken] = useState(0);

  themeRef.current = theme;
  onViewportChangeRef.current = onViewportChange;
  onSelectRef.current = onSelectRestaurant;
  restaurantsRef.current = restaurants;
  landmarksRef.current = landmarks;
  diningZonesRef.current = diningZones;
  selectedIdRef.current = selectedRestaurantId;
  isCompactAttribRef.current = isCompactAttribution;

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
    const attribControl = new maplibregl.AttributionControl({
      compact: isCompactAttribRef.current,
      customAttribution: DEFAULT_TILE_SOURCE.attribution,
    });
    attribControlRef.current = attribControl;
    map.addControl(attribControl, 'bottom-right');
    if (isCompactAttribRef.current) {
      collapseCompactAttribution(container);
    }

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
          diningZonesRef.current,
          restaurantsRef.current,
          selectedIdRef.current,
          themeRef.current,
        );
      } catch {
        // Ignore transient style transition errors; next style.load will re-attach
      }
    };

    const handleLoad = () => {
      handleStyleLoad();
      syncDatasetAttributes(shellRef.current, map);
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

    // Update ref & data attributes directly on moveend -> ZERO React re-renders during drag/zoom/inertia
    const handleMoveStart = () => {
      if (shellRef.current) {
        shellRef.current.dataset.mapIdle = 'false';
      }
    };

    const handleMoveEnd = () => {
      const nextViewport = syncDatasetAttributes(shellRef.current, map);
      viewportRef.current = nextViewport;
      onViewportChangeRef.current?.(nextViewport);
    };

    // Native WebGL symbol layer click with touch-friendly ±6px hit-slop & pointer affordance
    const handleMapClick = (event: maplibregl.MapMouseEvent) => {
      if (!map.getLayer(RESTAURANTS_PILL_LAYER_ID)) return;
      const hitPadding = 6;
      const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
        [event.point.x - hitPadding, event.point.y - hitPadding],
        [event.point.x + hitPadding, event.point.y + hitPadding],
      ];
      const features = map.queryRenderedFeatures(bbox, {
        layers: [RESTAURANTS_PILL_LAYER_ID],
      });
      const feature = features[0];
      const id = feature?.properties?.id;
      if (typeof id === 'string' && id.length > 0) {
        onSelectRef.current(id, 'map');
      }
    };

    const handleMouseEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };

    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = '';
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
        syncDatasetAttributes(shellRef.current, map);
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

    const handleIdle = () => {
      if (shellRef.current) {
        shellRef.current.dataset.mapIdle = 'true';
      }
    };

    map.on('style.load', handleStyleLoad);
    map.on('load', handleLoad);
    map.on('idle', handleIdle);
    map.on('movestart', handleMoveStart);
    map.on('moveend', handleMoveEnd);
    map.on('error', handleMapError);
    map.on('sourcedata', handleSourceData);
    map.on('click', handleMapClick);
    map.on('mouseenter', RESTAURANTS_PILL_LAYER_ID, handleMouseEnter);
    map.on('mouseleave', RESTAURANTS_PILL_LAYER_ID, handleMouseLeave);
    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    const resizeObserver = new ResizeObserver(() => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        map.resize();
        syncDatasetAttributes(shellRef.current, map);
      }
    });
    resizeObserver.observe(container);

    return () => {
      window.clearTimeout(styleTimeoutId);
      resizeObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      map.remove();
      mapRef.current = null;
      attribControlRef.current = null;
    };
  }, [retryToken]);

  // Swap attribution compact mode cleanly when crossing mobile/desktop breakpoint
  const appliedCompactAttribRef = useRef<boolean>(isCompactAttribution);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedCompactAttribRef.current === isCompactAttribution) return;
    appliedCompactAttribRef.current = isCompactAttribution;

    if (attribControlRef.current) {
      map.removeControl(attribControlRef.current);
    }
    const nextControl = new maplibregl.AttributionControl({
      compact: isCompactAttribution,
      customAttribution: DEFAULT_TILE_SOURCE.attribution,
    });
    attribControlRef.current = nextControl;
    map.addControl(nextControl, 'bottom-right');
    if (isCompactAttribution) {
      collapseCompactAttribution(containerRef.current);
    }
  }, [isCompactAttribution]);

  // Switch light / dark minimalist style while preserving camera & selected state
  const appliedThemeRef = useRef<ResolvedTheme>(theme);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedThemeRef.current === theme) return;
    appliedThemeRef.current = theme;

    if (shellRef.current) {
      shellRef.current.dataset.mapIdle = 'false';
    }
    const currentCenter = map.getCenter();
    const currentZoom = map.getZoom();
    map.setStyle(buildMinimalMapStyle(theme, DEFAULT_TILE_SOURCE), { diff: false });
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
      syncDatasetAttributes(shellRef.current, map);
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [isVisible]);

  // Update native GeoJSON source when restaurants or selection change (zero DOM churn)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const source = map.getSource(RESTAURANTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      ensureRestaurantPillImages(map, restaurants, themeRef.current);
      source.setData(toRestaurantsGeoJson(restaurants, selectedRestaurantId));
    }

    if (!selectedRestaurantId || !isVisible) return;
    const selected = restaurants.find((item) => item.id === selectedRestaurantId);
    if (!selected) return;

    if (selectionOrigin === 'list') {
      map.easeTo({
        center: [selected.coordinates.lng, selected.coordinates.lat],
        zoom: Math.max(map.getZoom(), 15.6),
        duration: 420,
      });
    }
  }, [restaurants, selectedRestaurantId, selectionOrigin, isVisible]);

  const isUnavailable = health.status === 'unavailable';

  return (
    <div
      ref={shellRef}
      className="relative h-full w-full overflow-hidden bg-subtle"
      data-testid="campus-map-shell"
      data-map-status={health.status}
      data-map-theme={theme}
      data-map-renderer="webgl-symbol-layer"
      data-selected-restaurant-id={selectedRestaurantId ?? ''}
      data-map-center={`${viewportRef.current.center[0]},${viewportRef.current.center[1]}`}
      data-map-zoom={String(viewportRef.current.zoom)}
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
