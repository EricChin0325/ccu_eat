import type { StyleSpecification } from 'maplibre-gl';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import lightStyleJson from './styles/lightStyle.json';
import darkStyleJson from './styles/darkStyle.json';
import { DEFAULT_TILE_SOURCE, type MapTileSourceConfig } from './tileSource';

const DISALLOWED_SOURCE_LAYERS = new Set([
  'poi',
  'housenumber',
  'aerodrome_label',
  'mountain_peak',
]);

const DISALLOWED_LAYER_ID_PATTERN = /(^|[-_])(poi|shop|attraction|housenumber)([-_]|$)/i;

/**
 * Defensive pure filter that strips irrelevant commercial POIs and clutter layers
 * from any OpenMapTiles-compatible MapLibre style without relying on brittle remote layer IDs.
 */
export function stripIrrelevantPoiLayers(style: StyleSpecification): StyleSpecification {
  const filteredLayers = style.layers.filter((layer) => {
    const sourceLayer = 'source-layer' in layer ? layer['source-layer'] : undefined;
    if (typeof sourceLayer === 'string' && DISALLOWED_SOURCE_LAYERS.has(sourceLayer)) {
      return false;
    }
    if (DISALLOWED_LAYER_ID_PATTERN.test(layer.id)) {
      return false;
    }
    return true;
  });

  return {
    ...style,
    layers: filteredLayers,
  };
}

/**
 * Builds the version-controlled minimalist light or dark MapLibre style,
 * injecting the replaceable tile source config & mandatory attributions.
 */
export function buildMinimalMapStyle(
  theme: ResolvedTheme,
  tileSource: MapTileSourceConfig = DEFAULT_TILE_SOURCE,
): StyleSpecification {
  const baseStyle = (theme === 'dark' ? darkStyleJson : lightStyleJson) as StyleSpecification;
  const cloned = structuredClone(baseStyle);

  cloned.glyphs = tileSource.glyphsUrl;

  if (cloned.sources && 'openmaptiles' in cloned.sources) {
    const vectorSource = cloned.sources.openmaptiles;
    if (vectorSource && vectorSource.type === 'vector') {
      vectorSource.url = tileSource.vectorUrl;
      vectorSource.attribution = tileSource.attribution;
    }
  }

  return stripIrrelevantPoiLayers(cloned);
}
