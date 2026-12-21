import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  ChevronDown,
  Clock,
  Heart,
  List,
  Map as MapIcon,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import {
  getLocalizedCuisineParentLabel,
  getLocalizedCuisineSubcategoryLabel,
} from '@/shared/i18n/restaurantLocale';
import type { HomeViewMode } from '@/features/map/bottomSheet';
import type {
  CuisineParentId,
  CuisineSubcategoryId,
} from '@/features/restaurants/data/cuisineTaxonomy';
import {
  countActiveFilterConditions,
  formatBudgetShortLabel,
  hasAnyActiveSearchOrFilter,
  toggleCoreTagInState,
  toggleCuisineParentInState,
  toggleCuisineSubcategoryInState,
  type AvailableCuisineParentInfo,
  type BudgetLimitOption,
  type RestaurantSearchState,
} from '@/features/restaurants/domain/searchEngine';
import { BudgetSliderControl } from './BudgetSliderControl';
import { FREE_REFILL_TAGS, OTHER_FEATURE_TAGS, getCoreTagDisplayLabel } from './featureGroups';

type QuickPopoverKey = 'cuisine' | 'budget' | 'free_refill' | 'other_features' | null;
type ActiveQuickPopoverKey = Exclude<QuickPopoverKey, null>;

const DESKTOP_POPOVER_WIDTHS: Record<ActiveQuickPopoverKey, number> = {
  cuisine: 440,
  budget: 360,
  free_refill: 340,
  other_features: 360,
};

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
  onOpenPreferences?: () => void;
  preferencesButtonRef?: RefObject<HTMLButtonElement | null>;
  favoriteCount?: number;
  hasSavedPreferences?: boolean;
}

/**
 * Compact Apple Maps–inspired top search & single-line quick filter bar.
 * - Mobile: compact two-row footprint (search/filter + single-line quick pills).
 * - Desktop: single sleek 52px bar; quick-filter popovers anchor directly beneath their trigger pill.
 * - Strict 5-pill order: 食物種類 → 預算 → 營業中 → 免費續 → 其他特色 (sorting lives inside FilterModal).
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
  onOpenPreferences,
  preferencesButtonRef,
  favoriteCount = 0,
  hasSavedPreferences = false,
}: SearchControlBarProps) {
  const locale = useLocale();
  const msg = useMessages();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const quickBarRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const triggerRefs = useRef<Record<ActiveQuickPopoverKey, HTMLButtonElement | null>>({
    cuisine: null,
    budget: null,
    free_refill: null,
    other_features: null,
  });
  const isComposingRef = useRef(false);

  const [localQuery, setLocalQuery] = useState(searchState.query);
  const [openPopover, setOpenPopover] = useState<QuickPopoverKey>(null);
  const [desktopAnchor, setDesktopAnchor] = useState<{ left: number; width: number } | null>(null);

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

  // Compute anchored horizontal position directly below the active desktop filter pill with viewport clamping
  const updateDesktopAnchor = useCallback(() => {
    if (!isDesktop || !openPopover) {
      setDesktopAnchor(null);
      return;
    }
    const containerEl = containerRef.current;
    const triggerEl = triggerRefs.current[openPopover];
    if (!containerEl || !triggerEl) {
      setDesktopAnchor(null);
      return;
    }
    const containerRect = containerEl.getBoundingClientRect();
    const triggerRect = triggerEl.getBoundingClientRect();
    const margin = 16;
    const maxAllowedWidth = Math.max(280, containerRect.width - margin * 2);
    const width = Math.min(DESKTOP_POPOVER_WIDTHS[openPopover], maxAllowedWidth);
    const rawLeft = triggerRect.left - containerRect.left;
    const clampedLeft = Math.max(margin, Math.min(rawLeft, containerRect.width - width - margin));
    setDesktopAnchor({ left: Math.round(clampedLeft), width });
  }, [isDesktop, openPopover]);

  useLayoutEffect(() => {
    updateDesktopAnchor();
  }, [updateDesktopAnchor]);

  useEffect(() => {
    if (!isDesktop || !openPopover) return undefined;
    const quickBarEl = quickBarRef.current;
    window.addEventListener('resize', updateDesktopAnchor);
    quickBarEl?.addEventListener('scroll', updateDesktopAnchor, { passive: true });
    return () => {
      window.removeEventListener('resize', updateDesktopAnchor);
      quickBarEl?.removeEventListener('scroll', updateDesktopAnchor);
    };
  }, [isDesktop, openPopover, updateDesktopAnchor]);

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

  const selectedFreeRefillCount = useMemo(
    () =>
      searchState.selectedCoreTags.filter((key) =>
        FREE_REFILL_TAGS.some((tag) => `${tag.category}:${tag.tagId}` === key),
      ).length,
    [searchState.selectedCoreTags],
  );

  const selectedOtherFeaturesCount = useMemo(
    () =>
      searchState.selectedCoreTags.filter((key) =>
        OTHER_FEATURE_TAGS.some((tag) => `${tag.category}:${tag.tagId}` === key),
      ).length,
    [searchState.selectedCoreTags],
  );

  const cuisinePillLabel = useMemo(() => {
    if (selectedCuisineCount === 0) return msg.search.quickCuisine;
    if (searchState.selectedCuisineSubcategories.length === 1 && selectedCuisineCount === 1) {
      const subId = searchState.selectedCuisineSubcategories[0];
      for (const p of availableCuisines) {
        const sub = p.availableSubcategories.find((s) => s.id === subId);
        if (sub) return getLocalizedCuisineSubcategoryLabel(sub.id, sub.label, locale);
      }
    }
    if (selectedCuisineCount === 1 && searchState.selectedCuisineParents.length === 1) {
      const p = availableCuisines.find((item) => item.id === searchState.selectedCuisineParents[0]);
      if (p) return getLocalizedCuisineParentLabel(p.id, p.label, locale);
    }
    return `${msg.search.quickCuisine} · ${selectedCuisineCount}`;
  }, [
    availableCuisines,
    locale,
    msg.search.quickCuisine,
    searchState.selectedCuisineParents,
    searchState.selectedCuisineSubcategories,
    selectedCuisineCount,
  ]);

  const budgetPillLabel = useMemo(() => {
    if (locale === 'en') {
      return searchState.maxBudget === null
        ? msg.search.quickBudget
        : msg.search.budgetUnder(searchState.maxBudget);
    }
    return formatBudgetShortLabel(searchState.maxBudget);
  }, [locale, msg.search, searchState.maxBudget]);

  const freeRefillPillLabel =
    selectedFreeRefillCount > 0
      ? `${msg.search.quickFreeRefill} · ${selectedFreeRefillCount}`
      : msg.search.quickFreeRefill;

  const otherFeaturesPillLabel =
    selectedOtherFeaturesCount > 0
      ? `${msg.search.quickOtherFeatures} · ${selectedOtherFeaturesCount}`
      : msg.search.quickOtherFeatures;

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

  const handleBudgetChange = useCallback(
    (budget: BudgetLimitOption) => {
      onSearchStateChange({ ...searchState, maxBudget: budget });
    },
    [onSearchStateChange, searchState],
  );

  const handleToggleCoreTag = useCallback(
    (tagKey: string) => {
      onSearchStateChange(toggleCoreTagInState(searchState, tagKey));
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
        className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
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
        placeholder={msg.search.placeholder}
        aria-label={msg.search.inputAria}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        data-testid="search-input"
        className="h-[34px] w-full rounded-full border border-line-subtle bg-elevated/95 pr-8 pl-8 text-[16px] text-ink shadow-[var(--shadow-xs)] transition-colors placeholder:text-[14px] placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 lg:h-9 lg:pl-9 lg:text-[13px] lg:placeholder:text-[13px]"
      />
      {localQuery.length > 0 && (
        <button
          type="button"
          onClick={handleClearQuery}
          aria-label={msg.search.clearSearchAria}
          data-testid="search-clear-btn"
          className="absolute top-1/2 right-1.5 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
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
        'inline-flex h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold shadow-[var(--shadow-xs)] transition-colors lg:h-9 lg:px-3',
        activeFilterCount > 0
          ? 'border-brand bg-brand/10 text-brand hover:bg-brand/15'
          : 'border-line-subtle bg-elevated text-ink hover:bg-subtle',
      )}
    >
      <SlidersHorizontal className="h-3.5 w-3.5" />
      <span>{msg.search.filterBtn}</span>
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
      ref={quickBarRef}
      data-testid="quick-filter-bar"
      className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto"
    >
      {/* 1. 食物種類 */}
      <button
        ref={(el) => {
          triggerRefs.current.cuisine = el;
        }}
        type="button"
        onClick={() => togglePopover('cuisine')}
        aria-expanded={openPopover === 'cuisine'}
        data-testid="quick-filter-cuisine"
        data-quick-order="1"
        data-active={selectedCuisineCount > 0 ? 'true' : 'false'}
        className={cn(
          'inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors lg:h-8',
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

      {/* 2. 預算 (Click to reveal horizontal 10-TWD slider) */}
      <button
        ref={(el) => {
          triggerRefs.current.budget = el;
        }}
        type="button"
        onClick={() => togglePopover('budget')}
        aria-expanded={openPopover === 'budget'}
        data-testid="quick-filter-budget"
        data-quick-order="2"
        data-active={searchState.maxBudget !== null ? 'true' : 'false'}
        className={cn(
          'inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap tabular-nums transition-colors lg:h-8',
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

      {/* 3. 營業中 (Instant 1-tap toggle) */}
      <button
        type="button"
        onClick={handleToggleOpenNow}
        aria-pressed={searchState.openNowOnly}
        data-testid="quick-filter-open-now"
        data-quick-order="3"
        data-active={searchState.openNowOnly ? 'true' : 'false'}
        className={cn(
          'inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors lg:h-8',
          searchState.openNowOnly
            ? 'border-brand bg-brand text-brand-fg shadow-[var(--shadow-xs)]'
            : 'border-line-subtle bg-elevated/90 text-ink-secondary hover:bg-subtle hover:text-ink',
        )}
      >
        <Clock className="h-3 w-3" />
        <span>{msg.search.quickOpenNow}</span>
      </button>

      {/* 4. 免費續 (4 refill tags, multi-select AND, instant apply) */}
      <button
        ref={(el) => {
          triggerRefs.current.free_refill = el;
        }}
        type="button"
        onClick={() => togglePopover('free_refill')}
        aria-expanded={openPopover === 'free_refill'}
        data-testid="quick-filter-free-refill"
        data-quick-order="4"
        data-active={selectedFreeRefillCount > 0 ? 'true' : 'false'}
        className={cn(
          'inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors lg:h-8',
          selectedFreeRefillCount > 0 || openPopover === 'free_refill'
            ? 'border-brand bg-brand/10 text-brand'
            : 'border-line-subtle bg-elevated/90 text-ink-secondary hover:bg-subtle hover:text-ink',
        )}
      >
        <span>{freeRefillPillLabel}</span>
        <ChevronDown
          className={cn(
            'h-3 w-3 transition-transform',
            openPopover === 'free_refill' && 'rotate-180',
          )}
        />
      </button>

      {/* 5. 其他特色 (5 core feature tags, multi-select AND, instant apply) */}
      <button
        ref={(el) => {
          triggerRefs.current.other_features = el;
        }}
        type="button"
        onClick={() => togglePopover('other_features')}
        aria-expanded={openPopover === 'other_features'}
        data-testid="quick-filter-other-features"
        data-quick-order="5"
        data-active={selectedOtherFeaturesCount > 0 ? 'true' : 'false'}
        className={cn(
          'inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors lg:h-8',
          selectedOtherFeaturesCount > 0 || openPopover === 'other_features'
            ? 'border-brand bg-brand/10 text-brand'
            : 'border-line-subtle bg-elevated/90 text-ink-secondary hover:bg-subtle hover:text-ink',
        )}
      >
        <span>{otherFeaturesPillLabel}</span>
        <ChevronDown
          className={cn(
            'h-3 w-3 transition-transform',
            openPopover === 'other_features' && 'rotate-180',
          )}
        />
      </button>

      {/* Quick Reset (only visible when any search/filter is active) */}
      {hasAnyActive && (
        <button
          type="button"
          onClick={() => {
            setOpenPopover(null);
            onResetAll();
          }}
          data-testid="quick-filter-reset"
          className="inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1 rounded-full border border-transparent px-2 text-xs font-medium whitespace-nowrap text-ink-muted transition-colors hover:bg-subtle hover:text-ink lg:h-8"
        >
          <RotateCcw className="h-3 w-3" />
          <span>{locale === 'en' ? 'Reset' : '重設'}</span>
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

  const preferencesButtonNode = onOpenPreferences ? (
    <button
      ref={preferencesButtonRef}
      type="button"
      onClick={() => {
        setOpenPopover(null);
        onOpenPreferences();
      }}
      aria-haspopup="dialog"
      aria-label={msg.search.prefsBtnAria}
      data-testid="open-preferences-btn"
      className={cn(
        'relative inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full border px-2.5 text-xs font-semibold shadow-[var(--shadow-xs)] transition-colors lg:h-9 lg:px-3',
        favoriteCount > 0 || hasSavedPreferences
          ? 'border-brand/40 bg-brand/10 text-brand hover:bg-brand/15'
          : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle hover:text-ink',
      )}
    >
      <Heart className={cn('h-3.5 w-3.5', favoriteCount > 0 && 'fill-current')} />
      {isDesktop && <span>{msg.search.prefsBtn}</span>}
      {favoriteCount > 0 && (
        <span
          data-testid="favorites-count-badge"
          className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-brand-fg tabular-nums"
        >
          {favoriteCount}
        </span>
      )}
    </button>
  ) : null;

  return (
    <div
      ref={containerRef}
      role="search"
      aria-label={msg.search.regionAria}
      data-testid="search-control-bar"
      className="glass-surface pt-safe relative z-30 shrink-0 border-b border-line-subtle"
    >
      {isDesktop ? (
        <div className="mx-auto flex h-[52px] max-w-[1600px] items-center gap-2.5 px-4">
          {searchInputNode}
          {quickFilterPillsNode}
          {fullFilterButtonNode}
          {preferencesButtonNode}
          <div className="flex shrink-0 items-center gap-1.5" data-testid="desktop-view-controls">
            {viewMode === 'list' ? (
              <button
                type="button"
                onClick={() => onViewModeChange('split')}
                data-testid="desktop-return-map-btn"
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line-subtle bg-elevated px-3 text-xs font-medium text-ink shadow-[var(--shadow-xs)] transition-colors hover:bg-subtle"
              >
                <MapIcon className="h-3.5 w-3.5 text-brand" />
                <span>{locale === 'en' ? 'Back to Map' : '返回地圖檢視'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onViewModeChange('list')}
                data-testid="desktop-expand-list-btn"
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line-subtle bg-elevated px-3 text-xs font-medium text-ink-secondary shadow-[var(--shadow-xs)] transition-colors hover:bg-subtle hover:text-ink"
              >
                <List className="h-3.5 w-3.5" />
                <span>{msg.search.viewList}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1 px-2.5 pt-1.5 pb-1">
          <div className="flex items-center gap-1.5">
            {searchInputNode}
            {fullFilterButtonNode}
            {preferencesButtonNode}
          </div>
          {quickFilterPillsNode}
        </div>
      )}

      {/* Compact Instant-Apply Quick Filter Popover */}
      {openPopover && (
        <div
          key={openPopover}
          data-testid="quick-filter-popover"
          data-popover-key={openPopover}
          style={
            isDesktop && desktopAnchor
              ? { left: `${desktopAnchor.left}px`, width: `${desktopAnchor.width}px` }
              : undefined
          }
          className={cn(
            'glass-popover popover-enter absolute top-full z-40 mt-1.5 max-h-[60dvh] overflow-y-auto overscroll-contain rounded-[20px] border border-line p-3.5 shadow-[var(--shadow-lg)]',
            isDesktop ? 'right-auto' : 'inset-x-2.5',
          )}
        >
          {openPopover === 'cuisine' && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">{msg.search.quickCuisine}</span>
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
                    {locale === 'en' ? 'Clear' : '清除種類'}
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

              {selectedParentsWithSubs.length > 0 && (
                <div className="flex flex-col gap-2 border-t border-line-subtle pt-2.5">
                  {selectedParentsWithSubs.map((parent) => (
                    <div key={parent.id} className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-medium text-ink-muted">
                        {locale === 'en'
                          ? `${getLocalizedCuisineParentLabel(parent.id, parent.label, locale)} types`
                          : `${parent.label}細項`}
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
                </div>
              )}
            </div>
          )}

          {openPopover === 'budget' && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-ink">{msg.search.budgetLabel}</span>
              <BudgetSliderControl
                value={searchState.maxBudget}
                strict={searchState.strictBudget}
                onChange={handleBudgetChange}
                testIdPrefix="quick-budget"
                compact
              />
            </div>
          )}

          {openPopover === 'free_refill' && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">{msg.search.quickFreeRefill}</span>
                {selectedFreeRefillCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onSearchStateChange({
                        ...searchState,
                        selectedCoreTags: searchState.selectedCoreTags.filter(
                          (key) =>
                            !FREE_REFILL_TAGS.some((t) => `${t.category}:${t.tagId}` === key),
                        ),
                      })
                    }
                    className="cursor-pointer text-xs font-medium text-brand hover:underline"
                  >
                    {locale === 'en' ? 'Clear' : '清除'}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FREE_REFILL_TAGS.map((tag) => {
                  const key = `${tag.category}:${tag.tagId}`;
                  const selected = searchState.selectedCoreTags.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleToggleCoreTag(key)}
                      aria-pressed={selected}
                      data-testid={`quick-refill-${tag.tagId}`}
                      className={cn(
                        'inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-medium transition-colors',
                        selected
                          ? 'border-brand bg-brand text-brand-fg'
                          : 'border-line-subtle bg-subtle/70 text-ink hover:bg-subtle',
                      )}
                    >
                      {getCoreTagDisplayLabel(tag, locale)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {openPopover === 'other_features' && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">
                  {msg.search.quickOtherFeatures}
                </span>
                {selectedOtherFeaturesCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onSearchStateChange({
                        ...searchState,
                        selectedCoreTags: searchState.selectedCoreTags.filter(
                          (key) =>
                            !OTHER_FEATURE_TAGS.some((t) => `${t.category}:${t.tagId}` === key),
                        ),
                      })
                    }
                    className="cursor-pointer text-xs font-medium text-brand hover:underline"
                  >
                    {locale === 'en' ? 'Clear' : '清除'}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {OTHER_FEATURE_TAGS.map((tag) => {
                  const key = `${tag.category}:${tag.tagId}`;
                  const selected = searchState.selectedCoreTags.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleToggleCoreTag(key)}
                      aria-pressed={selected}
                      data-testid={`quick-other-${tag.tagId}`}
                      className={cn(
                        'inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-medium transition-colors',
                        selected
                          ? 'border-brand bg-brand text-brand-fg'
                          : 'border-line-subtle bg-subtle/70 text-ink hover:bg-subtle',
                      )}
                    >
                      {getCoreTagDisplayLabel(tag, locale)}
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
              {locale === 'en' ? 'All Filters & Sort' : '全部篩選與排序'}
            </button>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="cursor-pointer rounded-full bg-subtle px-3 py-1 text-xs font-medium text-ink hover:bg-line"
            >
              {msg.search.popoverClose}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
