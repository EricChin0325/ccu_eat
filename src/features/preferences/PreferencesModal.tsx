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
import { Link } from 'react-router';
import {
  ArrowRight,
  Bike,
  Check,
  Footprints,
  Heart,
  MapPin,
  Monitor,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { cn } from '@/shared/lib/cn';
import {
  OFFICIAL_CUISINE_PARENTS,
  type CuisineParentId,
} from '@/features/restaurants/data/cuisineTaxonomy';
import { getRestaurantDisplayName } from '@/features/restaurants/data/restaurantRepository';
import {
  CAMPUS_ZONE_LABELS,
  type Landmark,
  type Restaurant,
} from '@/features/restaurants/data/schema';
import {
  evaluateOpeningStatus,
  getOpeningBadgeVariant,
} from '@/features/restaurants/domain/openingHours';
import { loadCampusRoutingOverlay } from '@/features/routing/campusOverlay';
import { formatCompactTravelSummary } from '@/features/routing/formatters';
import type { ScooterParkingId, TravelEstimate, TravelMode } from '@/features/routing/types';
import { BudgetSliderControl } from '@/features/search/BudgetSliderControl';
import {
  FREE_REFILL_TAGS,
  OTHER_FEATURE_TAGS,
  getCoreTagDisplayLabel,
} from '@/features/search/featureGroups';
import {
  createInitialFilterModalState,
  FILTER_MODAL_TRANSITION_FALLBACK_MS,
  getFilterModalMotionStyle,
  reduceFilterModalState,
} from '@/features/search/filterModalTransition';
import { createDefaultUserPreferences } from './preferencesStorage';
import {
  MAX_TRAVEL_MINUTES_OPTIONS,
  type EditableUserPreferences,
  type PreferredMaxTravelMinutes,
  type ThemeOverride,
  type UserPreferencesV1,
} from './types';

type PreferencesTab = 'settings' | 'favorites';

interface PreferencesModalProps {
  isOpen: boolean;
  isDesktop: boolean;
  initialTab?: PreferencesTab;
  preferences: UserPreferencesV1;
  allRestaurants: readonly Restaurant[];
  landmarks: readonly Landmark[];
  estimatesById: Record<string, TravelEstimate>;
  now: Date;
  onSavePreferences: (next: EditableUserPreferences) => void;
  onToggleFavorite: (restaurantId: string) => void;
  onClearAll: () => void;
  onSelectRestaurantFromFavorites: (restaurantId: string) => void;
  onShowFavoritesOnly: () => void;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLButtonElement | null>;
}

function toEditableDraft(prefs: UserPreferencesV1): EditableUserPreferences {
  return {
    preferredTravelMode: prefs.preferredTravelMode,
    preferredScooterParkingId: prefs.preferredScooterParkingId,
    preferredDefaultLandmarkId: prefs.preferredDefaultLandmarkId,
    preferredMaxBudget: prefs.preferredMaxBudget,
    preferredMaxTravelMinutes: prefs.preferredMaxTravelMinutes,
    preferredCuisines: [...prefs.preferredCuisines],
    preferredCoreTags: [...prefs.preferredCoreTags],
    themeOverride: prefs.themeOverride,
  };
}

export function PreferencesModal({
  isOpen,
  isDesktop,
  initialTab = 'settings',
  preferences,
  allRestaurants,
  landmarks,
  estimatesById,
  now,
  onSavePreferences,
  onToggleFavorite,
  onClearAll,
  onSelectRestaurantFromFavorites,
  onShowFavoritesOnly,
  onClose,
  returnFocusRef,
}: PreferencesModalProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [transitionState, dispatchTransition] = useReducer(
    reduceFilterModalState,
    undefined,
    createInitialFilterModalState,
  );
  const [activeTab, setActiveTab] = useState<PreferencesTab>(initialTab);
  const [draft, setDraft] = useState<EditableUserPreferences>(() => toEditableDraft(preferences));
  const [confirmClear, setConfirmClear] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);
  const shouldRestoreFocusRef = useRef(false);

  const overlay = useMemo(() => loadCampusRoutingOverlay(), []);

  // Drive identical 4-phase GPU open/close transition as FilterModal
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (isOpen) {
      if (!wasOpen) {
        shouldRestoreFocusRef.current = true;
        setActiveTab(initialTab);
        setDraft(toEditableDraft(preferences));
        setConfirmClear(false);
      }
      dispatchTransition({ type: 'OPEN', reducedMotion: prefersReducedMotion });
    } else if (wasOpen) {
      dispatchTransition({ type: 'CLOSE', reducedMotion: prefersReducedMotion });
    }
  }, [initialTab, isOpen, preferences, prefersReducedMotion]);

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

  // Move focus into dialog on open & restore cleanly to trigger button after close settles
  useEffect(() => {
    if (isOpen && transitionState.phase !== 'closed') {
      closeBtnRef.current?.focus({ preventScroll: true });
    } else if (
      !isOpen &&
      transitionState.phase === 'closed' &&
      shouldRestoreFocusRef.current &&
      returnFocusRef?.current
    ) {
      shouldRestoreFocusRef.current = false;
      returnFocusRef.current.focus({ preventScroll: true });
    }
  }, [isOpen, returnFocusRef, transitionState.phase]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const favoriteRestaurants = useMemo(() => {
    const favSet = new Set(preferences.favorites);
    return allRestaurants.filter((r) => favSet.has(r.id));
  }, [allRestaurants, preferences.favorites]);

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

  if (transitionState.phase === 'closed') return null;

  const toggleDraftCuisine = (parentId: CuisineParentId) => {
    setDraft((prev) => ({
      ...prev,
      preferredCuisines: prev.preferredCuisines.includes(parentId)
        ? prev.preferredCuisines.filter((id) => id !== parentId)
        : [...prev.preferredCuisines, parentId],
    }));
  };

  const toggleDraftCoreTag = (tagKey: string) => {
    setDraft((prev) => ({
      ...prev,
      preferredCoreTags: prev.preferredCoreTags.includes(tagKey)
        ? prev.preferredCoreTags.filter((k) => k !== tagKey)
        : [...prev.preferredCoreTags, tagKey],
    }));
  };

  const handleSave = () => {
    onSavePreferences(draft);
    onClose();
  };

  const handleResetDraft = () => {
    setDraft(toEditableDraft(createDefaultUserPreferences()));
  };

  return (
    <div
      data-testid="preferences-modal-root"
      data-modal-phase={transitionState.phase}
      data-modal-entered={transitionState.isEntered ? 'true' : 'false'}
      className={cn(
        'fixed inset-0 z-50 flex',
        isDesktop ? 'items-center justify-center p-6' : 'items-stretch justify-stretch',
        motionStyle.isInteractive ? 'pointer-events-auto' : 'pointer-events-none',
      )}
    >
      {/* Dimmed Backdrop */}
      <div
        aria-hidden="true"
        data-testid="preferences-modal-backdrop"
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
        aria-label="個人偏好與收藏"
        data-testid="preferences-modal"
        data-modal-phase={transitionState.phase}
        data-modal-entered={transitionState.isEntered ? 'true' : 'false'}
        onTransitionEnd={handlePanelTransitionEnd}
        style={{
          transform: motionStyle.panelTransform,
          opacity: motionStyle.panelOpacity,
          transition: motionStyle.panelTransition,
        }}
        className={cn(
          'relative z-10 flex w-full flex-col overflow-hidden bg-canvas text-ink will-change-transform',
          isDesktop
            ? 'max-h-[86dvh] max-w-[600px] rounded-[24px] border border-line shadow-[var(--shadow-lg)]'
            : 'h-dvh',
        )}
      >
        {/* Sticky Header */}
        <header className="pt-safe flex shrink-0 items-center justify-between gap-2 border-b border-line-subtle bg-elevated/95 px-4 py-3">
          <div className="flex items-center gap-1 rounded-full bg-subtle p-1">
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              data-testid="prefs-tab-settings"
              className={cn(
                'cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                activeTab === 'settings'
                  ? 'bg-elevated text-ink shadow-[var(--shadow-xs)]'
                  : 'text-ink-secondary hover:text-ink',
              )}
            >
              個人偏好
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('favorites')}
              data-testid="prefs-tab-favorites"
              className={cn(
                'inline-flex cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                activeTab === 'favorites'
                  ? 'bg-elevated text-ink shadow-[var(--shadow-xs)]'
                  : 'text-ink-secondary hover:text-ink',
              )}
            >
              <Heart className="h-3 w-3 text-brand" />
              <span>已收藏</span>
              <span className="tabular-nums text-ink-muted">({favoriteRestaurants.length})</span>
            </button>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="關閉個人偏好與收藏"
            data-testid="prefs-close-btn"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
          {activeTab === 'settings' ? (
            <div className="flex flex-col gap-5">
              {/* 1. Preferred Travel Mode & Scooter Parking */}
              <section>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold text-ink">預設交通方式</h2>
                  <span className="text-[11px] text-ink-muted">僅作開啟預設值，不干擾當下切換</span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(
                    [
                      { value: null, label: '不指定', icon: null },
                      { value: 'walking', label: '步行', icon: Footprints },
                      { value: 'ebike', label: '電動自行車', icon: Zap },
                      { value: 'scooter', label: '機車', icon: Bike },
                    ] as const
                  ).map(({ value, label, icon: Icon }) => {
                    const selected = draft.preferredTravelMode === value;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            preferredTravelMode: value as TravelMode | null,
                          }))
                        }
                        aria-pressed={selected}
                        data-testid={`prefs-mode-${value ?? 'none'}`}
                        className={cn(
                          'inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors',
                          selected
                            ? 'border-brand bg-brand/10 text-brand'
                            : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle hover:text-ink',
                        )}
                      >
                        {Icon && <Icon className="h-3.5 w-3.5" />}
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>

                {draft.preferredTravelMode === 'scooter' && (
                  <div className="mt-2.5 rounded-xl border border-line-subtle bg-subtle/50 p-2.5">
                    <p className="text-[11px] font-medium text-ink-secondary">預設機車停放位置</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            preferredScooterParkingId: 'auto_nearest_reference',
                          }))
                        }
                        data-testid="prefs-parking-auto"
                        className={cn(
                          'cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                          !draft.preferredScooterParkingId ||
                            draft.preferredScooterParkingId === 'auto_nearest_reference'
                            ? 'border-brand bg-brand text-brand-fg'
                            : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle',
                        )}
                      >
                        不指定（通用區參考）
                      </button>
                      {overlay.motorcycleParkingLots.map((lot) => {
                        const selected = draft.preferredScooterParkingId === lot.id;
                        return (
                          <button
                            key={lot.id}
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                preferredScooterParkingId: lot.id as ScooterParkingId,
                              }))
                            }
                            data-testid={`prefs-parking-${lot.id}`}
                            className={cn(
                              'cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                              selected
                                ? 'border-brand bg-brand text-brand-fg'
                                : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle',
                            )}
                          >
                            {lot.shortName}（{lot.permitTiers.join('/')}證）
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* 2. Default Fallback Landmark (when GPS is unavailable; NEVER persists GPS coords) */}
              <section>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold text-ink">預設校園出發地標</h2>
                  <span className="text-[11px] text-ink-muted">無 GPS 時使用，不干擾即時定位</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, preferredDefaultLandmarkId: null }))
                    }
                    data-testid="prefs-landmark-default"
                    className={cn(
                      'inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors',
                      draft.preferredDefaultLandmarkId === null
                        ? 'border-brand bg-brand text-brand-fg'
                        : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle',
                    )}
                  >
                    <MapPin className="h-3 w-3" />
                    <span>預設（校門口）</span>
                  </button>
                  {landmarks
                    .filter((lm) => !lm.isDefaultOrigin)
                    .map((lm) => {
                      const selected = draft.preferredDefaultLandmarkId === lm.id;
                      return (
                        <button
                          key={lm.id}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              preferredDefaultLandmarkId: lm.id,
                            }))
                          }
                          data-testid={`prefs-landmark-${lm.id}`}
                          className={cn(
                            'inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-medium transition-colors',
                            selected
                              ? 'border-brand bg-brand text-brand-fg'
                              : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle',
                          )}
                        >
                          {lm.name.replace(/（.*?）/g, '')}
                        </button>
                      );
                    })}
                </div>
              </section>

              {/* 3. Preferred Cuisines */}
              <section>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold text-ink">偏好的食物種類</h2>
                  {draft.preferredCuisines.length > 0 && (
                    <span className="text-[11px] text-brand">
                      已選 {draft.preferredCuisines.length} 項
                    </span>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {OFFICIAL_CUISINE_PARENTS.map((parent) => {
                    const selected = draft.preferredCuisines.includes(parent.id);
                    return (
                      <button
                        key={parent.id}
                        type="button"
                        onClick={() => toggleDraftCuisine(parent.id)}
                        aria-pressed={selected}
                        data-testid={`prefs-cuisine-${parent.id}`}
                        className={cn(
                          'inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors',
                          selected
                            ? 'border-brand bg-brand text-brand-fg'
                            : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle hover:text-ink',
                        )}
                      >
                        {selected && <Check className="h-3 w-3" />}
                        <span>{parent.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 4. Preferred Core Features */}
              <section>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold text-ink">偏好的店家特色</h2>
                  <span className="text-[11px] text-ink-muted">僅為推薦加權，不隱藏未知店家</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[...FREE_REFILL_TAGS, ...OTHER_FEATURE_TAGS].map((tag) => {
                    const key = `${tag.category}:${tag.tagId}`;
                    const selected = draft.preferredCoreTags.includes(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleDraftCoreTag(key)}
                        aria-pressed={selected}
                        data-testid={`prefs-tag-${tag.tagId}`}
                        className={cn(
                          'inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors',
                          selected
                            ? 'border-brand bg-brand text-brand-fg'
                            : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle hover:text-ink',
                        )}
                      >
                        {selected && <Check className="h-3 w-3" />}
                        <span>{getCoreTagDisplayLabel(tag)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 5. Soft Budget Preference */}
              <section>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold text-ink">偏好預算（柔性參考）</h2>
                  <span className="text-[11px] text-ink-muted">不隱藏價格待更新店家</span>
                </div>
                <div className="mt-2">
                  <BudgetSliderControl
                    value={draft.preferredMaxBudget}
                    onChange={(next) => setDraft((prev) => ({ ...prev, preferredMaxBudget: next }))}
                    testIdPrefix="prefs-budget"
                    compact
                  />
                </div>
              </section>

              {/* 6. Soft Max Travel Time Preference */}
              <section>
                <h2 className="text-xs font-semibold text-ink">偏好交通時間（柔性參考）</h2>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {([null, ...MAX_TRAVEL_MINUTES_OPTIONS] as PreferredMaxTravelMinutes[]).map(
                    (mins) => {
                      const selected = draft.preferredMaxTravelMinutes === mins;
                      return (
                        <button
                          key={String(mins)}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, preferredMaxTravelMinutes: mins }))
                          }
                          aria-pressed={selected}
                          data-testid={`prefs-travel-min-${mins ?? 'any'}`}
                          className={cn(
                            'inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-medium tabular-nums transition-colors',
                            selected
                              ? 'border-brand bg-brand text-brand-fg'
                              : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle',
                          )}
                        >
                          {mins === null ? '不限' : `${mins} 分內`}
                        </button>
                      );
                    },
                  )}
                </div>
              </section>

              {/* 7. Theme Override */}
              <section>
                <h2 className="text-xs font-semibold text-ink">外觀主題</h2>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { value: 'system', label: '跟隨系統', icon: Monitor },
                      { value: 'light', label: '淺色', icon: Sun },
                      { value: 'dark', label: '深色', icon: Moon },
                    ] as const
                  ).map(({ value, label, icon: Icon }) => {
                    const selected = draft.themeOverride === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, themeOverride: value as ThemeOverride }))
                        }
                        aria-pressed={selected}
                        data-testid={`prefs-theme-${value}`}
                        className={cn(
                          'inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-medium transition-colors',
                          selected
                            ? 'border-brand bg-brand/10 text-brand'
                            : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle hover:text-ink',
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 8. Privacy & Local Data Management */}
              <section className="rounded-[var(--radius-lg)] border border-line-subtle bg-subtle/50 p-3">
                <div className="flex items-start gap-2 text-xs text-ink-secondary">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                  <div className="min-w-0 flex-1 leading-relaxed">
                    <p className="font-semibold text-ink">隱私與本機儲存說明</p>
                    <p className="mt-0.5 text-[11px]">
                      偏好設定與收藏僅保存在此瀏覽器本機，不上傳伺服器；本版本不蒐集瀏覽或搜尋紀錄，亦絕不儲存
                      GPS 座標、地圖選點座標或移動軌跡。
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-end gap-2">
                  {confirmClear ? (
                    <>
                      <span className="text-[11px] text-danger">確定清除全部偏好與收藏？</span>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="cursor-pointer rounded-full border border-line bg-elevated px-2.5 py-1 text-[11px] font-medium text-ink"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClearAll();
                          setDraft(toEditableDraft(createDefaultUserPreferences()));
                          setConfirmClear(false);
                        }}
                        data-testid="prefs-clear-all-confirm-btn"
                        className="cursor-pointer rounded-full bg-danger px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        確定清除
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      data-testid="prefs-clear-all-btn"
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-elevated px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-danger/40 hover:text-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>清除本機偏好與收藏</span>
                    </button>
                  )}
                </div>
              </section>
            </div>
          ) : (
            /* Tab 2: Favorites List */
            <div className="flex flex-col gap-3" data-testid="prefs-favorites-panel">
              {favoriteRestaurants.length === 0 ? (
                <div
                  data-testid="prefs-favorites-empty"
                  className="flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-line-subtle bg-subtle/40 px-5 py-10 text-center"
                >
                  <Heart className="h-7 w-7 text-ink-muted" />
                  <p className="mt-2.5 text-sm font-semibold text-ink">尚未收藏任何餐廳</p>
                  <p className="mt-1 text-xs text-ink-secondary">
                    點擊餐廳卡片或詳情頁的愛心圖示，就能將常吃的店家保存在這裡。
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-ink-secondary">
                      共 {favoriteRestaurants.length} 家已收藏
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onShowFavoritesOnly();
                        onClose();
                      }}
                      data-testid="prefs-filter-favorites-btn"
                      className="cursor-pointer rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand transition-colors hover:bg-brand/20"
                    >
                      只在地圖與清單顯示收藏
                    </button>
                  </div>

                  <ul className="flex flex-col gap-2">
                    {favoriteRestaurants.map((restaurant) => {
                      const displayName = getRestaurantDisplayName(restaurant);
                      const openingEval = evaluateOpeningStatus(
                        {
                          operatingStatus: restaurant.operatingStatus,
                          openingHours: restaurant.openingHours,
                        },
                        now,
                      );
                      const travelSummary = formatCompactTravelSummary(
                        estimatesById[restaurant.id],
                      );

                      return (
                        <li
                          key={restaurant.id}
                          data-testid={`prefs-fav-item-${restaurant.id}`}
                          className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-line-subtle bg-canvas/70 p-3"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectRestaurantFromFavorites(restaurant.id);
                              onClose();
                            }}
                            className="min-w-0 flex-1 cursor-pointer text-left"
                          >
                            <div className="flex flex-wrap items-center gap-1">
                              <Badge variant="neutral">{CAMPUS_ZONE_LABELS[restaurant.zone]}</Badge>
                              <Badge variant={getOpeningBadgeVariant(openingEval.state)}>
                                {openingEval.badgeLabel}
                              </Badge>
                            </div>
                            <p className="mt-1 truncate text-sm font-semibold text-ink">
                              {displayName}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-ink-secondary tabular-nums">
                              {travelSummary.primaryText}
                            </p>
                          </button>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <Link
                              to={`/restaurant/${restaurant.slug}`}
                              onClick={onClose}
                              className="inline-flex h-8 items-center gap-0.5 rounded-full border border-line-subtle bg-elevated px-2.5 text-xs font-medium text-ink hover:bg-subtle"
                            >
                              <span>詳情</span>
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => onToggleFavorite(restaurant.id)}
                              aria-label={`取消收藏 ${displayName}`}
                              data-testid={`prefs-unfav-${restaurant.id}`}
                              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-brand-soft text-brand transition-colors hover:bg-brand/20"
                            >
                              <Heart className="h-3.5 w-3.5 fill-current" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer (Settings Tab only) */}
        {activeTab === 'settings' && (
          <footer className="pb-safe flex shrink-0 items-center justify-between gap-3 border-t border-line-subtle bg-elevated/95 px-4 py-3">
            <button
              type="button"
              onClick={handleResetDraft}
              data-testid="prefs-reset-draft-btn"
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-line-subtle bg-canvas px-4 text-xs font-semibold text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>恢復預設</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              data-testid="prefs-save-btn"
              className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center rounded-full bg-brand px-5 text-sm font-semibold text-brand-fg shadow-[var(--shadow-sm)] transition-opacity hover:opacity-95 sm:flex-initial sm:px-6"
            >
              儲存偏好
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
