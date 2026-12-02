import { describe, expect, it } from 'vitest';
import {
  computeSheetSnapOffsets,
  getNextModeOnHandleTap,
  getSheetVisibleHeight,
  resolveNextSheetMode,
} from './bottomSheet';

describe('bottomSheet snap-point state machine', () => {
  const containerHeight = 755;

  it('computes strictly ordered snap offsets (list < split < map)', () => {
    const offsets = computeSheetSnapOffsets(containerHeight);
    expect(offsets.list).toBeLessThan(offsets.split);
    expect(offsets.split).toBeLessThan(offsets.map);
    expect(getSheetVisibleHeight('map', containerHeight)).toBeGreaterThanOrEqual(56);
    expect(getSheetVisibleHeight('split', containerHeight)).toBeGreaterThan(300);
    expect(getSheetVisibleHeight('list', containerHeight)).toBeGreaterThan(700);
  });

  it('snaps smoothly between adjacent modes on normal drag', () => {
    expect(
      resolveNextSheetMode({
        currentMode: 'split',
        dragDeltaY: 220,
        velocityY: 0.2,
        containerHeight,
      }),
    ).toBe('map');

    expect(
      resolveNextSheetMode({
        currentMode: 'split',
        dragDeltaY: -220,
        velocityY: -0.2,
        containerHeight,
      }),
    ).toBe('list');

    expect(
      resolveNextSheetMode({
        currentMode: 'map',
        dragDeltaY: -260,
        velocityY: -0.25,
        containerHeight,
      }),
    ).toBe('split');
  });

  it('supports direct full-range swipe between map and list (滑到底)', () => {
    expect(
      resolveNextSheetMode({
        currentMode: 'map',
        dragDeltaY: -560,
        velocityY: -0.8,
        containerHeight,
      }),
    ).toBe('list');

    expect(
      resolveNextSheetMode({
        currentMode: 'list',
        dragDeltaY: 560,
        velocityY: 0.8,
        containerHeight,
      }),
    ).toBe('map');
  });

  it('snaps back on tiny accidental movement and supports directional flicks', () => {
    expect(
      resolveNextSheetMode({
        currentMode: 'split',
        dragDeltaY: 12,
        velocityY: 0.05,
        containerHeight,
      }),
    ).toBe('split');

    expect(
      resolveNextSheetMode({
        currentMode: 'map',
        dragDeltaY: -45,
        velocityY: -0.8,
        containerHeight,
      }),
    ).toBe('split');
  });

  it('cycles predictably on handle tap', () => {
    expect(getNextModeOnHandleTap('map')).toBe('split');
    expect(getNextModeOnHandleTap('split')).toBe('list');
    expect(getNextModeOnHandleTap('list')).toBe('split');
  });
});
