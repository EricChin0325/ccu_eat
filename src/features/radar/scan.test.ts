import { it, expect } from 'vitest';
import { loadProductionRestaurants } from '../restaurants/data/restaurantRepository';
import { scanFrame, worldPoint, sweepFraction } from './scan';

it.each([
  [320, 260],
  [375, 335],
  [390, 512],
  [768, 692],
  [454, 390],
  [890, 800],
])('整個餐廳點位都落在雷達與可見範圍內 %ix%i', (w, h) => {
  const points = loadProductionRestaurants().restaurants.map(({ coordinates: c }) =>
    worldPoint([c.lng, c.lat]),
  );
  const frame = scanFrame(points, w, h);
  const center = worldPoint(frame.center);
  expect(frame.radius).toBeLessThan(Math.min(w, h) / 2);
  expect(frame.zoom).toBeGreaterThanOrEqual(12.5);
  for (const p of points)
    expect(Math.hypot(p.x - center.x, p.y - center.y) * 2 ** frame.zoom + 6).toBeLessThan(
      frame.radius,
    );
});
it('十二點鐘開始順時針掃過，重合位置仍可穩定取景', () => {
  expect(
    [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, 0],
    ].map(([x, y]) => sweepFraction(x!, y!)),
  ).toEqual([0, 0.25, 0.5, 0.75, 0]);
  const p = worldPoint([120.47, 23.55]);
  expect(scanFrame([p, p], 390, 512).zoom).toBe(16.2);
});
