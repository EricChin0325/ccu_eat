import { useState } from 'react';
import type { RestaurantPhoto } from '../data/schema';
import type { StreetEntry } from '../domain/streetDirectory';
import { MenuPhotoLightbox } from './detail/MenuPhotoLightbox';
function StreetCard({ shop, expanded }: { shop: StreetEntry; expanded: boolean }) {
  const [photo, setPhoto] = useState<RestaurantPhoto | null>(null);
  const search = encodeURIComponent(
    ['嘉義縣民雄鄉', shop.road.includes('或') ? '' : shop.road, shop.name].join(' '),
  );
  return (
    <details
      open={expanded}
      className="rounded-xl border border-line-subtle bg-elevated p-3 text-sm"
    >
      <summary className="cursor-pointer font-semibold text-ink">
        {shop.name}
        <span className="mt-1 block pl-4 text-xs font-normal text-ink-secondary">
          {shop.road || '路名待確認'}
          {shop.label && ' · ' + shop.label}
          {shop.meal && ' · $' + shop.meal.join('–')}
          {shop.note && ' · 請先確認'}
        </span>
      </summary>
      <div className="mt-3 space-y-2 leading-relaxed text-ink-secondary">
        {shop.note && <p className="font-medium text-ink">{shop.note}</p>}
        {shop.hours && <p>{shop.hours}</p>}
        {shop.dishes && <p>{shop.dishes}</p>}
        <div className="flex flex-wrap gap-x-4 font-medium">
          <a
            href={'https://www.google.com/maps/search/?api=1&query=' + search}
            target="_blank"
            rel="noopener noreferrer"
            className="py-2 underline"
          >
            在 Google Maps 查詢 ↗
          </a>
          {shop.link && (
            <a
              href={shop.link}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2 underline"
            >
              線上菜單 ↗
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
                放大菜單 · {p.source}
              </button>
            ))}
          </div>
        )}
        <p className="text-xs">
          {shop.source} · {shop.reviewed} · 供應與價格以現場為準
        </p>
      </div>
      <MenuPhotoLightbox photo={photo} gallery={shop.photos} onClose={() => setPhoto(null)} />
    </details>
  );
}

export function StreetListings({ shops, query }: { shops: StreetEntry[]; query: string }) {
  return (
    <details
      key={query}
      open={!!query.trim()}
      data-testid="street-listings"
      className="rounded-xl border border-line-subtle bg-subtle p-3"
    >
      <summary className="cursor-pointer text-sm font-semibold text-ink">
        更多周邊店家（{shops.length}） · 尚未定位
      </summary>
      <p className="my-3 text-xs leading-relaxed text-ink-secondary">
        未計入地圖數量與交通估算。點開店名查看菜單或查詢位置，出發前請確認是否營業。
      </p>
      <div className="grid items-start gap-2">
        {shops.map((shop) => (
          <StreetCard key={shop.name} shop={shop} expanded={shops.length === 1} />
        ))}
      </div>
    </details>
  );
}
