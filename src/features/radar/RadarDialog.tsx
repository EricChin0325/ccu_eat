import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { buildGoogleMapsPlaceUrl } from '../restaurants/domain/googleMapsLinks';
import { Link } from 'react-router';
import { ArrowRight, Check, Clock3, Radar, RefreshCw, Route, X } from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { CAMPUS_ZONE_LABELS, type Restaurant } from '../restaurants/data/schema';
import {
  formatRestaurantPrice,
  getRestaurantCuisineLabels,
  getRestaurantDisplayName,
} from '../restaurants/data/restaurantRepository';
import {
  CUISINE_SUBCATEGORY_DICTIONARY,
  OFFICIAL_CUISINE_PARENTS,
} from '../restaurants/data/cuisineTaxonomy';
import { CORE_NON_CUISINE_TAGS } from '../restaurants/data/tagDictionary';
import {
  cloneSearchState,
  createDefaultSearchState,
  hasConfirmedCoreFeature,
  toggleCuisineParentInState,
  toggleCuisineSubcategoryInState,
  toggleCoreTagInState,
  type RestaurantSearchState,
} from '../restaurants/domain/searchEngine';
import { evaluateOpeningStatus, getOpeningBadgeVariant } from '../restaurants/domain/openingHours';
import { formatCompactTravelSummary } from '../routing/formatters';
import type { TravelEstimate } from '../routing/types';
import { candidates, drawOne, poolKey, type Draw, type Round } from './draw';
import { phases, scanTiming } from './scan';
import { RadarStage, type RadarMapRef } from './RadarStage';
import './radar.css';

interface Props {
  initial: RestaurantSearchState;
  restaurants: readonly Restaurant[];
  favorites: readonly string[];
  estimates: Record<string, TravelEstimate>;
  now: Date;
  mapRef: RadarMapRef;
  onClose: () => void;
}

function Result({
  shop,
  estimate,
  now,
}: {
  shop: Restaurant;
  estimate?: TravelEstimate;
  now: Date;
}) {
  const status = evaluateOpeningStatus(shop, now);
  const travel = formatCompactTravelSummary(estimate);
  const features = CORE_NON_CUISINE_TAGS.filter((t) =>
    hasConfirmedCoreFeature(shop, t.category + ':' + t.tagId, now),
  ).map((t) => t.label);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
        <Badge variant={getOpeningBadgeVariant(status.state)}>{status.badgeLabel}</Badge>
        {CAMPUS_ZONE_LABELS[shop.zone]}
        <strong className="ml-auto text-sm text-ink">{formatRestaurantPrice(shop)}</strong>
      </div>
      <h2 className="mt-2 text-xl font-bold text-ink" data-testid="radar-winner">
        {getRestaurantDisplayName(shop)}
      </h2>
      <p className="mt-1 text-xs leading-5 text-ink-secondary">
        {[...getRestaurantCuisineLabels(shop).slice(0, 3), ...features.slice(0, 2)].join(' · ')}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
        <Route className="text-brand" size={16} />
        {travel.primaryText}
        {travel.badgeText && <small>{travel.badgeText}</small>}
      </div>
      <a
        className="mb-3 mt-1 block truncate text-xs underline underline-offset-4 text-ink-secondary"
        target="_blank"
        rel="noopener noreferrer"
        href={buildGoogleMapsPlaceUrl(shop).url}
      >
        {shop.address || '在 Google 地圖查看位置'} ↗
      </a>
    </>
  );
}

export default function RadarDialog({
  initial,
  restaurants,
  favorites,
  estimates,
  now,
  mapRef,
  onClose,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [filters, setFilters] = useState(() => cloneSearchState(initial));
  const [draw, setDraw] = useState<Draw | null>(null);
  const [scanning, setScanning] = useState(false);
  const [duration, setDuration] = useState(0);
  const reduced = usePrefersReducedMotion();
  const round = useRef<Round | undefined>(undefined);
  const busy = useRef(false);
  const lastTap = useRef(-Infinity);
  const pool = candidates(restaurants, filters, favorites, now);
  const done = !!draw && !scanning;
  const exhausted = draw && draw.round.drawn.length === draw.total;
  const changed = draw && draw.round.key !== poolKey(pool);
  const update = (next: RestaurantSearchState) => {
    round.current = undefined;
    setFilters(next);
  };
  useLayoutEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const [departing, setDeparting] = useState(false);
  const [returning, setReturning] = useState(false);
  const { intro, settle, travel } = phases(duration);
  const exitTimer = useRef<number | undefined>(undefined);
  const reveal = useCallback(() => {
    busy.current = false;
    setScanning(false);
  }, []);
  useLayoutEffect(() => () => clearTimeout(exitTimer.current), []);
  useLayoutEffect(() => {
    if (reduced && scanning) {
      const id = window.setTimeout(reveal, 0);
      return () => clearTimeout(id);
    }
  }, [reduced, scanning, reveal]);
  useLayoutEffect(() => {
    if (!departing) return;
    const id = window.setTimeout(() => setDeparting(false), reduced ? 0 : 260);
    return () => clearTimeout(id);
  }, [departing, reduced]);
  function leave(action: () => void, mode: 'exit' | 'launch' = 'exit') {
    if (returning) return;
    clearTimeout(exitTimer.current);
    if (reduced) {
      action();
      return;
    }
    const el = modal.current!;
    const restoring = !!draw && mode === 'exit';
    if (restoring) setReturning(true);
    el.dataset.leaving = mode;
    exitTimer.current = window.setTimeout(
      () => {
        delete el.dataset.leaving;
        setReturning(false);
        action();
      },
      restoring ? scanTiming.restore : draw ? 130 : 160,
    );
  }
  function close() {
    leave(onClose);
  }
  useLayoutEffect(() => {
    if (!draw)
      modal.current?.querySelector<HTMLElement>('.radar-close')?.focus({ preventScroll: true });
    else modal.current?.querySelector<HTMLElement>('[data-focus]')?.focus({ preventScroll: true });
  }, [draw, done]);

  function start() {
    if (modal.current?.dataset.leaving || busy.current || performance.now() - lastTap.current < 300)
      return;
    const next = drawOne(pool, round.current);
    if (!next) return;
    lastTap.current = draw ? performance.now() : -Infinity;
    busy.current = true;
    const ms =
      reduced || next.eligible.length === 1 ? 0 : draw ? scanTiming.again : scanTiming.first;
    const begin = () => {
      round.current = next.round;
      setDraw(next);
      setDuration(ms);
      setScanning(ms > 0);
      if (!ms) busy.current = false;
    };
    if (draw) leave(begin, 'launch');
    else {
      // Keep the outgoing options mounted over the moving map for a crossfade.
      setDeparting(!reduced && ms > 0);
      begin();
    }
  }
  const inherited = [
    ...(filters.query.trim()
      ? [{ text: '搜尋「' + filters.query + '」', remove: () => update({ ...filters, query: '' }) }]
      : []),
    ...(filters.favoritesOnly
      ? [{ text: '只看收藏', remove: () => update({ ...filters, favoritesOnly: false }) }]
      : []),
    ...(filters.maxBudget !== null
      ? [
          {
            text: (filters.strictBudget ? '嚴格預算 ' : '預算 ') + '$' + filters.maxBudget,
            remove: () => update({ ...filters, maxBudget: null, strictBudget: false }),
          },
        ]
      : []),
    ...filters.selectedCuisineSubcategories.map((id) => ({
      text: CUISINE_SUBCATEGORY_DICTIONARY[id],
      remove: () => update(toggleCuisineSubcategoryInState(filters, id)),
    })),
    ...filters.selectedCoreTags.map((id) => ({
      text: CORE_NON_CUISINE_TAGS.find((t) => t.category + ':' + t.tagId === id)?.label ?? id,
      remove: () => update(toggleCoreTagInState(filters, id)),
    })),
  ];
  return (
    <dialog
      ref={modal}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label="餐廳雷達"
      className="food-radar"
      data-departing={departing || undefined}
      data-phase={!draw ? 'choose' : scanning ? 'scan' : 'result'}
      style={
        {
          '--cycle': duration + intro + settle + travel + 'ms',
        } as CSSProperties
      }
    >
      <button className="radar-close" onClick={close} aria-label="關閉抽選">
        <X size={19} />
      </button>
      {(!draw || departing) && (
        <section
          className="radar-options"
          inert={departing}
          onAnimationEnd={(e) => {
            if (e.animationName === 'radar-exit') setDeparting(false);
          }}
        >
          <div className="flex items-center gap-2 text-sm font-bold text-brand">
            <Radar size={21} />
            餐廳雷達
          </div>
          <h2 className="mt-4 text-2xl font-bold">今天想吃什麼？</h2>
          <p className="mt-1 text-sm text-ink-secondary">可複選料理，沒想法就直接抽。</p>
          <div className="my-5 flex flex-wrap gap-2">
            {OFFICIAL_CUISINE_PARENTS.map(({ id, label }) => {
              const active = filters.selectedCuisineParents.includes(id);
              return (
                <button
                  key={id}
                  className="radar-chip"
                  aria-pressed={active}
                  onClick={() => update(toggleCuisineParentInState(filters, id))}
                >
                  {active && <Check size={14} />}
                  {label}
                </button>
              );
            })}
          </div>
          {inherited.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
              沿用條件
              {inherited.map(({ text, remove }) => (
                <button
                  className="radar-chip max-w-full"
                  key={text}
                  aria-label={'移除' + text}
                  onClick={remove}
                >
                  <span className="truncate">{text}</span>
                  <X size={14} />
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between border-t border-line-subtle pt-4">
            <button
              className="radar-chip"
              aria-pressed={filters.openNowOnly}
              onClick={() => update({ ...filters, openNowOnly: !filters.openNowOnly })}
            >
              <Clock3 size={15} />
              只抽營業中{filters.openNowOnly && <Check size={14} />}
            </button>
            <button
              className="p-2 text-sm text-ink-secondary"
              onClick={() => update(createDefaultSearchState())}
            >
              清除條件
            </button>
          </div>
          <p aria-live="polite" className="my-4 text-sm text-ink-secondary">
            {pool.length ? (
              <>
                <strong className="text-lg text-brand">{pool.length}</strong> 間符合 ·{' '}
                {filters.openNowOnly ? '依營業時間推算' : '含休息中或時段未知的店家'}
              </>
            ) : (
              '沒有符合條件的餐廳，請移除或清除條件。'
            )}
          </p>
          <button className="radar-primary w-full" disabled={!pool.length} onClick={start}>
            <Radar size={19} />
            幫我抽一間
          </button>
        </section>
      )}
      {draw && (
        <>
          <RadarStage
            draw={draw}
            onReveal={reveal}
            returning={returning}
            duration={reduced ? 0 : duration}
            done={done}
            mapRef={mapRef}
          />
          <section className="radar-card" key={draw.winner.id + String(done)}>
            <div
              role="status"
              tabIndex={-1}
              data-focus
              className="mb-3 flex items-center gap-2 text-sm font-bold text-brand outline-none"
            >
              <Radar size={19} />
              {scanning ? '正在挑選…' : '今天就吃這間！'}
              <span className="ml-auto text-xs font-medium text-ink-muted">
                {draw.round.drawn.length} / {draw.total}
              </span>
            </div>
            {scanning ? (
              <div className="radar-wait" aria-hidden="true">
                <div className="text-base font-semibold">每間機會相同，這輪不重複。</div>
                <div className="radar-track">
                  <span />
                </div>
              </div>
            ) : (
              <>
                <Result shop={draw.winner} estimate={estimates[draw.winner.id]} now={now} />
                {exhausted && !changed && (
                  <p className="mb-2 text-xs text-ink-secondary">
                    {draw.total === 1 ? '只有這間符合條件' : '這輪已抽完，可以再來一輪。'}
                  </p>
                )}
                {changed && (
                  <p className="mb-2 text-xs text-ink-secondary">
                    符合條件的店家已變動，請重新確認條件。
                  </p>
                )}
                <div className="flex gap-2">
                  <Link className="radar-primary flex-1" to={'/restaurant/' + draw.winner.slug}>
                    查看餐廳
                    <ArrowRight size={16} />
                  </Link>
                  {!changed && draw.total > 1 && (
                    <button className="radar-again flex-1" onClick={start}>
                      <RefreshCw size={15} />
                      {exhausted ? '重新開始' : '再抽一間'}
                    </button>
                  )}
                </div>
                <button
                  className="mt-2 w-full rounded-xl py-2 text-sm text-ink-secondary hover:bg-subtle"
                  onClick={() => leave(() => setDraw(null))}
                >
                  修改抽選條件
                </button>
              </>
            )}
          </section>
        </>
      )}
    </dialog>
  );
}
