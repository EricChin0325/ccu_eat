import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react';
import type { Map as CampusMap } from 'maplibre-gl';
import { Radar } from 'lucide-react';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import { useMessages } from '@/shared/i18n/messages';
import { cubicEaseOut, FOCUS_MIN_ZOOM } from '../map/focusCamera';
import { getMapVisualPalette } from '../map/mapVisualTheme';
import { slideHome } from './homeMotion';
import {
  computeUnpaddedFocusCenter,
  phases,
  radarDotDiameterForZoom,
  scanFrame,
  scanTiming,
  sweepFraction,
  worldPoint,
} from './scan';
import type { Draw } from './draw';

export type RadarMapRef = RefObject<CampusMap | null>;

interface FinalCamera {
  center: [number, number];
  zoom: number;
}

interface MapLease {
  map: CampusMap;
  resize: () => { top: number; left: number; bottom: number; right: number };
  stagePadding: () => { top: number; left: number; bottom: number; right: number };
  homePanePadding: () => { top: number; left: number; bottom: number; right: number };
  paneSize: () => { width: number; height: number };
  restore: () => void;
  hideLayers: () => void;
  release: (options?: { keepCamera?: boolean; finalCamera?: FinalCamera }) => void;
}

// Borrow the mounted map for one scan session.
// - On mid-scan cancel: restores the exact pre-scan camera.
// - On completed draw: releases in place at the winner's unpadded focus camera so closing QuickPreview never snaps back.
function borrowMap(map: CampusMap, stage: HTMLElement): MapLease | undefined {
  const container = map.getContainer();
  const pane = container.closest<HTMLElement>('[data-campus-pane]');
  if (
    !pane ||
    !['ready', 'degraded'].includes(container.parentElement?.dataset.mapStatus ?? '') ||
    !map.getSource('ccu-restaurants-source')
  )
    return;
  map.stop();
  const camera = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    padding: map.getPadding(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
  };
  const layers = map
    .getStyle()
    .layers.filter(
      (l) =>
        'source' in l &&
        (l.source === 'ccu-restaurants-source' || l.source === 'ccu-origin-source') &&
        l.layout?.visibility !== 'none',
    );
  const original = pane.getBoundingClientRect();
  const homePanePadding = () => {
    const box = original.width ? pane.getBoundingClientRect() : original;
    return box.width
      ? {
          left: Math.max(0, box.left),
          top: Math.max(0, box.top),
          right: Math.max(0, container.clientWidth - box.right),
          bottom: Math.max(0, container.clientHeight - box.bottom),
        }
      : { top: 0, left: 0, bottom: 0, right: 0 };
  };
  const homePadding = () => {
    const base = homePanePadding();
    const p = camera.padding;
    return original.width
      ? {
          left: (p.left ?? 0) + base.left,
          top: (p.top ?? 0) + base.top,
          right: (p.right ?? 0) + base.right,
          bottom: (p.bottom ?? 0) + base.bottom,
        }
      : p;
  };
  const paneSize = () => {
    const box = original.width ? pane.getBoundingClientRect() : original;
    return {
      width: box.width || stage.clientWidth || window.innerWidth,
      height: box.height || stage.clientHeight || window.innerHeight,
    };
  };

  container.dataset.radar = 'true';
  pane.dataset.radarMap = 'true';
  stage.dataset.live = 'true';

  function visibility(hidden: boolean) {
    for (const layer of layers) {
      if (map.getLayer(layer.id)) {
        map.setLayoutProperty(layer.id, 'visibility', hidden ? 'none' : 'visible');
      }
    }
  }
  visibility(true);

  const stagePadding = () => {
    const right = Math.max(0, container.clientWidth - stage.clientWidth);
    const bottom = Math.max(0, container.clientHeight - stage.clientHeight);
    pane.style.setProperty('--radar-right', right + 'px');
    pane.style.setProperty('--radar-bottom', bottom + 'px');
    return { top: 0, left: 0, bottom, right };
  };
  const resize = () => {
    map.resize();
    return stagePadding();
  };
  resize();
  map.jumpTo({ ...camera, padding: homePadding() });

  let released = false;
  return {
    map,
    resize,
    stagePadding,
    homePanePadding,
    paneSize,
    restore() {
      if (released) return;
      map.stop();
      map.easeTo({ ...camera, padding: homePadding(), duration: scanTiming.restore - 40 });
      visibility(false);
    },
    hideLayers: () => {
      if (!released) visibility(true);
    },
    release(options) {
      if (released) return;
      released = true;
      map.stop();
      delete pane.dataset.radarMap;
      pane.style.removeProperty('--radar-right');
      pane.style.removeProperty('--radar-bottom');
      visibility(false);
      map.resize();
      // Remove data-radar BEFORE final jumpTo so CampusMap's moveend listener syncs viewportRef & labels
      delete container.dataset.radar;
      if (options?.keepCamera && options.finalCamera) {
        map.jumpTo({
          center: options.finalCamera.center,
          zoom: options.finalCamera.zoom,
          padding: { top: 0, right: 0, left: 0, bottom: 0 },
          bearing: 0,
          pitch: 0,
        });
      } else if (options?.keepCamera) {
        map.jumpTo({
          center: map.getCenter(),
          zoom: map.getZoom(),
          padding: { top: 0, right: 0, left: 0, bottom: 0 },
          bearing: 0,
          pitch: 0,
        });
      } else {
        map.jumpTo(camera);
      }
      map.triggerRepaint();
    },
  };
}

export function RadarStage({
  draw,
  mapRef,
  theme,
  isDesktop,
  quickPreviewHeight,
  duration,
  onReveal,
  returning,
}: {
  draw: Draw;
  mapRef: RadarMapRef;
  theme: ResolvedTheme;
  isDesktop: boolean;
  quickPreviewHeight: number;
  duration: number;
  onReveal: (burst?: DOMRect) => void;
  returning: boolean;
}) {
  const msg = useMessages();
  const stage = useRef<HTMLDivElement>(null);
  const chrome = useRef<ReturnType<typeof slideHome> | undefined>(undefined);
  const session = useRef<MapLease | undefined>(undefined);
  const completedCameraRef = useRef<FinalCamera | null>(null);
  const onRevealRef = useRef(onReveal);
  const quickPreviewHeightRef = useRef(quickPreviewHeight);
  onRevealRef.current = onReveal;
  quickPreviewHeightRef.current = quickPreviewHeight;
  const palette = getMapVisualPalette(theme);

  useLayoutEffect(() => {
    const home = stage.current?.closest<HTMLElement>('[data-testid=home-page]');
    if (home && duration > 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      chrome.current = slideHome(home);
    }
    return () => {
      chrome.current?.release();
      chrome.current = undefined;
    };
  }, [duration]);

  useLayoutEffect(() => {
    const map = mapRef.current;
    if (!map || !stage.current) return;
    const canvas = map.getCanvas();
    const lease = borrowMap(map, stage.current);
    session.current = lease;
    return () => {
      // Atomic handoff: runs inside the exact same synchronous React unmount commit as dialog.close(),
      // MobileBottomSheet instant-hide, and QuickPreviewCard mount — zero black flash frames.
      if (canvas.isConnected) {
        const finalCamera = completedCameraRef.current;
        lease?.release(finalCamera ? { keepCamera: true, finalCamera } : { keepCamera: false });
      }
      session.current = undefined;
    };
  }, [mapRef]);

  useLayoutEffect(() => {
    const el = stage.current!;
    const lease = session.current;
    if (returning) {
      chrome.current?.restore({ keepBottomSheetHidden: false });
      lease?.restore();
      return;
    }

    const map = lease?.map;
    const dots = Array.from(el.querySelectorAll<HTMLElement>('.radar-point'));
    const rings = el.querySelector<HTMLElement>('.radar-rings-wrap')!;
    const sweep = el.querySelector<HTMLElement>('.radar-sweep')!;
    const points = draw.eligible.map(({ coordinates: c }) => [c.lng, c.lat] as [number, number]);
    const world = points.map(worldPoint);
    const selected = draw.eligible.findIndex((r) => r.id === draw.winner.id);
    const target = points[selected]!;
    const winner = dots[selected]!;
    const turns: number[] = [];
    const { intro, settle, travel } = phases(duration);

    let w = el.clientWidth;
    let h = el.clientHeight;
    let locked = !duration;
    let chromeRestored = false;
    let frameId = 0;
    let winnerStart = { x: w / 2, y: h / 2 };

    const move = (dot: HTMLElement, x: number, y: number) => {
      dot.style.transform = `translate3d(${x}px,${y}px,0)`;
    };

    let lastDotSize = -1;
    const syncDotSize = (zoom: number) => {
      const next = Math.round(radarDotDiameterForZoom(zoom) * 20) / 20;
      if (next !== lastDotSize) {
        lastDotSize = next;
        el.style.setProperty('--dot-size', `${next}px`);
      }
    };

    const computeFinalCamera = (): FinalCamera => {
      const paneH = lease?.paneSize().height ?? h;
      const finalZoom = FOCUS_MIN_ZOOM;
      const shiftUpPx = isDesktop
        ? Math.min(48, Math.round(paneH * 0.06))
        : Math.max(76, Math.round((Math.max(quickPreviewHeightRef.current + 24, 224) - 44) / 2));
      return {
        center: computeUnpaddedFocusCenter(target, finalZoom, shiftUpPx),
        zoom: finalZoom,
      };
    };

    // Instant completion for reduced-motion or single-candidate draws
    if (!duration) {
      const timerId = window.setTimeout(() => {
        completedCameraRef.current = computeFinalCamera();
        onRevealRef.current();
      }, 0);
      return () => window.clearTimeout(timerId);
    }

    const projectDotsLive = () => {
      if (!map) return;
      syncDotSize(map.getZoom());
      for (let i = 0; i < points.length; i += 1) {
        const pos = map.project(points[i]!);
        move(dots[i]!, pos.x, pos.y);
      }
    };

    let settledCenter = { x: w / 2, y: h / 2 };
    let scanGoal = scanFrame(world, w, h);

    const projectFallback = (progress: number) => {
      const eased = cubicEaseOut(Math.max(0, Math.min(1, progress)));
      const { x, y, zoom, radius } = scanGoal;
      syncDotSize(zoom);
      let reach = radius;
      for (let i = 0; i < world.length; i += 1) {
        const p = world[i]!;
        const targetX = w / 2 + (p.x - x) * 2 ** zoom;
        const targetY = h / 2 + (p.y - y) * 2 ** zoom;
        // Subtle zoom-in glide from a slightly wider framing in non-WebGL fallback mode
        const scaleFrom = 1.18 - 0.18 * eased;
        const posX = w / 2 + (targetX - w / 2) * scaleFrom;
        const posY = h / 2 + (targetY - h / 2) * scaleFrom;
        move(dots[i]!, posX, posY);
        if (progress >= 1) {
          turns[i] = sweepFraction(targetX - w / 2, targetY - h / 2);
          reach = Math.max(reach, Math.hypot(targetX - w / 2, targetY - h / 2) + 8);
          if (i === selected) winnerStart = { x: targetX, y: targetY };
        }
      }
      if (progress >= 1) {
        settledCenter = { x: w / 2, y: h / 2 };
        el.style.setProperty('--side', `${2 * reach}px`);
      }
    };

    const settleScanOverlay = () => {
      w = el.clientWidth;
      h = el.clientHeight;
      if (!map) {
        projectFallback(1);
        return;
      }
      syncDotSize(map.getZoom());
      const projected = points.map((pt) => map.project(pt));
      const cx = w / 2;
      const cy = h / 2;
      let reach = Math.max(24, Math.min(w / 2 - 14, h / 2 - Math.min(64, h * 0.14)));
      for (let i = 0; i < projected.length; i += 1) {
        const pos = projected[i]!;
        move(dots[i]!, pos.x, pos.y);
        turns[i] = sweepFraction(pos.x - cx, pos.y - cy);
        reach = Math.max(reach, Math.hypot(pos.x - cx, pos.y - cy) + 8);
        if (i === selected) winnerStart = pos;
      }
      settledCenter = { x: cx, y: cy };
      el.style.setProperty('--side', `${2 * reach}px`);
    };

    // Stage 1 & 2: Immediately project all candidate dots at current live map coordinates,
    // then smoothly move/zoom camera to the scan framing while dots stay glued to real streets.
    const beginIntroFlight = (ms: number, needsResize = false) => {
      const padding = needsResize ? lease?.resize() : lease?.stagePadding();
      w = el.clientWidth;
      h = el.clientHeight;
      scanGoal = scanFrame(world, w, h);
      if (map) {
        projectDotsLive();
        map.stop();
        map.easeTo({
          center: scanGoal.center,
          zoom: scanGoal.zoom,
          padding,
          bearing: 0,
          pitch: 0,
          duration: Math.max(0, ms),
          easing: cubicEaseOut,
        });
      } else {
        projectFallback(ms > 0 ? 0 : 1);
      }
    };

    beginIntroFlight(intro - 30, false);

    const observer = new ResizeObserver(() => {
      if (w !== el.clientWidth || h !== el.clientHeight) {
        w = el.clientWidth;
        h = el.clientHeight;
        if (!el.dataset.sweep) {
          beginIntroFlight(0, true);
        } else if (!locked) {
          settleScanOverlay();
        }
      }
    });
    observer.observe(el);

    const refresh = () => {
      lease?.hideLayers();
      if (el.dataset.sweep && !locked) settleScanOverlay();
      else projectDotsLive();
    };
    map?.on('style.load', refresh);

    // Stage-relative clocks guarantee every phase (intro flight -> radar fade-in + sweep -> winner focus)
    // plays in order without skipping the sweep if a slow GPU/CPU frame delays the intro camera flight.
    const introStart = performance.now();
    let sweepStart: number | null = null;
    let lockStart: number | null = null;
    let finalCam: FinalCamera | null = null;

    const tick = (time: number) => {
      const introElapsed = Math.max(0, time - introStart);

      // Stage 2: Camera moving to scan view — dots continuously track real street coordinates
      if (sweepStart === null && introElapsed < intro) {
        if (map) {
          projectDotsLive();
        } else {
          projectFallback(introElapsed / intro);
        }
        frameId = requestAnimationFrame(tick);
        return;
      }

      // Stage 3: Camera arrived — compute exact settled ring geometry and fade in radar
      if (sweepStart === null) {
        sweepStart = time;
        settleScanOverlay();
        el.dataset.sweep = 'true';
        frameId = requestAnimationFrame(tick);
        return;
      }

      // Stage 4 & 5: Radar sweep clockwise & winner settle
      if (!locked) {
        const sweepElapsed = Math.max(0, time - sweepStart);
        const turn = Math.min(1, sweepElapsed / duration);
        sweep.style.transform = `rotate(${turn}turn)`;
        for (let i = 0; i < dots.length; i += 1) {
          if (i !== selected && (turns[i] ?? 0) <= turn && !dots[i]!.dataset.passed) {
            dots[i]!.dataset.passed = 'true';
          }
        }
        if (sweepElapsed >= duration + settle) {
          locked = true;
          lockStart = time;
          el.dataset.lock = 'true';
          finalCam = computeFinalCamera();
          if (map) {
            const targetPadding = lease?.homePanePadding();
            map.stop();
            map.easeTo({
              center: finalCam.center,
              zoom: finalCam.zoom,
              padding: targetPadding,
              bearing: 0,
              pitch: 0,
              duration: travel,
              easing: cubicEaseOut,
            });
          }
        }
      }

      // Stage 6: Radar converges on the live projected point while camera glides to winner's exact QuickPreview framing
      if (locked && lockStart !== null) {
        const t = Math.min(1, Math.max(0, (time - lockStart) / travel));
        if (t >= 0.25 && !chromeRestored) {
          chromeRestored = true;
          chrome.current?.restore({ keepBottomSheetHidden: true });
        }
        if (map) syncDotSize(map.getZoom());
        const follow = cubicEaseOut(Math.min(1, t / 0.7));
        const pos = map?.project(target) ?? {
          x: winnerStart.x + (settledCenter.x - winnerStart.x) * cubicEaseOut(t),
          y: winnerStart.y + (settledCenter.y - winnerStart.y) * cubicEaseOut(t),
        };
        move(winner, pos.x, pos.y);
        const dx = (pos.x - settledCenter.x) * follow;
        const dy = (pos.y - settledCenter.y) * follow;
        const scale = 1 - 0.96 * t * (2 - t);
        rings.style.transform = `translate3d(${dx}px,${dy}px,0) scale(${scale})`;
        // Keep the shrinking outline legible at small scales.
        rings.style.setProperty('--ring-line', `${1 / scale}px`);

        if (t >= 1) {
          completedCameraRef.current = finalCam ?? computeFinalCamera();
          onRevealRef.current(winner.getBoundingClientRect());
          return;
        }
      }

      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      map?.off('style.load', refresh);
      delete el.dataset.lock;
      delete el.dataset.sweep;
    };
  }, [draw, duration, isDesktop, returning]);

  return (
    <div
      className="radar-stage"
      ref={stage}
      data-testid="radar-stage"
      style={
        {
          '--dot-fill': palette.dotFill,
          '--dot-stroke': palette.dotStroke,
        } as CSSProperties
      }
    >
      <div className="radar-grid" />
      <span className="radar-fallback">{msg.radar.fallbackCaption}</span>

      {/* Radar rings & beam: hidden during intro flight, fade in once camera arrives, converge on lock */}
      <div key={`rings-${draw.winner.id}`} className="radar-rings-wrap" aria-hidden>
        <div className="radar-rings">
          <div className="radar-sweep" />
        </div>
      </div>

      {/* Candidate restaurant dots: immediately visible from frame 0, unified with Scheme B map dots */}
      <div key={`points-${draw.winner.id}`} className="radar-points" aria-hidden>
        {draw.eligible.map((r) => (
          <span
            key={r.id}
            className="radar-point"
            data-restaurant-id={r.id}
            data-winner={r.id === draw.winner.id}
          />
        ))}
      </div>

      <div className="radar-status" role="status" aria-live="polite" tabIndex={-1} data-focus>
        <Radar size={16} />
        <span>{msg.radar.scanningStatus(draw.eligible.length)}</span>
      </div>
    </div>
  );
}
