import { z } from 'zod';
import {
  CUISINE_SUBCATEGORY_DICTIONARY,
  OFFICIAL_CUISINE_SUBCATEGORIES,
  getCuisineSubcategoryLabel,
} from './cuisineTaxonomy.ts';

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

export const FEATURE_TAG_DICTIONARY = {
  large_portion: '份量大',
  free_rice_refill: '免費加飯',
  free_noodle_refill: '免費續麵',
  free_soup_refill: '免費續湯',
  free_drink: '提供免費飲料',
  open_during_vacations: '寒暑假營業',
} as const;

export type FeatureTagId = keyof typeof FEATURE_TAG_DICTIONARY;
export const FEATURE_TAG_IDS = Object.keys(FEATURE_TAG_DICTIONARY) as [
  FeatureTagId,
  ...FeatureTagId[],
];
export const FeatureTagIdSchema = z.enum(FEATURE_TAG_IDS);

export type ControlledTagCategory =
  'cuisine' | 'cuisine_subcategory' | 'flavor' | 'occasion' | 'feature';

export type TagPublicFacet =
  | 'cuisine'
  | 'cuisine_subcategory'
  | 'student_need'
  | 'dining_time'
  | 'special_need'
  | 'legacy_hidden'
  | 'derived_from_hours';

export type TagLifecycleStatus =
  'active_core' | 'active_approved_unassigned' | 'legacy_hidden' | 'legacy_derived';

export type TagSurveyStrategy =
  | 'ai_plus_human_confirm'
  | 'human_priority'
  | 'human_gradual'
  | 'derive_from_supply_hours'
  | 'human_periodic_vacation'
  | 'no_manual_survey_needed';

export interface TagDictionaryMetadataEntry {
  category: ControlledTagCategory;
  tagId: string;
  label: string;
  /** Parent taxonomy ID when part of hierarchical cuisine classification (e.g. `rice`, `noodles`, `cafe_dessert`). */
  parentId?: string | null;
  /** Existing official ID preserved for migration/compatibility (e.g. `cafe`, `dessert`). */
  existingIdMapping?: string | null;
  definition: string;
  synonyms: readonly string[];
  assignmentCriteria: string;
  assignmentMode: 'manual' | 'semi_auto';
  status: 'active';
  publicFacet: TagPublicFacet;
  lifecycleStatus: TagLifecycleStatus;
  surveyStrategy: TagSurveyStrategy;
  dispositionNote: string;
}

/**
 * Rich controlled tag metadata (46 official entries = 12 cuisine + 13 newly approved cuisine_subcategory
 * [with cafe & dessert reusing exact existing cuisine IDs under parent cafe_dessert] + 6 flavor + 9 occasion + 6 feature).
 * Existing historical tags & IDs are NEVER deleted.
 */
const BASE_TAG_DICTIONARY_METADATA: readonly TagDictionaryMetadataEntry[] = [
  // =========================================================================
  // A. 食物種類 — 12 existing official cuisine IDs (preserved for compatibility)
  // =========================================================================
  {
    category: 'cuisine',
    tagId: 'rice',
    label: CUISINE_TAG_DICTIONARY.rice,
    definition: '以白飯、便當、蓋飯、丼飯、炒飯或燉飯為核心主食之店家',
    synonyms: ['便當', '飯類', '丼飯', '蓋飯', '炒飯', '簡餐飯食'],
    assignmentCriteria: '菜單主餐包含至少一項核心米飯餐點',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote: '保留正式 ID；對應階層式料理提案大類「飯類」',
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
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote: '保留正式 ID；對應階層式料理提案大類「麵類」',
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
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote: '保留正式 ID；沿用涵蓋「快炒」，對應階層提案大類「熱炒／合菜」',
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
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote: '保留正式 ID；沿用涵蓋「早午餐」，對應階層提案大類「早餐／早午餐」',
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
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote: '保留正式 ID；對應階層提案大類「鍋物」',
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
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote: '保留正式 ID；對應階層提案大類「炸物」',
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
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote: '保留正式 ID；對應階層提案大類「異國料理」',
  },
  {
    category: 'cuisine',
    tagId: 'beverages',
    label: CUISINE_TAG_DICTIONARY.beverages,
    definition: '主打現萃茶、手搖飲料、果汁或特調飲品之飲料店',
    synonyms: ['手搖飲', '飲料店', '茶飲', '果汁', '珍奶', '飲料'],
    assignmentCriteria: '以各式冷熱飲品為核心商品',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote: '保留正式 ID；沿用涵蓋「手搖飲」，對應階層提案大類「飲料」',
  },
  {
    category: 'cuisine',
    tagId: 'dessert',
    label: CUISINE_TAG_DICTIONARY.dessert,
    parentId: 'cafe_dessert',
    existingIdMapping: 'dessert',
    definition: '主打蛋糕、塔派、蜜糖吐司、豆花或甜湯冰品之甜點店家',
    synonyms: ['甜點', '蛋糕', '冰品', '甜湯', '點心'],
    assignmentCriteria: '甜點為店家主要賣點或專屬類別',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote:
      '2026-12-02 PO 核准：嚴格沿用既有穩定 ID `dessert`，掛載於「咖啡與甜點 (`cafe_dessert`)」大類下作為細分類，不重複建立新代碼',
  },
  {
    category: 'cuisine',
    tagId: 'cafe',
    label: CUISINE_TAG_DICTIONARY.cafe,
    parentId: 'cafe_dessert',
    existingIdMapping: 'cafe',
    definition: '主打現煮咖啡、輕食並提供內用休憩空間之咖啡館',
    synonyms: ['咖啡店', '咖啡館', 'coffee'],
    assignmentCriteria: '以咖啡飲品為主並具咖啡廳空間型態',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote:
      '2026-12-02 PO 核准：嚴格沿用既有穩定 ID `cafe`，掛載於「咖啡與甜點 (`cafe_dessert`)」大類下作為細分類，不重複建立新代碼',
  },
  {
    category: 'cuisine',
    tagId: 'taiwanese_snacks',
    label: CUISINE_TAG_DICTIONARY.taiwanese_snacks,
    definition: '鍋貼、水餃、滷味、鹹水雞、湯包、麵線等台式經典小吃店家',
    synonyms: ['鍋貼', '水餃', '滷味', '鹹水雞', '湯包', '台式小吃'],
    assignmentCriteria: '以台式小吃、餃類或平價攤販料理為主',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote: '保留正式 ID；對應階層提案大類「台式小吃」',
  },
  {
    category: 'cuisine',
    tagId: 'healthy',
    label: CUISINE_TAG_DICTIONARY.healthy,
    definition: '主打沙拉盒、高蛋白健身餐盒、舒肥或原型食物輕食之店家',
    synonyms: ['健康餐', '健康餐盒', '健身餐', '沙拉', '輕食', '水煮餐'],
    assignmentCriteria: '菜單明確標榜低油、沙拉、健身或原型食材餐盒',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'cuisine',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'ai_plus_human_confirm',
    dispositionNote: '保留正式 ID；沿用涵蓋「健康餐盒」，對應階層提案大類「健康餐／輕食」',
  },

  // =========================================================================
  // Flavor (6 existing): 1 core public (`vegetarian_friendly`) + 5 legacy hidden
  // =========================================================================
  {
    category: 'flavor',
    tagId: 'spicy',
    label: FLAVOR_TAG_DICTIONARY.spicy,
    definition: '提供泡菜、紅油、麻辣、辣椒調味等辣味主餐或品項',
    synonyms: ['辣', '麻辣', '辣味', '微辣'],
    assignmentCriteria: '菜單確認含有辣味主打或固定辣味選項',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'legacy_hidden',
    lifecycleStatus: 'legacy_hidden',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote: '既有保留（隱藏）：保留既有 ID 與歷史資料，不列主篩選、不再要求逐家人工調查',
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
    publicFacet: 'legacy_hidden',
    lifecycleStatus: 'legacy_hidden',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote: '既有保留（隱藏）：保留既有 ID 與歷史資料，不列主篩選、不再要求逐家人工調查',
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
    publicFacet: 'legacy_hidden',
    lifecycleStatus: 'legacy_hidden',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote: '既有保留（隱藏）：保留既有 ID 與歷史資料，不列主篩選、不再要求逐家人工調查',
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
    publicFacet: 'legacy_hidden',
    lifecycleStatus: 'legacy_hidden',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote: '既有保留（隱藏）：保留既有 ID 與歷史資料，不列主篩選、不再要求逐家人工調查',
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
    publicFacet: 'legacy_hidden',
    lifecycleStatus: 'legacy_hidden',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote:
      '既有保留（隱藏）：保留既有 2 家關聯（8鍋、大四喜）與原 ID，不再要求逐家人工調查',
  },
  {
    category: 'flavor',
    tagId: 'vegetarian_friendly',
    label: FLAVOR_TAG_DICTIONARY.vegetarian_friendly,
    definition: '菜單明確提供蔬食、植物肉或素食可食主餐選項（暫不細分全素與蛋奶素）',
    synonyms: ['素食友善', '蔬食', '素食', '蛋奶素', '全素選項', '蛋奶素選項'],
    assignmentCriteria: '須有菜單或店家確認含蔬食／素食主餐品項；未確認不得保證無鍋具交叉接觸',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'student_need',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'human_priority',
    dispositionNote: '核心公開（B. 學生需求）：保留原穩定 ID，暫維持單一標籤不細分全素／蛋奶素',
  },

  // =========================================================================
  // Occasion (9 existing): 3 core (`off_peak`, `late_night`, `group_dining`) +
  // 4 derived from openingHours + 2 legacy hidden (`solo_friendly`, `quick_bite`)
  // =========================================================================
  {
    category: 'occasion',
    tagId: 'breakfast',
    label: DINING_OCCASION_DICTIONARY.breakfast,
    definition: '早上 06:00–10:30 營業且提供早餐品項',
    synonyms: ['吃早餐', '早點'],
    assignmentCriteria: '改由結構化 openingHours 與料理分類動態推導，保留既有歷史關聯',
    assignmentMode: 'semi_auto',
    status: 'active',
    publicFacet: 'derived_from_hours',
    lifecycleStatus: 'legacy_derived',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote: '改由營業時間與料理分類動態推導：保留既有 ID 與歷史資料，移出人工必查矩陣',
  },
  {
    category: 'occasion',
    tagId: 'lunch',
    label: DINING_OCCASION_DICTIONARY.lunch,
    definition: '中午 11:00–14:00 營業並供應正餐',
    synonyms: ['午餐', '中餐'],
    assignmentCriteria: '改由結構化 openingHours 動態推導，保留既有歷史關聯',
    assignmentMode: 'semi_auto',
    status: 'active',
    publicFacet: 'derived_from_hours',
    lifecycleStatus: 'legacy_derived',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote: '改由營業時間動態推導：保留既有 ID 與歷史資料，移出人工必查矩陣',
  },
  {
    category: 'occasion',
    tagId: 'dinner',
    label: DINING_OCCASION_DICTIONARY.dinner,
    definition: '傍晚 17:00–20:30 營業並供應正餐',
    synonyms: ['晚餐'],
    assignmentCriteria: '改由結構化 openingHours 動態推導，保留既有歷史關聯',
    assignmentMode: 'semi_auto',
    status: 'active',
    publicFacet: 'derived_from_hours',
    lifecycleStatus: 'legacy_derived',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote: '改由營業時間動態推導：保留既有 ID 與歷史資料，移出人工必查矩陣',
  },
  {
    category: 'occasion',
    tagId: 'late_night',
    label: DINING_OCCASION_DICTIONARY.late_night,
    definition: '營業至晚間 22:00 之後（含跨午夜）且仍實際供應餐點之宵夜去處',
    synonyms: ['宵夜', '深夜美食', '夜宵'],
    assignmentCriteria:
      '優先依可靠供餐時段推導（須確認 22:00 後仍實際供餐，不可僅因店門開著假設供餐）',
    assignmentMode: 'semi_auto',
    status: 'active',
    publicFacet: 'dining_time',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'derive_from_supply_hours',
    dispositionNote:
      '核心公開（C. 適合用餐時段）：優先由可靠供餐時段推導，並與 servesLateNight 核對',
  },
  {
    category: 'occasion',
    tagId: 'afternoon_tea',
    label: DINING_OCCASION_DICTIONARY.afternoon_tea,
    definition: '下午 14:00–17:00 營業且提供飲品、咖啡或甜點點心',
    synonyms: ['下午茶', '午茶'],
    assignmentCriteria: '改由結構化 openingHours 與飲料／咖啡與甜點分類推導，保留歷史關聯',
    assignmentMode: 'semi_auto',
    status: 'active',
    publicFacet: 'derived_from_hours',
    lifecycleStatus: 'legacy_derived',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote: '改由營業時間與分類動態推導：保留既有 ID 與歷史資料，移出人工必查矩陣',
  },
  {
    category: 'occasion',
    tagId: 'off_peak',
    label: DINING_OCCASION_DICTIONARY.off_peak,
    definition: '下午空堂 14:00–17:00 仍不中休、且實際持續供餐（非僅營業未供正餐）',
    synonyms: ['空堂可吃', '下午有開', '不中休', '下午仍供餐'],
    assignmentCriteria:
      '優先依可靠供餐時段推導（須確認 14:00–17:00 仍實際供餐，不可僅因開門即假設供餐）',
    assignmentMode: 'semi_auto',
    status: 'active',
    publicFacet: 'dining_time',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'derive_from_supply_hours',
    dispositionNote:
      '核心公開（C. 適合用餐時段）：沿用原 ID 涵蓋「下午仍供餐」，須以可靠供餐時段判定',
  },
  {
    category: 'occasion',
    tagId: 'group_dining',
    label: DINING_OCCASION_DICTIONARY.group_dining,
    definition: '具備較寬敞內用座位（4 人以上大桌或可併桌）、適合同學與社團聚餐',
    synonyms: ['聚餐', '適合多人聚餐', '多人聚會', '團體聚餐'],
    assignmentCriteria: '須與 groupDining.status === suitable 一致並有實地或可靠座位佐證',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'special_need',
    lifecycleStatus: 'active_core',
    surveyStrategy: 'human_priority',
    dispositionNote: '核心公開（D. 特殊需求）：沿用原 ID 涵蓋「適合多人聚餐」',
  },
  {
    category: 'occasion',
    tagId: 'solo_friendly',
    label: DINING_OCCASION_DICTIONARY.solo_friendly,
    definition: '供應個人份餐點或單人座位，一個人用餐自在無壓力',
    synonyms: ['獨食', '一個人吃', '單人友善', '適合一人用餐'],
    assignmentCriteria: '提供單人主餐且無多人低消限制',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'legacy_hidden',
    lifecycleStatus: 'legacy_hidden',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote:
      '既有保留（隱藏／待評估停用）：中正多數平價店皆可單人用餐、區隔度低，保留原 ID 與歷史資料但移出日常調查',
  },
  {
    category: 'occasion',
    tagId: 'quick_bite',
    label: DINING_OCCASION_DICTIONARY.quick_bite,
    definition: '出餐快速、方便外帶或課間快速解決一餐',
    synonyms: ['外帶快餐', '快速解決', '課間快吃', '課間快速用餐'],
    assignmentCriteria: '點餐取餐快速或主打外帶／平價簡餐',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'legacy_hidden',
    lifecycleStatus: 'legacy_hidden',
    surveyStrategy: 'no_manual_survey_needed',
    dispositionNote:
      '既有保留（隱藏／待評估停用）：尖峰出餐時間變動大且主觀，保留原 ID 與歷史資料但移出日常調查',
  },

  // =========================================================================
  // Feature (6 newly PO-approved official tags — definitions approved 2026-12-02;
  // NOT auto-assigned to any restaurant until field verification!)
  // =========================================================================
  {
    category: 'feature',
    tagId: 'large_portion',
    label: FEATURE_TAG_DICTIONARY.large_portion,
    definition: '主餐份量明顯偏大，一般食量學生單點即可吃飽甚至有剩',
    synonyms: ['大份量', '吃得飽', '份量足'],
    assignmentCriteria: '須由實際用餐經驗或明確份量標示支持，可於平常用餐逐步補充，嚴禁臆測',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'student_need',
    lifecycleStatus: 'active_approved_unassigned',
    surveyStrategy: 'human_gradual',
    dispositionNote:
      '2026-12-02 PO 核准新增（B. 學生需求）；定義核准不等於已套用至任何餐廳，平常用餐逐步補充',
  },
  {
    category: 'feature',
    tagId: 'free_rice_refill',
    label: FEATURE_TAG_DICTIONARY.free_rice_refill,
    definition: '店家明確提供免費增加白飯或免費續飯服務',
    synonyms: ['免費續飯', '白飯吃到飽', '加飯不加價'],
    assignmentCriteria: '須由店內公告、菜單文字或現場詢問確認，並於備註註明是否限內用或特定主餐',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'student_need',
    lifecycleStatus: 'active_approved_unassigned',
    surveyStrategy: 'human_priority',
    dispositionNote:
      '2026-12-02 PO 核准新增（B. 學生需求）；定義核准不等於已套用至任何餐廳，列 Level 2 優先調查',
  },
  {
    category: 'feature',
    tagId: 'free_noodle_refill',
    label: FEATURE_TAG_DICTIONARY.free_noodle_refill,
    definition: '店家明確提供免費加麵或續麵一次以上',
    synonyms: ['免費加麵', '加麵不加價'],
    assignmentCriteria:
      '須由店內公告、菜單文字或現場詢問確認，並註明限制條件（例：限點麵類、限續一次）',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'student_need',
    lifecycleStatus: 'active_approved_unassigned',
    surveyStrategy: 'human_priority',
    dispositionNote:
      '2026-12-02 PO 核准新增（B. 學生需求）；定義核准不等於已套用至任何餐廳，列 Level 2 優先調查',
  },
  {
    category: 'feature',
    tagId: 'free_soup_refill',
    label: FEATURE_TAG_DICTIONARY.free_soup_refill,
    definition: '內用提供免費自助湯品或可免費續加清湯',
    synonyms: ['免費附湯', '自助湯品', '熱湯喝到飽'],
    assignmentCriteria:
      '由近期門市菜單、店內告示、官方公告或現場確認設有免費自助湯桶或店家明確提供免費續湯（與主餐熱湯區隔）',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'student_need',
    lifecycleStatus: 'active_approved_unassigned',
    surveyStrategy: 'human_priority',
    dispositionNote:
      '2026-12-02 PO 核准新增（B. 學生需求）；定義核准不等於已套用至任何餐廳，列 Level 2 優先調查',
  },
  {
    category: 'feature',
    tagId: 'free_drink',
    label: FEATURE_TAG_DICTIONARY.free_drink,
    definition: '內用提供免費自助紅茶、麥茶、冬瓜茶或飲料機暢飲（僅白開水不計入）',
    synonyms: ['免費紅茶', '飲料喝到飽', '內用免費飲品'],
    assignmentCriteria:
      '由近期門市菜單、店內告示、官方公告或現場確認免費飲品與適用限制（純白開水不計入）',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'student_need',
    lifecycleStatus: 'active_approved_unassigned',
    surveyStrategy: 'human_priority',
    dispositionNote:
      '2026-12-02 PO 核准新增（B. 學生需求）；定義核准不等於已套用至任何餐廳，列 Level 2 優先調查',
  },
  {
    category: 'feature',
    tagId: 'open_during_vacations',
    label: FEATURE_TAG_DICTIONARY.open_during_vacations,
    definition: '寒假或暑假期間仍維持固定營業（非整段寒暑假店休）',
    synonyms: ['寒暑假有開', '暑期營業', '寒假營業'],
    assignmentCriteria:
      '須留存查證年度、寒／暑假期間與查證依據（粉專公告或實地確認），不得永久假設照常營業',
    assignmentMode: 'manual',
    status: 'active',
    publicFacet: 'special_need',
    lifecycleStatus: 'active_approved_unassigned',
    surveyStrategy: 'human_periodic_vacation',
    dispositionNote:
      '2026-12-02 PO 核准新增（D. 特殊需求）；定義核准不等於已套用至任何餐廳，標註時須註明對應年度與期間依據',
  },
] as const;

export const OFFICIAL_CUISINE_SUBCATEGORY_TAGS: readonly TagDictionaryMetadataEntry[] =
  /*#__PURE__*/ (() =>
    OFFICIAL_CUISINE_SUBCATEGORIES.filter((sub) => sub.existingOfficialId === null).map(
      (sub): TagDictionaryMetadataEntry => ({
        category: 'cuisine_subcategory',
        tagId: sub.id,
        label: sub.label,
        parentId: sub.parentId,
        existingIdMapping: sub.parentOfficialCuisineId,
        definition: sub.definition,
        synonyms: sub.synonyms,
        assignmentCriteria: sub.assignmentCriteria,
        assignmentMode: 'manual',
        status: 'active',
        publicFacet: 'cuisine_subcategory',
        lifecycleStatus: 'active_approved_unassigned',
        surveyStrategy: 'ai_plus_human_confirm',
        dispositionNote:
          sub.migrationNote ?? '2026-12-02 PO 核准細分類；定義核准不等於已套用至任何餐廳',
      }),
    ))();

export const TAG_DICTIONARY_METADATA: readonly TagDictionaryMetadataEntry[] = /*#__PURE__*/ (() => [
  ...BASE_TAG_DICTIONARY_METADATA,
  ...OFFICIAL_CUISINE_SUBCATEGORY_TAGS,
])();

/**
 * The 10 core public non-cuisine feature tags in canonical B / C / D order:
 * - B. 學生需求 (6): large_portion, free_rice_refill, free_noodle_refill, free_soup_refill, free_drink, vegetarian_friendly
 * - C. 適合用餐時段 (2): off_peak, late_night
 * - D. 特殊需求 (2): group_dining, open_during_vacations
 */
const CORE_NON_CUISINE_ORDER: readonly string[] = [
  'feature:large_portion',
  'feature:free_rice_refill',
  'feature:free_noodle_refill',
  'feature:free_soup_refill',
  'feature:free_drink',
  'flavor:vegetarian_friendly',
  'occasion:off_peak',
  'occasion:late_night',
  'occasion:group_dining',
  'feature:open_during_vacations',
];

export const CORE_NON_CUISINE_TAGS: readonly TagDictionaryMetadataEntry[] = /*#__PURE__*/ (() =>
  CORE_NON_CUISINE_ORDER.map((key) =>
    TAG_DICTIONARY_METADATA.find((t) => `${t.category}:${t.tagId}` === key),
  ).filter((entry): entry is TagDictionaryMetadataEntry => Boolean(entry)))();

export const OFFICIAL_CUISINE_TAGS: readonly TagDictionaryMetadataEntry[] = /*#__PURE__*/ (() =>
  TAG_DICTIONARY_METADATA.filter((t) => t.category === 'cuisine'))();

export const LEGACY_NON_CORE_TAGS: readonly TagDictionaryMetadataEntry[] = /*#__PURE__*/ (() =>
  TAG_DICTIONARY_METADATA.filter(
    (t) => t.publicFacet === 'legacy_hidden' || t.publicFacet === 'derived_from_hours',
  ))();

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

export function getFeatureLabel(id: string): string {
  return (FEATURE_TAG_DICTIONARY as Record<string, string>)[id] ?? id;
}

export { getCuisineSubcategoryLabel };

export function isValidControlledTag(category: ControlledTagCategory, tagId: string): boolean {
  if (category === 'cuisine') return tagId in CUISINE_TAG_DICTIONARY;
  if (category === 'cuisine_subcategory') return tagId in CUISINE_SUBCATEGORY_DICTIONARY;
  if (category === 'flavor') return tagId in FLAVOR_TAG_DICTIONARY;
  if (category === 'occasion') return tagId in DINING_OCCASION_DICTIONARY;
  return tagId in FEATURE_TAG_DICTIONARY;
}
