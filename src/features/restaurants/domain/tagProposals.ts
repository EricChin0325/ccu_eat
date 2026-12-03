import { DEFERRED_CUISINE_SUBCATEGORIES } from '../data/cuisineTaxonomy.ts';
import { TAG_DICTIONARY_METADATA } from '../data/tagDictionary.ts';

export type FieldworkTagGroup =
  | '食物種類大類'
  | '食物種類細分類'
  | '食物種類細分類（提案）'
  | '學生需求'
  | '適合用餐時段'
  | '特殊需求'
  | '既有保留／隱藏標籤'
  | '已駁回／既有替代紀錄'
  | '系統動態屬性';

export const FIELDWORK_TAG_GROUPS: readonly FieldworkTagGroup[] = [
  '食物種類大類',
  '食物種類細分類',
  '食物種類細分類（提案）',
  '學生需求',
  '適合用餐時段',
  '特殊需求',
  '既有保留／隱藏標籤',
  '已駁回／既有替代紀錄',
  '系統動態屬性',
];

export type TagProposalDecisionStatus =
  | 'approved'
  | 'rejected'
  | 'reused_existing'
  | 'deferred_coarse_veg'
  | 'structured_field_transport'
  | 'pending_po_approval';

export interface TagProposalEntry {
  proposalId: string;
  label: string;
  legacyGroup: string;
  definition: string;
  assignmentCriteria: string;
  synonyms: readonly string[];
  applicableScenarios: string;
  isDynamicAttribute: false;
  reviewStatus: TagProposalDecisionStatus;
  /** Official controlled tag ID or structured field path when approved / reused / mapped. */
  mappedTarget: string | null;
  decisionDate: string;
  decisionNote: string;
}

export interface DynamicAttributeEntry {
  label: string;
  category: '系統動態屬性（禁止建為靜態標籤）';
  definition: string;
  computedFrom: string;
  isDynamicAttribute: true;
}

/**
 * 6 dynamic runtime properties that MUST NEVER be stored as static manual tags.
 */
export const DYNAMIC_SYSTEM_ATTRIBUTES: readonly DynamicAttributeEntry[] = [
  {
    label: '目前營業中',
    category: '系統動態屬性（禁止建為靜態標籤）',
    definition: '依當前台北時間（Asia/Taipei）即時推算店家此刻是否營業',
    computedFrom: 'openingHours + operatingStatus + 系統時間',
    isDynamicAttribute: true,
  },
  {
    label: '百元內',
    category: '系統動態屬性（禁止建為靜態標籤）',
    definition: '一般一餐消費或單品店內實價低於 100 元',
    computedFrom: 'pricing.typicalMealRange / pricing.minItemPrice',
    isDynamicAttribute: true,
  },
  {
    label: '符合指定預算',
    category: '系統動態屬性（禁止建為靜態標籤）',
    definition: '消費區間落在使用者篩選之預算範圍內',
    computedFrom: 'pricing.typicalMealRange + 使用者篩選條件',
    isDynamicAttribute: true,
  },
  {
    label: '距離最近',
    category: '系統動態屬性（禁止建為靜態標籤）',
    definition: '依使用者選擇出發點或校園地標即時計算直線／路網距離',
    computedFrom: 'coordinates + 校園地標座標',
    isDynamicAttribute: true,
  },
  {
    label: '交通時間最短',
    category: '系統動態屬性（禁止建為靜態標籤）',
    definition: '依步行／電動腳踏車／機車速度推算所需移動分鐘數',
    computedFrom: 'coordinates + transport',
    isDynamicAttribute: true,
  },
  {
    label: '符合個人偏好',
    category: '系統動態屬性（禁止建為靜態標籤）',
    definition: '於本機 LocalStorage 依個人偏好即時排序加權',
    computedFrom: '未來 Task 004 本機個人化排序引擎',
    isDynamicAttribute: true,
  },
];

/**
 * Complete governance audit log of all 38 Task 002.3 tag proposals after PO review (2026-12-02):
 * - 6 approved -> added to official `FEATURE_TAG_DICTIONARY` (definitions approved; NOT auto-applied to any store)
 * - 16 rejected -> archived decision record, removed from daily manual survey burden
 * - 11 reused_existing -> reuse existing official tags & IDs without duplication
 * - 2 deferred_coarse_veg -> temporarily keep coarse `flavor:vegetarian_friendly` without splitting vegan/ovo-lacto
 * - 3 structured_field_transport -> reuse existing structured `transport.*` fields without duplicating static tags
 * Total = 6 + 16 + 11 + 2 + 3 = 38.
 */
export const STUDENT_TAG_PROPOSALS: readonly TagProposalEntry[] = [
  // --- 6 PO-Approved Proposals (now official `feature:*` tags) ---
  {
    proposalId: 'prop-student-large-portion',
    label: '份量大',
    legacyGroup: '學生需求',
    definition: '主餐份量明顯偏大，一般食量學生單點即可吃飽甚至有剩',
    assignmentCriteria: '須由實際用餐經驗或明確份量標示支持，可於平常用餐逐步補充，不得臆測',
    synonyms: ['大份量', '吃得飽', '份量足'],
    applicableScenarios: '運動後、高食量學生正餐',
    isDynamicAttribute: false,
    reviewStatus: 'approved',
    mappedTarget: 'feature:large_portion',
    decisionDate: '2026-12-02',
    decisionNote:
      'PO 核准新增為正式標籤（B. 學生需求）；尚未自動套用至任何餐廳，平常用餐逐步補充。',
  },
  {
    proposalId: 'prop-student-free-rice',
    label: '免費加飯',
    legacyGroup: '學生需求',
    definition: '店家明確提供免費增加白飯或免費續飯服務',
    assignmentCriteria: '須由店內公告、菜單文字或現場詢問確認，並於備註註明限制條件',
    synonyms: ['免費續飯', '白飯吃到飽', '加飯不加價'],
    applicableScenarios: '高食量學生省錢吃飽',
    isDynamicAttribute: false,
    reviewStatus: 'approved',
    mappedTarget: 'feature:free_rice_refill',
    decisionDate: '2026-12-02',
    decisionNote: 'PO 核准新增為正式標籤（B. 學生需求）；尚未自動套用至任何餐廳。',
  },
  {
    proposalId: 'prop-student-free-noodles',
    label: '免費續麵',
    legacyGroup: '學生需求',
    definition: '店家明確提供免費加麵或續麵一次以上',
    assignmentCriteria: '須有店內公告、菜單文字或現場確認，並註明限制條件',
    synonyms: ['免費加麵', '加麵不加價'],
    applicableScenarios: '麵食愛好者、高食量正餐',
    isDynamicAttribute: false,
    reviewStatus: 'approved',
    mappedTarget: 'feature:free_noodle_refill',
    decisionDate: '2026-12-02',
    decisionNote: 'PO 核准新增為正式標籤（B. 學生需求）；尚未自動套用至任何餐廳。',
  },
  {
    proposalId: 'prop-student-free-soup',
    label: '免費續湯',
    legacyGroup: '學生需求',
    definition: '內用提供免費自助湯品或可免費續加清湯',
    assignmentCriteria: '現場確認設有免費自助湯桶或店家明確提供免費續湯',
    synonyms: ['免費附湯', '自助湯品', '熱湯喝到飽'],
    applicableScenarios: '內用省錢搭配、天冷暖胃',
    isDynamicAttribute: false,
    reviewStatus: 'approved',
    mappedTarget: 'feature:free_soup_refill',
    decisionDate: '2026-12-02',
    decisionNote: 'PO 核准新增為正式標籤（B. 學生需求）；尚未自動套用至任何餐廳。',
  },
  {
    proposalId: 'prop-student-free-drink',
    label: '提供免費飲料',
    legacyGroup: '學生需求',
    definition: '內用提供免費自助紅茶、麥茶、冬瓜茶或飲料機暢飲（純白開水不計入）',
    assignmentCriteria: '實地確認店內設有免費自助飲品區或隨餐免費附飲料',
    synonyms: ['免費紅茶', '飲料喝到飽', '內用免費飲品'],
    applicableScenarios: '內用正餐省飲料費',
    isDynamicAttribute: false,
    reviewStatus: 'approved',
    mappedTarget: 'feature:free_drink',
    decisionDate: '2026-12-02',
    decisionNote: 'PO 核准新增為正式標籤（B. 學生需求）；尚未自動套用至任何餐廳。',
  },
  {
    proposalId: 'prop-occ-vacation-open',
    label: '寒暑假營業',
    legacyGroup: '用餐情境',
    definition: '寒假或暑假期間仍維持固定營業（非整段寒暑假店休）',
    assignmentCriteria: '須記錄查證年度、寒／暑假期間與查證依據，不得永久假設照常營業',
    synonyms: ['寒暑假有開', '暑期營業', '寒假營業'],
    applicableScenarios: '暑修、研究生寒暑假留校覓食',
    isDynamicAttribute: false,
    reviewStatus: 'approved',
    mappedTarget: 'feature:open_during_vacations',
    decisionDate: '2026-12-02',
    decisionNote:
      'PO 核准新增為正式標籤（D. 特殊需求）；須保存年度／期間與依據，尚未套用至任何餐廳。',
  },

  // --- 16 PO-Rejected Proposals (Archived decision record; excluded from daily survey) ---
  {
    proposalId: 'prop-student-discount',
    label: '學生優惠',
    legacyGroup: '學生需求',
    definition: '出示學生證享折扣或特餐優惠',
    assignmentCriteria: '時效性高、長期維護成本過大',
    synonyms: ['中正學生證優惠', '特約商店', '學生折扣'],
    applicableScenarios: '不納入首版固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：特約／優惠變動頻繁且維護負擔高，移出日常調查表，僅留決策紀錄。',
  },
  {
    proposalId: 'prop-env-ac',
    label: '有冷氣',
    legacyGroup: '店內環境',
    definition: '內用空間配備空調冷氣設備',
    assignmentCriteria: 'Google Maps 已具環境資訊，不列 CCU Eats 逐家必查',
    synonyms: ['冷氣開放', '室內空調'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：降低人工蒐集與維護負擔，移出日常調查表。',
  },
  {
    proposalId: 'prop-env-power-outlet',
    label: '提供插座',
    legacyGroup: '店內環境',
    definition: '內用座位區提供顧客使用之電源插座',
    assignmentCriteria: '屬咖啡廳少數細項，不列全體店家調查',
    synonyms: ['有插座', '可充電'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：降低人工蒐集負擔，必要時可於人工備註補充。',
  },
  {
    proposalId: 'prop-env-wifi',
    label: '提供 Wi-Fi',
    legacyGroup: '店內環境',
    definition: '店內提供顧客免費無線網路',
    assignmentCriteria: '變動高且與核心找餐區隔弱',
    synonyms: ['免費Wi-Fi', '無線網路'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：降低人工蒐集與維護負擔，移出日常調查表。',
  },
  {
    proposalId: 'prop-env-study-friendly',
    label: '適合讀書',
    legacyGroup: '店內環境',
    definition: '環境適合久坐讀書',
    assignmentCriteria: '高度主觀且查證成本高',
    synonyms: ['適合用電腦', '讀書咖啡廳', '不限時讀書'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：主觀性高且查證門檻重，移出日常調查表。',
  },
  {
    proposalId: 'prop-env-dine-in',
    label: '提供內用座位',
    legacyGroup: '店內環境',
    definition: '店家提供實體內用桌椅',
    assignmentCriteria: '大多數餐廳皆有內用，區隔度不足',
    synonyms: ['可內用', '有座位'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：區隔度不足，純外帶攤位於備註說明即可。',
  },
  {
    proposalId: 'prop-env-restroom',
    label: '有洗手間',
    legacyGroup: '店內環境',
    definition: '店內提供顧客使用之洗手間',
    assignmentCriteria: 'Google Maps 已有相關資訊，不重複人工調查',
    synonyms: ['有廁所', '洗手間'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：降低人工蒐集負擔，移出日常調查表。',
  },
  {
    proposalId: 'prop-occ-takeout',
    label: '可外帶',
    legacyGroup: '用餐情境',
    definition: '店家提供餐點打包外帶服務',
    assignmentCriteria: '中正周邊幾乎所有店家皆可外帶，區隔度低',
    synonyms: ['外帶', '打包'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：幾乎全區通用、區隔度低，移出日常調查表。',
  },
  {
    proposalId: 'prop-occ-preorder',
    label: '可預訂',
    legacyGroup: '用餐情境',
    definition: '支援電話或線上點餐預訂',
    assignmentCriteria: '既有電話與線上點餐連結欄位已涵蓋',
    synonyms: ['可先訂餐', '線上點餐', '電話預訂', '可訂位'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：移出日常調查表，相關管道已有電話與官方連結欄位。',
  },
  {
    proposalId: 'prop-diet-non-spicy',
    label: '不辣選項',
    legacyGroup: '飲食需求',
    definition: '辣味主題店家仍提供完全不辣主餐',
    assignmentCriteria: '多數店家皆有不辣餐點，維護邊界模糊',
    synonyms: ['可不辣', '無辣選項'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：降低人工查證負擔，移出日常調查表。',
  },
  {
    proposalId: 'prop-diet-customizable',
    label: '可客製化餐點',
    legacyGroup: '飲食需求',
    definition: '支援去蔥蒜、少油少鹽等客製需求',
    assignmentCriteria: '定義過廣、不易一致判定',
    synonyms: ['客製化', '去蔥去香菜', '可調整口味'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：判定標準不一致且維護成本高，移出日常調查表。',
  },
  {
    proposalId: 'prop-diet-no-beef',
    label: '不含牛肉餐點選項',
    legacyGroup: '飲食需求',
    definition: '菜單明確提供不含牛肉成分之主餐',
    assignmentCriteria: '須核對湯頭與交叉接觸，責任與查證成本過高',
    synonyms: ['不吃牛友善', '無牛選項'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：查證湯頭與交叉接觸成本過高，移出日常調查表。',
  },
  {
    proposalId: 'prop-pay-cash',
    label: '現金',
    legacyGroup: '付款方式',
    definition: '接受新台幣現金付款',
    assignmentCriteria: '幾乎全數店家適用，Google Maps 亦可查詢',
    synonyms: ['現金付款', '只收現金'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：移出日常調查表，聚焦學生高價值在地差異資訊。',
  },
  {
    proposalId: 'prop-pay-linepay',
    label: 'LINE Pay',
    legacyGroup: '付款方式',
    definition: '支援 LINE Pay 掃碼付款',
    assignmentCriteria: '首版聚焦學生餐飲核心，暫不維護支付方式標籤',
    synonyms: ['LINEPay', '賴配'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：支付方式暫不納入首版人工調查，移出日常調查表。',
  },
  {
    proposalId: 'prop-pay-other-mobile',
    label: '其他行動支付',
    legacyGroup: '付款方式',
    definition: '支援街口、台灣 Pay、Apple Pay 等行動支付',
    assignmentCriteria: '首版暫不維護支付方式標籤',
    synonyms: ['街口支付', '台灣Pay', 'Apple Pay', '全支付'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：支付方式暫不納入首版人工調查，移出日常調查表。',
  },
  {
    proposalId: 'prop-pay-credit-card',
    label: '信用卡',
    legacyGroup: '付款方式',
    definition: '支援實體或感應式刷卡付款',
    assignmentCriteria: '首版暫不維護支付方式標籤',
    synonyms: ['刷卡', '感應刷卡'],
    applicableScenarios: '不納入固定標籤',
    isDynamicAttribute: false,
    reviewStatus: 'rejected',
    mappedTarget: null,
    decisionDate: '2026-12-02',
    decisionNote: 'PO 駁回：支付方式暫不納入首版人工調查，移出日常調查表。',
  },

  // --- 11 Overlap Proposals -> Reuse Existing Official Tags & Stable IDs ---
  {
    proposalId: 'prop-cuisine-bento',
    label: '便當',
    legacyGroup: '料理類型',
    definition: '主菜配配菜之便當盒餐',
    assignmentCriteria: '沿用既有 cuisine:rice（另於階層式料理字典評估細分類依據）',
    synonyms: ['盒餐', '排骨便當', '雞腿便當'],
    applicableScenarios: '沿用既有標籤',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'cuisine:rice',
    decisionDate: '2026-12-02',
    decisionNote:
      '沿用既有正式 ID cuisine:rice，不重複建立靜態標籤（目前 48 家尚無便當細類依據）。',
  },
  {
    proposalId: 'prop-cuisine-quick-stirfry',
    label: '快炒',
    legacyGroup: '料理類型',
    definition: '現點現炒合菜或快炒',
    assignmentCriteria: '沿用既有 cuisine:stir_fry',
    synonyms: ['現炒', '百元熱炒'],
    applicableScenarios: '沿用既有標籤',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'cuisine:stir_fry',
    decisionDate: '2026-12-02',
    decisionNote: '沿用既有正式 ID cuisine:stir_fry，不重複建立。',
  },
  {
    proposalId: 'prop-cuisine-brunch',
    label: '早午餐',
    legacyGroup: '料理類型',
    definition: '早午餐與早餐店家',
    assignmentCriteria: '沿用既有 cuisine:breakfast',
    synonyms: ['brunch', '拼盤早午餐'],
    applicableScenarios: '沿用既有標籤',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'cuisine:breakfast',
    decisionDate: '2026-12-02',
    decisionNote: '沿用既有正式 ID cuisine:breakfast，不重複建立。',
  },
  {
    proposalId: 'prop-cuisine-healthy-box',
    label: '健康餐盒',
    legacyGroup: '料理類型',
    definition: '低油舒肥與健康輕食餐盒',
    assignmentCriteria: '沿用既有 cuisine:healthy',
    synonyms: ['健身餐盒', '低卡便當', '水煮餐'],
    applicableScenarios: '沿用既有標籤',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'cuisine:healthy',
    decisionDate: '2026-12-02',
    decisionNote: '沿用既有正式 ID cuisine:healthy，不重複建立。',
  },
  {
    proposalId: 'prop-cuisine-handshaken-drink',
    label: '手搖飲',
    legacyGroup: '料理類型',
    definition: '手搖茶飲與現調飲料',
    assignmentCriteria: '沿用既有 cuisine:beverages',
    synonyms: ['飲料店', '茶飲', '珍奶'],
    applicableScenarios: '沿用既有標籤',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'cuisine:beverages',
    decisionDate: '2026-12-02',
    decisionNote: '沿用既有正式 ID cuisine:beverages，不重複建立。',
  },
  {
    proposalId: 'prop-cuisine-dessert',
    label: '甜點',
    legacyGroup: '料理類型',
    definition: '蛋糕、塔派、豆花與甜品',
    assignmentCriteria: '沿用既有 cuisine:dessert',
    synonyms: ['甜品', '蛋糕', '冰品豆花'],
    applicableScenarios: '沿用既有標籤',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'cuisine:dessert',
    decisionDate: '2026-12-02',
    decisionNote: '沿用既有正式 ID cuisine:dessert，不重複建立。',
  },
  {
    proposalId: 'prop-occ-solo',
    label: '適合一人用餐',
    legacyGroup: '用餐情境',
    definition: '單人入座自在無壓力',
    assignmentCriteria: '沿用既有 occasion:solo_friendly（轉隱藏保留歷史資料）',
    synonyms: ['單人友善', '獨食'],
    applicableScenarios: '沿用既有 ID（不列日常必查）',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'occasion:solo_friendly',
    decisionDate: '2026-12-02',
    decisionNote: '沿用既有 ID occasion:solo_friendly 不重複建立，且不再列日常人工調查。',
  },
  {
    proposalId: 'prop-occ-group',
    label: '適合多人聚餐',
    legacyGroup: '用餐情境',
    definition: '有 4 人以上大桌或可併桌空間',
    assignmentCriteria: '沿用既有 occasion:group_dining（D. 特殊需求核心公開標籤）',
    synonyms: ['多人聚餐', '系聚', '社團聚餐'],
    applicableScenarios: '社團慶功、同學聚會',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'occasion:group_dining',
    decisionDate: '2026-12-02',
    decisionNote: '沿用既有正式 ID occasion:group_dining，列入新版 10 個核心公開非料理標籤。',
  },
  {
    proposalId: 'prop-occ-quick-between-classes',
    label: '課間快速用餐',
    legacyGroup: '用餐情境',
    definition: '出餐快適合空堂快速用餐',
    assignmentCriteria: '沿用既有 occasion:quick_bite（轉隱藏保留歷史資料）',
    synonyms: ['快速用餐', '空堂快吃'],
    applicableScenarios: '沿用既有 ID（不列日常必查）',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'occasion:quick_bite',
    decisionDate: '2026-12-02',
    decisionNote: '沿用既有 ID occasion:quick_bite 不重複建立，且不再列日常人工調查。',
  },
  {
    proposalId: 'prop-occ-afternoon-meals',
    label: '下午仍供餐',
    legacyGroup: '用餐情境',
    definition: '下午 14:00–17:00 不中休且持續供餐',
    assignmentCriteria: '沿用既有 occasion:off_peak（C. 適合用餐時段核心公開標籤）',
    synonyms: ['下午有開', '不中休', '空堂吃飯'],
    applicableScenarios: '下午空堂吃遲來的午餐',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'occasion:off_peak',
    decisionDate: '2026-12-02',
    decisionNote: '沿用既有正式 ID occasion:off_peak，優先依可靠供餐時段推導。',
  },
  {
    proposalId: 'prop-occ-late-night',
    label: '宵夜',
    legacyGroup: '用餐情境',
    definition: '營業並供餐至 22:00 之後（含跨午夜）',
    assignmentCriteria: '沿用既有 occasion:late_night（C. 適合用餐時段核心公開標籤）',
    synonyms: ['深夜食堂', '夜宵'],
    applicableScenarios: '熬夜趕報告、社團練完吃宵夜',
    isDynamicAttribute: false,
    reviewStatus: 'reused_existing',
    mappedTarget: 'occasion:late_night',
    decisionDate: '2026-12-02',
    decisionNote: '沿用既有正式 ID occasion:late_night，優先依可靠供餐時段推導。',
  },

  // --- 2 Vegetarian Subdivision Proposals -> Temporarily keep coarse `flavor:vegetarian_friendly` ---
  {
    proposalId: 'prop-diet-vegan',
    label: '全素選項',
    legacyGroup: '飲食需求',
    definition: '全素（無肉、無蛋奶、無五辛）餐點',
    assignmentCriteria: '暫緩細分，沿用既有「提供蔬食選項」',
    synonyms: ['純素', '全素可食'],
    applicableScenarios: '暫併入既有蔬食標籤',
    isDynamicAttribute: false,
    reviewStatus: 'deferred_coarse_veg',
    mappedTarget: 'flavor:vegetarian_friendly',
    decisionDate: '2026-12-02',
    decisionNote:
      'PO 決定暫保留既有「提供蔬食選項」（flavor:vegetarian_friendly），暫不細分全素與蛋奶素。',
  },
  {
    proposalId: 'prop-diet-ovo-lacto',
    label: '蛋奶素選項',
    legacyGroup: '飲食需求',
    definition: '蛋奶素可食之主餐品項',
    assignmentCriteria: '暫緩細分，沿用既有「提供蔬食選項」',
    synonyms: ['蛋奶素', '素食選項'],
    applicableScenarios: '暫併入既有蔬食標籤',
    isDynamicAttribute: false,
    reviewStatus: 'deferred_coarse_veg',
    mappedTarget: 'flavor:vegetarian_friendly',
    decisionDate: '2026-12-02',
    decisionNote:
      'PO 決定暫保留既有「提供蔬食選項」（flavor:vegetarian_friendly），暫不細分全素與蛋奶素。',
  },

  // --- 3 Transport Proposals -> Reuse Existing Structured `transport.*` Fields ---
  {
    proposalId: 'prop-trans-walk',
    label: '步行方便',
    legacyGroup: '交通便利性',
    definition: '自校門或宿舍步行方便可達',
    assignmentCriteria: '沿用結構化欄位 transport.walk.accessibility',
    synonyms: ['走路方便', '走路可到'],
    applicableScenarios: '結構化交通欄位',
    isDynamicAttribute: false,
    reviewStatus: 'structured_field_transport',
    mappedTarget: 'transport.walk.accessibility',
    decisionDate: '2026-12-02',
    decisionNote: 'PO 決定沿用既有結構化欄位 transport.walk，不重複建立人工靜態標籤。',
  },
  {
    proposalId: 'prop-trans-ebike',
    label: '電動腳踏車停放方便',
    legacyGroup: '交通便利性',
    definition: '周邊電動腳踏車停放方便',
    assignmentCriteria: '沿用結構化欄位 transport.ebike.accessibility',
    synonyms: ['電輔車好停', '腳踏車好停'],
    applicableScenarios: '結構化交通欄位',
    isDynamicAttribute: false,
    reviewStatus: 'structured_field_transport',
    mappedTarget: 'transport.ebike.accessibility',
    decisionDate: '2026-12-02',
    decisionNote: 'PO 決定沿用既有結構化欄位 transport.ebike，不重複建立人工靜態標籤。',
  },
  {
    proposalId: 'prop-trans-scooter',
    label: '機車停車方便',
    legacyGroup: '交通便利性',
    definition: '周邊機車容易停放',
    assignmentCriteria: '沿用結構化欄位 transport.scooter.accessibility',
    synonyms: ['機車好停', '好停機車'],
    applicableScenarios: '結構化交通欄位',
    isDynamicAttribute: false,
    reviewStatus: 'structured_field_transport',
    mappedTarget: 'transport.scooter.accessibility',
    decisionDate: '2026-12-02',
    decisionNote: 'PO 決定沿用既有結構化欄位 transport.scooter，不重複建立人工靜態標籤。',
  },
];

export const APPROVED_TAG_PROPOSALS = STUDENT_TAG_PROPOSALS.filter(
  (p) => p.reviewStatus === 'approved',
);
export const REJECTED_TAG_PROPOSALS = STUDENT_TAG_PROPOSALS.filter(
  (p) => p.reviewStatus === 'rejected',
);
export const ARCHIVED_NON_APPROVED_PROPOSALS = STUDENT_TAG_PROPOSALS.filter(
  (p) => p.reviewStatus !== 'approved',
);

/**
 * Checks whether a candidate Chinese tag label collides with an active official tag,
 * its synonyms, a previously PO-rejected proposal, or a dynamic system attribute.
 */
export function checkTagSemanticConflict(label: string): {
  kind:
    | 'dynamic_blocked'
    | 'deferred_subcategory'
    | 'official_exact'
    | 'official_synonym'
    | 'previously_rejected'
    | 'proposal_duplicate'
    | 'clean';
  matchedRef: string | null;
} {
  const norm = label.trim().toLowerCase();
  if (!norm) return { kind: 'clean', matchedRef: null };

  const dyn = DYNAMIC_SYSTEM_ATTRIBUTES.find((d) => d.label.toLowerCase() === norm);
  if (dyn) {
    return { kind: 'dynamic_blocked', matchedRef: dyn.label };
  }

  const deferred = DEFERRED_CUISINE_SUBCATEGORIES.find(
    (d) =>
      d.label.toLowerCase() === norm ||
      d.proposedId.toLowerCase() === norm ||
      d.synonyms.some((syn) => syn.toLowerCase() === norm),
  );
  if (deferred) {
    return {
      kind: 'deferred_subcategory',
      matchedRef: `${deferred.proposedId}（${deferred.label}，${deferred.decisionDate} PO 暫緩啟用）`,
    };
  }

  for (const entry of TAG_DICTIONARY_METADATA) {
    if (entry.label.toLowerCase() === norm || entry.tagId.toLowerCase() === norm) {
      return {
        kind: 'official_exact',
        matchedRef: `${entry.category}:${entry.tagId}（${entry.label}）`,
      };
    }
    if (entry.synonyms.some((syn) => syn.toLowerCase() === norm)) {
      return {
        kind: 'official_synonym',
        matchedRef: `${entry.category}:${entry.tagId}（${entry.label}）`,
      };
    }
  }

  const rejected = REJECTED_TAG_PROPOSALS.find(
    (p) => p.label.toLowerCase() === norm || p.synonyms.some((syn) => syn.toLowerCase() === norm),
  );
  if (rejected) {
    return {
      kind: 'previously_rejected',
      matchedRef: `${rejected.proposalId}（${rejected.label}，${rejected.decisionDate} PO 駁回）`,
    };
  }

  const prop = STUDENT_TAG_PROPOSALS.find((p) => p.label.toLowerCase() === norm);
  if (prop) {
    return { kind: 'proposal_duplicate', matchedRef: `${prop.proposalId}（${prop.label}）` };
  }

  return { kind: 'clean', matchedRef: null };
}
