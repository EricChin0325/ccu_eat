import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { Map as CampusMap } from 'maplibre-gl';
import { MapPin, Radar } from 'lucide-react';
import { getRestaurantDisplayName } from '../restaurants/data/restaurantRepository';
import { slideHome } from './homeMotion';
import { phases, scanTiming, scanFrame, worldPoint, sweepFraction } from './scan';
import type { Draw } from './draw';

export type RadarMapRef = RefObject<CampusMap | null>;

// Borrow the mounted map for one modal session. Never commit the temporary
// camera to the home view, even if the user leaves halfway through a sweep.
function borrowMap(map: CampusMap, stage: HTMLElement) {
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
  // Preserve the original screen projection when expanding the canvas.
  // Only padding changes during the flight, avoiding per-frame WebGL resizes.
  const original = pane.getBoundingClientRect();
  const homePadding = () => {
    const box = original.width ? pane.getBoundingClientRect() : original;
    const p = camera.padding;
    return box.width
      ? {
          left: (p.left ?? 0) + box.left,
          top: (p.top ?? 0) + box.top,
          right: (p.right ?? 0) + Math.max(0, container.clientWidth - box.right),
          bottom: (p.bottom ?? 0) + Math.max(0, container.clientHeight - box.bottom),
        }
      : p;
  };
  container.dataset.radar = 'true';
  pane.dataset.radarMap = 'true';
  stage.dataset.live = 'true';
  function visibility(hidden: boolean) {
    for (const layer of layers)
      if (map.getLayer(layer.id))
        map.setLayoutProperty(layer.id, 'visibility', hidden ? 'none' : 'visible');
  }
  visibility(true);
  const resize = () => {
    map.resize();
    const right = Math.max(0, container.clientWidth - stage.clientWidth);
    const bottom = Math.max(0, container.clientHeight - stage.clientHeight);
    pane.style.setProperty('--radar-right', right + 'px');
    pane.style.setProperty('--radar-bottom', bottom + 'px');
    return { top: 0, left: 0, bottom, right };
  };
  resize();
  map.jumpTo({ ...camera, padding: homePadding() });
  return {
    map,
    resize,
    restore() {
      map.stop();
      map.easeTo({ ...camera, padding: homePadding(), duration: scanTiming.restore - 50 });
      visibility(false);
    },
    hideLayers: () => visibility(true),
    release() {
      map.stop();
      delete pane.dataset.radarMap;
      pane.style.removeProperty('--radar-right');
      pane.style.removeProperty('--radar-bottom');
      delete stage.dataset.live;
      visibility(false);
      map.resize();
      delete container.dataset.radar;
      map.jumpTo(camera);
    },
  };
}

export function RadarStage({
  draw,
  mapRef,
  duration,
  done,
  onReveal,
  returning,
}: {
  draw: Draw;
  mapRef: RadarMapRef;
  duration: number;
  done: boolean;
  onReveal: () => void;
  returning: boolean;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const chrome = useRef<ReturnType<typeof slideHome> | undefined>(undefined);
  const session = useRef<ReturnType<typeof borrowMap>>(undefined);
  useLayoutEffect(() => {
    const home = stage.current?.closest<HTMLElement>('[data-testid=home-page]');
    if (home && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      chrome.current = slideHome(home);
    return () => {
      chrome.current?.release();
      chrome.current = undefined;
    };
  }, []);
  useLayoutEffect(() => {
    const map = mapRef.current;
    if (!map || !stage.current) return;
    const canvas = map.getCanvas();
    const lease = borrowMap(map, stage.current);
    session.current = lease;
    return () => {
      if (canvas.isConnected) lease?.release();
      session.current = undefined;
    };
  }, [mapRef]);

  useLayoutEffect(() => {
    const el = stage.current!;
    const lease = session.current;
    if (returning) {
      chrome.current?.restore();
      lease?.restore();
      return;
    }
    const map = lease?.map;
    const rings = el.querySelector<HTMLElement>('.radar-rings')!;
    const dots = Array.from(el.querySelectorAll<HTMLElement>('.radar-point'));
    const sweep = el.querySelector<HTMLElement>('.radar-sweep')!;
    const points = draw.eligible.map(({ coordinates: c }) => [c.lng, c.lat] as [number, number]);
    const world = points.map(worldPoint);
    const selected = draw.eligible.findIndex((r) => r.id === draw.winner.id);
    const target = points[selected]!;
    const winner = dots[selected]!;
    const turns: number[] = [];
    const { intro, settle, travel } = phases(duration);
    let w = 0,
      h = 0;
    let locked = !duration;
    let frame = 0;
    let winnerStart = { x: 0, y: 0 };
    const move = (dot: HTMLElement, x: number, y: number) => {
      dot.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    };
    const focus = (ms: number) => {
      map?.easeTo({ center: target, zoom: 16.8, bearing: 0, pitch: 0, duration: ms });
    };
    const fit = (ms: number) => {
      const padding = lease?.resize();
      w = el.clientWidth;
      h = el.clientHeight;
      map?.stop();

      if (locked) {
        if (padding) map?.setPadding(padding);
        focus(0);
        move(winner, w / 2, h / 2);
        return;
      }
      const { x, y, center, zoom, radius } = scanFrame(world, w, h);
      map?.easeTo({ center, zoom, padding, bearing: 0, pitch: 0, duration: ms });
      let reach = radius;
      world.forEach((p, i) => {
        const dx = (p.x - x) * 2 ** zoom,
          dy = (p.y - y) * 2 ** zoom;
        const pos = map && !ms ? map.project(points[i]!) : { x: w / 2 + dx, y: h / 2 + dy };
        move(dots[i]!, pos.x, pos.y);
        turns[i] = sweepFraction(pos.x - w / 2, pos.y - h / 2);
        reach = Math.max(reach, Math.hypot(pos.x - w / 2, pos.y - h / 2) + 8);
        if (i === selected) winnerStart = pos;
      });
      el.style.setProperty('--side', 2 * reach + 'px');
    };
    fit(duration ? intro - 60 : 0);
    const observer = new ResizeObserver(() => {
      if (w !== el.clientWidth || h !== el.clientHeight) fit(0);
    });
    observer.observe(el);
    const refresh = () => {
      lease?.hideLayers();
      fit(0);
    };
    map?.on('style.load', refresh);
    const start = performance.now();
    const lockAt = intro + duration + settle;
    const tick = (time: number) => {
      const elapsed = time - start;
      if (elapsed >= intro && !el.dataset.sweep) {
        // Reproject once after the camera settles, accounting for map constraints.
        fit(0);
        el.dataset.sweep = 'true';
      }
      if (elapsed >= intro && !locked) {
        const turn = Math.min(1, (elapsed - intro) / duration);
        sweep.style.transform = 'rotate(' + turn + 'turn)';
        dots.forEach((dot, i) => {
          if (i !== selected && turns[i]! <= turn && !dot.dataset.passed)
            dot.dataset.passed = 'true';
        });
        if (elapsed >= lockAt) {
          locked = true;
          el.dataset.lock = 'true';
          focus(travel);
        }
      }
      if (locked) {
        const t = Math.min(1, Math.max(0, (elapsed - lockAt) / travel));
        const pos = map?.project(target) ?? {
          x: w / 2 + (winnerStart.x - w / 2) * (1 - t) ** 3,
          y: h / 2 + (winnerStart.y - h / 2) * (1 - t) ** 3,
        };
        move(winner, pos.x, pos.y);
        // First converge on the moving winner, then follow it into the pin.
        const follow = 1 - (1 - Math.min(1, t * 1.65)) ** 3;
        const scale = 0.045 + 0.955 * (1 - t) ** 2;
        rings.style.transform =
          'translate(' +
          (pos.x - w / 2) * follow +
          'px,' +
          (pos.y - h / 2) * follow +
          'px) scale(' +
          scale +
          ')';
        if (t === 1) {
          focus(0);
          move(winner, w / 2, h / 2);
          onReveal();
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    if (duration) frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      map?.off('style.load', refresh);
      delete el.dataset.lock;
      delete el.dataset.sweep;
    };
  }, [draw, duration, onReveal, returning]);
  return (
    <div className="radar-stage" ref={stage} data-testid="radar-stage" data-done={done}>
      <div className="radar-grid" />
      <span className="radar-fallback">位置示意 · 可從地址開啟 Google 地圖</span>
      <div key={draw.winner.id} className="radar-animation" aria-hidden>
        <div className="radar-rings">
          <div className="radar-sweep" />
        </div>
        {draw.eligible.map((r) => (
          <span key={r.id} className="radar-point" data-winner={r.id === draw.winner.id} />
        ))}
      </div>
      {done ? (
        <div className="radar-target" aria-hidden>
          <span>{getRestaurantDisplayName(draw.winner)}</span>
          <i className="radar-burst">
            {Array.from({ length: 12 }, (_, i) => (
              <b key={i} style={{ transform: 'rotate(' + i * 30 + 'deg)' }} />
            ))}
          </i>
          <MapPin size={44} fill="var(--brand-primary)" color="white" strokeWidth={1.6} />
        </div>
      ) : (
        <div className="radar-status">
          <Radar size={17} />
          掃描 {draw.eligible.length} 間餐廳
        </div>
      )}
    </div>
  );
}
