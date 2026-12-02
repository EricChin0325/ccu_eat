import { TAG_DICTIONARY_METADATA } from '../data/tagDictionary.ts';

export type FieldworkTagGroup =
  | '料理類型'
  | '口味特色'
  | '用餐情境'
  | '學生需求'
  | '店內環境'
  | '飲食需求'
  | '付款方式'
  | '交通便利性';

export const FIELDWORK_TAG_GROUPS: readonly FieldworkTagGroup[] = [
  '料理類型',
  '口味特色',
  '用餐情境',
  '學生需求',
  '店內環境',
  '飲食需求',
  '付款方式',
  '交通便利性',
];

export interface TagProposalEntry {
  proposalId: string;
  label: string;
  group: FieldworkTagGroup;
  definition: string;
  assignmentCriteria: string;
  synonyms: readonly string[];
  applicableScenarios: string;
  isDynamicAttribute: false;
  reviewStatus: 'pending_po_approval';
  /** Honest semantic comparison against the 27 existing official tags to prevent duplicate/conflict tags. */
  overlapWithOfficialTag: string | null;
  governanceNote: string;
}

export interface DynamicAttributeEntry {
  label: string;
  category: '系統動態屬性（禁止建為靜態標籤）';
  definition: string;
  computedFrom: string;
  isDynamicAttribute: true;
}

/**
 * 6 dynamic runtime properties (Section 4.4) that MUST NEVER be stored as static manual tags.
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
 * All 38 student-need tag proposals (Section 4.2), strictly marked `pending_po_approval`.
 * None of these are active official tags until explicitly approved by the Product Owner.
 * Each entry has been semantically cross-checked against the 27 existing official tags.
 */
export const STUDENT_TAG_PROPOSALS: readonly TagProposalEntry[] = [
  // 1. 料理類型 (6 proposals — all compared against existing 12 official cuisine tags)
  {
    proposalId: 'prop-cuisine-bento',
    label: '便當',
    group: '料理類型',
    definition: '提供主菜配三至四樣配菜之傳統便當盒餐店家',
    assignmentCriteria: '菜單明確供應組合配菜便當（非僅單品炒飯／蓋飯）',
    synonyms: ['盒餐', '排骨便當', '雞腿便當'],
    applicableScenarios: '午餐／晚餐快速外帶正餐',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'cuisine:rice（飯食／便當）',
    governanceNote:
      '【高度語意重疊】目前正式標籤 cuisine:rice 已包含「便當」同義詞，請 PO 決定維持合併或拆分為獨立細項。',
  },
  {
    proposalId: 'prop-cuisine-quick-stirfry',
    label: '快炒',
    group: '料理類型',
    definition: '現點現炒之單盤飯麵快炒或平價百元熱炒',
    assignmentCriteria: '店內以大火快炒合菜或現炒主菜為核心形式',
    synonyms: ['現炒', '百元熱炒'],
    applicableScenarios: '晚餐或多人合菜',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'cuisine:stir_fry（熱炒／合菜）',
    governanceNote:
      '【同義重疊】已列為正式標籤 cuisine:stir_fry 之同義詞，建議維持合併由既有標籤涵蓋。',
  },
  {
    proposalId: 'prop-cuisine-brunch',
    label: '早午餐',
    group: '料理類型',
    definition: '供應拼盤、可頌、吐司、蛋餅等上午至中午時段之早午餐店',
    assignmentCriteria: '菜單含早午餐拼盤或營業延續至 13:00 後之早餐店',
    synonyms: ['brunch', '拼盤早午餐'],
    applicableScenarios: '上午空堂或週末早午餐',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'cuisine:breakfast（早午餐／早餐）',
    governanceNote:
      '【高度語意重疊】目前正式標籤 cuisine:breakfast 已涵蓋「早午餐／早餐」，建議維持現狀或由 PO 評估是否拆分。',
  },
  {
    proposalId: 'prop-cuisine-healthy-box',
    label: '健康餐盒',
    group: '料理類型',
    definition: '主打舒肥雞胸、五穀飯、原型蔬菜與少油烹調之健身／健康餐盒',
    assignmentCriteria: '菜單明確標示低油、水煮、舒肥或高蛋白餐盒',
    synonyms: ['健身餐盒', '低卡便當', '水煮餐'],
    applicableScenarios: '健身飲食控制或清爽正餐',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'cuisine:healthy（健康餐盒／輕食）',
    governanceNote:
      '【高度語意重疊】目前正式標籤 cuisine:healthy 已命名為「健康餐盒／輕食」，建議直接沿用既有標籤。',
  },
  {
    proposalId: 'prop-cuisine-handshaken-drink',
    label: '手搖飲',
    group: '料理類型',
    definition: '現場調製茶飲、鮮奶茶、果茶與配料飲品之手搖飲料店',
    assignmentCriteria: '以現調手搖飲料為核心商品，可調整甜度冰塊',
    synonyms: ['飲料店', '茶飲', '珍奶'],
    applicableScenarios: '課間解渴、下午茶外帶',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'cuisine:beverages（手搖飲／飲品）',
    governanceNote:
      '【高度語意重疊】目前正式標籤 cuisine:beverages 已涵蓋「手搖飲／飲品」，建議直接沿用。',
  },
  {
    proposalId: 'prop-cuisine-dessert',
    label: '甜點',
    group: '料理類型',
    definition: '以蛋糕、巴斯克、塔派、鬆餅、豆花或甜湯為主打之甜點店',
    assignmentCriteria: '甜點或甜品為店家主要販售品項',
    synonyms: ['甜品', '蛋糕', '冰品豆花'],
    applicableScenarios: '下午茶、課後放鬆',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'cuisine:dessert（甜點／點心）',
    governanceNote:
      '【高度語意重疊】目前正式標籤 cuisine:dessert 已涵蓋「甜點／點心」，建議直接沿用。',
  },

  // 2. 學生需求 (6 new proposals)
  {
    proposalId: 'prop-student-large-portion',
    label: '份量大',
    group: '學生需求',
    definition: '主餐份量明顯偏大，一般食量學生單點即可吃飽甚至有剩',
    assignmentCriteria: '須由至少一位調查者實地用餐經驗或明確份量標示（如大碗克數）支持，不得臆測',
    synonyms: ['大份量', '吃得飽', 'CP值高份量'],
    applicableScenarios: '運動後、高食量學生正餐',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote:
      '全新「學生需求」分類提案；判定須記錄實際依據（例：實地用餐回饋或菜單標示），避免主觀誇大。',
  },
  {
    proposalId: 'prop-student-free-rice',
    label: '免費加飯',
    group: '學生需求',
    definition: '店家明確提供免費增加白飯或免費續飯服務',
    assignmentCriteria: '須由店內公告、菜單文字或現場詢問確認，並於備註記錄是否限內用或限特定餐點',
    synonyms: ['免費續飯', '白飯吃到飽', '加飯不加價'],
    applicableScenarios: '高食量學生省錢吃飽',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；若僅限內用或僅限特定主餐，請於備註註明限制條件。',
  },
  {
    proposalId: 'prop-student-free-noodles',
    label: '免費續麵',
    group: '學生需求',
    definition: '店家明確提供免費加麵或續麵一次以上',
    assignmentCriteria:
      '須有店內公告、菜單文字或現場確認，並記錄限制條件（例：限點麵類、限續一次）',
    synonyms: ['免費加麵', '加麵不加價'],
    applicableScenarios: '麵食愛好者、高食量正餐',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；需確認免費條件並記錄日期。',
  },
  {
    proposalId: 'prop-student-free-soup',
    label: '免費續湯',
    group: '學生需求',
    definition: '內用提供免費自助湯品或可免費續加清湯',
    assignmentCriteria: '現場確認設有免費自助湯桶或店家明確提供免費續湯',
    synonyms: ['免費附湯', '自助湯品', '熱湯喝到飽'],
    applicableScenarios: '內用省錢搭配、天冷暖胃',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote:
      '全新提案；與 flavor:warm_soup（主餐為熱湯）區隔，本標籤專指免費附湯／續湯福利。',
  },
  {
    proposalId: 'prop-student-free-drink',
    label: '提供免費飲料',
    group: '學生需求',
    definition: '內用提供免費自助紅茶、麥茶、冬瓜茶或飲料機暢飲',
    assignmentCriteria: '實地確認店內設有免費自助飲品區或隨餐免費附飲料（非僅白開水）',
    synonyms: ['免費紅茶', '飲料喝到飽', '內用免費飲品'],
    applicableScenarios: '內用正餐省飲料費',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；僅提供白開水不計入本標籤。',
  },
  {
    proposalId: 'prop-student-discount',
    label: '學生優惠',
    group: '學生需求',
    definition: '出示中正大學學生證或符合學生身份享固定折扣、加料或特餐優惠',
    assignmentCriteria: '須確認現行有效優惠內容（折扣金額／條件）與查證日期，過期活動不計入',
    synonyms: ['中正學生證優惠', '特約商店', '學生折扣'],
    applicableScenarios: '日常省錢、系學會特約合作',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；特約優惠具時效性，須記錄查證日期與優惠細節。',
  },

  // 3. 店內環境 (6 new proposals)
  {
    proposalId: 'prop-env-ac',
    label: '有冷氣',
    group: '店內環境',
    definition: '內用空間配備空調冷氣設備',
    assignmentCriteria: '實地確認具室內空調（開放式騎樓電扇不計入）',
    synonyms: ['冷氣開放', '室內空調'],
    applicableScenarios: '嘉義炎熱天氣舒適內用',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新「店內環境」分類提案；中正民雄夏季高溫，學生需求度高。',
  },
  {
    proposalId: 'prop-env-power-outlet',
    label: '提供插座',
    group: '店內環境',
    definition: '內用座位區明確提供顧客使用之電源插座',
    assignmentCriteria: '實地確認座位旁有開放顧客使用之插座，並於備註註明是否僅部分座位或收費',
    synonyms: ['有插座', '可充電'],
    applicableScenarios: '帶筆電趕報告、空堂讀書',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；請區分全面提供或僅部分靠牆座位。',
  },
  {
    proposalId: 'prop-env-wifi',
    label: '提供 Wi-Fi',
    group: '店內環境',
    definition: '店內明確提供顧客免費無線網路（Wi-Fi）',
    assignmentCriteria: '實地確認牆面公告密碼或店家明確提供免費 Wi-Fi',
    synonyms: ['免費Wi-Fi', '無線網路'],
    applicableScenarios: '用筆電查資料、讀書工作',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；未實際確認不得推定。',
  },
  {
    proposalId: 'prop-env-study-friendly',
    label: '適合讀書',
    group: '店內環境',
    definition: '座位桌面足夠、環境不過度吵雜且店家未嚴格限時或允許久坐閱讀',
    assignmentCriteria:
      '須同時由座位空間、環境音量、是否限時／低消規則等實地資訊支持；不得僅因屬咖啡廳就判定成立',
    synonyms: ['適合用電腦', '讀書咖啡廳', '不限時讀書'],
    applicableScenarios: '期中期末考週、空堂寫作業',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；嚴格要求實地確認低消與限時規則，不可僅憑「咖啡廳」類別推斷。',
  },
  {
    proposalId: 'prop-env-dine-in',
    label: '提供內用座位',
    group: '店內環境',
    definition: '店家提供實體內用桌椅（非純外帶攤位）',
    assignmentCriteria: '實地確認店內或騎樓設有顧客內用座位',
    synonyms: ['可內用', '有座位'],
    applicableScenarios: '不想帶回宿舍吃、現場熱吃',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；可有效區分純外帶攤車（如部分鹽酥雞、手搖飲）與內用店家。',
  },
  {
    proposalId: 'prop-env-restroom',
    label: '有洗手間',
    group: '店內環境',
    definition: '店內提供顧客使用之洗手間／廁所',
    assignmentCriteria: '實地確認店內設有開放顧客使用之洗手間',
    synonyms: ['有廁所', '洗手間'],
    applicableScenarios: '長時間聚餐或讀書停留',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；僅記錄已現場確認之店家。',
  },

  // 4. 用餐情境 (8 proposals — 5 overlap existing occasion tags, 3 are brand-new)
  {
    proposalId: 'prop-occ-solo',
    label: '適合一人用餐',
    group: '用餐情境',
    definition: '供應個人份主餐且單人入座自在無多人低消壓力',
    assignmentCriteria: '提供單人主餐且無須湊人數即可點餐入座',
    synonyms: ['單人友善', '獨食'],
    applicableScenarios: '平時獨自吃飯',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'occasion:solo_friendly（單人用餐）',
    governanceNote:
      '【語意重疊】對應正式標籤 occasion:solo_friendly（單人用餐），建議保留原正式 ID 並視 PO 決定是否調整中文顯示詞。',
  },
  {
    proposalId: 'prop-occ-group',
    label: '適合多人聚餐',
    group: '用餐情境',
    definition: '有 4 人以上大桌或可併桌空間，適合社團／同學聚餐',
    assignmentCriteria: '須與 groupDining.status === suitable 一致並有實地座位佐證',
    synonyms: ['多人聚餐', '系聚', '社團聚餐'],
    applicableScenarios: '社團慶功、同學聚會',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'occasion:group_dining（多人聚餐）',
    governanceNote:
      '【語意重疊】對應正式標籤 occasion:group_dining（多人聚餐），建議沿用既有正式 ID。',
  },
  {
    proposalId: 'prop-occ-quick-between-classes',
    label: '課間快速用餐',
    group: '用餐情境',
    definition: '點餐到取餐／上菜節奏快，適合兩堂課之間迅速解決一餐',
    assignmentCriteria: '須由人工實地觀察或可信點餐體驗支持，不得自行捏造供餐分鐘數',
    synonyms: ['快速用餐', '空堂快吃'],
    applicableScenarios: '中午僅有 30–50 分鐘空檔',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'occasion:quick_bite（快速用餐）',
    governanceNote:
      '【語意重疊】對應正式標籤 occasion:quick_bite（快速用餐），建議沿用既有 ID 並加強判定標準。',
  },
  {
    proposalId: 'prop-occ-takeout',
    label: '可外帶',
    group: '用餐情境',
    definition: '店家提供餐點打包外帶服務',
    assignmentCriteria: '確認一般品項皆可外帶（非限定純內用）',
    synonyms: ['外帶', '打包'],
    applicableScenarios: '買回宿舍、帶去研究室吃',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；中正學生外帶回宿舍比例高，可明確標記不提供外帶之例外店。',
  },
  {
    proposalId: 'prop-occ-preorder',
    label: '可預訂',
    group: '用餐情境',
    definition: '支援電話、LINE 官方帳號或線上點餐系統提前預訂自取／訂位',
    assignmentCriteria: '須確認實際可用之預訂管道（電話／LINE／線上點餐網址）',
    synonyms: ['可先訂餐', '線上點餐', '電話預訂', '可訂位'],
    applicableScenarios: '避開尖峰排隊、大量系辦訂餐',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；可與 contact.orderingUrl / contact.phone 互相佐證。',
  },
  {
    proposalId: 'prop-occ-afternoon-meals',
    label: '下午仍供餐',
    group: '用餐情境',
    definition: '下午 14:00–17:00 不中休且持續供應正餐或輕食',
    assignmentCriteria: '營業時間確認涵蓋 14:00–17:00 連續供餐無午休間斷',
    synonyms: ['下午有開', '不中休', '空堂吃飯'],
    applicableScenarios: '下午空堂吃遲來的午餐',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'occasion:off_peak（非正餐時段）',
    governanceNote:
      '【高度語意重疊】對應正式標籤 occasion:off_peak（非正餐時段），建議沿用既有 ID 或調整中文顯示名稱為「下午仍供餐」。',
  },
  {
    proposalId: 'prop-occ-late-night',
    label: '宵夜',
    group: '用餐情境',
    definition: '營業至 22:00 之後（含跨午夜）可供宵夜覓食',
    assignmentCriteria: '打烊時間晚於 22:00，需與 openingHours 及 servesLateNight 一致',
    synonyms: ['深夜食堂', '夜宵'],
    applicableScenarios: '熬夜趕報告、社團練完吃宵夜',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'occasion:late_night（宵夜）',
    governanceNote: '【完全重疊】已為正式標籤 occasion:late_night，直接沿用即可。',
  },
  {
    proposalId: 'prop-occ-vacation-open',
    label: '寒暑假營業',
    group: '用餐情境',
    definition: '寒假或暑假期間仍維持固定營業（非整段寒暑假店休）',
    assignmentCriteria: '須有店家粉專公告或實地確認寒暑假照常營業，並註明查證年度／學期',
    synonyms: ['寒暑假有開', '暑期營業'],
    applicableScenarios: '暑修、研究生留校覓食',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；中正大學寒暑假店家休業比例高，學生極度實用，但須定期更新學期狀態。',
  },

  // 5. 飲食需求 (5 new proposals — strict dietary safety disclaimer!)
  {
    proposalId: 'prop-diet-vegan',
    label: '全素選項',
    group: '飲食需求',
    definition: '菜單明確標示全素（無肉、無蛋奶、無五辛）餐點品項',
    assignmentCriteria:
      '須有店家菜單明確標示「全素」或向店家確認；未充分查證不得保證無鍋具交叉接觸或過敏安全',
    synonyms: ['純素', '全素可食'],
    applicableScenarios: '全素食者安心選餐',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'flavor:vegetarian_friendly（提供蔬食選項，較寬泛）',
    governanceNote:
      '全新「飲食需求」細分提案；【安全警語】未確認獨立鍋具前不得保證無交叉接觸或過敏原安全。',
  },
  {
    proposalId: 'prop-diet-ovo-lacto',
    label: '蛋奶素選項',
    group: '飲食需求',
    definition: '菜單明確提供蛋奶素可食之主餐品項',
    assignmentCriteria: '須有菜單或店家確認含蛋奶素餐點；未充分查證不得保證無交叉接觸或過敏安全',
    synonyms: ['蛋奶素', '素食選項'],
    applicableScenarios: '蛋奶素食學生選餐',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: 'flavor:vegetarian_friendly（提供蔬食選項）',
    governanceNote:
      '與正式 flavor:vegetarian_friendly 高度相關；請 PO 決定是否升級細分為「全素／蛋奶素」並加註飲食安全警語。',
  },
  {
    proposalId: 'prop-diet-non-spicy',
    label: '不辣選項',
    group: '飲食需求',
    definition: '主打辣味或鍋物等品類中，仍明確提供完全不辣之主餐選項',
    assignmentCriteria:
      '菜單確認可選不辣湯底／不加辣調味（對無辣味風險之一般清淡店可視情況標示或略過）',
    synonyms: ['可不辣', '無辣選項'],
    applicableScenarios: '不吃辣同學與嗜辣同學同行聚餐',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；特別適用於韓式、泰式、鍋物、滷味、鹽酥雞等常含辣味之店家。',
  },
  {
    proposalId: 'prop-diet-customizable',
    label: '可客製化餐點',
    group: '飲食需求',
    definition: '點餐時明確支援去蔥蒜、去香菜、少油少鹽、甜度冰塊或自選配菜等客製需求',
    assignmentCriteria: '菜單點餐單有明確勾選欄位或實地確認店家接受客製調整',
    synonyms: ['客製化', '去蔥去香菜', '可調整口味'],
    applicableScenarios: '挑食調整、飲控少油少鹽',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；未確認過敏原獨立處理前，不得保證符合嚴格過敏安全要求。',
  },
  {
    proposalId: 'prop-diet-no-beef',
    label: '不含牛肉餐點選項',
    group: '飲食需求',
    definition: '菜單明確提供不含牛肉成分（且非牛骨高湯）之主餐品項',
    assignmentCriteria:
      '須確認湯頭與主餐皆不含牛成分（例：牛肉麵店若有明確豬肉乾麵／水餃且非牛骨湯頭）；未確認不得保證無交叉接觸',
    synonyms: ['不吃牛友善', '無牛選項'],
    applicableScenarios: '不吃牛同學選餐（特別是麵館、鍋物、異國料理）',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；【安全警語】須確認湯頭基底，未充分查證前不得保證零交叉接觸。',
  },

  // 6. 付款方式 (4 new proposals)
  {
    proposalId: 'prop-pay-cash',
    label: '現金',
    group: '付款方式',
    definition: '店家接受新台幣現金付款',
    assignmentCriteria: '現場確認接受現金付款',
    synonyms: ['現金付款', '只收現金'],
    applicableScenarios: '日常消費（區分無現金店家）',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新「付款方式」分類提案。',
  },
  {
    proposalId: 'prop-pay-linepay',
    label: 'LINE Pay',
    group: '付款方式',
    definition: '店家支援 LINE Pay 掃碼付款',
    assignmentCriteria: '實地確認櫃檯設有 LINE Pay 付款碼或親測可用',
    synonyms: ['LINEPay', '賴配'],
    applicableScenarios: '沒帶現金、學生最常用行動支付',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；大學生使用率極高，建議優先納入實地調查。',
  },
  {
    proposalId: 'prop-pay-other-mobile',
    label: '其他行動支付',
    group: '付款方式',
    definition: '店家支援街口支付、台灣 Pay、全支付、悠遊付、Apple Pay 等其他行動支付',
    assignmentCriteria: '實地確認支援任一上述行動支付，並於備註寫明支援種類',
    synonyms: ['街口支付', '台灣Pay', 'Apple Pay', '全支付'],
    applicableScenarios: '無現金行動支付消費',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；請於人工備註補充具體支援之行動支付品牌。',
  },
  {
    proposalId: 'prop-pay-credit-card',
    label: '信用卡',
    group: '付款方式',
    definition: '店家支援實體信用卡或感應式刷卡付款',
    assignmentCriteria: '實地確認櫃檯具刷卡機或官方標示接受信用卡',
    synonyms: ['刷卡', '感應刷卡'],
    applicableScenarios: '多人聚餐分帳、較高單價消費',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: null,
    governanceNote: '全新提案；若設有刷卡低消限制，請註明於備註。',
  },

  // 7. 交通便利性 (3 new proposals — cross-referenced against existing `transport` structure)
  {
    proposalId: 'prop-trans-walk',
    label: '步行方便',
    group: '交通便利性',
    definition: '自校門或主要宿舍區步行可輕鬆到達，沿途人行條件佳',
    assignmentCriteria: '須與 transport.walk.accessibility === convenient 一致並有實地路線感受支持',
    synonyms: ['走路方便', '走路可到'],
    applicableScenarios: '無車新生、宿舍步行覓食',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: '既有結構欄位 transport.walk.accessibility',
    governanceNote:
      '【架構評估】現有 Restaurant Schema 已有 transport.walk 結構；請 PO 決定維持結構化欄位自動映射或另設標籤。',
  },
  {
    proposalId: 'prop-trans-ebike',
    label: '電動腳踏車停放方便',
    group: '交通便利性',
    definition: '店面周邊有明確且充裕之電動腳踏車／單車停放空間，不易違停受阻',
    assignmentCriteria:
      '須與 transport.ebike.accessibility === convenient 一致並經實地確認停放空間',
    synonyms: ['電輔車好停', '腳踏車好停'],
    applicableScenarios: '中正校內騎乘電動腳踏車出校門覓食',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: '既有結構欄位 transport.ebike.accessibility',
    governanceNote:
      '【架構評估】對應既有 transport.ebike 結構，可與工程版 `07_交通與便利性` 保持單一真相來源。',
  },
  {
    proposalId: 'prop-trans-scooter',
    label: '機車停車方便',
    group: '交通便利性',
    definition: '店面周邊或鄰近路段容易停放機車，尖峰時段不易一位難求',
    assignmentCriteria:
      '須與 transport.scooter.accessibility === convenient 一致並經實地確認停車狀況',
    synonyms: ['機車好停', '好停機車'],
    applicableScenarios: '騎機車前往大吃／中吃／小吃覓食',
    isDynamicAttribute: false,
    reviewStatus: 'pending_po_approval',
    overlapWithOfficialTag: '既有結構欄位 transport.scooter.accessibility',
    governanceNote:
      '【架構評估】對應既有 transport.scooter 結構，建議由 PO 審核是否改以結構欄位驅動篩選。',
  },
];

/**
 * Checks whether a candidate Chinese tag label collides with an active official tag,
 * its synonyms, or a dynamic system attribute.
 */
export function checkTagSemanticConflict(label: string): {
  kind: 'dynamic_blocked' | 'official_exact' | 'official_synonym' | 'proposal_duplicate' | 'clean';
  matchedRef: string | null;
} {
  const norm = label.trim().toLowerCase();
  if (!norm) return { kind: 'clean', matchedRef: null };

  const dyn = DYNAMIC_SYSTEM_ATTRIBUTES.find((d) => d.label.toLowerCase() === norm);
  if (dyn) {
    return { kind: 'dynamic_blocked', matchedRef: dyn.label };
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

  const prop = STUDENT_TAG_PROPOSALS.find((p) => p.label.toLowerCase() === norm);
  if (prop) {
    return { kind: 'proposal_duplicate', matchedRef: `${prop.proposalId}（${prop.label}）` };
  }

  return { kind: 'clean', matchedRef: null };
}
