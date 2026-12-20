import { normalizeSearchText } from '../../domain/searchEngine';
import { BookOpen, Sparkles, ZoomIn } from 'lucide-react';

import { Card } from '@/shared/components/ui/card';
import type { MenuItem, RestaurantMenu, RestaurantPhoto } from '../../data/schema';
import { isPublicMenuItemPrice } from '../../domain/pricePolicy';
import { SafeRestaurantImage } from './SafeRestaurantImage';

interface MenuSectionProps {
  menu: RestaurantMenu | null | undefined;
  query: string;
  link?: string | null;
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

// Editorial selections reference stable item IDs. They are not popularity
// claims and never change the field-verified signature flags in Excel.
const highlights = new Set([
  'chiviens-bowl',
  'chiviens-burrito',
  'caige-chicken',
  'caige-squid',
  'lamorning-porkburger',
  'lamorning-chickenplatter',
  'lamorning-potnoodle',
  'a-steak-ccu-dish1',
  'a-steak-ccu-dish2',
  'a-steak-ccu-dish4',
  'luchu-brunch-m1',
  'luchu-brunch-m2',
  'luchu-brunch-m4',
  'luchu-brunch-m6',
  'honest-pot-ccu-m27',
  'honest-pot-ccu-m28',
  'honest-pot-ccu-m31',
  'honest-pot-ccu-m35',
  'banyan-ccu-m1',
  'banyan-ccu-m2',
  'banyan-ccu-m5',
  'banyan-ccu-m10',
  'louisa-coffee-ccu-m2',
  'louisa-coffee-ccu-m35',
]);
function Dish({ item }: { item: MenuItem }) {
  const priced = isPublicMenuItemPrice(item);
  return (
    <li className="flex items-start justify-between gap-3 py-3 text-sm">
      <div className="min-w-0">
        <span className="font-medium text-ink">{item.name}</span>
        {priced && item.options.length > 0 && (
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
            {item.options.map(formatMenuItemOption).join('、')}
          </p>
        )}
      </div>
      {!priced && item.description && (
        <span className="text-xs text-ink-secondary">{item.description}</span>
      )}
      {priced && <strong className="shrink-0 tabular-nums text-ink">${item.price}</strong>}
    </li>
  );
}
export function MenuSection({ menu, query, link, onOpenPhoto }: MenuSectionProps) {
  const photos = menu?.menuPhotos.filter((p) => p.licenseStatus !== 'pending_review') ?? [];
  const items = menu?.items ?? [];
  const picks = items.filter(
    (i) =>
      i.isRecommended || i.isSignature || i.priceSource === 'team_reviewed' || highlights.has(i.id),
  );
  const editorial = menu?.editorialItemIds?.flatMap((id) =>
    items.filter(
      (item) =>
        item.id === id &&
        (item.verificationStatus === 'web_verified' ||
          item.verificationStatus === 'field_verified'),
    ),
  );
  const recommended = editorial?.length
    ? editorial
    : (picks.length
        ? picks
        : items.filter(
            (i) =>
              isPublicMenuItemPrice(i) ||
              i.verificationStatus === 'web_verified' ||
              i.verificationStatus === 'field_verified',
          )
      ).slice(0, 5);
  const terms = normalizeSearchText(query).split(' ').filter(Boolean);
  const hits = items.filter(
    (i) =>
      !recommended.includes(i) &&
      isPublicMenuItemPrice(i) &&
      (i.verificationStatus === 'web_verified' || i.verificationStatus === 'field_verified') &&
      terms.some((t) => normalizeSearchText(i.name).replace(/\s/g, '').includes(t)),
  );
  return (
    <>
      <Card className="p-5" data-testid="detail-menu-section">
        <h2 className="flex items-center gap-2 font-semibold text-ink">
          <Sparkles size={17} />
          推薦餐點
        </h2>
        {recommended.length ? (
          <>
            <ul className="divide-y divide-line-subtle">
              {recommended.map((item) => (
                <Dish key={item.id} item={item} />
              ))}
            </ul>
            {menu?.sourceNote && (
              <p className="text-xs leading-relaxed text-ink-secondary">{menu.sourceNote}</p>
            )}
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-secondary" data-testid="detail-menu-empty">
            推薦餐點待補
          </p>
        )}
        {hits.length > 0 && (
          <details open={hits.length <= 5} className="mt-3 border-t border-line-subtle pt-3">
            <summary className="cursor-pointer text-sm font-medium text-ink">
              其他搜尋命中（{hits.length}）
            </summary>
            <ul>
              {hits.map((item) => (
                <Dish key={item.id} item={item} />
              ))}
            </ul>
          </details>
        )}
      </Card>
      {(photos.length > 0 || link) && (
        <Card className="p-5" data-testid="full-menu">
          <h2 className="flex items-center gap-2 font-semibold text-ink">
            <BookOpen size={17} />
            {photos.some((p) => p.id.endsWith('-transcript')) ? '菜單整理版' : '完整菜單'}
          </h2>
          <p className="my-2 text-xs text-ink-secondary">品項及價格以門市現場為準</p>
          {photos.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {photos.map((p, i) => (
                <button
                  key={p.id}
                  className="relative text-left text-xs text-ink-secondary"
                  data-testid={'menu-photo-btn-' + p.id}
                  onClick={() => onOpenPhoto(p)}
                >
                  <SafeRestaurantImage
                    src={
                      p.url.startsWith('/menus/') ? p.url.replace(/\.webp$/, '-thumb.webp') : p.url
                    }
                    alt={p.alt}
                    aspectClassName="aspect-[4/3]"
                  />
                  <ZoomIn
                    className="absolute top-2 right-2 rounded-full bg-black/70 p-1 text-white"
                    size={25}
                  />
                  <span className="mt-1 block">
                    {i + 1} / {photos.length} · {p.capturedAt ?? p.source}
                  </span>
                </button>
              ))}
            </div>
          )}
          {link && (
            <a
              className="mt-2 inline-block py-2 text-sm font-medium text-ink underline underline-offset-4"
              href={link}
              target="_blank"
              rel="noopener noreferrer"
            >
              查看門市菜單或點餐頁 ↗
            </a>
          )}
        </Card>
      )}
    </>
  );
}
