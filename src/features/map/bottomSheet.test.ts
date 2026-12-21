import { describe, expect, it } from 'vitest';
import {
  computeMobileMapBottomInset,
  computeSheetSnapOffsets,
  getNextModeOnHandleTap,
  getSheetHiddenTranslateY,
  getSheetVisibleHeight,
  resolveNextSheetMode,
  shouldTemporarilyHideBottomSheet,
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

  it('temporarily hides bottom sheet ONLY on mobile when a restaurant is selected (Task 002.2.1-A)', () => {
    expect(shouldTemporarilyHideBottomSheet({ isDesktop: false, hasSelection: true })).toBe(true);
    expect(shouldTemporarilyHideBottomSheet({ isDesktop: false, hasSelection: false })).toBe(false);
    expect(shouldTemporarilyHideBottomSheet({ isDesktop: true, hasSelection: true })).toBe(false);
    expect(shouldTemporarilyHideBottomSheet({ isDesktop: true, hasSelection: false })).toBe(false);

    expect(getSheetHiddenTranslateY(containerHeight)).toBeGreaterThan(containerHeight);
    expect(getSheetHiddenTranslateY(200)).toBeGreaterThan(320);
  });

  it('computes mobile map bottom inset above QuickPreviewCard when sheet is hidden and above sheet otherwise', () => {
    expect(
      computeMobileMapBottomInset({
        isDesktop: true,
        viewMode: 'split',
        isSheetTemporarilyHidden: false,
        containerHeight,
      }),
    ).toBe(0);

    // Sheet temporarily hidden -> attribution & camera padding clear the QuickPreviewCard
    expect(
      computeMobileMapBottomInset({
        isDesktop: false,
        viewMode: 'split',
        isSheetTemporarilyHidden: true,
        containerHeight,
        quickPreviewHeight: 192,
      }),
    ).toBe(208);

    // Sheet visible -> matches snap mode visible height
    expect(
      computeMobileMapBottomInset({
        isDesktop: false,
        viewMode: 'map',
        isSheetTemporarilyHidden: false,
        containerHeight,
      }),
    ).toBe(56);
    expect(
      computeMobileMapBottomInset({
        isDesktop: false,
        viewMode: 'split',
        isSheetTemporarilyHidden: false,
        containerHeight,
      }),
    ).toBe(getSheetVisibleHeight('split', containerHeight));
    expect(
      computeMobileMapBottomInset({
        isDesktop: false,
        viewMode: 'list',
        isSheetTemporarilyHidden: false,
        containerHeight,
      }),
    ).toBe(0);
  });
});
