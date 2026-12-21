import { describe, expect, it } from 'vitest';
import {
  buildTeardropPinGeometry,
  buildTeardropPinSvg,
  buildTeardropSvgPath,
  getPinPalette,
  PIN_SPRITE_PIXEL_RATIO,
} from './pinVector';

describe('pinVector (Task 002.2 seamless single-path Bézier teardrop pin)', () => {
  it('uses @3x sprite pixel ratio for sharp mobile and desktop rendering', () => {
    expect(PIN_SPRITE_PIXEL_RATIO).toBe(3);
  });

  it('builds a single closed 4-segment C1-continuous cubic Bézier contour with zero circle+triangle splice', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const selected of [false, true] as const) {
        const geom = buildTeardropPinGeometry(theme, selected);
        const path = buildTeardropSvgPath(geom);

        // Exactly one M, four C segments, one Z — never straight L lines or arc commands
        expect(path.startsWith('M ')).toBe(true);
        expect(path.endsWith(' Z')).toBe(true);
        expect(path.match(/\bC\b/g)).toHaveLength(4);
        expect(path).not.toMatch(/\b[LA]\b/);

        const [s1, s2, s3, s4] = geom.segments;

        // Closed loop back to exact tip anchor
        expect(s4.end.x).toBeCloseTo(geom.start.x, 5);
        expect(s4.end.y).toBeCloseTo(geom.start.y, 5);

        // C1 tangent continuity at left equator (vertical upward tangent on both sides)
        expect(s1.cp2.x).toBeCloseTo(s1.end.x, 5);
        expect(s2.cp1.x).toBeCloseTo(s1.end.x, 5);

        // C1 tangent continuity at top crown (horizontal tangent on both sides)
        expect(s2.cp2.y).toBeCloseTo(s2.end.y, 5);
        expect(s3.cp1.y).toBeCloseTo(s2.end.y, 5);

        // C1 tangent continuity at right equator (vertical downward tangent on both sides)
        expect(s3.cp2.x).toBeCloseTo(s3.end.x, 5);
        expect(s4.cp1.x).toBeCloseTo(s3.end.x, 5);

        // Exact left-right symmetry around cx
        expect(geom.cx - s1.end.x).toBeCloseTo(s3.end.x - geom.cx, 5);
        expect(geom.cx - s1.cp1.x).toBeCloseTo(s4.cp2.x - geom.cx, 5);
        expect(s1.cp1.y).toBeCloseTo(s4.cp2.y, 5);
      }
    }
  });

  it('locks bottom tip anchor identically across default and selected states (0px anchor drift)', () => {
    for (const theme of ['light', 'dark'] as const) {
      const def = buildTeardropPinGeometry(theme, false);
      const sel = buildTeardropPinGeometry(theme, true);

      // MapLibre `icon-anchor: 'bottom'` maps (logicalWidth/2, logicalHeight) onto [lng, lat]
      expect(def.padBottom).toBe(1.0);
      expect(sel.padBottom).toBe(1.0);
      expect(def.logicalHeight - def.tipOuterY).toBeCloseTo(1.0, 5);
      expect(sel.logicalHeight - sel.tipOuterY).toBeCloseTo(1.0, 5);
      expect(def.cx).toBeCloseTo(def.logicalWidth / 2, 5);
      expect(sel.cx).toBeCloseTo(sel.logicalWidth / 2, 5);
      // Selected pin grows cleanly upward & outward without shifting tip offset from bottom edge
      expect(sel.headRadius).toBeGreaterThan(def.headRadius);
    }
  });

  it('preserves coral-red brand colors and smooth uniform white outer borders in light & dark themes', () => {
    const lightDef = getPinPalette('light', false);
    const lightSel = getPinPalette('light', true);
    const darkDef = getPinPalette('dark', false);
    const darkSel = getPinPalette('dark', true);

    expect(lightDef.fill).toBe('#DF473D');
    expect(lightSel.fill).toBe('#C9342B');
    expect(darkDef.fill).toBe('#FF6B5E');
    expect(darkSel.fill).toBe('#FF5D50');

    expect(lightDef.stroke).toBe('#FFFFFF');
    expect(lightSel.stroke).toBe('#FFFFFF');
    expect(darkDef.stroke).toBe('#F8FAFC');
    expect(darkSel.stroke).toBe('#FFFFFF');
  });

  it('serializes standalone vector SVG markup with contour-matched halo only in selected state', () => {
    const svgDef = buildTeardropPinSvg('light', false);
    const svgSel = buildTeardropPinSvg('light', true);

    expect(svgDef).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svgDef).toContain('stroke-linejoin="round"');
    expect(svgDef).not.toContain('filter="url(#pin-halo-blur-light-def)"');

    expect(svgSel).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svgSel).toContain('filter="url(#pin-halo-blur-light-sel)"');
    expect(svgSel).toContain('stroke="url(#pin-halo-grad-light-sel)"');
  });
});
