import {
  CORE_NON_CUISINE_TAGS,
  type TagDictionaryMetadataEntry,
} from '@/features/restaurants/data/tagDictionary';
import { getLocalizedCoreTagLabel } from '@/shared/i18n/restaurantLocale';
import type { ResolvedLocale } from '@/shared/i18n/types';

/**
 * Frontend-only UI grouping for the 9 official core non-cuisine tags (Task 003 Revision).
 * Strictly preserves all 9 active tag IDs, controlled dictionary definitions, and AND filter semantics
 * without modifying `tagDictionary.ts` or any restaurant data files.
 */
export const FREE_REFILL_TAG_KEYS = [
  'feature:free_rice_refill',
  'feature:free_noodle_refill',
  'feature:free_soup_refill',
  'feature:free_drink',
] as const;

export const OTHER_FEATURE_TAG_KEYS = [
  'feature:large_portion',
  'flavor:vegetarian_friendly',
  'occasion:off_peak',
  'occasion:late_night',
  'occasion:group_dining',
] as const;

const CORE_TAG_BY_KEY = new Map<string, TagDictionaryMetadataEntry>(
  CORE_NON_CUISINE_TAGS.map((tag) => [`${tag.category}:${tag.tagId}`, tag]),
);

function resolveGroupEntries(keys: readonly string[]): readonly TagDictionaryMetadataEntry[] {
  return keys
    .map((key) => CORE_TAG_BY_KEY.get(key))
    .filter((entry): entry is TagDictionaryMetadataEntry => Boolean(entry));
}

export const FREE_REFILL_TAGS: readonly TagDictionaryMetadataEntry[] =
  resolveGroupEntries(FREE_REFILL_TAG_KEYS);

export const OTHER_FEATURE_TAGS: readonly TagDictionaryMetadataEntry[] =
  resolveGroupEntries(OTHER_FEATURE_TAG_KEYS);

export function getCoreTagDisplayLabel(
  tag: TagDictionaryMetadataEntry,
  locale: ResolvedLocale = 'zh-TW',
): string {
  if (locale === 'en') {
    return getLocalizedCoreTagLabel(tag.category, tag.tagId, tag.label, 'en');
  }
  if (tag.category === 'occasion' && tag.tagId === 'group_dining') {
    return '適合多人聚餐';
  }
  return tag.label;
}
