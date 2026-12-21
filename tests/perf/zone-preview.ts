import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import rawDiningZones from '@data/dining-zones.json';
import rawRestaurants from '@data/restaurants.json';
import { buildMinimalMapStyle } from '@/features/map/styleBuilder';
import { DEFAULT_TILE_SOURCE } from '@/features/map/tileSource';

const ZONE_COLORS: Record<string, { fill: string; stroke: string }> = {
  xiaochi: { fill: '#2563EB', stroke: '#1D4ED8' },
  zhongchi: { fill: '#DC2626', stroke: '#B91C1C' },
  dachi: { fill: '#EA580C', stroke: '#C2410C' },
};

const container = document.getElementById('map');
if (container) {
  const map = new maplibregl.Map({
    container,
    style: buildMinimalMapStyle('light', DEFAULT_TILE_SOURCE),
    center: [120.4712, 23.5572],
    zoom: 15.5,
    attributionControl: false,
    localIdeographFontFamily: "'PingFang TC', 'Noto Sans TC', sans-serif",
  });

  map.addControl(
    new maplibregl.AttributionControl({
      compact: false,
      customAttribution: DEFAULT_TILE_SOURCE.attribution,
    }),
    'bottom-right',
  );

  map.on('load', () => {
    const polygonFeatures = rawDiningZones.map((zone) => {
      const colors = ZONE_COLORS[zone.zoneId] ?? { fill: '#64748B', stroke: '#475569' };
      return {
        type: 'Feature' as const,
        geometry: zone.geometry,
        properties: {
          zoneId: zone.zoneId,
          name: zone.name,
          fill: colors.fill,
          stroke: colors.stroke,
        },
      };
    });

    const lineFeatures = rawDiningZones
      .filter((z) => z.corridorLine)
      .map((zone) => {
        const colors = ZONE_COLORS[zone.zoneId] ?? { fill: '#64748B', stroke: '#475569' };
        return {
          type: 'Feature' as const,
          geometry: zone.corridorLine!,
          properties: {
            zoneId: zone.zoneId,
            stroke: colors.stroke,
          },
        };
      });

    const labelFeatures = rawDiningZones.map((zone) => {
      const colors = ZONE_COLORS[zone.zoneId] ?? { fill: '#64748B', stroke: '#475569' };
      return {
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [zone.labelCoordinates.lng, zone.labelCoordinates.lat],
        },
        properties: {
          name: zone.name,
          stroke: colors.stroke,
        },
      };
    });

    const restaurantFeatures = (Array.isArray(rawRestaurants) ? rawRestaurants : []).map(
      (r: { name: string; zone: string; coordinates: { lng: number; lat: number } }) => ({
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [r.coordinates.lng, r.coordinates.lat],
        },
        properties: {
          name: r.name,
          zone: r.zone,
          color: ZONE_COLORS[r.zone]?.stroke ?? '#334155',
        },
      }),
    );

    map.addSource('dev-zones-poly', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: polygonFeatures },
    });
    map.addSource('dev-zones-line', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: lineFeatures },
    });
    map.addSource('dev-zones-label', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: labelFeatures },
    });
    map.addSource('dev-restaurants', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: restaurantFeatures },
    });

    map.addLayer({
      id: 'dev-zones-fill',
      type: 'fill',
      source: 'dev-zones-poly',
      paint: {
        'fill-color': ['get', 'fill'],
        'fill-opacity': 0.18,
      },
    });

    map.addLayer({
      id: 'dev-zones-outline',
      type: 'line',
      source: 'dev-zones-poly',
      paint: {
        'line-color': ['get', 'stroke'],
        'line-width': 3,
      },
    });

    map.addLayer({
      id: 'dev-zones-corridor',
      type: 'line',
      source: 'dev-zones-line',
      paint: {
        'line-color': ['get', 'stroke'],
        'line-width': 4,
        'line-dasharray': [2, 1.5],
      },
    });

    map.addLayer({
      id: 'dev-restaurants-dots',
      type: 'circle',
      source: 'dev-restaurants',
      paint: {
        'circle-radius': 5.5,
        'circle-color': ['get', 'color'],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#FFFFFF',
      },
    });

    map.addLayer({
      id: 'dev-restaurants-labels',
      type: 'symbol',
      source: 'dev-restaurants',
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 11,
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': '#0F172A',
        'text-halo-color': '#FFFFFF',
        'text-halo-width': 2,
      },
    });

    map.addLayer({
      id: 'dev-zones-title',
      type: 'symbol',
      source: 'dev-zones-label',
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 16,
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': ['get', 'stroke'],
        'text-halo-color': '#FFFFFF',
        'text-halo-width': 2.5,
      },
    });
  });

  map.on('idle', () => {
    container.dataset.previewReady = 'true';
  });
}
