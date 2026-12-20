import type { RestaurantFeatureCollection } from '../restaurants/data/restaurantRepository';
type Feature = RestaurantFeatureCollection['features'][number];
type XY = { x: number; y: number };
type Box = [number, number, number, number];
type Group = XY & { f: Feature; ids: string[] };
const intersects = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const width = (name: string) =>
  Array.from(name).reduce(
    (n, c) =>
      n + (c.charCodeAt(0) > 255 ? 13.4 : /[il .’]/.test(c) ? 4 : /[MW]/.test(c) ? 12 : 8.4),
    0,
  );
const directions = [
  [1, 0],
  [-1, 0],
  [0, -1],
  [0, 1],
  [1, -1],
  [-1, -1],
  [1, 1],
  [-1, 1],
] as const;

export function layoutPins(
  data: RestaurantFeatureCollection,
  project: (p: [number, number]) => XY,
  _zoom: number,
  viewportWidth = Infinity,
  viewportHeight = Infinity,
) {
  const priority = (f: Feature) =>
    Number(f.properties.isSelected) * 8 +
    Number(f.properties.isFavorite) * 4 +
    Number(f.properties.hasPrice);
  const sorted = [...data.features].sort(
    (a, b) =>
      priority(b) - priority(a) ||
      width(a.properties.displayName) - width(b.properties.displayName) ||
      a.properties.id.localeCompare(b.properties.id),
  );
  // Only merge visually inseparable anchors. Never use the touch radius here.
  const groups: Group[] = [];
  for (const f of sorted) {
    const { x, y } = project(f.geometry.coordinates);
    const near = groups.find((g) => (g.x - x) ** 2 + (g.y - y) ** 2 < 9 ** 2);
    if (near) near.ids.push(f.properties.id);
    else groups.push({ x, y, f, ids: [f.properties.id] });
  }
  const rank = (g: Group) => priority(g.f) + Number(g.ids.length > 1) * 2;
  groups.sort((a, b) => rank(b) - rank(a));
  const boxes: Box[] = groups.map(({ x, y }) => [x - 5, y - 5, x + 5, y + 5]);
  // Keep labels clear of the persistent map controls.
  if (Number.isFinite(viewportWidth)) {
    boxes.push(
      [0, 0, Math.min(310, viewportWidth), 90],
      [viewportWidth - 120, 0, viewportWidth, 54],
    );
    if (viewportWidth >= 500)
      boxes.push([viewportWidth - 54, viewportHeight - 144, viewportWidth, viewportHeight]);
  }
  function place(g: Group, i: number) {
    const { f, x, y, ids } = g,
      p = f.properties,
      selected = p.isSelected;
    const plain = { tier: 'dot', pin: false, title: '', dx: 0, dy: 0, bx: 0, by: 0 };
    if (
      Number.isFinite(viewportWidth) &&
      (x < 0 || x > viewportWidth || y < 0 || y > viewportHeight)
    )
      return plain;
    const full = p.displayName.endsWith('…') ? p.name : p.displayName;
    const names = [
      ...new Set([full, full.replace(/（[^）]*店）$/, '').trim(), p.shortName]),
    ].filter(Boolean);
    const badgeWidth = ids.length > 1 ? (ids.length > 10 ? 28 : 21) : 0;
    const free = (box: Box) => !boxes.some((a, j) => i !== j && intersects(box, a));
    const inside = ([l, t, r, b]: Box) =>
      (!Number.isFinite(viewportWidth) || (l >= 2 && r <= viewportWidth - 2)) &&
      (!Number.isFinite(viewportHeight) || (t >= 2 && b <= viewportHeight - 2));
    for (const price of p.hasPrice ? [true, false] : [false]) {
      for (const title of names) {
        const w = Math.ceil(Math.max(width(title), price ? width(p.priceLabel) * 0.88 : 0)) + 4,
          h = price ? 32 : 19;
        for (const pin of [true, false]) {
          const r = pin ? (selected ? 17 : 11) : 5;
          const top = pin ? (selected ? 44 : 27) : 5;
          const icon: Box = [x - r, y - top, x + r, y + (pin ? 1 : 5)];
          if (!selected && (!free(icon) || (pin && !inside(icon)))) continue;
          for (const [a, b] of directions) {
            const dx = a * (r + 3 + w / 2 + (a < 0 ? badgeWidth : 0));
            const dy =
              b === 0
                ? pin
                  ? selected
                    ? -25
                    : -15
                  : 0
                : b < 0
                  ? -top - h / 2 - 2
                  : icon[3] - y + h / 2 + 2;
            const text: Box = [
              x + dx - w / 2 - 1,
              y + dy - h / 2,
              x + dx + w / 2 + badgeWidth + 1,
              y + dy + h / 2,
            ];
            if (!selected && (!inside(text) || !free(text))) continue;
            if (selected && a === 1 && !inside(text) && x > viewportWidth / 2) continue;
            boxes[i] = icon;
            boxes.push(text);
            return {
              tier: selected ? 'selected' : price ? 'detail' : 'name',
              pin,
              title,
              dx,
              dy,
              bx: dx + w / 2 + badgeWidth / 2,
              by: dy - (price ? 7 : 0),
            };
          }
        }
      }
    }
    // If even a compact name will not fit, try to disclose companions beside the dot.
    if (badgeWidth) {
      for (const [a, b] of directions) {
        const bx = a * (6 + badgeWidth / 2),
          by = b * 14;
        const tag: Box = [x + bx - badgeWidth / 2, y + by - 8, x + bx + badgeWidth / 2, y + by + 8];
        if (inside(tag) && free(tag)) {
          boxes.push(tag);
          return { ...plain, bx, by };
        }
      }
    }
    return plain;
  }
  const features = groups.map((g, i) => {
    const label = place(g, i);
    const size = g.f.properties.isSelected ? 13 : 12.5;
    return {
      ...g.f,
      properties: {
        ...g.f.properties,
        ...label,
        showBadge: g.ids.length > 1 && (label.tier !== 'dot' || !!label.bx || !!label.by),
        offset: [label.dx / size, label.dy / size],
        badgeOffset: [label.bx, label.by],
        members: g.ids.join('|'),
        count: g.ids.length,
      },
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
    const { tier, pin, members } = f.properties;
    const offset = tier === 'selected' ? 20 : pin ? 14 : 0;
    if (Math.hypot(point.x - x, point.y - y + offset) <= 22) ids.push(...members.split('|'));
  }
  return ids;
}
