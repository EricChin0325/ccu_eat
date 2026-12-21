import type { RestaurantFeatureCollection } from '../restaurants/data/restaurantRepository';

type Feature = RestaurantFeatureCollection['features'][number];
export type XY = { x: number; y: number };
export type ScreenBox = [number, number, number, number];
export type LabelAnchor = 'left' | 'right' | 'top' | 'bottom' | 'center';
export type LabelJustify = 'left' | 'right' | 'center';

type Group = XY & { f: Feature; ids: string[] };

export interface LayoutPinsOptions {
  /** Extra screen-space obstacle boxes (e.g., landmark labels, dining zone labels) to avoid overlapping. */
  obstacles?: readonly ScreenBox[];
}

const intersects = (a: ScreenBox, b: ScreenBox) =>
  a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/**
 * Estimates rendered CSS pixel width for Noto Sans Bold at `fontSize` px (CJK + Latin/digits).
 */
function estimateTextWidth(text: string, fontSize: number): number {
  const scale = fontSize / 12;
  let total = 0;
  for (const ch of Array.from(text)) {
    if (ch.charCodeAt(0) > 255) {
      total += 12.2 * scale;
    } else if (/[ilI1 .,:'’-]/.test(ch)) {
      total += 4.2 * scale;
    } else if (/[MW@]/.test(ch)) {
      total += 10.6 * scale;
    } else {
      total += 7.2 * scale;
    }
  }
  return total;
}

/**
 * Zoom-adaptive breathing padding around labels (CSS px):
 * - Zoomed out (< 14.2): generous breathing room so campus overview stays calm.
 * - Mid overview (14.2–15.4): balanced neighborhood spacing.
 * - Street / dense corridor (>= 15.4): tighter optical clearance for maximum readable price comparison.
 */
function getLabelBreathing(zoom: number): { padX: number; padY: number; fontSize: number } {
  if (zoom < 14.2) {
    return { padX: 11, padY: 7, fontSize: 11.5 };
  }
  if (zoom < 15.4) {
    return { padX: 7, padY: 4.5, fontSize: 12 };
  }
  if (zoom < 16.4) {
    return { padX: 4.5, padY: 2.8, fontSize: 12 };
  }
  return { padX: 4, padY: 2.5, fontSize: 12.5 };
}

/**
 * Cardinal-only directions (right -> left -> bottom -> top) ensure every label
 * physically hugs its restaurant dot with clear alignment and zero ambiguous floating diagonals.
 */
const CARDINAL_SLOTS = [
  { dir: 'right', anchor: 'left' as LabelAnchor, justify: 'left' as LabelJustify },
  { dir: 'left', anchor: 'right' as LabelAnchor, justify: 'right' as LabelJustify },
  { dir: 'bottom', anchor: 'top' as LabelAnchor, justify: 'center' as LabelJustify },
  { dir: 'top', anchor: 'bottom' as LabelAnchor, justify: 'center' as LabelJustify },
] as const;

const SELECTED_SLOTS = [
  { dir: 'right', anchor: 'left' as LabelAnchor, justify: 'left' as LabelJustify },
  { dir: 'left', anchor: 'right' as LabelAnchor, justify: 'right' as LabelJustify },
  { dir: 'bottom', anchor: 'top' as LabelAnchor, justify: 'center' as LabelJustify },
  { dir: 'top', anchor: 'bottom' as LabelAnchor, justify: 'center' as LabelJustify },
] as const;

export function layoutPins(
  data: RestaurantFeatureCollection,
  project: (p: [number, number]) => XY,
  zoom: number,
  viewportWidth = Infinity,
  viewportHeight = Infinity,
  options?: LayoutPinsOptions,
) {
  const { padX, padY, fontSize } = getLabelBreathing(zoom);
  const priceFontSize = fontSize * 0.84;

  const priority = (f: Feature) =>
    Number(f.properties.isSelected) * 16 +
    Number(f.properties.isFavorite) * 8 +
    Number(f.properties.hasPrice) * 2;

  const sorted = [...data.features].sort(
    (a, b) =>
      priority(b) - priority(a) ||
      estimateTextWidth(a.properties.mapName || a.properties.displayName, fontSize) -
        estimateTextWidth(b.properties.mapName || b.properties.displayName, fontSize) ||
      a.properties.id.localeCompare(b.properties.id),
  );

  // Merge only visually inseparable anchors (< 9 CSS px) into a single stacked dot group.
  // Touch hit-testing uses an independent 22px radius so every store stays easily selectable.
  const groups: Group[] = [];
  for (const f of sorted) {
    const { x, y } = project(f.geometry.coordinates);
    const near = groups.find((g) => (g.x - x) ** 2 + (g.y - y) ** 2 < 9 ** 2);
    if (near) near.ids.push(f.properties.id);
    else groups.push({ x, y, f, ids: [f.properties.id] });
  }

  const rank = (g: Group) => priority(g.f) + Number(g.ids.length > 1) * 3;
  groups.sort((a, b) => rank(b) - rank(a));

  // Reserve every restaurant dot footprint BEFORE placing any labels so text never covers a neighbor dot.
  const boxes: ScreenBox[] = groups.map(({ x, y, f, ids }) => {
    if (f.properties.isSelected) {
      // Generous spotlight quiet zone around the full teardrop pin so neighbors never crowd it
      return [x - 22, y - 46, x + 22, y + 6];
    }
    const stacked = ids.length > 1;
    return [x - 6.5, y - 6.5, x + (stacked ? 10 : 6.5), y + (stacked ? 8.5 : 6.5)];
  });

  // Add projected map obstacles (campus landmarks, dining zone labels)
  if (options?.obstacles?.length) {
    for (const obs of options.obstacles) {
      boxes.push(obs);
    }
  }

  // Keep labels clear of persistent top & bottom-right map controls
  if (Number.isFinite(viewportWidth) && Number.isFinite(viewportHeight)) {
    boxes.push(
      [0, 0, Math.min(205, viewportWidth), 58],
      [Math.max(0, viewportWidth - 122), 0, viewportWidth, 58],
    );
    const bottomRightHeight = viewportWidth >= 1024 ? 156 : 74;
    boxes.push([
      Math.max(0, viewportWidth - 60),
      Math.max(0, viewportHeight - bottomRightHeight),
      viewportWidth,
      viewportHeight,
    ]);
  }

  const inside = ([l, t, r, b]: ScreenBox) =>
    (!Number.isFinite(viewportWidth) || (l >= 4 && r <= viewportWidth - 4)) &&
    (!Number.isFinite(viewportHeight) || (t >= 4 && b <= viewportHeight - 4));

  function place(g: Group, i: number) {
    const { f, x, y, ids } = g;
    const p = f.properties;
    const selected = p.isSelected;
    const stacked = ids.length > 1;
    const plain = {
      tier: 'dot' as 'dot' | 'name' | 'detail' | 'selected',
      pin: selected,
      title: '',
      anchor: 'left' as LabelAnchor,
      justify: 'left' as LabelJustify,
      dx: 0,
      dy: 0,
      ox: 0,
      oy: 0,
    };

    if (
      !selected &&
      Number.isFinite(viewportWidth) &&
      Number.isFinite(viewportHeight) &&
      (x < -6 || x > viewportWidth + 6 || y < -6 || y > viewportHeight + 6)
    ) {
      return plain;
    }

    const primaryName = p.mapName || p.displayName;
    const compactName = p.mapShortName || p.shortName || primaryName;
    const names = [...new Set([primaryName, compactName])].filter(Boolean);
    const priceText = p.mapPriceLabel ?? p.priceLabel ?? '';
    const hasPrice = Boolean(p.hasPrice && priceText);

    const free = (box: ScreenBox) => !boxes.some((other, j) => i !== j && intersects(box, other));

    // Selected restaurant: full teardrop pin + always-visible spotlight label with clean side preference
    if (selected) {
      const selFontSize = 13;
      const selPriceSize = selFontSize * 0.85;
      const title = primaryName;
      const titleW = estimateTextWidth(title, selFontSize);
      const priceW = hasPrice ? estimateTextWidth(priceText, selPriceSize) : 0;
      const w = Math.ceil(Math.max(titleW, priceW)) + 4;
      const h = hasPrice ? 31 : 17;

      const preferredOrder =
        Number.isFinite(viewportWidth) && x > viewportWidth * 0.62
          ? [SELECTED_SLOTS[1], SELECTED_SLOTS[0], SELECTED_SLOTS[2], SELECTED_SLOTS[3]]
          : SELECTED_SLOTS;

      for (const slot of preferredOrder) {
        let ox = 0;
        let oy = 0;
        let textBox: ScreenBox;

        if (slot.dir === 'right') {
          ox = 19;
          oy = -23;
          textBox = [x + ox - 4, y + oy - h / 2 - 4, x + ox + w + 8, y + oy + h / 2 + 4];
        } else if (slot.dir === 'left') {
          ox = -19;
          oy = -23;
          textBox = [x + ox - w - 8, y + oy - h / 2 - 4, x + ox + 4, y + oy + h / 2 + 4];
        } else if (slot.dir === 'bottom') {
          ox = 0;
          oy = 6;
          textBox = [x - w / 2 - 6, y + oy - 2, x + w / 2 + 6, y + oy + h + 6];
        } else {
          ox = 0;
          oy = -46;
          textBox = [x - w / 2 - 6, y + oy - h - 6, x + w / 2 + 6, y + oy + 2];
        }

        if (inside(textBox) || slot === preferredOrder[preferredOrder.length - 1]) {
          boxes.push(textBox);
          return {
            tier: 'selected' as const,
            pin: true,
            title,
            anchor: slot.anchor,
            justify: slot.justify,
            dx: ox,
            dy: oy,
            ox: ox / selFontSize,
            oy: oy / selFontSize,
          };
        }
      }
    }

    // Unselected restaurants: uniform brand coral dot (or stacked dot) + tight cardinal label.
    // Prioritize showing Name + Price (even with compact name) before falling back to Name-only.
    const candidates: Array<{ title: string; withPrice: boolean }> = [];
    if (hasPrice) {
      for (const title of names) candidates.push({ title, withPrice: true });
    }
    for (const title of names) candidates.push({ title, withPrice: false });

    const dotLeft = 5.5;
    const dotRight = stacked ? 8.8 : 5.5;
    const dotTop = 5.5;
    const dotBottom = stacked ? 7.5 : 5.5;
    const hGap = 4.5;
    const vGap = 4;

    for (const candidate of candidates) {
      const titleW = estimateTextWidth(candidate.title, fontSize);
      const priceW = candidate.withPrice ? estimateTextWidth(priceText, priceFontSize) : 0;
      const w = Math.ceil(Math.max(titleW, priceW)) + 2;
      const h = candidate.withPrice
        ? Math.ceil(fontSize * 1.15 + priceFontSize * 1.25)
        : Math.ceil(fontSize * 1.3);

      for (const slot of CARDINAL_SLOTS) {
        let ox = 0;
        let oy = 0;
        let textBox: ScreenBox;
        let tightBox: ScreenBox;

        if (slot.dir === 'right') {
          ox = dotRight + hGap;
          oy = 0;
          tightBox = [x + ox, y - h / 2, x + ox + w, y + h / 2];
          textBox = [tightBox[0] - 2, tightBox[1] - padY, tightBox[2] + padX, tightBox[3] + padY];
        } else if (slot.dir === 'left') {
          ox = -(dotLeft + hGap);
          oy = 0;
          tightBox = [x + ox - w, y - h / 2, x + ox, y + h / 2];
          textBox = [tightBox[0] - padX, tightBox[1] - padY, tightBox[2] + 2, tightBox[3] + padY];
        } else if (slot.dir === 'bottom') {
          ox = 0;
          oy = dotBottom + vGap;
          tightBox = [x - w / 2, y + oy, x + w / 2, y + oy + h];
          textBox = [tightBox[0] - padX, tightBox[1] - 1.5, tightBox[2] + padX, tightBox[3] + padY];
        } else {
          ox = 0;
          oy = -(dotTop + vGap);
          tightBox = [x - w / 2, y + oy - h, x + w / 2, y + oy];
          textBox = [tightBox[0] - padX, tightBox[1] - padY, tightBox[2] + padX, tightBox[3] + 1.5];
        }

        if (!inside(tightBox) || !free(textBox)) continue;

        boxes.push(textBox);
        return {
          tier: (candidate.withPrice ? 'detail' : 'name') as 'detail' | 'name',
          pin: false,
          title: candidate.title,
          anchor: slot.anchor,
          justify: slot.justify,
          dx: ox,
          dy: oy,
          ox: ox / fontSize,
          oy: oy / fontSize,
        };
      }
    }

    return plain;
  }

  const features = groups.map((g, i) => {
    const label = place(g, i);
    return {
      ...g.f,
      properties: {
        ...g.f.properties,
        ...label,
        isStacked: g.ids.length > 1,
        offset: [label.ox, label.oy] as [number, number],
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
    const offset = tier === 'selected' || pin ? 18 : 0;
    if (Math.hypot(point.x - x, point.y - y + offset) <= 22) {
      ids.push(...members.split('|'));
    }
  }
  return ids;
}
