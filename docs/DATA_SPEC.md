# 餐廳資料格式與來源規範 — CCU Eats

**文件版本**：v0.2（Task 002 Rev.2 正式 Schema、生活圈幾何與資料驗證規範）

> [!IMPORTANT]
> **資料真實性與缺漏值處理鐵律 `[已確認]`**：
> 1. 嚴禁捏造任何真實餐廳名稱、地址、電話、價格、營業時間、交通分鐘數、照片來源或評價。
> 2. 開發／原型驗證用假資料完全隔離於 `data/fixtures/`（僅由 `mockRepository.ts` 供單元測試使用，**不進入正式 `dist/` 建置**）。
> 3. **允許缺漏／未知值**：若餐廳之價格、電話、營業時段、菜單照片或聯絡方式尚未查證取得，Schema 允許 `null` / `undefined`，前端顯示「待查證」或「未提供」，絕不得填寫 `0` 或虛構預設值。
> 4. **資料讀取層分離與單例快取**：所有資料解析、Zod 驗證與錯誤容錯集中於 `src/features/restaurants/data/restaurantRepository.ts`，以單例快取消除跨頁重複驗證。
> 5. 所有正式上線餐廳（`data/restaurants.json`）須通過 `pnpm validate:data` 零 Error 檢核，強制填寫 `provenance.sources` 與 `provenance.lastVerifiedAt`；衝突或待實地確認店家嚴格隔離於 `data/candidates/pending-restaurants.json`。

---

## 一、資料檔案組織與分離原則 `[已確認]`

```text
data/
├── candidates/
│   └── pending-restaurants.json # 待實地查證、缺座標、停業疑慮或衝突候選（不顯示於正式地圖與清單）
├── fixtures/
│   └── mock-restaurants.json    # 僅供自動化測試與原型驗證使用（明確標記 isMockData: true，不進 dist/）
├── templates/
│   ├── restaurants-template.csv # 批次新增／更新用 CSV 範本（搭配 pnpm import:data）
│   ├── restaurant-template.json # 完整單筆餐廳 JSON 範本
│   └── menu-template.json       # 結構化菜單 JSON 範本
├── dining-zones.json            # 小吃／中吃／大吃三層地理定義（Camera Bounds / Zone Geometry / Label Anchor）
├── landmarks.json               # 中正大學必要參考地標（國立中正大學、中正大學校門口）
└── restaurants.json             # 正式環境餐廳主資料（Single Source of Truth，首批 15 筆查證上架）
```

- **單一事實來源（SSOT）**：以易於人工閱讀、Git Diff 審查與 Zod 驗證的結構化 JSON 維護，執行期單次解析並轉換為 MapLibre 所需的 GeoJSON `FeatureCollection`；受控標籤 ID 集中定義於 `src/features/restaurants/data/tagDictionary.ts`，完整維護作業流程請見 [DATA_COLLECTION_GUIDE.md](./DATA_COLLECTION_GUIDE.md)。

---

## 二、正式餐廳資料結構草案（TypeScript / JSON Schema）`[暫定方案]`

```ts
export type CampusZone =
  | 'on_campus'      // 校內（學餐、活動中心等）
  | 'dachi'          // 大吃市
  | 'zhongchi'       // 中吃
  | 'xiaochi'        // 小吃
  | 'shennong_rd'    // 神農路周邊
  | 'daxue_rd'       // 大學路周邊
  | 'extended_area'; // 其他延伸校園生活圈（不含民雄市區）

export type MealPeriod =
  | 'breakfast'      // 早餐
  | 'lunch'          // 午餐
  | 'afternoon_tea'  // 下午茶／非正餐時段
  | 'dinner'         // 晚餐
  | 'late_night';    // 宵夜

export type TravelMode = 'walk' | 'ebike' | 'scooter';

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = 週日, 1 = 週一 ... 6 = 週六

export interface TimeRange {
  open: string;   // "HH:mm" (24小時制，如 "11:00")
  close: string;  // "HH:mm" (若跨午夜可寫如 "02:00"，引擎將依 open > close 自動判定跨日)
}

export interface OpeningHours {
  timezone: 'Asia/Taipei';
  regular: Partial<Record<DayOfWeek, TimeRange[]>>; // 未列或空陣列表示當日公休
  closedDaysLabel: string;       // 人類可讀公休說明，例如 "週日公休"、"不定期公休（見粉專）"
  seasonalNote?: string;         // 寒暑假或考試週營業異動備註
  isIrregular?: boolean;         // 若為無固定營業時間之店家，前端應標示「以店家公告為準」
}

export interface MenuItem {
  name: string;
  price: number;                 // 新台幣整數，單位 TWD
  isSignature?: boolean;         // 是否為招牌／推薦餐點
  note?: string;                 // 例如 "可加飯"、"微辣"
}

export interface RestaurantPhoto {
  url: string;                   // 相對靜態路徑（如 "/images/restaurants/..."）或合法授權外部連結
  type: 'food' | 'menu' | 'storefront';
  alt: string;
  credit?: string;               // 圖片來源或拍攝者署名
  capturedAt?: string;           // "YYYY-MM-DD"（菜單照特別重要，標示拍攝日期）
}

export interface TravelAccessibility {
  mode: TravelMode;
  estimatedMinutesOverride?: number; // 若有實測時間可覆寫公式估算值
  convenience: 'easy' | 'moderate' | 'challenging'; // 交通便利性
  note?: string;                     // 例如 "店門口可臨停機車"、"步行有微坡"、"電動腳踏車好停"
}

export interface DataProvenance {
  sources: Array<{
    type: 'field_visit' | 'official_social' | 'menu_photo' | 'google_maps_cross_check' | 'other';
    label: string;               // 例如 "產品負責人實地走訪"、"店家官方 IG"
    url?: string;
  }>;
  lastVerifiedAt: string;        // ISO 日期 "YYYY-MM-DD"，必填
  verifiedBy: string;            // 例如 "PO"
}

export interface Restaurant {
  id: string;                    // 穩定唯一識別碼，例如 "ccu-001"
  slug: string;                  // URL-safe 識別碼，用於 /restaurant/:slug
  isMockData?: boolean;          // 僅測試資料設為 true；正式資料必須為 false 或省略

  name: string;
  aliases?: string[];            // 學生常用簡稱或別稱，供搜尋比對
  zone: CampusZone;
  address: string;
  coordinates: {
    lng: number;                 // WGS84 經度（如 120.47xx）
    lat: number;                 // WGS84 緯度（如 23.56xx）
  };
  contact: {
    phone?: string;
    instagram?: string;
    facebook?: string;
    line?: string;
    website?: string;
    googleMapsUrl?: string;      // 供外部開啟導航，不呼叫付費 API
  };

  cuisineTypes: string[];        // 料理類型（如 ["台式便當", "快餐"]）
  flavorTags: string[];          // 口味特色（如 ["偏鹹香", "重口味", "有附湯"]）
  featureTags: string[];         // 特色搜尋標籤（如 ["份量大", "學生優惠", "內用冷氣"]）
  mealPeriods: MealPeriod[];     // 涵蓋用餐時段（含宵夜／非正餐）

  typicalMealPrice: {
    min: number;                 // 一般一餐最低消費（TWD）
    max: number;                 // 一般一餐最高消費（TWD）
    currency: 'TWD';
  };
  menuHighlights: MenuItem[];    // 實際餐點價格與招牌推薦
  photos: RestaurantPhoto[];     // 餐點與菜單照片

  groupDining: {
    suitable: boolean;
    maxGroupSizeHint?: string;   // 例如 "4–8 人"、"建議先訂位"
    note?: string;
  };
  lateNightInfo?: {
    servesLateNight: boolean;
    servesOffPeak: boolean;      // 是否支援下午非正餐時段（如 14:00–17:00）
    note?: string;
  };

  openingHours: OpeningHours;
  travelAccessibility: TravelAccessibility[]; // 步行 / 電動腳踏車 / 機車便利性與可選實測時間
  provenance: DataProvenance;    // 必填：資料來源與最後查證日期
}
```

---

## 三、GeoJSON 轉換規範 `[技術建議]`

MapLibre GL JS 標記圖層使用標準 RFC 7946 GeoJSON `FeatureCollection`：
- 座標順序固定為 `[lng, lat]`（注意：經度在前、緯度在後）。
- 每個 Feature 的 `properties` 僅放入地圖渲染與連動所需之輕量欄位（`id`、`slug`、`name`、`shortName`、`displayName`、`zone`、`priceMin`、`priceMax`、`priceLabel`、`hasPrice`、`isMockData`），保持圖層輕量高速；無查證價位時 `hasPrice = false`、`priceLabel = ""`，地圖右側標籤自動省略第二行。
- 外部導航與商家連結欄位（`contact.googlePlaceId`、`contact.googleMapsUrl`、`contact.googleMapsVerificationStatus`、`contact.googleMapsVerifiedAt`）採官方 Google Maps URL 規格（嚴禁捏造 Place ID），並可透過雙向 Excel 工具（詳見 [docs/EXCEL_MAINTENANCE_GUIDE.md](./EXCEL_MAINTENANCE_GUIDE.md)）批次查證與回寫。

---

## 四、中正大學參考地標與三大餐飲區域資料 `[已確認]`

### 1. 校園必要參考地標（`data/landmarks.json`）
為達成「極簡地圖僅保留必要地標」與「無 GPS 權限時仍可估算距離與交通時間」，維護極簡校園地標清單（皆經 OpenStreetMap 向量圖資查證）：
- `國立中正大學`：`[120.47512, 23.56295]`（校園參考點）
- `中正大學校門口`：`[120.47186, 23.55852]`（預設出發基準點 `isDefaultOrigin: true`，大學路一段與神農路／中正大道口）

### 2. 中正周邊三大餐飲區域（`data/dining-zones.json`）
依產品負責人手繪生活圈標註圖（`S__13541382.jpg`）與 OpenStreetMap（OpenFreeMap）向量路網交叉對齊，嚴格分離 `Camera Bounds`（下拉跳轉構圖）、`Zone Geometry`（GeoJSON `Polygon` / `LineString`，僅供自動歸屬與開發期驗證）與 `Label Anchor`（地圖低對比純文字位置）：

| `zoneId` | 名稱 | 手繪對齊範圍與參考路段 | 導覽中心 `center` / 建議 `zoom` | 標籤參考座標 `[lng, lat]` | 不確定邊界（待實地確認） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `xiaochi` | **小吃** | 升學路北段＋大學路一段南側折線形廊帶（升學路、大學路一段升學路至裕農路段、升學一街） | `[120.46916, 23.55888]` / `16.5` | `[120.46896, 23.55905]` | 升學路西南端起點；大學路一段 × 裕農路口與中吃交界 |
| `zhongchi` | **中吃** | 裕農路北段窄條狀街道廊帶（大學路一段口至文學路口止，A-bao 該條街兩側） | `[120.46995, 23.55796]` / `16.6` | `[120.47000, 23.55798]` | 文學路／裕農一街口以南邊緣店家；北端與小吃交界 |
| `dachi` | **大吃** | 神農路主軸與左右巷弄多街道區塊（大學路一段南側至三興路、公園路至神農一街，含食凡） | `[120.47172, 23.55605]` / `16.0` | `[120.47175, 23.55615]` | 東界富農路沿線店家；南界三興路對側與神農三街 |

> [!NOTE]
> 1. 正式首頁地圖僅顯示統一風格的低對比純文字區域標籤，**絕不渲染彩色邊界色塊**。
> 2. 餐廳歸屬由 `src/features/restaurants/domain/zoneClassification.ts` 依「人工覆寫 → 已查證在地資訊 → 幾何多邊形包含 → 校內判定 → 距離受限道路輔助 → 延伸生活圈／待審查」判定，絕不採盲目最近中心點。

---

## 五、本機個人化 LocalStorage 資料規範 `[暫定方案]`

所有本機儲存鍵名統一加上版本前綴 `ccu_eats:v1:`，方便未來安全遷移：

| Key | 儲存內容 | 隱私與合規規則 |
| :--- | :--- | :--- |
| `ccu_eats:v1:preferences` | 常用交通方式、預算區間、偏好料理與口味、是否偏好宵夜、是否已完成／跳過問卷、預設校園出發基準點、主題覆寫（預設 `system`） | 純本機儲存，隨時可重置 |
| `ccu_eats:v1:favorites` | 已收藏之餐廳 `id` 陣列 | 純本機儲存 |
| `ccu_eats:v1:history_consent` | `{ consented: boolean, updatedAt: string }` | 預設 `false`；未同意前絕不寫入任何瀏覽或搜尋紀錄 |
| `ccu_eats:v1:history` | 最近瀏覽餐廳 `id` 與時間（上限如 50 筆）、最近搜尋詞／點選標籤（上限如 30 筆） | 僅在 `consented === true` 時寫入；提供一鍵清空 |

> [!CAUTION]
> **禁止儲存項目**：任何欄位皆**不得**寫入使用者的精確 GPS 經緯度、定位歷史、移動軌跡或任何可識別個人身分之資訊（PII）。

---

## 六、資料查證與保鮮規範 `[技術建議]`

1. **查證日期標示**：每家餐廳詳情頁固定顯示「最後查證日期：`YYYY-MM-DD`」與資料來源。
2. **過期提醒門檻（暫定）**：若距 `lastVerifiedAt` 超過 **90 天**（或逢寒暑假交替），前端可顯示溫和提醒「資訊距上次查證已逾三個月，出發前建議確認店家最新公告」，避免誤導學生。
3. **影像版權規範**：僅使用產品負責人實拍、店家明確授權公開素材或合規開放授權圖片；禁止未經授權盜連或爬蟲擷取第三方平台照片。無照片時以優雅的極簡預設圖樣呈現。

---

## 七、待確認資料規格問題 `[待驗證問題]`

1. `CampusZone` 分區枚舉（校內、大吃、中吃、小吃、神農路、大學路、其他延伸區）是否完全符合中正大學學生日常習慣的稱呼？是否需要增減分區？
2. `cuisineTypes`（料理類型）與 `flavorTags`（口味特色）的受控詞彙表（Controlled Vocabulary）是否需要於 Week 2 定案，以確保篩選標籤整齊不零散？
3. 資料驗證嚴格度：若某家剛收錄的真實餐廳尚未取得菜單照片或電話，是否允許先以「待補」狀態上架，只要具備核心必備欄位（名稱、座標、區域、營業、來源與查證日期）即可？

---

## 八、店內實際價格政策與 Task 003 搜尋／篩選／排序規範 `[已確認]`

### 1. 店內實際價格政策（In-Store Actual Price Policy）
產品負責人已正式定案：**CCU Eats 公開價格僅以學生實際到店消費之店內實價為準，資料正確性永遠優先於資料完整度。**

- **核可公開的 5 種價格來源（`PUBLIC_PRICE_SOURCE_TYPES`）**（依優先順序）：
  1. `field_menu_photo`：人工實地拍攝的最新店內菜單
  2. `merchant_provided`：店家直接提供的價格
  3. `official_store_menu`：已確認適用於該分店的官方門市菜單
  4. `official_pickup_verified`：已確認與店內同價的官方自取點餐價格
  5. `recent_public_in_store_ref`：具明確日期、分店與店內依據的近期公開參考（須標示參考性質）
  *(向後相容別名：`in_store_verified`)*
- **禁止直接公開的價格來源（`PROHIBITED_PUBLIC_PRICE_SOURCE_TYPES`）**：
  - `delivery_reference`（Uber Eats / Foodpanda 等外送平台價格）
  - `online_unverified`（無法確認與店內同價的線上點餐平台）
  - `outdated_menu`（已過期或無法確認時效的歷史菜單／食記）
  - `ai_estimated` / `estimated`（AI 推估或無可靠店內依據的推估價格）
  - **禁止**以外送價格乘固定折扣係數或扣除抽成反推店內價。
- **內部研究資料隔離**：自公開資料移出之外送價與歷史食記價，完整保存於 `data/research/internal-price-research.json` 並於 Excel `13_內部研究價格參考` 唯讀顯示，**絕不進入前端程式碼與 `dist/` 建置產物**。
- **未知價格呈現規則**：地圖標記不顯示第二行價位；清單、快速預覽與詳情頁顯示「店內價格待更新」；菜單品項保留餐點名稱並省略售價；嚴禁顯示 `$0`、虛構金額或外送價格。

### 2. 人工一餐消費區間評估原則
- `pricing.typicalMealRange`（`min`–`max`）反映一般學生到店點一份主餐或合理餐點組合的消費，**不等於菜單最低單點配料至最高價**。
- 飲料店／甜點店等非正餐店家採合理單次消費區間，不強套正餐定義。
- 必須記錄 `basis`（評估依據）、`updatedAt`（查證日期）、`verificationStatus`（查證狀態）與 `reviewNote`（人工審查備註）；經人工確認（`field_verified`）之價格受保護不被低可信度資料自動覆寫。

### 3. 未來 Task 003 搜尋、篩選、排序與標籤規則（已實作純函式 [`pricePolicy.ts`](../src/features/restaurants/domain/pricePolicy.ts)）
- **預算篩選（`matchesPublicBudgetFilter`）**：僅比對符合上述 5 種店內來源之有效價位；外送價與未知價**一律回傳 `false`**（絕不視為 `$0` 或符合任何預算區間）。
- **價格排序（`compareRestaurantsByPublicPrice`）**：不論由低至高（`asc`）或由高至低（`desc`），**未知價位或無合規店內價之餐廳一律排列於已知店內價餐廳之後**。
- **預算需求標籤防呆（`canDeriveBudgetTag`）**：嚴禁由外送平台價格或未知價格自動推導「平價」「百元內」等學生需求標籤。

---

## 九、餐廳精簡顯示名稱（`displayName`）與地圖標記規範 `[已確認]`

### 1. 欄位定義與人工設定原則
- `name`（必填）：保留完整的正式店名與分店資訊（如「早安山丘（嘉義中正大學店）」、「晨間廚房（民雄中正大學店）」），**不得刪除分店資訊**。
- `displayName`（選填，正式資料建議逐家維護）：人工逐家設定的精簡顯示名稱（如「早安山丘」、「晨間廚房」），**禁止使用正規表示式無差別移除所有括號內容**；可透過 Excel `02_餐廳總表` 雙向維護。
- `aliases`（陣列）：保留別稱、英文名與俗稱。

### 2. 各畫面名稱使用規則
| 畫面／用途 | 採用欄位 | 說明 |
| :--- | :--- | :--- |
| 地圖標記 | `displayName`（缺漏時降級 `name`） | 保持極簡地圖高可讀性，減少分店後綴造成的文字截斷與擁擠 |
| 首頁餐廳清單 | `displayName` | 卡片標題簡潔俐落 |
| 快速預覽卡片 | `displayName` | 與地圖標記、首頁清單保持一致 |
| 餐廳詳細頁 | **`name`（正式完整名稱）** | 完整呈現分店資訊，確保地址與門市對應明確 |
| Google Maps 查看商家與導航 | **`name` ＋ 完整 `address`** | 維持精確跨縣市分店定位，避免導航至同名其他分店 |
| 未來搜尋（Task 003） | `name` ＋ `displayName` ＋ `aliases` | 透過 [`getRestaurantSearchableNames`](../src/features/restaurants/data/restaurantRepository.ts) 同時支援三種名稱比對 |

### 3. 已知偶發紀錄（括號渲染）
- 產品負責人曾於電腦版偶發觀察到左括號裁切現象，重新整理後已自然消失且目前無法重現；記錄為偶發非重現項目，系統保留中英文、全形括號 `（）`、半形括號 `()`、連字號與數字之基本文字渲染回歸測試。

---

## 十、候選穩定識別碼、正式階層式料理分類與人工資料蒐集工作契約（Task 002.3 最終版）`[已確認]`

1. **候選穩定識別碼（`candidateId`）**：`data/candidates/pending-restaurants.json` 之每筆候選餐廳均配置決定性 ASCII 識別碼（格式 `cand-<zone>-<sha1_8>`，透過 `generateCandidateId()` 產生），解決僅靠店名配對之易脆問題，並支援多人分工合併與店名更正。
2. **正式受控標籤與階層式料理分類（`cuisineTaxonomy.ts` / `tagDictionary.ts` / `tagProposals.ts`）**：
   - 正式受控字典共 **46 個標籤**：`12` 個既有料理大類 ID（映射 **11 個公開料理大類**，其中 `cafe` 與 `dessert` 歸屬 `咖啡與甜點` 並直接沿用既有穩定 ID，絕不重複建立）＋ **`13` 個新核准 `cuisine_subcategory` 細分類 ID**（連同沿用既有 ID 之 `cafe`、`dessert`，共 **15 個 PO 核准細分類**）＋ `6` 口味 ＋ `9` 用餐情境 ＋ `6` 學生與特殊需求 `feature`。
   - **15 個 PO 核准細分類**：飯類（`炒飯`、`丼飯／蓋飯`、`咖哩飯`；**`便當` 維持 `deferred` 暫緩且系統阻斷直接啟用**）、麵類（`乾麵／湯麵`、`牛肉麵`、`鍋燒麵`、`炒麵`、`義大利麵`）、台式小吃（`鍋貼／水餃`、`湯包`、`滷味`、`鹹水雞`）、異國料理（`西式排餐／牛排`）、咖啡與甜點（沿用 `cafe`、`dessert`）。
   - `RestaurantTagsSchema` 新增選用欄位 `cuisineSubcategories?: CuisineSubcategoryId[]`；定義核准不等於自動套用至任何餐廳（目前 15 家正式餐廳 `tags.cuisineSubcategories` 與 `tags.features` 皆為空）。
   - 固定公開非料理特色聚焦 **10 個核心標籤**；原有 11 個非核心標籤保留原 ID 與歷史關聯不刪除；16 個已駁回提案封存於治理紀錄；6 項系統動態屬性明文禁止建為靜態人工標籤。
   - **未來搜尋純函式契約**（`matchHierarchicalCuisineFilter` / `matchRestaurantFilterQuery`）：選大類涵蓋大類與所有子類（不強迫選細類，僅確認大類之店家仍可正常對應大類篩選）；同大類多選細類為 `OR`；與學生／時段／特殊需求跨面向組合為 `AND`。
3. **人工版工作簿隔離原則（`v1.2.0` / 工程版 `v2.4.0`）**：`CCU_Eats_人工資料蒐集版.xlsx`（相容 `v1.0.0`/`v1.1.0`/`v1.2.0`）僅為學生實地填寫介面，**並非正式資料庫**；嚴格區分 `已人工確認`（僅限 `field_verified`）、`公開網路資料查證（待實地確認）`（目前 13 家 `web_verified` 正式餐廳）與 `待實地確認`（2 家線索不足），絕不將公開網路查證誤標為已人工確認。所有變更須經 `pnpm convert:data:fieldwork` 進行版本雜湊檢核、三方合併衝突檢查、暫緩細分類阻斷（`DEFERRED_SUBCATEGORY_PROHIBITED`）、自然語言時段解析與工程版 Importer Dry-run 驗證。
4. **未查證招牌／推薦與外送人氣宣稱防護**：`dataValidator.ts` 透過 `UNVERIFIED_RECOMMENDED_ITEM`（Error）、`UNVERIFIED_SIGNATURE_ITEM`（Error）、`DELIVERY_POPULARITY_CLAIM`（Error）與 `UNVERIFIED_SIGNATURE_DISHES`（Warning）阻斷未經實地查證之品項在公開頁面冒充推薦或招牌餐點。
5. **內部研究價格與歷史未查證招牌追溯**：`data/research/internal-price-research.json` 隔離保存歷史移出之 49 筆外送品項、2 筆規格加價（`originalOptions`）與 Task 002.3 清理之 8 家未查證招牌／人氣宣稱（`unverifiedMenuSignatureArchive`），僅供內部查證追溯，嚴格不進入 `dist/`。

---

## 十一、在地道路路網、校園交通疊加層與出發地標擴充規範（Task 004）`[已確認]`

1. **出發地標擴充欄位（`data/landmarks.json`，`LandmarkSchema`）**：
   - `category` 支援 `'campus_gate' | 'campus' | 'dormitory' | 'landmark' | 'transit_hub'`（納入 `民雄車站（前站）`）。
   - 新增選用布林欄位：`isDefaultOrigin`（僅預設基準 `中正大學校門口` 為 `true`）、`isOriginOption`、`isInsideCampus`（區分校內外起迄情境）。
   - 所有地標座標皆須對應 OpenStreetMap 實際出入口或行人步道節點，不得以未核對建物中心點充數。
2. **校園交通規則疊加層（`data/campus-routing-overlay.json`，`CampusRoutingOverlaySchema`）**：
   - **`serviceArea`**：定義原始 OSM 邊界框（`west: 120.418, south: 23.532, east: 120.502, north: 23.582`）、校門口參考中心點與 `maxServiceRadiusMeters: 6500`；超出範圍時誠實標示直線參考並由使用者決定是否切換回校門口。
   - **`campusInteriorPolygon`**：界定中正校內禁止機車行駛區域（僅供步行及合規電動自行車牽行／指定車道評估）。
   - **`motorcycleParkingLots`（4 座已查證外圍停車場）**：含 `大門口東側`（X/Y 證）、`學士班宿舍`（限 X 證，位於校區西側）、`西南側門`（X/Y/Z 證）、`東側門`（X/Y/Z 證），各自獨立記錄機車入口（`scooterAccessPoint`）與校內步行接駁出口（`walkAccessPoint`），並於計算步行接駁段時納入出口至機車區之場內接駁距離。未指定特定停車場（`auto_nearest_reference`）時，僅能以 X/Y/Z 全車證通用場站作參考並明確標示車證資格未確認（`isPermitTierUnconfirmed: true`），不得擅自假設限 X 證或 X/Y 證場站可用。
   - **`modelParameters`**：明確標註 `isCalibratedFieldTiming: false`，區分道路幾何距離、模型基準假設速度（步行 `4.5 km/h`、`walkingStepsFactor: 0.7`；電動自行車外圍 `20 km/h`／校內慢車道 `15 km/h`／紅磚道牽行 `4.5 km/h`；機車幹道 `35`／支道 `30`／巷弄 `22 km/h`；外圍停取車緩衝各 `60` 秒；無路網粗估繞行係數 `1.25`）與尚未取得之實測行車秒數。
3. **預建置靜態路網產物（`public/routing/ccu-road-graph.v1.json`，`CompactRoadGraphSchema`）**：
   - 由 `pnpm build:routing` 自 `data/routing/osm-highway-extract.json` 建置，並納入 `pnpm validate:data` 驗證清單；節點採相對於 `metadata.origin` 之分米整數座標，保留道路分類、通行權限（行人／電動車騎行／電動車牽行／機車雙向／私人與封閉路段衝突標記 `IS_PRIVATE_OR_BLOCKED`）、邊狀態轉向限制（`restrictions` 與含 `skippedReasons` 之 `restrictionDiagnostics`）與來源授權署名（`© OpenStreetMap contributors`, ODbL）。
   - **轉向限制支援邊界誠實聲明**：支援以節點（`via type="node"`）為轉向樞紐之 `no_*`／`only_*`（含同 OSM way `no_u_turn` 僅阻斷原段迴轉而不阻斷直行、一般限制與 `restriction:motorcycle`／`restriction:bicycle` 並存獨立解析及 `except`）；明確辨識並記錄未支援之格式（如 `via type="way"`、時段條件 `restriction:conditional`／`hour_on`／`day_on` 及未識別型別），不於離線圖資偽造時段推論。
4. **條件識別契約、使用者隱私不寫盤與圖磚邊界誠實揭露**：
   - [`travelSessionStore.ts`](../src/features/routing/travelSessionStore.ts) 以標準化條件鍵 `conditionKey` 綁定每筆計算結果之 `estimatesConditionKey`，切換起點／運具／停車場時即時隔離過時結果，不以舊條件數據冒充新條件；降級模式之校內步行覆寫亦嚴格標註 `status: 'rough_estimate'`（`粗略估算（校內改計步行）`）。
   - 使用者 GPS 座標、定位精度與地圖點選之自訂出發點僅存於記憶體，嚴禁寫入 `LocalStorage`、`IndexedDB` 或在未經明示勾選下傳送至 Google Maps；同時介面誠實揭露瀏覽底圖時會向 OpenFreeMap 請求可視範圍底圖圖磚。




