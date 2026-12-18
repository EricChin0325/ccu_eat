import { useEffect, useRef } from 'react';
import { Bike, Check, ChevronDown, Footprints, Info, ParkingCircle, Zap } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { loadCampusRoutingOverlay } from '@/features/routing/campusOverlay';
import { TRAVEL_MODE_SHORT_LABELS } from '@/features/routing/formatters';
import type { ScooterParkingId, TravelMode } from '@/features/routing/types';

interface TravelModeSelectorProps {
  mode: TravelMode;
  scooterParkingId: ScooterParkingId;
  isOriginInCampusZone?: boolean;
  isOpen: boolean;
  maxMenuHeightPx?: number;
  onToggleOpen: () => void;
  onClose: () => void;
  onSelectMode: (mode: TravelMode) => void;
  onSelectScooterParking: (parkingId: ScooterParkingId) => void;
}

const MODE_OPTIONS: Array<{
  id: TravelMode;
  label: string;
  shortLabel: string;
  desc: string;
}> = [
  {
    id: 'walking',
    label: '步行',
    shortLabel: '步行',
    desc: '人行道與校園步道',
  },
  {
    id: 'ebike',
    label: '電動自行車',
    shortLabel: '電動車',
    desc: '紅磚道牽行・需車證與安全帽',
  },
  {
    id: 'scooter',
    label: '機車',
    shortLabel: '機車',
    desc: '校內禁入・外圍停車轉乘',
  },
];

function ModeIcon({ mode, className }: { mode: TravelMode; className?: string }) {
  if (mode === 'walking') return <Footprints className={className} />;
  if (mode === 'ebike') return <Zap className={className} />;
  return <Bike className={className} />;
}

/**
 * Compact top-right travel mode dropdown horizontally aligned with the top-left CampusZoneNavigator (Scheme B).
 * Displays only the active mode when collapsed; expands to show 3 travel modes, concise campus rule hints,
 * and integrated scooter parking lot selection within a bounded scrollable popover.
 */
export function TravelModeSelector({
  mode,
  scooterParkingId,
  isOriginInCampusZone = true,
  isOpen,
  maxMenuHeightPx = 420,
  onToggleOpen,
  onClose,
  onSelectMode,
  onSelectScooterParking,
}: TravelModeSelectorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const overlay = loadCampusRoutingOverlay();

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

  const activeShortLabel = TRAVEL_MODE_SHORT_LABELS[mode];
  const conciseRuleTip =
    mode === 'ebike'
      ? '含電輔車與微電車；校內紅磚道須牽行，入校需車證與安全帽。'
      : mode === 'scooter'
        ? '校內禁行機車，請依車證分區停放外圍停車場。'
        : null;

  return (
    <div
      ref={rootRef}
      data-testid="travel-mode-selector"
      data-travel-mode={mode}
      className="pointer-events-auto relative inline-flex flex-col items-end select-none"
    >
      {/* Compact Trigger Pill matching CampusZoneNavigator height (h-9) on exact top-3 horizontal line */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`交通方式：${activeShortLabel}，點擊切換交通方式`}
        data-testid="travel-mode-trigger"
        className={cn(
          'glass-surface inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line px-3 text-[13px] font-semibold text-ink shadow-[var(--shadow-sm)] transition-colors hover:bg-subtle/70 active:bg-subtle',
          isOpen && 'border-brand/50 text-brand',
        )}
      >
        <ModeIcon mode={mode} className="h-3.5 w-3.5 shrink-0 text-brand" />
        <span>{activeShortLabel}</span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-ink-secondary transition-transform duration-200',
            isOpen && 'rotate-180 text-brand',
          )}
        />
      </button>

      {/* Expanded Dropdown (bounded above mobile bottom sheet with smooth touch/wheel scrolling) */}
      {isOpen && (
        <div
          role="menu"
          aria-label="選擇交通方式與停車位置"
          data-testid="travel-mode-menu"
          onWheel={(event) => event.stopPropagation()}
          onTouchMove={(event) => event.stopPropagation()}
          style={{ maxHeight: `${Math.max(160, maxMenuHeightPx)}px` }}
          className="glass-popover popover-enter mt-1.5 w-[272px] max-w-[calc(100vw-24px)] touch-pan-y overflow-y-auto overscroll-contain rounded-[18px] border border-line p-1.5 shadow-[var(--shadow-lg)]"
        >
          <div className="px-2 py-1 text-[11px] font-semibold text-ink-muted">交通方式</div>

          <div className="flex flex-col gap-0.5">
            {MODE_OPTIONS.map((opt) => {
              const isSelected = opt.id === mode;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  data-testid={`travel-mode-option-${opt.id}`}
                  onClick={() => {
                    onSelectMode(opt.id);
                    if (opt.id !== 'scooter') {
                      onClose();
                    }
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-start gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left transition-colors',
                    isSelected
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink hover:bg-subtle/80 active:bg-subtle',
                  )}
                >
                  <ModeIcon
                    mode={opt.id}
                    className={cn(
                      'mt-0.5 h-4 w-4 shrink-0',
                      isSelected ? 'text-brand' : 'text-ink-secondary',
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold">{opt.label}</span>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-brand" />}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-ink-secondary">{opt.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Scooter Parking Preference Sub-Section */}
          {mode === 'scooter' && (
            <div
              data-testid="scooter-parking-section"
              className="mt-1.5 border-t border-line-subtle px-1.5 pt-2 pb-1"
            >
              <div className="mb-1 flex items-center gap-1 px-1 text-[11px] font-semibold text-ink">
                <ParkingCircle className="h-3.5 w-3.5 text-brand" />
                <span>機車停放位置</span>
              </div>
              {!isOriginInCampusZone && (
                <p
                  data-testid="scooter-offcampus-parking-hint"
                  className="mb-1 px-1 text-[10.5px] leading-snug text-ink-muted"
                >
                  目前起點於校外，前往校外店家直接計算騎乘，前往校內店家時套用以下停車場。
                </p>
              )}
              <div className="flex flex-col gap-0.5">
                <button
                  type="button"
                  data-testid="parking-option-auto"
                  onClick={() => {
                    onSelectScooterParking('auto_nearest_reference');
                    onClose();
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] px-2 py-1.5 text-left text-xs transition-colors',
                    scooterParkingId === 'auto_nearest_reference'
                      ? 'bg-brand-soft font-semibold text-brand'
                      : 'text-ink-secondary hover:bg-subtle/80 hover:text-ink',
                  )}
                >
                  <span>不指定（X/Y/Z 通用區參考）</span>
                  {scooterParkingId === 'auto_nearest_reference' && (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  )}
                </button>
                {overlay.motorcycleParkingLots.map((lot) => {
                  const selected = scooterParkingId === lot.id;
                  return (
                    <button
                      key={lot.id}
                      type="button"
                      data-testid={`parking-option-${lot.id}`}
                      onClick={() => {
                        onSelectScooterParking(lot.id);
                        onClose();
                      }}
                      className={cn(
                        'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] px-2 py-1.5 text-left text-xs transition-colors',
                        selected
                          ? 'bg-brand-soft font-semibold text-brand'
                          : 'text-ink-secondary hover:bg-subtle/80 hover:text-ink',
                      )}
                    >
                      <span className="truncate">
                        {lot.shortName}
                        <span className="ml-1 text-[10px] opacity-80">
                          （{lot.permitTiers.join('/')}證）
                        </span>
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Concise 1-line Campus Rule Disclosure */}
          {conciseRuleTip && (
            <div className="mt-1.5 flex items-start gap-1.5 rounded-[10px] bg-subtle/70 px-2.5 py-1.5 text-[10.5px] leading-snug text-ink-secondary">
              <Info className="mt-0.5 h-3 w-3 shrink-0 text-ink-muted" />
              <span>{conciseRuleTip}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
