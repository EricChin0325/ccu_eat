import { useState } from 'react';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import {
  formatLocalizedAddress,
  formatLocalizedHoursSummary,
} from '@/shared/i18n/restaurantLocale';
import type { RestaurantPhoto } from '../data/schema';
import type { StreetEntry } from '../domain/streetDirectory';
import { MenuPhotoLightbox } from './detail/MenuPhotoLightbox';

function StreetCard({ shop, expanded }: { shop: StreetEntry; expanded: boolean }) {
  const locale = useLocale();
  const [photo, setPhoto] = useState<RestaurantPhoto | null>(null);
  const search = encodeURIComponent(
    ['嘉義縣民雄鄉', shop.road.includes('或') ? '' : shop.road, shop.name].join(' '),
  );
  const roadLabel =
    (shop.road ? formatLocalizedAddress(shop.road, locale) : null) ??
    (locale === 'en' ? 'Road TBD' : '路名待確認');

  return (
    <details
      open={expanded}
      className="rounded-xl border border-line-subtle bg-elevated p-3 text-sm"
    >
      <summary className="cursor-pointer font-semibold text-ink">
        {shop.name}
        <span className="mt-1 block pl-4 text-xs font-normal text-ink-secondary">
          {roadLabel}
          {shop.label && ' · ' + shop.label}
          {shop.meal && ' · $' + shop.meal.join('–')}
          {shop.note && (locale === 'en' ? ' · Check on-site' : ' · 請先確認')}
        </span>
      </summary>
      <div className="mt-3 space-y-2 leading-relaxed text-ink-secondary">
        {shop.note && <p className="font-medium text-ink">{shop.note}</p>}
        {shop.hours && <p>{formatLocalizedHoursSummary(shop.hours, locale)}</p>}
        {shop.dishes && <p>{shop.dishes}</p>}
        <div className="flex flex-wrap gap-x-4 font-medium">
          <a
            href={
              'https://www.google.com/maps/search/?api=1&query=' +
              search +
              '&query_place_id=' +
              encodeURIComponent(shop.placeId)
            }
            target="_blank"
            rel="noopener noreferrer"
            className="py-2 underline"
          >
            {locale === 'en' ? 'Locate on Google Maps ↗' : '在 Google Maps 定位 ↗'}
          </a>
          {shop.phone && (
            <a href={'tel:' + shop.phone.replace(/-/g, '')} className="py-2 underline">
              {shop.phone}
            </a>
          )}
          {shop.link && (
            <a
              href={shop.link}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2 underline"
            >
              {locale === 'en' ? 'Online Menu ↗' : '線上菜單 ↗'}
            </a>
          )}
        </div>
        {shop.photos.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            {shop.photos.map((p) => (
              <button key={p.id} onClick={() => setPhoto(p)} className="text-left text-xs">
                <img
                  loading="lazy"
                  src={p.url.replace('.webp', '-thumb.webp')}
                  alt={p.alt}
                  className="mb-1 aspect-[4/3] w-full rounded-lg bg-subtle object-contain"
                />
                {locale === 'en' ? 'Zoom menu' : '放大菜單'} · {p.source}
              </button>
            ))}
          </div>
        )}
        <p className="text-xs">
          {shop.source} · {shop.reviewed} ·{' '}
          {locale === 'en' ? 'Items & prices subject to store' : '供應與價格以現場為準'}
        </p>
      </div>
      <MenuPhotoLightbox photo={photo} gallery={shop.photos} onClose={() => setPhoto(null)} />
    </details>
  );
}

export function StreetListings({ shops, query }: { shops: StreetEntry[]; query: string }) {
  const msg = useMessages();
  return (
    <details
      key={query}
      open={!!query.trim()}
      data-testid="street-listings"
      className="rounded-xl border border-line-subtle bg-subtle p-3"
    >
      <summary className="cursor-pointer text-sm font-semibold text-ink">
        {msg.list.streetHeading(shops.length)}
      </summary>
      <p className="my-3 text-xs leading-relaxed text-ink-secondary">{msg.list.streetDesc}</p>
      <div className="grid items-start gap-2">
        {shops.map((shop) => (
          <StreetCard key={shop.name} shop={shop} expanded={shops.length === 1} />
        ))}
      </div>
    </details>
  );
}
