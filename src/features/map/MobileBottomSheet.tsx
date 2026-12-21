import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { cn } from '@/shared/lib/cn';
import {
  computeSheetSnapOffsets,
  getNextModeOnHandleTap,
  getSheetHiddenTranslateY,
  resolveNextSheetMode,
  type HomeViewMode,
} from './bottomSheet';
import { useMessages } from '@/shared/i18n/messages';
import { getBottomSheetTransitionValue, type MobilePreviewPhase } from './previewTransition';

interface MobileBottomSheetProps {
  mode: HomeViewMode;
  onModeChange: (nextMode: HomeViewMode) => void;
  containerHeight: number;
  restaurantCount: number;
  streetCount?: number;
  totalCount?: number;
  isFiltered?: boolean;
  hasSelection: boolean;
  /** Temporarily hides the sheet off-screen while QuickPreviewCard is active, preserving `mode` & scrollTop. */
  isTemporarilyHidden?: boolean;
  /** Skip hide animation when sheet is already off-screen (e.g. direct handoff from radar scan to QuickPreview). */
  skipHideTransition?: boolean;
  /** Coordinated mobile preview transition lifecycle phase (`closed` / `opening` / `open` / `closing`). */
  previewPhase?: MobilePreviewPhase;
  /** Invoked when the bottom sheet finishes gliding back into view during a `closing` transition. */
  onRestoreTransitionEnd?: () => void;
  initialScrollTop?: number;
  onScrollTopChange?: (scrollTop: number) => void;
  children: ReactNode;
}

interface DragTrackingState {
  pointerId: number;
  startY: number;
  lastY: number;
  lastTime: number;
  velocityY: number;
  moved: boolean;
}

/**
 * Google Maps / Apple Maps–style draggable mobile bottom sheet with 3 snap states (`map` / `split` / `list`).
 * Uses GPU-accelerated translate3d so the underlying MapLibre canvas never unmounts or flickers.
 */
export function MobileBottomSheet({
  mode,
  onModeChange,
  containerHeight,
  restaurantCount,
  streetCount = 0,
  totalCount,
  isFiltered = false,
  hasSelection,
  isTemporarilyHidden = false,
  skipHideTransition = false,
  previewPhase = 'closed',
  onRestoreTransitionEnd,
  initialScrollTop = 0,
  onScrollTopChange,
  children,
}: MobileBottomSheetProps) {
  const msg = useMessages();
  const prefersReducedMotion = usePrefersReducedMotion();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const savedScrollTopRef = useRef<number>(initialScrollTop);
  const wasHiddenRef = useRef<boolean>(isTemporarilyHidden);
  const dragRef = useRef<DragTrackingState | null>(null);
  const [dragDeltaY, setDragDeltaY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  // Preserve & restore scrollTop cleanly across temporary hide/show cycles AND DetailPage return
  useEffect(() => {
    const wasHidden = wasHiddenRef.current;
    wasHiddenRef.current = isTemporarilyHidden;

    if (isTemporarilyHidden) {
      // Only snapshot live DOM scrollTop on an active visible -> hidden transition
      if (!wasHidden && scrollContainerRef.current) {
        savedScrollTopRef.current = scrollContainerRef.current.scrollTop;
        onScrollTopChange?.(savedScrollTopRef.current);
      }
      // Cancel any in-flight drag immediately to prevent stuck sheet states during rapid taps
      dragRef.current = null;
      setIsDragging(false);
      setDragDeltaY(0);
      return undefined;
    }

    // Sheet is visible (initial mount or hidden -> visible restore): apply saved scrollTop
    const el = scrollContainerRef.current;
    const targetScroll = savedScrollTopRef.current;
    if (el && el.scrollTop !== targetScroll) {
      el.scrollTop = targetScroll;
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        const frameId = window.requestAnimationFrame(() => {
          if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTop = targetScroll;
          }
        });
        return () => window.cancelAnimationFrame(frameId);
      }
    }
    return undefined;
  }, [isTemporarilyHidden, onScrollTopChange]);

  const offsets = computeSheetSnapOffsets(containerHeight);
  const baseTranslateY = offsets[mode];
  const clampedTranslateY = isTemporarilyHidden
    ? getSheetHiddenTranslateY(containerHeight)
    : Math.min(offsets.map, Math.max(offsets.list, baseTranslateY + dragDeltaY));

  const finishDrag = useCallback(
    (deltaY: number, velocityY: number, moved: boolean) => {
      dragRef.current = null;
      setIsDragging(false);
      setDragDeltaY(0);

      if (!moved) {
        onModeChange(getNextModeOnHandleTap(mode));
        return;
      }

      const nextMode = resolveNextSheetMode({
        currentMode: mode,
        dragDeltaY: deltaY,
        velocityY,
        containerHeight,
      });
      onModeChange(nextMode);
    },
    [containerHeight, mode, onModeChange],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (isTemporarilyHidden) return;
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      event.currentTarget.setPointerCapture(event.pointerId);
      const now = performance.now();
      dragRef.current = {
        pointerId: event.pointerId,
        startY: event.clientY,
        lastY: event.clientY,
        lastTime: now,
        velocityY: 0,
        moved: false,
      };
      setIsDragging(true);
      setDragDeltaY(0);
    },
    [isTemporarilyHidden],
  );

  const handlePointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;

    const now = performance.now();
    const dt = Math.max(1, now - state.lastTime);
    const dy = event.clientY - state.lastY;
    const totalDelta = event.clientY - state.startY;

    state.velocityY = dy / dt;
    state.lastY = event.clientY;
    state.lastTime = now;
    if (Math.abs(totalDelta) >= 6) {
      state.moved = true;
    }

    setDragDeltaY(totalDelta);
  }, []);

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const state = dragRef.current;
      if (!state || state.pointerId !== event.pointerId) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      const totalDelta = event.clientY - state.startY;
      finishDrag(totalDelta, state.velocityY, state.moved);
    },
    [finishDrag],
  );

  const handlePointerCancel = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setIsDragging(false);
    setDragDeltaY(0);
  }, []);

  // Touch handoff when user pulls down from the very top of the scrolled list
  const listTouchStartYRef = useRef<number | null>(null);
  const listPullingSheetRef = useRef(false);
  const listLastYRef = useRef(0);
  const listLastTimeRef = useRef(0);
  const listVelocityRef = useRef(0);

  const handleListTouchStart = useCallback(
    (event: React.TouchEvent<HTMLDivElement>) => {
      if (mode === 'map') return;
      const touch = event.touches[0];
      if (!touch) return;
      const scrollEl = scrollContainerRef.current;
      if (scrollEl && scrollEl.scrollTop <= 0) {
        listTouchStartYRef.current = touch.clientY;
        listLastYRef.current = touch.clientY;
        listLastTimeRef.current = performance.now();
        listVelocityRef.current = 0;
        listPullingSheetRef.current = false;
      } else {
        listTouchStartYRef.current = null;
      }
    },
    [mode],
  );

  const handleListTouchMove = useCallback((event: React.TouchEvent<HTMLDivElement>) => {
    const startY = listTouchStartYRef.current;
    if (startY === null) return;
    const touch = event.touches[0];
    if (!touch) return;
    const scrollEl = scrollContainerRef.current;
    const deltaY = touch.clientY - startY;

    if (!listPullingSheetRef.current) {
      // Only hand off to sheet drag when pulling down at scrollTop === 0
      if (deltaY > 10 && (!scrollEl || scrollEl.scrollTop <= 0)) {
        listPullingSheetRef.current = true;
        setIsDragging(true);
      } else if (deltaY < -6) {
        listTouchStartYRef.current = null;
        return;
      } else {
        return;
      }
    }

    const now = performance.now();
    const dt = Math.max(1, now - listLastTimeRef.current);
    listVelocityRef.current = (touch.clientY - listLastYRef.current) / dt;
    listLastYRef.current = touch.clientY;
    listLastTimeRef.current = now;
    setDragDeltaY(Math.max(0, deltaY));
  }, []);

  const handleListTouchEnd = useCallback(() => {
    if (!listPullingSheetRef.current) {
      listTouchStartYRef.current = null;
      return;
    }
    const finalDelta = Math.max(0, listLastYRef.current - (listTouchStartYRef.current ?? 0));
    const velocity = listVelocityRef.current;
    listTouchStartYRef.current = null;
    listPullingSheetRef.current = false;
    setIsDragging(false);
    setDragDeltaY(0);

    const nextMode = resolveNextSheetMode({
      currentMode: mode,
      dragDeltaY: finalDelta,
      velocityY: velocity,
      containerHeight,
    });
    onModeChange(nextMode);
  }, [containerHeight, mode, onModeChange]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (isTemporarilyHidden) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onModeChange(getNextModeOnHandleTap(mode));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        onModeChange(mode === 'map' ? 'split' : 'list');
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        onModeChange(mode === 'list' ? 'split' : 'map');
      }
    },
    [isTemporarilyHidden, mode, onModeChange],
  );

  // Keep list body layout height derived from `mode` even while temporarily hidden so scrollTop never resets to 0
  const layoutTranslateY = isTemporarilyHidden ? offsets[mode] : clampedTranslateY;
  const visibleSheetHeight = Math.max(56, containerHeight - layoutTranslateY);
  const transitionValue =
    skipHideTransition && isTemporarilyHidden
      ? 'none'
      : getBottomSheetTransitionValue({
          isDragging,
          isTemporarilyHidden,
          previewPhase,
          reducedMotion: prefersReducedMotion,
        });

  return (
    <section
      aria-label={msg.sheet.regionAria}
      aria-hidden={isTemporarilyHidden}
      data-testid="mobile-bottom-sheet"
      data-sheet-mode={mode}
      data-sheet-hidden={isTemporarilyHidden ? 'true' : 'false'}
      data-preview-phase={previewPhase}
      onTransitionEnd={(event) => {
        if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;
        if (!isTemporarilyHidden && previewPhase === 'closing') {
          onRestoreTransitionEnd?.();
        }
      }}
      style={{
        height: `${Math.max(320, containerHeight - offsets.list)}px`,
        transform: `translate3d(0, ${clampedTranslateY}px, 0)`,
        opacity: isTemporarilyHidden ? 0 : 1,
        transition: transitionValue,
      }}
      className={cn(
        'absolute inset-x-0 top-0 z-20 flex flex-col rounded-t-[24px] border-t border-line bg-canvas shadow-[var(--shadow-lg)] will-change-transform',
        isTemporarilyHidden ? 'pointer-events-none' : 'pointer-events-auto',
      )}
    >
      {/* Draggable Handle Header (touch-action: none prevents map/page conflict) */}
      <div
        role="button"
        tabIndex={isTemporarilyHidden ? -1 : 0}
        aria-label={
          mode === 'map'
            ? msg.sheet.tapExpandAria
            : mode === 'split'
              ? msg.sheet.tapToggleAria
              : msg.sheet.tapCollapseAria
        }
        data-testid="sheet-drag-handle"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleKeyDown}
        className={cn(
          'flex shrink-0 cursor-grab touch-none flex-col items-center select-none active:cursor-grabbing',
          mode === 'map' ? 'px-4 pt-2.5 pb-3' : 'px-4 pt-2.5 pb-2',
        )}
      >
        <span aria-hidden="true" className="h-1 w-10 rounded-full bg-ink-muted/35" />

        {mode === 'map' && (
          <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
            <ChevronUp className="h-3.5 w-3.5 text-ink-muted" />
            <span>
              {streetCount
                ? msg.sheet.streetCombinedSummary(restaurantCount, streetCount)
                : isFiltered
                  ? msg.sheet.filteredSummary(restaurantCount)
                  : msg.sheet.exploreSummary(restaurantCount)}
            </span>
          </div>
        )}

        {mode === 'list' && (
          <div
            data-testid="list-pane-header"
            className="mt-1.5 flex w-full items-center justify-between"
          >
            <span className="text-xs font-semibold text-ink">
              {streetCount
                ? msg.sheet.listHeaderStreetCombined(restaurantCount, streetCount)
                : isFiltered && typeof totalCount === 'number'
                  ? msg.sheet.listHeaderFiltered(restaurantCount, totalCount)
                  : msg.sheet.listHeaderAll(restaurantCount)}
            </span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-ink-muted">
              <ChevronDown className="h-3.5 w-3.5" />
              <span>{msg.sheet.swipeBackMap}</span>
            </span>
          </div>
        )}
      </div>

      {/* Scrollable Restaurant List Body */}
      <div
        ref={scrollContainerRef}
        data-testid="list-pane"
        data-scroll-container="true"
        aria-hidden={mode === 'map' || isTemporarilyHidden}
        onScroll={(event) => {
          if (isTemporarilyHidden) return;
          const nextTop = event.currentTarget.scrollTop;
          savedScrollTopRef.current = nextTop;
          onScrollTopChange?.(nextTop);
        }}
        onTouchStart={handleListTouchStart}
        onTouchMove={handleListTouchMove}
        onTouchEnd={handleListTouchEnd}
        style={{
          maxHeight:
            mode === 'map' && !isDragging
              ? '0px'
              : `${Math.max(0, visibleSheetHeight - (mode === 'list' ? 48 : 28))}px`,
        }}
        className={cn(
          'pb-safe min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-4',
          mode === 'map' &&
            !isDragging &&
            'invisible pointer-events-none overflow-hidden py-0 opacity-0',
          mode === 'map' && isDragging && 'pointer-events-none overflow-hidden opacity-0',
          isTemporarilyHidden && 'pointer-events-none',
          hasSelection && !isTemporarilyHidden && mode !== 'map' && 'pb-52',
        )}
      >
        {children}
      </div>
    </section>
  );
}
