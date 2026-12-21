import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { Map as CampusMap } from 'maplibre-gl';
import { MapPin, Radar } from 'lucide-react';
import { getRestaurantDisplayName } from '../restaurants/data/restaurantRepository';
import { scanTiming, scanFrame, worldPoint, sweepFraction } from './scan';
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
    const box = stage.getBoundingClientRect();
    pane.style.setProperty('--radar-width', box.width + 'px');
    pane.style.setProperty('--radar-height', box.height + 'px');
    map.resize();
  };
  resize();
  return {
    map,
    resize,
    hideLayers: () => visibility(true),
    release() {
      map.stop();
      delete pane.dataset.radarMap;
      pane.style.removeProperty('--radar-width');
      pane.style.removeProperty('--radar-height');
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
}: {
  draw: Draw;
  mapRef: RadarMapRef;
  duration: number;
  done: boolean;
  onReveal: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const session = useRef<ReturnType<typeof borrowMap>>(undefined);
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
    const map = lease?.map;
    const dots = Array.from(el.querySelectorAll<HTMLElement>('.radar-point'));
    const sweep = el.querySelector<HTMLElement>('.radar-sweep')!;
    const points = draw.eligible.map(({ coordinates: c }) => [c.lng, c.lat] as [number, number]);
    const world = points.map(worldPoint);
    const selected = draw.eligible.findIndex((r) => r.id === draw.winner.id);
    const target = points[selected]!;
    const winner = dots[selected]!;
    const turns: number[] = [];
    const { intro, settle, travel } = scanTiming;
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
      lease?.resize();
      w = el.clientWidth;
      h = el.clientHeight;
      map?.stop();
      map?.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
      if (locked) {
        focus(0);
        move(winner, w / 2, h / 2);
        return;
      }
      const { x, y, center, zoom, radius } = scanFrame(world, w, h);
      map?.easeTo({ center, zoom, bearing: 0, pitch: 0, duration: ms });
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
  }, [draw, duration, onReveal]);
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
