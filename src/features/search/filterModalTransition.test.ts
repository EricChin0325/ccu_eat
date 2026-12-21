import { describe, expect, it } from 'vitest';
import {
  FILTER_MODAL_TRANSITION_DURATION_MS,
  createInitialFilterModalState,
  getFilterModalMotionStyle,
  reduceFilterModalState,
} from './filterModalTransition';

describe('filterModalTransition state machine', () => {
  it('follows closed -> opening (Frame 0) -> opening (entered) -> open -> closing -> closed lifecycle', () => {
    let state = createInitialFilterModalState();
    expect(state).toEqual({ phase: 'closed', isEntered: false });

    // Open starts off-screen at Frame 0
    state = reduceFilterModalState(state, { type: 'OPEN', reducedMotion: false });
    expect(state).toEqual({ phase: 'opening', isEntered: false });
    const frame0Mobile = getFilterModalMotionStyle({
      ...state,
      isDesktop: false,
      reducedMotion: false,
    });
    expect(frame0Mobile.panelTransform).toBe('translate3d(0, 100%, 0)');
    expect(frame0Mobile.panelTransition).toBe('none');
    expect(frame0Mobile.backdropOpacity).toBe(0);

    // Next paint frame triggers glide-in transition
    state = reduceFilterModalState(state, { type: 'ENTER_FRAME_READY' });
    expect(state).toEqual({ phase: 'opening', isEntered: true });
    const glidingInMobile = getFilterModalMotionStyle({
      ...state,
      isDesktop: false,
      reducedMotion: false,
    });
    expect(glidingInMobile.panelTransform).toBe('translate3d(0, 0, 0)');
    expect(glidingInMobile.panelTransition).toContain(`${FILTER_MODAL_TRANSITION_DURATION_MS}ms`);
    expect(glidingInMobile.backdropOpacity).toBe(1);

    // Transition end settles to open
    state = reduceFilterModalState(state, { type: 'OPEN_COMPLETE' });
    expect(state).toEqual({ phase: 'open', isEntered: true });

    // Close starts downward glide-out
    state = reduceFilterModalState(state, { type: 'CLOSE', reducedMotion: false });
    expect(state).toEqual({ phase: 'closing', isEntered: false });
    const glidingOutMobile = getFilterModalMotionStyle({
      ...state,
      isDesktop: false,
      reducedMotion: false,
    });
    expect(glidingOutMobile.panelTransform).toBe('translate3d(0, 100%, 0)');
    expect(glidingOutMobile.panelTransition).toContain(`${FILTER_MODAL_TRANSITION_DURATION_MS}ms`);
    expect(glidingOutMobile.isInteractive).toBe(false);

    // Close complete unmounts modal
    state = reduceFilterModalState(state, { type: 'CLOSE_COMPLETE' });
    expect(state).toEqual({ phase: 'closed', isEntered: false });
  });

  it('handles rapid mid-close reopen interruption seamlessly without jumping back to Frame 0', () => {
    let state = reduceFilterModalState(createInitialFilterModalState(), {
      type: 'OPEN',
      reducedMotion: false,
    });
    state = reduceFilterModalState(state, { type: 'ENTER_FRAME_READY' });
    state = reduceFilterModalState(state, { type: 'CLOSE', reducedMotion: false });
    expect(state.phase).toBe('closing');

    // Reopen mid-close reverses directly to entered opening!
    state = reduceFilterModalState(state, { type: 'OPEN', reducedMotion: false });
    expect(state).toEqual({ phase: 'opening', isEntered: true });
  });

  it('respects prefers-reduced-motion immediately with zero transition duration', () => {
    let state = reduceFilterModalState(createInitialFilterModalState(), {
      type: 'OPEN',
      reducedMotion: true,
    });
    expect(state).toEqual({ phase: 'open', isEntered: true });
    const style = getFilterModalMotionStyle({
      ...state,
      isDesktop: true,
      reducedMotion: true,
    });
    expect(style.panelTransition).toBe('none');
    expect(style.backdropTransition).toBe('none');

    state = reduceFilterModalState(state, { type: 'CLOSE', reducedMotion: true });
    expect(state).toEqual({ phase: 'closed', isEntered: false });
  });
});
