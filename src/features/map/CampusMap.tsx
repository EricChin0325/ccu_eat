import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { AlertTriangle, List, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import {
  toDiningZonesGeoJson,
  toLandmarksGeoJson,
  toRestaurantsGeoJson,
} from '@/features/restaurants/data/restaurantRepository';
import type {
  CampusZone,
  DiningZone,
  Landmark,
  Restaurant,
} from '@/features/restaurants/data/schema';
import { CampusZoneNavigator } from './CampusZoneNavigator';
import {
  FAILURE_MESSAGES,
  INITIAL_MAP_HEALTH,
  MapErrorTracker,
  detectWebGLSupport,
  type MapHealthState,
} from './mapHealth';
import { ensureSharedPinSprites, registerMissingPinSprite } from './markerImages';
import { MARKER_ZOOM_THRESHOLDS, buildPinSpriteId, getMarkerDisplayTier } from './markerRules';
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
  /** Shows MapLibre top-right +/- zoom controls on desktop while omitting them on mobile (pinch/gesture zoom). */
  showZoomControls?: boolean;
  bottomInsetPx?: number;
  initialViewport?: MapViewport;
  onViewportChange?: (viewport: MapViewport) => void;
  initialActiveZoneId?: CampusZone | null;
  onActiveZoneChange?: (zoneId: CampusZone | null) => void;
  onSwitchToListMode: () => void;
}

const LANDMARKS_SOURCE_ID = 'ccu-landmarks-source';
const DINING_ZONES_SOURCE_ID = 'ccu-dining-zones-source';
const RESTAURANTS_SOURCE_ID = 'ccu-restaurants-source';

export const RESTAURANTS_PIN_LAYER_ID = 'ccu-restaurants-pin-base';
export const RESTAURANTS_COMPACT_LABEL_LAYER_ID = 'ccu-restaurants-label-compact';
export const RESTAURANTS_DETAILED_LABEL_LAYER_ID = 'ccu-restaurants-label-detailed';
export const RESTAURANTS_SELECTED_PIN_LAYER_ID = 'ccu-restaurants-selected-pin';
export const RESTAURANTS_SELECTED_LABEL_LAYER_ID = 'ccu-restaurants-selected-label';

const INTERACTIVE_RESTAURANT_LAYERS = [
  RESTAURANTS_SELECTED_PIN_LAYER_ID,
  RESTAURANTS_SELECTED_LABEL_LAYER_ID,
  RESTAURANTS_PIN_LAYER_ID,
  RESTAURANTS_DETAILED_LABEL_LAYER_ID,
  RESTAURANTS_COMPACT_LABEL_LAYER_ID,
] as const;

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
    shell.dataset.markerTier = getMarkerDisplayTier(zoom);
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
  ensureSharedPinSprites(map, theme);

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
  const labelPrimaryColor = isDark ? '#FF9A90' : '#B83329';
  const labelSelectedColor = isDark ? '#FFD1CC' : '#9E1F17';
  const labelPriceColor = isDark ? '#C5CEDB' : '#475569';
  const labelHaloColor = isDark ? 'rgba(13, 17, 23, 0.94)' : 'rgba(255, 255, 255, 0.96)';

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

  // 2. Uniform dining zone labels (小吃 / 中吃 / 大吃): lower visual weight than restaurant markers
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

  // 3a. Base Location Pin Layer (ALL unselected restaurants):
  // Bottom-anchored teardrop pin locks its pointed tip strictly onto exact [lng, lat] across all zooms.
  if (!map.getLayer(RESTAURANTS_PIN_LAYER_ID)) {
    map.addLayer({
      id: RESTAURANTS_PIN_LAYER_ID,
      type: 'symbol',
      source: RESTAURANTS_SOURCE_ID,
      filter: ['!=', ['get', 'isSelected'], true],
      layout: {
        'icon-image': buildPinSpriteId(theme, false),
        'icon-anchor': 'bottom',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 12.5, 0.74, 14.6, 0.92, 15.6, 1.0],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': 10,
      },
    });
  }

  // 3b. Tier 2 Medium Zoom (`14.6 <= zoom < 15.4`): Right-side single-line restaurant name beside pin
  // Native WebGL collision hides overlapping text while keeping every teardrop pin cleanly visible.
  if (!map.getLayer(RESTAURANTS_COMPACT_LABEL_LAYER_ID)) {
    map.addLayer({
      id: RESTAURANTS_COMPACT_LABEL_LAYER_ID,
      type: 'symbol',
      source: RESTAURANTS_SOURCE_ID,
      minzoom: MARKER_ZOOM_THRESHOLDS.COMPACT_NAME_MIN_ZOOM,
      maxzoom: MARKER_ZOOM_THRESHOLDS.DETAILED_MIN_ZOOM,
      filter: ['!=', ['get', 'isSelected'], true],
      layout: {
        'text-field': ['get', 'shortName'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12.5,
        'text-anchor': 'left',
        'text-justify': 'left',
        'text-offset': [1.26, -1.72],
        'text-allow-overlap': false,
        'text-padding': 3,
        'symbol-sort-key': 20,
      },
      paint: {
        'text-color': labelPrimaryColor,
        'text-halo-color': labelHaloColor,
        'text-halo-width': 2.2,
        'text-halo-blur': 0.3,
      },
    });
  }

  // 3c. Tier 3 Zoomed In (`zoom >= 15.4`): Right-side restaurant name + optional smaller price line
  // When price is unknown (`hasPrice === false`), omit 2nd line completely (zero "價位待查" clutter).
  if (!map.getLayer(RESTAURANTS_DETAILED_LABEL_LAYER_ID)) {
    map.addLayer({
      id: RESTAURANTS_DETAILED_LABEL_LAYER_ID,
      type: 'symbol',
      source: RESTAURANTS_SOURCE_ID,
      minzoom: MARKER_ZOOM_THRESHOLDS.DETAILED_MIN_ZOOM,
      filter: ['!=', ['get', 'isSelected'], true],
      layout: {
        'text-field': [
          'format',
          ['get', 'displayName'],
          { 'font-scale': 1.0, 'text-color': labelPrimaryColor },
          ['case', ['get', 'hasPrice'], ['concat', '\n', ['get', 'priceLabel']], ''],
          { 'font-scale': 0.84, 'text-color': labelPriceColor },
        ],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12.5,
        'text-line-height': 1.22,
        'text-anchor': 'left',
        'text-justify': 'left',
        'text-offset': [1.26, -1.72],
        'text-allow-overlap': false,
        'text-padding': 4,
        'symbol-sort-key': 30,
      },
      paint: {
        'text-color': labelPrimaryColor,
        'text-halo-color': labelHaloColor,
        'text-halo-width': 2.2,
        'text-halo-blur': 0.3,
      },
    });
  }

  // 3d. Active Selected Restaurant Pin: Enlarged highlighted teardrop still strictly bottom-anchored on [lng, lat]
  if (!map.getLayer(RESTAURANTS_SELECTED_PIN_LAYER_ID)) {
    map.addLayer({
      id: RESTAURANTS_SELECTED_PIN_LAYER_ID,
      type: 'symbol',
      source: RESTAURANTS_SOURCE_ID,
      filter: ['==', ['get', 'isSelected'], true],
      layout: {
        'icon-image': buildPinSpriteId(theme, true),
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': 100,
      },
    });
  }

  // 3e. Active Selected Restaurant Right-Side Label: Always readable beside selected pin without covering pin tip
  if (!map.getLayer(RESTAURANTS_SELECTED_LABEL_LAYER_ID)) {
    map.addLayer({
      id: RESTAURANTS_SELECTED_LABEL_LAYER_ID,
      type: 'symbol',
      source: RESTAURANTS_SOURCE_ID,
      filter: ['==', ['get', 'isSelected'], true],
      layout: {
        'text-field': [
          'format',
          ['get', 'displayName'],
          { 'font-scale': 1.0, 'text-color': labelSelectedColor },
          ['case', ['get', 'hasPrice'], ['concat', '\n', ['get', 'priceLabel']], ''],
          { 'font-scale': 0.84, 'text-color': labelPriceColor },
        ],
        'text-font': ['Noto Sans Bold'],
        'text-size': 13,
        'text-line-height': 1.22,
        'text-anchor': 'left',
        'text-justify': 'left',
        'text-offset': [1.56, -2.22],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'symbol-sort-key': 100,
      },
      paint: {
        'text-color': labelSelectedColor,
        'text-halo-color': labelHaloColor,
        'text-halo-width': 2.5,
        'text-halo-blur': 0.3,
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
  showZoomControls = true,
  bottomInsetPx = 0,
  initialViewport = CCU_DEFAULT_VIEWPORT,
  onViewportChange,
  initialActiveZoneId = null,
  onActiveZoneChange,
  onSwitchToListMode,
}: CampusMapProps) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const navControlRef = useRef<maplibregl.NavigationControl | null>(null);
  const attribControlRef = useRef<maplibregl.AttributionControl | null>(null);
  const errorTrackerRef = useRef(new MapErrorTracker());
  const basemapLoadedRef = useRef(false);
  const basemapFailedRef = useRef(false);
  const themeRef = useRef<ResolvedTheme>(theme);
  const viewportRef = useRef<MapViewport>(initialViewport);
  const bottomInsetRef = useRef<number>(bottomInsetPx);
  const onViewportChangeRef = useRef(onViewportChange);
  const onActiveZoneChangeRef = useRef(onActiveZoneChange);
  const onSelectRef = useRef(onSelectRestaurant);
  const restaurantsRef = useRef(restaurants);
  const landmarksRef = useRef(landmarks);
  const diningZonesRef = useRef(diningZones);
  const selectedIdRef = useRef(selectedRestaurantId);
  const isCompactAttribRef = useRef(isCompactAttribution);
  const showZoomControlsRef = useRef(showZoomControls);

  const [health, setHealth] = useState<MapHealthState>(INITIAL_MAP_HEALTH);
  const [retryToken, setRetryToken] = useState(0);
  const [zoneMenuOpen, setZoneMenuOpen] = useState(false);
  const [activeZoneId, setActiveZoneId] = useState<CampusZone | null>(initialActiveZoneId);

  themeRef.current = theme;
  bottomInsetRef.current = bottomInsetPx;
  onViewportChangeRef.current = onViewportChange;
  onActiveZoneChangeRef.current = onActiveZoneChange;
  onSelectRef.current = onSelectRestaurant;
  restaurantsRef.current = restaurants;
  landmarksRef.current = landmarks;
  diningZonesRef.current = diningZones;
  selectedIdRef.current = selectedRestaurantId;
  isCompactAttribRef.current = isCompactAttribution;
  showZoomControlsRef.current = showZoomControls;

  const handleRetry = useCallback(() => {
    errorTrackerRef.current.reset();
    basemapLoadedRef.current = false;
    basemapFailedRef.current = false;
    setHealth(INITIAL_MAP_HEALTH);
    setRetryToken((prev) => prev + 1);
  }, []);

  const handleRecenterCcu = useCallback(() => {
    const map = mapRef.current;
    setActiveZoneId(null);
    onActiveZoneChangeRef.current?.(null);
    setZoneMenuOpen(false);
    if (!map) return;
    map.easeTo({
      center: CCU_DEFAULT_VIEWPORT.center,
      zoom: CCU_DEFAULT_VIEWPORT.zoom,
      padding: { top: 0, right: 0, left: 0, bottom: bottomInsetRef.current },
      duration: 500,
    });
  }, []);

  const handleSelectDiningZone = useCallback((zone: DiningZone) => {
    const map = mapRef.current;
    setActiveZoneId(zone.zoneId);
    onActiveZoneChangeRef.current?.(zone.zoneId);
    setZoneMenuOpen(false);
    // Consistent behavior on explicit zone jump: clear unrelated restaurant selection so the zone view is unobstructed
    if (selectedIdRef.current) {
      onSelectRef.current(null, 'map');
    }
    if (!map) return;

    const targetZoom = isCompactAttribRef.current ? Math.max(15.5, zone.zoom - 0.15) : zone.zoom;
    map.flyTo({
      center: [zone.center.lng, zone.center.lat],
      zoom: targetZoom,
      padding: { top: 0, right: 0, left: 0, bottom: bottomInsetRef.current },
      duration: 700,
      essential: true,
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

    if (bottomInsetRef.current > 0) {
      map.setPadding({ top: 0, right: 0, left: 0, bottom: bottomInsetRef.current });
    }

    if (showZoomControlsRef.current) {
      const navControl = new maplibregl.NavigationControl({ showCompass: false });
      navControlRef.current = navControl;
      map.addControl(navControl, 'top-right');
    } else {
      navControlRef.current = null;
    }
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
        lastGeoJsonKeyRef.current = `${selectedIdRef.current ?? ''}::${restaurantsRef.current.map((r) => r.id).join(',')}`;
      } catch {
        lastGeoJsonKeyRef.current = null;
        // Ignore transient style transition errors; next style.load will re-attach
      }
    };

    // Fallback pin sprite registration (only 4 shared teardrop sprites exist across all restaurants)
    const handleStyleImageMissing = (event: maplibregl.MapStyleImageMissingEvent) => {
      registerMissingPinSprite(map, event.id);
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

    const handleDragStart = () => {
      setZoneMenuOpen(false);
    };

    const handleMoveEnd = () => {
      const nextViewport = syncDatasetAttributes(shellRef.current, map);
      viewportRef.current = nextViewport;
      onViewportChangeRef.current?.(nextViewport);
    };

    // Native WebGL multi-tier hit-test with touch-friendly ±6px hit-slop
    const handleMapClick = (event: maplibregl.MapMouseEvent) => {
      setZoneMenuOpen(false);
      const activeLayers = INTERACTIVE_RESTAURANT_LAYERS.filter((layerId) =>
        Boolean(map.getLayer(layerId)),
      );
      if (activeLayers.length === 0) return;

      const hitPadding = 6;
      const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
        [event.point.x - hitPadding, event.point.y - hitPadding],
        [event.point.x + hitPadding, event.point.y + hitPadding],
      ];
      const features = map.queryRenderedFeatures(bbox, {
        layers: activeLayers,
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
    map.on('styleimagemissing', handleStyleImageMissing);
    map.on('load', handleLoad);
    map.on('idle', handleIdle);
    map.on('movestart', handleMoveStart);
    map.on('dragstart', handleDragStart);
    map.on('moveend', handleMoveEnd);
    map.on('error', handleMapError);
    map.on('sourcedata', handleSourceData);
    map.on('click', handleMapClick);
    for (const layerId of INTERACTIVE_RESTAURANT_LAYERS) {
      map.on('mouseenter', layerId, handleMouseEnter);
      map.on('mouseleave', layerId, handleMouseLeave);
    }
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
      navControlRef.current = null;
      attribControlRef.current = null;
      lastGeoJsonKeyRef.current = null;
    };
  }, [retryToken]);

  // Dynamically add/remove top-right +/- zoom controls when crossing mobile (<1024px) <-> desktop (>=1024px)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (showZoomControls) {
      if (!navControlRef.current) {
        const navControl = new maplibregl.NavigationControl({ showCompass: false });
        navControlRef.current = navControl;
        map.addControl(navControl, 'top-right');
      }
    } else if (navControlRef.current) {
      map.removeControl(navControlRef.current);
      navControlRef.current = null;
    }
  }, [showZoomControls]);

  // Keep MapLibre camera padding aligned with mobile bottom sheet visible height without unmounting or flickering
  const appliedBottomInsetRef = useRef<number>(bottomInsetPx);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedBottomInsetRef.current === bottomInsetPx) return;
    appliedBottomInsetRef.current = bottomInsetPx;
    map.easeTo({
      padding: { top: 0, right: 0, left: 0, bottom: bottomInsetPx },
      duration: 240,
    });
  }, [bottomInsetPx]);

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
    lastGeoJsonKeyRef.current = null;
    map.jumpTo({
      center: currentCenter,
      zoom: currentZoom,
      padding: { top: 0, right: 0, left: 0, bottom: bottomInsetRef.current },
    });
  }, [theme]);

  // Handle map hidden -> re-shown cleanly (Desktop list -> split/map) without blank canvas or camera reset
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

  // 1. Update native GeoJSON source ONLY when matched restaurant IDs or selection actually change
  // (eliminates redundant WebGL worker traffic during rapid budget slider drags when matched set is unchanged)
  const lastGeoJsonKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const nextKey = `${selectedRestaurantId ?? ''}::${restaurants.map((r) => r.id).join(',')}`;
    if (lastGeoJsonKeyRef.current === nextKey) return;

    const source = map.getSource(RESTAURANTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      lastGeoJsonKeyRef.current = nextKey;
      source.setData(toRestaurantsGeoJson(restaurants, selectedRestaurantId));
    }
  }, [restaurants, selectedRestaurantId]);

  // 2. Ease camera ONLY when user actively selects a restaurant from the list — never re-pan during search/filter/sort!
  const lastEasedSelectionKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedRestaurantId || !isVisible) {
      if (!selectedRestaurantId) {
        lastEasedSelectionKeyRef.current = null;
      }
      return;
    }
    if (selectionOrigin !== 'list') {
      lastEasedSelectionKeyRef.current = `${selectedRestaurantId}:${selectionOrigin ?? 'none'}`;
      return;
    }

    const selectionKey = `${selectedRestaurantId}:list`;
    if (lastEasedSelectionKeyRef.current === selectionKey) return;

    const selected = restaurantsRef.current.find((item) => item.id === selectedRestaurantId);
    if (!selected) return;

    lastEasedSelectionKeyRef.current = selectionKey;
    map.easeTo({
      center: [selected.coordinates.lng, selected.coordinates.lat],
      zoom: Math.max(map.getZoom(), 15.8),
      padding: { top: 0, right: 0, left: 0, bottom: bottomInsetRef.current },
      duration: 420,
    });
  }, [selectedRestaurantId, selectionOrigin, isVisible]);

  const isUnavailable = health.status === 'unavailable';

  return (
    <div
      ref={shellRef}
      style={{ '--map-bottom-inset': `${bottomInsetPx}px` } as React.CSSProperties}
      className="relative h-full w-full overflow-hidden bg-subtle"
      data-testid="campus-map-shell"
      data-map-status={health.status}
      data-map-theme={theme}
      data-map-renderer="webgl-symbol-layer"
      data-marker-tier={getMarkerDisplayTier(viewportRef.current.zoom)}
      data-selected-restaurant-id={selectedRestaurantId ?? ''}
      data-rendered-restaurant-count={String(restaurants.length)}
      data-map-center={`${viewportRef.current.center[0]},${viewportRef.current.center[1]}`}
      data-map-zoom={String(viewportRef.current.zoom)}
    >
      <div
        ref={containerRef}
        className="h-full w-full"
        role="region"
        aria-label="國立中正大學周邊餐廳地圖"
      />

      {/* Top-left Campus Recenter + Dining Zone Dropdown Navigator */}
      {!isUnavailable && (
        <div className="pointer-events-none absolute top-3 left-3 z-10">
          <CampusZoneNavigator
            diningZones={diningZones}
            activeZoneId={activeZoneId}
            isOpen={zoneMenuOpen}
            onToggleOpen={() => setZoneMenuOpen((prev) => !prev)}
            onClose={() => setZoneMenuOpen(false)}
            onRecenterCampus={handleRecenterCcu}
            onSelectZone={handleSelectDiningZone}
          />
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
          style={{ bottom: `${bottomInsetPx}px` }}
          className="absolute inset-x-0 top-0 z-30 flex items-center justify-center bg-canvas/95 p-4"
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

export default CampusMap;
