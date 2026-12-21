export type FilterModalPhase = 'closed' | 'opening' | 'open' | 'closing';

/** Primary slide/scale duration (ms) tuned for silky Apple-style fullscreen & dialog transitions. */
export const FILTER_MODAL_TRANSITION_DURATION_MS = 340;

/** Apple Maps / iOS sheet deceleration curve (zero overshoot, smooth momentum). */
export const FILTER_MODAL_TRANSITION_EASING = 'cubic-bezier(0.25, 0.8, 0.25, 1)';

/** Backdrop fade duration (ms). */
export const FILTER_MODAL_BACKDROP_DURATION_MS = 260;

/** Safety fallback timeout (ms) ONLY if `transitionend` is dropped (e.g. backgrounded tab). */
export const FILTER_MODAL_TRANSITION_FALLBACK_MS = FILTER_MODAL_TRANSITION_DURATION_MS + 140;

export interface FilterModalTransitionState {
  phase: FilterModalPhase;
  /** False only on Frame 0 mount of `opening` so the browser paints off-screen before gliding in. */
  isEntered: boolean;
}

export type FilterModalTransitionEvent =
  | { type: 'OPEN'; reducedMotion: boolean }
  | { type: 'CLOSE'; reducedMotion: boolean }
  | { type: 'ENTER_FRAME_READY' }
  | { type: 'OPEN_COMPLETE' }
  | { type: 'CLOSE_COMPLETE' }
  | { type: 'REDUCED_MOTION_CHANGED'; reducedMotion: boolean };

export function createInitialFilterModalState(): FilterModalTransitionState {
  return {
    phase: 'closed',
    isEntered: false,
  };
}

/**
 * Pure 4-phase transition state machine for the Fullscreen Mobile Filter Modal & Desktop Dialog.
 * Supports rapid open/close interruption mid-flight, Frame-0 off-screen commit, and reduced motion.
 */
export function reduceFilterModalState(
  state: FilterModalTransitionState,
  event: FilterModalTransitionEvent,
): FilterModalTransitionState {
  switch (event.type) {
    case 'OPEN': {
      if (event.reducedMotion) {
        return { phase: 'open', isEntered: true };
      }
      if (state.phase === 'open' || state.phase === 'opening') return state;
      // Interrupting mid-close: panel is already mounted, reverse straight back to settled open!
      if (state.phase === 'closing') {
        return { phase: 'opening', isEntered: true };
      }
      return { phase: 'opening', isEntered: false };
    }

    case 'ENTER_FRAME_READY': {
      if (state.phase !== 'opening' || state.isEntered) return state;
      return { phase: 'opening', isEntered: true };
    }

    case 'OPEN_COMPLETE': {
      if (state.phase !== 'opening') return state;
      return { phase: 'open', isEntered: true };
    }

    case 'CLOSE': {
      if (state.phase === 'closed') return state;
      if (event.reducedMotion) {
        return { phase: 'closed', isEntered: false };
      }
      if (state.phase === 'closing') return state;
      return { phase: 'closing', isEntered: false };
    }

    case 'CLOSE_COMPLETE': {
      if (state.phase !== 'closing') return state;
      return { phase: 'closed', isEntered: false };
    }

    case 'REDUCED_MOTION_CHANGED': {
      if (!event.reducedMotion) return state;
      if (state.phase === 'opening' || state.phase === 'open') {
        return { phase: 'open', isEntered: true };
      }
      return { phase: 'closed', isEntered: false };
    }
  }
}

export interface FilterModalMotionStyle {
  panelTransform: string;
  panelOpacity: number;
  panelTransition: string;
  backdropOpacity: number;
  backdropTransition: string;
  isInteractive: boolean;
}

/**
 * Computes exact GPU-composited motion styles for both mobile fullscreen sheet-up glide
 * and desktop refined modal dialog scale+fade.
 */
export function getFilterModalMotionStyle(params: {
  phase: FilterModalPhase;
  isEntered: boolean;
  isDesktop: boolean;
  reducedMotion: boolean;
}): FilterModalMotionStyle {
  const { phase, isEntered, isDesktop, reducedMotion } = params;
  const hiddenTransform = isDesktop
    ? 'translate3d(0, 14px, 0) scale(0.975)'
    : 'translate3d(0, 100%, 0)';
  const settledTransform = isDesktop ? 'translate3d(0, 0, 0) scale(1)' : 'translate3d(0, 0, 0)';

  if (reducedMotion) {
    const visible = phase === 'opening' || phase === 'open';
    return {
      panelTransform: visible ? settledTransform : hiddenTransform,
      panelOpacity: visible ? 1 : 0,
      panelTransition: 'none',
      backdropOpacity: visible ? 1 : 0,
      backdropTransition: 'none',
      isInteractive: visible,
    };
  }

  // Frame 0 mount before paint commit -> parked cleanly off-screen with zero transition
  if (phase === 'opening' && !isEntered) {
    return {
      panelTransform: hiddenTransform,
      panelOpacity: isDesktop ? 0 : 1,
      panelTransition: 'none',
      backdropOpacity: 0,
      backdropTransition: 'none',
      isInteractive: true,
    };
  }

  // Active glide-in or settled open
  if (phase === 'opening' || phase === 'open') {
    return {
      panelTransform: settledTransform,
      panelOpacity: 1,
      panelTransition: `transform ${FILTER_MODAL_TRANSITION_DURATION_MS}ms ${FILTER_MODAL_TRANSITION_EASING}, opacity ${isDesktop ? 220 : 180}ms ease-out`,
      backdropOpacity: 1,
      backdropTransition: `opacity ${FILTER_MODAL_BACKDROP_DURATION_MS}ms ease-out`,
      isInteractive: true,
    };
  }

  // Active glide-out (`closing`)
  return {
    panelTransform: hiddenTransform,
    panelOpacity: isDesktop ? 0 : 0.96,
    panelTransition: `transform ${FILTER_MODAL_TRANSITION_DURATION_MS}ms ${FILTER_MODAL_TRANSITION_EASING}, opacity ${isDesktop ? 200 : 160}ms ease-out ${isDesktop ? 0 : 180}ms`,
    backdropOpacity: 0,
    backdropTransition: `opacity ${FILTER_MODAL_BACKDROP_DURATION_MS}ms ease-out`,
    isInteractive: false,
  };
}
