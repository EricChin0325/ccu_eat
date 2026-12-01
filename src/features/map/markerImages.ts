import type maplibregl from 'maplibre-gl';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import { formatPriceRange } from '@/features/restaurants/data/restaurantRepository';
import type { Restaurant } from '@/features/restaurants/data/schema';

interface PillPalette {
  fill: string;
  stroke: string;
  strokeWidth: number;
  dotColor: string;
  textColor: string;
  shadowColor: string;
}

function getPillPalette(theme: ResolvedTheme, selected: boolean): PillPalette {
  if (theme === 'dark') {
    return selected
      ? {
          fill: '#FF6B5E',
          stroke: '#0D1117',
          strokeWidth: 3,
          dotColor: '#111318',
          textColor: '#111318',
          shadowColor: 'rgba(0, 0, 0, 0.55)',
        }
      : {
          fill: '#161C24',
          stroke: 'rgba(255, 255, 255, 0.24)',
          strokeWidth: 2,
          dotColor: '#FF6B5E',
          textColor: '#F3F5F8',
          shadowColor: 'rgba(0, 0, 0, 0.45)',
        };
  }

  return selected
    ? {
        fill: '#DF473D',
        stroke: '#FFFFFF',
        strokeWidth: 3,
        dotColor: '#FFFFFF',
        textColor: '#FFFFFF',
        shadowColor: 'rgba(15, 23, 42, 0.3)',
      }
    : {
        fill: '#FFFFFF',
        stroke: 'rgba(15, 23, 42, 0.16)',
        strokeWidth: 2,
        dotColor: '#DF473D',
        textColor: '#14171C',
        shadowColor: 'rgba(15, 23, 42, 0.18)',
      };
}

export function getPillIconId(priceLabel: string, selected: boolean, theme: ResolvedTheme): string {
  return `ccu-pill:${theme}:${selected ? 'sel' : 'def'}:${priceLabel}`;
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
 * Renders an exact-fit @2x WebGL sprite for a single price pill (capsule + circular dot + label).
 * Eliminates 9-slice distortion and SDF glyph latency while keeping 100% native WebGL rendering
 * (zero DOM nodes, 1 GPU quad per marker, locked 1:1 to basemap motion).
 */
function createPillSpriteImageData(
  priceLabel: string,
  palette: PillPalette,
  selected: boolean,
): ImageData | null {
  if (typeof document === 'undefined') return null;

  const scale = 2;
  const fontSize = (selected ? 12.5 : 12) * scale;
  const font = `700 ${fontSize}px ${FONT_STACK}`;

  const canvas = document.createElement('canvas');
  const measureCtx = canvas.getContext('2d');
  if (!measureCtx) return null;

  measureCtx.font = font;
  const textWidth = Math.ceil(measureCtx.measureText(priceLabel).width);

  const shadowPadX = 6 * scale;
  const shadowPadTop = 4 * scale;
  const shadowPadBottom = 8 * scale;

  const padLeft = 10 * scale;
  const dotRadius = 3 * scale;
  const dotGap = 6 * scale;
  const padRight = 10 * scale;
  const pillH = (selected ? 29 : 26) * scale;
  const pillW = padLeft + dotRadius * 2 + dotGap + textWidth + padRight;

  const width = Math.ceil(pillW + shadowPadX * 2);
  const height = Math.ceil(pillH + shadowPadTop + shadowPadBottom);

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const x = shadowPadX;
  const y = shadowPadTop;
  const centerY = y + pillH / 2;

  // Pill body with subtle Apple x Airbnb elevation shadow
  ctx.save();
  ctx.shadowColor = palette.shadowColor;
  ctx.shadowBlur = (selected ? 10 : 7) * scale;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = (selected ? 3 : 2) * scale;
  drawRoundedRectPath(ctx, x, y, pillW, pillH, pillH / 2);
  ctx.fillStyle = palette.fill;
  ctx.fill();
  ctx.restore();

  // Crisp hairline border
  drawRoundedRectPath(ctx, x, y, pillW, pillH, pillH / 2);
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = palette.strokeWidth;
  ctx.stroke();

  // Perfectly circular accent dot
  ctx.beginPath();
  ctx.arc(x + padLeft + dotRadius, centerY, dotRadius, 0, Math.PI * 2);
  ctx.fillStyle = palette.dotColor;
  ctx.fill();

  // Crisp price label text
  ctx.font = font;
  ctx.fillStyle = palette.textColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(priceLabel, x + padLeft + dotRadius * 2 + dotGap, centerY + 1);

  return ctx.getImageData(0, 0, width, height);
}

/**
 * Registers cached @2x WebGL pill sprites for all unique price labels in the dataset
 * (both default and selected states) for the active theme.
 */
export function ensureRestaurantPillImages(
  map: maplibregl.Map,
  restaurants: readonly Restaurant[],
  theme: ResolvedTheme,
): void {
  const uniqueLabels = new Set<string>();
  for (const r of restaurants) {
    uniqueLabels.add(formatPriceRange(r.typicalMealPrice));
  }

  for (const label of uniqueLabels) {
    for (const selected of [false, true] as const) {
      const iconId = getPillIconId(label, selected, theme);
      if (map.hasImage(iconId)) continue;
      const imgData = createPillSpriteImageData(label, getPillPalette(theme, selected), selected);
      if (imgData) {
        map.addImage(iconId, imgData, { pixelRatio: 2 });
      }
    }
  }
}
