import { layoutPins, nearbyIds, type ScreenBox } from './density';
import { getMapVisualPalette } from './mapVisualTheme';
import { PinChooser } from './PinChooser';
import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { AlertTriangle, Crosshair, List, MapPin, RefreshCw, WifiOff, X } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import type { ResolvedLocale } from '@/shared/i18n/types';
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
import { localizeGpsStatusMessage } from '@/features/routing/formatters';
import type {
  GpsLocationStatus,
  OriginState,
  ScooterParkingId,
  TravelMode,
} from '@/features/routing/types';
import {
  haversineDistanceMeters,
  isInsideCampusInterior,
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
import { buildPinSpriteId, getMarkerDisplayTier } from './markerRules';
import { buildMinimalMapStyle } from './styleBuilder';
import { CCU_DEFAULT_VIEWPORT, CCU_MAP_BOUNDS, DEFAULT_TILE_SOURCE } from './tileSource';

export interface MapViewport {
  center: [number, number];
  zoom: number;
}

export type SelectionOrigin = 'map' | 'list' | 'radar';

interface CampusMapProps {
  radarMap?: React.RefObject<maplibregl.Map | null>;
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

function buildMapLabelObstacles(
  map: maplibregl.Map,
  landmarks: readonly Landmark[],
  diningZones: readonly DiningZone[],
): ScreenBox[] {
  const obstacles: ScreenBox[] = [];
  const zoom = map.getZoom();

  for (const lm of landmarks) {
    const { x, y } = map.project([lm.coordinates.lng, lm.coordinates.lat]);
    const halfW = Math.max(24, Array.from(lm.name).length * 5.8 + 4);
    obstacles.push([x - halfW, y - 6, x + halfW, y + 26]);
  }

  if (zoom >= 13.5) {
    for (const zone of diningZones) {
      const { x, y } = map.project([zone.labelCoordinates.lng, zone.labelCoordinates.lat]);
      const halfW = Math.max(18, Array.from(zone.name).length * 8.5 + 4);
      obstacles.push([x - halfW, y - 11, x + halfW, y + 11]);
    }
  }

  return obstacles;
}

function densityData(
  map: maplibregl.Map,
  restaurants: readonly Restaurant[],
  selectedRestaurantId: string | null,
  favoriteIds: readonly string[],
  landmarks: readonly Landmark[] = [],
  diningZones: readonly DiningZone[] = [],
  locale: ResolvedLocale = 'zh-TW',
) {
  const usableHeight = Math.max(
    120,
    map.getContainer().clientHeight - (map.getPadding().bottom ?? 0) - 24,
  );
  return layoutPins(
    toRestaurantsGeoJson(restaurants, selectedRestaurantId, favoriteIds, locale),
    (xy) => map.project(xy),
    map.getZoom(),
    map.getContainer().clientWidth,
    usableHeight,
    { obstacles: buildMapLabelObstacles(map, landmarks, diningZones) },
  );
}

function applySelectionSpotlight(map: maplibregl.Map, hasSelection: boolean): void {
  const labelOpacity = hasSelection ? 0.42 : 1;
  const dotOpacity = hasSelection ? 0.56 : 1;
  const dotStrokeOpacity = hasSelection ? 0.62 : 1;
  const stackOpacity = hasSelection ? 0.45 : 0.92;

  if (map.getLayer('ccu-dot')) {
    map.setPaintProperty('ccu-dot', 'circle-opacity', dotOpacity);
    map.setPaintProperty('ccu-dot', 'circle-stroke-opacity', dotStrokeOpacity);
  }
  if (map.getLayer('ccu-dot-stack')) {
    map.setPaintProperty('ccu-dot-stack', 'circle-opacity', stackOpacity);
    map.setPaintProperty('ccu-dot-stack', 'circle-stroke-opacity', stackOpacity);
  }
  if (map.getLayer('ccu-restaurants-favorite-ring')) {
    map.setPaintProperty(
      'ccu-restaurants-favorite-ring',
      'circle-opacity',
      hasSelection ? 0.45 : 1,
    );
    map.setPaintProperty(
      'ccu-restaurants-favorite-ring',
      'circle-stroke-opacity',
      hasSelection ? 0.45 : 1,
    );
  }
  if (map.getLayer(RESTAURANTS_COMPACT_LABEL_LAYER_ID)) {
    map.setPaintProperty(RESTAURANTS_COMPACT_LABEL_LAYER_ID, 'text-opacity', labelOpacity);
  }
  if (map.getLayer(RESTAURANTS_DETAILED_LABEL_LAYER_ID)) {
    map.setPaintProperty(RESTAURANTS_DETAILED_LABEL_LAYER_ID, 'text-opacity', labelOpacity);
  }
}

const INTERACTIVE_RESTAURANT_LAYERS = [
  'ccu-dot-stack',
  'ccu-dot',
  RESTAURANTS_SELECTED_PIN_LAYER_ID,
  RESTAURANTS_SELECTED_LABEL_LAYER_ID,
  RESTAURANTS_DETAILED_LABEL_LAYER_ID,
  RESTAURANTS_COMPACT_LABEL_LAYER_ID,
] as const;

function buildRestaurantGeoJsonKey(
  restaurants: readonly Restaurant[],
  selectedRestaurantId: string | null,
  favoriteIds: readonly string[],
  locale: ResolvedLocale = 'zh-TW',
): string {
  const favKey = favoriteIds.length > 0 ? [...favoriteIds].sort().join(',') : '';
  return `${locale}::${selectedRestaurantId ?? ''}::${favKey}::${restaurants.map((r) => r.id).join(',')}`;
}

function toOriginGeoJson(origin: OriginState, locale: ResolvedLocale = 'zh-TW') {
  const accuracyMeters = origin.kind === 'gps' ? origin.accuracyMeters : 0;
  const label =
    locale === 'en'
      ? origin.kind === 'gps'
        ? 'You'
        : origin.kind === 'manual_map'
          ? 'Start'
          : 'Origin'
      : origin.kind === 'gps'
        ? '目前位置'
        : origin.kind === 'manual_map'
          ? '自訂起點'
          : '出發地標';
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
          label,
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
  locale: ResolvedLocale = 'zh-TW',
): void {
  ensureSharedPinSprites(map, theme);

  const landmarkGeoJson = toLandmarksGeoJson(landmarks, locale);
  const diningZoneGeoJson = toDiningZonesGeoJson(diningZones, locale);
  const restaurantGeoJson = densityData(
    map,
    restaurants,
    selectedRestaurantId,
    favoriteIds,
    landmarks,
    diningZones,
    locale,
  );
  const originGeoJson = toOriginGeoJson(origin, locale);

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
  const palette = getMapVisualPalette(theme);
  const labelHaloColor = palette.haloColor;
  const hasSelection = Boolean(selectedRestaurantId);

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
        'text-color': isDark ? '#9BAAC0' : '#475569',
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
        'text-color': isDark ? 'rgba(186, 199, 216, 0.62)' : 'rgba(71, 85, 105, 0.65)',
        'text-halo-color': isDark ? 'rgba(17, 22, 31, 0.88)' : 'rgba(248, 250, 252, 0.92)',
        'text-halo-width': 2,
      },
    });
  }

  // 3.0. Subtle Favorite Halo Ring (renders purely in WebGL beneath favorited restaurant dots)
  if (!map.getLayer('ccu-restaurants-favorite-ring')) {
    map.addLayer({
      id: 'ccu-restaurants-favorite-ring',
      type: 'circle',
      source: RESTAURANTS_SOURCE_ID,
      filter: ['all', ['==', ['get', 'isFavorite'], true], ['!', ['get', 'isSelected']]],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 13.5, 6.2, 16, 7.6],
        'circle-color': palette.favoriteHaloFill,
        'circle-stroke-width': 1.3,
        'circle-stroke-color': palette.favoriteHaloStroke,
      },
    });
  }

  // 3.1. Subtle stacked back-dot cue for truly overlapping / co-located restaurants (replaces loud +1/+2 boxes)
  if (!map.getLayer('ccu-dot-stack')) {
    map.addLayer({
      id: 'ccu-dot-stack',
      type: 'circle',
      source: RESTAURANTS_SOURCE_ID,
      filter: ['all', ['==', ['get', 'isStacked'], true], ['!', ['get', 'isSelected']]],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 13.5, 3.2, 15.5, 3.7, 17.5, 4.2],
        'circle-translate': [3.4, 2.0],
        'circle-color': palette.stackDotFill,
        'circle-stroke-width': 1.2,
        'circle-stroke-color': palette.stackDotStroke,
      },
    });
  }

  // 3.2. Uniform small brand-coral dot for all general (unselected) restaurants
  if (!map.getLayer('ccu-dot')) {
    map.addLayer({
      id: 'ccu-dot',
      type: 'circle',
      source: RESTAURANTS_SOURCE_ID,
      filter: ['!', ['get', 'isSelected']],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 13.5, 3.6, 15.5, 4.2, 17.5, 4.8],
        'circle-color': palette.dotFill,
        'circle-stroke-width': 1.35,
        'circle-stroke-color': palette.dotStroke,
      },
    });
  }

  // 3.3. Single-line restaurant name label (when 2-line price would collide)
  if (!map.getLayer(RESTAURANTS_COMPACT_LABEL_LAYER_ID)) {
    map.addLayer({
      id: RESTAURANTS_COMPACT_LABEL_LAYER_ID,
      type: 'symbol',
      source: RESTAURANTS_SOURCE_ID,
      filter: ['==', ['get', 'tier'], 'name'],
      layout: {
        'text-field': ['get', 'title'],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 14, 11.5, 15.5, 12, 17, 12.5],
        'text-anchor': ['get', 'anchor'],
        'text-justify': ['get', 'justify'],
        'text-offset': ['array', 'number', 2, ['get', 'offset']],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-max-width': 24,
        'symbol-sort-key': 20,
      },
      paint: {
        'text-color': palette.titleColor,
        'text-halo-color': labelHaloColor,
        'text-halo-width': 1.75,
        'text-halo-blur': 0.35,
      },
    });
  }

  // 3.4. Two-line restaurant name (Bold) + subordinate price (Regular, softer contrast)
  if (!map.getLayer(RESTAURANTS_DETAILED_LABEL_LAYER_ID)) {
    map.addLayer({
      id: RESTAURANTS_DETAILED_LABEL_LAYER_ID,
      type: 'symbol',
      source: RESTAURANTS_SOURCE_ID,
      filter: ['==', ['get', 'tier'], 'detail'],
      layout: {
        'text-field': [
          'format',
          ['get', 'title'],
          { 'font-scale': 1.0, 'text-color': palette.titleColor },
          ['case', ['get', 'hasPrice'], ['concat', '\n', ['get', 'mapPriceLabel']], ''],
          {
            'font-scale': 0.84,
            'text-color': palette.priceColor,
            'text-font': ['literal', ['Noto Sans Regular']],
          },
        ],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 14, 11.5, 15.5, 12, 17, 12.5],
        'text-line-height': 1.18,
        'text-anchor': ['get', 'anchor'],
        'text-justify': ['get', 'justify'],
        'text-offset': ['array', 'number', 2, ['get', 'offset']],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-max-width': 24,
        'symbol-sort-key': 30,
      },
      paint: {
        'text-color': palette.titleColor,
        'text-halo-color': labelHaloColor,
        'text-halo-width': 1.75,
        'text-halo-blur': 0.35,
      },
    });
  }

  // 3.5. Active Selected Restaurant Pin: Full @3x teardrop bottom-anchored on [lng, lat]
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

  // 3.6. Active Selected Restaurant Label: Always legible beside selected teardrop
  if (!map.getLayer(RESTAURANTS_SELECTED_LABEL_LAYER_ID)) {
    map.addLayer({
      id: RESTAURANTS_SELECTED_LABEL_LAYER_ID,
      type: 'symbol',
      source: RESTAURANTS_SOURCE_ID,
      filter: ['==', ['get', 'isSelected'], true],
      layout: {
        'text-field': [
          'format',
          ['get', 'title'],
          { 'font-scale': 1.0, 'text-color': palette.selectedTitleColor },
          ['case', ['get', 'hasPrice'], ['concat', '\n', ['get', 'mapPriceLabel']], ''],
          {
            'font-scale': 0.85,
            'text-color': palette.selectedPriceColor,
            'text-font': ['literal', ['Noto Sans Regular']],
          },
        ],
        'text-font': ['Noto Sans Bold'],
        'text-size': 13,
        'text-max-width': 24,
        'text-line-height': 1.2,
        'text-anchor': ['get', 'anchor'],
        'text-justify': ['get', 'justify'],
        'text-offset': ['array', 'number', 2, ['get', 'offset']],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'symbol-sort-key': 100,
      },
      paint: {
        'text-color': palette.selectedTitleColor,
        'text-halo-color': labelHaloColor,
        'text-halo-width': 2.2,
        'text-halo-blur': 0.35,
      },
    });
  }

  applySelectionSpotlight(map, hasSelection);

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
  radarMap,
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
  const locale = useLocale();
  const msg = useMessages();
  const [choices, setChoices] = useState<Restaurant[]>([]);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const navControlRef = useRef<maplibregl.NavigationControl | null>(null);
  const attribControlRef = useRef<maplibregl.AttributionControl | null>(null);
  const errorTrackerRef = useRef(new MapErrorTracker());
  const basemapLoadedRef = useRef(false);
  const basemapFailedRef = useRef(false);
  const themeRef = useRef<ResolvedTheme>(theme);
  const localeRef = useRef<ResolvedLocale>(locale);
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
  const wasRadarSelectionRef = useRef<boolean>(false);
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
  localeRef.current = locale;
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
    if (radarMap) radarMap.current = map;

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
          restaurantsRef.current,
          selectedIdRef.current,
          favoriteIdsRef.current,
          originRef.current,
          themeRef.current,
          localeRef.current,
        );
        lastGeoJsonKeyRef.current = buildRestaurantGeoJsonKey(
          restaurantsRef.current,
          selectedIdRef.current,
          favoriteIdsRef.current,
          localeRef.current,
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
      if (map.getContainer().hasAttribute('data-radar')) return;
      const nextViewport = syncDatasetAttributes(shellRef.current, map);
      viewportRef.current = nextViewport;
      onViewportChangeRef.current?.(nextViewport);
    };

    // Use a 44px touch target independent of painted dot size.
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

      const visible = restaurantsRef.current;
      const data = densityData(
        map,
        visible,
        selectedIdRef.current,
        favoriteIdsRef.current,
        landmarksRef.current,
        diningZonesRef.current,
        localeRef.current,
      );
      const ids = nearbyIds(data.features, (xy) => map.project(xy), event.point);
      const label = map
        .queryRenderedFeatures(event.point, { layers: activeLayers })
        .find((hit) => hit.layer.id.includes('label'));
      if (label?.properties.members)
        ids.splice(0, ids.length, ...String(label.properties.members).split('|'));
      const hits = visible.filter((shop) => ids.includes(shop.id));
      if (hits.length === 1) onSelectRef.current(hits[0]!.id, 'map');
      if (hits.length > 1) setChoices(hits);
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
    map.on('moveend', () => {
      if (map.getContainer().hasAttribute('data-radar')) return;
      const src = map.getSource(RESTAURANTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      src?.setData(
        densityData(
          map,
          restaurantsRef.current,
          selectedIdRef.current,
          favoriteIdsRef.current,
          landmarksRef.current,
          diningZonesRef.current,
          localeRef.current,
        ),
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
      if (radarMap) radarMap.current = null;
      map.remove();
      mapRef.current = null;
      navControlRef.current = null;
      attribControlRef.current = null;
      lastGeoJsonKeyRef.current = null;
    };
  }, [retryToken, radarMap]);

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
      source.setData(toOriginGeoJson(origin, locale));
    }

    const nextKey = `${origin.kind}:${origin.coordinates.lng},${origin.coordinates.lat}:${origin.kind === 'gps' ? origin.accuracyMeters : 0}`;
    if (lastOriginKeyRef.current !== nextKey) {
      lastOriginKeyRef.current = nextKey;
      // Defense in depth: never hijack camera pan while manual map-click picking is active
      if (
        !map.getContainer().hasAttribute('data-radar') &&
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
  }, [origin, locale]);

  // Live-refresh landmark & dining-zone overlay labels when switching language (zero map recreation!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    (map.getSource(LANDMARKS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
      toLandmarksGeoJson(landmarksRef.current, locale),
    );
    (map.getSource(DINING_ZONES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
      toDiningZonesGeoJson(diningZonesRef.current, locale),
    );
    (map.getSource(ORIGIN_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
      toOriginGeoJson(originRef.current, locale),
    );
  }, [locale]);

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
    if (
      !map ||
      map.getContainer().hasAttribute('data-radar') ||
      appliedBottomInsetRef.current === bottomInsetPx
    )
      return;
    appliedBottomInsetRef.current = bottomInsetPx;
    // Never shift camera when a radar draw hands off or closes (radar uses unpadded center for zero-jump close)
    if (selectionOrigin === 'radar' || wasRadarSelectionRef.current) return;
    // Never interrupt an active restaurant selection focus flight (e.g., when QuickPreview ResizeObserver settles a few px)
    if (performance.now() < focusFlightUntilRef.current) return;
    map.easeTo({
      padding: { top: 0, right: 0, left: 0, bottom: bottomInsetPx },
      duration: prefersReducedMotion ? 0 : 240,
    });
  }, [bottomInsetPx, prefersReducedMotion, selectionOrigin]);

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
    if (!map || !isVisible || map.getContainer().hasAttribute('data-radar')) return;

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

  // 1. Update native GeoJSON source ONLY when matched restaurant IDs, selection, favorites, or locale actually change
  // (eliminates redundant WebGL worker traffic during rapid budget slider drags when matched set is unchanged)
  const lastGeoJsonKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const nextKey = buildRestaurantGeoJsonKey(
      restaurants,
      selectedRestaurantId,
      favoriteIds,
      locale,
    );
    if (lastGeoJsonKeyRef.current === nextKey) return;

    const source = map.getSource(RESTAURANTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      setChoices([]);
      lastGeoJsonKeyRef.current = nextKey;
      source.setData(
        densityData(
          map,
          restaurants,
          selectedRestaurantId,
          favoriteIds,
          landmarksRef.current,
          diningZonesRef.current,
          locale,
        ),
      );
      applySelectionSpotlight(map, Boolean(selectedRestaurantId));
    }
  }, [favoriteIds, locale, restaurants, selectedRestaurantId]);

  // 2. Auto-focus camera on active restaurant selection (both map-pin tap & list card click).
  //    - Never re-pans during search/filter/sort or DetailPage restore (selectionOrigin === null).
  //    - Centers selected pin inside the unobstructed map area above QuickPreviewCard & below top pills.
  //    - Preserves current viewport & zoom on preview close (no forced reset to campus overview).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isVisible || map.getContainer().hasAttribute('data-radar')) return;

    if (!selectedRestaurantId) {
      lastEasedSelectionKeyRef.current = null;
      if (wasRadarSelectionRef.current) {
        // Radar result close: preserve exact current center & zoom with ZERO camera animation or padding snap-back
        wasRadarSelectionRef.current = false;
        hasActiveFocusPaddingRef.current = false;
        appliedBottomInsetRef.current = bottomInsetRef.current;
        focusFlightUntilRef.current = performance.now() + 450;
        return;
      }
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

    if (selectionOrigin === 'radar') {
      // RadarStage already focused cleanly onto the winner's unpadded viewport center
      wasRadarSelectionRef.current = true;
      hasActiveFocusPaddingRef.current = false;
      appliedBottomInsetRef.current = bottomInsetRef.current;
      focusFlightUntilRef.current = performance.now() + 450;
      lastEasedSelectionKeyRef.current = `${selectedRestaurantId}:radar`;
      return;
    }

    if (selectionOrigin !== 'list' && selectionOrigin !== 'map') {
      lastEasedSelectionKeyRef.current = `${selectedRestaurantId}:${selectionOrigin ?? 'none'}`;
      return;
    }

    wasRadarSelectionRef.current = false;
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
  const localizedGpsMessage = localizeGpsStatusMessage(gpsMessage, locale);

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
        aria-label={msg.map.regionAria}
      />

      {choices.length > 1 && (
        <PinChooser
          shops={choices}
          close={() => setChoices([])}
          select={(id) => {
            setChoices([]);
            onSelectRef.current(id, 'map');
          }}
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
              isOriginInCampusZone={isInsideCampusInterior(origin.coordinates)}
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
          <span className="whitespace-nowrap">{msg.map.pickingBanner}</span>
          <button
            type="button"
            onClick={() => onSetMapPickOriginMode(false)}
            data-testid="map-pick-origin-cancel"
            className="ml-1 cursor-pointer rounded-full bg-subtle px-2 py-0.5 text-[11px] font-semibold text-ink-secondary hover:bg-line"
          >
            {msg.map.cancelPicking}
          </button>
        </div>
      )}

      {/* Compact Low-Intrusion GPS Notice Pill */}
      {!isUnavailable && localizedGpsMessage && !isPickingMapOrigin && (
        <div
          role="status"
          data-testid="gps-status-banner"
          className="glass-popover pointer-events-auto absolute top-14 left-3 z-20 flex max-w-[min(340px,calc(100vw-24px))] items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-ink shadow-[var(--shadow-sm)]"
        >
          <MapPin className="h-3.5 w-3.5 shrink-0 text-brand" />
          <p className="min-w-0 flex-1 truncate">{localizedGpsMessage}</p>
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
              {msg.map.gpsBannerPickBtn}
            </button>
          )}
          <button
            type="button"
            onClick={onDismissGpsMessage}
            aria-label={msg.map.dismissBannerAria}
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
          aria-label={msg.map.outOfAreaTitle}
          data-testid="out-of-area-banner"
          className="glass-popover pointer-events-auto absolute top-28 left-3 z-20 w-[min(320px,calc(100vw-24px))] rounded-[var(--radius-lg)] border border-amber-500/40 p-3 text-xs text-ink shadow-[var(--shadow-md)]"
        >
          <p className="font-semibold text-ink">{msg.map.outOfAreaTitle}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">
            {locale === 'en'
              ? 'Showing straight-line reference distances. Switch starting point to CCU Main Gate?'
              : '清單改以直線距離參考。要改以「中正大學校門口」計算嗎？'}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={onConfirmSwitchToGateOrigin}
              data-testid="out-of-area-switch-gate-btn"
            >
              {msg.map.outOfAreaSwitchGate}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={onDismissOutOfArea}
              data-testid="out-of-area-keep-btn"
            >
              {msg.map.outOfAreaKeep}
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
          <span className="font-medium text-warning">
            {locale === 'en'
              ? 'Some map tiles failed to load — restaurant pins remain available.'
              : health.message}
          </span>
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
              <h2 className="text-base font-semibold text-ink">{msg.map.fallbackTitle}</h2>
              <p className="text-xs leading-relaxed text-ink-secondary">
                {locale === 'en'
                  ? msg.map.fallbackDesc
                  : (health.message ?? FAILURE_MESSAGES.init_failed)}
              </p>
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              <Button variant="primary" size="sm" onClick={handleRetry} data-testid="map-retry-btn">
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{msg.map.fallbackRetry}</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={onSwitchToListMode}
                data-testid="map-fallback-list-btn"
              >
                <List className="h-3.5 w-3.5" />
                <span>{msg.map.fallbackSwitchList}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default CampusMap;
