import { useEffect, useRef } from 'react';
import type { Restaurant } from '../restaurants/data/schema';
import { formatRestaurantPrice } from '../restaurants/data/restaurantRepository';
import { X, ZoomIn } from 'lucide-react';
export function PinChooser({
  shops,
  close,
  select,
  zoom,
}: {
  shops: Restaurant[];
  close: () => void;
  select: (id: string) => void;
  zoom?: (() => void) | undefined;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="附近餐廳"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="m-auto w-[min(92vw,24rem)] rounded-2xl bg-elevated text-ink shadow-xl backdrop:bg-black/45"
    >
      <div className="flex max-h-[70dvh] flex-col">
        <header className="flex items-center justify-between border-b border-line-subtle px-4 py-2">
          <h2 className="font-bold">附近 {shops.length} 家餐廳</h2>
          <button
            className="grid size-11 place-items-center rounded-full hover:bg-subtle"
            onClick={close}
            aria-label="關閉"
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
              <span className="text-sm font-semibold">{shop.displayName || shop.name}</span>
              <span className="shrink-0 text-xs text-ink-secondary">
                {formatRestaurantPrice(shop, '')}
              </span>
            </button>
          ))}
        </div>
        {zoom && (
          <button
            onClick={zoom}
            className="flex min-h-12 items-center justify-center gap-2 bg-brand-soft text-sm font-semibold text-brand"
          >
            <ZoomIn size={17} />
            放大這一區
          </button>
        )}
      </div>
    </dialog>
  );
}
