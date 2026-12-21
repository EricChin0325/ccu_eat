import { menuPhotoDate } from './menuPhotoDate';
import { normalizeSearchText } from '../../domain/searchEngine';
import { BookOpen, Sparkles, ZoomIn } from 'lucide-react';
import { Card } from '@/shared/components/ui/card';
import { useLocale } from '@/shared/i18n/language';
import { translateMenuItemName } from '@/shared/i18n/restaurantLocale';
import type { ResolvedLocale } from '@/shared/i18n/types';
import type { MenuItem, RestaurantMenu, RestaurantPhoto } from '../../data/schema';
import { isPublicMenuItemPrice } from '../../domain/pricePolicy';
import { SafeRestaurantImage } from './SafeRestaurantImage';

interface MenuSectionProps {
  menu: RestaurantMenu | null | undefined;
  query: string;
  link?: string | null;
  onOpenPhoto: (photo: RestaurantPhoto) => void;
}

function formatMenuItemOption(opt: MenuItem['options'][number], locale: ResolvedLocale): string {
  const optLabel = locale === 'en' ? translateMenuItemName(opt.name, locale).primary : opt.name;
  if (opt.optionType === 'spec' && typeof opt.absolutePrice === 'number') {
    return `${optLabel} $${opt.absolutePrice}`;
  }
  if (typeof opt.priceDelta === 'number' && opt.priceDelta !== 0) {
    return `${optLabel} ${opt.priceDelta > 0 ? '+' : '-'}$${Math.abs(opt.priceDelta)}`;
  }
  return optLabel;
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

function Dish({ item, locale }: { item: MenuItem; locale: ResolvedLocale }) {
  const priced = isPublicMenuItemPrice(item);
  const { primary, subtitleZh } = translateMenuItemName(item.name, locale);
  return (
    <li className="flex items-start justify-between gap-3 py-3 text-sm">
      <div className="min-w-0">
        <span className="font-medium text-ink">{primary}</span>
        {subtitleZh && (
          <span className="mt-0.5 block text-[11px] text-ink-muted">{subtitleZh}</span>
        )}
        {priced && item.options.length > 0 && (
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
            {item.options
              .map((opt) => formatMenuItemOption(opt, locale))
              .join(locale === 'en' ? ', ' : '、')}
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
  const locale = useLocale();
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
  const hits = items.filter((i) => {
    if (
      recommended.includes(i) ||
      !isPublicMenuItemPrice(i) ||
      (i.verificationStatus !== 'web_verified' && i.verificationStatus !== 'field_verified')
    ) {
      return false;
    }
    const zhHay = normalizeSearchText(i.name).replace(/\s/g, '');
    const enHay = normalizeSearchText(translateMenuItemName(i.name, 'en').primary);
    return terms.some((t) => zhHay.includes(t) || enHay.includes(t));
  });

  const isTranscript = photos.some((p) => p.id.endsWith('-transcript'));

  return (
    <>
      <Card className="p-5" data-testid="detail-menu-section">
        <h2 className="flex items-center gap-2 font-semibold text-ink">
          <Sparkles size={17} />
          {locale === 'en' ? 'Popular & Featured Dishes' : '推薦餐點'}
        </h2>
        {recommended.length ? (
          <>
            <ul className="divide-y divide-line-subtle">
              {recommended.map((item) => (
                <Dish key={item.id} item={item} locale={locale} />
              ))}
            </ul>
            {menu?.sourceNote && locale !== 'en' && (
              <p className="text-xs leading-relaxed text-ink-secondary">{menu.sourceNote}</p>
            )}
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-secondary" data-testid="detail-menu-empty">
            {locale === 'en' ? 'Menu highlights coming soon' : '推薦餐點待補'}
          </p>
        )}
        {hits.length > 0 && (
          <details open={hits.length <= 5} className="mt-3 border-t border-line-subtle pt-3">
            <summary className="cursor-pointer text-sm font-medium text-ink">
              {locale === 'en'
                ? `Other Matching Dishes (${hits.length})`
                : `其他搜尋命中（${hits.length}）`}
            </summary>
            <ul>
              {hits.map((item) => (
                <Dish key={item.id} item={item} locale={locale} />
              ))}
            </ul>
          </details>
        )}
      </Card>
      {(photos.length > 0 || link) && (
        <Card className="p-5" data-testid="full-menu">
          <h2 className="flex items-center gap-2 font-semibold text-ink">
            <BookOpen size={17} />
            {locale === 'en'
              ? isTranscript
                ? 'Menu Reference'
                : 'Full Menu Photos'
              : isTranscript
                ? '菜單整理版'
                : '完整菜單'}
          </h2>
          <p className="my-2 text-xs text-ink-secondary">
            {locale === 'en'
              ? 'Items and prices are subject to the in-store menu. Tap a photo to zoom.'
              : '品項及價格以門市現場為準'}
          </p>
          {photos.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {photos.map((p) => (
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
                  <span className="mt-1 block">{menuPhotoDate(p, locale)}</span>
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
              {locale === 'en' ? 'View store menu or order online ↗' : '查看門市菜單或點餐頁 ↗'}
            </a>
          )}
        </Card>
      )}
    </>
  );
}
