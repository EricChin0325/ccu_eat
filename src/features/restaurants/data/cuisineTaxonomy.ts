import { z } from 'zod';
import type { CuisineTagId, ControlledTagCategory } from './tagDictionary.ts';

/**
 * Official Hierarchical Cuisine Taxonomy for CCU Eats (PO-approved 2026-12-02, Task 002.3 Final).
 *
 * - 11 top-level cuisine parents mapped cleanly onto the 12 existing `cuisine:*` IDs.
 * - Exactly 15 PO-approved subcategories:
 *   - 飯類 (3): 炒飯, 丼飯／蓋飯, 咖哩飯  (便當 strictly DEFERRED — not active!)
 *   - 麵類 (5): 乾麵／湯麵, 牛肉麵, 鍋燒麵, 炒麵, 義大利麵
 *   - 台式小吃 (4): 鍋貼／水餃, 湯包, 滷味, 鹹水雞
 *   - 異國料理 (1): 西式排餐／牛排
 *   - 咖啡與甜點 (2): 咖啡廳 (`cafe`), 甜點 (`dessert`) — reusing exact existing IDs!
 * - Approving definitions does NOT auto-assign any subcategory to any restaurant.
 */

export const OFFICIAL_CUISINE_PARENT_DICTIONARY = {
  rice: '飯類',
  noodles: '麵類',
  breakfast: '早餐／早午餐',
  hotpot: '鍋物',
  stir_fry: '熱炒／合菜',
  taiwanese_snacks: '台式小吃',
  fried_food: '炸物',
  exotic: '異國料理',
  beverages: '飲料',
  cafe_dessert: '咖啡與甜點',
  healthy: '健康餐／輕食',
} as const;

export type CuisineParentId = keyof typeof OFFICIAL_CUISINE_PARENT_DICTIONARY;

export const CUISINE_SUBCATEGORY_DICTIONARY = {
  'rice.fried_rice': '炒飯',
  'rice.donburi': '丼飯／蓋飯',
  'rice.curry_rice': '咖哩飯',
  'noodles.dry_soup_noodle': '乾麵／湯麵',
  'noodles.beef_noodle': '牛肉麵',
  'noodles.pot_noodle': '鍋燒麵',
  'noodles.stir_fried_noodle': '炒麵',
  'noodles.pasta': '義大利麵',
  'taiwanese_snacks.potsticker_dumpling': '鍋貼／水餃',
  'taiwanese_snacks.soup_dumpling': '湯包',
  'taiwanese_snacks.luwei': '滷味',
  'taiwanese_snacks.salty_chicken': '鹹水雞',
  'exotic.western_steak': '西式排餐／牛排',
  cafe: '咖啡廳',
  dessert: '甜點',
} as const;

export type CuisineSubcategoryId = keyof typeof CUISINE_SUBCATEGORY_DICTIONARY;

export const CUISINE_SUBCATEGORY_IDS = /*#__PURE__*/ (() =>
  Object.keys(CUISINE_SUBCATEGORY_DICTIONARY) as [
    CuisineSubcategoryId,
    ...CuisineSubcategoryId[],
  ])();

export const CuisineSubcategoryIdSchema = z.enum(CUISINE_SUBCATEGORY_IDS);

export interface OfficialCuisineParentNode {
  id: CuisineParentId;
  label: string;
  /** Mapping to existing official `cuisine:*` IDs in `data/restaurants.json`. */
  existingOfficialIds: readonly CuisineTagId[];
  /** Approved child subcategory IDs under this parent. */
  childIds: readonly CuisineSubcategoryId[];
  definition: string;
  synonyms: readonly string[];
  assignmentCriteria: string;
  status: 'active';
}

export interface OfficialCuisineSubcategoryNode {
  id: CuisineSubcategoryId;
  parentId: CuisineParentId;
  label: string;
  /** When reusing an existing top-level ID (`cafe`, `dessert`), records that exact ID. */
  existingOfficialId: CuisineTagId | null;
  /** Parent `CuisineTagId` stored in `tags.cuisines` for compatibility. */
  parentOfficialCuisineId: CuisineTagId;
  definition: string;
  synonyms: readonly string[];
  assignmentCriteria: string;
  status: 'active';
  approvedAt: string;
  migrationNote: string | null;
}

export interface CuisineMigrationRecord {
  previousProposalId: string;
  previousLabel: string;
  decision:
    'split' | 'renamed' | 'reused_existing_id' | 'approved_as_is' | 'newly_approved' | 'deferred';
  resultingIds: readonly string[];
  resultingLabels: readonly string[];
  decisionDate: string;
  note: string;
}

export interface DeferredCuisineSubcategoryEntry {
  proposedId: string;
  label: string;
  parentId: CuisineParentId;
  synonyms: readonly string[];
  status: 'deferred';
  decisionDate: string;
  reason: string;
  triggerCondition: string;
}

export const OFFICIAL_CUISINE_PARENTS: readonly OfficialCuisineParentNode[] = [
  {
    id: 'rice',
    label: '飯類',
    existingOfficialIds: ['rice'],
    childIds: ['rice.fried_rice', 'rice.donburi', 'rice.curry_rice'],
    definition: '以白飯、炒飯、丼飯／蓋飯、咖哩飯或飯食簡餐為核心主食之店家',
    synonyms: ['飯食／便當', '飯食', '米飯料理'],
    assignmentCriteria: '主餐菜單以米飯料理為主要販售類別（不含僅附賣少量白飯之鍋物）',
    status: 'active',
  },
  {
    id: 'noodles',
    label: '麵類',
    existingOfficialIds: ['noodles'],
    childIds: [
      'noodles.dry_soup_noodle',
      'noodles.beef_noodle',
      'noodles.pot_noodle',
      'noodles.stir_fried_noodle',
      'noodles.pasta',
    ],
    definition: '以乾麵／湯麵、牛肉麵、鍋燒麵、炒麵或義大利麵為主打之麵食店家',
    synonyms: ['麵食', '麵館'],
    assignmentCriteria: '菜單以麵類為主打或占主餐主要比例（早餐店附帶少量炒泡麵不強制計入）',
    status: 'active',
  },
  {
    id: 'breakfast',
    label: '早餐／早午餐',
    existingOfficialIds: ['breakfast'],
    childIds: [],
    definition: '主打蛋餅、吐司、漢堡、早午餐拼盤之早晨至午後早午餐店家',
    synonyms: ['早午餐／早餐', '早餐店', '早午餐', 'brunch'],
    assignmentCriteria: '主要營業時段涵蓋早晨且菜單以早餐／早午餐品項為主',
    status: 'active',
  },
  {
    id: 'hotpot',
    label: '鍋物',
    existingOfficialIds: ['hotpot'],
    childIds: [],
    definition: '主打個人小火鍋、臭臭鍋、風味鍋或涮涮鍋之火鍋店家',
    synonyms: ['火鍋', '小火鍋', '臭臭鍋'],
    assignmentCriteria: '核心主餐為個人鍋或共鍋火鍋料理',
    status: 'active',
  },
  {
    id: 'stir_fry',
    label: '熱炒／合菜',
    existingOfficialIds: ['stir_fry'],
    childIds: [],
    definition: '提供多道現點現炒台菜、熱炒單點或多人合菜之餐館',
    synonyms: ['熱炒', '快炒', '合菜', '台菜'],
    assignmentCriteria: '以現炒菜色或合菜共享為主（單純單人炒飯炒麵店歸飯類／麵類）',
    status: 'active',
  },
  {
    id: 'taiwanese_snacks',
    label: '台式小吃',
    existingOfficialIds: ['taiwanese_snacks'],
    childIds: [
      'taiwanese_snacks.potsticker_dumpling',
      'taiwanese_snacks.soup_dumpling',
      'taiwanese_snacks.luwei',
      'taiwanese_snacks.salty_chicken',
    ],
    definition: '鍋貼／水餃、湯包、滷味、鹹水雞等台式經典小吃與攤販料理',
    synonyms: ['台式小吃／餃類', '台灣小吃'],
    assignmentCriteria: '以台式平價小吃、餃類湯包、滷味或鹹水雞為主打',
    status: 'active',
  },
  {
    id: 'fried_food',
    label: '炸物',
    existingOfficialIds: ['fried_food'],
    childIds: [],
    definition: '主打鹹酥雞、雞排、炸物點心或油炸宵夜之攤位／店家',
    synonyms: ['炸物／鹹酥雞', '鹹酥雞', '鹽酥雞', '雞排', '炸雞'],
    assignmentCriteria: '以油炸單品或炸物拼盤為主要販售內容',
    status: 'active',
  },
  {
    id: 'exotic',
    label: '異國料理',
    existingOfficialIds: ['exotic'],
    childIds: ['exotic.western_steak'],
    definition: '主打美墨、義歐、西式排餐／牛排、韓式、泰式、港式等非傳統台式風味餐館',
    synonyms: ['異國', '美墨料理', '韓式', '泰式', '港式', '義式'],
    assignmentCriteria: '菜單明確以特定異國料理或西式排餐為主軸',
    status: 'active',
  },
  {
    id: 'beverages',
    label: '飲料',
    existingOfficialIds: ['beverages'],
    childIds: [],
    definition: '主打手搖茶飲、現打果汁或特調冷熱飲品之飲料專賣店',
    synonyms: ['手搖飲／飲品', '手搖飲', '飲料店', '茶飲', '果汁'],
    assignmentCriteria: '以冷熱外帶飲品為核心主業（不含一般簡餐店附賣紅茶奶茶）',
    status: 'active',
  },
  {
    id: 'cafe_dessert',
    label: '咖啡與甜點',
    existingOfficialIds: ['cafe', 'dessert'],
    childIds: ['cafe', 'dessert'],
    definition:
      '整合「咖啡廳」與「甜點」之公開料理大類（底層完整沿用既有 `cafe` 與 `dessert` 穩定 ID）',
    synonyms: ['咖啡甜點', '下午茶甜點'],
    assignmentCriteria: '以咖啡館型態或甜點烘焙為核心主打商品',
    status: 'active',
  },
  {
    id: 'healthy',
    label: '健康餐／輕食',
    existingOfficialIds: ['healthy'],
    childIds: [],
    definition: '主打健康餐盒、健身高蛋白水煮／舒肥餐盒、沙拉碗與輕食碗之店家',
    synonyms: ['健康餐盒／輕食', '健康餐盒', '健身餐', '沙拉', '輕食'],
    assignmentCriteria: '菜單明確標榜沙拉、原型食材、健身或輕食碗裝餐盒',
    status: 'active',
  },
];

export const OFFICIAL_CUISINE_SUBCATEGORIES: readonly OfficialCuisineSubcategoryNode[] = [
  // --- 飯類 (3) ---
  {
    id: 'rice.fried_rice',
    parentId: 'rice',
    label: '炒飯',
    existingOfficialId: null,
    parentOfficialCuisineId: 'rice',
    definition: '主打現炒各口味炒飯之專賣店或飯麵館',
    synonyms: ['蛋炒飯', '肉絲炒飯', '炒飯專賣'],
    assignmentCriteria: '炒飯為店家主力或並列主力系列',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '維持原提案 `rice.fried_rice`，2026-12-02 PO 正式核准',
  },
  {
    id: 'rice.donburi',
    parentId: 'rice',
    label: '丼飯／蓋飯',
    existingOfficialId: null,
    parentOfficialCuisineId: 'rice',
    definition: '以日式丼飯或台式蓋飯為主打之碗裝飯食店家',
    synonyms: ['丼飯', '蓋飯', '親子丼', '牛丼'],
    assignmentCriteria: '菜單主打丼飯或蓋飯系列（與咖哩飯各自獨立細分）',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '自前版合併提案 `rice.donburi_curry`（丼飯／蓋飯／咖哩飯）拆分並核准',
  },
  {
    id: 'rice.curry_rice',
    parentId: 'rice',
    label: '咖哩飯',
    existingOfficialId: null,
    parentOfficialCuisineId: 'rice',
    definition: '主打日式、台式或香料咖哩飯之餐館或專賣店',
    synonyms: ['咖哩', '日式咖哩', '歐姆咖哩飯'],
    assignmentCriteria: '菜單明確供應多款或主打咖哩飯主餐',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '自前版合併提案 `rice.donburi_curry`（丼飯／蓋飯／咖哩飯）拆分並核准',
  },

  // --- 麵類 (5) ---
  {
    id: 'noodles.dry_soup_noodle',
    parentId: 'noodles',
    label: '乾麵／湯麵',
    existingOfficialId: null,
    parentOfficialCuisineId: 'noodles',
    definition: '以台式傳統乾麵、陽春麵、意麵、麻醬麵或湯麵為主打之麵館／麵攤',
    synonyms: ['乾麵', '湯麵', '陽春麵', '意麵', '麻醬麵'],
    assignmentCriteria: '菜單以一般乾麵或湯麵為核心主食（與牛肉麵、鍋燒麵、炒麵、義大利麵區隔）',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '2026-12-02 PO 審核新增核准（原列暫緩，因麵館實地分類需求明確故正式啟用）',
  },
  {
    id: 'noodles.beef_noodle',
    parentId: 'noodles',
    label: '牛肉麵',
    existingOfficialId: null,
    parentOfficialCuisineId: 'noodles',
    definition: '主打紅燒／清燉牛肉麵、半筋半肉麵或牛雜麵之專門店',
    synonyms: ['紅燒牛肉麵', '清燉牛肉麵', '牛肉麵店'],
    assignmentCriteria: '牛肉麵為店家核心招牌系列',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '維持原提案 `noodles.beef_noodle`，2026-12-02 PO 正式核准',
  },
  {
    id: 'noodles.pot_noodle',
    parentId: 'noodles',
    label: '鍋燒麵',
    existingOfficialId: null,
    parentOfficialCuisineId: 'noodles',
    definition: '主打鍋燒意麵、烏龍麵、雞絲麵等鍋燒湯麵系列之專賣店',
    synonyms: ['鍋燒意麵', '鍋燒烏龍麵'],
    assignmentCriteria: '鍋燒麵為店家核心主力（早餐店附賣單一款鍋燒意麵不計入）',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '維持原提案 `noodles.pot_noodle`，2026-12-02 PO 正式核准',
  },
  {
    id: 'noodles.stir_fried_noodle',
    parentId: 'noodles',
    label: '炒麵',
    existingOfficialId: null,
    parentOfficialCuisineId: 'noodles',
    definition: '主打台式現炒炒麵之麵館或飯麵專賣店',
    synonyms: ['肉絲炒麵', '什錦炒麵', '炒麵專賣'],
    assignmentCriteria: '炒麵為店家主力品項（早餐店附帶鐵板炒麵不強制計入）',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '維持原提案 `noodles.stir_fried_noodle`，2026-12-02 PO 正式核准',
  },
  {
    id: 'noodles.pasta',
    parentId: 'noodles',
    label: '義大利麵',
    existingOfficialId: null,
    parentOfficialCuisineId: 'noodles',
    definition: '主打各類醬汁義大利麵或義式焗烤麵之餐館',
    synonyms: ['義麵', '義式麵食', '焗烤麵'],
    assignmentCriteria: '義大利麵為主要主餐系列（早餐店附帶一款肉醬麵不計入）',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '維持原提案 `noodles.pasta`，2026-12-02 PO 正式核准',
  },

  // --- 台式小吃 (4) ---
  {
    id: 'taiwanese_snacks.potsticker_dumpling',
    parentId: 'taiwanese_snacks',
    label: '鍋貼／水餃',
    existingOfficialId: null,
    parentOfficialCuisineId: 'taiwanese_snacks',
    definition: '主打鍋貼、水餃、煎餃或抄手之麵點小吃店',
    synonyms: ['鍋貼', '水餃', '煎餃'],
    assignmentCriteria: '鍋貼或水餃為店家核心商品（與湯包各自獨立細分）',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '自前版合併提案 `taiwanese_snacks.dumpling_bao`（鍋貼／水餃／湯包）拆分並核准',
  },
  {
    id: 'taiwanese_snacks.soup_dumpling',
    parentId: 'taiwanese_snacks',
    label: '湯包',
    existingOfficialId: null,
    parentOfficialCuisineId: 'taiwanese_snacks',
    definition: '主打小籠湯包、鮮肉湯包或蒸餃之小吃專賣店',
    synonyms: ['小籠湯包', '小籠包', '蒸餃'],
    assignmentCriteria: '湯包為店家核心主力品項',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '自前版合併提案 `taiwanese_snacks.dumpling_bao`（鍋貼／水餃／湯包）拆分並核准',
  },
  {
    id: 'taiwanese_snacks.luwei',
    parentId: 'taiwanese_snacks',
    label: '滷味',
    existingOfficialId: null,
    parentOfficialCuisineId: 'taiwanese_snacks',
    definition: '主打加熱現燙滷味或冷滷自選配料之小吃店／攤位',
    synonyms: ['加熱滷味', '冷滷', '滷味攤'],
    assignmentCriteria: '以滷味為主要販售型態（與鹹水雞各自獨立細分）',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote:
      '自前版合併提案 `taiwanese_snacks.luwei_salty_chicken`（滷味／鹹水雞）拆分並核准',
  },
  {
    id: 'taiwanese_snacks.salty_chicken',
    parentId: 'taiwanese_snacks',
    label: '鹹水雞',
    existingOfficialId: null,
    parentOfficialCuisineId: 'taiwanese_snacks',
    definition: '主打去骨鹹水雞與自選蔬食配菜之小吃攤／宵夜店',
    synonyms: ['鹽水雞'],
    assignmentCriteria: '以鹹水雞為主要販售型態',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote:
      '自前版合併提案 `taiwanese_snacks.luwei_salty_chicken`（滷味／鹹水雞）拆分並核准',
  },

  // --- 異國料理 (1) ---
  {
    id: 'exotic.western_steak',
    parentId: 'exotic',
    label: '西式排餐／牛排',
    existingOfficialId: null,
    parentOfficialCuisineId: 'exotic',
    definition: '主打平價牛排、鐵板排餐或西式主菜排餐之餐館',
    synonyms: ['平價牛排', '牛排', '西式排餐', '鐵板排餐'],
    assignmentCriteria: '菜單以牛排或西式排餐為主軸',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote:
      '由前版提案 `exotic.western_steak`（西式簡餐／平價牛排）更名為「西式排餐／牛排」並核准',
  },

  // --- 咖啡與甜點 (2 — strictly reusing existing IDs `cafe` & `dessert`!) ---
  {
    id: 'cafe',
    parentId: 'cafe_dessert',
    label: '咖啡廳',
    existingOfficialId: 'cafe',
    parentOfficialCuisineId: 'cafe',
    definition: '主打現煮咖啡、茶飲並具咖啡館空間型態之店家（直接沿用既有穩定 ID `cafe`）',
    synonyms: ['咖啡店', '咖啡館', 'coffee'],
    assignmentCriteria: '以咖啡飲品與咖啡館空間型態為主',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '嚴格沿用既有穩定 ID `cuisine:cafe`，不另建 `cafe_dessert.cafe` 重複代碼',
  },
  {
    id: 'dessert',
    parentId: 'cafe_dessert',
    label: '甜點',
    existingOfficialId: 'dessert',
    parentOfficialCuisineId: 'dessert',
    definition: '主打蛋糕、巴斯克、塔派、豆花或甜品之甜點專門店（直接沿用既有穩定 ID `dessert`）',
    synonyms: ['甜點／點心', '甜品', '蛋糕', '豆花冰品'],
    assignmentCriteria: '甜點或甜品為核心販售商品（不含簡餐店附賣單一蛋塔）',
    status: 'active',
    approvedAt: '2026-12-02',
    migrationNote: '嚴格沿用既有穩定 ID `cuisine:dessert`，不另建 `cafe_dessert.dessert` 重複代碼',
  },
];

/**
 * Deferred subcategories — strictly NOT active and blocked from direct assignment until PO approves.
 */
export const DEFERRED_CUISINE_SUBCATEGORIES: readonly DeferredCuisineSubcategoryEntry[] = [
  {
    proposedId: 'rice.bento',
    label: '便當',
    parentId: 'rice',
    synonyms: ['便當店', '盒餐', '排骨便當', '自助餐便當'],
    status: 'deferred',
    decisionDate: '2026-12-02',
    reason:
      '2026-12-02 PO 審核決議「便當」細分類暫緩啟用；目前 48 家資料尚無傳統便當自助餐專賣店依據',
    triggerCondition: '後續實地補充 ≥2 家大吃／中吃／小吃便當專賣店後再提請 PO 啟用',
  },
  {
    proposedId: 'noodles.ramen',
    label: '拉麵',
    parentId: 'noodles',
    synonyms: ['日式拉麵'],
    status: 'deferred',
    decisionDate: '2026-12-02',
    reason: '僅大四喜牛肉麵附帶厚切豬排拉麵，不為附帶品項獨立建分類',
    triggerCondition: '收錄 ≥2 家日式拉麵專賣店後再提報啟用',
  },
  {
    proposedId: 'exotic.country_specific',
    label: '韓式／泰式／港式／美墨細分類',
    parentId: 'exotic',
    synonyms: ['韓式料理', '泰式料理', '港式料理', '美墨料理'],
    status: 'deferred',
    decisionDate: '2026-12-02',
    reason: '目前各國別僅 1 家，拆太細易造成篩選空結果，暫歸「異國料理」大類',
    triggerCondition: '單一國別累積 ≥2 家穩定營運店家後再提報啟用',
  },
];

/**
 * Historical decision & migration log from Task 002.3 Revision proposals -> Final PO-approved 15 subcategories.
 */
export const CUISINE_PROPOSAL_MIGRATION_LOG: readonly CuisineMigrationRecord[] = [
  {
    previousProposalId: 'rice.donburi_curry',
    previousLabel: '丼飯／蓋飯／咖哩飯',
    decision: 'split',
    resultingIds: ['rice.donburi', 'rice.curry_rice'],
    resultingLabels: ['丼飯／蓋飯', '咖哩飯'],
    decisionDate: '2026-12-02',
    note: '依 PO 審核將合併提案拆分為「丼飯／蓋飯」與「咖哩飯」兩項獨立細分類',
  },
  {
    previousProposalId: 'rice.fried_rice',
    previousLabel: '炒飯',
    decision: 'approved_as_is',
    resultingIds: ['rice.fried_rice'],
    resultingLabels: ['炒飯'],
    decisionDate: '2026-12-02',
    note: '依原提案正式核准啟用',
  },
  {
    previousProposalId: 'rice.bento',
    previousLabel: '便當',
    decision: 'deferred',
    resultingIds: [],
    resultingLabels: [],
    decisionDate: '2026-12-02',
    note: 'PO 決議暫緩啟用，維持未核准狀態且不可直接作為啟用細分類指派',
  },
  {
    previousProposalId: 'noodles.dry_soup_noodle',
    previousLabel: '乾麵／湯麵',
    decision: 'newly_approved',
    resultingIds: ['noodles.dry_soup_noodle'],
    resultingLabels: ['乾麵／湯麵'],
    decisionDate: '2026-12-02',
    note: '由暫緩清單提升並正式核准啟用，作為傳統麵館細分類',
  },
  {
    previousProposalId: 'noodles.beef_noodle',
    previousLabel: '牛肉麵',
    decision: 'approved_as_is',
    resultingIds: ['noodles.beef_noodle'],
    resultingLabels: ['牛肉麵'],
    decisionDate: '2026-12-02',
    note: '依原提案正式核准啟用',
  },
  {
    previousProposalId: 'noodles.pot_noodle',
    previousLabel: '鍋燒麵',
    decision: 'approved_as_is',
    resultingIds: ['noodles.pot_noodle'],
    resultingLabels: ['鍋燒麵'],
    decisionDate: '2026-12-02',
    note: '依原提案正式核准啟用',
  },
  {
    previousProposalId: 'noodles.stir_fried_noodle',
    previousLabel: '炒麵',
    decision: 'approved_as_is',
    resultingIds: ['noodles.stir_fried_noodle'],
    resultingLabels: ['炒麵'],
    decisionDate: '2026-12-02',
    note: '依原提案正式核准啟用',
  },
  {
    previousProposalId: 'noodles.pasta',
    previousLabel: '義大利麵',
    decision: 'approved_as_is',
    resultingIds: ['noodles.pasta'],
    resultingLabels: ['義大利麵'],
    decisionDate: '2026-12-02',
    note: '依原提案正式核准啟用',
  },
  {
    previousProposalId: 'taiwanese_snacks.dumpling_bao',
    previousLabel: '鍋貼／水餃／湯包',
    decision: 'split',
    resultingIds: ['taiwanese_snacks.potsticker_dumpling', 'taiwanese_snacks.soup_dumpling'],
    resultingLabels: ['鍋貼／水餃', '湯包'],
    decisionDate: '2026-12-02',
    note: '依 PO 審核拆分為「鍋貼／水餃」與「湯包」兩項獨立細分類',
  },
  {
    previousProposalId: 'taiwanese_snacks.luwei_salty_chicken',
    previousLabel: '滷味／鹹水雞',
    decision: 'split',
    resultingIds: ['taiwanese_snacks.luwei', 'taiwanese_snacks.salty_chicken'],
    resultingLabels: ['滷味', '鹹水雞'],
    decisionDate: '2026-12-02',
    note: '依 PO 審核拆分為「滷味」與「鹹水雞」兩項獨立細分類',
  },
  {
    previousProposalId: 'exotic.western_steak',
    previousLabel: '西式簡餐／平價牛排',
    decision: 'renamed',
    resultingIds: ['exotic.western_steak'],
    resultingLabels: ['西式排餐／牛排'],
    decisionDate: '2026-12-02',
    note: '保留穩定 ID `exotic.western_steak`，依 PO 審核更名為「西式排餐／牛排」',
  },
  {
    previousProposalId: 'cafe_dessert.cafe',
    previousLabel: '咖啡廳',
    decision: 'reused_existing_id',
    resultingIds: ['cafe'],
    resultingLabels: ['咖啡廳'],
    decisionDate: '2026-12-02',
    note: '沿用既有正式 ID `cafe`（掛載於 `cafe_dessert` 大類下），絕不建立重複 ID',
  },
  {
    previousProposalId: 'cafe_dessert.dessert',
    previousLabel: '甜點',
    decision: 'reused_existing_id',
    resultingIds: ['dessert'],
    resultingLabels: ['甜點'],
    decisionDate: '2026-12-02',
    note: '沿用既有正式 ID `dessert`（掛載於 `cafe_dessert` 大類下），絕不建立重複 ID',
  },
];

const PARENT_BY_ID = /*#__PURE__*/ (() =>
  new Map<CuisineParentId, OfficialCuisineParentNode>(
    OFFICIAL_CUISINE_PARENTS.map((p) => [p.id, p]),
  ))();

const SUBCAT_BY_ID = /*#__PURE__*/ (() =>
  new Map<CuisineSubcategoryId, OfficialCuisineSubcategoryNode>(
    OFFICIAL_CUISINE_SUBCATEGORIES.map((c) => [c.id, c]),
  ))();

export function getCuisineParentLabel(id: string): string {
  return (OFFICIAL_CUISINE_PARENT_DICTIONARY as Record<string, string>)[id] ?? id;
}

export function getCuisineSubcategoryLabel(id: string): string {
  return (CUISINE_SUBCATEGORY_DICTIONARY as Record<string, string>)[id] ?? id;
}

export function getSubcategoryParentId(subcatId: CuisineSubcategoryId): CuisineParentId {
  return SUBCAT_BY_ID.get(subcatId)!.parentId;
}

export function getSubcategoryOfficialCuisineParent(subcatId: CuisineSubcategoryId): CuisineTagId {
  return SUBCAT_BY_ID.get(subcatId)!.parentOfficialCuisineId;
}

/**
 * Pure future search contract for hierarchical cuisine filtering (Section 2):
 * - Selecting a parent (`rice`, `noodles`, `cafe_dessert`, etc.) matches restaurants that belong
 *   directly to that parent (including restaurants with confirmed parent only and NO subcategory!)
 *   OR belong to ANY approved child subcategory under that parent.
 * - Does NOT force selecting a subcategory when a parent is selected.
 * - Multiple subcategories selected under the SAME parent use OR logic.
 * - Multiple selected parents / branches use OR logic across cuisine options.
 */
export function matchHierarchicalCuisineFilter(
  restaurantTags: {
    cuisines?: readonly string[];
    cuisineSubcategories?: readonly string[];
  },
  selectedNodes: readonly string[],
): boolean {
  if (selectedNodes.length === 0) return true;

  const restCuisines = new Set(restaurantTags.cuisines ?? []);
  const restSubcats = new Set(restaurantTags.cuisineSubcategories ?? []);
  if (restCuisines.size === 0 && restSubcats.size === 0) return false;

  // Group selected nodes by top-level CuisineParentId
  const selectedParents = new Set<CuisineParentId>();
  const childrenByParent = new Map<CuisineParentId, Set<CuisineSubcategoryId>>();

  for (const node of selectedNodes) {
    if (node in CUISINE_SUBCATEGORY_DICTIONARY) {
      const subId = node as CuisineSubcategoryId;
      const pId = getSubcategoryParentId(subId);
      let set = childrenByParent.get(pId);
      if (!set) {
        set = new Set();
        childrenByParent.set(pId, set);
      }
      set.add(subId);
    } else if (node in OFFICIAL_CUISINE_PARENT_DICTIONARY) {
      selectedParents.add(node as CuisineParentId);
    }
  }

  const activeParents = new Set<CuisineParentId>([...selectedParents, ...childrenByParent.keys()]);

  for (const pId of activeParents) {
    const parentNode = PARENT_BY_ID.get(pId);
    if (!parentNode) continue;

    const explicitChildren = childrenByParent.get(pId);
    if (explicitChildren && explicitChildren.size > 0) {
      // Narrowed to explicit subcategories under this parent (OR among siblings)
      for (const childId of explicitChildren) {
        if (restSubcats.has(childId)) return true;
        // Reused IDs (`cafe`, `dessert`) may reside directly in `tags.cuisines`!
        const childNode = SUBCAT_BY_ID.get(childId);
        if (childNode?.existingOfficialId && restCuisines.has(childNode.existingOfficialId)) {
          return true;
        }
      }
    } else {
      // Parent-only selection: matches direct parent IDs OR any child under this parent!
      for (const existingId of parentNode.existingOfficialIds) {
        if (restCuisines.has(existingId)) return true;
      }
      for (const childId of parentNode.childIds) {
        if (restSubcats.has(childId)) return true;
      }
    }
  }

  return false;
}

/**
 * Combined search filter contract (Section 2):
 * Hierarchical cuisine selection AND other student/time/special tag conditions.
 * `requiredTags` entries use canonical `"category:tagId"` keys (e.g. `"feature:free_rice_refill"`,
 * `"flavor:vegetarian_friendly"`, `"occasion:late_night"`, `"occasion:group_dining"`).
 */
export function matchRestaurantFilterQuery(
  restaurantTags: {
    cuisines?: readonly string[];
    cuisineSubcategories?: readonly string[];
    flavors?: readonly string[];
    occasions?: readonly string[];
    features?: readonly string[];
  },
  query: {
    cuisineNodes?: readonly string[];
    requiredTags?: readonly string[];
  },
): boolean {
  if (query.cuisineNodes && query.cuisineNodes.length > 0) {
    if (!matchHierarchicalCuisineFilter(restaurantTags, query.cuisineNodes)) return false;
  }

  for (const reqKey of query.requiredTags ?? []) {
    const [cat, tagId] = reqKey.split(':') as [ControlledTagCategory, string];
    if (cat === 'cuisine') {
      if (!(restaurantTags.cuisines ?? []).includes(tagId)) return false;
    } else if (cat === 'cuisine_subcategory') {
      const hasInSub = (restaurantTags.cuisineSubcategories ?? []).includes(tagId);
      const hasInReused =
        (tagId === 'cafe' || tagId === 'dessert') &&
        (restaurantTags.cuisines ?? []).includes(tagId);
      if (!hasInSub && !hasInReused) return false;
    } else if (cat === 'flavor') {
      if (!(restaurantTags.flavors ?? []).includes(tagId)) return false;
    } else if (cat === 'occasion') {
      if (!(restaurantTags.occasions ?? []).includes(tagId)) return false;
    } else if (cat === 'feature') {
      if (!(restaurantTags.features ?? []).includes(tagId)) return false;
    } else {
      return false;
    }
  }

  return true;
}
