# 餐廳資料格式與來源規範 — CCU Eats

**文件版本**：v0.1（Phase A 暫定 Schema 草案，待確認）

> [!IMPORTANT]
> **資料真實性與缺漏值處理鐵律 `[已確認]`**：
> 1. 嚴禁捏造任何真實餐廳名稱、地址、電話、價格、營業時間、照片來源或評價。
> 2. 開發／原型驗證用假資料必須完全隔離於 `data/fixtures/`，每筆資料須標記 `isMockData: true`，且介面必須顯示明顯的「測試資料」標示。
> 3. **允許缺漏／未知值**：若餐廳之價格、電話、營業時段、菜單照片或聯絡方式尚未查證取得，Schema 允許 `null` / `undefined`，前端顯示「待查證」或「未提供」，絕不得為填滿介面而輸入虛構預設值。
> 4. **資料讀取層分離**：所有資料解析、Zod 驗證與錯誤容錯集中於資料讀取模組（`src/features/restaurants/data/`），與 React UI 元件解耦，以便未來替換資料來源。
> 5. 所有正式上線餐廳資料皆須由產品負責人查證，並強制填寫 `sources`（資料來源）與 `lastVerifiedAt`（最後查證日期）。

---

## 一、資料檔案組織與分離原則 `[已確認]`

```text
data/
├── fixtures/
│   └── mock-restaurants.json    # 僅供 Phase C/D 技術原型與自動化測試使用（明確標記測試資料）
├── dining-zones.json            # 中正周邊三大餐飲生活區（小吃／中吃／大吃）結構化範圍與定位參考點
├── landmarks.json               # 中正大學必要參考地標（國立中正大學、中正大學校門口）
└── restaurants.json             # 正式環境餐廳主資料（Week 2 起由產品負責人查證建立）
```

- **單一事實來源（SSOT）**：以易於人工閱讀、Git Diff 審查與 Zod 驗證的結構化 JSON 維護，於執行期（或建置期）轉換為 MapLibre 所需的 GeoJSON `FeatureCollection`，避免同時維護兩份重複資料造成不同步。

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
- 每個 Feature 的 `properties` 僅放入地圖渲染與連動所需之輕量欄位（`id`、`slug`、`name`、`zone`、`priceMin`、`priceMax`、`isOpenNow`、`isMockData`），保持圖層輕量高速。

---

## 四、中正大學參考地標與三大餐飲區域資料 `[已確認]`

### 1. 校園必要參考地標（`data/landmarks.json`）
為達成「極簡地圖僅保留必要地標」與「無 GPS 權限時仍可估算距離與交通時間」，維護極簡校園地標清單（皆經 OpenStreetMap 向量圖資查證）：
- `國立中正大學`：`[120.47512, 23.56295]`（校園參考點）
- `中正大學校門口`：`[120.47186, 23.55852]`（預設出發基準點 `isDefaultOrigin: true`，大學路一段與神農路／中正大道口）

### 2. 中正周邊三大餐飲區域（`data/dining-zones.json`）
依產品負責人定義，結合 OpenStreetMap（OpenFreeMap）向量圖資與公開地址交叉查證建立結構化區域定義，供地圖統一視覺層級標籤與未來分區篩選／分類使用：

| `zoneId` | 名稱 | 主軸／涵蓋街道 | 標籤參考座標 `[lng, lat]` | 區域範圍 `bounds`（`[minLng, minLat, maxLng, maxLat]`） | 定位參考點（僅供定位參考，非正式收錄餐廳） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `xiaochi` | **小吃** | 升學路、升學一街、升學二街 | `[120.46888, 23.55886]` | `[120.46710, 23.55743, 120.46940, 23.55947]` | 財哥鹹酥雞（升學路與升學一街口 `[120.46869, 23.55882]`）、123活力早餐屋（大學路一段437號 `[120.46906, 23.55894]`） |
| `zhongchi` | **中吃** | 裕農路、裕農一街 | `[120.47000, 23.55796]` | `[120.46945, 23.55680, 120.47065, 23.55895]` | A-bao 民雄中正店（裕農路189號 `[120.46975, 23.55796]`） |
| `dachi` | **大吃** | 神農路主軸（校門口至食凡一帶）及左右延伸巷弄（神農一街、神農二街、神農路186巷、公園一街、富農一街） | `[120.47182, 23.55612]` | `[120.47066, 23.55471, 120.47501, 23.55852]` | 中正大學校門口（北端起點 `[120.47186, 23.55852]`）、食凡（神農路58號 `[120.47195, 23.55471]`） |

> [!NOTE]
> 上述 `referenceLandmarks` 皆以 `purpose: "location_anchor_only_not_listed_as_restaurant"` 明確標示，**僅作地理定位參考，不構成正式收錄之餐廳清單、菜單或評價資料**。地圖僅顯示統一風格的低對比純文字區域標籤，不疊加大面積色塊。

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
3. 資料驗證嚴格度：若某家剛收錄的真實餐廳尚未取得菜單照片或電話，是否允許先以「待補」狀態上架，只要具備核心必備欄位（名稱、座標、區域、價位、營業、來源與查證日期）即可？
