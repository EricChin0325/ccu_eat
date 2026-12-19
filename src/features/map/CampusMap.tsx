import { drawGroups, GROUP_LAYER, type PinGroup } from './groupLayer';
import { pinGroups } from './pinGroups';
import { PinChooser } from './PinChooser';
import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { AlertTriangle, Crosshair, List, MapPin, RefreshCw, WifiOff, X } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import { cn } from '@/shared/lib/cn';
import {
  toDiningZonesGeoJson,
  toLandmarksGeoJson,
  toRestaurantsGeoJson,
} from '@/features/restaurants/data/restaurantRepository';
import type {
  CampusZone,
  Coordinates,
  DiningZone,
  Landmark,
  Restaurant,
} from '@/features/restaurants/data/schema';
import type {
  GpsLocationStatus,
  OriginState,
  ScooterParkingId,
  TravelMode,
} from '@/features/routing/types';
import {
  haversineDistanceMeters,
  isNearCampusBoundary,
  loadCampusRoutingOverlay,
} from '@/features/routing/campusOverlay';
import { CampusZoneNavigator } from './CampusZoneNavigator';
import { OriginControlButton } from './OriginControlButton';
import { TravelModeSelector } from './TravelModeSelector';
import { computeRestaurantFocusCamera, cubicEaseOut } from './focusCamera';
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
  /** Shows MapLibre bottom-right +/- zoom controls on desktop while omitting them on mobile (pinch/gesture zoom). */
  showZoomControls?: boolean;
  bottomInsetPx?: number;
  initialViewport?: MapViewport;
  onViewportChange?: (viewport: MapViewport) => void;
  initialActiveZoneId?: CampusZone | null;
  onActiveZoneChange?: (zoneId: CampusZone | null) => void;
  onSwitchToListMode: () => void;
  // Task 004 props
  origin: OriginState;
  travelMode: TravelMode;
  scooterParkingId: ScooterParkingId;
  gpsStatus: GpsLocationStatus;
  gpsMessage: string | null;
  isPickingMapOrigin: boolean;
  isOutOfServiceArea: boolean;
  outOfAreaDismissed: boolean;
  onSelectTravelMode: (mode: TravelMode) => void;
  onSelectScooterParking: (parkingId: ScooterParkingId) => void;
  onRequestGps: () => void;
  onSelectLandmarkOrigin: (landmark: Landmark) => void;
  onSetMapPickOriginMode: (active: boolean) => void;
  onPickMapOriginCoordinates: (coords: Coordinates) => void;
  onConfirmSwitchToGateOrigin: () => void;
  onDismissOutOfArea: () => void;
  onDismissGpsMessage: () => void;
  // Task 005 props
  favoriteIds?: readonly string[];
}

const LANDMARKS_SOURCE_ID = 'ccu-landmarks-source';
const DINING_ZONES_SOURCE_ID = 'ccu-dining-zones-source';
const RESTAURANTS_SOURCE_ID = 'ccu-restaurants-source';
const ORIGIN_SOURCE_ID = 'ccu-origin-source';

export const RESTAURANTS_PIN_LAYER_ID = 'ccu-restaurants-pin-base';
export const RESTAURANTS_COMPACT_LABEL_LAYER_ID = 'ccu-restaurants-label-compact';
export const RESTAURANTS_DETAILED_LABEL_LAYER_ID = 'ccu-restaurants-label-detailed';
export const RESTAURANTS_SELECTED_PIN_LAYER_ID = 'ccu-restaurants-selected-pin';
export const RESTAURANTS_SELECTED_LABEL_LAYER_ID = 'ccu-restaurants-selected-label';

const INTERACTIVE_RESTAURANT_LAYERS = [
  GROUP_LAYER,
  RESTAURANTS_SELECTED_PIN_LAYER_ID,
  RESTAURANTS_SELECTED_LABEL_LAYER_ID,
  RESTAURANTS_PIN_LAYER_ID,
  RESTAURANTS_DETAILED_LABEL_LAYER_ID,
  RESTAURANTS_COMPACT_LABEL_LAYER_ID,
] as const;

function buildRestaurantGeoJsonKey(
  restaurants: readonly Restaurant[],
  selectedRestaurantId: string | null,
  favoriteIds: readonly string[],
): string {
  const favKey = favoriteIds.length > 0 ? [...favoriteIds].sort().join(',') : '';
  return `${selectedRestaurantId ?? ''}::${favKey}::${restaurants.map((r) => r.id).join(',')}`;
}

function toOriginGeoJson(origin: OriginState) {
  const accuracyMeters = origin.kind === 'gps' ? origin.accuracyMeters : 0;
  return {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [origin.coordinates.lng, origin.coordinates.lat] as [number, number],
        },
        properties: {
          kind: origin.kind,
          label:
            origin.kind === 'gps'
              ? '目前位置'
              : origin.kind === 'manual_map'
                ? '自訂起點'
                : '出發地標',
          accuracyMeters,
        },
      },
    ],
  };
}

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
  favoriteIds: readonly string[],
  origin: OriginState,
  theme: ResolvedTheme,
): void {
  ensureSharedPinSprites(map, theme);

  const landmarkGeoJson = toLandmarksGeoJson(landmarks);
  const diningZoneGeoJson = toDiningZonesGeoJson(diningZones);
  const restaurantGeoJson = toRestaurantsGeoJson(restaurants, selectedRestaurantId, favoriteIds);
  const originGeoJson = toOriginGeoJson(origin);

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

  if (!map.getSource(ORIGIN_SOURCE_ID)) {
    map.addSource(ORIGIN_SOURCE_ID, { type: 'geojson', data: originGeoJson });
  } else {
    (map.getSource(ORIGIN_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
      originGeoJson,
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

  // 3.0. Subtle Favorite Halo Ring (renders purely in WebGL beneath favorited restaurant pins)
  if (!map.getLayer('ccu-restaurants-favorite-ring')) {
    map.addLayer({
      id: 'ccu-restaurants-favorite-ring',
      type: 'circle',
      source: RESTAURANTS_SOURCE_ID,
      filter: ['==', ['get', 'isFavorite'], true],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12.5, 6, 15.6, 8],
        'circle-color': isDark ? 'rgba(255, 107, 94, 0.24)' : 'rgba(223, 71, 61, 0.2)',
        'circle-stroke-width': 1.5,
        'circle-stroke-color': isDark ? '#FF8B7E' : '#DF473D',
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
        'icon-ignore-placement': false,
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
        'text-offset': [2.05, -1.72],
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
        'text-offset': [2.05, -1.72],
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
        'icon-ignore-placement': false,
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

  // 4. Origin Marker Layers (strictly distinguishes real GPS vs manual map pick vs campus landmark)
  if (!map.getLayer('ccu-origin-accuracy-halo')) {
    map.addLayer({
      id: 'ccu-origin-accuracy-halo',
      type: 'circle',
      source: ORIGIN_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'gps'],
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          13,
          12,
          16,
          ['min', 48, ['max', 16, ['*', ['get', 'accuracyMeters'], 0.35]]],
        ],
        'circle-color': 'rgba(37, 99, 235, 0.16)',
        'circle-stroke-width': 1.5,
        'circle-stroke-color': 'rgba(37, 99, 235, 0.45)',
      },
    });
  }

  if (!map.getLayer('ccu-origin-dot')) {
    map.addLayer({
      id: 'ccu-origin-dot',
      type: 'circle',
      source: ORIGIN_SOURCE_ID,
      paint: {
        'circle-radius': ['match', ['get', 'kind'], 'gps', 7, 'manual_map', 7, 5.5],
        'circle-color': [
          'match',
          ['get', 'kind'],
          'gps',
          '#2563EB',
          'manual_map',
          '#0D9488',
          '#0F766E',
        ],
        'circle-stroke-width': 2.5,
        'circle-stroke-color': isDark ? '#0F172A' : '#FFFFFF',
      },
    });
  }

  if (!map.getLayer('ccu-origin-label')) {
    map.addLayer({
      id: 'ccu-origin-label',
      type: 'symbol',
      source: ORIGIN_SOURCE_ID,
      filter: ['!=', ['get', 'kind'], 'landmark'],
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 11,
        'text-offset': [0, 1.35],
        'text-anchor': 'top',
        'text-allow-overlap': true,
        'symbol-sort-key': 95,
      },
      paint: {
        'text-color': [
          'match',
          ['get', 'kind'],
          'gps',
          isDark ? '#93C5FD' : '#1D4ED8',
          isDark ? '#5EEAD4' : '#0F766E',
        ],
        'text-halo-color': labelHaloColor,
        'text-halo-width': 2,
      },
    });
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
  origin,
  travelMode,
  scooterParkingId,
  gpsStatus,
  gpsMessage,
  isPickingMapOrigin,
  isOutOfServiceArea,
  outOfAreaDismissed,
  onSelectTravelMode,
  onSelectScooterParking,
  onRequestGps,
  onSelectLandmarkOrigin,
  onSetMapPickOriginMode,
  onPickMapOriginCoordinates,
  onConfirmSwitchToGateOrigin,
  onDismissOutOfArea,
  onDismissGpsMessage,
  favoriteIds = [],
}: CampusMapProps) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [choice, setChoice] = useState<ReturnType<typeof pinGroups>[number] | null>(null);
  const grouped = useRef<PinGroup[]>([]);
  const syncGroups = useCallback((map: maplibregl.Map) => {
    const selected = selectedIdRef.current;
    const groups = pinGroups(restaurantsRef.current, selected, ({ lng, lat }) =>
      map.project([lng, lat]),
    );
    grouped.current = groups.filter((g) => g.shops.length > 1);
    drawGroups(map, grouped.current, selected);
    return groups.flatMap((g) =>
      g.shops.filter((shop) => g.shops.length === 1 || shop.id === selected),
    );
  }, []);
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
  const favoriteIdsRef = useRef(favoriteIds);
  const originRef = useRef(origin);
  const isPickingMapOriginRef = useRef(isPickingMapOrigin);
  const onPickMapOriginRef = useRef(onPickMapOriginCoordinates);
  const isCompactAttribRef = useRef(isCompactAttribution);
  const showZoomControlsRef = useRef(showZoomControls);
  const prefersReducedMotion = usePrefersReducedMotion();
  const focusFlightUntilRef = useRef<number>(0);
  const hasActiveFocusPaddingRef = useRef<boolean>(false);
  const lastEasedSelectionKeyRef = useRef<string | null>(null);

  const [health, setHealth] = useState<MapHealthState>(INITIAL_MAP_HEALTH);
  const [retryToken, setRetryToken] = useState(0);
  const [zoneMenuOpen, setZoneMenuOpen] = useState(false);
  const [travelMenuOpen, setTravelMenuOpen] = useState(false);
  const [originMenuOpen, setOriginMenuOpen] = useState(false);
  const [activeZoneId, setActiveZoneId] = useState<CampusZone | null>(initialActiveZoneId);
  const [shellHeightPx, setShellHeightPx] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(400, window.innerHeight - 78) : 640,
  );

  themeRef.current = theme;
  bottomInsetRef.current = bottomInsetPx;
  onViewportChangeRef.current = onViewportChange;
  onActiveZoneChangeRef.current = onActiveZoneChange;
  onSelectRef.current = onSelectRestaurant;
  restaurantsRef.current = restaurants;
  landmarksRef.current = landmarks;
  diningZonesRef.current = diningZones;
  selectedIdRef.current = selectedRestaurantId;
  favoriteIdsRef.current = favoriteIds;
  originRef.current = origin;
  isPickingMapOriginRef.current = isPickingMapOrigin;
  onPickMapOriginRef.current = onPickMapOriginCoordinates;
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
        maxZoom: 20,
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

    const attribControl = new maplibregl.AttributionControl({
      compact: false,
      customAttribution: DEFAULT_TILE_SOURCE.attribution,
    });
    attribControlRef.current = attribControl;
    map.addControl(attribControl, 'bottom-right');

    if (showZoomControlsRef.current) {
      const navControl = new maplibregl.NavigationControl({ showCompass: false });
      navControlRef.current = navControl;
      map.addControl(navControl, 'bottom-right');
    } else {
      navControlRef.current = null;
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
          syncGroups(map),
          selectedIdRef.current,
          favoriteIdsRef.current,
          originRef.current,
          themeRef.current,
        );
        map.moveLayer(RESTAURANTS_PIN_LAYER_ID, RESTAURANTS_SELECTED_PIN_LAYER_ID);
        map.moveLayer(GROUP_LAYER, RESTAURANTS_SELECTED_PIN_LAYER_ID);
        lastGeoJsonKeyRef.current = buildRestaurantGeoJsonKey(
          restaurantsRef.current,
          selectedIdRef.current,
          favoriteIdsRef.current,
        );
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
      setTravelMenuOpen(false);
      setOriginMenuOpen(false);
      focusFlightUntilRef.current = 0;
      hasActiveFocusPaddingRef.current = false;
      lastEasedSelectionKeyRef.current = null;
    };

    const handleMoveEnd = () => {
      const nextViewport = syncDatasetAttributes(shellRef.current, map);
      viewportRef.current = nextViewport;
      onViewportChangeRef.current?.(nextViewport);
    };

    // Native WebGL multi-tier hit-test with touch-friendly ±6px hit-slop
    const handleMapClick = (event: maplibregl.MapMouseEvent) => {
      setZoneMenuOpen(false);
      setTravelMenuOpen(false);
      setOriginMenuOpen(false);
      if (isPickingMapOriginRef.current) {
        onPickMapOriginRef.current({
          lng: Number(event.lngLat.lng.toFixed(6)),
          lat: Number(event.lngLat.lat.toFixed(6)),
        });
        return;
      }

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
      const badge = features.find((hit) => hit.layer.id === GROUP_LAYER);
      if (badge) {
        const cluster = grouped.current.find((g) => g.shops[0]!.id === badge.properties.anchor);
        if (cluster) setChoice(cluster);
        return;
      }
      // Nearby pins overlap. Resolve hits in screen space at the centre of
      // the tappable body, keeping the rendered label as a fallback.
      let feature = features[0];
      let closest = Infinity;
      for (const hit of features) {
        if (
          hit.layer.id !== RESTAURANTS_PIN_LAYER_ID &&
          hit.layer.id !== RESTAURANTS_SELECTED_PIN_LAYER_ID
        )
          continue;
        const store = restaurantsRef.current.find((item) => item.id === hit.properties?.id);
        if (!store) continue;
        const anchor = map.project([store.coordinates.lng, store.coordinates.lat]);
        const bodyOffset = hit.layer.id === RESTAURANTS_SELECTED_PIN_LAYER_ID ? 20 : 14;
        const distance = Math.hypot(
          event.point.x - anchor.x,
          event.point.y - anchor.y + bodyOffset,
        );
        if (distance < closest) {
          closest = distance;
          feature = hit;
        }
      }
      const id = feature?.properties?.id;
      if (typeof id === 'string' && id.length > 0) {
        const shared = grouped.current.find((g) => g.shops.some((r) => r.id === id));
        if (shared) setChoice(shared);
        else if (restaurantsRef.current.some((r) => r.id === id)) onSelectRef.current(id, 'map');
      }
    };

    const handleMouseEnter = () => {
      if (!isPickingMapOriginRef.current) {
        map.getCanvas().style.cursor = 'pointer';
      }
    };

    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = isPickingMapOriginRef.current ? 'crosshair' : '';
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
    map.on('zoomend', () => {
      const source = map.getSource(RESTAURANTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      source?.setData(
        toRestaurantsGeoJson(syncGroups(map), selectedIdRef.current, favoriteIdsRef.current),
      );
    });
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

    const syncHeight = () => {
      if (container.clientHeight > 0) {
        const nextH = Math.round(container.clientHeight);
        setShellHeightPx((prev) => (prev === nextH ? prev : nextH));
      }
    };
    syncHeight();

    const resizeObserver = new ResizeObserver(() => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        syncHeight();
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
      grouped.current = [];
      map.remove();
      mapRef.current = null;
      navControlRef.current = null;
      attribControlRef.current = null;
      lastGeoJsonKeyRef.current = null;
    };
  }, [retryToken, syncGroups]);

  // Dynamically add/remove bottom-right +/- zoom controls when crossing mobile (<1024px) <-> desktop (>=1024px)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (showZoomControls) {
      if (!navControlRef.current) {
        const navControl = new maplibregl.NavigationControl({ showCompass: false });
        navControlRef.current = navControl;
        if (attribControlRef.current) {
          map.removeControl(attribControlRef.current);
        }
        map.addControl(navControl, 'bottom-right');
        if (attribControlRef.current) {
          map.addControl(attribControlRef.current, 'bottom-right');
        }
      }
    } else if (navControlRef.current) {
      map.removeControl(navControlRef.current);
      navControlRef.current = null;
    }
  }, [showZoomControls]);

  // Sync user/campus origin marker source & ease camera to GPS/manual origin when newly chosen
  const lastOriginKeyRef = useRef<string>(
    `${origin.kind}:${origin.coordinates.lng},${origin.coordinates.lat}:${origin.kind === 'gps' ? origin.accuracyMeters : 0}`,
  );
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const source = map.getSource(ORIGIN_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(toOriginGeoJson(origin));
    }

    const nextKey = `${origin.kind}:${origin.coordinates.lng},${origin.coordinates.lat}:${origin.kind === 'gps' ? origin.accuracyMeters : 0}`;
    if (lastOriginKeyRef.current !== nextKey) {
      lastOriginKeyRef.current = nextKey;
      // Defense in depth: never hijack camera pan while manual map-click picking is active
      if (
        !isPickingMapOriginRef.current &&
        (origin.kind === 'gps' || origin.kind === 'manual_map' || origin.kind === 'landmark')
      ) {
        const overlay = loadCampusRoutingOverlay();
        const distFromGate = haversineDistanceMeters(
          origin.coordinates,
          overlay.serviceArea.campusCenter,
        );
        if (distFromGate <= overlay.serviceArea.maxServiceRadiusMeters + 500) {
          map.easeTo({
            center: [origin.coordinates.lng, origin.coordinates.lat],
            zoom: Math.max(map.getZoom(), 15.2),
            padding: { top: 0, right: 0, left: 0, bottom: bottomInsetRef.current },
            duration: 500,
          });
        }
      }
    }
  }, [origin]);

  // Update map canvas cursor during manual map-click origin picking
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = isPickingMapOrigin ? 'crosshair' : '';
  }, [isPickingMapOrigin]);

  // Keep MapLibre camera padding aligned with mobile bottom sheet visible height without interrupting active selection focus flights
  const appliedBottomInsetRef = useRef<number>(bottomInsetPx);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedBottomInsetRef.current === bottomInsetPx) return;
    appliedBottomInsetRef.current = bottomInsetPx;
    // Never interrupt an active restaurant selection focus flight (e.g., when QuickPreview ResizeObserver settles a few px)
    if (performance.now() < focusFlightUntilRef.current) return;
    map.easeTo({
      padding: { top: 0, right: 0, left: 0, bottom: bottomInsetPx },
      duration: prefersReducedMotion ? 0 : 240,
    });
  }, [bottomInsetPx, prefersReducedMotion]);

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

  // 1. Update native GeoJSON source ONLY when matched restaurant IDs, selection, or favorites actually change
  // (eliminates redundant WebGL worker traffic during rapid budget slider drags when matched set is unchanged)
  const lastGeoJsonKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const nextKey = buildRestaurantGeoJsonKey(restaurants, selectedRestaurantId, favoriteIds);
    if (lastGeoJsonKeyRef.current === nextKey) return;

    const source = map.getSource(RESTAURANTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      lastGeoJsonKeyRef.current = nextKey;
      setChoice(null);
      source.setData(toRestaurantsGeoJson(syncGroups(map), selectedRestaurantId, favoriteIds));
    }
  }, [favoriteIds, restaurants, selectedRestaurantId, syncGroups]);

  // 2. Auto-focus camera on active restaurant selection (both map-pin tap & list card click).
  //    - Never re-pans during search/filter/sort or DetailPage restore (selectionOrigin === null).
  //    - Centers selected pin inside the unobstructed map area above QuickPreviewCard & below top pills.
  //    - Preserves current viewport & zoom on preview close (no forced reset to campus overview).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isVisible) return;

    if (!selectedRestaurantId) {
      lastEasedSelectionKeyRef.current = null;
      if (hasActiveFocusPaddingRef.current) {
        hasActiveFocusPaddingRef.current = false;
        focusFlightUntilRef.current = 0;
        const restoreBottom = showZoomControlsRef.current ? 0 : bottomInsetRef.current;
        appliedBottomInsetRef.current = restoreBottom;
        map.easeTo({
          padding: { top: 0, right: 0, left: 0, bottom: restoreBottom },
          duration: prefersReducedMotion ? 0 : 240,
        });
      }
      return;
    }

    if (selectionOrigin !== 'list' && selectionOrigin !== 'map') {
      lastEasedSelectionKeyRef.current = `${selectedRestaurantId}:${selectionOrigin ?? 'none'}`;
      return;
    }

    const selectionKey = `${selectedRestaurantId}:${selectionOrigin}`;
    if (lastEasedSelectionKeyRef.current === selectionKey) return;

    const selected = restaurantsRef.current.find((item) => item.id === selectedRestaurantId);
    if (!selected) return;

    const mapHeightPx = containerRef.current?.clientHeight || shellHeightPx;
    const focusPlan = computeRestaurantFocusCamera({
      currentZoom: map.getZoom(),
      isDesktop: showZoomControlsRef.current,
      mapHeightPx,
      bottomInsetPx: bottomInsetRef.current,
      reducedMotion: prefersReducedMotion,
    });

    lastEasedSelectionKeyRef.current = selectionKey;
    hasActiveFocusPaddingRef.current = true;
    appliedBottomInsetRef.current = focusPlan.padding.bottom;
    focusFlightUntilRef.current = performance.now() + focusPlan.duration + 120;

    // Cancel any in-flight camera animation so rapid consecutive taps cleanly target the latest restaurant
    map.stop();
    map.easeTo({
      center: [selected.coordinates.lng, selected.coordinates.lat],
      zoom: focusPlan.zoom,
      padding: focusPlan.padding,
      duration: focusPlan.duration,
      easing: cubicEaseOut,
      essential: true,
    });
  }, [selectedRestaurantId, selectionOrigin, isVisible, prefersReducedMotion, shellHeightPx]);

  const isUnavailable = health.status === 'unavailable';
  const visibleMapHeightPx = Math.max(180, shellHeightPx - (showZoomControls ? 0 : bottomInsetPx));
  const travelMaxMenuHeightPx = Math.max(160, visibleMapHeightPx - 64);
  const originMaxMenuHeightPx = showZoomControls
    ? Math.max(240, visibleMapHeightPx - 52)
    : Math.max(180, visibleMapHeightPx - 18);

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
      data-travel-mode={travelMode}
      data-origin-kind={origin.kind}
      data-gps-status={gpsStatus}
    >
      <div
        ref={containerRef}
        className="h-full w-full"
        role="region"
        aria-label="國立中正大學周邊餐廳地圖"
      />

      {choice && (
        <PinChooser
          shops={choice.shops}
          close={() => setChoice(null)}
          select={(id) => {
            setChoice(null);
            onSelectRef.current(id, 'map');
          }}
          zoom={
            mapRef.current && mapRef.current.getZoom() < mapRef.current.getMaxZoom() - 0.01
              ? () => {
                  setChoice(null);
                  const map = mapRef.current;
                  if (map)
                    map.easeTo({
                      center: [choice.center.lng, choice.center.lat],
                      zoom: Math.min(map.getMaxZoom(), map.getZoom() + 1.5),
                      offset: [0, -bottomInsetRef.current / 2],
                    });
                }
              : undefined
          }
        />
      )}
      {/* Scheme B Top Row: Top-left Dining Zone Selector + Top-right Compact Travel Mode Dropdown */}
      {!isUnavailable && (
        <>
          <div
            className={cn(
              'pointer-events-none absolute top-3 left-3',
              zoneMenuOpen ? 'z-30' : 'z-20',
            )}
          >
            <CampusZoneNavigator
              diningZones={diningZones}
              activeZoneId={activeZoneId}
              isOpen={zoneMenuOpen}
              onToggleOpen={() => {
                setTravelMenuOpen(false);
                setOriginMenuOpen(false);
                setZoneMenuOpen((prev) => !prev);
              }}
              onClose={() => setZoneMenuOpen(false)}
              onRecenterCampus={handleRecenterCcu}
              onSelectZone={handleSelectDiningZone}
            />
          </div>

          <div
            className={cn(
              'pointer-events-none absolute top-3 right-3 flex flex-col items-end',
              travelMenuOpen ? 'z-30' : 'z-20',
            )}
          >
            <TravelModeSelector
              mode={travelMode}
              scooterParkingId={scooterParkingId}
              isOriginInCampusZone={isNearCampusBoundary(
                origin.coordinates,
                loadCampusRoutingOverlay(),
                50,
              )}
              isOpen={travelMenuOpen}
              maxMenuHeightPx={travelMaxMenuHeightPx}
              onToggleOpen={() => {
                setZoneMenuOpen(false);
                setOriginMenuOpen(false);
                setTravelMenuOpen((prev) => !prev);
              }}
              onClose={() => setTravelMenuOpen(false)}
              onSelectMode={onSelectTravelMode}
              onSelectScooterParking={onSelectScooterParking}
            />
          </div>

          <OriginControlButton
            origin={origin}
            gpsStatus={gpsStatus}
            isPickingMapOrigin={isPickingMapOrigin}
            isOpen={originMenuOpen}
            isDesktop={showZoomControls}
            maxMenuHeightPx={originMaxMenuHeightPx}
            landmarks={landmarks}
            onToggleOpen={() => {
              setZoneMenuOpen(false);
              setTravelMenuOpen(false);
              setOriginMenuOpen((prev) => !prev);
            }}
            onClose={() => setOriginMenuOpen(false)}
            onRequestGps={onRequestGps}
            onSelectLandmark={onSelectLandmarkOrigin}
            onStartMapPick={() => onSetMapPickOriginMode(true)}
          />
        </>
      )}

      {/* Manual Map-Click Origin Pick Prompt */}
      {!isUnavailable && isPickingMapOrigin && (
        <div
          role="status"
          data-testid="map-pick-origin-banner"
          className="glass-popover pointer-events-auto absolute top-14 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-teal-500/40 px-3.5 py-1.5 text-xs font-medium text-ink shadow-[var(--shadow-md)]"
        >
          <Crosshair className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
          <span className="whitespace-nowrap">點選地圖任一處作為出發點</span>
          <button
            type="button"
            onClick={() => onSetMapPickOriginMode(false)}
            data-testid="map-pick-origin-cancel"
            className="ml-1 cursor-pointer rounded-full bg-subtle px-2 py-0.5 text-[11px] font-semibold text-ink-secondary hover:bg-line"
          >
            取消
          </button>
        </div>
      )}

      {/* Compact Low-Intrusion GPS Notice Pill */}
      {!isUnavailable && gpsMessage && !isPickingMapOrigin && (
        <div
          role="status"
          data-testid="gps-status-banner"
          className="glass-popover pointer-events-auto absolute top-14 left-3 z-20 flex max-w-[min(340px,calc(100vw-24px))] items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-ink shadow-[var(--shadow-sm)]"
        >
          <MapPin className="h-3.5 w-3.5 shrink-0 text-brand" />
          <p className="min-w-0 flex-1 truncate">{gpsMessage}</p>
          {(gpsStatus === 'denied' ||
            gpsStatus === 'timeout' ||
            gpsStatus === 'unavailable' ||
            gpsStatus === 'low_accuracy') && (
            <button
              type="button"
              onClick={() => {
                onDismissGpsMessage();
                setZoneMenuOpen(false);
                setTravelMenuOpen(false);
                setOriginMenuOpen(true);
              }}
              data-testid="gps-banner-choose-origin-btn"
              className="shrink-0 cursor-pointer rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand transition-colors hover:bg-brand/15"
            >
              選地點
            </button>
          )}
          <button
            type="button"
            onClick={onDismissGpsMessage}
            aria-label="關閉定位訊息"
            className="shrink-0 cursor-pointer rounded-full p-0.5 text-ink-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Out-of-Service-Area Confirmation Prompt (never silently swaps user GPS to gate) */}
      {!isUnavailable && isOutOfServiceArea && !outOfAreaDismissed && (
        <div
          role="region"
          aria-label="超出道路計算範圍提醒"
          data-testid="out-of-area-banner"
          className="glass-popover pointer-events-auto absolute top-28 left-3 z-20 w-[min(320px,calc(100vw-24px))] rounded-[var(--radius-lg)] border border-amber-500/40 p-3 text-xs text-ink shadow-[var(--shadow-md)]"
        >
          <p className="font-semibold text-ink">目前位置超出服務範圍</p>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">
            清單改以直線距離參考。要改以「中正大學校門口」計算嗎？
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={onConfirmSwitchToGateOrigin}
              data-testid="out-of-area-switch-gate-btn"
            >
              改用校門口
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={onDismissOutOfArea}
              data-testid="out-of-area-keep-btn"
            >
              維持目前位置
            </Button>
          </div>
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
