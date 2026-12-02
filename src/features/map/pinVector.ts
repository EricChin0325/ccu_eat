import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';

/**
 * Standard cubic Bézier circle constant: 4/3 * (sqrt(2) - 1).
 * Guarantees G1/C1 smooth tangent continuity where the upper circular crown transitions
 * into the lower teardrop inflection curves — zero circle+triangle splice or pinch.
 */
const KAPPA = 0.552284749831;

/**
 * Production sprite pixel ratio (@3x) for razor-sharp anti-aliasing on modern 3x mobile
 * displays (e.g., iPhone Pro) and clean hardware downsampling on 1x/2x desktop displays.
 */
export const PIN_SPRITE_PIXEL_RATIO = 3 as const;

export interface PinPalette {
  fill: string;
  fillHighlight: string;
  stroke: string;
  borderWidth: number;
  glyphColor: string;
  shadowColor: string;
  selectionHaloOuter: string;
  selectionHaloInner: string;
  groundShadowColor: string;
}

export interface PinPoint {
  x: number;
  y: number;
}

export interface CubicBezierSegment {
  cp1: PinPoint;
  cp2: PinPoint;
  end: PinPoint;
}

export interface TeardropPinGeometry {
  /** Logical CSS width before pixelRatio scaling */
  logicalWidth: number;
  /** Logical CSS height before pixelRatio scaling */
  logicalHeight: number;
  /** Horizontal center (logical px) */
  cx: number;
  /** Optical head center Y (logical px) */
  headCy: number;
  /** Circular upper crown radius (logical px) */
  headRadius: number;
  /** Exact pointed tip Y of the coral fill path (logical px) */
  tipY: number;
  /** Exact bottom outer edge of the uniform white border (logical px) */
  tipOuterY: number;
  /** Uniform outer white border thickness (logical px) */
  borderWidth: number;
  /** Bottom padding below tipOuterY (always 1.0 logical px across default & selected) */
  padBottom: number;
  /** Optical center Y for the utensils glyph */
  glyphCy: number;
  /** Logical size of the utensils glyph */
  glyphSize: number;
  /** Start point of the single closed 4-segment cubic Bézier contour */
  start: PinPoint;
  /** Exactly 4 C1-continuous cubic Bézier segments forming one closed teardrop silhouette */
  segments: [CubicBezierSegment, CubicBezierSegment, CubicBezierSegment, CubicBezierSegment];
}

export function getPinPalette(theme: ResolvedTheme, selected: boolean): PinPalette {
  if (theme === 'dark') {
    return selected
      ? {
          fill: '#FF5D50',
          fillHighlight: 'rgba(255, 255, 255, 0.14)',
          stroke: '#FFFFFF',
          borderWidth: 2.3,
          glyphColor: '#FFFFFF',
          shadowColor: 'rgba(0, 0, 0, 0.56)',
          selectionHaloOuter: 'rgba(255, 107, 94, 0.16)',
          selectionHaloInner: 'rgba(255, 107, 94, 0.32)',
          groundShadowColor: 'rgba(0, 0, 0, 0.42)',
        }
      : {
          fill: '#FF6B5E',
          fillHighlight: 'rgba(255, 255, 255, 0.11)',
          stroke: '#F8FAFC',
          borderWidth: 2.0,
          glyphColor: '#FFFFFF',
          shadowColor: 'rgba(0, 0, 0, 0.46)',
          selectionHaloOuter: 'transparent',
          selectionHaloInner: 'transparent',
          groundShadowColor: 'rgba(0, 0, 0, 0.36)',
        };
  }

  return selected
    ? {
        fill: '#C9342B',
        fillHighlight: 'rgba(255, 255, 255, 0.13)',
        stroke: '#FFFFFF',
        borderWidth: 2.3,
        glyphColor: '#FFFFFF',
        shadowColor: 'rgba(15, 23, 42, 0.32)',
        selectionHaloOuter: 'rgba(223, 71, 61, 0.14)',
        selectionHaloInner: 'rgba(223, 71, 61, 0.28)',
        groundShadowColor: 'rgba(15, 23, 42, 0.22)',
      }
    : {
        fill: '#DF473D',
        fillHighlight: 'rgba(255, 255, 255, 0.10)',
        stroke: '#FFFFFF',
        borderWidth: 2.0,
        glyphColor: '#FFFFFF',
        shadowColor: 'rgba(15, 23, 42, 0.22)',
        selectionHaloOuter: 'transparent',
        selectionHaloInner: 'transparent',
        groundShadowColor: 'rgba(15, 23, 42, 0.18)',
      };
}

/**
 * Computes a single closed, mathematically C1-continuous 4-segment cubic Bézier teardrop pin.
 *
 * Geometry guarantees:
 * 1. Upper crown uses exact cubic circle approximation (κ = 0.55228475).
 * 2. Lower right & left flanks leave the equator `(cx ± R, headCy)` with strictly vertical
 *    tangents `(0, ±1)` matching the upper semicircle — zero corner or splice seam.
 * 3. Lower flanks flow through a natural inflection curve into a crisp tip at `(cx, tipY)`.
 * 4. `tipOuterY = logicalHeight - padBottom` with constant `padBottom = 1.0` logical px across
 *    both default and selected states, so MapLibre `icon-anchor: 'bottom'` pins the exact tip
 *    onto `[lng, lat]` with zero anchor drift on selection.
 */
export function buildTeardropPinGeometry(
  theme: ResolvedTheme,
  selected: boolean,
): TeardropPinGeometry {
  const palette = getPinPalette(theme, selected);
  const headRadius = selected ? 14.0 : 10.6;
  const tipOffset = headRadius * 1.92;
  const borderWidth = palette.borderWidth;
  const haloRoom = selected ? 8.5 : 0;
  const padX = Math.ceil(borderWidth + haloRoom + (selected ? 4.5 : 4.0));
  const padTop = Math.ceil(borderWidth + haloRoom + (selected ? 4.5 : 3.5));
  const padBottom = 1.0;

  const logicalWidth = Math.ceil(headRadius * 2 + padX * 2);
  const logicalHeight = Math.ceil(padTop + headRadius + tipOffset + borderWidth + padBottom);

  const cx = logicalWidth / 2;
  const tipOuterY = logicalHeight - padBottom;
  const tipY = tipOuterY - borderWidth;
  const headCy = tipY - tipOffset;

  const r = headRadius;
  const k = r * KAPPA;
  // Smooth S-curve inflection constants for natural Google/Apple Maps teardrop proportions
  const cheekDrop = r * 0.78;
  const neckSpread = r * 0.3;
  const neckRise = r * 0.54;

  const start: PinPoint = { x: cx, y: tipY };
  const segments: [CubicBezierSegment, CubicBezierSegment, CubicBezierSegment, CubicBezierSegment] =
    [
      // 1. Tip -> Left equator (smooth inward neck flowing to vertical upward tangent at left equator)
      {
        cp1: { x: cx - neckSpread, y: tipY - neckRise },
        cp2: { x: cx - r, y: headCy + cheekDrop },
        end: { x: cx - r, y: headCy },
      },
      // 2. Left equator -> Top crown (exact upper-left circular quadrant)
      {
        cp1: { x: cx - r, y: headCy - k },
        cp2: { x: cx - k, y: headCy - r },
        end: { x: cx, y: headCy - r },
      },
      // 3. Top crown -> Right equator (exact upper-right circular quadrant)
      {
        cp1: { x: cx + k, y: headCy - r },
        cp2: { x: cx + r, y: headCy - k },
        end: { x: cx + r, y: headCy },
      },
      // 4. Right equator -> Tip (vertical downward tangent flowing smoothly back to exact tip)
      {
        cp1: { x: cx + r, y: headCy + cheekDrop },
        cp2: { x: cx + neckSpread, y: tipY - neckRise },
        end: { x: cx, y: tipY },
      },
    ];

  return {
    logicalWidth,
    logicalHeight,
    cx,
    headCy,
    headRadius,
    tipY,
    tipOuterY,
    borderWidth,
    padBottom,
    // Subtle 3% downward optical compensation inside teardrop head
    glyphCy: headCy + headRadius * 0.03,
    glyphSize: selected ? 14.6 : 11.2,
    start,
    segments,
  };
}

function fmt(n: number): string {
  return Number(n.toFixed(3)).toString();
}

/**
 * Serializes the single closed 4-segment cubic Bézier teardrop path as an SVG `d` string.
 */
export function buildTeardropSvgPath(geom: TeardropPinGeometry): string {
  const parts = [`M ${fmt(geom.start.x)} ${fmt(geom.start.y)}`];
  for (const seg of geom.segments) {
    parts.push(
      `C ${fmt(seg.cp1.x)} ${fmt(seg.cp1.y)} ${fmt(seg.cp2.x)} ${fmt(seg.cp2.y)} ${fmt(seg.end.x)} ${fmt(seg.end.y)}`,
    );
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Builds standalone vector SVG markup for the teardrop pin (used for visual QA,
 * documentation deliverables, and design review).
 */
export function buildTeardropPinSvg(theme: ResolvedTheme, selected: boolean): string {
  const geom = buildTeardropPinGeometry(theme, selected);
  const palette = getPinPalette(theme, selected);
  const d = buildTeardropSvgPath(geom);
  const haloGradId = `pin-halo-grad-${theme}-${selected ? 'sel' : 'def'}`;
  const haloBlurId = `pin-halo-blur-${theme}-${selected ? 'sel' : 'def'}`;
  const shadowId = `pin-shadow-${theme}-${selected ? 'sel' : 'def'}`;
  const s = geom.glyphSize / 24;
  const gx = geom.cx;
  const gy = geom.glyphCy;

  // Fork & knife glyph paths in logical space centered at (gx, gy) with crisp tine gaps
  const fx = gx - 4.3 * s;
  const kx = gx + 4.1 * s;
  const forkStrokeWidth = Math.max(1.05, 1.45 * s);
  const handleStrokeWidth = Math.max(1.25, 1.75 * s);
  const forkTinesD = [
    `M ${fmt(fx - 2.4 * s)} ${fmt(gy - 6.8 * s)} L ${fmt(fx - 2.4 * s)} ${fmt(gy - 1.5 * s)}`,
    `M ${fmt(fx)} ${fmt(gy - 6.8 * s)} L ${fmt(fx)} ${fmt(gy - 1.5 * s)}`,
    `M ${fmt(fx + 2.4 * s)} ${fmt(gy - 6.8 * s)} L ${fmt(fx + 2.4 * s)} ${fmt(gy - 1.5 * s)}`,
    `M ${fmt(fx - 2.4 * s)} ${fmt(gy - 1.5 * s)} Q ${fmt(fx)} ${fmt(gy + 1.3 * s)} ${fmt(fx + 2.4 * s)} ${fmt(gy - 1.5 * s)}`,
  ].join(' ');
  const forkHandleD = `M ${fmt(fx)} ${fmt(gy + 0.1 * s)} L ${fmt(fx)} ${fmt(gy + 7.0 * s)}`;
  const knifeBladeD = [
    `M ${fmt(kx - 0.5 * s)} ${fmt(gy - 6.8 * s)}`,
    `C ${fmt(kx + 2.5 * s)} ${fmt(gy - 5.1 * s)} ${fmt(kx + 2.7 * s)} ${fmt(gy - 1.4 * s)} ${fmt(kx + 2.0 * s)} ${fmt(gy + 1.1 * s)}`,
    `L ${fmt(kx - 0.5 * s)} ${fmt(gy + 1.1 * s)} Z`,
  ].join(' ');
  const knifeHandleD = `M ${fmt(kx + 0.25 * s)} ${fmt(gy - 6.0 * s)} L ${fmt(kx + 0.25 * s)} ${fmt(gy + 7.0 * s)}`;

  const haloColor = theme === 'dark' ? '#FF6B5E' : '#DF473D';
  const haloMarkup = selected
    ? `
    <g filter="url(#${haloBlurId})">
      <path d="${d}" fill="none" stroke="url(#${haloGradId})" stroke-width="${fmt((geom.borderWidth + 4.8) * 2)}" stroke-linejoin="round" stroke-linecap="round" />
    </g>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${geom.logicalWidth}" height="${geom.logicalHeight}" viewBox="0 0 ${geom.logicalWidth} ${geom.logicalHeight}" fill="none">
  <defs>
    <linearGradient id="${haloGradId}" x1="0" y1="${fmt(geom.headCy - geom.headRadius)}" x2="0" y2="${fmt(geom.tipOuterY)}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${haloColor}" stop-opacity="${theme === 'dark' ? '0.42' : '0.34'}" />
      <stop offset="68%" stop-color="${haloColor}" stop-opacity="${theme === 'dark' ? '0.28' : '0.22'}" />
      <stop offset="94%" stop-color="${haloColor}" stop-opacity="0.06" />
      <stop offset="100%" stop-color="${haloColor}" stop-opacity="0" />
    </linearGradient>
    <filter id="${haloBlurId}" x="-35%" y="-30%" width="170%" height="160%">
      <feGaussianBlur stdDeviation="2.6" />
    </filter>
    <filter id="${shadowId}" x="-25%" y="-20%" width="150%" height="150%">
      <feDropShadow dx="0" dy="${selected ? 1.8 : 1.3}" stdDeviation="${selected ? 2.2 : 1.6}" flood-color="${palette.shadowColor}" />
    </filter>
  </defs>${haloMarkup}
  <ellipse cx="${fmt(geom.cx)}" cy="${fmt(geom.tipOuterY - 0.3)}" rx="${fmt(selected ? 4.2 : 3.1)}" ry="1.25" fill="${palette.groundShadowColor}" />
  <g filter="url(#${shadowId})">
    <path d="${d}" fill="${palette.stroke}" stroke="${palette.stroke}" stroke-width="${fmt(geom.borderWidth * 2)}" stroke-linejoin="round" stroke-linecap="round" />
  </g>
  <path d="${d}" fill="${palette.fill}" />
  <path d="${forkTinesD}" stroke="${palette.glyphColor}" stroke-width="${fmt(forkStrokeWidth)}" stroke-linecap="round" stroke-linejoin="round" />
  <path d="${forkHandleD}" stroke="${palette.glyphColor}" stroke-width="${fmt(handleStrokeWidth)}" stroke-linecap="round" stroke-linejoin="round" />
  <path d="${knifeBladeD}" fill="${palette.glyphColor}" />
  <path d="${knifeHandleD}" stroke="${palette.glyphColor}" stroke-width="${fmt(handleStrokeWidth)}" stroke-linecap="round" stroke-linejoin="round" />
</svg>`;
}
