export type MobilePreviewPhase = 'closed' | 'opening' | 'open' | 'closing';

/** Primary slide displacement duration (ms) tuned for Apple Maps–style silky handoff. */
export const PREVIEW_TRANSITION_DURATION_MS = 400;

/** Coordinated overlap stagger (ms) so the outgoing surface leads before the incoming surface glides in. */
export const PREVIEW_TRANSITION_STAGGER_MS = 60;

/** Balanced Apple Maps–style deceleration curve (~52% at 100ms, ~81% at 200ms, ~95% at 300ms, zero overshoot). */
export const PREVIEW_TRANSITION_EASING = 'cubic-bezier(0.25, 0.8, 0.25, 1)';

/** Auxiliary opacity fade durations & delays so both surfaces stay solid during their primary glide. */
export const SHEET_HIDE_OPACITY_DURATION_MS = 140;
export const SHEET_HIDE_OPACITY_DELAY_MS = 260;
export const SHEET_RESTORE_OPACITY_DURATION_MS = 120;
export const PREVIEW_ENTER_OPACITY_DURATION_MS = 140;
export const PREVIEW_EXIT_OPACITY_DURATION_MS = 140;
export const PREVIEW_EXIT_OPACITY_DELAY_MS = 260;

/** Safety fallback timeout (ms) ONLY if `transitionend` is dropped (e.g. background tab). */
export const PREVIEW_TRANSITION_FALLBACK_MS =
  PREVIEW_TRANSITION_DURATION_MS + PREVIEW_TRANSITION_STAGGER_MS + 140;

export interface MobilePreviewTransitionState {
  phase: MobilePreviewPhase;
  /** Restaurant ID kept rendered during `opening`, `open`, and `closing` exit transitions. */
  renderedRestaurantId: string | null;
  /** False only on Frame 0 mount of `opening` so the browser paints off-screen before transitioning in. */
  isPreviewEntered: boolean;
}

export type MobilePreviewTransitionEvent =
  | { type: 'SELECT'; restaurantId: string; reducedMotion: boolean }
  | { type: 'CLOSE'; reducedMotion: boolean }
  | { type: 'ENTER_FRAME_READY' }
  | { type: 'OPEN_COMPLETE' }
  | { type: 'CLOSE_COMPLETE' }
  | { type: 'SYNC_DESKTOP'; isDesktop: boolean; selectedId: string | null }
  | { type: 'REDUCED_MOTION_CHANGED'; reducedMotion: boolean; selectedId: string | null };

export function createInitialMobilePreviewState(
  initialSelectedId: string | null,
): MobilePreviewTransitionState {
  if (initialSelectedId) {
    // Returning from DetailPage with an already-selected restaurant starts settled (`open`), zero re-animation
    return {
      phase: 'open',
      renderedRestaurantId: initialSelectedId,
      isPreviewEntered: true,
    };
  }
  return {
    phase: 'closed',
    renderedRestaurantId: null,
    isPreviewEntered: false,
  };
}

/**
 * Pure 4-phase mobile transition state machine (`closed` / `opening` / `open` / `closing`).
 * Handles normal choreography, rapid interruption (close mid-open, re-select mid-close),
 * in-place restaurant switching without re-collapsing the sheet, desktop breakpoint crossing,
 * and immediate reduced-motion settlement.
 */
export function reduceMobilePreviewState(
  state: MobilePreviewTransitionState,
  event: MobilePreviewTransitionEvent,
): MobilePreviewTransitionState {
  switch (event.type) {
    case 'SELECT': {
      if (event.reducedMotion) {
        return {
          phase: 'open',
          renderedRestaurantId: event.restaurantId,
          isPreviewEntered: true,
        };
      }
      // Switching restaurant while already `open` updates content in-place without re-playing animations
      if (state.phase === 'open') {
        return {
          ...state,
          renderedRestaurantId: event.restaurantId,
        };
      }
      // Selecting while `opening` updates content seamlessly without restarting enter animation
      if (state.phase === 'opening') {
        return {
          ...state,
          renderedRestaurantId: event.restaurantId,
        };
      }
      // Selecting while `closing` interrupts exit mid-flight: container is already mounted, reverse straight back in!
      if (state.phase === 'closing') {
        return {
          phase: 'opening',
          renderedRestaurantId: event.restaurantId,
          isPreviewEntered: true,
        };
      }
      // Selecting from `closed`: mount off-screen first (`isPreviewEntered: false`) so next paint triggers slide-up
      return {
        phase: 'opening',
        renderedRestaurantId: event.restaurantId,
        isPreviewEntered: false,
      };
    }

    case 'ENTER_FRAME_READY': {
      if (state.phase !== 'opening' || state.isPreviewEntered) return state;
      return {
        ...state,
        isPreviewEntered: true,
      };
    }

    case 'OPEN_COMPLETE': {
      if (state.phase !== 'opening') return state;
      return {
        ...state,
        phase: 'open',
        isPreviewEntered: true,
      };
    }

    case 'CLOSE': {
      if (state.phase === 'closed') return state;
      if (event.reducedMotion || !state.renderedRestaurantId) {
        return {
          phase: 'closed',
          renderedRestaurantId: null,
          isPreviewEntered: false,
        };
      }
      if (state.phase === 'closing') return state;
      // Keep `renderedRestaurantId` mounted while sliding down off-screen
      return {
        phase: 'closing',
        renderedRestaurantId: state.renderedRestaurantId,
        isPreviewEntered: false,
      };
    }

    case 'CLOSE_COMPLETE': {
      if (state.phase !== 'closing') return state;
      return {
        phase: 'closed',
        renderedRestaurantId: null,
        isPreviewEntered: false,
      };
    }

    case 'SYNC_DESKTOP': {
      if (!event.isDesktop) return state;
      if (event.selectedId) {
        return {
          phase: 'open',
          renderedRestaurantId: event.selectedId,
          isPreviewEntered: true,
        };
      }
      return {
        phase: 'closed',
        renderedRestaurantId: null,
        isPreviewEntered: false,
      };
    }

    case 'REDUCED_MOTION_CHANGED': {
      if (!event.reducedMotion) return state;
      if (event.selectedId) {
        return {
          phase: 'open',
          renderedRestaurantId: event.selectedId,
          isPreviewEntered: true,
        };
      }
      return {
        phase: 'closed',
        renderedRestaurantId: null,
        isPreviewEntered: false,
      };
    }
  }
}

/**
 * Computes exact CSS `transition` value for `MobileBottomSheet` so `transform` and auxiliary
 * `opacity` follow coordinated Apple Maps choreography without vanishing prematurely.
 */
export function getBottomSheetTransitionValue(params: {
  isDragging: boolean;
  isTemporarilyHidden: boolean;
  previewPhase: MobilePreviewPhase;
  reducedMotion: boolean;
}): string {
  const { isDragging, isTemporarilyHidden, previewPhase, reducedMotion } = params;
  if (isDragging || reducedMotion) return 'none';

  // Sliding down out of view when a restaurant is selected:
  // Sheet stays fully opaque (`opacity: 1`) during the first 240ms of its downward glide,
  // then softly fades out during the final 160ms as it clears the bottom edge.
  if (isTemporarilyHidden) {
    return `transform ${PREVIEW_TRANSITION_DURATION_MS}ms ${PREVIEW_TRANSITION_EASING} 0ms, opacity ${SHEET_HIDE_OPACITY_DURATION_MS}ms ease-out ${SHEET_HIDE_OPACITY_DELAY_MS}ms`;
  }

  // Sliding smoothly back up while QuickPreviewCard glides down:
  // Slight 65ms stagger lets the preview card clear first, followed by identical 400ms ascent rhythm.
  if (previewPhase === 'closing') {
    return `transform ${PREVIEW_TRANSITION_DURATION_MS}ms ${PREVIEW_TRANSITION_EASING} ${PREVIEW_TRANSITION_STAGGER_MS}ms, opacity ${SHEET_RESTORE_OPACITY_DURATION_MS}ms ease-out ${PREVIEW_TRANSITION_STAGGER_MS}ms`;
  }

  // Standard user snap-point release (`map` <-> `split` <-> `list`)
  return `transform 320ms ${PREVIEW_TRANSITION_EASING} 0ms, opacity 180ms ease-out 0ms`;
}

export interface QuickPreviewMotionStyle {
  transform: string;
  opacity: number;
  transition: string;
  isInteractive: boolean;
}

/**
 * Computes exact GPU-composited `transform`, auxiliary `opacity`, and coordinated `transition`
 * for the mobile `QuickPreviewCard` overlay container across all 4 lifecycle phases.
 */
export function getQuickPreviewMotionStyle(params: {
  phase: MobilePreviewPhase;
  isEntered: boolean;
  reducedMotion: boolean;
}): QuickPreviewMotionStyle {
  const { phase, isEntered, reducedMotion } = params;
  const offscreenTransform = 'translate3d(0, calc(100% + 28px), 0)';
  const settledTransform = 'translate3d(0, 0, 0)';

  if (reducedMotion) {
    const visible = phase === 'opening' || phase === 'open';
    return {
      transform: visible ? settledTransform : offscreenTransform,
      opacity: visible ? 1 : 0,
      transition: 'none',
      isInteractive: visible,
    };
  }

  // Frame 0 initial mount before paint commit -> parked cleanly below viewport with no transition
  if (phase === 'opening' && !isEntered) {
    return {
      transform: offscreenTransform,
      opacity: 0,
      transition: 'none',
      isInteractive: true,
    };
  }

  // Active slide-in (starts after 65ms stagger so Bottom Sheet leads smoothly downward) or settled open
  if (phase === 'opening' || phase === 'open') {
    return {
      transform: settledTransform,
      opacity: 1,
      transition: `transform ${PREVIEW_TRANSITION_DURATION_MS}ms ${PREVIEW_TRANSITION_EASING} ${PREVIEW_TRANSITION_STAGGER_MS}ms, opacity ${PREVIEW_ENTER_OPACITY_DURATION_MS}ms ease-out ${PREVIEW_TRANSITION_STAGGER_MS}ms`,
      isInteractive: true,
    };
  }

  // Active slide-out (`closing`): leads immediately at 0ms, stays fully visible for first 220ms
  // while sliding downward, then softly fades out at the bottom edge (`220ms -> 400ms`).
  return {
    transform: offscreenTransform,
    opacity: 0,
    transition: `transform ${PREVIEW_TRANSITION_DURATION_MS}ms ${PREVIEW_TRANSITION_EASING} 0ms, opacity ${PREVIEW_EXIT_OPACITY_DURATION_MS}ms ease-out ${PREVIEW_EXIT_OPACITY_DELAY_MS}ms`,
    isInteractive: false,
  };
}
