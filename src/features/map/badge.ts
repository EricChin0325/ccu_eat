import type maplibregl from 'maplibre-gl';
export function badge(map: maplibregl.Map, count: number) {
  const id = 'ccu-count-' + count;
  if (!map.hasImage(id)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 88;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(2, 2);
    ctx.beginPath();
    ctx.arc(22, 22, 14, 0, 2 * Math.PI);
    ctx.fillStyle = '#c23e37';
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
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(String(count), 22, 22.5);
    map.addImage(id, ctx.getImageData(0, 0, 88, 88), { pixelRatio: 2 });
  }
  return id;
}
