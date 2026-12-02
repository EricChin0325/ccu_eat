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

export type ControlledTagCategory = 'cuisine' | 'flavor' | 'occasion';

export interface TagDictionaryMetadataEntry {
  category: ControlledTagCategory;
  tagId: string;
  label: string;
  definition: string;
  synonyms: readonly string[];
  assignmentCriteria: string;
  assignmentMode: 'manual' | 'semi_auto';
  status: 'active';
}

/**
 * Rich controlled tag metadata used by data governance, Excel export (`06_標籤字典`),
 * and Excel import guardrails (synonym / duplicate detection).
 */
export const TAG_DICTIONARY_METADATA: readonly TagDictionaryMetadataEntry[] = [
  // Cuisine (12)
  {
    category: 'cuisine',
    tagId: 'rice',
    label: CUISINE_TAG_DICTIONARY.rice,
    definition: '以白飯、便當、蓋飯、丼飯、炒飯或燉飯為核心主食之店家',
    synonyms: ['便當', '飯類', '丼飯', '蓋飯', '炒飯', '簡餐飯食'],
    assignmentCriteria: '菜單主餐包含至少一項核心米飯餐點',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'noodles',
    label: CUISINE_TAG_DICTIONARY.noodles,
    definition: '以牛肉麵、乾麵、湯麵、鍋燒麵、義大利麵或拉麵為主要品項之店家',
    synonyms: ['麵類', '牛肉麵', '拉麵', '義大利麵', '鍋燒麵', '麵館'],
    assignmentCriteria: '菜單以麵類為主打或占主餐主要比例',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'stir_fry',
    label: CUISINE_TAG_DICTIONARY.stir_fry,
    definition: '提供現炒熱炒菜色、合菜或多人共享桌菜之餐館',
    synonyms: ['熱炒', '快炒', '合菜', '台菜'],
    assignmentCriteria: '提供多道現炒單點菜色或桌菜',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'breakfast',
    label: CUISINE_TAG_DICTIONARY.breakfast,
    definition: '主打蛋餅、吐司、漢堡、拼盤等早餐或早午餐之店家',
    synonyms: ['早餐店', '早午餐', '蛋餅', '吐司漢堡', 'brunch'],
    assignmentCriteria: '主要營業時段涵蓋早晨且菜單為早餐／早午餐品項',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'hotpot',
    label: CUISINE_TAG_DICTIONARY.hotpot,
    definition: '主打個人小火鍋、臭臭鍋、麻辣鍋或涮涮鍋之店家',
    synonyms: ['火鍋', '小火鍋', '臭臭鍋', '鍋物料理'],
    assignmentCriteria: '主餐為個人鍋或共鍋火鍋料理',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'fried_food',
    label: CUISINE_TAG_DICTIONARY.fried_food,
    definition: '主打鹹酥雞、雞排、炸物點心或韓式炸雞之攤位／店家',
    synonyms: ['鹹酥雞', '鹽酥雞', '雞排', '炸物', '炸雞'],
    assignmentCriteria: '以油炸單品或炸物拼盤為主要販售內容',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'exotic',
    label: CUISINE_TAG_DICTIONARY.exotic,
    definition: '主打義式、墨式、泰式、韓式、日式、港式等非傳統台式風味之餐館',
    synonyms: ['異國', '義式', '泰式', '韓式', '墨西哥料理', '港式'],
    assignmentCriteria: '菜單明確以特定異國料理為主軸',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'beverages',
    label: CUISINE_TAG_DICTIONARY.beverages,
    definition: '主打現萃茶、手搖飲料、果汁或特調飲品之飲料店',
    synonyms: ['手搖飲', '飲料店', '茶飲', '果汁', '珍奶'],
    assignmentCriteria: '以各式冷熱飲品為核心商品',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'dessert',
    label: CUISINE_TAG_DICTIONARY.dessert,
    definition: '主打蛋糕、塔派、蜜糖吐司、豆花或甜湯冰品之甜點店家',
    synonyms: ['甜點', '蛋糕', '冰品', '甜湯', '點心'],
    assignmentCriteria: '甜點為店家主要賣點或專屬類別',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'cafe',
    label: CUISINE_TAG_DICTIONARY.cafe,
    definition: '主打現煮咖啡、輕食並提供內用休憩或讀書空間之咖啡館',
    synonyms: ['咖啡店', '咖啡館', 'coffee'],
    assignmentCriteria: '以咖啡飲品為主並具咖啡廳空間型態',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'taiwanese_snacks',
    label: CUISINE_TAG_DICTIONARY.taiwanese_snacks,
    definition: '鍋貼、水餃、滷味、湯包、麵線等台式經典小吃店家',
    synonyms: ['鍋貼', '水餃', '滷味', '湯包', '台式小吃'],
    assignmentCriteria: '以台式小吃、餃類或平價攤販料理為主',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'cuisine',
    tagId: 'healthy',
    label: CUISINE_TAG_DICTIONARY.healthy,
    definition: '主打沙拉盒、高蛋白健身餐盒、舒肥或原型食物輕食之店家',
    synonyms: ['健康餐', '健身餐', '沙拉', '輕食', '水煮餐'],
    assignmentCriteria: '菜單明確標榜低油、沙拉、健身或原型食材餐盒',
    assignmentMode: 'manual',
    status: 'active',
  },

  // Flavor (6)
  {
    category: 'flavor',
    tagId: 'spicy',
    label: FLAVOR_TAG_DICTIONARY.spicy,
    definition: '提供泡菜、紅油、麻辣、辣椒調味等辣味主餐或品項',
    synonyms: ['辣', '麻辣', '辣味', '微辣'],
    assignmentCriteria: '菜單確認含有辣味主打或固定辣味選項',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'flavor',
    tagId: 'light',
    label: FLAVOR_TAG_DICTIONARY.light,
    definition: '以沙拉、清湯、原型食材或少油烹調為主之清爽取向餐點',
    synonyms: ['清爽', '清淡', '少油'],
    assignmentCriteria: '餐點型態明確偏向清爽無負擔（非主觀猜測）',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'flavor',
    tagId: 'savory',
    label: FLAVOR_TAG_DICTIONARY.savory,
    definition: '以蒜香、椒鹽、紅燒、沙茶或濃郁醬香為主之鹹香風味',
    synonyms: ['鹹香', '重口味', '椒鹽', '紅燒'],
    assignmentCriteria: '料理手法明確為炸物椒鹽、紅燒滷汁或重醬調味',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'flavor',
    tagId: 'sweet',
    label: FLAVOR_TAG_DICTIONARY.sweet,
    definition: '以甜點、蜜糖吐司、奶酥厚片或甜飲為主之甜食取向',
    synonyms: ['甜食', '甜品', '甜點口味'],
    assignmentCriteria: '菜單具備明確甜點品項或甜味主打',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'flavor',
    tagId: 'warm_soup',
    label: FLAVOR_TAG_DICTIONARY.warm_soup,
    definition: '提供火鍋湯底、牛肉湯麵、酸辣湯或鍋燒湯麵等熱湯主食',
    synonyms: ['熱湯', '湯麵', '暖胃'],
    assignmentCriteria: '主餐以熱湯或鍋物為核心型態',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'flavor',
    tagId: 'vegetarian_friendly',
    label: FLAVOR_TAG_DICTIONARY.vegetarian_friendly,
    definition: '菜單明確提供蔬食、植物肉或蛋奶素可食主餐選項',
    synonyms: ['素食友善', '蔬食', '素食', '蛋奶素'],
    assignmentCriteria: '須有公開菜單證實含素食／蔬食品項，禁止猜測',
    assignmentMode: 'manual',
    status: 'active',
  },

  // Occasion (9)
  {
    category: 'occasion',
    tagId: 'breakfast',
    label: DINING_OCCASION_DICTIONARY.breakfast,
    definition: '早上 06:00–10:30 營業且提供早餐品項',
    synonyms: ['吃早餐', '早點'],
    assignmentCriteria: '營業時間涵蓋早晨且販售早餐餐點',
    assignmentMode: 'semi_auto',
    status: 'active',
  },
  {
    category: 'occasion',
    tagId: 'lunch',
    label: DINING_OCCASION_DICTIONARY.lunch,
    definition: '中午 11:00–14:00 營業並供應正餐',
    synonyms: ['午餐', '中餐'],
    assignmentCriteria: '營業時間涵蓋午餐時段並供應主食',
    assignmentMode: 'semi_auto',
    status: 'active',
  },
  {
    category: 'occasion',
    tagId: 'dinner',
    label: DINING_OCCASION_DICTIONARY.dinner,
    definition: '傍晚 17:00–20:30 營業並供應正餐',
    synonyms: ['晚餐'],
    assignmentCriteria: '營業時間涵蓋晚餐時段並供應主食',
    assignmentMode: 'semi_auto',
    status: 'active',
  },
  {
    category: 'occasion',
    tagId: 'late_night',
    label: DINING_OCCASION_DICTIONARY.late_night,
    definition: '營業至晚間 22:00 之後（含跨午夜）之宵夜去處',
    synonyms: ['宵夜', '深夜美食', '夜宵'],
    assignmentCriteria: '營業打烊時間晚於 22:00（需與 servesLateNight 一致）',
    assignmentMode: 'semi_auto',
    status: 'active',
  },
  {
    category: 'occasion',
    tagId: 'afternoon_tea',
    label: DINING_OCCASION_DICTIONARY.afternoon_tea,
    definition: '下午 14:00–17:00 營業且提供飲品、咖啡或甜點點心',
    synonyms: ['下午茶', '午茶'],
    assignmentCriteria: '下午時段有營業且販售飲品或輕食甜點',
    assignmentMode: 'semi_auto',
    status: 'active',
  },
  {
    category: 'occasion',
    tagId: 'off_peak',
    label: DINING_OCCASION_DICTIONARY.off_peak,
    definition: '下午空堂 14:00–17:00 仍不中休、可吃正餐或輕食',
    synonyms: ['空堂可吃', '下午有開', '不中休'],
    assignmentCriteria: '營業時間涵蓋 14:00–17:00 無午休間斷',
    assignmentMode: 'semi_auto',
    status: 'active',
  },
  {
    category: 'occasion',
    tagId: 'group_dining',
    label: DINING_OCCASION_DICTIONARY.group_dining,
    definition: '具備較寬敞內用座位、適合 4 人以上同學聚餐',
    synonyms: ['聚餐', '多人聚會', '團體聚餐'],
    assignmentCriteria: '須與 groupDining.status === suitable 一致並有佐證',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'occasion',
    tagId: 'solo_friendly',
    label: DINING_OCCASION_DICTIONARY.solo_friendly,
    definition: '供應個人份餐點或單人座位，一個人用餐自在無壓力',
    synonyms: ['獨食', '一個人吃', '單人友善'],
    assignmentCriteria: '提供單人主餐且無多人低消限制',
    assignmentMode: 'manual',
    status: 'active',
  },
  {
    category: 'occasion',
    tagId: 'quick_bite',
    label: DINING_OCCASION_DICTIONARY.quick_bite,
    definition: '出餐快速、方便外帶或課間快速解決一餐',
    synonyms: ['外帶快餐', '快速解決', '課間快吃'],
    assignmentCriteria: '點餐取餐快速或主打外帶／平價簡餐',
    assignmentMode: 'manual',
    status: 'active',
  },
] as const;

/**
 * Dynamic or geographic attributes that MUST NOT be added as static tags in `06_標籤字典`,
 * because they are calculated at runtime from pricing, openingHours, or zone geometry.
 */
export const DYNAMIC_NON_TAG_KEYWORDS: readonly string[] = [
  '百元內',
  '百元以下',
  '銅板價',
  '平價',
  '高價',
  '營業中',
  '現在有開',
  '今天有開',
  '公休',
  '休息中',
  '大吃',
  '中吃',
  '小吃',
  '校內',
  '延伸校園生活圈',
  '近校門',
  '距離近',
];

export function getCuisineLabel(id: string): string {
  return (CUISINE_TAG_DICTIONARY as Record<string, string>)[id] ?? id;
}

export function getFlavorLabel(id: string): string {
  return (FLAVOR_TAG_DICTIONARY as Record<string, string>)[id] ?? id;
}

export function getOccasionLabel(id: string): string {
  return (DINING_OCCASION_DICTIONARY as Record<string, string>)[id] ?? id;
}

export function isValidControlledTag(category: ControlledTagCategory, tagId: string): boolean {
  if (category === 'cuisine') return tagId in CUISINE_TAG_DICTIONARY;
  if (category === 'flavor') return tagId in FLAVOR_TAG_DICTIONARY;
  return tagId in DINING_OCCASION_DICTIONARY;
}
