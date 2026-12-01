export interface MapTileSourceConfig {
  id: string;
  name: string;
  vectorUrl: string;
  glyphsUrl: string;
  attribution: string;
  licenseNote: string;
}

/**
 * Simple replaceable vector tile source abstraction (ADR-003).
 * Swapping to self-hosted PMTiles or another OpenMapTiles-compatible provider requires editing only this config.
 */
export const DEFAULT_TILE_SOURCE: MapTileSourceConfig = {
  id: 'openfreemap-planet',
  name: 'OpenFreeMap (OpenMapTiles Schema)',
  vectorUrl: 'https://tiles.openfreemap.org/planet',
  glyphsUrl: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  attribution:
    '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">&copy; OpenStreetMap contributors</a>',
  licenseNote:
    'OpenFreeMap (MIT), OpenMapTiles Schema (CC BY 4.0 / BSD-3-Clause), OpenStreetMap Data (ODbL).',
};

/**
 * Default camera centered on National Chung Cheng University & surrounding campus dining zone.
 */
export const CCU_DEFAULT_VIEWPORT = {
  center: [120.4722, 23.5614] as [number, number],
  zoom: 15.2,
};

export const CCU_MAP_BOUNDS: [[number, number], [number, number]] = [
  [120.42, 23.52],
  [120.53, 23.61],
];
