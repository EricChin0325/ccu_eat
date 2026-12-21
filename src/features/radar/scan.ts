export const scanTiming = { first: 1400, again: 940, restore: 360 };

export function phases(duration: number) {
  return duration === scanTiming.again
    ? { intro: 440, settle: 140, travel: 420 }
    : { intro: 560, settle: 160, travel: 520 };
}

type Point = { x: number; y: number };

// World pixels at zoom zero (MapLibre 512px tile space), independent of bearing/padding.
export function worldPoint([lng, lat]: [number, number]): Point {
  return {
    x: 512 * (lng / 360 + 0.5),
    y: 256 * (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI),
  };
}

export function lngLatFromWorld({ x, y }: Point): [number, number] {
  return [(x / 512 - 0.5) * 360, (Math.atan(Math.sinh(Math.PI * (1 - y / 256))) * 180) / Math.PI];
}

export function scanFrame(points: Point[], width: number, height: number) {
  const mid = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const x = mid(points.map((p) => p.x));
  const y = mid(points.map((p) => p.y));
  const radius = Math.max(24, Math.min(width / 2 - 14, height / 2 - Math.min(64, height * 0.14)));
  const extent = Math.max(...points.map((p) => Math.hypot(p.x - x, p.y - y)));
  const zoom = Math.min(16.2, Math.log2((radius - 10) / extent));
  const center = lngLatFromWorld({ x, y });
  return { x, y, zoom, center, radius };
}

/**
 * Matches CampusMap's Scheme B `ccu-dot` circle-radius interpolation exactly:
 * zoom <= 13.5 -> radius 3.6 (7.2px), 15.5 -> 4.2 (8.4px), >= 17.5 -> 4.8 (9.6px).
 */
export function radarDotDiameterForZoom(zoom: number): number {
  const clamped = Math.max(13.5, Math.min(17.5, zoom));
  const radius = 3.6 + ((clamped - 13.5) / 4) * 1.2;
  return Number((radius * 2).toFixed(2));
}

/**
 * Computes an unpadded map center `[lng, lat]` that places `target` visually shifted
 * upward by `shiftUpPx` pixels at `zoom`. Using an unpadded center avoids MapLibre
 * padding jumps when QuickPreviewCard later closes.
 */
export function computeUnpaddedFocusCenter(
  target: [number, number],
  zoom: number,
  shiftUpPx: number,
): [number, number] {
  const p = worldPoint(target);
  const scale = 2 ** zoom;
  return lngLatFromWorld({
    x: p.x,
    y: p.y + shiftUpPx / scale,
  });
}

// Clockwise, starting at 12 o'clock, just like the CSS conic gradient.
export function sweepFraction(dx: number, dy: number) {
  if (!dx && !dy) return 0;
  return (Math.atan2(dx, -dy) / (Math.PI * 2) + 1) % 1;
}
