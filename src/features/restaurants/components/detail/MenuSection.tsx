import { useState } from 'react';
import { BookOpen, Sparkles, ZoomIn } from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { Card } from '@/shared/components/ui/card';
import type { MenuItem, RestaurantMenu, RestaurantPhoto } from '../../data/schema';
import { isPublicMenuItemPrice } from '../../domain/pricePolicy';
import { SafeRestaurantImage } from './SafeRestaurantImage';

interface MenuSectionProps {
  menu: RestaurantMenu | null | undefined;
  signatureDishes: readonly string[];
  onOpenPhoto: (photo: RestaurantPhoto) => void;
}

function formatMenuItemOption(opt: MenuItem['options'][number]): string {
  if (opt.optionType === 'spec' && typeof opt.absolutePrice === 'number') {
    return `${opt.name} $${opt.absolutePrice}`;
  }
  if (typeof opt.priceDelta === 'number' && opt.priceDelta !== 0) {
    return `${opt.name} ${opt.priceDelta > 0 ? '+' : '-'}$${Math.abs(opt.priceDelta)}`;
  }
  return opt.name;
}

export function MenuSection({ menu, signatureDishes, onOpenPhoto }: MenuSectionProps) {
  const items = menu?.items ?? [];
  const [filter, setFilter] = useState('');
  const menuPhotos = menu?.menuPhotos ?? [];

  const highlightedItems = items.filter((item) => item.isSignature || item.isRecommended);
  const hasSignatureBlock = highlightedItems.length > 0 || signatureDishes.length > 0;
  const hasAnyPublicItemPrice = items.some((item) => isPublicMenuItemPrice(item));

  // Group structured items by category while preserving insertion order
  const categorized = new Map<string, MenuItem[]>();
  const query = filter.trim().toLowerCase();
  for (const item of items) {
    if (
      query &&
      ![item.category, item.name, item.description, ...item.options.map((o) => o.name)].some(
        (text) => text?.toLowerCase().includes(query),
      )
    )
      continue;
    const group = categorized.get(item.category) ?? [];
    group.push(item);
    categorized.set(item.category, group);
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Section D: Signature / Recommended Dishes (strictly shown only if sourced) */}
      {hasSignatureBlock && (
        <Card className="p-5" data-testid="detail-signature-dishes">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-brand" />
            <h2 className="text-[15px] font-semibold text-ink">招牌與推薦品項</h2>
          </div>

          {highlightedItems.length > 0 ? (
            <ul className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {highlightedItems.map((item) => {
                const showPrice = isPublicMenuItemPrice(item);
                return (
                  <li
                    key={item.id}
                    className="flex flex-col justify-between rounded-[var(--radius-md)] border border-line-subtle bg-canvas/60 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">{item.name}</span>
                      {showPrice && (
                        <span className="shrink-0 text-xs font-semibold text-ink tabular-nums">
                          ${item.price}
                        </span>
                      )}
                    </div>
                    {item.recommendationReason && (
                      <p className="mt-1 text-xs text-ink-secondary">{item.recommendationReason}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {signatureDishes.map((dish) => (
                <Badge key={dish} variant="brand">
                  {dish}
                </Badge>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Section E: Structured Menu & Zoomable Menu Photos */}
      <Card className="p-5" data-testid="detail-menu-section">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <BookOpen className="h-4 w-4 text-ink-muted" />
            <h2 className="text-[15px] font-semibold text-ink">菜單</h2>
            {items.length > 0 && !hasAnyPublicItemPrice && (
              <Badge variant="neutral" data-testid="menu-price-pending-badge">
                店內售價待實地更新
              </Badge>
            )}
          </div>
          {menu?.lastVerifiedAt && (
            <span className="text-[11px] text-ink-muted tabular-nums">
              更新 {menu.lastVerifiedAt}
            </span>
          )}
        </div>

        {menuPhotos.length > 0 && (
          <div className="mt-3.5">
            <h3 className="text-xs font-medium text-ink-muted">菜單照片</h3>
            <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {menuPhotos.map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => onOpenPhoto(photo)}
                  data-testid={`menu-photo-btn-${photo.id}`}
                  className="group relative cursor-pointer overflow-hidden rounded-[var(--radius-md)] border border-line-subtle text-left focus:outline-none focus:ring-2 focus:ring-brand"
                >
                  <SafeRestaurantImage
                    src={photo.url}
                    alt={photo.alt}
                    aspectClassName="aspect-[4/3]"
                  />
                  <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white">
                    <ZoomIn className="h-3 w-3" />
                    放大
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {items.length > 0 ? (
          <div className="mt-4 flex flex-col gap-4">
            {hasAnyPublicItemPrice && (
              <p className="text-xs text-ink-secondary">店內參考價 · {menu?.sourceNote}</p>
            )}
            {items.length > 20 && (
              <input
                aria-label="搜尋菜單"
                className="w-full rounded-lg border border-line-subtle px-3 py-2 text-base"
                placeholder="搜尋餐點或分類"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            )}
            {!categorized.size && <p role="status">找不到符合的餐點，請試試其他關鍵字。</p>}
            {Array.from(categorized.entries()).map(([category, categoryItems]) => {
              return (
                <div key={category}>
                  <h3 className="text-xs font-semibold tracking-wide text-ink-muted">{category}</h3>
                  <ul className="mt-2 divide-y divide-line-subtle rounded-[var(--radius-md)] border border-line-subtle bg-canvas/50">
                    {categoryItems.map((item) => {
                      const showPrice = isPublicMenuItemPrice(item);
                      return (
                        <li
                          key={item.id}
                          className="flex items-start justify-between gap-3 px-3.5 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-medium text-ink">{item.name}</span>
                              {item.isSignature && <Badge variant="brand">招牌</Badge>}
                            </div>
                            {item.description && (
                              <p className="mt-0.5 text-xs text-ink-secondary">
                                {item.description}
                              </p>
                            )}
                            {item.options.length > 0 && showPrice && (
                              <p className="mt-1 text-[11px] text-ink-muted">
                                規格／加選：{item.options.map(formatMenuItemOption).join('、')}
                              </p>
                            )}
                            {item.comboNote && (
                              <p className="mt-0.5 text-[11px] text-ink-muted">
                                套餐：{item.comboNote}
                              </p>
                            )}
                          </div>
                          {showPrice && (
                            <span className="shrink-0 text-sm font-semibold text-ink tabular-nums">
                              ${item.price}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        ) : menuPhotos.length === 0 ? (
          <p className="mt-2.5 text-xs text-ink-muted" data-testid="detail-menu-empty">
            尚未收錄菜單品項或照片。
          </p>
        ) : null}
      </Card>
    </div>
  );
}
