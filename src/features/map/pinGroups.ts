import type { Restaurant, Coordinates } from '../restaurants/data/schema';

type Group = { x: number; y: number; shops: Restaurant[]; center: Coordinates };

// Merge the closest pair first so a row of shops cannot chain into one giant group.
// Only display centres move. The selected pin stays at its original coordinate.
export function pinGroups(
  shops: readonly Restaurant[],
  selected: string | null,
  project: (point: Coordinates) => { x: number; y: number },
) {
  const groups: Group[] = [...shops]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((shop) => {
      const { x, y } = project(shop.coordinates);
      return { x, y, shops: [shop], center: shop.coordinates };
    });
  while (groups.length > 1) {
    let best = 52 ** 2,
      left = -1,
      right = -1;
    for (let i = 0; i < groups.length; i++) {
      const a = groups[i]!;
      for (let j = i + 1; j < groups.length; j++) {
        const b = groups[j]!;
        const d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
        if (d < best) {
          best = d;
          left = i;
          right = j;
        }
      }
    }
    if (left < 0) break;
    const a = groups[left]!,
      b = groups[right]!;
    const members = a.shops.concat(b.shops);
    const center = members.find((s) => s.id === selected)?.coordinates ?? {
      lat: (a.center.lat * a.shops.length + b.center.lat * b.shops.length) / members.length,
      lng: (a.center.lng * a.shops.length + b.center.lng * b.shops.length) / members.length,
    };
    const { x, y } = project(center);
    groups[left] = { x, y, center, shops: members };
    groups.splice(right, 1);
  }
  return groups;
}
