import { z } from 'zod';

/**
 * Controlled tag dictionaries for CCU Eats.
 * Every tag has a stable English ID (used in JSON/filtering) and a Traditional Chinese display label.
 * Subjective or AI-fabricated review claims are strictly excluded.
 */

export const CUISINE_TAG_DICTIONARY = {
  rice: '飯食／便當',
  noodles: '麵食',
  stir_fry: '熱炒／合菜',
  breakfast: '早午餐／早餐',
  hotpot: '鍋物',
  fried_food: '炸物／鹹酥雞',
  exotic: '異國料理',
  beverages: '手搖飲／飲品',
  dessert: '甜點／點心',
  cafe: '咖啡廳',
  taiwanese_snacks: '台式小吃／餃類',
  healthy: '健康餐盒／輕食',
} as const;

export type CuisineTagId = keyof typeof CUISINE_TAG_DICTIONARY;
export const CUISINE_TAG_IDS = Object.keys(CUISINE_TAG_DICTIONARY) as [
  CuisineTagId,
  ...CuisineTagId[],
];
export const CuisineTagIdSchema = z.enum(CUISINE_TAG_IDS);

export const FLAVOR_TAG_DICTIONARY = {
  spicy: '微辣／辣味選項',
  light: '清爽取向',
  savory: '鹹香重口',
  sweet: '甜食取向',
  warm_soup: '湯品暖胃',
  vegetarian_friendly: '提供蔬食選項',
} as const;

export type FlavorTagId = keyof typeof FLAVOR_TAG_DICTIONARY;
export const FLAVOR_TAG_IDS = Object.keys(FLAVOR_TAG_DICTIONARY) as [FlavorTagId, ...FlavorTagId[]];
export const FlavorTagIdSchema = z.enum(FLAVOR_TAG_IDS);

export const DINING_OCCASION_DICTIONARY = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
  late_night: '宵夜',
  afternoon_tea: '下午茶',
  off_peak: '非正餐時段',
  group_dining: '多人聚餐',
  solo_friendly: '單人用餐',
  quick_bite: '快速用餐',
} as const;

export type DiningOccasionId = keyof typeof DINING_OCCASION_DICTIONARY;
export const DINING_OCCASION_IDS = Object.keys(DINING_OCCASION_DICTIONARY) as [
  DiningOccasionId,
  ...DiningOccasionId[],
];
export const DiningOccasionIdSchema = z.enum(DINING_OCCASION_IDS);

export function getCuisineLabel(id: string): string {
  return (CUISINE_TAG_DICTIONARY as Record<string, string>)[id] ?? id;
}

export function getFlavorLabel(id: string): string {
  return (FLAVOR_TAG_DICTIONARY as Record<string, string>)[id] ?? id;
}

export function getOccasionLabel(id: string): string {
  return (DINING_OCCASION_DICTIONARY as Record<string, string>)[id] ?? id;
}
