import type maplibregl from 'maplibre-gl';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import { buildPinSpriteId, parsePinSpriteId } from './markerRules';

interface PinPalette {
  fill: string;
  stroke: string;
  strokeWidth: number;
  glyphColor: string;
  shadowColor: string;
  selectionHaloColor: string;
}

function getPinPalette(theme: ResolvedTheme, selected: boolean): PinPalette {
  if (theme === 'dark') {
    return selected
      ? {
          fill: '#FF5D50',
          stroke: '#FFFFFF',
          strokeWidth: 2.6,
          glyphColor: '#FFFFFF',
          shadowColor: 'rgba(0, 0, 0, 0.62)',
          selectionHaloColor: 'rgba(255, 107, 94, 0.34)',
        }
      : {
          fill: '#FF6B5E',
          stroke: '#0D1117',
          strokeWidth: 2.0,
          glyphColor: '#FFFFFF',
          shadowColor: 'rgba(0, 0, 0, 0.50)',
          selectionHaloColor: 'transparent',
        };
  }

  return selected
    ? {
        fill: '#C9342B',
        stroke: '#FFFFFF',
        strokeWidth: 2.8,
        glyphColor: '#FFFFFF',
        shadowColor: 'rgba(15, 23, 42, 0.36)',
        selectionHaloColor: 'rgba(223, 71, 61, 0.26)',
      }
    : {
        fill: '#DF473D',
        stroke: '#FFFFFF',
        strokeWidth: 2.2,
        glyphColor: '#FFFFFF',
        shadowColor: 'rgba(15, 23, 42, 0.24)',
        selectionHaloColor: 'transparent',
      };
}

/**
 * Draws a crisp minimalist fork & knife glyph centered inside the circular head of the teardrop pin.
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
  ctx.lineWidth = Math.max(1.8, 2.2 * s);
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
 * Traces a balanced Google Maps–style teardrop location pin whose pointed tip rests
 * exactly at `(cx, tipY)` so MapLibre `icon-anchor: 'bottom'` pins the tip directly on `[lng, lat]`.
 */
function traceTeardropPinPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  headCy: number,
  radius: number,
  tipY: number,
): void {
  const startAngle = Math.PI * 0.16;
  const endAngle = Math.PI - startAngle;
  const leftJoinX = cx - Math.cos(startAngle) * radius;
  const joinY = headCy + Math.sin(startAngle) * radius;
  const rightJoinX = cx + Math.cos(startAngle) * radius;

  ctx.beginPath();
  ctx.moveTo(cx, tipY);
  // Left smooth curve up from tip to circular head
  ctx.bezierCurveTo(
    cx - radius * 0.28,
    tipY - (tipY - joinY) * 0.42,
    leftJoinX - radius * 0.12,
    joinY + (tipY - joinY) * 0.22,
    leftJoinX,
    joinY,
  );
  // Circular upper head (clockwise around top from left join to right join)
  ctx.arc(cx, headCy, radius, endAngle, startAngle + Math.PI * 2, false);
  // Right smooth curve back down to exact pointed tip
  ctx.bezierCurveTo(
    rightJoinX + radius * 0.12,
    joinY + (tipY - joinY) * 0.22,
    cx + radius * 0.28,
    tipY - (tipY - joinY) * 0.42,
    cx,
    tipY,
  );
  ctx.closePath();
}

/**
 * Generates an @2x high-DPI teardrop restaurant location pin sprite.
 * Bottom padding is kept strictly at 1 logical pixel so `icon-anchor: 'bottom'` locks the pin tip
 * precisely onto the restaurant's `[lng, lat]` coordinates across both default and selected states.
 */
function createTeardropPinImageData(theme: ResolvedTheme, selected: boolean): ImageData | null {
  if (typeof document === 'undefined') return null;

  const scale = 2;
  const palette = getPinPalette(theme, selected);

  const headRadius = (selected ? 14 : 10.5) * scale;
  const pinHeight = (selected ? 38 : 28.5) * scale;
  const haloExpand = (selected ? 6.5 : 0) * scale;
  const padX = (selected ? 10 : 7) * scale;
  const padTop = (selected ? 9 : 5.5) * scale;
  const padBottom = 1 * scale;

  const width = Math.ceil(headRadius * 2 + padX * 2);
  const height = Math.ceil(padTop + pinHeight + padBottom);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cx = width / 2;
  const headCy = padTop + headRadius;
  const tipY = height - padBottom;

  // Soft outer selection ring halo centered on pin head (only in selected state)
  if (selected && haloExpand > 0) {
    ctx.beginPath();
    ctx.arc(cx, headCy, headRadius + haloExpand, 0, Math.PI * 2);
    ctx.fillStyle = palette.selectionHaloColor;
    ctx.fill();
  }

  // Subtle ground anchor dot under tip to visually reinforce exact geographic point
  ctx.beginPath();
  ctx.ellipse(
    cx,
    tipY - 0.5 * scale,
    (selected ? 4.5 : 3.2) * scale,
    1.4 * scale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = theme === 'dark' ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.22)';
  ctx.fill();

  // Teardrop fill with soft elevation shadow
  ctx.save();
  ctx.shadowColor = palette.shadowColor;
  ctx.shadowBlur = (selected ? 7 : 5) * scale;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = (selected ? 2 : 1.5) * scale;
  traceTeardropPinPath(ctx, cx, headCy, headRadius, tipY);
  ctx.fillStyle = palette.fill;
  ctx.fill();
  ctx.restore();

  // Crisp outer border halo
  traceTeardropPinPath(ctx, cx, headCy, headRadius, tipY);
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = palette.strokeWidth * scale;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Minimalist utensils glyph inside circular head
  drawUtensilsGlyph(ctx, cx, headCy, (selected ? 14.5 : 11) * scale, palette.glyphColor);

  return ctx.getImageData(0, 0, width, height);
}

/**
 * Pre-registers the 2 shared teardrop pin sprites (default + selected) for the active theme.
 * Total sprites across the entire app = 4 (O(1) startup regardless of restaurant count).
 */
export function ensureSharedPinSprites(map: maplibregl.Map, theme: ResolvedTheme): void {
  for (const selected of [false, true] as const) {
    const pinId = buildPinSpriteId(theme, selected);
    if (map.hasImage(pinId)) continue;
    const imgData = createTeardropPinImageData(theme, selected);
    if (imgData) {
      map.addImage(pinId, imgData, { pixelRatio: 2 });
    }
  }
}

/**
 * Fallback handler for MapLibre's `styleimagemissing` event if a theme pin sprite is ever requested lazily.
 */
export function registerMissingPinSprite(map: maplibregl.Map, spriteId: string): void {
  if (map.hasImage(spriteId)) return;
  const parsed = parsePinSpriteId(spriteId);
  if (!parsed) return;
  const imgData = createTeardropPinImageData(parsed.theme, parsed.selected);
  if (imgData) {
    map.addImage(spriteId, imgData, { pixelRatio: 2 });
  }
}
