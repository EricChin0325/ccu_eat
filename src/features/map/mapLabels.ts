import type { Restaurant } from '@/features/restaurants/data/schema';
import { getPublicMealRange } from '@/features/restaurants/domain/pricePolicy';
import { RESTAURANT_EN_META } from '@/shared/i18n/restaurantLocale';
import type { ResolvedLocale } from '@/shared/i18n/types';

/**
 * Curated map-only concise labels for CCU Eats restaurants.
 * Keeps map labels crisp and scannable while leaving `data/restaurants.json`,
 * DetailPage official names, search tokens, and Excel maintenance untouched.
 */
const MAP_LABEL_BY_ID: Readonly<Record<string, { primary: string; compact?: string }>> = {
  'ccu-dachi-luchu': { primary: '鹿初早午餐', compact: '鹿初' },
  'ccu-dachi-haowei': { primary: '豪緯麵食館', compact: '豪緯麵館' },
  'ccu-zhongchi-abao': { primary: '阿寶早午餐', compact: '阿寶' },
  'ccu-zhongchi-8guo': { primary: '8鍋臭臭鍋', compact: '8鍋' },
  'ccu-xiaochi-caige': { primary: '財哥鹹酥雞', compact: '財哥' },
  'ccu-xiaochi-123breakfast': { primary: '123早餐屋', compact: '123早餐' },
  'ccu-xiaochi-maixiangbao': { primary: '麥香堡' },
  'ccu-campus-louisa': { primary: '路易莎' },
  'ccu-ext-dasixi': { primary: '大四喜牛肉麵', compact: '大四喜' },
  'ccu-dachi-banyan': { primary: '榕樹下肉羹', compact: '榕樹下' },
  'ccu-xiaochi-baitian': { primary: '百田早午餐', compact: '百田' },
  'ccu-dachi-a-steak': { primary: 'a咖牛排' },
  'ccu-dachi-shennong': { primary: '神農美食坊', compact: '神農美食' },
  'ccu-dachi-pinwei': { primary: '品味香快炒', compact: '品味香' },
  'ccu-dachi-igabi': { primary: 'i嘎嗶' },
  'ccu-xiaochi-haoji-small': { primary: '豪記魯味' },
  'ccu-dachi-don': { primary: '丼飽處' },
  'ccu-dachi-med': { primary: '地中海美食', compact: '地中海' },
  'ccu-dachi-master': { primary: '傻師傅湯包', compact: '傻師傅' },
  'ccu-dachi-simple-fit': { primary: 'Simple Fit' },
  'ccu-dachi-six': { primary: '六妹的店' },
  'ccu-dachi-guozhen': { primary: '果真果汁', compact: '果真' },
  'ccu-dachi-inkhall': { primary: '隱客廳' },
  'ccu-extended_area-jin21': { primary: '21金小火鍋', compact: '21金' },
  'ccu-dachi-sufood': { primary: '蔬芙' },
  'ccu-dachi-zaosan': { primary: '早叄早午餐', compact: '早叄' },
  'ccu-dachi-saltchicken': { primary: '中正鹹水雞', compact: '鹹水雞' },
  'ccu-dachi-hongthai': { primary: '洪媽媽泰式', compact: '洪媽媽' },
  'ccu-dachi-camellia': { primary: '白色山茶' },
  'ccu-dachi-haoji-large': { primary: '豪記滷味' },
  'ccu-dachi-lanjie': { primary: '蘭姐水餃' },
  'ccu-dachi-qilixiang': { primary: '七里香' },
  'ccu-extended_area-aji': { primary: '阿基鍋燒麵', compact: '阿基鍋燒' },
  'ccu-dachi-chillbowl': { primary: '笑杯' },
  'ccu-extended_area-haole': { primary: '早餐好樂' },
  'ccu-dachi-amina': { primary: 'Amina’s Kitchen', compact: 'Amina’s' },
  'ccu-dachi-haoweixuan': { primary: '好味軒' },
  'ccu-dachi-fuchengwu': { primary: '富成屋拉麵', compact: '富成屋' },
};

/**
 * Deterministic fallback sanitizer for future restaurants not explicitly listed above:
 * strips parenthetical branch / bilingual suffixes and redundant trailing descriptors.
 */
export function sanitizeMapRestaurantName(rawName: string): string {
  const withoutParens = rawName
    .trim()
    .replace(/\s*[（(][^）)]*[）)]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // If a bilingual label mixes CJK + trailing Latin subtitle (e.g. "白色山茶 Coffee & Tea"), keep the CJK core.
  const cjkWithTrailingLatin = withoutParens.match(
    /^([\u4e00-\u9fff0-9・．]+)\s+[A-Za-z][A-Za-z0-9\s&'’.+-]*$/,
  );
  if (cjkWithTrailingLatin?.[1] && Array.from(cjkWithTrailingLatin[1]).length >= 2) {
    return cjkWithTrailingLatin[1];
  }

  return withoutParens || rawName.trim();
}

export function getMapRestaurantNames(
  restaurant: Pick<Restaurant, 'id' | 'name' | 'displayName'>,
  locale: ResolvedLocale = 'zh-TW',
): { primary: string; compact: string } {
  if (locale === 'en') {
    const enMeta = RESTAURANT_EN_META[restaurant.id];
    if (enMeta) {
      return {
        primary: enMeta.mapPrimary,
        compact: enMeta.mapCompact ?? enMeta.mapPrimary,
      };
    }
  }
  const curated = MAP_LABEL_BY_ID[restaurant.id];
  if (curated) {
    return {
      primary: curated.primary,
      compact: curated.compact ?? curated.primary,
    };
  }
  const base = restaurant.displayName?.trim() || restaurant.name.trim();
  const cleaned = sanitizeMapRestaurantName(base);
  return {
    primary: cleaned,
    compact: cleaned,
  };
}

/**
 * Formats a compact, uniform price string strictly for map labels (e.g. "$45–$70").
 * Omits "單杯"/"甜點" prefixes on the map to keep two-line map labels balanced and scannable;
 * List, QuickPreview, and DetailPage continue to use `formatRestaurantPrice`.
 */
export function formatMapPriceLabel(
  restaurant: Pick<Restaurant, 'pricing' | 'typicalMealPrice'> & { isMockData?: boolean },
): string {
  const range = getPublicMealRange(restaurant);
  if (!range) return '';
  if (range.min === range.max) return `$${range.min}`;
  return `$${range.min}–$${range.max}`;
}
