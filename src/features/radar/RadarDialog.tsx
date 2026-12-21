import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Check, Clock3, Radar, X } from 'lucide-react';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';
import type { Restaurant } from '../restaurants/data/schema';
import {
  CUISINE_SUBCATEGORY_DICTIONARY,
  OFFICIAL_CUISINE_PARENTS,
} from '../restaurants/data/cuisineTaxonomy';
import { CORE_NON_CUISINE_TAGS } from '../restaurants/data/tagDictionary';
import {
  cloneSearchState,
  createDefaultSearchState,
  toggleCoreTagInState,
  toggleCuisineParentInState,
  toggleCuisineSubcategoryInState,
  type RestaurantSearchState,
} from '../restaurants/domain/searchEngine';
import { candidates, drawOne, type Draw, type Round } from './draw';
import { scanTiming } from './scan';
import { RadarStage, type RadarMapRef } from './RadarStage';
import './radar.css';

interface Props {
  initialFilters: RestaurantSearchState;
  initialRound?: Round;
  /** When provided (e.g. clicking 「再抽一間」 from QuickPreviewCard), jumps straight into scan phase. */
  autoDraw?: Draw;
  restaurants: readonly Restaurant[];
  favorites: readonly string[];
  now: Date;
  theme: ResolvedTheme;
  isDesktop: boolean;
  quickPreviewHeight: number;
  mapRef: RadarMapRef;
  onComplete: (result: { draw: Draw; filters: RestaurantSearchState }) => void;
  onClose: () => void;
}

export default function RadarDialog({
  initialFilters,
  initialRound,
  autoDraw,
  restaurants,
  favorites,
  now,
  theme,
  isDesktop,
  quickPreviewHeight,
  mapRef,
  onComplete,
  onClose,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const reduced = usePrefersReducedMotion();
  const [filters, setFilters] = useState(() => cloneSearchState(initialFilters));
  const [draw, setDraw] = useState<Draw | null>(() => autoDraw ?? null);
  const [duration, setDuration] = useState<number>(() => {
    if (!autoDraw) return 0;
    return reduced || autoDraw.eligible.length === 1 ? 0 : scanTiming.again;
  });
  const roundRef = useRef<Round | undefined>(autoDraw ? autoDraw.round : initialRound);
  const busyRef = useRef(Boolean(autoDraw));
  const completedRef = useRef(false);
  const exitTimerRef = useRef<number | undefined>(undefined);
  const [departing, setDeparting] = useState(false);
  const [returning, setReturning] = useState(false);

  const pool = candidates(restaurants, filters, favorites, now);

  const updateFilters = (next: RestaurantSearchState) => {
    roundRef.current = undefined;
    setFilters(next);
  };

  useLayoutEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => {
      clearTimeout(exitTimerRef.current);
      if (dialog.open) dialog.close();
    };
  }, []);

  useLayoutEffect(() => {
    if (!departing) return;
    const id = window.setTimeout(() => setDeparting(false), reduced ? 0 : 220);
    return () => clearTimeout(id);
  }, [departing, reduced]);

  useLayoutEffect(() => {
    if (!draw) {
      modal.current?.querySelector<HTMLElement>('.radar-close')?.focus({ preventScroll: true });
    } else {
      modal.current?.querySelector<HTMLElement>('[data-focus]')?.focus({ preventScroll: true });
    }
  }, [draw]);

  const handleReveal = useCallback(() => {
    if (completedRef.current || !draw) return;
    completedRef.current = true;
    busyRef.current = false;
    onComplete({ draw, filters });
  }, [draw, filters, onComplete]);

  function handleCancel() {
    if (returning || completedRef.current) return;
    clearTimeout(exitTimerRef.current);
    if (reduced) {
      onClose();
      return;
    }
    const el = modal.current;
    if (!el) {
      onClose();
      return;
    }
    const restoring = Boolean(draw);
    if (restoring) setReturning(true);
    el.dataset.leaving = 'exit';
    exitTimerRef.current = window.setTimeout(
      () => {
        delete el.dataset.leaving;
        setReturning(false);
        onClose();
      },
      restoring ? scanTiming.restore : 160,
    );
  }

  function startDraw() {
    if (modal.current?.dataset.leaving || busyRef.current) return;
    const next = drawOne(pool, roundRef.current);
    if (!next) return;
    busyRef.current = true;
    const ms = reduced || next.eligible.length === 1 ? 0 : scanTiming.first;
    roundRef.current = next.round;
    setDeparting(!reduced && ms > 0);
    setDuration(ms);
    setDraw(next);
  }

  const inherited = [
    ...(filters.query.trim()
      ? [
          {
            text: '搜尋「' + filters.query + '」',
            remove: () => updateFilters({ ...filters, query: '' }),
          },
        ]
      : []),
    ...(filters.favoritesOnly
      ? [{ text: '只看收藏', remove: () => updateFilters({ ...filters, favoritesOnly: false }) }]
      : []),
    ...(filters.maxBudget !== null
      ? [
          {
            text: (filters.strictBudget ? '嚴格預算 ' : '預算 ') + '$' + filters.maxBudget,
            remove: () => updateFilters({ ...filters, maxBudget: null, strictBudget: false }),
          },
        ]
      : []),
    ...filters.selectedCuisineSubcategories.map((id) => ({
      text: CUISINE_SUBCATEGORY_DICTIONARY[id],
      remove: () => updateFilters(toggleCuisineSubcategoryInState(filters, id)),
    })),
    ...filters.selectedCoreTags.map((id) => ({
      text: CORE_NON_CUISINE_TAGS.find((t) => t.category + ':' + t.tagId === id)?.label ?? id,
      remove: () => updateFilters(toggleCoreTagInState(filters, id)),
    })),
  ];

  return (
    <dialog
      ref={modal}
      onCancel={(e) => {
        e.preventDefault();
        handleCancel();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label="餐廳雷達"
      className="food-radar"
      data-departing={departing || undefined}
      data-phase={!draw ? 'choose' : 'scan'}
    >
      <button className="radar-close" onClick={handleCancel} aria-label="關閉抽選">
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
                  onClick={() => updateFilters(toggleCuisineParentInState(filters, id))}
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
              onClick={() => updateFilters({ ...filters, openNowOnly: !filters.openNowOnly })}
            >
              <Clock3 size={15} />
              只抽營業中{filters.openNowOnly && <Check size={14} />}
            </button>
            <button
              className="p-2 text-sm text-ink-secondary"
              onClick={() => updateFilters(createDefaultSearchState())}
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
          <button className="radar-primary w-full" disabled={!pool.length} onClick={startDraw}>
            <Radar size={19} />
            幫我抽一間
          </button>
        </section>
      )}

      {draw && (
        <RadarStage
          draw={draw}
          theme={theme}
          isDesktop={isDesktop}
          quickPreviewHeight={quickPreviewHeight}
          onReveal={handleReveal}
          returning={returning}
          duration={reduced ? 0 : duration}
          mapRef={mapRef}
        />
      )}
    </dialog>
  );
}
