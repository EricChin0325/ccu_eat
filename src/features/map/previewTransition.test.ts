import { describe, expect, it } from 'vitest';
import {
  PREVIEW_TRANSITION_DURATION_MS,
  PREVIEW_TRANSITION_EASING,
  PREVIEW_TRANSITION_STAGGER_MS,
  createInitialMobilePreviewState,
  getBottomSheetTransitionValue,
  getQuickPreviewMotionStyle,
  reduceMobilePreviewState,
} from './previewTransition';

describe('previewTransition 4-phase mobile animation state machine', () => {
  it('initializes as closed when unselected and settled open when returning from DetailPage with selection', () => {
    expect(createInitialMobilePreviewState(null)).toEqual({
      phase: 'closed',
      renderedRestaurantId: null,
      isPreviewEntered: false,
    });

    expect(createInitialMobilePreviewState('ccu-zhongchi-abao')).toEqual({
      phase: 'open',
      renderedRestaurantId: 'ccu-zhongchi-abao',
      isPreviewEntered: true,
    });
  });

  it('walks through closed -> opening (Frame 0 -> entered) -> open -> closing -> closed cleanly', () => {
    let state = createInitialMobilePreviewState(null);

    // Select from closed -> Frame 0 off-screen mount (`isPreviewEntered: false`)
    state = reduceMobilePreviewState(state, {
      type: 'SELECT',
      restaurantId: 'ccu-dachi-chiviens',
      reducedMotion: false,
    });
    expect(state).toEqual({
      phase: 'opening',
      renderedRestaurantId: 'ccu-dachi-chiviens',
      isPreviewEntered: false,
    });

    // Double-rAF paint commit -> slide-in begins (`isPreviewEntered: true`)
    state = reduceMobilePreviewState(state, { type: 'ENTER_FRAME_READY' });
    expect(state.phase).toBe('opening');
    expect(state.isPreviewEntered).toBe(true);

    // Transform transitionend -> settled `open`
    state = reduceMobilePreviewState(state, { type: 'OPEN_COMPLETE' });
    expect(state).toEqual({
      phase: 'open',
      renderedRestaurantId: 'ccu-dachi-chiviens',
      isPreviewEntered: true,
    });

    // Close -> enters `closing` while KEEPING renderedRestaurantId mounted for exit slide-down
    state = reduceMobilePreviewState(state, { type: 'CLOSE', reducedMotion: false });
    expect(state).toEqual({
      phase: 'closing',
      renderedRestaurantId: 'ccu-dachi-chiviens',
      isPreviewEntered: false,
    });

    // Exit transitionend -> clears renderedRestaurantId and settles `closed`
    state = reduceMobilePreviewState(state, { type: 'CLOSE_COMPLETE' });
    expect(state).toEqual({
      phase: 'closed',
      renderedRestaurantId: null,
      isPreviewEntered: false,
    });
  });

  it('handles rapid interruptions: close mid-opening, re-select mid-closing, and in-place switch while open', () => {
    // 1. Close immediately while still opening
    let state = reduceMobilePreviewState(createInitialMobilePreviewState(null), {
      type: 'SELECT',
      restaurantId: 'r1',
      reducedMotion: false,
    });
    state = reduceMobilePreviewState(state, { type: 'ENTER_FRAME_READY' });
    state = reduceMobilePreviewState(state, { type: 'CLOSE', reducedMotion: false });
    expect(state.phase).toBe('closing');
    expect(state.renderedRestaurantId).toBe('r1');

    // 2. Re-select a different restaurant while still closing -> reverses immediately without unmounting
    state = reduceMobilePreviewState(state, {
      type: 'SELECT',
      restaurantId: 'r2',
      reducedMotion: false,
    });
    expect(state).toEqual({
      phase: 'opening',
      renderedRestaurantId: 'r2',
      isPreviewEntered: true,
    });

    // 3. Switch restaurant while already `open` -> stays `open` in-place (no sheet re-animation!)
    state = reduceMobilePreviewState(state, { type: 'OPEN_COMPLETE' });
    state = reduceMobilePreviewState(state, {
      type: 'SELECT',
      restaurantId: 'r3',
      reducedMotion: false,
    });
    expect(state).toEqual({
      phase: 'open',
      renderedRestaurantId: 'r3',
      isPreviewEntered: true,
    });
  });

  it('skips intermediate animation phases immediately under prefers-reduced-motion and desktop sync', () => {
    let state = reduceMobilePreviewState(createInitialMobilePreviewState(null), {
      type: 'SELECT',
      restaurantId: 'r1',
      reducedMotion: true,
    });
    expect(state).toEqual({
      phase: 'open',
      renderedRestaurantId: 'r1',
      isPreviewEntered: true,
    });

    state = reduceMobilePreviewState(state, { type: 'CLOSE', reducedMotion: true });
    expect(state).toEqual({
      phase: 'closed',
      renderedRestaurantId: null,
      isPreviewEntered: false,
    });

    // Enabling reduced motion mid-closing settles immediately
    const midClosing = reduceMobilePreviewState(createInitialMobilePreviewState('r1'), {
      type: 'CLOSE',
      reducedMotion: false,
    });
    expect(midClosing.phase).toBe('closing');
    expect(
      reduceMobilePreviewState(midClosing, {
        type: 'REDUCED_MOTION_CHANGED',
        reducedMotion: true,
        selectedId: null,
      }),
    ).toEqual({
      phase: 'closed',
      renderedRestaurantId: null,
      isPreviewEntered: false,
    });

    // Crossing to desktop mid-opening settles cleanly
    const midOpening = reduceMobilePreviewState(createInitialMobilePreviewState(null), {
      type: 'SELECT',
      restaurantId: 'r1',
      reducedMotion: false,
    });
    expect(
      reduceMobilePreviewState(midOpening, {
        type: 'SYNC_DESKTOP',
        isDesktop: true,
        selectedId: 'r1',
      }),
    ).toEqual({
      phase: 'open',
      renderedRestaurantId: 'r1',
      isPreviewEntered: true,
    });
  });

  it('produces symmetric 400ms Apple Maps choreography where neither surface fades out before sliding', () => {
    // Bottom Sheet hiding: transform starts at 0ms (400ms), opacity stays 1.0 for 260ms before fading!
    const sheetHide = getBottomSheetTransitionValue({
      isDragging: false,
      isTemporarilyHidden: true,
      previewPhase: 'opening',
      reducedMotion: false,
    });
    expect(sheetHide).toContain(
      `transform ${PREVIEW_TRANSITION_DURATION_MS}ms ${PREVIEW_TRANSITION_EASING} 0ms`,
    );
    expect(sheetHide).toContain('opacity 140ms ease-out 260ms');

    // Bottom Sheet restoring during closing: starts after 60ms stagger with identical 400ms curve
    const sheetRestore = getBottomSheetTransitionValue({
      isDragging: false,
      isTemporarilyHidden: false,
      previewPhase: 'closing',
      reducedMotion: false,
    });
    expect(sheetRestore).toContain(
      `transform ${PREVIEW_TRANSITION_DURATION_MS}ms ${PREVIEW_TRANSITION_EASING} ${PREVIEW_TRANSITION_STAGGER_MS}ms`,
    );

    // Dragging or reduced-motion disables transition completely
    expect(
      getBottomSheetTransitionValue({
        isDragging: true,
        isTemporarilyHidden: false,
        previewPhase: 'closed',
        reducedMotion: false,
      }),
    ).toBe('none');
    expect(
      getBottomSheetTransitionValue({
        isDragging: false,
        isTemporarilyHidden: true,
        previewPhase: 'opening',
        reducedMotion: true,
      }),
    ).toBe('none');

    // QuickPreview Frame 0 starts off-screen with transition: none
    const frame0 = getQuickPreviewMotionStyle({
      phase: 'opening',
      isEntered: false,
      reducedMotion: false,
    });
    expect(frame0.transform).toContain('100%');
    expect(frame0.transition).toBe('none');

    // QuickPreview entered glides up after 60ms stagger over 400ms
    const entering = getQuickPreviewMotionStyle({
      phase: 'opening',
      isEntered: true,
      reducedMotion: false,
    });
    expect(entering.transform).toBe('translate3d(0, 0, 0)');
    expect(entering.opacity).toBe(1);
    expect(entering.transition).toContain(
      `transform ${PREVIEW_TRANSITION_DURATION_MS}ms ${PREVIEW_TRANSITION_EASING} ${PREVIEW_TRANSITION_STAGGER_MS}ms`,
    );

    // QuickPreview closing leads at 0ms over 400ms and keeps opacity visible for first 260ms
    const closing = getQuickPreviewMotionStyle({
      phase: 'closing',
      isEntered: false,
      reducedMotion: false,
    });
    expect(closing.transform).toContain('100%');
    expect(closing.isInteractive).toBe(false);
    expect(closing.transition).toContain(
      `transform ${PREVIEW_TRANSITION_DURATION_MS}ms ${PREVIEW_TRANSITION_EASING} 0ms`,
    );
    expect(closing.transition).toContain('opacity 140ms ease-out 260ms');
  });
});
