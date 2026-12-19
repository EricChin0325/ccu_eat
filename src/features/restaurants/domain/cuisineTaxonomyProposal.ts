import type { Restaurant } from '../data/schema.ts';
import type { CuisineTagId } from '../data/tagDictionary.ts';
import type { CandidateRestaurantEntry } from './excelSchema.ts';
import { getPublicMealRange } from './pricePolicy.ts';

/**
 * Local Hierarchical Cuisine Dictionary Proposal for CCU Eats (Task 002.3 Revision).
 *
 * STRICT GOVERNANCE STATUS:
 * Every top-level reorganization & subcategory node in this module is marked
 * `reviewStatus: 'pending_po_approval'`. None of the proposed subcategories are
 * auto-activated in `data/restaurants.json` or public filters until Product Owner approval.
 */

export interface CuisineCategoryProposalNode {
  /** Stable proposed node ID (maps to existing `cuisine:*` ID when top-level or preserved child). */
  nodeId: string;
  /** Traditional Chinese display name. */
  label: string;
  /** Hierarchy level: 'parent' (大類) or 'child' (選用細分類). */
  level: 'parent' | 'child';
  /** Parent nodeId (null for top-level categories). */
  parentNodeId: string | null;
  /** Mapping to existing official `cuisine:*` tag ID(s) to guarantee zero breaking changes. */
  existingOfficialIds: readonly CuisineTagId[];
  /** Clear definition & inclusion/exclusion boundary. */
  definition: string;
  assignmentCriteria: string;
  /** Current real stores (from 15 production + 33 candidates) matching this node based on real clues. */
  matchedStores: readonly string[];
  /** Concrete data evidence basis (never fabricated). */
  evidenceBasis: string;
  /** Open items awaiting field verification or PO decision. */
  openQuestions: string;
  reviewStatus: 'pending_po_approval';
}

export interface DeferredCuisineSubcategoryNote {
  proposedLabel: string;
  parentNodeId: string;
  reasonNotCreatedYet: string;
  triggerCondition: string;
}

export const HIERARCHICAL_CUISINE_PARENTS: readonly CuisineCategoryProposalNode[] = [
  {
    nodeId: 'rice',
    label: '飯類',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['rice'],
    definition: '以白飯、便當、炒飯、丼飯／蓋飯、咖哩飯或飯食簡餐為核心主食之店家',
    assignmentCriteria: '主餐菜單以米飯料理為主要販售類別（不含僅附賣少量白飯之鍋物或熱炒附飯）',
    matchedStores: [
      '丼飽處 × 味自慢',
      '六妹的店（炒飯炒麵專賣）',
      '地中海美食',
      '三米藍（Samira）［副分類候選］',
    ],
    evidenceBasis: '候選店名與食記線索（丼飯、咖哩飯、炒飯專賣、虱目魚簡餐）及三米藍燉飯／歐姆飯',
    openQuestions:
      '目前 48 家尚未收錄傳統便當／自助餐店，後續實地補充大吃便當店後再決定是否啟用「便當」細分類',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'noodles',
    label: '麵類',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['noodles'],
    definition: '以牛肉麵、鍋燒麵、炒麵、義大利麵、乾麵／湯麵為主打之麵食店家',
    assignmentCriteria:
      '菜單以麵類為主打或占主餐主要比例（早餐店附帶少量炒泡麵／鐵板麵不強制列為主力）',
    matchedStores: [
      '中正大四喜牛肉麵（旗艦店）',
      '豪緯麵食館',
      '阿基鍋燒麵（中正大學店）',
      '六妹的店（炒飯炒麵專賣）',
      '地中海美食',
      '三米藍（Samira）',
      '八方雲集（嘉義中大店）［既存副分類待確認］',
    ],
    evidenceBasis:
      '正式店菜單與名稱（大四喜、豪緯、三米藍）及候選菜單線索（阿基鍋燒麵、六妹炒麵、地中海炒麵）',
    openQuestions: '豪緯麵食館尚缺實地菜單確認細分類；八方雲集是否保留麵類副分類待實拍菜單確認',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'breakfast',
    label: '早餐／早午餐',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['breakfast'],
    definition: '主打蛋餅、吐司、漢堡、早午餐拼盤之早晨至午後早午餐店家',
    assignmentCriteria:
      '主要營業時段涵蓋上午並以早餐或早午餐拼盤為主軸；不因附帶鍋燒麵／鐵板麵而過度增設多分類',
    matchedStores: [
      '晨間廚房（民雄中正大學店）',
      '早安山丘（嘉義中正大學店）',
      '鹿初早午餐（Lu Chu Brunch）',
      'A-bao 阿寶早午餐（民雄中正大學店）',
      '123活力早餐屋',
      '麥香堡早午餐',
      '百田中西式早午餐',
      '早叄早午餐',
      '早餐好樂（中正大學店）',
    ],
    evidenceBasis: '6 家正式早餐／早午餐店與 3 家候選早午餐店（共 9 家），全區主力類別',
    openQuestions:
      '中正周邊早餐店多同時販售西式漢堡吐司與早午餐拼盤，建議暫維持大類不細分，待新增傳統豆漿油條／飯糰專賣店再評估',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'hotpot',
    label: '鍋物',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['hotpot'],
    definition: '主打個人小火鍋、臭臭鍋、風味鍋或涮涮鍋之火鍋店家',
    assignmentCriteria: '核心主餐為個人鍋或共鍋火鍋料理',
    matchedStores: [
      '8鍋臭臭鍋（民雄中正店）',
      '誠石火鍋（民雄中正大學店）',
      '21金小火鍋（民雄中正店）',
      '姊妹風味小火鍋',
      '凱樂家牛排火鍋（中正大學店）',
    ],
    evidenceBasis: '1 家正式臭臭鍋與 4 家候選小火鍋／牛排火鍋（共 5 家）',
    openQuestions:
      '目前 5 家全為平價個人小火鍋，大類本身已具高精準度；建議待收錄涮涮鍋／麻辣鍋共鍋店後再考慮拆細分類',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'stir_fry',
    label: '熱炒／合菜',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['stir_fry'],
    definition: '提供多道現點現炒台菜、熱炒單點或多人合菜之餐館',
    assignmentCriteria: '以現炒菜色或合菜共享為主（單純單人炒飯炒麵店歸「飯類／麵類」）',
    matchedStores: ['南方快炒'],
    evidenceBasis: '候選清單歷史食記線索（南方快炒），目前尚未完成實地存續確認',
    openQuestions: '須實地確認南方快炒是否仍營業及補充大吃其他熱炒合菜店，暫不設細分類',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'taiwanese_snacks',
    label: '台式小吃',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['taiwanese_snacks'],
    definition: '鍋貼、水餃、湯包、滷味、鹹水雞等台式經典小吃與攤販料理',
    assignmentCriteria: '以台式平價小吃、餃類湯包、滷味或鹹水雞為主打',
    matchedStores: [
      '八方雲集（嘉義中大店）',
      '傻師傅湯包（神農店）',
      '豪記滷味',
      '不吃不可鹹水雞（民雄中正店）',
      '中正鹹水雞',
    ],
    evidenceBasis: '八方雲集正式品項、傻師傅湯包、2 家鹹水雞與豪記滷味（共 5 家）',
    openQuestions: '豪記滷味與傻師傅湯包尚待實地確認現行營業狀態與門牌',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'fried_food',
    label: '炸物',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['fried_food'],
    definition: '主打鹹酥雞、雞排、炸物點心或串烤炸物宵夜之攤位／店家',
    assignmentCriteria: '以油炸單品或炸物拼盤為主要販售商品（不含一般簡餐店附帶薯條雞塊）',
    matchedStores: ['財哥鹹酥雞', '七里香（中正神農店）［待實地確認品項］'],
    evidenceBasis: '財哥鹹酥雞正式菜單品項；七里香為大吃知名宵夜但尚無實地菜單紀錄',
    openQuestions:
      '待實地確認七里香實際販售型態（炭烤串燒／炸物）及補充大吃雞排鹽酥雞攤後再評估細分類',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'exotic',
    label: '異國料理',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['exotic'],
    definition: '主打美墨、義式、西式排餐、韓式、泰式、港式等非傳統台式風味之餐館',
    assignmentCriteria: '菜單明確以特定異國料理或西式排餐為主軸',
    matchedStores: [
      '食凡（起點店）',
      '三米藍（Samira）',
      '薩克廚房',
      'ㄎㄎ韓食（ㅋㅋ한식）',
      '洪媽媽泰式簡餐（棋食饗樂）',
      '港飲港食',
      'a咖美食平價牛排［建議歸西式排餐或另立排餐類］',
      '凱樂家牛排火鍋（中正大學店）［複選：鍋物＋排餐］',
    ],
    evidenceBasis:
      '2 家正式店（食凡美墨、三米藍義歐）＋ 6 家候選店（韓式、泰式、港式、薩克廚房與 2 家平價牛排）',
    openQuestions:
      '請 PO 決定平價牛排（a咖、凱樂家）納入「異國料理 > 西式簡餐／平價牛排」或另設大類；韓／泰／港／美墨目前各僅 1 家，建議累積 ≥2 家再獨立細分類',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'beverages',
    label: '飲料',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['beverages'],
    definition: '主打手搖茶飲、現打果汁或特調冷熱飲品之飲料專賣店',
    assignmentCriteria: '以冷熱外帶飲品為核心主業（不含簡餐店附帶販售紅茶奶茶）',
    matchedStores: [
      '鮮茶道（中正大學店）',
      '果真現打真果汁（中正大學店）',
      '白色山茶 Coffee & Tea［複選］',
      '路易莎咖啡［複選］',
    ],
    evidenceBasis: '鮮茶道正式茶飲菜單、果真現打果汁名稱線索與茶飲咖啡複合店',
    openQuestions:
      '果真現打真果汁營業狀態待實地確認；目前純手搖飲與果汁僅各 1 家，建議暫不拆細分類',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'cafe_dessert',
    label: '咖啡與甜點',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['cafe', 'dessert'],
    definition:
      '整合「咖啡廳」與「甜點／烘焙」兩類休閒下午茶與甜點空間（底層完整保留既有 cuisine:cafe 與 cuisine:dessert ID）',
    assignmentCriteria: '以現煮咖啡空間或甜點烘焙為主打商品（不含一般簡餐店附帶單一甜點品項）',
    matchedStores: [
      '路易莎咖啡（嘉義中正大學門市）',
      '隱客廳（Ink Hall）',
      '中正大學湖畔咖啡（Poco A Poco）',
      '白色山茶 Coffee & Tea',
      '月亮與貓｜貓貓甜點店',
    ],
    evidenceBasis:
      '1 家正式咖啡廳＋ 3 家候選咖啡廳＋ 1 家候選甜點店（月亮與貓抹茶巴斯克），共 5 家',
    openQuestions:
      '請 PO 確認將既有 cafe 與 dessert 兩獨立 ID 整併呈現於「咖啡與甜點」大類下作為兩個子分類，保留原穩定 ID 相容歷史資料',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'healthy',
    label: '健康餐／輕食',
    level: 'parent',
    parentNodeId: null,
    existingOfficialIds: ['healthy'],
    definition: '主打健康餐盒、健身高蛋白水煮／舒肥餐盒、沙拉碗與輕食碗之店家',
    assignmentCriteria: '菜單明確標榜沙拉、原型食材、健身或輕食碗裝餐盒',
    matchedStores: [
      '食凡（起點店）',
      '蔬芙 Sufood Salad（中正店）',
      'ChillBowl 笑杯',
      'Simple Fit 簡單瘦．健身餐',
    ],
    evidenceBasis:
      '1 家正式店（食凡沙拉盒／Bowl）＋ 3 家候選店（蔬芙沙拉、笑杯輕食碗、Simple Fit 健身餐），共 4 家',
    openQuestions:
      '4 家皆屬健康餐盒／沙拉碗輕食，大類本身辨識度已高，暫不拆「沙拉」與「水煮餐盒」細分類',
    reviewStatus: 'pending_po_approval',
  },
];

/**
 * Evidence-backed proposed subcategories ONLY (strictly pending PO approval).
 * Subcategories lacking sufficient local store evidence are intentionally NOT created here.
 */
export const HIERARCHICAL_CUISINE_CHILDREN: readonly CuisineCategoryProposalNode[] = [
  {
    nodeId: 'rice.donburi_curry',
    label: '丼飯／蓋飯／咖哩飯',
    level: 'child',
    parentNodeId: 'rice',
    existingOfficialIds: ['rice'],
    definition: '以日式丼飯、台式蓋飯或咖哩飯為主打之碗裝飯食店家',
    assignmentCriteria: '菜單主打丼飯、蓋飯或咖哩飯系列',
    matchedStores: ['丼飽處 × 味自慢'],
    evidenceBasis:
      '公開食記與店名明確標示丼飯、咖哩飯（大吃學生高人氣品類，後續田調預期再增補多家）',
    openQuestions:
      '目前僅 1 家明確對應，請 PO 審核是否先預留此學生高頻搜尋細分類，或待實地補齊 ≥2 家再啟用',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'rice.fried_rice',
    label: '炒飯',
    level: 'child',
    parentNodeId: 'rice',
    existingOfficialIds: ['rice'],
    definition: '主打現炒各口味炒飯之專賣店或飯麵館',
    assignmentCriteria: '炒飯為店家主力或並列主力系列',
    matchedStores: ['六妹的店（炒飯炒麵專賣）'],
    evidenceBasis: '店名明確標示炒飯炒麵專賣（中正周邊學生剛需，待補查大吃其他炒飯店）',
    openQuestions: '目前僅 1 家明確對應，請 PO 決定先預留或待實地收錄 ≥2 家再啟用',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'noodles.beef_noodle',
    label: '牛肉麵',
    level: 'child',
    parentNodeId: 'noodles',
    existingOfficialIds: ['noodles'],
    definition: '主打紅燒／清燉牛肉麵與牛雜麵之專門店',
    assignmentCriteria: '牛肉麵為核心招牌系列',
    matchedStores: ['中正大四喜牛肉麵（旗艦店）'],
    evidenceBasis: '正式店大四喜牛肉麵（已確認招牌為大四喜牛肉麵、正宗牛肉麵）',
    openQuestions: '豪緯麵食館是否供應牛肉麵待實地確認；確認大四喜為在地地標級牛肉麵店',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'noodles.pot_noodle',
    label: '鍋燒麵',
    level: 'child',
    parentNodeId: 'noodles',
    existingOfficialIds: ['noodles'],
    definition: '主打鍋燒意麵、烏龍麵、雞絲麵等鍋燒系列之專賣店',
    assignmentCriteria: '鍋燒麵為店家核心主力（早餐店附賣單一款鍋燒意麵不計入）',
    matchedStores: ['阿基鍋燒麵（中正大學店）'],
    evidenceBasis: '阿基鍋燒麵店名與 Uber Eats 餐點線索（鍋燒意麵／烏龍麵）',
    openQuestions:
      '目前僅 1 家專賣店（且位富農路邊界審查中），請 PO 評估是否待實地確認邊界與補店後啟用',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'noodles.stir_fried_noodle',
    label: '炒麵',
    level: 'child',
    parentNodeId: 'noodles',
    existingOfficialIds: ['noodles'],
    definition: '主打台式現炒炒麵之麵館或飯麵專賣店',
    assignmentCriteria: '炒麵為店家主力品項（早餐店附帶鐵板炒麵不強制計入）',
    matchedStores: ['六妹的店（炒飯炒麵專賣）', '地中海美食'],
    evidenceBasis: '六妹店名標示炒飯炒麵專賣；地中海美食學生食記明確提及炒麵為主力',
    openQuestions: '需實地確認兩家現行菜單品項與營業時間',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'noodles.pasta',
    label: '義大利麵',
    level: 'child',
    parentNodeId: 'noodles',
    existingOfficialIds: ['noodles', 'exotic'],
    definition: '主打各類醬汁義大利麵或義式焗烤麵之餐館',
    assignmentCriteria: '義大利麵為主要主餐系列（早餐店附帶一款肉醬麵不計入）',
    matchedStores: ['三米藍（Samira）'],
    evidenceBasis: '三米藍公開資料明確主打經典義大利麵（另待確認 CHEESE FUN／薩克廚房菜單）',
    openQuestions: '若實地確認 CHEESE FUN 或薩克廚房亦主打義麵，將有 ≥2 家穩定對應',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'taiwanese_snacks.dumpling_bao',
    label: '鍋貼／水餃／湯包',
    level: 'child',
    parentNodeId: 'taiwanese_snacks',
    existingOfficialIds: ['taiwanese_snacks'],
    definition: '主打鍋貼、水餃、抄手或小籠湯包之台式麵點小吃店',
    assignmentCriteria: '鍋貼、水餃或湯包為核心商品',
    matchedStores: ['八方雲集（嘉義中大店）', '傻師傅湯包（神農店）'],
    evidenceBasis: '八方雲集正式品項（鍋貼／水餃／抄手）＋傻師傅湯包（神農店）',
    openQuestions: '傻師傅湯包須實地確認目前是否仍在神農一街 9 號營業',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'taiwanese_snacks.luwei_salty_chicken',
    label: '滷味／鹹水雞',
    level: 'child',
    parentNodeId: 'taiwanese_snacks',
    existingOfficialIds: ['taiwanese_snacks'],
    definition: '主打現燙加熱滷味、冷滷或鹹水雞自選配料之小吃攤／店家',
    assignmentCriteria: '以滷味或鹹水雞為主要販售型態',
    matchedStores: ['不吃不可鹹水雞（民雄中正店）', '中正鹹水雞', '豪記滷味'],
    evidenceBasis: '大吃 2 家鹹水雞候選＋豪記滷味（共 3 家明確在地依據，中正晚餐／宵夜高頻品類）',
    openQuestions: '豪記滷味地址與營業狀態有跨來源衝突，待實地確認',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'exotic.western_steak',
    label: '西式簡餐／平價牛排',
    level: 'child',
    parentNodeId: 'exotic',
    existingOfficialIds: ['exotic'],
    definition: '主打平價牛排排餐、鐵板排餐或義歐西式簡餐之餐館',
    assignmentCriteria: '菜單以牛排排餐或西式簡餐為主軸',
    matchedStores: ['三米藍（Samira）', 'a咖美食平價牛排', '凱樂家牛排火鍋（中正大學店）'],
    evidenceBasis: '三米藍義歐簡餐、a咖平價牛排（2026-11 報導）及凱樂家排餐鐵板燒（共 3 家）',
    openQuestions: '請 PO 審核平價牛排歸屬此細分類，或未來獨立設為「排餐／鐵板」大類',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'cafe_dessert.cafe',
    label: '咖啡廳',
    level: 'child',
    parentNodeId: 'cafe_dessert',
    existingOfficialIds: ['cafe'],
    definition: '主打現煮咖啡、茶飲並具咖啡館空間型態之店家（對應既有穩定 ID cuisine:cafe）',
    assignmentCriteria: '以咖啡飲品與咖啡館型態為主',
    matchedStores: [
      '路易莎咖啡（嘉義中正大學門市）',
      '隱客廳（Ink Hall）',
      '中正大學湖畔咖啡（Poco A Poco）',
      '白色山茶 Coffee & Tea',
    ],
    evidenceBasis: '1 家正式咖啡廳＋ 3 家候選咖啡廳（共 4 家穩定在地依據）',
    openQuestions: '完美沿用既有穩定 ID `cuisine:cafe`，無歷史資料破壞',
    reviewStatus: 'pending_po_approval',
  },
  {
    nodeId: 'cafe_dessert.dessert',
    label: '甜點',
    level: 'child',
    parentNodeId: 'cafe_dessert',
    existingOfficialIds: ['dessert'],
    definition: '主打蛋糕、巴斯克、塔派、豆花或甜品之甜點專門店（對應既有穩定 ID cuisine:dessert）',
    assignmentCriteria: '甜點或甜品為核心販售商品（不含一般簡餐店附賣單一蛋塔／點心）',
    matchedStores: ['月亮與貓｜貓貓甜點店'],
    evidenceBasis:
      '月亮與貓甜點店（2026-07 評論確認抹茶巴斯克）；完整沿用既有穩定 ID `cuisine:dessert`',
    openQuestions: '未來實地補充中正周邊豆花／甜湯／甜點店後可直接歸入',
    reviewStatus: 'pending_po_approval',
  },
];

export const ALL_CUISINE_PROPOSAL_NODES: readonly CuisineCategoryProposalNode[] = [
  ...HIERARCHICAL_CUISINE_PARENTS,
  ...HIERARCHICAL_CUISINE_CHILDREN,
];

/**
 * Subcategories deliberately NOT created yet due to insufficient local evidence across the 48 stores.
 */
export const DEFERRED_CUISINE_SUBCATEGORIES: readonly DeferredCuisineSubcategoryNote[] = [
  {
    proposedLabel: '便當',
    parentNodeId: 'rice',
    reasonNotCreatedYet: '目前 48 家資料（15 正式 + 33 候選）中尚無已收錄之傳統便當／自助餐專賣店',
    triggerCondition: '實地補充 ≥2 家大吃／中吃／小吃便當自助餐店後再提報啟用',
  },
  {
    proposedLabel: '乾麵／湯麵',
    parentNodeId: 'noodles',
    reasonNotCreatedYet: '豪緯麵食館尚缺實地菜單明細，目前 48 家無足夠確認之傳統乾湯麵館依據',
    triggerCondition: '補齊豪緯麵食館及其他巷弄麵攤菜單後再提報啟用',
  },
  {
    proposedLabel: '拉麵',
    parentNodeId: 'noodles',
    reasonNotCreatedYet: '僅大四喜牛肉麵附帶厚切豬排拉麵，不為附帶品項建立獨立細分類',
    triggerCondition: '收錄 ≥2 家日式拉麵專賣店後再提報啟用',
  },
  {
    proposedLabel: '韓式／泰式／港式／美墨細分類',
    parentNodeId: 'exotic',
    reasonNotCreatedYet:
      '目前韓式（ㄎㄎ韓食）、泰式（洪媽媽）、港式（港飲港食）、美墨（食凡）各僅 1 家，拆太細易造成篩選空結果',
    triggerCondition: '單一國別料理累積 ≥2 家已確認穩定營運店家後再由 PO 審核拆出細分類',
  },
  {
    proposedLabel: '手搖飲／果汁細分類',
    parentNodeId: 'beverages',
    reasonNotCreatedYet: '目前僅鮮茶道與營業狀態待查之果真果汁，無須在飲料大類下強拆子類',
    triggerCondition: '補充大吃／中吃多家手搖飲與果汁專賣店後再評估',
  },
  {
    proposedLabel: '個人小火鍋／麻辣鍋／涮涮鍋細分類',
    parentNodeId: 'hotpot',
    reasonNotCreatedYet: '目前 5 家鍋物全屬平價個人小火鍋，大類「鍋物」已具同等篩選精準度',
    triggerCondition: '收錄不同型態鍋物（如涮涮鍋、共鍋麻辣鍋）後再評估細分',
  },
];

export interface RestaurantCuisineSuggestion {
  targetId: string;
  name: string;
  recordType: 'production' | 'candidate';
  /** Suggested top-level cuisine labels from the proposed local hierarchy (never guessed). */
  suggestedParents: readonly string[];
  /** Suggested optional subcategory labels (strictly pending PO approval; empty if unconfirmed or no subcategory). */
  suggestedSubcategories: readonly string[];
  /** Concrete factual clue supporting the suggestion. */
  evidence: string;
  /** What still needs field verification. */
  pendingQuestions: string;
  confidence: 'confirmed_clue' | 'partial_clue' | 'insufficient_needs_field';
}

/**
 * Honest, evidence-grounded preliminary cuisine suggestions for ALL 48 stores (15 production + 33 candidates).
 * Stores lacking real menu clues are explicitly marked `insufficient_needs_field` with ZERO guessing!
 */
export const RESTAURANT_CUISINE_SUGGESTIONS: readonly RestaurantCuisineSuggestion[] = [
  // --- Task 005 production restaurants ---
  {
    targetId: 'ccu-dachi-chiviens',
    name: '食凡（起點店）',
    recordType: 'production',
    suggestedParents: ['異國料理', '健康餐／輕食'],
    suggestedSubcategories: [],
    evidence:
      '公開品項含碗裝餐盒（Bowl）、墨西哥捲餅（Burrito）、沙拉盒（Salad）；蛋塔與氣泡飲屬附帶品項不額外分類',
    pendingQuestions: '實拍現場菜單確認主力餐盒系列；美墨目前僅 1 家暫不另建細分類',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-8way',
    name: '八方雲集（嘉義中大店）',
    recordType: 'production',
    suggestedParents: ['台式小吃'],
    suggestedSubcategories: ['鍋貼／水餃'],
    evidence: '公開品項以鍋貼、水餃、抄手、酸辣湯為主；既有正式標籤含麵食（noodles）副分類待核對',
    pendingQuestions: '實拍門市菜單確認嘉義中大店是否供應乾麵／麵食以決定是否保留麵類副分類',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-lamorning',
    name: '晨間廚房（民雄中正大學店）',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence:
      '連鎖早午餐店，公開品項含米香堡、陽光堡、輕食拼盤、吐司厚片（附賣炒泡麵／鍋燒意麵／義麵屬早餐附帶項，不增設多餘分類）',
    pendingQuestions: '實拍現場菜單確認最新店內價位與主力品項',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-morninghill',
    name: '早安山丘（嘉義中正大學店）',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: '連鎖早午餐品牌門市，營業時間每日 07:00–14:30',
    pendingQuestions: '實拍現場菜單補齊品項與店內實價',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-presotea',
    name: '鮮茶道（中正大學店）',
    recordType: 'production',
    suggestedParents: ['飲料'],
    suggestedSubcategories: [],
    evidence: '連鎖現萃茶手搖飲門市，公開品項含特等茶、奶霜、歐蕾系列',
    pendingQuestions: '實拍門市價目表確認店內實價與門牌號',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-luchu',
    name: '鹿初早午餐（Lu Chu Brunch）',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: '店名與公開品項含早午餐拼盤、燻雞千層燒、捲餅（附帶鹽水意麵屬早餐店附賣品項）',
    pendingQuestions: '實地確認神農一街門牌（17 或 19 號）與店內菜單實價',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-haowei',
    name: '豪緯麵食館',
    recordType: 'production',
    suggestedParents: ['麵類'],
    suggestedSubcategories: [],
    evidence: '店名明確為麵食館，但尚無公開菜單品項明細',
    pendingQuestions: '急需實地拍攝菜單確認是乾麵／湯麵、牛肉麵或炒麵，嚴禁預先猜測細分類',
    confidence: 'partial_clue',
  },
  {
    targetId: 'ccu-zhongchi-abao',
    name: 'A-bao 阿寶早午餐（民雄中正大學店）',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: '連鎖早午餐門市，公開品項含蛋餅、漢堡、鐵板炒麵',
    pendingQuestions: '實拍門市菜單確認店內實價與打烊時間（15:30 vs 16:00）',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-zhongchi-8guo',
    name: '8鍋臭臭鍋（民雄中正店）',
    recordType: 'production',
    suggestedParents: ['鍋物'],
    suggestedSubcategories: [],
    evidence: '連鎖平價個人小火鍋，公開品項含咖哩豬肉鍋、清膳牛肉鍋、咖哩鮮魚鍋',
    pendingQuestions: '實地確認店內實價及是否提供免費白飯／飲料／冰淇淋自助',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-zhongchi-samira',
    name: '三米藍（Samira）',
    recordType: 'production',
    suggestedParents: ['異國料理', '麵類'],
    suggestedSubcategories: ['義大利麵'],
    evidence: '公開資訊明確主打經典義大利麵、義式燉飯、法式歐姆飯、巧達鍋與蜜糖吐司',
    pendingQuestions: '實拍最新菜單確認是否同步複選「飯類」（燉飯／歐姆飯）及蜜糖吐司是否仍供應',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-xiaochi-caige',
    name: '財哥鹹酥雞',
    recordType: 'production',
    suggestedParents: ['炸物'],
    suggestedSubcategories: [],
    evidence: '公開品項為鹹酥雞、雞排、魷魚、雞軟骨、甜不辣、炸地瓜等台式炸物',
    pendingQuestions: '實地確認門牌（19 或 20 號）與現場夾取單價',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-xiaochi-123breakfast',
    name: '123活力早餐屋',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: '早餐屋門市（06:30–14:30），公開資料提及脆皮煎餃與炒麵',
    pendingQuestions: '實拍現場菜單確認完整早餐品項與店內實價',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-xiaochi-maixiangbao',
    name: '麥香堡早午餐',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: '店名明確為早午餐門市，尚無菜單明細與營業時間',
    pendingQuestions: '實地補齊營業時間與現場菜單價目',
    confidence: 'partial_clue',
  },
  {
    targetId: 'ccu-campus-louisa',
    name: '路易莎咖啡（嘉義中正大學門市）',
    recordType: 'production',
    suggestedParents: ['咖啡與甜點', '飲料'],
    suggestedSubcategories: ['咖啡廳'],
    evidence: '連鎖咖啡廳校內門市（咖啡、茶飲、輕食）',
    pendingQuestions: '確認校內門市最新菜單實價與寒暑假營業時段',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-ext-dasixi',
    name: '中正大四喜牛肉麵（旗艦店）',
    recordType: 'production',
    suggestedParents: ['麵類'],
    suggestedSubcategories: ['牛肉麵'],
    evidence: '公開食記明確主打大四喜牛肉麵、正宗牛肉麵（附帶豬排拉麵、流沙包不另拆細分類）',
    pendingQuestions: '實地確認 2026 最新菜單價格，並現場核對免費加湯／續麵／自助飲品是否維持',
    confidence: 'confirmed_clue',
  },

  // --- Candidates and Task 006 additions ---
  {
    targetId: 'cand-dachi-d416f317',
    name: '七里香（中正神農店）',
    recordType: 'candidate',
    suggestedParents: [],
    suggestedSubcategories: [],
    evidence: '目前候選檔僅有神農路宵夜時段（17:00–01:30/02:00）與電話，缺乏已查證菜單品項',
    pendingQuestions:
      '【待實地確認】需現場確認實際餐點類型（炸物／串燒／宵夜品項）、門牌座標與公休日，嚴禁猜測',
    confidence: 'insufficient_needs_field',
  },
  {
    targetId: 'ccu-dachi-guozhen',
    name: '果真現打真果汁（中正大學店）',
    recordType: 'production',
    suggestedParents: ['飲料'],
    suggestedSubcategories: [],
    evidence: '店名明確為現打果汁店',
    pendingQuestions: '外送頁曾顯示 2026-07-01 停業資訊，須先實地確認是否仍在營業',
    confidence: 'partial_clue',
  },
  {
    targetId: 'ccu-dachi-nanfang',
    name: '南方快炒',
    recordType: 'production',
    suggestedParents: ['熱炒／合菜'],
    suggestedSubcategories: [],
    evidence: '店名與 2016 歷史食記線索指向快炒',
    pendingQuestions: '缺乏近期營運證據與門牌，須實地確認是否仍存在及實際菜色（是否含炒飯炒麵）',
    confidence: 'partial_clue',
  },
  {
    targetId: 'ccu-dachi-inkhall',
    name: '隱客廳（Ink Hall）',
    recordType: 'production',
    suggestedParents: ['咖啡與甜點'],
    suggestedSubcategories: ['咖啡廳'],
    evidence: '2023 食記與咖啡廳名錄皆標示為咖啡館（低消一杯飲料）',
    pendingQuestions: '解決位置衝突（神農一街 20 號 vs 裕農路舊點），確認 2026 營業時段與餐點內容',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-xiaochi-haoji-small',
    name: '豪記魯味（小吃）',
    recordType: 'production',
    suggestedParents: ['台式小吃'],
    suggestedSubcategories: ['滷味'],
    evidence: '店名明確為滷味店',
    pendingQuestions:
      '多來源地址與營運狀態衝突（升學路 vs 神農一街 vs 商工登記非營業），須先實地確認是否營業',
    confidence: 'partial_clue',
  },
  {
    targetId: 'ccu-dachi-banyan',
    name: '榕樹下古早味香菇肉羹麵',
    recordType: 'production',
    suggestedParents: ['麵類', '飯類'],
    suggestedSubcategories: ['乾麵／湯麵'],
    evidence: '2026-10 店內菜單',
    pendingQuestions: '確認公休日',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-xiaochi-honest-pot',
    name: '誠石火鍋（民雄中正大學店）',
    recordType: 'production',
    suggestedParents: ['鍋物'],
    suggestedSubcategories: [],
    evidence: '店名與 OSM / Foodpanda 頁面確認為火鍋店',
    pendingQuestions: '確認每週時段',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-xiaochi-baitian',
    name: '百田中西式早午餐',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: '店名明確標示中西式早午餐',
    pendingQuestions: '實地確認近期營運狀態、營業時間與店內菜單實價',
    confidence: 'partial_clue',
  },
  {
    targetId: 'ccu-dachi-haoji-large',
    name: '豪記滷味（大吃）',
    recordType: 'production',
    suggestedParents: ['台式小吃'],
    suggestedSubcategories: ['滷味'],
    evidence: '團隊區分大吃與小吃分店',
    pendingQuestions: '確認神農路攤位',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-on_campus-lake',
    name: '湖畔咖啡',
    recordType: 'production',
    suggestedParents: ['咖啡與甜點'],
    suggestedSubcategories: ['咖啡廳'],
    evidence: '校內咖啡館（統編 99943278 / GOMAJI），營業含午晚餐正餐時段',
    pendingQuestions: '確認 2026 學期最新菜單是否兼售飯麵簡餐及寒暑假營業狀況',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-extended_area-jin21',
    name: '21金小火鍋（民雄中正店）',
    recordType: 'production',
    suggestedParents: ['鍋物'],
    suggestedSubcategories: [],
    evidence: '連鎖平價小火鍋品牌',
    pendingQuestions: '三興路 103 號生活圈邊界待 PO 確認，並補齊營業時間、實價與免費自助項',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'cand-dachi-c557ff18',
    name: '阿基鍋燒麵（中正大學店）',
    recordType: 'candidate',
    suggestedParents: ['麵類'],
    suggestedSubcategories: ['鍋燒麵'],
    evidence: '店名與 Uber Eats 餐點線索明確為主打鍋燒意麵／烏龍麵',
    pendingQuestions: '富農路生活圈邊界待 PO 確認，並核對週六是否營業與店內實價',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-sufood',
    name: '蔬芙 Sufood Salad（中正店）',
    recordType: 'production',
    suggestedParents: ['健康餐／輕食'],
    suggestedSubcategories: [],
    evidence: '店名 Sufood Salad 與 iCHEF 雲端點餐頁確認為大吃健康輕食沙拉店',
    pendingQuestions: '實地確認精確座標、最新現場菜單實價與是否提供蔬食主餐',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-zaosan',
    name: '早叄早午餐',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: '店名與 iCHEF / Google 商家確認為早午餐店（08:00–14:30）',
    pendingQuestions: '實地確認精確座標、固定公休日與店內菜單實價',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-sake',
    name: '薩克廚房',
    recordType: 'production',
    suggestedParents: ['異國料理'],
    suggestedSubcategories: [],
    evidence: 'iCHEF 與 Google 公開資訊標示為大吃簡餐／異國料理，尚無具體菜單細項',
    pendingQuestions: '實拍現場菜單確認主力為義大利麵、飯食簡餐或西式排餐後再定細分類',
    confidence: 'partial_clue',
  },
  {
    targetId: 'ccu-dachi-korean',
    name: 'ㄎㄎ韓食（ㅋㅋ한식）',
    recordType: 'production',
    suggestedParents: ['異國料理'],
    suggestedSubcategories: [],
    evidence: '店名明確標示韓食；目前韓式僅此 1 家暫不另拆細分類',
    pendingQuestions: '外送已停止接單，須實地確認神農路 71 號門市是否仍在營業與現行菜單',
    confidence: 'partial_clue',
  },
  {
    targetId: 'ccu-dachi-don',
    name: '丼飽處 × 味自慢',
    recordType: 'production',
    suggestedParents: ['飯類'],
    suggestedSubcategories: ['丼飯／蓋飯', '咖哩飯'],
    evidence: '店名與公開食記明確提及丼飯、咖哩飯（另提及免費湯品飲料待實地核對）',
    pendingQuestions: '實地確認精確座標、最新店內實價，並現場核對免費續湯／免費飲料條件',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'cand-dachi-018c5335',
    name: 'ChillBowl 笑杯',
    recordType: 'candidate',
    suggestedParents: ['健康餐／輕食'],
    suggestedSubcategories: [],
    evidence: 'iCHEF 與 Google 公開資訊確認為大吃輕食碗裝餐盒（Bowl）',
    pendingQuestions: '實地確認座標、現場實價與下午 11:30–20:00 是否全程持續供餐',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-six',
    name: '六妹的店（炒飯炒麵專賣）',
    recordType: 'production',
    suggestedParents: ['飯類', '麵類'],
    suggestedSubcategories: ['炒飯', '炒麵'],
    evidence: '店名明確標示炒飯炒麵專賣',
    pendingQuestions: '確認神農路 135 號實際攤位／店面位置、週日是否公休與店內實價',
    confidence: 'confirmed_clue',
  },

  {
    targetId: 'ccu-dachi-saltchicken',
    name: '中正鹹水雞',
    recordType: 'production',
    suggestedParents: ['台式小吃'],
    suggestedSubcategories: ['鹹水雞'],
    evidence: '店名與 Google 公開商家確認為夜間鹹水雞（17:30–00:00）',
    pendingQuestions: '確認神農路 135 號夜間攤位精確位置、現場單價與現行公休日',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-a-steak',
    name: 'a咖美食平價牛排',
    recordType: 'production',
    suggestedParents: ['異國料理'],
    suggestedSubcategories: ['西式排餐／牛排'],
    evidence:
      '自由時報 2026-11-17 報導確認為神農路平價牛排（報導提及免費加麵與濃湯飲料自助待現場查證）',
    pendingQuestions: '補齊神農路確切門牌與座標，現場確認最新菜單實價與加麵／自助吧規則',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-med',
    name: '地中海美食',
    recordType: 'production',
    suggestedParents: ['飯類', '麵類'],
    suggestedSubcategories: ['炒麵'],
    evidence: '公開學生食記提及炒麵與無刺虱目魚簡餐（尚缺確切門牌）',
    pendingQuestions: '補齊神農路門牌與座標，現場確認簡餐飯類與炒麵加麵是否為免費',
    confidence: 'partial_clue',
  },
  {
    targetId: 'ccu-dachi-hongthai',
    name: '洪媽媽泰式簡餐（棋食饗樂）',
    recordType: 'production',
    suggestedParents: ['異國料理'],
    suggestedSubcategories: [],
    evidence: '店名與 yingoyingo 食記確認為泰式簡餐；泰式目前僅 1 家暫不另建細分類',
    pendingQuestions: '實地確認神農路 186 巷精確座標、最新菜單實價與現行營業時間',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'cand-dachi-b3c21684',
    name: '鍋序',
    recordType: 'candidate',
    suggestedParents: ['鍋物'],
    suggestedSubcategories: [],
    evidence: '店名明確為風味小火鍋',
    pendingQuestions: '確認神農路 186 巷現行營業狀態、營業時間、座標與店內實價',
    confidence: 'partial_clue',
  },
  {
    targetId: 'cand-dachi-88555464',
    name: '港飲港食',
    recordType: 'candidate',
    suggestedParents: ['異國料理'],
    suggestedSubcategories: [],
    evidence:
      'Uber Eats 公開品項線索含冰火菠蘿油、咖哩魚蛋、叉燒炒麵（港式宵夜）；港式目前僅 1 家暫不另拆細分類',
    pendingQuestions: '實地確認神農一街座標、現場菜單實價與 17:30–01:00 實際供餐截止時間',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-master',
    name: '傻師傅湯包（神農店）',
    recordType: 'production',
    suggestedParents: ['台式小吃'],
    suggestedSubcategories: ['湯包'],
    evidence: '店名明確為湯包店',
    pendingQuestions: '食記年代較早，須優先實地確認是否仍營業及現行營業時間與價格',
    confidence: 'partial_clue',
  },
  {
    targetId: 'ccu-dachi-jianong',
    name: '嘉農小館',
    recordType: 'production',
    suggestedParents: [],
    suggestedSubcategories: [],
    evidence: '僅見於 FooTinder 公開名錄（神農一街 13 號），完全缺乏菜單與料理類型線索',
    pendingQuestions: '【待實地確認】需現場確認是否仍在營業、實際料理類型與菜單，嚴禁憑店名猜測',
    confidence: 'insufficient_needs_field',
  },
  {
    targetId: 'ccu-dachi-camellia',
    name: '白色山茶 Coffee & Tea',
    recordType: 'production',
    suggestedParents: ['咖啡與甜點', '飲料'],
    suggestedSubcategories: ['咖啡廳'],
    evidence: '店名 Coffee & Tea 與 iCHEF 雲端點餐確認為咖啡茶飲館',
    pendingQuestions: '實地確認神農二街座標、最新價目與是否供應甜點',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-zhongchi-cheese-fun',
    name: '即食樂',
    recordType: 'production',
    suggestedParents: [],
    suggestedSubcategories: [],
    evidence: '裕農路 187 號 Google 商家資訊有電話與營業時間，但缺乏具體菜單品項線索',
    pendingQuestions:
      '【待實地確認】店名含 CHEESE 但未查證菜單（可能為義大利麵／焗烤／西式簡餐），須實拍菜單確認後再分類',
    confidence: 'insufficient_needs_field',
  },
  {
    targetId: 'ccu-dachi-hydra',
    name: '伊卓島',
    recordType: 'production',
    suggestedParents: [],
    suggestedSubcategories: [],
    evidence: 'GOMAJI 文章提及為中吃裕農一街簡餐，但缺乏現行菜單與明確主餐分類線索',
    pendingQuestions: '【待實地確認】須現場確認主力屬飯類簡餐、異國簡餐或麵類，嚴禁憑名稱猜測',
    confidence: 'insufficient_needs_field',
  },
  {
    targetId: 'ccu-dachi-simple-fit',
    name: 'Simple Fit 簡單瘦．健身餐',
    recordType: 'production',
    suggestedParents: ['健康餐／輕食'],
    suggestedSubcategories: [],
    evidence: '店名與公司登記（佳人健身餐飲）明確為健康健身餐盒',
    pendingQuestions: '實地確認裕農一街 9 號座標與現場菜單實價',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'cand-dachi-147a2fd0',
    name: '早餐好樂（中正大學店）',
    recordType: 'candidate',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: '店名與營業時間（07:30–14:00）明確為早午餐店',
    pendingQuestions: '富農路生活圈邊界待 PO 確認，並補齊座標與店內菜單實價',
    confidence: 'confirmed_clue',
  },

  {
    targetId: 'ccu-dachi-shennong',
    name: '神農美食坊',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: 'OpenStreetMap（店點 2022-02-05）、財政部稅籍 40944315',
    pendingQuestions: '核對最新現場品項',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-extended_area-veggie-house',
    name: '蔬香是家',
    recordType: 'production',
    suggestedParents: ['健康餐／輕食'],
    suggestedSubcategories: [],
    evidence: 'OpenStreetMap（店點 2026-07-19）、財政部稅籍 92397387',
    pendingQuestions: '核對最新現場品項',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-pinwei',
    name: '品味香快炒',
    recordType: 'production',
    suggestedParents: ['熱炒／合菜'],
    suggestedSubcategories: [],
    evidence: 'OpenStreetMap（店點 2026-07-19）、財政部稅籍 34956236',
    pendingQuestions: '核對最新現場品項',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-zhongchi-taro',
    name: '花圓巧芋',
    recordType: 'production',
    suggestedParents: ['咖啡與甜點'],
    suggestedSubcategories: [],
    evidence: 'OpenStreetMap（店點 2026-07-19）、財政部稅籍 25775000',
    pendingQuestions: '核對最新現場品項',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-yang',
    name: '楊家豆漿',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: 'OpenStreetMap（店點 2026-04-02）、財政部稅籍 94282755',
    pendingQuestions: '核對最新現場品項',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-xiansheng',
    name: '鮮盛食堂',
    recordType: 'production',
    suggestedParents: ['飯類'],
    suggestedSubcategories: ['炒飯'],
    evidence: '門市菜單及團隊查核',
    pendingQuestions: '留意門市菜單更新',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-lanjie',
    name: '蘭姐手工水餃',
    recordType: 'production',
    suggestedParents: ['台式小吃'],
    suggestedSubcategories: ['鍋貼／水餃'],
    evidence: '門市菜單及團隊查核',
    pendingQuestions: '留意門市菜單更新',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'cand-dachi-amina',
    name: 'Amina’s Kitchen',
    recordType: 'candidate',
    suggestedParents: ['異國料理'],
    suggestedSubcategories: [],
    evidence: '門市菜單與團隊查核',
    pendingQuestions: '補站內地圖座標',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'cand-dachi-haoweixuan',
    name: '好味軒廚房',
    recordType: 'candidate',
    suggestedParents: ['飯類'],
    suggestedSubcategories: [],
    evidence: '門市菜單與團隊查核',
    pendingQuestions: '補站內地圖座標',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'cand-dachi-fuchengwu',
    name: '富成屋拉麵',
    recordType: 'candidate',
    suggestedParents: ['麵類'],
    suggestedSubcategories: [],
    evidence: '門市菜單與團隊查核',
    pendingQuestions: '補站內地圖座標',
    confidence: 'confirmed_clue',
  },
  {
    targetId: 'ccu-dachi-igabi',
    name: 'i嘎嗶複合式餐廳',
    recordType: 'production',
    suggestedParents: ['早餐／早午餐'],
    suggestedSubcategories: [],
    evidence: 'OpenStreetMap（店點 2026-04-02）、財政部稅籍 40923579',
    pendingQuestions: '核對最新現場品項',
    confidence: 'confirmed_clue',
  },
];

const SUGGESTION_BY_ID = new Map<string, RestaurantCuisineSuggestion>(
  RESTAURANT_CUISINE_SUGGESTIONS.map((s) => [s.targetId, s]),
);

export function getCuisineSuggestionForTarget(
  targetId: string,
): RestaurantCuisineSuggestion | undefined {
  return SUGGESTION_BY_ID.get(targetId);
}

/**
 * Pure future search matching contract for hierarchical cuisine selection (Section 3):
 * - Selecting ONLY a parent node (e.g. `noodles`) matches restaurants tagged with `noodles` OR any child (`noodles.*`).
 * - Selecting a specific child node (e.g. `noodles.beef_noodle`) narrows to restaurants having that exact child.
 * - Selecting multiple children under the same parent (e.g. `noodles.beef_noodle`, `noodles.pot_noodle`) matches if ANY child matches (OR).
 * - Selecting a parent NEVER forces choosing a child; if both a parent and some of its children are passed, explicit children take precedence for narrowing under that parent.
 * - Across different selected parents, a restaurant matches if it satisfies ANY selected cuisine branch (OR across cuisine filter chips), while combining with student/special/time filters via AND.
 */
export function matchHierarchicalCuisineQuery(
  restaurantCuisineNodes: readonly string[],
  selectedQueryNodes: readonly string[],
): boolean {
  if (selectedQueryNodes.length === 0) return true;
  if (restaurantCuisineNodes.length === 0) return false;

  const restSet = new Set(restaurantCuisineNodes);

  // Group selected nodes by top-level parent
  const childrenByParent = new Map<string, Set<string>>();
  const selectedParents = new Set<string>();

  for (const node of selectedQueryNodes) {
    const dotIdx = node.indexOf('.');
    if (dotIdx === -1) {
      selectedParents.add(node);
    } else {
      const parent = node.slice(0, dotIdx);
      let set = childrenByParent.get(parent);
      if (!set) {
        set = new Set();
        childrenByParent.set(parent, set);
      }
      set.add(node);
    }
  }

  // Evaluate each selected parent / child group (OR across selected cuisine options)
  const allActiveParents = new Set<string>([...selectedParents, ...childrenByParent.keys()]);
  for (const parent of allActiveParents) {
    const explicitChildren = childrenByParent.get(parent);
    if (explicitChildren && explicitChildren.size > 0) {
      // Narrowed to explicit children (OR among sibling children)
      for (const child of explicitChildren) {
        if (restSet.has(child)) return true;
      }
    } else {
      // Parent-only selection -> matches parent itself OR any child `parent.*`
      for (const rNode of restSet) {
        if (rNode === parent || rNode.startsWith(`${parent}.`)) return true;
      }
    }
  }

  return false;
}

/**
 * Internal Data Completeness Level (Level 1 / 2 / 3) — Section 4.
 * Strictly an INTERNAL fieldwork progress & maintenance indicator,
 * NEVER a public restaurant rating or recommendation score!
 */
export type DataCompletenessLevel =
  '未達 Level 1' | 'Level 1 基本收錄' | 'Level 2 學生實用資訊' | 'Level 3 深度資訊';

export interface CompletenessEvaluation {
  level: DataCompletenessLevel;
  missingForNextLevel: string[];
  humanPriorityFocus: string[];
}

export function evaluateProductionCompleteness(r: Restaurant): CompletenessEvaluation {
  const hasBasicName = Boolean(r.name);
  const hasBasicLocation = Boolean(r.address && r.coordinates);
  const hasBasicCuisine = (r.tags?.cuisines.length ?? 0) > 0 || r.cuisineTypes.length > 0;
  const hasBasicStatus = r.operatingStatus !== 'unverified';
  const hasBasicSource = r.provenance.sources.length > 0;

  const meetsL1 =
    hasBasicName && hasBasicLocation && hasBasicCuisine && hasBasicStatus && hasBasicSource;

  const hasPublicPrice = Boolean(getPublicMealRange(r));
  const hasVerifiedHours = r.openingHours?.status === 'verified';
  const hasMenuPhoto = (r.menu?.menuPhotos?.length ?? 0) > 0;
  const hasStudentOrSpecialChecked =
    (r.tags?.features?.length ?? 0) > 0 ||
    r.groupDining?.status === 'suitable' ||
    r.groupDining?.status === 'limited' ||
    r.groupDining?.status === 'unsuitable';
  const hasAddressConflict = r.provenance.fieldSources?.address?.verificationStatus === 'conflict';

  const humanFocus: string[] = [];
  if (!hasPublicPrice) humanFocus.push('確認店內實際消費區間');
  if (!hasMenuPhoto) humanFocus.push('拍攝店內菜單照片');
  if (!hasVerifiedHours) {
    humanFocus.push(
      r.openingHours?.status === 'conflict' ? '核對營業時間跨來源衝突' : '補齊現場營業與供餐時間',
    );
  }
  if (hasAddressConflict) humanFocus.push('核對門牌地址衝突');
  if (!hasStudentOrSpecialChecked) humanFocus.push('確認學生福利特色／多人聚餐／寒暑假營業');

  if (!meetsL1) {
    const missingL1: string[] = [];
    if (!hasBasicLocation) missingL1.push('缺地址或座標');
    if (!hasBasicCuisine) missingL1.push('缺料理分類');
    if (!hasBasicStatus) missingL1.push('營運狀態待確認');
    if (!hasBasicSource) missingL1.push('缺資料來源');
    return {
      level: '未達 Level 1',
      missingForNextLevel: missingL1,
      humanPriorityFocus: [...missingL1, ...humanFocus],
    };
  }

  const meetsL2 =
    hasPublicPrice &&
    hasVerifiedHours &&
    hasMenuPhoto &&
    !hasAddressConflict &&
    hasStudentOrSpecialChecked;

  if (!meetsL2) {
    return {
      level: 'Level 1 基本收錄',
      missingForNextLevel: humanFocus,
      humanPriorityFocus: humanFocus,
    };
  }

  const hasVerifiedMenuItems =
    r.menu?.items.some((i) => i.verificationStatus === 'field_verified' && i.price !== null) ??
    false;
  const hasFoodPhoto = r.photos.some((p) => p.type === 'food');
  const meetsL3 = hasVerifiedMenuItems && hasFoodPhoto;

  if (!meetsL3) {
    const missingL3: string[] = [];
    if (!hasVerifiedMenuItems) missingL3.push('結構化已查證菜單（平常用餐逐步補）');
    if (!hasFoodPhoto) missingL3.push('實拍餐點照／用餐經驗（逐步補）');
    return {
      level: 'Level 2 學生實用資訊',
      missingForNextLevel: missingL3,
      humanPriorityFocus: ['Level 2 已達成；Level 3 於日常用餐逐步補充即可'],
    };
  }

  return {
    level: 'Level 3 深度資訊',
    missingForNextLevel: [],
    humanPriorityFocus: ['定期複查價位與寒暑假營業即可'],
  };
}

export function evaluateCandidateCompleteness(c: CandidateRestaurantEntry): CompletenessEvaluation {
  const missingL1: string[] = [];
  const humanFocus: string[] = [];

  if (!c.coordinates) {
    missingL1.push('缺實地座標定位');
    humanFocus.push('實地確認巷弄位置與門牌');
  }
  if (!c.knownInfo?.addressHint || /缺|待|一帶/.test(c.knownInfo.addressHint)) {
    missingL1.push('缺確實門牌');
    if (!humanFocus.includes('實地確認巷弄位置與門牌')) {
      humanFocus.push('確認確實門牌地址');
    }
  }
  if (c.status === 'pending_operating_status' || c.status === 'conflict') {
    missingL1.push('營運狀態／來源衝突待核對');
    humanFocus.push('現場確認營業狀態與來源衝突');
  }
  const suggestion = c.candidateId ? getCuisineSuggestionForTarget(c.candidateId) : undefined;
  if (!suggestion || suggestion.suggestedParents.length === 0) {
    missingL1.push('缺確認料理分類');
    humanFocus.push('確認料理分類');
  }

  humanFocus.push('拍攝店內菜單並確認店內消費區間');

  return {
    level: '未達 Level 1',
    missingForNextLevel: missingL1.length > 0 ? missingL1 : ['待補 Level 1 查證後申請收錄'],
    humanPriorityFocus: humanFocus,
  };
}
