import { useEffect, useRef } from 'react';
import { Check, ChevronDown, Compass } from 'lucide-react';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import { getLocalizedZoneShortLabel, ZONE_NAV_EN_DESC } from '@/shared/i18n/restaurantLocale';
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
 * Unified top-left dining zone dropdown pill visually harmonized with the top-right TravelModeSelector.
 * - Single seamless rounded-full glass trigger (zero vertical divider line).
 * - Expands to offer CCU default campus overview plus 3 dining zones (小吃 / 中吃 / 大吃).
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
  const locale = useLocale();
  const msg = useMessages();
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
  const activeLabel = activeZone
    ? getLocalizedZoneShortLabel(activeZone.zoneId, locale)
    : locale === 'en'
      ? 'CCU Area'
      : '中正大學';

  return (
    <div
      ref={containerRef}
      className="pointer-events-auto relative inline-flex flex-col items-start select-none"
      data-testid="campus-zone-navigator"
      data-active-zone={activeZoneId ?? ''}
    >
      {/* Seamless Unified Trigger Pill matching TravelModeSelector format */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label={msg.map.zoneBtnAria(activeLabel)}
        data-testid="zone-dropdown-trigger"
        className={cn(
          'glass-surface inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line px-3 text-[13px] font-semibold text-ink shadow-[var(--shadow-sm)] transition-colors hover:bg-subtle/70 active:bg-subtle',
          isOpen && 'border-brand/50 text-brand',
        )}
      >
        <Compass className="h-3.5 w-3.5 shrink-0 text-brand" />
        <span
          className="whitespace-nowrap"
          data-testid={activeZone ? 'active-zone-pill' : undefined}
        >
          {activeLabel}
        </span>
        {diningZones.length > 0 && (
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-ink-secondary transition-transform duration-200',
              isOpen && 'rotate-180 text-brand',
            )}
          />
        )}
      </button>

      {/* Dropdown Menu matching TravelModeSelector surface, radius & animation */}
      {isOpen && diningZones.length > 0 && (
        <div
          role="menu"
          aria-label={msg.map.zoneMenuTitle}
          data-testid="zone-dropdown-menu"
          className={cn(
            'glass-popover popover-enter mt-1.5 overflow-hidden rounded-[18px] border border-line p-1.5 shadow-[var(--shadow-lg)]',
            locale === 'en' ? 'w-[228px]' : 'w-[188px]',
          )}
        >
          <div className="px-2 py-1 text-[11px] font-semibold text-ink-muted">
            {locale === 'en' ? msg.map.zoneMenuTitle : '快速切換視角'}
          </div>

          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={activeZoneId === null}
              aria-label={
                locale === 'en' ? 'Recenter to CCU campus overview' : '回到中正大學預設視角'
              }
              data-testid="map-recenter-btn"
              onClick={() => {
                onClose();
                onRecenterCampus();
              }}
              className={cn(
                'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[12px] px-2.5 py-2 text-left transition-colors',
                activeZoneId === null
                  ? 'bg-brand-soft text-brand'
                  : 'text-ink hover:bg-subtle/80 active:bg-subtle',
              )}
            >
              <div className="min-w-0">
                <p className="text-[13px] font-semibold">
                  {locale === 'en' ? (ZONE_NAV_EN_DESC.overview?.label ?? 'CCU Area') : '中正大學'}
                </p>
                <p
                  className={cn(
                    'text-[10.5px]',
                    activeZoneId === null ? 'text-brand/80' : 'text-ink-muted',
                  )}
                >
                  {locale === 'en'
                    ? (ZONE_NAV_EN_DESC.overview?.desc ?? 'Campus & surrounding food streets')
                    : '預設全區視角'}
                </p>
              </div>
              {activeZoneId === null && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>

            <div className="my-1 border-t border-line-subtle" />

            {diningZones.map((zone) => {
              const isSelected = zone.zoneId === activeZoneId;
              const shortAxisRoad = (zone.axisRoads[0] ?? '').replace(/（.*?）/g, '').trim();
              const enZone = ZONE_NAV_EN_DESC[zone.zoneId];
              return (
                <button
                  key={zone.zoneId}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  aria-current={isSelected ? 'location' : undefined}
                  data-testid={`zone-option-${zone.zoneId}`}
                  data-active={isSelected ? 'true' : 'false'}
                  onClick={() => onSelectZone(zone)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[12px] px-2.5 py-2 text-left transition-colors',
                    isSelected
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink hover:bg-subtle/80 active:bg-subtle',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-1.5 w-1.5 shrink-0 rounded-full transition-colors',
                        isSelected ? 'bg-brand' : 'bg-ink-muted/40',
                      )}
                    />
                    <div className="min-w-0">
                      <span className="block whitespace-nowrap text-[13px] font-semibold">
                        {locale === 'en' && enZone ? enZone.label : zone.name}
                      </span>
                      {locale === 'en' && enZone && (
                        <span className="block truncate text-[10px] text-ink-muted">
                          {enZone.desc}
                        </span>
                      )}
                    </div>
                  </div>
                  {locale !== 'en' && (
                    <span
                      className={cn(
                        'shrink-0 whitespace-nowrap text-[10.5px]',
                        isSelected ? 'font-medium text-brand/85' : 'text-ink-muted',
                      )}
                    >
                      {shortAxisRoad}
                    </span>
                  )}
                  {locale === 'en' && isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
