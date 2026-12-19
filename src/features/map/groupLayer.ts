import type maplibregl from 'maplibre-gl';
import { pinGroups } from './pinGroups';

export const GROUP_LAYER = 'ccu-shop-groups';
export type PinGroup = ReturnType<typeof pinGroups>[number];

function badge(map: maplibregl.Map, count: number) {
  const id = 'ccu-count-' + count;
  if (!map.hasImage(id)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 88;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(2, 2);
    ctx.beginPath();
    ctx.arc(22, 22, 17, 0, 2 * Math.PI);
    ctx.fillStyle = '#bf4037';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#0005';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.stroke();
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(String(count), 22, 22.5);
    map.addImage(id, ctx.getImageData(0, 0, 88, 88), { pixelRatio: 2 });
  }
  return id;
}

export function drawGroups(map: maplibregl.Map, groups: PinGroup[], selected: string | null) {
  const data: maplibregl.GeoJSONSourceSpecification['data'] = {
    type: 'FeatureCollection',
    features: groups.map(({ shops, center }) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [center.lng, center.lat] },
      properties: {
        anchor: shops[0]!.id,
        badge: badge(map, shops.length),
        active: shops.some((s) => s.id === selected),
      },
    })),
  };
  const source = map.getSource(GROUP_LAYER) as maplibregl.GeoJSONSource | undefined;
  if (source) source.setData(data);
  else map.addSource(GROUP_LAYER, { type: 'geojson', data });
  if (!map.getLayer(GROUP_LAYER))
    map.addLayer({
      id: GROUP_LAYER,
      type: 'symbol',
      source: GROUP_LAYER,
      layout: {
        'icon-image': ['get', 'badge'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': false,
        'icon-size': ['case', ['get', 'active'], 0.72, 1],
        'icon-offset': ['case', ['get', 'active'], ['literal', [-29, -40]], ['literal', [0, -14]]],
      },
    });
}
