import { useEffect, useRef } from 'react';
import { Check, Crosshair, Loader2, MapPin, MousePointerClick, Navigation } from 'lucide-react';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import { getLocalizedLandmarkName, getLocalizedOriginLabel } from '@/shared/i18n/restaurantLocale';
import { cn } from '@/shared/lib/cn';
import type { Landmark } from '@/features/restaurants/data/schema';
import type { GpsLocationStatus, OriginState } from '@/features/routing/types';

interface OriginControlButtonProps {
  origin: OriginState;
  gpsStatus: GpsLocationStatus;
  isPickingMapOrigin: boolean;
  isOpen: boolean;
  isDesktop: boolean;
  maxMenuHeightPx?: number;
  landmarks: readonly Landmark[];
  onToggleOpen: () => void;
  onClose: () => void;
  onRequestGps: () => void;
  onSelectLandmark: (landmark: Landmark) => void;
  onStartMapPick: () => void;
}

const HIDDEN_MANUAL_ORIGIN_LANDMARK_IDS = new Set(['landmark-ccu-campus', 'landmark-ccu-library']);

export function OriginControlButton({
  origin,
  gpsStatus,
  isPickingMapOrigin,
  isOpen,
  isDesktop,
  maxMenuHeightPx = 360,
  landmarks,
  onToggleOpen,
  onClose,
  onRequestGps,
  onSelectLandmark,
  onStartMapPick,
}: OriginControlButtonProps) {
  const locale = useLocale();
  const msg = useMessages();
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const selectableLandmarks = landmarks.filter(
    (l) => l.isOriginOption !== false && !HIDDEN_MANUAL_ORIGIN_LANDMARK_IDS.has(l.id),
  );
  const isGpsActive = origin.kind === 'gps';
  const isLocating = gpsStatus === 'locating';
  const localizedOriginLabel = getLocalizedOriginLabel(
    {
      kind: origin.kind,
      id: origin.kind === 'landmark' ? origin.landmarkId : undefined,
      label: origin.label,
    },
    locale,
  );

  return (
    <div
      ref={rootRef}
      data-testid="origin-control"
      data-origin-kind={origin.kind}
      data-gps-status={gpsStatus}
      style={
        isDesktop
          ? { bottom: '34px', right: '10px' }
          : {
              bottom: 'calc(var(--map-bottom-inset, 0px) + 26px)',
              right: '10px',
            }
      }
      className={cn(
        'pointer-events-auto absolute flex flex-col items-end',
        isOpen ? 'z-30' : 'z-20',
        !isDesktop &&
          'transition-[bottom] duration-[400ms] ease-[cubic-bezier(0.25,0.8,0.25,1)] motion-reduce:transition-none',
      )}
    >
      {/* Expanded Origin Switcher Popover: anchored beside locate trigger with bounded vertical scroll */}
      {isOpen && (
        <div
          role="dialog"
          aria-label={msg.map.originMenuTitle}
          data-testid="origin-popover-menu"
          onWheel={(event) => event.stopPropagation()}
          onTouchMove={(event) => event.stopPropagation()}
          style={{
            maxHeight: `${Math.max(180, maxMenuHeightPx)}px`,
            right: '48px',
            bottom: isDesktop ? '0px' : '-18px',
          }}
          className="glass-popover popover-enter absolute w-[276px] max-w-[calc(100vw-68px)] touch-pan-y overflow-y-auto overscroll-contain rounded-[18px] border border-line p-2 shadow-[var(--shadow-lg)]"
        >
          <div className="flex items-center justify-between gap-2 px-1.5 pb-1">
            <span className="text-[11px] font-semibold text-ink-muted">
              {locale === 'en' ? 'Starting Point' : '出發位置'}
            </span>
            <span
              data-testid="origin-current-badge"
              className={cn(
                'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                isGpsActive
                  ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                  : origin.kind === 'manual_map'
                    ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300'
                    : 'bg-subtle text-ink-secondary',
              )}
            >
              {isGpsActive
                ? 'GPS'
                : origin.kind === 'manual_map'
                  ? locale === 'en'
                    ? 'Custom'
                    : '自訂'
                  : locale === 'en'
                    ? 'Landmark'
                    : '地標'}
            </span>
          </div>

          <div className="mb-1.5 rounded-[12px] bg-subtle/85 px-2.5 py-1.5 text-xs">
            <p className="text-[10px] text-ink-muted">
              {locale === 'en' ? 'Current Origin' : '目前出發點'}
            </p>
            <p
              className="mt-0.5 truncate font-semibold text-ink"
              data-testid="origin-current-label"
            >
              {localizedOriginLabel}
            </p>
          </div>

          {/* 1. Request Real GPS Location */}
          <button
            type="button"
            onClick={() => {
              onRequestGps();
              onClose();
            }}
            data-testid="origin-use-gps-btn"
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-[12px] bg-brand-soft px-2.5 py-2 text-left text-xs font-semibold text-brand transition-colors hover:bg-brand/15"
          >
            <Crosshair className="h-4 w-4 shrink-0" />
            <span>{locale === 'en' ? msg.map.useGps : '使用目前位置'}</span>
          </button>

          {/* 2. Manual Pick on Map */}
          <button
            type="button"
            onClick={() => {
              onStartMapPick();
              onClose();
            }}
            data-testid="origin-pick-map-btn"
            className={cn(
              'mt-1 flex w-full cursor-pointer items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left text-xs font-medium transition-colors',
              isPickingMapOrigin
                ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300'
                : 'text-ink hover:bg-subtle/80',
            )}
          >
            <MousePointerClick className="h-4 w-4 shrink-0 text-ink-secondary" />
            <span>{locale === 'en' ? msg.map.pickOnMap : '在地圖上點選'}</span>
          </button>

          {/* 3. Verified Campus Common Landmarks */}
          <div className="mt-2 border-t border-line-subtle pt-1.5">
            <div className="px-1.5 pb-1 text-[10.5px] font-semibold text-ink-muted">
              {locale === 'en' ? msg.map.campusLandmarksTitle : '常用地點'}
            </div>
            <div className="space-y-0.5">
              {selectableLandmarks.map((lm) => {
                const selected = origin.kind === 'landmark' && origin.landmarkId === lm.id;
                return (
                  <button
                    key={lm.id}
                    type="button"
                    data-testid={`origin-landmark-${lm.id}`}
                    onClick={() => {
                      onSelectLandmark(lm);
                      onClose();
                    }}
                    className={cn(
                      'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] px-2 py-1.5 text-left text-xs transition-colors',
                      selected
                        ? 'bg-brand-soft font-semibold text-brand'
                        : 'text-ink-secondary hover:bg-subtle/80 hover:text-ink',
                    )}
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0 opacity-75" />
                      <span className="truncate">
                        {getLocalizedLandmarkName(lm.id, lm.name, locale)}
                      </span>
                    </span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="mt-2 border-t border-line-subtle px-1.5 pt-1.5 text-[10px] text-ink-muted">
            {locale === 'en'
              ? 'Used for this session only — never stored.'
              : '位置僅供當次計算，不儲存移動軌跡。'}
          </p>
        </div>
      )}

      {/* Compact Circular Locate / Origin Trigger Button */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        aria-label={msg.map.originBtnAria(localizedOriginLabel)}
        data-testid="origin-locate-trigger"
        className={cn(
          'glass-surface flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border shadow-[var(--shadow-md)] transition-colors hover:bg-subtle/80 active:scale-95',
          isGpsActive
            ? 'border-blue-500/60 text-blue-600 dark:text-blue-400'
            : isPickingMapOrigin || origin.kind === 'manual_map'
              ? 'border-teal-600/60 text-teal-700 dark:text-teal-300'
              : 'border-line text-ink',
        )}
      >
        {isLocating ? (
          <Loader2 className="h-4.5 w-4.5 animate-spin text-brand" />
        ) : isGpsActive ? (
          <Crosshair className="h-4.5 w-4.5" />
        ) : (
          <Navigation className="h-4.5 w-4.5" />
        )}
      </button>
    </div>
  );
}
