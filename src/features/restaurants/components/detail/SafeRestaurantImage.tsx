import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { useMessages } from '@/shared/i18n/messages';
import { cn } from '@/shared/lib/cn';

interface SafeRestaurantImageProps {
  src: string;
  alt: string;
  className?: string;
  aspectClassName?: string;
}

/**
 * Lazy-loaded restaurant image with explicit aspect ratio (prevents CLS)
 * and a clean neutral placeholder when loading fails.
 */
export function SafeRestaurantImage({
  src,
  alt,
  className,
  aspectClassName = 'aspect-[16/10]',
}: SafeRestaurantImageProps) {
  const msg = useMessages();
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <div
        role="img"
        aria-label={`${alt} (${msg.detail.menuPhotoError})`}
        data-testid="image-error-placeholder"
        className={cn(
          'flex w-full flex-col items-center justify-center gap-1.5 rounded-[var(--radius-md)] border border-line-subtle bg-subtle text-ink-muted',
          aspectClassName,
          className,
        )}
      >
        <ImageOff className="h-5 w-5" />
        <span className="text-xs">{msg.detail.menuPhotoError}</span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'w-full overflow-hidden rounded-[var(--radius-md)] bg-subtle',
        aspectClassName,
        className,
      )}
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setHasError(true)}
        className="h-full w-full object-contain"
      />
    </div>
  );
}
