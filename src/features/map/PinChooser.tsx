import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import type { Restaurant } from '../restaurants/data/schema';
import {
  formatRestaurantPrice,
  getRestaurantDisplayName,
} from '../restaurants/data/restaurantRepository';

export function PinChooser({
  shops,
  close,
  select,
}: {
  shops: Restaurant[];
  close: () => void;
  select: (id: string) => void;
}) {
  const locale = useLocale();
  const msg = useMessages();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={locale === 'en' ? 'Nearby restaurants' : '附近餐廳'}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="m-auto w-[min(92vw,24rem)] rounded-2xl bg-elevated text-ink shadow-xl backdrop:bg-black/45"
    >
      <div className="flex max-h-[70dvh] flex-col">
        <header className="flex items-center justify-between border-b border-line-subtle px-4 py-2">
          <h2 className="font-bold">
            {locale === 'en'
              ? msg.map.pinChooserTitle(shops.length)
              : `附近 ${shops.length} 家餐廳`}
          </h2>
          <button
            className="grid size-11 place-items-center rounded-full hover:bg-subtle"
            onClick={close}
            aria-label={msg.map.pinChooserCloseAria}
          >
            <X size={20} />
          </button>
        </header>
        <div className="overflow-y-auto overscroll-contain">
          {shops.map((shop) => (
            <button
              key={shop.id}
              onClick={() => select(shop.id)}
              className="flex min-h-14 w-full items-center justify-between gap-3 border-b border-line-subtle px-4 py-3 text-left hover:bg-subtle"
            >
              <span className="text-sm font-semibold">
                {getRestaurantDisplayName(shop, locale)}
              </span>
              <span className="shrink-0 text-xs text-ink-secondary">
                {formatRestaurantPrice(shop, '', locale)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </dialog>
  );
}
