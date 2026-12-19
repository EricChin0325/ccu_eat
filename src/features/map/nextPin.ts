import type { Restaurant } from '../restaurants/data/schema';
import { haversineDistanceMeters } from '../routing/campusOverlay';

// 同址地標可能只有公分級尾差。僅輪選可見店家，保留各自的導航座標。
export function nextPin(visible: readonly Restaurant[], id: string, selected: string | null) {
  const point = visible.find((r) => r.id === id)?.coordinates;
  if (!point) return id;
  const group = visible.filter((r) => haversineDistanceMeters(r.coordinates, point) < 0.1);
  const index = group.findIndex((r) => r.id === selected);
  return group.length > 1 ? group[(index + 1) % group.length]!.id : id;
}
