import type maplibregl from 'maplibre-gl';
export function badge(map: maplibregl.Map, count: number) {
  const id = 'ccu-count-' + count;
  if (map.hasImage(id)) return;
  const c = document.createElement('canvas');
  const w = count > 10 ? 28 : 21;
  c.width = w * 2;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.scale(2, 2);
  ctx.beginPath();
  ctx.roundRect(1, 1, w - 2, 14, 5);
  ctx.fillStyle = '#b43630';
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.fillStyle = 'white';
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('+' + (count - 1), w / 2, 8.5);
  map.addImage(id, ctx.getImageData(0, 0, c.width, c.height), { pixelRatio: 2 });
}
