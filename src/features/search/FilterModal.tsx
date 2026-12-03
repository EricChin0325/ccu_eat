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
import { Check, Clock, RotateCcw, X } from 'lucide-react';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { cn } from '@/shared/lib/cn';
import type { Restaurant } from '@/features/restaurants/data/schema';
import {
  CORE_NON_CUISINE_TAGS,
  type TagDictionaryMetadataEntry,
} from '@/features/restaurants/data/tagDictionary';
import type {
  CuisineParentId,
  CuisineSubcategoryId,
} from '@/features/restaurants/data/cuisineTaxonomy';
import {
  BUDGET_LIMIT_OPTIONS,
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
import {
  FILTER_MODAL_TRANSITION_FALLBACK_MS,
  createInitialFilterModalState,
  getFilterModalMotionStyle,
  reduceFilterModalState,
} from './filterModalTransition';

const STUDENT_NEED_TAGS: readonly TagDictionaryMetadataEntry[] = CORE_NON_CUISINE_TAGS.filter(
  (tag) => tag.publicFacet === 'student_need',
);
const DINING_TIME_TAGS: readonly TagDictionaryMetadataEntry[] = CORE_NON_CUISINE_TAGS.filter(
  (tag) => tag.publicFacet === 'dining_time',
);
const SPECIAL_NEED_TAGS: readonly TagDictionaryMetadataEntry[] = CORE_NON_CUISINE_TAGS.filter(
  (tag) => tag.publicFacet === 'special_need',
);

function getCoreTagDisplayLabel(tag: TagDictionaryMetadataEntry): string {
  if (tag.category === 'occasion' && tag.tagId === 'group_dining') {
    return '適合多人聚餐';
  }
  return tag.label;
}

interface FilterModalProps {
  isOpen: boolean;
  isDesktop: boolean;
  appliedState: RestaurantSearchState;
  allRestaurants: readonly Restaurant[];
  now: Date;
  onApply: (nextState: RestaurantSearchState) => void;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}

/**
 * Fullscreen Mobile Filter Overlay + Desktop Centered Filter Dialog.
 * - Independent draft state: live preview count updates immediately without mutating map/list until Apply.
 * - Smooth 340ms GPU-composited enter/exit animation with Frame-0 commit & mid-flight interruption handling.
 * - Preserves MapLibre canvas behind it without unmounting or resetting viewport.
 */
export function FilterModal({
  isOpen,
  isDesktop,
  appliedState,
  allRestaurants,
  now,
  onApply,
  onClose,
  returnFocusRef,
}: FilterModalProps) {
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
    () => filterAndSortRestaurants(allRestaurants, draftState, now).length,
    [allRestaurants, draftState, now],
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
              <span>{getCoreTagDisplayLabel(tag)}</span>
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
        <header className="pt-safe flex shrink-0 items-center justify-between border-b border-line-subtle bg-elevated/95 px-4 py-3">
          <div>
            <h2 id="filter-modal-title" className="text-base font-semibold tracking-tight text-ink">
              篩選與排序
            </h2>
            <p className="text-[11px] text-ink-muted">調整條件後按下方「套用篩選」更新地圖與清單</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="關閉篩選視窗並取消變更"
            data-testid="filter-modal-close-btn"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-line-subtle bg-subtle/60 text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Scrollable Content Body */}
        <div
          data-testid="filter-modal-body"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        >
          <div className="flex flex-col gap-6 pb-4">
            {/* 1. 排序方式 */}
            <section data-testid="filter-section-sort" className="flex flex-col gap-2.5">
              <div>
                <h3 className="text-sm font-semibold text-ink">排序方式</h3>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  僅調整清單順序，不會強制重置地圖視角；價格待查證店家固定排在最後。
                </p>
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
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <hr className="border-line-subtle" />

            {/* 2. 目前營業中 */}
            <section data-testid="filter-section-open-now" className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink">營業狀態</h3>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    依目前台北時間判定；營業時間待查證或有衝突的店家不計入營業中。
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
                  <span>目前營業中</span>
                </button>
              </div>
            </section>

            <hr className="border-line-subtle" />

            {/* 3. 預算區間 */}
            <section data-testid="filter-section-budget" className="flex flex-col gap-2.5">
              <div>
                <h3 className="text-sm font-semibold text-ink">預算區間（店內實際價）</h3>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  僅符合已查證店內一般消費上限 ≤ 預算的店家；外送平台價格不作為依據。
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {BUDGET_LIMIT_OPTIONS.map((opt) => {
                  const selected = draftState.maxBudget === opt.value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => setDraftState((prev) => ({ ...prev, maxBudget: opt.value }))}
                      aria-pressed={selected}
                      data-testid={`filter-budget-${opt.value === null ? 'all' : opt.value}`}
                      className={cn(
                        'inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border px-3.5 text-xs font-medium transition-colors',
                        selected
                          ? 'border-brand bg-brand text-brand-fg shadow-[var(--shadow-xs)]'
                          : 'border-line-subtle bg-elevated text-ink hover:border-line hover:bg-subtle',
                      )}
                    >
                      {selected && <Check className="h-3.5 w-3.5" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <hr className="border-line-subtle" />

            {/* 4. 階層式食物種類 */}
            <section data-testid="filter-section-cuisine" className="flex flex-col gap-3">
              <div>
                <h3 className="text-sm font-semibold text-ink">食物種類（可多選）</h3>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  可只選大類查全部相關店家；若該大類已有對應細分類，點選大類後可進一步縮小範圍。
                </p>
              </div>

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
                      <span>{parent.label}</span>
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
                      {parent.label}細分類（選填，不選即顯示全部{parent.label}）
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
                            <span>{sub.label}</span>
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

            {/* 5. 學生需求 (6) */}
            {renderCoreTagGroup(
              '學生需求',
              '多選為同時符合；未查證特色不會假設為提供或未提供。',
              STUDENT_NEED_TAGS,
              'filter-section-student-needs',
            )}

            <hr className="border-line-subtle" />

            {/* 6. 適合用餐時段 (2) */}
            {renderCoreTagGroup(
              '適合用餐時段',
              '針對空堂不中休與深夜宵夜等中正學生高頻時段需求。',
              DINING_TIME_TAGS,
              'filter-section-dining-times',
            )}

            <hr className="border-line-subtle" />

            {/* 7. 特殊需求 (2) */}
            {renderCoreTagGroup(
              '特殊需求',
              '寒暑假營業僅納入具當期查證依據之店家，不永久假設照常營業。',
              SPECIAL_NEED_TAGS,
              'filter-section-special-needs',
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <footer className="pb-safe flex shrink-0 items-center justify-between gap-3 border-t border-line-subtle bg-elevated/95 px-4 py-3">
          <button
            type="button"
            onClick={handleClearDraft}
            data-testid="filter-modal-clear-btn"
            className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full border border-line-subtle bg-canvas px-4 text-xs font-semibold text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>清除全部</span>
          </button>

          <button
            type="button"
            onClick={handleApplyDraft}
            data-testid="filter-modal-apply-btn"
            className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center rounded-full bg-brand px-5 text-sm font-semibold text-brand-fg shadow-[var(--shadow-sm)] transition-opacity hover:opacity-95"
          >
            套用篩選（{draftPreviewCount} 間）
          </button>
        </footer>
      </div>
    </div>
  );
}
