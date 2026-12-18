export const FOCUS_MIN_ZOOM = 16.5;
export const FOCUS_MAX_ZOOM = 18;
export const FOCUS_DURATION_MS = 460;

export interface RestaurantFocusCameraInput {
  currentZoom: number;
  isDesktop: boolean;
  mapHeightPx: number;
  bottomInsetPx: number;
  reducedMotion: boolean;
}

export interface RestaurantFocusCameraPlan {
  zoom: number;
  padding: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  duration: number;
}

/**
 * Pure camera framing helper for focusing a selected restaurant pin (from either map tap or list click).
 * - Zooms smoothly into street-readable context (16.5) without over-zooming.
 * - Never forces zoom-out when user is already zoomed closer than 16.5.
 * - Offsets visual center cleanly into the unobstructed map area above QuickPreviewCard & below top pills.
 */
export function computeRestaurantFocusCamera({
  currentZoom,
  isDesktop,
  mapHeightPx,
  bottomInsetPx,
  reducedMotion,
}: RestaurantFocusCameraInput): RestaurantFocusCameraPlan {
  const safeHeight = Math.max(240, Math.round(mapHeightPx));
  const zoom =
    currentZoom >= FOCUS_MIN_ZOOM ? Math.min(FOCUS_MAX_ZOOM, currentZoom) : FOCUS_MIN_ZOOM;

  const topPadding = Math.min(64, Math.round(safeHeight * 0.14));
  const bottomPadding = isDesktop
    ? Math.min(250, Math.round(safeHeight * 0.36))
    : Math.min(Math.max(Math.round(bottomInsetPx), 236), Math.round(safeHeight * 0.56));

  return {
    zoom,
    padding: {
      top: topPadding,
      right: 16,
      bottom: bottomPadding,
      left: 16,
    },
    duration: reducedMotion ? 0 : FOCUS_DURATION_MS,
  };
}

/** Smooth cubic ease-out curve for MapLibre easeTo camera focus. */
export function cubicEaseOut(t: number): number {
  return 1 - (1 - t) ** 3;
}
