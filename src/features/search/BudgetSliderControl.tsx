import { Minus, Plus } from 'lucide-react';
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
}

/**
 * Shared horizontal budget slider (50–500 TWD, 10 TWD step) with explicit「不限預算」control.
 * - Never auto-applies a finite budget when `value === null`.
 * - Used identically by the HomePage quick budget popover (instant apply) and FilterModal (draft state).
 */
export function BudgetSliderControl({
  value,
  onChange,
  testIdPrefix,
  compact = false,
}: BudgetSliderControlProps) {
  const isUnlimited = value === null;
  const sliderNumericValue = value ?? BUDGET_SLIDER_MAX;
  const progressPercent =
    ((sliderNumericValue - BUDGET_SLIDER_MIN) / (BUDGET_SLIDER_MAX - BUDGET_SLIDER_MIN)) * 100;

  const handleStep = (delta: number) => {
    if (isUnlimited) {
      // Starting from unlimited: -10 starts at a practical default ($200), +10 starts at min ($50)
      onChange(delta < 0 ? 200 : BUDGET_SLIDER_MIN);
      return;
    }
    const next = normalizeBudgetLimit(value + delta);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-2.5" data-testid={`${testIdPrefix}-control`}>
      {/* Header readout + explicit 不限預算 toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-1.5">
          <span
            data-testid={`${testIdPrefix}-value-label`}
            className={cn(
              'font-semibold tabular-nums',
              compact ? 'text-sm' : 'text-base',
              isUnlimited ? 'text-ink-secondary' : 'text-brand',
            )}
          >
            {formatBudgetDisplayLabel(value)}
          </span>
          {!isUnlimited && <span className="text-[11px] text-ink-muted">（每次 10 元調整）</span>}
        </div>

        <button
          type="button"
          onClick={() => onChange(null)}
          aria-pressed={isUnlimited}
          data-testid={`${testIdPrefix}-unlimited-btn`}
          className={cn(
            'inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full border px-2.5 text-xs font-medium transition-colors',
            isUnlimited
              ? 'border-brand bg-brand text-brand-fg shadow-[var(--shadow-xs)]'
              : 'border-line-subtle bg-subtle/70 text-ink-secondary hover:bg-subtle hover:text-ink',
          )}
        >
          不限預算
        </button>
      </div>

      {/* Horizontal slider track + fine -10 / +10 steppers */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => handleStep(-BUDGET_SLIDER_STEP)}
          disabled={!isUnlimited && value <= BUDGET_SLIDER_MIN}
          aria-label="預算減少 10 元"
          data-testid={`${testIdPrefix}-dec-btn`}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line-subtle bg-elevated text-ink-secondary transition-colors hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <div className="relative flex flex-1 items-center">
          {/* Background + active filled track */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-subtle"
          >
            <div
              className={cn(
                'h-full rounded-full transition-[width,background-color] duration-75',
                isUnlimited ? 'bg-ink-muted/25' : 'bg-brand',
              )}
              style={{ width: `${isUnlimited ? 100 : progressPercent}%` }}
            />
          </div>

          <input
            type="range"
            min={BUDGET_SLIDER_MIN}
            max={BUDGET_SLIDER_MAX}
            step={BUDGET_SLIDER_STEP}
            value={sliderNumericValue}
            onChange={(event) => {
              const parsed = Number(event.currentTarget.value);
              onChange(normalizeBudgetLimit(parsed));
            }}
            aria-label="一餐消費預算上限（新台幣）"
            aria-valuemin={BUDGET_SLIDER_MIN}
            aria-valuemax={BUDGET_SLIDER_MAX}
            aria-valuenow={isUnlimited ? undefined : value}
            aria-valuetext={formatBudgetDisplayLabel(value)}
            data-testid={`${testIdPrefix}-slider`}
            data-unlimited={isUnlimited ? 'true' : 'false'}
            className="budget-range-slider relative z-10"
          />
        </div>

        <button
          type="button"
          onClick={() => handleStep(BUDGET_SLIDER_STEP)}
          disabled={!isUnlimited && value >= BUDGET_SLIDER_MAX}
          aria-label="預算增加 10 元"
          data-testid={`${testIdPrefix}-inc-btn`}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line-subtle bg-elevated text-ink-secondary transition-colors hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Reference scale ticks (clickable quick jumps on 10-TWD grid) */}
      <div className="flex items-center justify-between px-9 text-[11px] text-ink-muted tabular-nums">
        {BUDGET_SLIDER_TICKS.map((tick) => {
          const isCurrent = value === tick;
          return (
            <button
              key={tick}
              type="button"
              onClick={() => onChange(tick)}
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

      <p className="text-[11px] leading-relaxed text-ink-muted">
        只比對已查證的店內一餐消費上限（不含外送價）；價格待查證店家僅於「不限預算」顯示。
      </p>
    </div>
  );
}
