import type {
  CuisineParentId,
  CuisineSubcategoryId,
} from '@/features/restaurants/data/cuisineTaxonomy';
import {
  CAMPUS_ZONE_LABELS,
  type CampusZone,
  type Restaurant,
} from '@/features/restaurants/data/schema';
import type {
  CuisineTagId,
  DiningOccasionId,
  FeatureTagId,
  FlavorTagId,
} from '@/features/restaurants/data/tagDictionary';
import type {
  EvaluatedOpeningState,
  OpeningStatusEvaluation,
} from '@/features/restaurants/domain/openingHours';
import type { ResolvedLocale } from './types';

export interface RestaurantEnglishMeta {
  /** Readable English name with food cue for international students at CCU. */
  name: string;
  /** Concise map primary label (Scheme B). */
  mapPrimary: string;
  /** Compact map label for dense streets. */
  mapCompact?: string;
  /** Extra English search terms (cuisine, style, dietary cues). */
  searchTerms: readonly string[];
}

/**
 * Curated English metadata for all 58 formal CCU Eats restaurants.
 * Keeps `data/restaurants.json` and Excel maintenance files 100% untouched while giving
 * international students clear, recognizable English names + food descriptors.
 */
export const RESTAURANT_EN_META: Readonly<Record<string, RestaurantEnglishMeta>> = {
  'ccu-dachi-chiviens': {
    name: 'Chiviens (Burritos & Healthy Bowls)',
    mapPrimary: 'Chiviens',
    searchTerms: ['mexican', 'burrito', 'taco', 'bowl', 'healthy', 'salad', 'dachi'],
  },
  'ccu-dachi-8way': {
    name: '8way Dumplings & Potstickers',
    mapPrimary: '8way Dumplings',
    mapCompact: '8way',
    searchTerms: ['dumpling', 'potsticker', 'noodle', 'soup', 'soy milk', 'bafa', 'bafang'],
  },
  'ccu-dachi-lamorning': {
    name: 'La Morning Kitchen (Brunch)',
    mapPrimary: 'La Morning',
    searchTerms: ['breakfast', 'brunch', 'burger', 'toast', 'egg crepe', 'danbing', 'noodle'],
  },
  'ccu-dachi-morninghill': {
    name: 'Morning Hill Brunch',
    mapPrimary: 'Morning Hill',
    searchTerms: ['breakfast', 'brunch', 'burger', 'toast', 'sandwich', 'pork chop'],
  },
  'ccu-dachi-presotea': {
    name: 'Presotea (Bubble Tea & Drinks)',
    mapPrimary: 'Presotea',
    searchTerms: ['tea', 'bubble tea', 'boba', 'drink', 'milk tea', 'beverage'],
  },
  'ccu-dachi-luchu': {
    name: 'Lu Chu Brunch',
    mapPrimary: 'Lu Chu Brunch',
    mapCompact: 'Lu Chu',
    searchTerms: ['breakfast', 'brunch', 'waffle', 'pancake', 'pasta', 'platter'],
  },
  'ccu-dachi-haowei': {
    name: 'Haowei Noodle House',
    mapPrimary: 'Haowei Noodles',
    mapCompact: 'Haowei',
    searchTerms: ['noodle', 'beef noodle', 'dumpling', 'taiwanese', 'soup'],
  },
  'ccu-zhongchi-abao': {
    name: 'A-bao Brunch',
    mapPrimary: 'A-bao Brunch',
    mapCompact: 'A-bao',
    searchTerms: ['breakfast', 'brunch', 'teppanyaki noodle', 'egg crepe', 'burger', 'zhongchi'],
  },
  'ccu-zhongchi-8guo': {
    name: '8-Pot Personal Hot Pot',
    mapPrimary: '8-Pot Hot Pot',
    mapCompact: '8-Pot',
    searchTerms: ['hot pot', 'hotpot', 'stinky tofu pot', 'free rice', 'free drink', 'zhongchi'],
  },
  'ccu-zhongchi-samira': {
    name: 'Samira (Pasta, Risotto & Desserts)',
    mapPrimary: 'Samira',
    searchTerms: ['pasta', 'risotto', 'italian', 'dessert', 'western', 'zhongchi'],
  },
  'ccu-xiaochi-caige': {
    name: 'Brother Cai Taiwanese Fried Chicken',
    mapPrimary: 'Brother Cai Chicken',
    mapCompact: 'Brother Cai',
    searchTerms: ['fried chicken', 'popcorn chicken', 'late night', 'snack', 'xiaochi'],
  },
  'ccu-xiaochi-123breakfast': {
    name: '123 Vitality Breakfast',
    mapPrimary: '123 Breakfast',
    mapCompact: '123',
    searchTerms: ['breakfast', 'brunch', 'egg crepe', 'rice ball', 'noodle', 'xiaochi'],
  },
  'ccu-xiaochi-maixiangbao': {
    name: 'Maixiangbao Brunch',
    mapPrimary: 'Maixiangbao',
    searchTerms: ['breakfast', 'brunch', 'burger', 'toast', 'egg crepe', 'xiaochi'],
  },
  'ccu-campus-louisa': {
    name: 'Louisa Coffee (CCU Activity Center)',
    mapPrimary: 'Louisa Coffee',
    mapCompact: 'Louisa',
    searchTerms: ['coffee', 'cafe', 'tea', 'sandwich', 'study', 'campus', 'on campus'],
  },
  'ccu-ext-dasixi': {
    name: 'Dasixi Beef Noodles (Flagship)',
    mapPrimary: 'Dasixi Beef Noodles',
    mapCompact: 'Dasixi',
    searchTerms: ['beef noodle', 'ramen', 'free noodle refill', 'soup', 'taiwanese'],
  },
  'ccu-xiaochi-honest-pot': {
    name: 'Honest Pot (Personal Hot Pot)',
    mapPrimary: 'Honest Pot',
    searchTerms: ['hot pot', 'hotpot', 'vegetarian pot', 'seafood', 'meat', 'xiaochi'],
  },
  'ccu-dachi-banyan': {
    name: 'Banyan Tree Mushroom Pork Soup & Noodles',
    mapPrimary: 'Banyan Tree Soup',
    mapCompact: 'Banyan Tree',
    searchTerms: ['traditional', 'thick soup', 'pork', 'mushroom', 'braised rice', 'noodle'],
  },
  'ccu-xiaochi-baitian': {
    name: 'Baitian Chinese & Western Brunch',
    mapPrimary: 'Baitian Brunch',
    mapCompact: 'Baitian',
    searchTerms: ['breakfast', 'brunch', 'rice', 'noodle', 'cheap', 'budget', 'xiaochi'],
  },
  'ccu-dachi-a-steak': {
    name: 'A-Ka Budget Steakhouse',
    mapPrimary: 'A-Ka Steak',
    searchTerms: ['steak', 'beef', 'pork chop', 'chicken steak', 'western', 'corn soup', 'buffet'],
  },
  'ccu-dachi-sake': {
    name: 'Sake Kitchen (Pasta & Risotto)',
    mapPrimary: 'Sake Kitchen',
    searchTerms: ['pasta', 'spaghetti', 'risotto', 'western', 'italian', 'creamy'],
  },
  'ccu-dachi-korean': {
    name: 'KK Korean Food (ㅋㅋ한식)',
    mapPrimary: 'KK Korean',
    searchTerms: ['korean', 'bibimbap', 'kimchi', 'tofu pot', 'ramyeon', 'rice'],
  },
  'ccu-dachi-shennong': {
    name: 'Shennong Breakfast & Noodles',
    mapPrimary: 'Shennong Diner',
    mapCompact: 'Shennong',
    searchTerms: ['breakfast', 'brunch', 'noodle', 'egg crepe', 'toast'],
  },
  'ccu-extended_area-veggie-house': {
    name: 'Shuxiang Veggie House (Vegetarian)',
    mapPrimary: 'Veggie House',
    searchTerms: ['vegetarian', 'vegan', 'plant based', 'healthy', 'rice', 'noodle'],
  },
  'ccu-dachi-pinwei': {
    name: 'Pinweixiang Stir-Fry',
    mapPrimary: 'Pinweixiang',
    searchTerms: ['stir fry', 'fried rice', 'fried noodle', 'taiwanese', 'wok'],
  },
  'ccu-zhongchi-taro': {
    name: 'Huayuan Taro Desserts & Drinks',
    mapPrimary: 'Huayuan Taro',
    searchTerms: ['dessert', 'taro ball', 'grass jelly', 'tofu pudding', 'sweet soup', 'zhongchi'],
  },
  'ccu-dachi-yang': {
    name: 'Yang’s Traditional Soy Milk & Breakfast',
    mapPrimary: 'Yang’s Soy Milk',
    mapCompact: 'Yang’s',
    searchTerms: [
      'soy milk',
      'traditional breakfast',
      'late night',
      'egg crepe',
      'shaobing',
      'youtiao',
    ],
  },
  'ccu-dachi-igabi': {
    name: 'iGabi Cafe & Bistro',
    mapPrimary: 'iGabi Cafe',
    mapCompact: 'iGabi',
    searchTerms: ['cafe', 'brunch', 'hot pot', 'pasta', 'rice', 'coffee', 'dessert', 'group'],
  },
  'ccu-xiaochi-haoji-small': {
    name: 'Haoji Braised Snacks — Luwei (Xiaochi)',
    mapPrimary: 'Haoji Luwei',
    searchTerms: ['luwei', 'braised', 'late night', 'snack', 'noodle', 'veggies', 'xiaochi'],
  },
  'ccu-on_campus-lake': {
    name: 'Poco A Poco Lakeside Cafe (CCU Campus)',
    mapPrimary: 'Lakeside Cafe',
    searchTerms: ['coffee', 'cafe', 'tea', 'study', 'campus', 'on campus', 'lake'],
  },
  'ccu-dachi-don': {
    name: 'Donbaochu Japanese Donburi',
    mapPrimary: 'Donbaochu Don',
    mapCompact: 'Donbaochu',
    searchTerms: ['japanese', 'donburi', 'rice bowl', 'curry', 'katsu', 'gyudon'],
  },
  'ccu-dachi-med': {
    name: 'Mediterranean Diner (Fried Rice & Noodles)',
    mapPrimary: 'Mediterranean',
    searchTerms: ['fried rice', 'fried noodle', 'stir fry', 'budget', 'large portion'],
  },
  'ccu-dachi-master': {
    name: 'Silly Master Soup Dumplings',
    mapPrimary: 'Master Dumplings',
    mapCompact: 'Silly Master',
    searchTerms: ['soup dumpling', 'xiaolongbao', 'tangbao', 'steamed', 'taiwanese'],
  },
  'ccu-dachi-hydra': {
    name: 'Hydra Bistro (Rice Bowls & Hot Pot)',
    mapPrimary: 'Hydra Bistro',
    mapCompact: 'Hydra',
    searchTerms: ['rice', 'hot pot', 'noodle', 'set meal', 'bistro'],
  },
  'ccu-dachi-simple-fit': {
    name: 'Simple Fit (Fitness & Protein Bowls)',
    mapPrimary: 'Simple Fit',
    searchTerms: ['healthy', 'fitness', 'protein', 'chicken breast', 'low gi', 'bento', 'diet'],
  },
  'ccu-dachi-six': {
    name: 'Sixth Sister’s Fried Rice & Noodles',
    mapPrimary: 'Sixth Sister’s',
    searchTerms: ['fried rice', 'fried noodle', 'stir fry', 'wok', 'cheap'],
  },
  'ccu-dachi-guozhen': {
    name: 'Guozhen Fresh Fruit Juice',
    mapPrimary: 'Guozhen Juice',
    mapCompact: 'Guozhen',
    searchTerms: ['juice', 'fresh fruit', 'smoothie', 'milk', 'drink', 'healthy'],
  },
  'ccu-dachi-nanfang': {
    name: 'Southern Wok Stir-Fry',
    mapPrimary: 'Southern Wok',
    searchTerms: ['stir fry', 'fried rice', 'fried noodle', 'taiwanese', 'large portion'],
  },
  'ccu-dachi-inkhall': {
    name: 'Ink Hall Coffee & Tea',
    mapPrimary: 'Ink Hall',
    searchTerms: ['coffee', 'cafe', 'tea', 'study', 'drink'],
  },
  'ccu-extended_area-jin21': {
    name: '21 Jin Mini Hot Pot',
    mapPrimary: '21 Jin Hot Pot',
    mapCompact: '21 Jin',
    searchTerms: ['hot pot', 'hotpot', 'free rice', 'free ice cream', 'free drink'],
  },
  'ccu-dachi-sufood': {
    name: 'Sufood Salad & Healthy Bowls',
    mapPrimary: 'Sufood Salad',
    mapCompact: 'Sufood',
    searchTerms: ['salad', 'healthy', 'poke', 'bowl', 'vegetable', 'vegetarian', 'low cal'],
  },
  'ccu-dachi-zaosan': {
    name: 'Zaosan Brunch',
    mapPrimary: 'Zaosan Brunch',
    mapCompact: 'Zaosan',
    searchTerms: ['breakfast', 'brunch', 'toast', 'burger', 'egg crepe'],
  },
  'ccu-dachi-saltchicken': {
    name: 'CCU Salted Poached Chicken',
    mapPrimary: 'CCU Salted Chicken',
    mapCompact: 'Salted Chicken',
    searchTerms: ['salted chicken', 'cold chicken', 'vegetable', 'healthy', 'late night', 'snack'],
  },
  'ccu-dachi-hongthai': {
    name: 'Hong Mama Thai Meals',
    mapPrimary: 'Hong Mama Thai',
    mapCompact: 'Hong Mama',
    searchTerms: ['thai', 'pad kra pao', 'spicy', 'curry', 'southeast asian', 'rice'],
  },
  'ccu-dachi-jianong': {
    name: 'Jianong Bento & Rice Meals',
    mapPrimary: 'Jianong Kitchen',
    mapCompact: 'Jianong',
    searchTerms: ['bento', 'rice', 'pork chop', 'chicken leg', 'taiwanese'],
  },
  'ccu-dachi-camellia': {
    name: 'White Camellia Coffee & Tea',
    mapPrimary: 'White Camellia',
    searchTerms: ['coffee', 'tea', 'cafe', 'latte', 'study', 'drink'],
  },
  'ccu-zhongchi-cheese-fun': {
    name: 'Cheese Fun (Baked Rice & Pasta)',
    mapPrimary: 'Cheese Fun',
    searchTerms: ['cheese', 'baked rice', 'pasta', 'gratin', 'western', 'zhongchi'],
  },
  'ccu-dachi-haoji-large': {
    name: 'Haoji Braised Snacks — Luwei (Dachi)',
    mapPrimary: 'Haoji Luwei',
    searchTerms: ['luwei', 'braised', 'late night', 'snack', 'noodle', 'veggies', 'dachi'],
  },
  'ccu-dachi-xiansheng': {
    name: 'Xiansheng Canteen (Rice & Noodles)',
    mapPrimary: 'Xiansheng',
    searchTerms: ['rice', 'noodle', 'bento', 'taiwanese', 'canteen'],
  },
  'ccu-dachi-lanjie': {
    name: 'Sister Lan Handmade Dumplings',
    mapPrimary: 'Sister Lan Dumplings',
    mapCompact: 'Sister Lan',
    searchTerms: ['dumpling', 'handmade', 'noodle', 'soup', 'braised rice'],
  },
  'ccu-dachi-qilixiang': {
    name: 'Qilixiang Tea & Bubble Tea',
    mapPrimary: 'Qilixiang Tea',
    mapCompact: 'Qilixiang',
    searchTerms: ['tea', 'bubble tea', 'boba', 'milk tea', 'drink', 'late night'],
  },
  'ccu-extended_area-aji': {
    name: 'A-Ji Pot-Boiled Noodles',
    mapPrimary: 'A-Ji Noodles',
    mapCompact: 'A-Ji',
    searchTerms: ['pot boiled noodle', 'guoshao', 'udon', 'seafood noodle', 'soup noodle'],
  },
  'ccu-dachi-chillbowl': {
    name: 'ChillBowl (Healthy Bento & Bowls)',
    mapPrimary: 'ChillBowl',
    searchTerms: ['healthy', 'bowl', 'bento', 'protein', 'salad', 'rice'],
  },
  'ccu-dachi-guoxu': {
    name: 'Guoxu Personal Hot Pot',
    mapPrimary: 'Guoxu Hot Pot',
    mapCompact: 'Guoxu',
    searchTerms: ['hot pot', 'hotpot', 'free rice', 'soup'],
  },
  'ccu-dachi-gangyin': {
    name: 'Gangyin Hong Kong Diner',
    mapPrimary: 'Gangyin HK',
    searchTerms: ['hong kong', 'hk', 'dim sum', 'french toast', 'noodle', 'late night', 'milk tea'],
  },
  'ccu-extended_area-haole': {
    name: 'Haole Brunch',
    mapPrimary: 'Haole Brunch',
    mapCompact: 'Haole',
    searchTerms: ['breakfast', 'brunch', 'toast', 'burger', 'egg crepe', 'dessert'],
  },
  'ccu-dachi-amina': {
    name: 'Amina’s Kitchen (Halal)',
    mapPrimary: 'Amina’s Kitchen',
    mapCompact: 'Amina’s',
    searchTerms: ['halal', 'muslim', 'indonesian', 'malay', 'southeast asian', 'curry', 'rice'],
  },
  'ccu-dachi-haoweixuan': {
    name: 'Haoweixuan Bento Kitchen',
    mapPrimary: 'Haoweixuan',
    searchTerms: ['bento', 'rice', 'chicken', 'pork', 'taiwanese'],
  },
  'ccu-dachi-fuchengwu': {
    name: 'Fuchengwu Ramen',
    mapPrimary: 'Fuchengwu Ramen',
    mapCompact: 'Fuchengwu',
    searchTerms: ['ramen', 'japanese', 'noodle', 'donburi', 'free noodle refill', 'tonkotsu'],
  },
};

export const CAMPUS_ZONE_EN_LABELS: Readonly<Record<CampusZone, string>> = {
  on_campus: 'On Campus',
  dachi: 'Dachi (Main St.)',
  zhongchi: 'Zhongchi (Yunong)',
  xiaochi: 'Xiaochi (Dorm Alley)',
  shennong_rd: 'Shennong Rd.',
  daxue_rd: 'University Rd.',
  extended_area: 'Nearby CCU',
  unclassified: 'Around CCU',
};

export const CAMPUS_ZONE_EN_SHORT: Readonly<Record<CampusZone, string>> = {
  on_campus: 'Campus',
  dachi: 'Dachi',
  zhongchi: 'Zhongchi',
  xiaochi: 'Xiaochi',
  shennong_rd: 'Shennong',
  daxue_rd: 'Univ. Rd.',
  extended_area: 'Nearby',
  unclassified: 'CCU Area',
};

export const ZONE_NAV_EN_DESC: Readonly<Record<string, { label: string; desc: string }>> = {
  overview: { label: 'CCU Area', desc: 'Campus & surrounding food streets' },
  dachi: { label: 'Dachi', desc: 'Shennong Rd. (Main food street)' },
  zhongchi: { label: 'Zhongchi', desc: 'Yunong Rd. corridor' },
  xiaochi: { label: 'Xiaochi', desc: 'Shengxue Rd. (Near undergrad dorms)' },
};

export const LANDMARK_EN_NAMES: Readonly<Record<string, string>> = {
  'landmark-ccu-gate': 'CCU Main Gate',
  'landmark-ccu-campus': 'National Chung Cheng Univ.',
  'landmark-ccu-library': 'CCU Library (Main Entrance)',
  'landmark-ccu-activity-center': 'Student Activity Center',
  'landmark-ccu-undergrad-dorm': 'Undergrad Dorms (South Exit)',
  'landmark-ccu-grad-dorm': 'Grad Dorms (Bldg. E Path)',
  'landmark-minxiong-station': 'Minxiong Train Station',
};

export const PARKING_LOT_EN_NAMES: Readonly<Record<string, { name: string; shortName: string }>> = {
  'moto-lot-main-gate': {
    name: 'Main Gate East Scooter Lot',
    shortName: 'Main Gate East',
  },
  'moto-lot-undergrad-dorm': {
    name: 'Undergrad Dorm Scooter Lot',
    shortName: 'Undergrad Dorm Lot',
  },
  'moto-lot-sw-gate': {
    name: 'SW Gate Scooter Lot (Grad Dorms)',
    shortName: 'SW Gate Lot',
  },
  'moto-lot-east-gate': {
    name: 'East Gate Scooter Lot (Eng. Bldg.)',
    shortName: 'East Gate Lot',
  },
};

export const CUISINE_PARENT_EN_LABELS: Readonly<Record<CuisineParentId, string>> = {
  rice: 'Rice & Bowls',
  noodles: 'Noodles',
  breakfast: 'Breakfast / Brunch',
  hotpot: 'Hot Pot',
  stir_fry: 'Stir-Fry',
  taiwanese_snacks: 'Taiwanese Snacks',
  fried_food: 'Fried Food',
  exotic: 'International',
  beverages: 'Drinks / Tea',
  cafe_dessert: 'Cafe & Dessert',
  healthy: 'Healthy / Salad',
};

export const CUISINE_SUBCATEGORY_EN_LABELS: Readonly<Record<CuisineSubcategoryId, string>> = {
  'rice.fried_rice': 'Fried Rice',
  'rice.donburi': 'Donburi / Rice Bowls',
  'rice.curry_rice': 'Curry Rice',
  'noodles.dry_soup_noodle': 'Dry / Soup Noodles',
  'noodles.beef_noodle': 'Beef Noodles',
  'noodles.pot_noodle': 'Pot-Boiled Noodles',
  'noodles.stir_fried_noodle': 'Stir-Fried Noodles',
  'noodles.pasta': 'Pasta',
  'taiwanese_snacks.potsticker_dumpling': 'Potstickers / Dumplings',
  'taiwanese_snacks.soup_dumpling': 'Soup Dumplings',
  'taiwanese_snacks.luwei': 'Braised Snacks (Luwei)',
  'taiwanese_snacks.salty_chicken': 'Salted Chicken',
  'exotic.western_steak': 'Steak / Western',
  cafe: 'Cafe',
  dessert: 'Dessert',
};

export const CUISINE_TAG_EN_LABELS: Readonly<Record<CuisineTagId, string>> = {
  rice: 'Rice / Bento',
  noodles: 'Noodles',
  stir_fry: 'Stir-Fry',
  breakfast: 'Breakfast / Brunch',
  hotpot: 'Hot Pot',
  fried_food: 'Fried Chicken / Snacks',
  exotic: 'International',
  beverages: 'Tea & Drinks',
  dessert: 'Desserts',
  cafe: 'Cafe',
  taiwanese_snacks: 'Taiwanese Snacks',
  healthy: 'Healthy / Light Meals',
};

export const FLAVOR_TAG_EN_LABELS: Readonly<Record<FlavorTagId, string>> = {
  spicy: 'Spicy Options',
  light: 'Light & Fresh',
  savory: 'Rich & Savory',
  sweet: 'Sweet',
  warm_soup: 'Warm Soup',
  vegetarian_friendly: 'Vegetarian Friendly',
};

export const OCCASION_TAG_EN_LABELS: Readonly<Record<DiningOccasionId, string>> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  late_night: 'Late Night',
  afternoon_tea: 'Afternoon Tea',
  off_peak: 'Off-Peak Hours',
  group_dining: 'Good for Groups',
  solo_friendly: 'Solo Friendly',
  quick_bite: 'Quick Bite',
};

export const FEATURE_TAG_EN_LABELS: Readonly<Record<FeatureTagId, string>> = {
  large_portion: 'Large Portion',
  free_rice_refill: 'Free Rice Refill',
  free_noodle_refill: 'Free Noodle Refill',
  free_soup_refill: 'Free Soup Refill',
  free_drink: 'Free Drinks',
};

export function getLocalizedZoneLabel(zone: CampusZone, locale: ResolvedLocale): string {
  return locale === 'en' ? CAMPUS_ZONE_EN_LABELS[zone] : CAMPUS_ZONE_LABELS[zone];
}

export function getLocalizedZoneShortLabel(zone: CampusZone, locale: ResolvedLocale): string {
  return locale === 'en' ? CAMPUS_ZONE_EN_SHORT[zone] : CAMPUS_ZONE_LABELS[zone];
}

export function getLocalizedLandmarkName(
  landmarkId: string,
  zhName: string,
  locale: ResolvedLocale,
): string {
  if (locale !== 'en') return zhName;
  return LANDMARK_EN_NAMES[landmarkId] ?? zhName;
}

export function getLocalizedParkingLotName(
  lotId: string,
  zhName: string,
  locale: ResolvedLocale,
  short = false,
): string {
  if (locale !== 'en') return zhName;
  const entry = PARKING_LOT_EN_NAMES[lotId];
  if (!entry) return zhName;
  return short ? entry.shortName : entry.name;
}

export function getLocalizedCuisineParentLabel(
  parentId: CuisineParentId,
  zhLabel: string,
  locale: ResolvedLocale,
): string {
  return locale === 'en' ? (CUISINE_PARENT_EN_LABELS[parentId] ?? zhLabel) : zhLabel;
}

export function getLocalizedCuisineSubcategoryLabel(
  subId: CuisineSubcategoryId,
  zhLabel: string,
  locale: ResolvedLocale,
): string {
  return locale === 'en' ? (CUISINE_SUBCATEGORY_EN_LABELS[subId] ?? zhLabel) : zhLabel;
}

export function getLocalizedCuisineTagLabel(
  tagId: string,
  zhLabel: string,
  locale: ResolvedLocale,
): string {
  if (locale !== 'en') return zhLabel;
  return tagId in CUISINE_TAG_EN_LABELS ? CUISINE_TAG_EN_LABELS[tagId as CuisineTagId] : zhLabel;
}

export function getLocalizedCoreTagLabel(
  category: string,
  tagId: string,
  zhLabel: string,
  locale: ResolvedLocale,
): string {
  if (locale !== 'en') return zhLabel;
  if (category === 'feature' && tagId in FEATURE_TAG_EN_LABELS) {
    return FEATURE_TAG_EN_LABELS[tagId as FeatureTagId];
  }
  if (category === 'flavor' && tagId in FLAVOR_TAG_EN_LABELS) {
    return FLAVOR_TAG_EN_LABELS[tagId as FlavorTagId];
  }
  if (category === 'occasion' && tagId in OCCASION_TAG_EN_LABELS) {
    return OCCASION_TAG_EN_LABELS[tagId as DiningOccasionId];
  }
  if (category === 'cuisine' && tagId in CUISINE_TAG_EN_LABELS) {
    return CUISINE_TAG_EN_LABELS[tagId as CuisineTagId];
  }
  return zhLabel;
}

export function getLocalizedRestaurantName(
  restaurant: Pick<Restaurant, 'id' | 'name' | 'displayName'>,
  locale: ResolvedLocale,
): string {
  if (locale === 'en') {
    const meta = RESTAURANT_EN_META[restaurant.id];
    if (meta) return meta.name;
  }
  return restaurant.displayName?.trim() || restaurant.name;
}

export function getLocalizedRestaurantEnSearchTokens(restaurantId: string): readonly string[] {
  const meta = RESTAURANT_EN_META[restaurantId];
  if (!meta) return [];
  return [
    meta.name,
    meta.mapPrimary,
    ...(meta.mapCompact ? [meta.mapCompact] : []),
    ...meta.searchTerms,
  ];
}

export function getLocalizedOriginLabel(
  origin: { kind: string; id?: string; label: string },
  locale: ResolvedLocale,
): string {
  if (locale !== 'en') return origin.label;
  if (origin.kind === 'gps') return 'Your Location (GPS)';
  if (origin.kind === 'manual_map') return 'Selected Map Point';
  if (origin.id && LANDMARK_EN_NAMES[origin.id]) {
    return LANDMARK_EN_NAMES[origin.id]!;
  }
  if (origin.label === '中正大學校門口') return 'CCU Main Gate';
  return origin.label;
}

/**
 * Translates Chiayi / Minxiong / CCU addresses into clean Taiwan English address format
 * while preserving exact numbers and lane/floor details.
 */
export function formatLocalizedAddress(
  address: string | null | undefined,
  locale: ResolvedLocale,
): string | null {
  if (!address) return null;
  if (locale !== 'en') return address;

  let text = address.trim();
  const notes: string[] = [];

  // Extract parenthetical notes like （活動中心一樓） or （近神農一街）
  text = text.replace(/[（(]([^）)]+)[）)]/g, (_m, inner: string) => {
    let translatedNote = inner
      .replace(/活動中心一樓/g, '1F, Student Activity Center')
      .replace(
        /校內活動中心旁棟靠後排，圖釘為活動中心周邊/g,
        'Beside Student Activity Center (On Campus)',
      )
      .replace(/近神農一街/g, 'near Shennong 1st St.')
      .replace(/宿舍旁/g, 'near Undergrad Dorms')
      .replace(/大吃市/g, 'Dachi Food St.');
    if (translatedNote === inner) {
      translatedNote = inner;
    }
    notes.push(translatedNote);
    return '';
  });

  // Normalize standard Taiwanese address parts around CCU
  const roadPairs: [RegExp, string][] = [
    [/神農路(\d+)巷(\d+)[之附-](\d+)號/g, 'No. $2-$3, Ln. $1, Shennong Rd.'],
    [/神農路(\d+)巷(\d+)號/g, 'No. $2, Ln. $1, Shennong Rd.'],
    [/神農一街(\d+)號附(\d+)號?/g, 'No. $1-$2, Shennong 1st St.'],
    [/神農一街(\d+)號(\d+)樓/g, '$2F, No. $1, Shennong 1st St.'],
    [/神農一街(\d+)號/g, 'No. $1, Shennong 1st St.'],
    [/神農二街(\d+[-之]\d+)號/g, 'No. $1, Shennong 2nd St.'],
    [/神農二街(\d+)號/g, 'No. $1, Shennong 2nd St.'],
    [/神農路(\d+)[之附-](\d+)號/g, 'No. $1-$2, Shennong Rd.'],
    [/神農路(\d+)號/g, 'No. $1, Shennong Rd.'],
    [/神農路/g, 'Shennong Rd.'],
    [/裕農一街(\d+)號/g, 'No. $1, Yunong 1st St.'],
    [/裕農路(\d+)號/g, 'No. $1, Yunong Rd.'],
    [/大學路一段(\d+)號/g, 'No. $1, Sec. 1, University Rd.'],
    [/升學一街(\d+)號/g, 'No. $1, Shengxue 1st St.'],
    [/升學路/g, 'Shengxue Rd.'],
    [/正義一街(\d+)號/g, 'No. $1, Zhengyi 1st St.'],
    [/富農路(\d+)[之附-](\d+)號/g, 'No. $1-$2, Funong Rd.'],
    [/富農路(\d+)號/g, 'No. $1, Funong Rd.'],
    [/三興路(\d+)號/g, 'No. $1, Sanxing Rd.'],
  ];

  // Strip prefix county/township/village to append cleanly at the end in English order
  const hasMinxiong = /民雄鄉/.test(text);
  text = text
    .replace(/嘉義縣/g, '')
    .replace(/民雄鄉/g, '')
    .replace(/三興村/g, '')
    .replace(/北斗村/g, '')
    .replace(/豊收村|豐收村/g, '')
    .trim();

  for (const [pattern, replacement] of roadPairs) {
    text = text.replace(pattern, replacement);
  }
  text = text.replace(/(\d+)之(\d+)/g, '$1-$2').trim();

  const suffix = hasMinxiong ? ', Minxiong, Chiayi' : '';
  const noteText = notes.length > 0 ? ` (${notes.join('; ')})` : '';
  return `${text}${suffix}${noteText}`.trim();
}

/**
 * Translates natural Chinese hours summaries (e.g. "平日 11:30–14:00、17:30–20:00，售完早收")
 * into concise, accurate English opening hours.
 */
export function formatLocalizedHoursSummary(
  summary: string | null | undefined,
  locale: ResolvedLocale,
): string {
  if (!summary) return locale === 'en' ? 'Hours unverified' : '營業時間待確認';
  if (locale !== 'en') return summary;

  let out = summary
    .replace(/每日/g, 'Daily')
    .replace(/平日/g, 'Mon–Fri')
    .replace(/週一至週五/g, 'Mon–Fri')
    .replace(/週一至週日/g, 'Daily')
    .replace(/週二至週日/g, 'Tue–Sun')
    .replace(/週一至五/g, 'Mon–Fri')
    .replace(/週一至四/g, 'Mon–Thu')
    .replace(/週一至二/g, 'Mon–Tue')
    .replace(/週四至日/g, 'Thu–Sun')
    .replace(/週六至日/g, 'Sat–Sun')
    .replace(/週六、週日/g, 'Sat–Sun')
    .replace(/週六、日/g, 'Sat–Sun')
    .replace(/週五、六、日/g, 'Fri–Sun')
    .replace(/週一、二、三、四、五、六/g, 'Mon–Sat')
    .replace(/週一、二、三、四、五/g, 'Mon–Fri')
    .replace(/週一、二、三、四/g, 'Mon–Thu')
    .replace(/週一、二、四、日/g, 'Mon, Tue, Thu, Sun')
    .replace(/週一、二、五、六、日/g, 'Mon, Tue, Fri–Sun')
    .replace(/週三、四/g, 'Wed–Thu')
    .replace(/週五、週六/g, 'Fri–Sat')
    .replace(/週一/g, 'Mon')
    .replace(/週二/g, 'Tue')
    .replace(/週三/g, 'Wed')
    .replace(/週四/g, 'Thu')
    .replace(/週五/g, 'Fri')
    .replace(/週六/g, 'Sat')
    .replace(/週日/g, 'Sun')
    .replace(/（無公休）/g, '')
    .replace(/無公休/g, 'Open daily')
    .replace(/售完早收/g, 'closes early if sold out')
    .replace(/不定期公休/g, 'irregular closures')
    .replace(/公休/g, 'Closed')
    .replace(/｜/g, ' | ')
    .replace(/；/g, '; ')
    .replace(/、/g, ', ')
    .replace(/，/g, ', ')
    .replace(/（/g, ' (')
    .replace(/）/g, ')')
    .replace(/\s+/g, ' ')
    .trim();

  // Fix isolated Chinese day abbreviations left after comma (e.g. "Mon, 二")
  out = out
    .replace(/\b一\b/g, 'Mon')
    .replace(/\b二\b/g, 'Tue')
    .replace(/\b三\b/g, 'Wed')
    .replace(/\b四\b/g, 'Thu')
    .replace(/\b五\b/g, 'Fri')
    .replace(/\b六\b/g, 'Sat')
    .replace(/\b日\b/g, 'Sun');

  return out;
}

const OPENING_BADGE_EN: Readonly<Record<EvaluatedOpeningState, string>> = {
  open_estimated: 'Open',
  closing_soon: 'Closing Soon',
  closed_estimated: 'Closed',
  temporarily_closed: 'Temp. Closed',
  permanently_closed: 'Permanently Closed',
  conflict: 'Hours TBD',
  unknown: 'Hours TBD',
};

export function localizeOpeningEvaluation(
  evalResult: OpeningStatusEvaluation,
  locale: ResolvedLocale,
): OpeningStatusEvaluation {
  if (locale !== 'en') return evalResult;

  const badgeLabel =
    evalResult.state === 'closed_estimated' && evalResult.badgeLabel === '今日公休'
      ? 'Closed Today'
      : OPENING_BADGE_EN[evalResult.state];
  let detailText = evalResult.detailText;

  switch (evalResult.state) {
    case 'open_estimated': {
      const m = evalResult.detailText.match(/(\d{2}:\d{2})/);
      detailText = m ? `Open · Closes at ${m[1]}` : 'Open now';
      break;
    }
    case 'closing_soon': {
      const m = evalResult.detailText.match(/(\d+)/);
      detailText = m ? `Closing in ${m[1]} min` : 'Closing soon';
      break;
    }
    case 'closed_estimated': {
      const next = evalResult.detailText.match(/(\d{2}:\d{2})/);
      detailText = next ? `Closed · Next opening ${next[1]}` : 'Currently closed';
      break;
    }
    case 'temporarily_closed':
      detailText = 'Temporarily closed';
      break;
    case 'permanently_closed':
      detailText = 'Permanently closed';
      break;
    case 'conflict':
    case 'unknown':
      detailText = 'Hours unverified — check on-site or Google Maps';
      break;
  }

  return {
    ...evalResult,
    badgeLabel,
    detailText,
  };
}

export function formatLocalizedWeekday(day: number, locale: ResolvedLocale): string {
  const zh = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
  const en = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return (locale === 'en' ? en[day] : zh[day]) ?? '';
}

export function formatLocalizedPriceText(zhPriceText: string, locale: ResolvedLocale): string {
  if (locale !== 'en') return zhPriceText;
  if (zhPriceText === '價格待更新' || zhPriceText === '價格待補' || zhPriceText === '價位待更新') {
    return 'Price TBD';
  }
  return zhPriceText
    .replace(/^單杯\s*/, 'Drink ')
    .replace(/^甜點\s*/, 'Dessert ')
    .replace(/^餐點\s*/, '')
    .replace(/以上$/, '+')
    .replace(/以下$/, ' or less')
    .trim();
}

const MENU_CATEGORY_EN: Readonly<Record<string, string>> = {
  套餐組合: 'Combo Meals',
  飲品: 'Drinks',
  點心: 'Snacks & Desserts',
  鍋貼: 'Potstickers',
  水餃: 'Dumplings',
  抄手: 'Wontons',
  湯品: 'Soups',
  陽光堡: 'Burgers',
  輕食拼盤: 'Brunch Platters',
  鍋燒麵類: 'Pot-Boiled Noodles',
  厚片: 'Thick Toast',
  門市餐點: 'Store Menu',
  特等茶: 'Signature Teas',
  奶霜系列: 'Cheese Foam Teas',
  主廚拼盤: 'Chef Platters',
  特色套餐: 'Special Sets',
  漢堡: 'Burgers',
  吐司: 'Toast Sandwiches',
  蛋餅: 'Egg Crepes (Danbing)',
  千層燒: 'Flaky Pastry Sandwiches',
  高鈣乳酪餅: 'Cheese Crust Sandwiches',
  墨西哥捲餅: 'Burritos & Wraps',
  現烤: 'Freshly Baked',
  特色餐點: 'House Specials',
  飲料冰溫: 'Drinks (Iced / Hot)',
  單點: 'À La Carte',
  麵類: 'Noodles',
  歷史菜單: 'Archive Menu Reference',
  蛋餅類: 'Egg Crepes (Danbing)',
  鐵板炒麵: 'Teppanyaki Stir-Fried Noodles',
  個人鍋物: 'Personal Hot Pot',
  人氣精選: 'Popular Picks',
  精選炸物: 'Fried Snacks',
  植物肉: 'Plant-Based Meat',
  三明治: 'Sandwiches',
  口袋歐姆蛋: 'Omelette Pockets',
  花生蛋堡: 'Peanut Butter Egg Burgers',
  早晨活力磚壓: 'Pressed Panini Toast',
  鬆餅堡: 'Waffle Burgers',
  瑪芬堡: 'English Muffins',
  義式磚壓三明治: 'Italian Pressed Sandwiches',
  炊米堡: 'Rice Burgers',
  甜醬: 'Sweet Spreads',
  加料: 'Add-ons',
  '牛肉麵（2024 食記參考）': 'Beef Noodles (2024 Ref.)',
  '拉麵（2024 食記參考）': 'Ramen (2024 Ref.)',
  '點心（2024 食記參考）': 'Sides (2024 Ref.)',
  '炸物小菜（2024 食記參考）': 'Fried Sides (2024 Ref.)',
  餐點: 'Main Dishes',
  湯底加價: 'Soup Base Upgrades',
  素食鍋含綜合菇盤: 'Vegetarian Mushroom Hot Pot',
  好想吃海鮮: 'Seafood Hot Pot',
  肉肉特攻盤: 'Meat Lover Sets',
  肉好多: 'Extra Meat Sets',
  自助: 'Self-Serve Bar',
  肉好棒: 'Premium Meat Sets',
  肉好嫩: 'Tender Meat Sets',
  主食: 'Mains',
  小菜: 'Side Dishes',
  餐點選例: 'Menu Highlights',
  套餐: 'Set Meals',
};

export function translateMenuCategory(
  category: string | null | undefined,
  locale: ResolvedLocale,
): string {
  if (!category) return locale === 'en' ? 'Menu' : '餐點';
  if (locale !== 'en') return category;
  return MENU_CATEGORY_EN[category] ?? category;
}

/**
 * Curated dish-term glossary to translate Taiwanese student menu items into understandable English
 * while preserving the original Chinese dish name as a subtitle so foreign students can point & order!
 */
const DISH_EXACT_EN: Readonly<Record<string, string>> = {
  '碗裝餐盒（Bowl）': 'Protein & Grain Bowl',
  '墨西哥捲餅（Burrito）': 'Mexican Burrito',
  '蜂蜜檸檬氣泡飲（中）': 'Honey Lemon Sparkling Drink (M)',
  '泰式奶茶（中）': 'Thai Milk Tea (M)',
  鮮奶油蛋塔: 'Whipped Cream Egg Tart',
  麻糬蛋塔: 'Mochi Egg Tart',
  '招牌鍋貼（10 顆）': 'Signature Pork Potstickers (10 pcs)',
  '新蔬食鍋貼（10 顆）': 'Plant-Based Veggie Potstickers (10 pcs)',
  '招牌水餃（10 顆）': 'Signature Pork Dumplings (10 pcs)',
  '紅油珍珠抄手（8 顆）': 'Spicy Chili Oil Wontons (8 pcs)',
  酸辣湯: 'Hot & Sour Soup',
  '香濃豆漿（有糖／無糖）': 'Rich Soy Milk (Sweet / Unsweetened)',
  里肌燒肉堡: 'Grilled Pork Loin Burger',
  鄉村雞柳拼盤: 'Crispy Chicken Tenders Platter',
  鍋燒意麵: 'Pot-Boiled Yi-Mian Noodles',
  花生厚片: 'Peanut Butter Thick Toast',
  泰式打拋豬捲餅: 'Thai Basil Pork Wrap',
  花醬培根牛肉起司堡: 'Peanut Butter Bacon Beef Cheeseburger',
  日式豬排起司總匯: 'Japanese Pork Katsu Cheese Club Sandwich',
  招牌水果茶: 'Signature Fruit Tea',
  紅茶拿鐵: 'Black Tea Latte',
  冬瓜檸檬: 'Winter Melon Lemon Tea',
  水果優格三明治: 'Fruit Yogurt Sandwich',
  戀夏冰淇淋鬆餅: 'Summer Ice Cream Waffle',
};

const DISH_PHRASE_REPLACEMENTS: readonly [RegExp, string][] = [
  [/泰式打拋豬/g, 'Thai Basil Pork '],
  [/泰式椒麻雞/g, 'Thai Crispy Spicy Chicken '],
  [/泰式綠咖哩/g, 'Thai Green Curry '],
  [/泰式紅咖哩/g, 'Thai Red Curry '],
  [/泰式奶茶/g, 'Thai Milk Tea '],
  [/日式豬排/g, 'Japanese Pork Katsu '],
  [/卡啦雞腿/g, 'Crispy Chicken Thigh '],
  [/卡啦雞/g, 'Crispy Chicken '],
  [/照燒雞腿/g, 'Teriyaki Chicken Thigh '],
  [/嫩煎雞胸/g, 'Pan-Seared Chicken Breast '],
  [/舒肥雞胸/g, 'Sous-Vide Chicken Breast '],
  [/鹹酥雞/g, 'Taiwanese Popcorn Chicken '],
  [/鹹水雞/g, 'Salted Poached Chicken '],
  [/臭臭鍋/g, 'Stinky Tofu Hot Pot '],
  [/麻辣鍋/g, 'Spicy Mala Hot Pot '],
  [/牛奶鍋/g, 'Creamy Milk Hot Pot '],
  [/泡菜鍋/g, 'Kimchi Hot Pot '],
  [/海鮮鍋/g, 'Seafood Hot Pot '],
  [/素食鍋/g, 'Vegetarian Hot Pot '],
  [/藥膳鍋/g, 'Herbal Hot Pot '],
  [/牛肉麵/g, 'Beef Noodle Soup '],
  [/半筋半肉/g, 'Beef & Tendon '],
  [/鍋燒意麵/g, 'Pot-Boiled Yi-Mian '],
  [/鍋燒烏龍/g, 'Pot-Boiled Udon '],
  [/鍋燒冬粉/g, 'Pot-Boiled Glass Noodles '],
  [/鍋燒雞絲/g, 'Pot-Boiled Chicken-Thread Noodles '],
  [/鐵板麵/g, 'Teppanyaki Noodles '],
  [/義大利麵/g, 'Pasta '],
  [/燉飯/g, 'Risotto '],
  [/焗烤/g, 'Cheese-Baked '],
  [/滷肉飯/g, 'Braised Pork Rice '],
  [/肉燥飯/g, 'Minced Pork Rice '],
  [/雞肉飯/g, 'Shredded Chicken Rice '],
  [/炒飯/g, 'Fried Rice '],
  [/炒麵/g, 'Stir-Fried Noodles '],
  [/乾麵/g, 'Dry Noodles '],
  [/湯麵/g, 'Soup Noodles '],
  [/麻醬麵/g, 'Sesame Sauce Noodles '],
  [/陽春麵/g, 'Classic Taiwanese Noodles '],
  [/拉麵/g, 'Ramen '],
  [/烏龍麵/g, 'Udon '],
  [/丼飯/g, 'Donburi Rice Bowl '],
  [/咖哩飯/g, 'Curry Rice '],
  [/咖哩/g, 'Curry '],
  [/鍋貼/g, 'Potstickers '],
  [/水餃/g, 'Dumplings '],
  [/湯包/g, 'Soup Dumplings '],
  [/抄手/g, 'Wontons '],
  [/蛋餅/g, 'Egg Crepe '],
  [/蔥抓餅/g, 'Flaky Scallion Pancake '],
  [/蘿蔔糕/g, 'Turnip Cake '],
  [/總匯三明治/g, 'Club Sandwich '],
  [/三明治/g, 'Sandwich '],
  [/吐司/g, 'Toast '],
  [/厚片/g, 'Thick Toast '],
  [/鬆餅/g, 'Waffle '],
  [/漢堡/g, 'Burger '],
  [/捲餅/g, 'Wrap '],
  [/拼盤/g, 'Platter '],
  [/沙拉/g, 'Salad '],
  [/牛排/g, 'Steak '],
  [/豬排/g, 'Pork Chop '],
  [/雞排/g, 'Fried Chicken Cutlet '],
  [/雞腿/g, 'Chicken Leg '],
  [/雞塊/g, 'Chicken Nuggets '],
  [/薯條/g, 'French Fries '],
  [/甜不辣/g, 'Fried Fish Cake '],
  [/米血/g, 'Sticky Rice Cake '],
  [/百頁豆腐/g, 'Tofu Puff '],
  [/豆腐/g, 'Tofu '],
  [/豆花/g, 'Tofu Pudding '],
  [/芋圓/g, 'Taro Balls '],
  [/仙草/g, 'Grass Jelly '],
  [/豆漿/g, 'Soy Milk '],
  [/鮮奶茶/g, 'Fresh Milk Tea '],
  [/珍珠奶茶/g, 'Bubble Milk Tea '],
  [/奶茶/g, 'Milk Tea '],
  [/紅茶拿鐵/g, 'Black Tea Latte '],
  [/拿鐵/g, 'Latte '],
  [/美式咖啡/g, 'Americano '],
  [/美式/g, 'Americano '],
  [/紅茶/g, 'Black Tea '],
  [/綠茶/g, 'Green Tea '],
  [/青茶/g, 'Light Oolong Tea '],
  [/烏龍茶/g, 'Oolong Tea '],
  [/烏龍/g, 'Oolong '],
  [/水果茶/g, 'Fruit Tea '],
  [/冬瓜/g, 'Winter Melon '],
  [/檸檬/g, 'Lemon '],
  [/蜂蜜/g, 'Honey '],
  [/珍珠/g, 'Boba '],
  [/玉米濃湯/g, 'Corn Soup '],
  [/酸辣湯/g, 'Hot & Sour Soup '],
  [/味噌湯/g, 'Miso Soup '],
  [/貢丸湯/g, 'Meatball Soup '],
  [/肉羹/g, 'Pork Thick Soup '],
  [/起司/g, 'Cheese '],
  [/培根/g, 'Bacon '],
  [/火腿/g, 'Ham '],
  [/鮪魚/g, 'Tuna '],
  [/玉米/g, 'Corn '],
  [/花生/g, 'Peanut Butter '],
  [/巧克力/g, 'Chocolate '],
  [/草莓/g, 'Strawberry '],
  [/抹茶/g, 'Matcha '],
  [/黑胡椒/g, 'Black Pepper '],
  [/蘑菇/g, 'Mushroom '],
  [/泡菜/g, 'Kimchi '],
  [/沙茶/g, 'Shacha Sauce '],
  [/蒜味|蒜香/g, 'Garlic '],
  [/椒鹽/g, 'Salt & Pepper '],
  [/麻辣/g, 'Spicy Mala '],
  [/原味/g, 'Original '],
  [/招牌/g, 'Signature '],
  [/經典/g, 'Classic '],
  [/雙拼/g, 'Combo '],
  [/牛肉/g, 'Beef '],
  [/豬肉/g, 'Pork '],
  [/雞肉/g, 'Chicken '],
  [/羊肉/g, 'Lamb '],
  [/海鮮/g, 'Seafood '],
  [/蝦仁/g, 'Shrimp '],
  [/鮮蝦/g, 'Shrimp '],
  [/蔬食|素食/g, 'Veggie '],
  [/綜合/g, 'Assorted '],
  [/荷包蛋/g, 'Fried Egg '],
  [/加蛋/g, '+ Egg '],
  [/（大）|\(大\)/g, '(L)'],
  [/（中）|\(中\)/g, '(M)'],
  [/（小）|\(小\)/g, '(S)'],
  [/（(\d+)\s*顆）/g, '($1 pcs)'],
  [/（有糖／無糖）/g, '(Sweet / Unsweetened)'],
  [/（冰／熱）/g, '(Iced / Hot)'],
];

export function translateMenuItemName(
  zhName: string,
  locale: ResolvedLocale,
): { primary: string; subtitleZh: string | null } {
  if (locale !== 'en') {
    return { primary: zhName, subtitleZh: null };
  }
  const exact = DISH_EXACT_EN[zhName];
  if (exact) {
    return { primary: exact, subtitleZh: zhName };
  }

  let translated = zhName;
  for (const [pattern, replacement] of DISH_PHRASE_REPLACEMENTS) {
    translated = translated.replace(pattern, replacement);
  }
  translated = translated
    .replace(/（/g, ' (')
    .replace(/）/g, ')')
    .replace(/／/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim();

  // Check if meaningful English words were produced; if almost purely untranslated CJK remains, keep original cleanly
  const latinChars = (translated.match(/[A-Za-z]/g) ?? []).length;
  const cjkChars = (translated.match(/[\u4e00-\u9fff]/g) ?? []).length;
  if (latinChars >= 3 && cjkChars <= 4) {
    // Strip tiny leftover CJK connectors so English reads cleanly while original Chinese sits below
    const cleanEn = translated
      .replace(/[\u4e00-\u9fff]+/g, ' ')
      .replace(/\(\s*\)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanEn.length >= 3) {
      return { primary: cleanEn, subtitleZh: zhName };
    }
  }
  if (latinChars >= 3) {
    return { primary: translated, subtitleZh: zhName };
  }
  return { primary: zhName, subtitleZh: null };
}
