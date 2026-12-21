import { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useLocale } from '@/shared/i18n/language';
import { cn } from '@/shared/lib/cn';
import {
  BUDGET_SLIDER_MAX,
  BUDGET_SLIDER_MIN,
  BUDGET_SLIDER_STEP,
  BUDGET_SLIDER_TICKS,
  formatBudgetDisplayLabel,
  normalizeBudgetLimit,
  type BudgetLimitOption,
} from '@/features/restaurants/domain/searchEngine';

interface BudgetSliderControlProps {
  value: BudgetLimitOption;
  onChange: (next: BudgetLimitOption) => void;
  /** Distinct testid prefix so quick popover (`quick-budget`) and FilterModal (`filter-budget`) stay unambiguous. */
  testIdPrefix: string;
  compact?: boolean;
  strict?: boolean;
}

function computeThumbRatio(val: BudgetLimitOption): number {
  const numeric = val ?? BUDGET_SLIDER_MAX;
  return (numeric - BUDGET_SLIDER_MIN) / (BUDGET_SLIDER_MAX - BUDGET_SLIDER_MIN);
}

/**
 * Zero-lag shared horizontal budget slider (50–300 TWD, 10 TWD step) with explicit「不限預算」control.
 *
 * Frame-locked drag architecture:
 * - Progress fill uses GPU-composited `transform: scaleX(ratio)` inside a thumb-radius-inset rail
 *   (`left: 11px; right: 11px`) + fixed 11px left cap with `transition: none`, mathematically locking
 *   the fill right edge to the exact center pixel of the 22px circular thumb (`0.0px` offset, zero reflow).
 * - Synchronous DOM sync updates the GPU fill transform and amount text directly on every input frame
 *   BEFORE React schedules any parent re-render.
 * - Parent `onChange` notifications are coalesced to at most 1 per animation frame during rapid drag
 *   and flushed immediately on pointer/touch release so the final filter state commits with zero trailing lag.
 */
export function BudgetSliderControl({
  value,
  onChange,
  testIdPrefix,
  compact = false,
  strict = false,
}: BudgetSliderControlProps) {
  const locale = useLocale();
  const formatBudget = useCallback(
    (budget: BudgetLimitOption) => {
      if (locale === 'en') {
        return budget === null ? 'Any budget' : `≤ NT$${budget}`;
      }
      return formatBudgetDisplayLabel(budget);
    },
    [locale],
  );
  const sanitizedPropValue = normalizeBudgetLimit(value);
  const [localValue, setLocalValue] = useState<BudgetLimitOption>(sanitizedPropValue);

  const isDraggingRef = useRef(false);
  const latestValueRef = useRef<BudgetLimitOption>(sanitizedPropValue);
  const lastEmittedRef = useRef<BudgetLimitOption>(sanitizedPropValue);
  const rafIdRef = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const fillRef = useRef<HTMLDivElement | null>(null);
  const leftCapRef = useRef<HTMLDivElement | null>(null);
  const valueLabelRef = useRef<HTMLSpanElement | null>(null);

  const cancelPendingRaf = useCallback(() => {
    if (rafIdRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  // Sync external prop updates (e.g. Clear All / Reset / legacy >300 sanitization) when not actively dragging
  useEffect(() => {
    if (isDraggingRef.current) return;
    latestValueRef.current = sanitizedPropValue;
    lastEmittedRef.current = sanitizedPropValue;
    setLocalValue(sanitizedPropValue);
  }, [sanitizedPropValue]);

  // Clean up any scheduled rAF on unmount and flush pending dragged value so rapid drag + close never drops updates
  useEffect(
    () => () => {
      cancelPendingRaf();
      if (isDraggingRef.current && latestValueRef.current !== lastEmittedRef.current) {
        isDraggingRef.current = false;
        lastEmittedRef.current = latestValueRef.current;
        onChangeRef.current(latestValueRef.current);
      }
    },
    [cancelPendingRaf],
  );

  const applyImmediateVisualDom = useCallback(
    (next: BudgetLimitOption) => {
      const ratio = computeThumbRatio(next);
      const isUnlimitedNext = next === null;
      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${isUnlimitedNext ? 1 : ratio})`;
      }
      if (leftCapRef.current) {
        leftCapRef.current.dataset.unlimited = isUnlimitedNext ? 'true' : 'false';
      }
      if (valueLabelRef.current) {
        valueLabelRef.current.textContent = formatBudget(next);
      }
    },
    [formatBudget],
  );

  const flushImmediateChange = useCallback(
    (next: BudgetLimitOption) => {
      cancelPendingRaf();
      latestValueRef.current = next;
      applyImmediateVisualDom(next);
      setLocalValue(next);
      if (lastEmittedRef.current !== next) {
        lastEmittedRef.current = next;
        onChangeRef.current(next);
      }
    },
    [applyImmediateVisualDom, cancelPendingRaf],
  );

  const scheduleDragChange = useCallback(
    (next: BudgetLimitOption) => {
      latestValueRef.current = next;
      // 1. Frame-0 synchronous DOM paint lock (0ms delay between thumb, red bar, and dollar readout)
      applyImmediateVisualDom(next);
      setLocalValue((prev) => (prev === next ? prev : next));

      // 2. Coalesce parent search/map updates to 1 per paint frame during rapid drag bursts
      if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        if (lastEmittedRef.current !== next) {
          lastEmittedRef.current = next;
          onChangeRef.current(next);
        }
        return;
      }

      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(() => {
          rafIdRef.current = null;
          const target = latestValueRef.current;
          if (lastEmittedRef.current !== target) {
            lastEmittedRef.current = target;
            onChangeRef.current(target);
          }
        });
      }
    },
    [applyImmediateVisualDom],
  );

  const handleDragStart = useCallback(() => {
    isDraggingRef.current = true;
  }, []);

  const handleDragEnd = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    flushImmediateChange(latestValueRef.current);
  }, [flushImmediateChange]);

  const handleRangeChange = useCallback(
    (rawValue: string) => {
      const parsed = normalizeBudgetLimit(Number(rawValue));
      if (isDraggingRef.current) {
        scheduleDragChange(parsed);
      } else {
        // Programmatic change, keyboard ArrowLeft/Right, or click-to-jump commits immediately
        flushImmediateChange(parsed);
      }
    },
    [flushImmediateChange, scheduleDragChange],
  );

  const isUnlimited = localValue === null;
  const sliderNumericValue = localValue ?? BUDGET_SLIDER_MAX;
  const thumbRatio = computeThumbRatio(localValue);

  const handleStep = (delta: number) => {
    if (isUnlimited) {
      // Starting from unlimited: -10 starts at practical student midpoint ($150), +10 starts at min ($50)
      flushImmediateChange(delta < 0 ? 150 : BUDGET_SLIDER_MIN);
      return;
    }
    const next = normalizeBudgetLimit(localValue + delta);
    flushImmediateChange(next);
  };

  return (
    <div className="flex flex-col gap-2.5" data-testid={`${testIdPrefix}-control`}>
      {/* Header readout + explicit 不限預算 toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-1.5">
          <span
            ref={valueLabelRef}
            data-testid={`${testIdPrefix}-value-label`}
            className={cn(
              'font-semibold tabular-nums',
              compact ? 'text-sm' : 'text-base',
              isUnlimited ? 'text-ink-secondary' : 'text-brand',
            )}
          >
            {formatBudget(localValue)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => flushImmediateChange(null)}
          aria-pressed={isUnlimited}
          data-testid={`${testIdPrefix}-unlimited-btn`}
          className={cn(
            'inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full border px-2.5 text-xs font-medium transition-colors',
            isUnlimited
              ? 'border-brand bg-brand text-brand-fg shadow-[var(--shadow-xs)]'
              : 'border-line-subtle bg-subtle/70 text-ink-secondary hover:bg-subtle hover:text-ink',
          )}
        >
          {locale === 'en' ? 'Any budget' : '不限預算'}
        </button>
      </div>

      {/* Horizontal slider track + fine -10 / +10 steppers */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => handleStep(-BUDGET_SLIDER_STEP)}
          disabled={!isUnlimited && localValue <= BUDGET_SLIDER_MIN}
          aria-label={locale === 'en' ? 'Decrease budget by 10 NTD' : '預算減少 10 元'}
          data-testid={`${testIdPrefix}-dec-btn`}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line-subtle bg-elevated text-ink-secondary transition-colors hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <div className="relative flex flex-1 items-center">
          {/* Background track + zero-transition GPU scaleX active fill aligned strictly to 22px thumb center */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-subtle"
          >
            {/* Fixed 11px left endcap aligns fill start cleanly under the thumb's leftmost center */}
            <div
              ref={leftCapRef}
              data-unlimited={isUnlimited ? 'true' : 'false'}
              className={cn(
                'absolute inset-y-0 left-0 w-[11px] rounded-l-full',
                isUnlimited ? 'bg-ink-muted/25' : 'bg-brand',
              )}
            />
            {/* GPU scaleX rail spans [11px, width - 11px] so fillRect.right === exact thumb centerX */}
            <div
              ref={fillRef}
              data-testid={`${testIdPrefix}-fill`}
              className={cn(
                'absolute inset-y-0 right-[11px] left-[11px] origin-left will-change-transform',
                isUnlimited ? 'bg-ink-muted/25' : 'bg-brand',
              )}
              style={{ transform: `scaleX(${isUnlimited ? 1 : thumbRatio})` }}
            />
            {/* Muted right endcap ONLY when unlimited so full muted bar spans end-to-end cleanly */}
            {isUnlimited && (
              <div className="absolute inset-y-0 right-0 w-[11px] rounded-r-full bg-ink-muted/25" />
            )}
          </div>

          <input
            type="range"
            min={BUDGET_SLIDER_MIN}
            max={BUDGET_SLIDER_MAX}
            step={BUDGET_SLIDER_STEP}
            value={sliderNumericValue}
            onPointerDown={handleDragStart}
            onTouchStart={handleDragStart}
            onChange={(event) => handleRangeChange(event.currentTarget.value)}
            onPointerUp={handleDragEnd}
            onPointerCancel={handleDragEnd}
            onTouchEnd={handleDragEnd}
            onTouchCancel={handleDragEnd}
            onBlur={handleDragEnd}
            aria-label={
              locale === 'en' ? 'Max meal budget per person (NTD)' : '單人消費預算上限（新台幣）'
            }
            aria-valuemin={BUDGET_SLIDER_MIN}
            aria-valuemax={BUDGET_SLIDER_MAX}
            aria-valuenow={isUnlimited ? undefined : localValue}
            aria-valuetext={formatBudget(localValue)}
            data-testid={`${testIdPrefix}-slider`}
            data-unlimited={isUnlimited ? 'true' : 'false'}
            className="budget-range-slider relative z-10"
          />
        </div>

        <button
          type="button"
          onClick={() => handleStep(BUDGET_SLIDER_STEP)}
          disabled={!isUnlimited && localValue >= BUDGET_SLIDER_MAX}
          aria-label={locale === 'en' ? 'Increase budget by 10 NTD' : '預算增加 10 元'}
          data-testid={`${testIdPrefix}-inc-btn`}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line-subtle bg-elevated text-ink-secondary transition-colors hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Evenly spaced reference scale ticks ($50 / $100 / $150 / $200 / $250 / $300) aligned with track */}
      <div className="flex items-center justify-between px-8 text-[11px] text-ink-muted tabular-nums">
        {BUDGET_SLIDER_TICKS.map((tick) => {
          const isCurrent = localValue === tick;
          return (
            <button
              key={tick}
              type="button"
              onClick={() => flushImmediateChange(tick)}
              data-testid={`${testIdPrefix}-tick-${tick}`}
              className={cn(
                'cursor-pointer rounded px-1 py-0.5 transition-colors hover:text-ink',
                isCurrent && 'font-semibold text-brand',
              )}
            >
              ${tick}
            </button>
          );
        })}
      </div>

      <p className="text-[11px] text-ink-muted">
        {locale === 'en'
          ? strict
            ? 'Filtered by upper price estimate'
            : 'Filtered by starting meal price — some dishes may cost more'
          : strict
            ? '依預估上限篩選'
            : '依預估下限，部分餐點可能超出預算'}
      </p>
    </div>
  );
}
