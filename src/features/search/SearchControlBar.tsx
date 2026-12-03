import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  ArrowUpDown,
  ChevronDown,
  Clock,
  List,
  Map as MapIcon,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import type { HomeViewMode } from '@/features/map/bottomSheet';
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
  countActiveFilterConditions,
  hasAnyActiveSearchOrFilter,
  toggleCoreTagInState,
  toggleCuisineParentInState,
  toggleCuisineSubcategoryInState,
  type AvailableCuisineParentInfo,
  type BudgetLimitOption,
  type RestaurantSearchState,
  type RestaurantSortOption,
} from '@/features/restaurants/domain/searchEngine';

type QuickPopoverKey = 'cuisine' | 'budget' | 'student' | 'sort' | null;

const STUDENT_NEED_TAGS: readonly TagDictionaryMetadataEntry[] = CORE_NON_CUISINE_TAGS.filter(
  (tag) => tag.publicFacet === 'student_need',
);

interface SearchControlBarProps {
  searchState: RestaurantSearchState;
  onSearchStateChange: (next: RestaurantSearchState) => void;
  onResetAll: () => void;
  availableCuisines: readonly AvailableCuisineParentInfo[];
  isDesktop: boolean;
  viewMode: HomeViewMode;
  onViewModeChange: (mode: HomeViewMode) => void;
  isFilterModalOpen: boolean;
  onOpenFilterModal: () => void;
  filterButtonRef: RefObject<HTMLButtonElement | null>;
}

/**
 * Compact Apple Maps–inspired top search & single-line quick filter bar.
 * Replaces the legacy standalone brand banner on both mobile and desktop while
 * keeping mobile top controls ultra-compact (~86–92px) and desktop unified in a single 56px row.
 */
export function SearchControlBar({
  searchState,
  onSearchStateChange,
  onResetAll,
  availableCuisines,
  isDesktop,
  viewMode,
  onViewModeChange,
  isFilterModalOpen,
  onOpenFilterModal,
  filterButtonRef,
}: SearchControlBarProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isComposingRef = useRef(false);

  const [localQuery, setLocalQuery] = useState(searchState.query);
  const [openPopover, setOpenPopover] = useState<QuickPopoverKey>(null);

  // Keep input text synchronized whenever external reset / detail-return updates searchState.query
  useEffect(() => {
    if (!isComposingRef.current) {
      setLocalQuery(searchState.query);
    }
  }, [searchState.query]);

  // Close quick popover whenever full filter modal opens
  useEffect(() => {
    if (isFilterModalOpen) {
      setOpenPopover(null);
    }
  }, [isFilterModalOpen]);

  // Outside click / Escape dismissal for quick filter popovers
  useEffect(() => {
    if (!openPopover) return undefined;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (target && containerRef.current && !containerRef.current.contains(target)) {
        setOpenPopover(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpenPopover(null);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openPopover]);

  const activeFilterCount = useMemo(() => countActiveFilterConditions(searchState), [searchState]);
  const hasAnyActive = useMemo(() => hasAnyActiveSearchOrFilter(searchState), [searchState]);

  const selectedCuisineCount = useMemo(() => {
    const parents = new Set<string>(searchState.selectedCuisineParents);
    for (const sub of searchState.selectedCuisineSubcategories) {
      const parent = availableCuisines.find((p) =>
        p.availableSubcategories.some((s) => s.id === sub),
      );
      parents.add(parent ? parent.id : sub);
    }
    return parents.size;
  }, [
    availableCuisines,
    searchState.selectedCuisineParents,
    searchState.selectedCuisineSubcategories,
  ]);

  const selectedStudentCount = useMemo(
    () =>
      searchState.selectedCoreTags.filter((key) =>
        STUDENT_NEED_TAGS.some((tag) => `${tag.category}:${tag.tagId}` === key),
      ).length,
    [searchState.selectedCoreTags],
  );

  const cuisinePillLabel = useMemo(() => {
    if (selectedCuisineCount === 0) return '食物種類';
    if (searchState.selectedCuisineSubcategories.length === 1 && selectedCuisineCount === 1) {
      const subId = searchState.selectedCuisineSubcategories[0];
      for (const p of availableCuisines) {
        const sub = p.availableSubcategories.find((s) => s.id === subId);
        if (sub) return sub.label;
      }
    }
    if (selectedCuisineCount === 1 && searchState.selectedCuisineParents.length === 1) {
      const p = availableCuisines.find((item) => item.id === searchState.selectedCuisineParents[0]);
      if (p) return p.label;
    }
    return `食物種類 · ${selectedCuisineCount}`;
  }, [
    availableCuisines,
    searchState.selectedCuisineParents,
    searchState.selectedCuisineSubcategories,
    selectedCuisineCount,
  ]);

  const budgetPillLabel = useMemo(() => {
    const match = BUDGET_LIMIT_OPTIONS.find((opt) => opt.value === searchState.maxBudget);
    return match ? match.shortLabel : '預算';
  }, [searchState.maxBudget]);

  const studentPillLabel =
    selectedStudentCount > 0 ? `學生需求 · ${selectedStudentCount}` : '學生需求';

  const sortPillLabel = searchState.sortBy === 'price_asc' ? '價格低→高' : '排序';

  const handleQueryInputChange = useCallback(
    (nextValue: string) => {
      setLocalQuery(nextValue);
      if (!isComposingRef.current) {
        onSearchStateChange({ ...searchState, query: nextValue });
      }
    },
    [onSearchStateChange, searchState],
  );

  const handleClearQuery = useCallback(() => {
    isComposingRef.current = false;
    setLocalQuery('');
    onSearchStateChange({ ...searchState, query: '' });
    inputRef.current?.focus();
  }, [onSearchStateChange, searchState]);

  const handleToggleOpenNow = useCallback(() => {
    setOpenPopover(null);
    onSearchStateChange({ ...searchState, openNowOnly: !searchState.openNowOnly });
  }, [onSearchStateChange, searchState]);

  const handleToggleParent = useCallback(
    (parentId: CuisineParentId) => {
      onSearchStateChange(toggleCuisineParentInState(searchState, parentId));
    },
    [onSearchStateChange, searchState],
  );

  const handleToggleSubcategory = useCallback(
    (subId: CuisineSubcategoryId) => {
      onSearchStateChange(toggleCuisineSubcategoryInState(searchState, subId));
    },
    [onSearchStateChange, searchState],
  );

  const handleSelectBudget = useCallback(
    (budget: BudgetLimitOption) => {
      onSearchStateChange({ ...searchState, maxBudget: budget });
      setOpenPopover(null);
    },
    [onSearchStateChange, searchState],
  );

  const handleToggleStudentTag = useCallback(
    (tagKey: string) => {
      onSearchStateChange(toggleCoreTagInState(searchState, tagKey));
    },
    [onSearchStateChange, searchState],
  );

  const handleSelectSort = useCallback(
    (sortBy: RestaurantSortOption) => {
      onSearchStateChange({ ...searchState, sortBy });
      setOpenPopover(null);
    },
    [onSearchStateChange, searchState],
  );

  const togglePopover = useCallback((key: Exclude<QuickPopoverKey, null>) => {
    setOpenPopover((prev) => (prev === key ? null : key));
  }, []);

  const searchInputNode = (
    <div
      className={cn('relative min-w-0', isDesktop ? 'w-[260px] shrink-0 xl:w-[320px]' : 'flex-1')}
    >
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
      />
      <input
        ref={inputRef}
        type="search"
        value={localQuery}
        onChange={(event) => handleQueryInputChange(event.currentTarget.value)}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={(event) => {
          isComposingRef.current = false;
          const committed = event.currentTarget.value;
          setLocalQuery(committed);
          onSearchStateChange({ ...searchState, query: committed });
        }}
        placeholder="搜尋店名、料理或特色"
        aria-label="搜尋中正大學周邊餐廳"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        data-testid="search-input"
        className="h-9 w-full rounded-full border border-line-subtle bg-elevated/95 pr-8 pl-9 text-[16px] text-ink shadow-[var(--shadow-xs)] transition-colors placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 lg:text-[13px]"
      />
      {localQuery.length > 0 && (
        <button
          type="button"
          onClick={handleClearQuery}
          aria-label="清除搜尋字詞"
          data-testid="search-clear-btn"
          className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );

  const fullFilterButtonNode = (
    <button
      ref={filterButtonRef}
      type="button"
      onClick={() => {
        setOpenPopover(null);
        onOpenFilterModal();
      }}
      aria-haspopup="dialog"
      aria-expanded={isFilterModalOpen}
      data-testid="open-filter-modal-btn"
      className={cn(
        'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold shadow-[var(--shadow-xs)] transition-colors',
        activeFilterCount > 0
          ? 'border-brand bg-brand/10 text-brand hover:bg-brand/15'
          : 'border-line-subtle bg-elevated text-ink hover:bg-subtle',
      )}
    >
      <SlidersHorizontal className="h-3.5 w-3.5" />
      <span>篩選</span>
      {activeFilterCount > 0 && (
        <span
          data-testid="active-filter-badge"
          className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-brand-fg tabular-nums"
        >
          {activeFilterCount}
        </span>
      )}
    </button>
  );

  const quickFilterPillsNode = (
    <div
      data-testid="quick-filter-bar"
      className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto"
    >
      {/* 1. 食物種類 */}
      <button
        type="button"
        onClick={() => togglePopover('cuisine')}
        aria-expanded={openPopover === 'cuisine'}
        data-testid="quick-filter-cuisine"
        data-active={selectedCuisineCount > 0 ? 'true' : 'false'}
        className={cn(
          'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
          selectedCuisineCount > 0 || openPopover === 'cuisine'
            ? 'border-brand bg-brand/10 text-brand'
            : 'border-line-subtle bg-elevated/90 text-ink-secondary hover:bg-subtle hover:text-ink',
        )}
      >
        <span>{cuisinePillLabel}</span>
        <ChevronDown
          className={cn('h-3 w-3 transition-transform', openPopover === 'cuisine' && 'rotate-180')}
        />
      </button>

      {/* 2. 目前營業中 (Instant 1-tap toggle) */}
      <button
        type="button"
        onClick={handleToggleOpenNow}
        aria-pressed={searchState.openNowOnly}
        data-testid="quick-filter-open-now"
        data-active={searchState.openNowOnly ? 'true' : 'false'}
        className={cn(
          'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
          searchState.openNowOnly
            ? 'border-brand bg-brand text-brand-fg shadow-[var(--shadow-xs)]'
            : 'border-line-subtle bg-elevated/90 text-ink-secondary hover:bg-subtle hover:text-ink',
        )}
      >
        <Clock className="h-3 w-3" />
        <span>目前營業中</span>
      </button>

      {/* 3. 預算 */}
      <button
        type="button"
        onClick={() => togglePopover('budget')}
        aria-expanded={openPopover === 'budget'}
        data-testid="quick-filter-budget"
        data-active={searchState.maxBudget !== null ? 'true' : 'false'}
        className={cn(
          'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
          searchState.maxBudget !== null || openPopover === 'budget'
            ? 'border-brand bg-brand/10 text-brand'
            : 'border-line-subtle bg-elevated/90 text-ink-secondary hover:bg-subtle hover:text-ink',
        )}
      >
        <span>{budgetPillLabel}</span>
        <ChevronDown
          className={cn('h-3 w-3 transition-transform', openPopover === 'budget' && 'rotate-180')}
        />
      </button>

      {/* 4. 學生需求 */}
      <button
        type="button"
        onClick={() => togglePopover('student')}
        aria-expanded={openPopover === 'student'}
        data-testid="quick-filter-student"
        data-active={selectedStudentCount > 0 ? 'true' : 'false'}
        className={cn(
          'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
          selectedStudentCount > 0 || openPopover === 'student'
            ? 'border-brand bg-brand/10 text-brand'
            : 'border-line-subtle bg-elevated/90 text-ink-secondary hover:bg-subtle hover:text-ink',
        )}
      >
        <span>{studentPillLabel}</span>
        <ChevronDown
          className={cn('h-3 w-3 transition-transform', openPopover === 'student' && 'rotate-180')}
        />
      </button>

      {/* 5. 排序 */}
      <button
        type="button"
        onClick={() => togglePopover('sort')}
        aria-expanded={openPopover === 'sort'}
        data-testid="quick-filter-sort"
        data-active={searchState.sortBy !== 'default' ? 'true' : 'false'}
        className={cn(
          'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
          searchState.sortBy !== 'default' || openPopover === 'sort'
            ? 'border-brand bg-brand/10 text-brand'
            : 'border-line-subtle bg-elevated/90 text-ink-secondary hover:bg-subtle hover:text-ink',
        )}
      >
        <ArrowUpDown className="h-3 w-3" />
        <span>{sortPillLabel}</span>
      </button>

      {/* 6. Quick Reset (only when any search/filter is active) */}
      {hasAnyActive && (
        <button
          type="button"
          onClick={() => {
            setOpenPopover(null);
            onResetAll();
          }}
          data-testid="quick-filter-reset"
          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-transparent px-2 text-xs font-medium whitespace-nowrap text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
        >
          <RotateCcw className="h-3 w-3" />
          <span>重設</span>
        </button>
      )}
    </div>
  );

  // Selected cuisine parents that have visible subcategories to expand inside quick popover
  const selectedParentsWithSubs = useMemo(
    () =>
      availableCuisines.filter(
        (parent) =>
          searchState.selectedCuisineParents.includes(parent.id) &&
          parent.availableSubcategories.length > 0,
      ),
    [availableCuisines, searchState.selectedCuisineParents],
  );

  return (
    <div
      ref={containerRef}
      role="search"
      aria-label="餐廳搜尋與快速篩選"
      data-testid="search-control-bar"
      className="glass-surface pt-safe relative z-30 shrink-0 border-b border-line-subtle"
    >
      {isDesktop ? (
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-2.5 px-4">
          {searchInputNode}
          {quickFilterPillsNode}
          {fullFilterButtonNode}
          <div className="flex shrink-0 items-center gap-1.5" data-testid="desktop-view-controls">
            {viewMode === 'list' ? (
              <button
                type="button"
                onClick={() => onViewModeChange('split')}
                data-testid="desktop-return-map-btn"
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line-subtle bg-elevated px-3 text-xs font-medium text-ink shadow-[var(--shadow-xs)] transition-colors hover:bg-subtle"
              >
                <MapIcon className="h-3.5 w-3.5 text-brand" />
                <span>返回地圖檢視</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onViewModeChange('list')}
                data-testid="desktop-expand-list-btn"
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line-subtle bg-elevated px-3 text-xs font-medium text-ink-secondary shadow-[var(--shadow-xs)] transition-colors hover:bg-subtle hover:text-ink"
              >
                <List className="h-3.5 w-3.5" />
                <span>展開全清單</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 px-3 py-1.5">
          <div className="flex items-center gap-2">
            {searchInputNode}
            {fullFilterButtonNode}
          </div>
          {quickFilterPillsNode}
        </div>
      )}

      {/* Compact Instant-Apply Quick Filter Popover */}
      {openPopover && (
        <div
          data-testid="quick-filter-popover"
          data-popover-key={openPopover}
          className="glass-surface absolute inset-x-3 top-full z-40 mt-1.5 max-h-[60dvh] overflow-y-auto overscroll-contain rounded-[20px] border border-line bg-elevated/98 p-3.5 shadow-[var(--shadow-lg)] lg:right-auto lg:left-4 lg:w-[460px]"
        >
          {openPopover === 'cuisine' && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">食物種類（可多選）</span>
                {selectedCuisineCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onSearchStateChange({
                        ...searchState,
                        selectedCuisineParents: [],
                        selectedCuisineSubcategories: [],
                      })
                    }
                    className="cursor-pointer text-xs font-medium text-brand hover:underline"
                  >
                    清除種類
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {availableCuisines.map((parent) => {
                  const selected = searchState.selectedCuisineParents.includes(parent.id);
                  return (
                    <button
                      key={parent.id}
                      type="button"
                      onClick={() => handleToggleParent(parent.id)}
                      aria-pressed={selected}
                      data-testid={`quick-cuisine-parent-${parent.id}`}
                      className={cn(
                        'inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors',
                        selected
                          ? 'border-brand bg-brand text-brand-fg'
                          : 'border-line-subtle bg-subtle/70 text-ink hover:bg-subtle',
                      )}
                    >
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

              {selectedParentsWithSubs.length > 0 && (
                <div className="flex flex-col gap-2 border-t border-line-subtle pt-2.5">
                  {selectedParentsWithSubs.map((parent) => (
                    <div key={parent.id} className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-medium text-ink-muted">
                        {parent.label}細分類（可選，不選即查全部{parent.label}）
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {parent.availableSubcategories.map((sub) => {
                          const subSelected = searchState.selectedCuisineSubcategories.includes(
                            sub.id,
                          );
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => handleToggleSubcategory(sub.id)}
                              aria-pressed={subSelected}
                              data-testid={`quick-cuisine-sub-${sub.id}`}
                              className={cn(
                                'inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors',
                                subSelected
                                  ? 'border-brand bg-brand/15 text-brand'
                                  : 'border-line-subtle bg-canvas text-ink-secondary hover:bg-subtle hover:text-ink',
                              )}
                            >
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
                </div>
              )}
            </div>
          )}

          {openPopover === 'budget' && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">預算區間（依店內實價上限）</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BUDGET_LIMIT_OPTIONS.map((opt) => {
                  const selected = searchState.maxBudget === opt.value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => handleSelectBudget(opt.value)}
                      aria-pressed={selected}
                      data-testid={`quick-budget-${opt.value === null ? 'all' : opt.value}`}
                      className={cn(
                        'inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-medium transition-colors',
                        selected
                          ? 'border-brand bg-brand text-brand-fg'
                          : 'border-line-subtle bg-subtle/70 text-ink hover:bg-subtle',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] leading-relaxed text-ink-muted">
                只比對已查證的店內實際消費上限，不含外送平台價；價格待查證店家僅於「不限預算」顯示。
              </p>
            </div>
          )}

          {openPopover === 'student' && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">學生需求（多選為同時符合）</span>
                {selectedStudentCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onSearchStateChange({
                        ...searchState,
                        selectedCoreTags: searchState.selectedCoreTags.filter(
                          (key) =>
                            !STUDENT_NEED_TAGS.some((t) => `${t.category}:${t.tagId}` === key),
                        ),
                      })
                    }
                    className="cursor-pointer text-xs font-medium text-brand hover:underline"
                  >
                    清除
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STUDENT_NEED_TAGS.map((tag) => {
                  const key = `${tag.category}:${tag.tagId}`;
                  const selected = searchState.selectedCoreTags.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleToggleStudentTag(key)}
                      aria-pressed={selected}
                      data-testid={`quick-student-${tag.tagId}`}
                      className={cn(
                        'inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-medium transition-colors',
                        selected
                          ? 'border-brand bg-brand text-brand-fg'
                          : 'border-line-subtle bg-subtle/70 text-ink hover:bg-subtle',
                      )}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {openPopover === 'sort' && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-ink">餐廳排序</span>
              <div className="flex flex-col gap-1.5">
                {RESTAURANT_SORT_OPTIONS.map((opt) => {
                  const selected = searchState.sortBy === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSelectSort(opt.value)}
                      aria-pressed={selected}
                      data-testid={`quick-sort-${opt.value}`}
                      className={cn(
                        'flex cursor-pointer items-center justify-between rounded-[12px] border px-3 py-2 text-left text-xs font-medium transition-colors',
                        selected
                          ? 'border-brand bg-brand/10 text-brand'
                          : 'border-line-subtle bg-subtle/40 text-ink hover:bg-subtle',
                      )}
                    >
                      <span>{opt.label}</span>
                      {opt.value === 'price_asc' && (
                        <span className="text-[11px] font-normal text-ink-muted">
                          價格待查證排在最後
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-3 flex items-center justify-between border-t border-line-subtle pt-2.5">
            <button
              type="button"
              onClick={() => {
                setOpenPopover(null);
                onOpenFilterModal();
              }}
              className="cursor-pointer text-xs font-medium text-brand hover:underline"
            >
              開啟全部篩選條件
            </button>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="cursor-pointer rounded-full bg-subtle px-3 py-1 text-xs font-medium text-ink hover:bg-line"
            >
              完成
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
