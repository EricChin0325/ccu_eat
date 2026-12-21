import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type RefObject,
  type TransitionEvent,
} from 'react';
import { Check, Clock, Heart, RotateCcw, X } from 'lucide-react';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import {
  getLocalizedCuisineParentLabel,
  getLocalizedCuisineSubcategoryLabel,
} from '@/shared/i18n/restaurantLocale';
import { cn } from '@/shared/lib/cn';
import type { Restaurant } from '@/features/restaurants/data/schema';
import { getLocalizedTravelModeLabel } from '@/features/routing/formatters';
import type { TravelEstimate, TravelMode } from '@/features/routing/types';
import {
  CORE_NON_CUISINE_TAGS,
  type TagDictionaryMetadataEntry,
} from '@/features/restaurants/data/tagDictionary';
import type {
  CuisineParentId,
  CuisineSubcategoryId,
} from '@/features/restaurants/data/cuisineTaxonomy';
import {
  RESTAURANT_SORT_OPTIONS,
  cloneSearchState,
  computeAvailableCuisineTaxonomy,
  createDefaultSearchState,
  filterAndSortRestaurants,
  hasConfirmedCoreFeature,
  toggleCoreTagInState,
  toggleCuisineParentInState,
  toggleCuisineSubcategoryInState,
  type RestaurantSearchState,
} from '@/features/restaurants/domain/searchEngine';
import { BudgetSliderControl } from './BudgetSliderControl';
import { FREE_REFILL_TAGS, OTHER_FEATURE_TAGS, getCoreTagDisplayLabel } from './featureGroups';
import {
  FILTER_MODAL_TRANSITION_FALLBACK_MS,
  createInitialFilterModalState,
  getFilterModalMotionStyle,
  reduceFilterModalState,
} from './filterModalTransition';

interface FilterModalProps {
  isOpen: boolean;
  isDesktop: boolean;
  appliedState: RestaurantSearchState;
  allRestaurants: readonly Restaurant[];
  now: Date;
  travelEstimatesById?: Record<string, TravelEstimate>;
  travelMode?: TravelMode;
  originLabel?: string;
  favoriteIds?: readonly string[];
  preferenceScoreById?: Record<string, number>;
  onApply: (nextState: RestaurantSearchState) => void;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}

/**
 * Fullscreen Mobile Filter Overlay + Desktop Centered Filter Dialog.
 * - Independent draft state: live preview count updates immediately without mutating map/list until Apply.
 * - Supports sorting (default, personal_preference, price, distance, travel_time), budget, open now, favorites, cuisine & features.
 */
export function FilterModal({
  isOpen,
  isDesktop,
  appliedState,
  allRestaurants,
  now,
  travelEstimatesById,
  travelMode = 'walking',
  originLabel,
  favoriteIds = [],
  preferenceScoreById,
  onApply,
  onClose,
  returnFocusRef,
}: FilterModalProps) {
  const locale = useLocale();
  const msg = useMessages();
  const prefersReducedMotion = usePrefersReducedMotion();
  const [transitionState, dispatchTransition] = useReducer(
    reduceFilterModalState,
    undefined,
    createInitialFilterModalState,
  );
  const [draftState, setDraftState] = useState<RestaurantSearchState>(() =>
    cloneSearchState(appliedState),
  );
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);
  const shouldRestoreFocusRef = useRef(false);

  // Sync draft copy and trigger open/close transition when `isOpen` changes
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (isOpen) {
      if (!wasOpen) {
        shouldRestoreFocusRef.current = true;
        setDraftState(cloneSearchState(appliedState));
      }
      dispatchTransition({ type: 'OPEN', reducedMotion: prefersReducedMotion });
    } else if (wasOpen) {
      dispatchTransition({ type: 'CLOSE', reducedMotion: prefersReducedMotion });
    }
  }, [appliedState, isOpen, prefersReducedMotion]);

  // Immediately settle in-flight animation if reduced motion turns on
  useEffect(() => {
    if (prefersReducedMotion) {
      dispatchTransition({ type: 'REDUCED_MOTION_CHANGED', reducedMotion: true });
    }
  }, [prefersReducedMotion]);

  // Commit Frame 0 off-screen position, then glide in smoothly on next paint frame
  useEffect(() => {
    if (prefersReducedMotion || transitionState.phase !== 'opening' || transitionState.isEntered) {
      return undefined;
    }

    if (panelRef.current) {
      void panelRef.current.offsetHeight;
    }

    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      dispatchTransition({ type: 'ENTER_FRAME_READY' });
      return undefined;
    }

    const frameId = window.requestAnimationFrame(() => {
      dispatchTransition({ type: 'ENTER_FRAME_READY' });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [prefersReducedMotion, transitionState.isEntered, transitionState.phase]);

  // Safety backup ONLY if `transitionend` is dropped (e.g. tab backgrounded mid-transition)
  useEffect(() => {
    if (
      prefersReducedMotion ||
      (transitionState.phase !== 'opening' && transitionState.phase !== 'closing')
    ) {
      return undefined;
    }

    const timerId = window.setTimeout(() => {
      dispatchTransition({
        type: transitionState.phase === 'opening' ? 'OPEN_COMPLETE' : 'CLOSE_COMPLETE',
      });
    }, FILTER_MODAL_TRANSITION_FALLBACK_MS);

    return () => window.clearTimeout(timerId);
  }, [prefersReducedMotion, transitionState.phase]);

  // Move focus into dialog on open & restore cleanly to trigger button after close (never on initial mount!)
  useEffect(() => {
    if (isOpen && transitionState.phase !== 'closed') {
      closeButtonRef.current?.focus({ preventScroll: true });
    } else if (
      !isOpen &&
      transitionState.phase === 'closed' &&
      shouldRestoreFocusRef.current &&
      returnFocusRef.current
    ) {
      shouldRestoreFocusRef.current = false;
      returnFocusRef.current.focus({ preventScroll: true });
    }
  }, [isOpen, returnFocusRef, transitionState.phase]);

  // Escape key cancels and discards draft
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const draftPreviewCount = useMemo(
    () =>
      filterAndSortRestaurants(allRestaurants, draftState, now, travelEstimatesById, {
        favoriteIds,
        preferenceScoreById,
      }).length,
    [allRestaurants, draftState, favoriteIds, now, preferenceScoreById, travelEstimatesById],
  );

  const availableCuisines = useMemo(
    () => computeAvailableCuisineTaxonomy(allRestaurants, draftState.selectedCuisineSubcategories),
    [allRestaurants, draftState.selectedCuisineSubcategories],
  );

  const coreTagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tag of CORE_NON_CUISINE_TAGS) {
      const key = `${tag.category}:${tag.tagId}`;
      counts.set(key, allRestaurants.filter((r) => hasConfirmedCoreFeature(r, key, now)).length);
    }
    return counts;
  }, [allRestaurants, now]);

  const motionStyle = useMemo(
    () =>
      getFilterModalMotionStyle({
        phase: transitionState.phase,
        isEntered: transitionState.isEntered,
        isDesktop,
        reducedMotion: prefersReducedMotion,
      }),
    [isDesktop, prefersReducedMotion, transitionState.isEntered, transitionState.phase],
  );

  const handlePanelTransitionEnd = useCallback(
    (event: TransitionEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;
      if (transitionState.phase === 'opening' && transitionState.isEntered) {
        dispatchTransition({ type: 'OPEN_COMPLETE' });
      } else if (transitionState.phase === 'closing') {
        dispatchTransition({ type: 'CLOSE_COMPLETE' });
      }
    },
    [transitionState.isEntered, transitionState.phase],
  );

  const handleClearDraft = useCallback(() => {
    const defaults = createDefaultSearchState();
    setDraftState({
      ...defaults,
      query: draftState.query,
    });
  }, [draftState.query]);

  const handleApplyDraft = useCallback(() => {
    onApply(cloneSearchState(draftState));
    onClose();
  }, [draftState, onApply, onClose]);

  const handleToggleParent = useCallback((parentId: CuisineParentId) => {
    setDraftState((prev) => toggleCuisineParentInState(prev, parentId));
  }, []);

  const handleToggleSubcategory = useCallback((subId: CuisineSubcategoryId) => {
    setDraftState((prev) => toggleCuisineSubcategoryInState(prev, subId));
  }, []);

  const handleToggleCoreTag = useCallback((tagKey: string) => {
    setDraftState((prev) => toggleCoreTagInState(prev, tagKey));
  }, []);

  if (transitionState.phase === 'closed') {
    return null;
  }

  const renderCoreTagGroup = (
    title: string,
    subtitle: string,
    tags: readonly TagDictionaryMetadataEntry[],
    sectionTestId: string,
  ) => (
    <section data-testid={sectionTestId} className="flex flex-col gap-2.5">
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="mt-0.5 text-[11px] text-ink-muted">{subtitle}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {tags.map((tag) => {
          const key = `${tag.category}:${tag.tagId}`;
          const selected = draftState.selectedCoreTags.includes(key);
          const confirmedCount = coreTagCounts.get(key) ?? 0;
          return (
            <button
              key={key}
              type="button"
              onClick={() => handleToggleCoreTag(key)}
              aria-pressed={selected}
              data-testid={`filter-tag-${tag.category}-${tag.tagId}`}
              className={cn(
                'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
                selected
                  ? 'border-brand bg-brand text-brand-fg shadow-[var(--shadow-xs)]'
                  : 'border-line-subtle bg-elevated text-ink hover:border-line hover:bg-subtle',
              )}
            >
              {selected && <Check className="h-3.5 w-3.5" />}
              <span>{getCoreTagDisplayLabel(tag, locale)}</span>
              {confirmedCount > 0 && (
                <span
                  className={cn(
                    'text-[10px] tabular-nums',
                    selected ? 'text-brand-fg/80' : 'text-ink-muted',
                  )}
                >
                  {confirmedCount}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );

  const sortLabelMap: Record<string, string> = {
    default: msg.filterModal.sortDefault,
    personal_preference: msg.filterModal.sortPersonal,
    price_asc: msg.filterModal.sortPriceAsc,
    distance_asc: msg.filterModal.sortDistanceAsc,
    travel_time_asc: msg.filterModal.sortTimeAsc,
  };

  return (
    <div
      data-testid="filter-modal-root"
      data-modal-phase={transitionState.phase}
      data-modal-entered={transitionState.isEntered ? 'true' : 'false'}
      className={cn(
        'fixed inset-0 z-50 flex',
        isDesktop ? 'items-center justify-center p-6' : 'items-stretch justify-stretch',
        motionStyle.isInteractive ? 'pointer-events-auto' : 'pointer-events-none',
      )}
    >
      {/* Dimmed Backdrop (blocks touch/click bleed onto underlying MapLibre canvas) */}
      <div
        aria-hidden="true"
        data-testid="filter-modal-backdrop"
        onClick={onClose}
        style={{
          opacity: motionStyle.backdropOpacity,
          transition: motionStyle.backdropTransition,
        }}
        className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]"
      />

      {/* Fullscreen Mobile Panel / Centered Desktop Dialog */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="filter-modal-title"
        data-testid="filter-modal"
        data-modal-phase={transitionState.phase}
        data-modal-entered={transitionState.isEntered ? 'true' : 'false'}
        onTransitionEnd={handlePanelTransitionEnd}
        style={{
          transform: motionStyle.panelTransform,
          opacity: motionStyle.panelOpacity,
          transition: motionStyle.panelTransition,
        }}
        className={cn(
          'relative z-10 flex flex-col overflow-hidden bg-canvas text-ink will-change-transform',
          isDesktop
            ? 'max-h-[86dvh] w-full max-w-[600px] rounded-[24px] border border-line shadow-[var(--shadow-lg)]'
            : 'h-dvh w-full',
        )}
      >
        {/* Sticky Header */}
        <header
          data-testid="filter-modal-header"
          className="flex shrink-0 items-center justify-between border-b border-line-subtle bg-elevated/95 px-4 pt-[calc(env(safe-area-inset-top,0px)+18px)] pb-3.5 lg:py-3.5"
        >
          <h2 id="filter-modal-title" className="text-base font-semibold tracking-tight text-ink">
            {msg.filterModal.title}
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={msg.filterModal.closeAria}
            data-testid="filter-modal-close-btn"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Scrollable Content Body */}
        <div
          data-testid="filter-modal-body"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        >
          <div className="flex flex-col gap-5 pb-4">
            {/* 1. 排序方式 */}
            <section data-testid="filter-section-sort" className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-ink">{msg.filterModal.sortSection}</h3>
                {originLabel && (
                  <span className="text-[11px] text-ink-muted">
                    {locale === 'en'
                      ? msg.filterModal.sortByOriginNote(
                          originLabel,
                          getLocalizedTravelModeLabel(travelMode, locale),
                        )
                      : `依「${originLabel}・${getLocalizedTravelModeLabel(travelMode, locale)}」`}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {RESTAURANT_SORT_OPTIONS.map((opt) => {
                  const selected = draftState.sortBy === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDraftState((prev) => ({ ...prev, sortBy: opt.value }))}
                      aria-pressed={selected}
                      data-testid={`filter-sort-${opt.value}`}
                      className={cn(
                        'flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[14px] border px-3 text-xs font-semibold transition-colors',
                        selected
                          ? 'border-brand bg-brand/10 text-brand'
                          : 'border-line-subtle bg-elevated text-ink hover:bg-subtle',
                      )}
                    >
                      {selected && <Check className="h-3.5 w-3.5" />}
                      <span>{sortLabelMap[opt.value] ?? opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <hr className="border-line-subtle" />

            {/* 2. 預算上限 */}
            <section data-testid="filter-section-budget" className="flex flex-col gap-2.5">
              <h3 className="text-sm font-semibold text-ink">{msg.filterModal.budgetSection}</h3>
              <BudgetSliderControl
                value={draftState.maxBudget}
                strict={draftState.strictBudget}
                onChange={(nextBudget) =>
                  setDraftState((prev) => ({ ...prev, maxBudget: nextBudget }))
                }
                testIdPrefix="filter-budget"
              />
              <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-current"
                  data-testid="strict-budget"
                  checked={Boolean(draftState.strictBudget)}
                  onChange={(e) => {
                    const strictBudget = e.currentTarget.checked;
                    setDraftState((prev) => ({ ...prev, strictBudget }));
                  }}
                />
                {locale === 'en'
                  ? 'Only show places whose upper estimate fits budget'
                  : '僅顯示預估上限未超過預算的餐廳'}
              </label>
            </section>

            <hr className="border-line-subtle" />

            {/* 3. 營業狀態與收藏 */}
            <section data-testid="filter-section-open-now" className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    {locale === 'en' ? 'Opening Status' : '營業狀態'}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    {locale === 'en' ? 'Show currently open places only' : '僅顯示目前營業中店家'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draftState.openNowOnly}
                  onClick={() =>
                    setDraftState((prev) => ({ ...prev, openNowOnly: !prev.openNowOnly }))
                  }
                  data-testid="filter-open-now-toggle"
                  className={cn(
                    'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors',
                    draftState.openNowOnly
                      ? 'border-brand bg-brand text-brand-fg shadow-[var(--shadow-xs)]'
                      : 'border-line-subtle bg-elevated text-ink hover:bg-subtle',
                  )}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>{msg.search.quickOpenNow}</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-line-subtle pt-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    {locale === 'en' ? 'Saved Places' : '個人收藏'}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    {favoriteIds.length > 0
                      ? locale === 'en'
                        ? `${favoriteIds.length} saved`
                        : `已收藏 ${favoriteIds.length} 家`
                      : msg.preferences.favoritesEmptyTitle}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draftState.favoritesOnly}
                  onClick={() =>
                    setDraftState((prev) => ({ ...prev, favoritesOnly: !prev.favoritesOnly }))
                  }
                  data-testid="filter-favorites-only-toggle"
                  className={cn(
                    'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors',
                    draftState.favoritesOnly
                      ? 'border-brand bg-brand text-brand-fg shadow-[var(--shadow-xs)]'
                      : 'border-line-subtle bg-elevated text-ink hover:bg-subtle',
                  )}
                >
                  <Heart
                    className={cn('h-3.5 w-3.5', draftState.favoritesOnly && 'fill-current')}
                  />
                  <span>{msg.filterModal.favoritesOnlyLabel}</span>
                </button>
              </div>
            </section>

            <hr className="border-line-subtle" />

            {/* 4. 階層式食物種類 */}
            <section data-testid="filter-section-cuisine" className="flex flex-col gap-2.5">
              <h3 className="text-sm font-semibold text-ink">{msg.filterModal.cuisineSection}</h3>

              <div className="flex flex-wrap gap-2">
                {availableCuisines.map((parent) => {
                  const selected = draftState.selectedCuisineParents.includes(parent.id);
                  return (
                    <button
                      key={parent.id}
                      type="button"
                      onClick={() => handleToggleParent(parent.id)}
                      aria-pressed={selected}
                      data-testid={`filter-cuisine-parent-${parent.id}`}
                      className={cn(
                        'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
                        selected
                          ? 'border-brand bg-brand text-brand-fg shadow-[var(--shadow-xs)]'
                          : 'border-line-subtle bg-elevated text-ink hover:border-line hover:bg-subtle',
                      )}
                    >
                      {selected && <Check className="h-3.5 w-3.5" />}
                      <span>{getLocalizedCuisineParentLabel(parent.id, parent.label, locale)}</span>
                      {parent.restaurantCount > 0 && (
                        <span
                          className={cn(
                            'text-[10px] tabular-nums',
                            selected ? 'text-brand-fg/80' : 'text-ink-muted',
                          )}
                        >
                          {parent.restaurantCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Expanded Subcategories ONLY for selected parents that have available non-empty subcategories */}
              {availableCuisines
                .filter(
                  (parent) =>
                    draftState.selectedCuisineParents.includes(parent.id) &&
                    parent.availableSubcategories.length > 0,
                )
                .map((parent) => (
                  <div
                    key={parent.id}
                    data-testid={`filter-cuisine-sub-group-${parent.id}`}
                    className="rounded-[16px] border border-line-subtle bg-elevated/70 p-3"
                  >
                    <p className="mb-2 text-xs font-medium text-ink-secondary">
                      {locale === 'en'
                        ? `${getLocalizedCuisineParentLabel(parent.id, parent.label, locale)} types`
                        : `${parent.label}細項`}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {parent.availableSubcategories.map((sub) => {
                        const subSelected = draftState.selectedCuisineSubcategories.includes(
                          sub.id,
                        );
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => handleToggleSubcategory(sub.id)}
                            aria-pressed={subSelected}
                            data-testid={`filter-cuisine-sub-${sub.id}`}
                            className={cn(
                              'inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors',
                              subSelected
                                ? 'border-brand bg-brand/15 text-brand'
                                : 'border-line-subtle bg-canvas text-ink-secondary hover:bg-subtle hover:text-ink',
                            )}
                          >
                            {subSelected && <Check className="h-3 w-3" />}
                            <span>
                              {getLocalizedCuisineSubcategoryLabel(sub.id, sub.label, locale)}
                            </span>
                            {sub.restaurantCount > 0 && (
                              <span className="text-[10px] text-ink-muted tabular-nums">
                                {sub.restaurantCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
            </section>

            <hr className="border-line-subtle" />

            {/* 5. 免費續 (4) */}
            {renderCoreTagGroup(
              msg.filterModal.freeRefillSection,
              locale === 'en' ? 'Select any' : '可多選',
              FREE_REFILL_TAGS,
              'filter-section-free-refill',
            )}

            <hr className="border-line-subtle" />

            {/* 6. 其他特色 (5) */}
            {renderCoreTagGroup(
              msg.filterModal.otherFeaturesSection,
              locale === 'en' ? 'Select any' : '可多選',
              OTHER_FEATURE_TAGS,
              'filter-section-other-features',
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-line-subtle bg-elevated/95 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] lg:py-3">
          <button
            type="button"
            onClick={handleClearDraft}
            data-testid="filter-modal-clear-btn"
            className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full border border-line-subtle bg-canvas px-4 text-xs font-semibold text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{msg.filterModal.resetBtn}</span>
          </button>

          <button
            type="button"
            onClick={handleApplyDraft}
            data-testid="filter-modal-apply-btn"
            className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center rounded-full bg-brand px-5 text-sm font-semibold text-brand-fg shadow-[var(--shadow-sm)] transition-opacity hover:opacity-95"
          >
            {locale === 'en'
              ? msg.filterModal.applyBtn(draftPreviewCount)
              : `套用篩選（${draftPreviewCount} 間）`}
          </button>
        </footer>
      </div>
    </div>
  );
}
