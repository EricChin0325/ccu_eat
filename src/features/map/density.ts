import type { RestaurantFeatureCollection } from '../restaurants/data/restaurantRepository';
type Feature = RestaurantFeatureCollection['features'][number];
type XY = { x: number; y: number };
type Box = [number, number, number, number];
const width = (name: string) =>
  Array.from(name).reduce((s, c) => s + (c.charCodeAt(0) > 255 ? 14 : 10), 0);
const intersects = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

// Fixed anchors keep panning, list sorting and filtering from shifting unrelated pins.
export function layoutPins(
  data: RestaurantFeatureCollection,
  project: (pair: [number, number]) => XY,
  zoom: number,
  viewportWidth = Infinity,
) {
  const priority = (f: Feature) =>
    Number(f.properties.isSelected) * 2 + Number(f.properties.isFavorite);
  const sorted = [...data.features].sort(
    (a, b) => priority(b) - priority(a) || a.properties.id.localeCompare(b.properties.id),
  );
  const groups: (XY & { f: Feature; ids: string[] })[] = [];
  for (const f of sorted) {
    const { x, y } = project(f.geometry.coordinates);
    const near = groups.find(
      (g) => (g.x - x) ** 2 + (g.y - y) ** 2 < (g.f.properties.isSelected ? 25 : 14) ** 2,
    );
    if (near) near.ids.push(f.properties.id);
    else groups.push({ x, y, f, ids: [f.properties.id] });
  }
  // Count chips need more room than dots. Merge only when the chips would touch.
  for (let i = 0; i < groups.length; i++) {
    const a = groups[i]!;
    if (a.ids.length === 1) continue;
    for (let j = groups.length - 1; j > i; j--) {
      const b = groups[j]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) < (b.ids.length > 1 ? 23 : 18)) {
        a.ids.push(...b.ids);
        groups.splice(j, 1);
      }
    }
  }
  const reserved: Box[] = groups.map(({ x, y, ids }) => {
    const r = ids.length > 1 ? 11 : 7;
    return [x - r, y - r, x + r, y + r];
  });
  const features = groups.map(({ x, y, f, ids }, i) => {
    const p = f.properties;
    let leftSide = false;
    let tier = ids.length > 1 ? 'group' : 'dot';
    if (p.isSelected || (ids.length === 1 && (zoom >= 14.6 || sorted.length <= 5))) {
      for (const detail of [true, false]) {
        if (detail && !p.isSelected && (zoom < 15.4 || !p.hasPrice)) continue;
        const w = Math.max(
          width(detail ? p.displayName : p.shortName),
          detail ? width(p.priceLabel) : 0,
        );
        const side = p.isSelected ? 20 : 15;
        const top = y - (p.isSelected ? 52 : detail ? 41 : 36);
        const candidates: Box[] = [
          [x - side, top, x + w + 25, y + 4],
          [x - w - 25, top, x + side, y + 4],
        ];
        const costs = candidates.map((box) => {
          const outside = Number(
            Number.isFinite(viewportWidth) && (box[0] < 0 || box[2] > viewportWidth),
          );
          return (
            outside * 100 + reserved.filter((other, j) => i !== j && intersects(box, other)).length
          );
        });
        const pos = costs[1]! < costs[0]! ? 1 : 0;
        if (p.isSelected || costs[pos] === 0) {
          leftSide = pos === 1;
          reserved[i] = candidates[pos]!;
          tier = p.isSelected ? 'selected' : detail ? 'detail' : 'name';
          break;
        }
      }
    }
    return {
      ...f,
      properties: { ...p, leftSide, tier, members: ids.join('|'), count: ids.length },
    };
  });
  return { ...data, features };
}

export function nearbyIds(
  features: ReturnType<typeof layoutPins>['features'],
  project: (pair: [number, number]) => XY,
  point: XY,
) {
  const ids: string[] = [];
  for (const f of features) {
    const { x, y } = project(f.geometry.coordinates);
    const { tier, members } = f.properties;
    const offset = tier === 'selected' ? 20 : tier === 'name' || tier === 'detail' ? 14 : 0;
    if (Math.hypot(point.x - x, point.y - y + offset) <= 22) ids.push(...members.split('|'));
  }
  return ids;
}
