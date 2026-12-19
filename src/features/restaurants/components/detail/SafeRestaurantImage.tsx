import { useState } from 'react';
import { ImageOff } from 'lucide-react';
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
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <div
        role="img"
        aria-label={`${alt}（圖片載入失敗）`}
        data-testid="image-error-placeholder"
        className={cn(
          'flex w-full flex-col items-center justify-center gap-1.5 rounded-[var(--radius-md)] border border-line-subtle bg-subtle text-ink-muted',
          aspectClassName,
          className,
        )}
      >
        <ImageOff className="h-5 w-5" />
        <span className="text-xs">圖片暫時無法載入</span>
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
