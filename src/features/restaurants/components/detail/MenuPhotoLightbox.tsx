import { useEffect, useState } from 'react';
import { X, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import type { RestaurantPhoto } from '../../data/schema';

interface MenuPhotoLightboxProps {
  photo: RestaurantPhoto | null;
  onClose: () => void;
}

/**
 * Accessible zoomable modal for inspecting menu photos and restaurant photos clearly on mobile & desktop.
 */
export function MenuPhotoLightbox({ photo, onClose }: MenuPhotoLightboxProps) {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    setZoomed(false);
  }, [photo?.id]);

  useEffect(() => {
    if (!photo) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [photo, onClose]);

  if (!photo) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={photo.alt}
      data-testid="photo-lightbox"
      className="fixed inset-0 z-50 flex flex-col bg-black/85 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="pt-safe flex shrink-0 items-center justify-between gap-2 px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{photo.alt}</p>
          <p className="truncate text-[11px] text-white/70">
            來源：{photo.source}
            {photo.capturedAt ? `・拍攝於 ${photo.capturedAt}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="secondary"
            size="icon"
            onClick={() => setZoomed((prev) => !prev)}
            aria-label={zoomed ? '恢復原比例' : '放大檢視圖片'}
            data-testid="lightbox-zoom-toggle"
            className="h-9 w-9 rounded-full border-white/20 bg-white/15 text-white hover:bg-white/25"
          >
            {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
          </Button>
          <Button
            variant="secondary"
            size="icon"
            onClick={onClose}
            aria-label="關閉圖片檢視"
            data-testid="lightbox-close"
            className="h-9 w-9 rounded-full border-white/20 bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div
        className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={photo.url}
          alt={photo.alt}
          data-zoomed={zoomed ? 'true' : 'false'}
          onClick={() => setZoomed((prev) => !prev)}
          className={
            zoomed
              ? 'max-h-none w-[165%] max-w-[1400px] cursor-zoom-out rounded-lg transition-all'
              : 'max-h-[82vh] max-w-full cursor-zoom-in rounded-lg object-contain transition-all'
          }
        />
      </div>
    </div>
  );
}
