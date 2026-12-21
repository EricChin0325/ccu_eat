import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { Map as CampusMap } from 'maplibre-gl';
import { MapPin, Radar } from 'lucide-react';
import { getRestaurantDisplayName } from '../restaurants/data/restaurantRepository';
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
  const camera = { center: map.getCenter(), zoom: map.getZoom(), padding: map.getPadding() };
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
}: {
  draw: Draw;
  mapRef: RadarMapRef;
  duration: number;
  done: boolean;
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
    const dots = el.querySelectorAll<HTMLElement>('.radar-point');
    const points = draw.eligible.map(({ coordinates: c }) => [c.lng, c.lat] as [number, number]);
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const west = Math.min(...xs),
      east = Math.max(...xs),
      south = Math.min(...ys),
      north = Math.max(...ys);
    const { lng, lat } = draw.winner.coordinates;
    let locked = !duration;
    const position = () => {
      const w = el.clientWidth,
        h = el.clientHeight;
      const scale = Math.min(
        (w * 0.76) / Math.max(0.0001, east - west),
        (h * 0.66) / Math.max(0.0001, north - south),
      );
      points.forEach((p, i) => {
        const xy = map?.project(p) ?? {
          x: w / 2 + (p[0] - (east + west) / 2) * scale,
          y: h / 2 - (p[1] - (north + south) / 2) * scale,
        };
        dots[i]!.style.transform = 'translate(' + xy.x + 'px,' + xy.y + 'px)';
        dots[i]!.style.animationDelay =
          (((Math.atan2(xy.y - h / 2, xy.x - w / 2) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI)) /
            (2 * Math.PI)) *
            duration *
            0.62 +
          'ms';
      });
    };
    const focus = (ms: number) => {
      locked = true;
      map?.stop();
      map?.easeTo({
        center: [lng, lat],
        zoom: 16.8,
        duration: ms,
        padding: { top: 0, bottom: 0, left: 0, right: 0 },
      });
    };
    const fit = () => {
      lease?.resize();
      if (map) {
        map.stop();
        map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
        if (locked) focus(0);
        else {
          const camera = map.cameraForBounds(
            [
              [west, south],
              [east, north],
            ],
            { maxZoom: 16.2, padding: Math.min(64, el.clientHeight * 0.19, el.clientWidth * 0.16) },
          );
          if (camera) map.jumpTo({ center: camera.center, zoom: camera.zoom });
        }
      }
      position();
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    const refresh = () => {
      lease?.hideLayers();
      fit();
    };
    map?.on('style.load', refresh);
    const timer = duration
      ? window.setTimeout(() => {
          el.dataset.lock = 'true';
          focus(Math.round(duration * 0.34));
        }, duration * 0.62)
      : undefined;
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      map?.off('style.load', refresh);
      delete el.dataset.lock;
    };
  }, [draw, duration]);
  return (
    <div className="radar-stage" ref={stage} data-testid="radar-stage" data-done={done}>
      <div className="radar-grid" />
      <span className="radar-fallback">位置示意 · 可從地址開啟 Google 地圖</span>
      <div key={draw.winner.id} className="radar-animation" aria-hidden>
        <div className="radar-rings">
          <div className="radar-sweep" />
        </div>
        {draw.eligible.map((r) => (
          <span key={r.id} className="radar-point" />
        ))}
      </div>
      {done ? (
        <div className="radar-target" aria-hidden>
          <span>{getRestaurantDisplayName(draw.winner)}</span>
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
