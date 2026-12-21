export const scanTiming = { first: 1450, again: 930, restore: 500 };
export function phases(duration: number) {
  return duration === scanTiming.again
    ? { intro: 320, settle: 150, travel: 390 }
    : { intro: 610, settle: 180, travel: 510 };
}

type Point = { x: number; y: number };

// World pixels at zoom zero, independent of the current map bearing/padding.
export function worldPoint([lng, lat]: [number, number]): Point {
  return {
    x: 512 * (lng / 360 + 0.5),
    y: 256 * (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI),
  };
}

export function scanFrame(points: Point[], width: number, height: number) {
  const mid = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const x = mid(points.map((p) => p.x));
  const y = mid(points.map((p) => p.y));
  const radius = Math.max(24, Math.min(width / 2 - 14, height / 2 - Math.min(59, height * 0.16)));
  const extent = Math.max(...points.map((p) => Math.hypot(p.x - x, p.y - y)));
  const zoom = Math.min(16.2, Math.log2((radius - 10) / extent));
  const center: [number, number] = [
    (x / 512 - 0.5) * 360,
    (Math.atan(Math.sinh(Math.PI * (1 - y / 256))) * 180) / Math.PI,
  ];
  return { x, y, zoom, center, radius };
}

// Clockwise, starting at 12 o'clock, just like the CSS conic gradient.
export function sweepFraction(dx: number, dy: number) {
  if (!dx && !dy) return 0;
  return (Math.atan2(dx, -dy) / (Math.PI * 2) + 1) % 1;
}
