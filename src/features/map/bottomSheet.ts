export type HomeViewMode = 'map' | 'split' | 'list';

/** Peek height of the collapsed bottom sheet in `map` mode (px, excluding safe-area-inset-bottom). */
export const SHEET_MAP_PEEK_PX = 56;

/** Fraction of main viewport height occupied by the sheet in `split` mode (keeps ~52.5% visible map above). */
export const SHEET_SPLIT_HEIGHT_RATIO = 0.475;

/** Top breathing margin (px) when expanded to `list` mode so the rounded sheet edge & handle remain clear. */
export const SHEET_LIST_TOP_GAP_PX = 6;

export interface SheetSnapOffsets {
  /** Y translate from top of main container for `list` mode (nearly fullscreen). */
  list: number;
  /** Y translate from top of main container for `split` mode (balanced map + list). */
  split: number;
  /** Y translate from top of main container for `map` mode (minimal bottom handle peek). */
  map: number;
}

/**
 * Computes exact Y translation offsets (in px from top of `<main>`) for all three snap points.
 */
export function computeSheetSnapOffsets(containerHeight: number): SheetSnapOffsets {
  const safeHeight = Math.max(320, containerHeight);
  const listOffset = SHEET_LIST_TOP_GAP_PX;
  const mapOffset = Math.max(listOffset + 120, Math.round(safeHeight - SHEET_MAP_PEEK_PX));
  const splitOffset = Math.round(safeHeight * (1 - SHEET_SPLIT_HEIGHT_RATIO));

  return {
    list: listOffset,
    split: Math.min(Math.max(splitOffset, listOffset + 80), mapOffset - 80),
    map: mapOffset,
  };
}

/**
 * Returns visible height of the bottom sheet (px) for a given mode, used to pad MapLibre camera & attribution.
 */
export function getSheetVisibleHeight(mode: HomeViewMode, containerHeight: number): number {
  const offsets = computeSheetSnapOffsets(containerHeight);
  if (mode === 'map') return Math.max(SHEET_MAP_PEEK_PX, containerHeight - offsets.map);
  if (mode === 'split') return Math.max(0, containerHeight - offsets.split);
  return Math.max(0, containerHeight - offsets.list);
}

/**
 * Resolves the target snap point after a drag gesture finishes, accounting for both
 * dragged position and flick velocity (supports direct `map <-> list` long swipes).
 */
export function resolveNextSheetMode(params: {
  currentMode: HomeViewMode;
  dragDeltaY: number;
  velocityY: number;
  containerHeight: number;
}): HomeViewMode {
  const { currentMode, dragDeltaY, velocityY, containerHeight } = params;
  const offsets = computeSheetSnapOffsets(containerHeight);
  const startY = offsets[currentMode];
  const currentY = Math.min(offsets.map, Math.max(offsets.list, startY + dragDeltaY));

  const FAST_FLICK_VELOCITY = 0.55; // px/ms
  const FULL_SWIPE_VELOCITY = 1.15; // px/ms
  const FULL_SWIPE_DISTANCE = Math.max(180, containerHeight * 0.48);

  // Full-range swipe up: map -> list ("滑到底")
  if (
    currentMode === 'map' &&
    (currentY <= offsets.list + (offsets.split - offsets.list) * 0.45 ||
      (velocityY < -FULL_SWIPE_VELOCITY && Math.abs(dragDeltaY) >= FULL_SWIPE_DISTANCE * 0.55))
  ) {
    return 'list';
  }

  // Full-range swipe down: list -> map
  if (
    currentMode === 'list' &&
    (currentY >= offsets.split + (offsets.map - offsets.split) * 0.55 ||
      (velocityY > FULL_SWIPE_VELOCITY && Math.abs(dragDeltaY) >= FULL_SWIPE_DISTANCE * 0.55))
  ) {
    return 'map';
  }

  // Directional flick up (negative Y velocity)
  if (velocityY < -FAST_FLICK_VELOCITY && dragDeltaY < -24) {
    if (currentMode === 'map') return 'split';
    if (currentMode === 'split') return 'list';
    return 'list';
  }

  // Directional flick down (positive Y velocity)
  if (velocityY > FAST_FLICK_VELOCITY && dragDeltaY > 24) {
    if (currentMode === 'list') return 'split';
    if (currentMode === 'split') return 'map';
    return 'map';
  }

  // Otherwise snap to nearest snap point by position
  const candidates: Array<{ mode: HomeViewMode; dist: number }> = [
    { mode: 'list', dist: Math.abs(currentY - offsets.list) },
    { mode: 'split', dist: Math.abs(currentY - offsets.split) },
    { mode: 'map', dist: Math.abs(currentY - offsets.map) },
  ];
  candidates.sort((a, b) => a.dist - b.dist);
  return candidates[0]?.mode ?? currentMode;
}

/**
 * Predictable tap cycle on the bottom sheet handle bar for quick single-hand switching.
 */
export function getNextModeOnHandleTap(currentMode: HomeViewMode): HomeViewMode {
  if (currentMode === 'map') return 'split';
  if (currentMode === 'split') return 'list';
  return 'split';
}

/**
 * Pure derived rule (Task 002.2.1-A):
 * On mobile viewports, selecting a restaurant opens the bottom QuickPreviewCard and temporarily
 * hides the draggable Bottom Sheet without mutating the user's underlying `viewMode`.
 * Desktop keeps its side panel untouched.
 */
export function shouldTemporarilyHideBottomSheet(params: {
  isDesktop: boolean;
  hasSelection: boolean;
}): boolean {
  return !params.isDesktop && params.hasSelection;
}

/**
 * Computes off-screen Y translation (px) to slide the bottom sheet completely below `<main>`
 * while keeping the component mounted so list scroll position and DOM stay intact.
 */
export function getSheetHiddenTranslateY(containerHeight: number): number {
  return Math.max(320, containerHeight) + 24;
}

/**
 * Computes MapLibre bottom padding & compact attribution vertical offset (px) on mobile.
 * Keeps map camera center and compact `(i)` attribution cleanly above whichever bottom overlay
 * is currently visible (QuickPreviewCard when sheet is temporarily hidden, or Bottom Sheet otherwise).
 */
export function computeMobileMapBottomInset(params: {
  isDesktop: boolean;
  viewMode: HomeViewMode;
  isSheetTemporarilyHidden: boolean;
  containerHeight: number;
  quickPreviewHeight?: number;
}): number {
  if (params.isDesktop) return 0;
  if (params.isSheetTemporarilyHidden) {
    // 12px bottom margin + measured QuickPreviewCard height + 4px breathing gap above card
    const previewHeight = params.quickPreviewHeight ?? 188;
    return Math.max(0, Math.round(previewHeight) + 16);
  }
  if (params.viewMode === 'list') return 0;
  return getSheetVisibleHeight(params.viewMode, params.containerHeight);
}
