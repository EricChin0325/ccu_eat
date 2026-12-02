import { useEffect, useRef } from 'react';
import { ChevronDown, Compass } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import type { CampusZone, DiningZone } from '@/features/restaurants/data/schema';

interface CampusZoneNavigatorProps {
  diningZones: readonly DiningZone[];
  activeZoneId: CampusZone | null;
  isOpen: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  onRecenterCampus: () => void;
  onSelectZone: (zone: DiningZone) => void;
}

/**
 * Cohesive Apple x Airbnb floating campus pill with integrated right-side dropdown toggle
 * for jumping smoothly between CCU's 3 dining zones (小吃 / 中吃 / 大吃).
 */
export function CampusZoneNavigator({
  diningZones,
  activeZoneId,
  isOpen,
  onToggleOpen,
  onClose,
  onRecenterCampus,
  onSelectZone,
}: CampusZoneNavigatorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        onClose();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const activeZone = diningZones.find((z) => z.zoneId === activeZoneId) ?? null;

  return (
    <div
      ref={containerRef}
      className="pointer-events-auto relative inline-flex flex-col items-start"
      data-testid="campus-zone-navigator"
      data-active-zone={activeZoneId ?? ''}
    >
      {/* Unified Pill: [ (compass) 中正大學 | ▾ ] */}
      <div
        className={cn(
          'glass-surface flex items-center overflow-hidden border border-line-subtle shadow-[var(--shadow-sm)] transition-all duration-200',
          isOpen ? 'rounded-t-[16px] rounded-b-[4px] border-line' : 'rounded-full',
        )}
      >
        <button
          type="button"
          onClick={() => {
            onClose();
            onRecenterCampus();
          }}
          aria-label="回到中正大學預設視角"
          data-testid="map-recenter-btn"
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 pr-2.5 pl-3 text-xs font-medium text-ink transition-colors hover:bg-subtle/70 active:bg-subtle"
        >
          <Compass className="h-3.5 w-3.5 shrink-0 text-brand" />
          <span className="whitespace-nowrap">中正大學</span>
          {activeZone && (
            <span
              className="rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand"
              data-testid="active-zone-pill"
            >
              {activeZone.name}
            </span>
          )}
        </button>

        {diningZones.length > 0 && (
          <>
            <span aria-hidden="true" className="h-4 w-px shrink-0 bg-line-subtle" />
            <button
              type="button"
              onClick={onToggleOpen}
              aria-expanded={isOpen}
              aria-haspopup="menu"
              aria-label="展開中正周邊生活圈選單"
              data-testid="zone-dropdown-trigger"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-ink-secondary transition-colors hover:bg-subtle/70 hover:text-ink active:bg-subtle"
            >
              <ChevronDown
                className={cn(
                  'h-4 w-4 transition-transform duration-200',
                  isOpen && 'rotate-180 text-brand',
                )}
              />
            </button>
          </>
        )}
      </div>

      {/* Dropdown Menu seamlessly anchored below pill */}
      {isOpen && diningZones.length > 0 && (
        <div
          role="menu"
          aria-label="中正大學周邊生活圈快速移動"
          data-testid="zone-dropdown-menu"
          className="glass-surface mt-1 w-full min-w-[148px] overflow-hidden rounded-t-[6px] rounded-b-[16px] border border-line p-1 shadow-[var(--shadow-md)]"
        >
          {diningZones.map((zone) => {
            const isSelected = zone.zoneId === activeZoneId;
            return (
              <button
                key={zone.zoneId}
                type="button"
                role="menuitem"
                aria-current={isSelected ? 'location' : undefined}
                data-testid={`zone-option-${zone.zoneId}`}
                data-active={isSelected ? 'true' : 'false'}
                onClick={() => onSelectZone(zone)}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[11px] px-2.5 py-2 text-left transition-colors',
                  isSelected
                    ? 'bg-brand-soft text-brand'
                    : 'text-ink hover:bg-subtle/80 active:bg-subtle',
                )}
              >
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-1.5 w-1.5 shrink-0 rounded-full transition-colors',
                      isSelected ? 'bg-brand' : 'bg-ink-muted/40',
                    )}
                  />
                  <span className="text-[13px] font-semibold">{zone.name}</span>
                </div>
                <span
                  className={cn(
                    'text-[10px]',
                    isSelected ? 'font-medium text-brand/85' : 'text-ink-muted',
                  )}
                >
                  {zone.axisRoads[0]}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
