import type { ResolvedLocale } from '@/shared/i18n/types';
import type { RestaurantPhoto } from '../../data/schema';

export function menuPhotoDate(photo: RestaurantPhoto, locale: ResolvedLocale = 'zh-TW'): string {
  // Earlier imports stored the menu month inline with the source attribution.
  return (
    photo.capturedAt ||
    photo.source?.match(/\b\d{4}-\d{2}(?:-\d{2})?\b/)?.[0] ||
    (locale === 'en' ? 'Recent' : '近兩年')
  );
}
