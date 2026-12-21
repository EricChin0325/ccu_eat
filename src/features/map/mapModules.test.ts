import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { MapErrorTracker } from './mapHealth';
import { buildMinimalMapStyle, stripIrrelevantPoiLayers } from './styleBuilder';
import { DEFAULT_TILE_SOURCE } from './tileSource';

describe('map styleBuilder', () => {
  it('builds light and dark minimalist styles with mandatory attributions and zero POI layers', () => {
    const light = buildMinimalMapStyle('light');
    const dark = buildMinimalMapStyle('dark');

    expect(light.version).toBe(8);
    expect(dark.version).toBe(8);
    expect(light.layers.some((l) => 'source-layer' in l && l['source-layer'] === 'poi')).toBe(
      false,
    );
    expect(dark.layers.some((l) => 'source-layer' in l && l['source-layer'] === 'poi')).toBe(false);

    // Retains roads, alleys, footpaths, and buildings
    const lightLayerIds = light.layers.map((l) => l.id);
    expect(lightLayerIds).toContain('building-footprint');
    expect(lightLayerIds).toContain('road-footpath');
    expect(lightLayerIds).toContain('road-service-alley');
    expect(lightLayerIds).toContain('road-primary');

    // Retains mandatory OpenFreeMap / OpenMapTiles / OpenStreetMap attribution
    const lightSource = light.sources.openmaptiles;
    expect(lightSource && lightSource.type === 'vector' ? lightSource.attribution : '').toContain(
      'OpenStreetMap',
    );
    expect(lightSource && lightSource.type === 'vector' ? lightSource.attribution : '').toContain(
      'OpenMapTiles',
    );
    expect(lightSource && lightSource.type === 'vector' ? lightSource.attribution : '').toContain(
      'OpenFreeMap',
    );
  });

  it('strips irrelevant POI and housenumber layers from arbitrary third-party styles', () => {
    const noisyStyle: StyleSpecification = {
      version: 8,
      sources: {
        openmaptiles: {
          type: 'vector',
          url: DEFAULT_TILE_SOURCE.vectorUrl,
        },
      },
      layers: [
        { id: 'background', type: 'background' },
        { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building' },
        { id: 'poi_label', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi' },
        { id: 'shop-icons', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place' },
        {
          id: 'housenumber',
          type: 'symbol',
          source: 'openmaptiles',
          'source-layer': 'housenumber',
        },
      ],
    };

    const cleaned = stripIrrelevantPoiLayers(noisyStyle);
    expect(cleaned.layers.map((l) => l.id)).toEqual(['background', 'building']);
  });
});

describe('MapErrorTracker', () => {
  it('keeps map active (degraded) for isolated transient tile failures', () => {
    const tracker = new MapErrorTracker({ threshold: 4, windowMs: 10_000 });
    const first = tracker.recordMapError(new Error('Tile 404'), {
      isStyleLoaded: true,
      isOnline: true,
      now: 1000,
    });
    expect(first.status).toBe('degraded');
    expect(first.reason).toBeNull();
    expect(first.transientTileErrors).toBe(1);
  });

  it('escalates to unavailable when tile failures persist above threshold', () => {
    const tracker = new MapErrorTracker({ threshold: 3, windowMs: 10_000 });
    tracker.recordMapError(new Error('Tile 503'), {
      isStyleLoaded: true,
      isOnline: true,
      now: 100,
    });
    tracker.recordMapError(new Error('Tile 503'), {
      isStyleLoaded: true,
      isOnline: true,
      now: 200,
    });
    const third = tracker.recordMapError(new Error('Tile 503'), {
      isStyleLoaded: true,
      isOnline: true,
      now: 300,
    });
    expect(third.status).toBe('unavailable');
    expect(third.reason).toBe('tiles_unavailable');
  });

  it('immediately flags style load failure and offline network failure as unavailable', () => {
    const tracker = new MapErrorTracker();
    const offline = tracker.recordMapError(new Error('Failed to fetch'), {
      isStyleLoaded: true,
      isOnline: false,
    });
    expect(offline.status).toBe('unavailable');
    expect(offline.reason).toBe('network_offline');

    const styleFail = tracker.recordMapError(
      { message: 'Failed to fetch', url: 'https://tiles.openfreemap.org/planet' },
      { isStyleLoaded: false, isOnline: true },
    );
    expect(styleFail.status).toBe('unavailable');
    expect(styleFail.reason).toBe('style_load_failed');
  });
});

describe('computeRestaurantFocusCamera', () => {
  it('zooms overview camera smoothly to street-readable 16.5 while never zooming out closer views', async () => {
    const { computeRestaurantFocusCamera, FOCUS_MIN_ZOOM, FOCUS_DURATION_MS } =
      await import('./focusCamera');

    const overviewPlan = computeRestaurantFocusCamera({
      currentZoom: 14.6,
      isDesktop: false,
      mapHeightPx: 550,
      bottomInsetPx: 264,
      reducedMotion: false,
    });
    expect(overviewPlan.zoom).toBe(FOCUS_MIN_ZOOM);
    expect(overviewPlan.duration).toBe(FOCUS_DURATION_MS);
    expect(overviewPlan.padding.bottom).toBeGreaterThanOrEqual(240);
    expect(overviewPlan.padding.top).toBeGreaterThanOrEqual(48);

    const alreadyZoomedPlan = computeRestaurantFocusCamera({
      currentZoom: 17.3,
      isDesktop: true,
      mapHeightPx: 747,
      bottomInsetPx: 0,
      reducedMotion: false,
    });
    // Preserves higher user zoom instead of zooming back out
    expect(alreadyZoomedPlan.zoom).toBe(17.3);
    // Accounts for bottom desktop QuickPreviewCard clearance
    expect(alreadyZoomedPlan.padding.bottom).toBe(250);

    const reducedPlan = computeRestaurantFocusCamera({
      currentZoom: 14.6,
      isDesktop: false,
      mapHeightPx: 550,
      bottomInsetPx: 250,
      reducedMotion: true,
    });
    expect(reducedPlan.duration).toBe(0);
  });
});
