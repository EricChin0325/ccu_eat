import type maplibregl from 'maplibre-gl';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import { buildPinSpriteId, parsePinSpriteId } from './markerRules';
import {
  buildTeardropPinGeometry,
  getPinPalette,
  PIN_SPRITE_PIXEL_RATIO,
  type TeardropPinGeometry,
} from './pinVector';

/**
 * Traces the single closed C1-continuous 4-segment cubic Bézier teardrop path at the given scale.
 * Zero circle+triangle splice — smooth uniform curvature from circular head down to geographic tip.
 */
function traceTeardropPinPath(
  ctx: CanvasRenderingContext2D,
  geom: TeardropPinGeometry,
  scale: number,
): void {
  ctx.beginPath();
  ctx.moveTo(geom.start.x * scale, geom.start.y * scale);
  for (const seg of geom.segments) {
    ctx.bezierCurveTo(
      seg.cp1.x * scale,
      seg.cp1.y * scale,
      seg.cp2.x * scale,
      seg.cp2.y * scale,
      seg.end.x * scale,
      seg.end.y * scale,
    );
  }
  ctx.closePath();
}

/**
 * Draws a crisp, optically centered minimalist fork & knife glyph inside the teardrop head.
 */
function drawUtensilsGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
  scale: number,
): void {
  const s = (size / 24) * scale;
  const tineStroke = Math.max(1.05 * scale, 1.45 * s);
  const handleStroke = Math.max(1.25 * scale, 1.75 * s);

  ctx.save();
  ctx.translate(cx * scale, cy * scale);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Fork (left) — separated 3 tines + slightly bolder handle
  const fx = -4.3 * s;
  ctx.lineWidth = tineStroke;
  ctx.beginPath();
  ctx.moveTo(fx - 2.4 * s, -6.8 * s);
  ctx.lineTo(fx - 2.4 * s, -1.5 * s);
  ctx.moveTo(fx, -6.8 * s);
  ctx.lineTo(fx, -1.5 * s);
  ctx.moveTo(fx + 2.4 * s, -6.8 * s);
  ctx.lineTo(fx + 2.4 * s, -1.5 * s);
  ctx.moveTo(fx - 2.4 * s, -1.5 * s);
  ctx.quadraticCurveTo(fx, 1.3 * s, fx + 2.4 * s, -1.5 * s);
  ctx.stroke();

  ctx.lineWidth = handleStroke;
  ctx.beginPath();
  ctx.moveTo(fx, 0.1 * s);
  ctx.lineTo(fx, 7.0 * s);
  ctx.stroke();

  // Knife (right)
  const kx = 4.1 * s;
  ctx.beginPath();
  ctx.moveTo(kx - 0.5 * s, -6.8 * s);
  ctx.bezierCurveTo(kx + 2.5 * s, -5.1 * s, kx + 2.7 * s, -1.4 * s, kx + 2.0 * s, 1.1 * s);
  ctx.lineTo(kx - 0.5 * s, 1.1 * s);
  ctx.closePath();
  ctx.fill();

  ctx.lineWidth = handleStroke;
  ctx.beginPath();
  ctx.moveTo(kx + 0.25 * s, -6.0 * s);
  ctx.lineTo(kx + 0.25 * s, 7.0 * s);
  ctx.stroke();

  ctx.restore();
}

/**
 * Renders the single closed cubic Bézier teardrop pin sprite onto an offscreen Canvas at `@2x` or `@3x`.
 *
 * Visual & geometric guarantees:
 * - Outer white border is stroked BEFORE the coral fill using `2 * borderWidth` + `lineJoin: 'round'`,
 *   yielding a perfectly uniform, smooth outer contour without eating into the coral interior.
 * - Selected halo traces the exact same teardrop contour with a vertical alpha fade + Gaussian shadowBlur
 *   so the glow hugs the teardrop organically, fades cleanly before the tip (zero flat clip edge),
 *   and locks `icon-anchor: 'bottom'` strictly on `[lng, lat]` across default & selected states.
 */
export function createTeardropPinImageData(
  theme: ResolvedTheme,
  selected: boolean,
  pixelRatio: number = PIN_SPRITE_PIXEL_RATIO,
): ImageData | null {
  if (typeof document === 'undefined') return null;

  const scale = pixelRatio;
  const geom = buildTeardropPinGeometry(theme, selected);
  const palette = getPinPalette(theme, selected);

  const width = Math.ceil(geom.logicalWidth * scale);
  const height = Math.ceil(geom.logicalHeight * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1. Organic teardrop-contoured selection glow (fades smoothly to 0 alpha near tip — zero hard clip or banding)
  if (selected) {
    ctx.save();
    const haloGrad = ctx.createLinearGradient(
      0,
      (geom.headCy - geom.headRadius - 4) * scale,
      0,
      (geom.tipOuterY - 0.5) * scale,
    );
    const rgb = theme === 'dark' ? '255, 107, 94' : '223, 71, 61';
    haloGrad.addColorStop(0, `rgba(${rgb}, ${theme === 'dark' ? 0.34 : 0.26})`);
    haloGrad.addColorStop(0.65, `rgba(${rgb}, ${theme === 'dark' ? 0.24 : 0.18})`);
    haloGrad.addColorStop(0.92, `rgba(${rgb}, 0.05)`);
    haloGrad.addColorStop(1, `rgba(${rgb}, 0)`);

    ctx.shadowColor = palette.selectionHaloInner;
    ctx.shadowBlur = 4.6 * scale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    traceTeardropPinPath(ctx, geom, scale);
    ctx.strokeStyle = haloGrad;
    ctx.lineWidth = (geom.borderWidth + 4.4) * 2 * scale;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  // 2. Subtle elliptical ground contact shadow at exact tip anchor
  ctx.beginPath();
  ctx.ellipse(
    geom.cx * scale,
    (geom.tipOuterY - 0.3) * scale,
    (selected ? 4.2 : 3.1) * scale,
    1.25 * scale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = palette.groundShadowColor;
  ctx.fill();

  // 3. Uniform smooth outer white border + soft elevation drop shadow
  ctx.save();
  ctx.shadowColor = palette.shadowColor;
  ctx.shadowBlur = (selected ? 5.2 : 4.0) * scale;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = (selected ? 1.8 : 1.3) * scale;
  traceTeardropPinPath(ctx, geom, scale);
  ctx.fillStyle = palette.stroke;
  ctx.fill();
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = geom.borderWidth * 2 * scale;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  // 4. Seamless coral-red brand fill on top of white base (preserves exact uniform outer border)
  traceTeardropPinPath(ctx, geom, scale);
  ctx.fillStyle = palette.fill;
  ctx.fill();

  // 5. Subtle upper specular polish clipped cleanly inside teardrop silhouette
  ctx.save();
  traceTeardropPinPath(ctx, geom, scale);
  ctx.clip();
  const highlightGrad = ctx.createRadialGradient(
    geom.cx * scale,
    (geom.headCy - geom.headRadius * 0.55) * scale,
    geom.headRadius * 0.1 * scale,
    geom.cx * scale,
    geom.headCy * scale,
    geom.headRadius * 1.35 * scale,
  );
  highlightGrad.addColorStop(0, palette.fillHighlight);
  highlightGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = highlightGrad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  // 6. Optically centered fork & knife utensils glyph
  drawUtensilsGlyph(ctx, geom.cx, geom.glyphCy, geom.glyphSize, palette.glyphColor, scale);

  return ctx.getImageData(0, 0, width, height);
}

/**
 * Pre-registers the 2 shared @3x teardrop pin sprites (default + selected) for the active theme.
 * Total sprites across the entire app = 4 (O(1) startup regardless of restaurant count).
 */
export function ensureSharedPinSprites(map: maplibregl.Map, theme: ResolvedTheme): void {
  for (const selected of [false, true] as const) {
    const pinId = buildPinSpriteId(theme, selected);
    if (map.hasImage(pinId)) continue;
    const imgData = createTeardropPinImageData(theme, selected, PIN_SPRITE_PIXEL_RATIO);
    if (imgData) {
      map.addImage(pinId, imgData, { pixelRatio: PIN_SPRITE_PIXEL_RATIO });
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
  const imgData = createTeardropPinImageData(parsed.theme, parsed.selected, PIN_SPRITE_PIXEL_RATIO);
  if (imgData) {
    map.addImage(spriteId, imgData, { pixelRatio: PIN_SPRITE_PIXEL_RATIO });
  }
}
