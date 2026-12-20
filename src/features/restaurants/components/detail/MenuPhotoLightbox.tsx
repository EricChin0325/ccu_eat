import { menuPhotoDate } from './menuPhotoDate';
import { useState } from 'react';
import Lightbox from 'yet-another-react-lightbox';
import Zoom from 'yet-another-react-lightbox/plugins/zoom';
import 'yet-another-react-lightbox/styles.css';
import type { RestaurantPhoto } from '../../data/schema';

interface Props {
  photo: RestaurantPhoto | null;
  gallery: readonly RestaurantPhoto[];
  onClose: () => void;
}
export function MenuPhotoLightbox({ photo, gallery, onClose }: Props) {
  if (!photo || photo.licenseStatus === 'pending_review') return null;
  const slides = gallery.some((p) => p.id === photo.id)
    ? gallery.filter((p) => p.licenseStatus !== 'pending_review')
    : [photo];
  return (
    <Viewer
      key={photo.id}
      photos={slides}
      initial={slides.findIndex((p) => p.id === photo.id)}
      close={onClose}
    />
  );
}
function Viewer({
  photos,
  initial,
  close,
}: {
  photos: readonly RestaurantPhoto[];
  initial: number;
  close: () => void;
}) {
  const [index, setIndex] = useState(initial);
  const current = photos[index]!;
  return (
    <Lightbox
      open
      close={close}
      index={index}
      plugins={[Zoom]}
      zoom={{ scrollToZoom: true, maxZoomPixelRatio: 4 }}
      on={{ view: ({ index }) => setIndex(index) }}
      controller={{ aria: true, closeOnBackdropClick: true }}
      carousel={{ finite: true, preload: 1, imageFit: 'contain', padding: '5%' }}
      slides={photos.map((p) => ({ src: p.url, alt: p.alt }))}
      labels={{
        Close: '關閉圖片檢視',
        Next: '下一張',
        Previous: '上一張',
        'Zoom in': '放大檢視圖片',
        'Zoom out': '縮小檢視圖片',
        Lightbox: '圖片檢視',
      }}
      render={{
        controls: () => (
          <div
            data-testid="photo-lightbox"
            aria-live="polite"
            className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit max-w-[95%] rounded-xl bg-black/75 px-3 py-2 text-center text-xs text-white"
          >
            {index + 1} / {photos.length} · {menuPhotoDate(current)}
          </div>
        ),
        ...(photos.length === 1 ? { buttonNext: () => null, buttonPrev: () => null } : {}),
      }}
    />
  );
}
