import type maplibregl from 'maplibre-gl';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import { formatRestaurantPrice } from '@/features/restaurants/data/restaurantRepository';
import type { Restaurant } from '@/features/restaurants/data/schema';
import {
  buildSharedIconSpriteId,
  formatMapRestaurantName,
  parseMarkerSpriteId,
} from './markerRules';

interface MarkerPalette {
  fill: string;
  stroke: string;
  strokeWidth: number;
  accentColor: string;
  titleColor: string;
  priceColor: string;
  shadowColor: string;
}

function getMarkerPalette(theme: ResolvedTheme, selected: boolean): MarkerPalette {
  if (theme === 'dark') {
    return selected
      ? {
          fill: '#FF6B5E',
          stroke: '#0D1117',
          strokeWidth: 3,
          accentColor: '#111318',
          titleColor: '#111318',
          priceColor: 'rgba(17, 19, 24, 0.84)',
          shadowColor: 'rgba(0, 0, 0, 0.56)',
        }
      : {
          fill: '#161C24',
          stroke: 'rgba(255, 255, 255, 0.24)',
          strokeWidth: 2,
          accentColor: '#FF6B5E',
          titleColor: '#F3F5F8',
          priceColor: '#AEB7C5',
          shadowColor: 'rgba(0, 0, 0, 0.46)',
        };
  }

  return selected
    ? {
        fill: '#DF473D',
        stroke: '#FFFFFF',
        strokeWidth: 3,
        accentColor: '#FFFFFF',
        titleColor: '#FFFFFF',
        priceColor: 'rgba(255, 255, 255, 0.88)',
        shadowColor: 'rgba(15, 23, 42, 0.32)',
      }
    : {
        fill: '#FFFFFF',
        stroke: 'rgba(15, 23, 42, 0.16)',
        strokeWidth: 2,
        accentColor: '#DF473D',
        titleColor: '#14171C',
        priceColor: '#525B68',
        shadowColor: 'rgba(15, 23, 42, 0.18)',
      };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif';

/**
 * Draws a crisp minimalist fork & knife glyph centered inside the simplified restaurant circle icon.
 */
function drawUtensilsGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  const s = size / 24;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, 2.2 * s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Fork (left)
  const fx = -4.2 * s;
  ctx.beginPath();
  ctx.moveTo(fx - 2 * s, -7 * s);
  ctx.lineTo(fx - 2 * s, -1.5 * s);
  ctx.moveTo(fx, -7 * s);
  ctx.lineTo(fx, -1.5 * s);
  ctx.moveTo(fx + 2 * s, -7 * s);
  ctx.lineTo(fx + 2 * s, -1.5 * s);
  ctx.moveTo(fx - 2 * s, -1.5 * s);
  ctx.quadraticCurveTo(fx, 1 * s, fx + 2 * s, -1.5 * s);
  ctx.moveTo(fx, 0.2 * s);
  ctx.lineTo(fx, 7.2 * s);
  ctx.stroke();

  // Knife (right)
  const kx = 4.2 * s;
  ctx.beginPath();
  ctx.moveTo(kx, -7 * s);
  ctx.quadraticCurveTo(kx + 3.4 * s, -3.5 * s, kx + 2.4 * s, 1 * s);
  ctx.lineTo(kx, 1 * s);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(kx + 0.6 * s, -6.5 * s);
  ctx.lineTo(kx + 0.6 * s, 7.2 * s);
  ctx.stroke();

  ctx.restore();
}

/**
 * Tier 1: Simplified circular restaurant icon (`24px` default, `30px` selected) for zoomed-out / dense states.
 */
function createSimplifiedIconImageData(theme: ResolvedTheme, selected: boolean): ImageData | null {
  if (typeof document === 'undefined') return null;

  const scale = 2;
  const palette = getMarkerPalette(theme, selected);
  const diameter = (selected ? 30 : 24) * scale;
  const pad = 7 * scale;
  const width = diameter + pad * 2;
  const height = diameter + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cx = width / 2;
  const cy = height / 2;
  const radius = diameter / 2;

  ctx.save();
  ctx.shadowColor = palette.shadowColor;
  ctx.shadowBlur = (selected ? 9 : 6) * scale;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = (selected ? 2.5 : 1.5) * scale;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = palette.fill;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = palette.strokeWidth;
  ctx.stroke();

  drawUtensilsGlyph(ctx, cx, cy, (selected ? 15 : 12.5) * scale, palette.accentColor);

  return ctx.getImageData(0, 0, width, height);
}

/**
 * Tier 2: Compact single-line restaurant name pill (`27px` tall) for medium zoom (`14.6 <= zoom < 15.4`).
 */
function createCompactNameImageData(
  restaurant: Restaurant,
  theme: ResolvedTheme,
  selected: boolean,
): ImageData | null {
  if (typeof document === 'undefined') return null;

  const scale = 2;
  const palette = getMarkerPalette(theme, selected);
  const label = formatMapRestaurantName(restaurant.name, 10);
  const fontSize = (selected ? 12 : 11.5) * scale;
  const font = `700 ${fontSize}px ${FONT_STACK}`;

  const canvas = document.createElement('canvas');
  const measureCtx = canvas.getContext('2d');
  if (!measureCtx) return null;

  measureCtx.font = font;
  const textWidth = Math.ceil(measureCtx.measureText(label).width);

  const shadowPadX = 6 * scale;
  const shadowPadTop = 4 * scale;
  const shadowPadBottom = 7 * scale;
  const padLeft = 9 * scale;
  const dotRadius = 3 * scale;
  const dotGap = 5.5 * scale;
  const padRight = 9.5 * scale;
  const pillH = (selected ? 29 : 27) * scale;
  const pillW = Math.max(54 * scale, padLeft + dotRadius * 2 + dotGap + textWidth + padRight);

  canvas.width = Math.ceil(pillW + shadowPadX * 2);
  canvas.height = Math.ceil(pillH + shadowPadTop + shadowPadBottom);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const x = shadowPadX;
  const y = shadowPadTop;
  const centerY = y + pillH / 2;

  ctx.save();
  ctx.shadowColor = palette.shadowColor;
  ctx.shadowBlur = (selected ? 10 : 6.5) * scale;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = (selected ? 3 : 2) * scale;
  drawRoundedRectPath(ctx, x, y, pillW, pillH, pillH / 2);
  ctx.fillStyle = palette.fill;
  ctx.fill();
  ctx.restore();

  drawRoundedRectPath(ctx, x, y, pillW, pillH, pillH / 2);
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = palette.strokeWidth;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x + padLeft + dotRadius, centerY, dotRadius, 0, Math.PI * 2);
  ctx.fillStyle = palette.accentColor;
  ctx.fill();

  ctx.font = font;
  ctx.fillStyle = palette.titleColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(label, x + padLeft + dotRadius * 2 + dotGap, centerY + 1);

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Tier 3: Detailed two-line Apple x Airbnb card marker (`zoom >= 15.4` & active selected state):
 * Line 1 = Restaurant Name (primary bold)
 * Line 2 = Price Range (secondary compact)
 */
function createDetailedMarkerImageData(
  restaurant: Restaurant,
  theme: ResolvedTheme,
  selected: boolean,
): ImageData | null {
  if (typeof document === 'undefined') return null;

  const scale = 2;
  const palette = getMarkerPalette(theme, selected);
  const nameLabel = formatMapRestaurantName(restaurant.name, 14);
  const priceLabel = formatRestaurantPrice(restaurant, '價位待查', { compact: true });

  const titleFont = `700 ${(selected ? 12.5 : 12) * scale}px ${FONT_STACK}`;
  const priceFont = `600 ${(selected ? 10.5 : 10) * scale}px ${FONT_STACK}`;

  const canvas = document.createElement('canvas');
  const measureCtx = canvas.getContext('2d');
  if (!measureCtx) return null;

  measureCtx.font = titleFont;
  const titleW = Math.ceil(measureCtx.measureText(nameLabel).width);
  measureCtx.font = priceFont;
  const priceW = Math.ceil(measureCtx.measureText(priceLabel).width);

  const shadowPadX = 7 * scale;
  const shadowPadTop = 4 * scale;
  const shadowPadBottom = 8 * scale;

  const padLeft = 9 * scale;
  const dotRadius = 3 * scale;
  const dotGap = 6 * scale;
  const padRight = 10 * scale;
  const textBlockW = Math.max(titleW, priceW);
  const cardW = Math.max(66 * scale, padLeft + dotRadius * 2 + dotGap + textBlockW + padRight);
  const cardH = (selected ? 43 : 41) * scale;
  const radius = 12 * scale;

  canvas.width = Math.ceil(cardW + shadowPadX * 2);
  canvas.height = Math.ceil(cardH + shadowPadTop + shadowPadBottom);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const x = shadowPadX;
  const y = shadowPadTop;
  const textX = x + padLeft + dotRadius * 2 + dotGap;
  const line1Y = y + cardH * 0.34;
  const line2Y = y + cardH * 0.72;

  ctx.save();
  ctx.shadowColor = palette.shadowColor;
  ctx.shadowBlur = (selected ? 11 : 7) * scale;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = (selected ? 3 : 2) * scale;
  drawRoundedRectPath(ctx, x, y, cardW, cardH, radius);
  ctx.fillStyle = palette.fill;
  ctx.fill();
  ctx.restore();

  drawRoundedRectPath(ctx, x, y, cardW, cardH, radius);
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = palette.strokeWidth;
  ctx.stroke();

  // Accent circular dot aligned cleanly with primary restaurant name
  ctx.beginPath();
  ctx.arc(x + padLeft + dotRadius, line1Y, dotRadius, 0, Math.PI * 2);
  ctx.fillStyle = palette.accentColor;
  ctx.fill();

  // Line 1: Restaurant name (primary)
  ctx.font = titleFont;
  ctx.fillStyle = palette.titleColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(nameLabel, textX, line1Y + 0.5);

  // Line 2: Price range (secondary smaller)
  ctx.font = priceFont;
  ctx.fillStyle = palette.priceColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(priceLabel, textX, line2Y + 0.5);

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Pre-registers the 2 shared simplified circular restaurant icons (default + selected) for the active theme.
 */
export function ensureSharedIconSprites(map: maplibregl.Map, theme: ResolvedTheme): void {
  for (const selected of [false, true] as const) {
    const iconId = buildSharedIconSpriteId(theme, selected);
    if (map.hasImage(iconId)) continue;
    const imgData = createSimplifiedIconImageData(theme, selected);
    if (imgData) {
      map.addImage(iconId, imgData, { pixelRatio: 2 });
    }
  }
}

/**
 * Lazily generates and caches any missing marker sprite requested by MapLibre's `styleimagemissing` event.
 * Keeps startup O(1) even with 100+ restaurants by only rasterizing visible viewport sprites on demand.
 */
export function registerMissingMarkerSprite(
  map: maplibregl.Map,
  spriteId: string,
  restaurantsById: ReadonlyMap<string, Restaurant>,
): void {
  if (map.hasImage(spriteId)) return;
  const parsed = parseMarkerSpriteId(spriteId);
  if (!parsed) return;

  if (parsed.tier === 'icon') {
    const imgData = createSimplifiedIconImageData(parsed.theme, parsed.selected);
    if (imgData) {
      map.addImage(spriteId, imgData, { pixelRatio: 2 });
    }
    return;
  }

  if (!parsed.restaurantId) return;
  const restaurant = restaurantsById.get(parsed.restaurantId);
  if (!restaurant) return;

  const imgData =
    parsed.tier === 'detailed'
      ? createDetailedMarkerImageData(restaurant, parsed.theme, parsed.selected)
      : createCompactNameImageData(restaurant, parsed.theme, parsed.selected);

  if (imgData) {
    map.addImage(spriteId, imgData, { pixelRatio: 2 });
  }
}
