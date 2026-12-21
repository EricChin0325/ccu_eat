# 技術架構與選型評估 — CCU Eats

**文件版本**：v0.1（Phase A 技術評估報告，重大決策待確認）

> [!NOTE]
> 本文件所有技術規格、授權條款與免費方案限制皆已參照 2026 年官方文件查證。文內明確標註 **`[已確認]`**、**`[技術建議]`**、**`[暫定方案]`** 與 **`[待驗證問題]`**。

---

## 一、系統整體架構（Static-First SPA）`[技術建議]`

鑑於首版無會員系統、零營運成本限制、以及八週一人搭配 AI 開發的時程，**Static-First（純靜態前端 + 建置期資料驗證 + 本機個人化）** 是最兼顧開發效率、效能與零維護成本的架構。

```mermaid
flowchart TD
    subgraph Client["使用者瀏覽器 (Mobile First / Desktop)"]
        UI["React + Tailwind CSS v4 + shadcn/ui"]
        Router["React Router (Library Mode)"]
        Domain["核心領域模組\n(篩選 / 排序 / 營業判定 / 交通估算 / 本地推薦)"]
        MapAdapter["地圖抽象層 (MapLibre GL JS)\n含 WebGL 偵測與錯誤降級"]
        Storage["LocalStorage 個人化層\n(偏好 / 收藏 / 經同意之紀錄)"]

        UI --> Router
        UI --> Domain
        UI --> MapAdapter
        Domain --> Storage
    end

    subgraph Hosting["免費靜態託管 (Cloudflare Pages / Workers Static Assets)"]
        Static["靜態建置產物 (HTML / JS / CSS / 壓縮圖片)"]
        DataFiles["靜態餐廳資料 (JSON / GeoJSON)"]
    end

    subgraph TileService["外部向量圖磚 (免 API Key)"]
        OFM["OpenFreeMap Public Instance\n(OpenMapTiles Schema + OSM Data)"]
    end

    subgraph BuildCI["開發與建置管線 (Git + GitHub)"]
        Zod["Zod Schema 驗證與測試"]
        Vitest["Vitest 單元測試"]
        Playwright["Playwright 多尺寸實機測試"]
    end

    Client -- "HTTPS 靜態載入" --> Static
    Domain -- "載入已驗證資料" --> DataFiles
    MapAdapter -- "向量圖磚與字型請求" --> OFM
    BuildCI -- "驗證通過後建置 dist/" --> Hosting
```

### 架構核心優勢
1. **零伺服器與零資料庫營運成本**：無需管理後端 Runtime、冷啟動或資料庫連線上限。
2. **極高可用性與低延遲**：靜態資源與餐廳 JSON 由邊緣 CDN 全球快取配送，中正校園用餐尖峰時段也不會因並發存取而癱瘓。
3. **無平台鎖定**：建置結果為標準 `dist/` 靜態資料夾，可隨時無痛部署或遷移至 Cloudflare Pages、Cloudflare Workers Static Assets、GitHub Pages 或 Netlify。
4. **隱私零風險**：個人化偏好、收藏與紀錄完全保留在使用者瀏覽器端。

---

## 二、候選技術官方規格驗證與評估表 `[技術建議]`

以下逐項核對候選技術之相容性、維護性、開源授權與免費方案限制：

| 技術項目 | 建議定位／版本方向 | 授權條款 | 免費方案與限制 | 評估結論與建議 |
| :--- | :--- | :--- | :--- | :--- |
| **React** | React 19 | MIT | 完全免費開源 | **採用**。生態系成熟，與 shadcn/ui、React Router、Vite 整合最完整。 |
| **Vite** | Vite（搭配 Node 22） | MIT | 完全免費開源 | **採用**。開發 HMR 極快、靜態打包體積小，與 Vitest 共用設定零負擔。 |
| **TypeScript** | Strict Mode | Apache-2.0 | 完全免費開源 | **採用**。強型別保護餐廳資料欄位、地理座標與篩選邏輯，顯著降低 AI 協作回歸錯誤。 |
| **Tailwind CSS** | Tailwind CSS v4（`@tailwindcss/vite`） | MIT | 完全免費開源 | **採用**。v4 改採 CSS-first `@theme` 設定，免繁瑣 config，原生適合實作 Apple/Airbnb 細膩 Design Tokens 與深淺色主題。 |
| **shadcn/ui** | CLI 複製元件（支援 Tailwind v4 + React 19） | MIT | 完全免費開源 | **採用**。原始碼直接落於專案內（無黑箱套件鎖定），底層採用無障礙 Radix/Base 原語，極適合客製 Apple/Airbnb 混合視覺。 |
| **MapLibre GL JS** | 最新穩定版（原生 TypeScript） | BSD-3-Clause | 完全免費開源、無需 Access Token、可商用 | **採用**。GPU 加速向量圖磚渲染，支援動態自訂樣式、隱藏無關 POI、平滑縮放與深淺色切換。*注意：需內建 WebGL 支援偵測與降級機制。* |
| **OpenFreeMap** | 公共向量圖磚實例（`tiles.openfreemap.org`） | 專案 MIT；OSM 資料 ODbL；OpenMapTiles 樣式設計 CC BY 4.0 / 程式碼 BSD-3-Clause | 公共實例完全免費、**無請求次數限制**、免註冊、免 API Key、無 Cookie | **採用（須加抽象層與降級保護）**。無固定免費額度爆表風險，但為捐款維運之公共服務、**無 SLA 停機保證**，且不提供路線規劃／地理編碼。必須搭配載入失敗降級清單與可替換圖源介面。 |
| **JSON / GeoJSON** | Git 版控靜態 JSON（執行期或建置期轉 GeoJSON） | 開放標準 | 零成本 | **採用**。100–300 家餐廳資料經 gzip 壓縮僅數十 KB，瀏覽器端毫秒級篩選排序，無需後端搜尋引擎。 |
| **LocalStorage** | 瀏覽器原生 API（加版本號與安全包裝） | Web 標準 | 單一 Origin 通常約 5 MB | **採用**。儲存偏好、收藏與經同意的輕量紀錄（數 KB 級別）綽綽有餘；需防範無痕模式或配額例外。 |
| **React Router** | React Router v7 **Library Mode**（`react-router`） | MIT | 完全免費開源 | **採用 Library Mode**。*關鍵注意：不要採用 Framework Mode（SSR/Remix），因本專案為純靜態 SPA，Cloudflare 官方文件亦明確建議 SPA 使用 Library Mode。* |
| **Vitest** | Vitest + Testing Library + jsdom | MIT | 完全免費開源 | **採用**。原生相容 Vite，快速執行領域邏輯、資料驗證與元件測試。 |
| **Playwright** | `@playwright/test` | Apache-2.0 | 完全免費開源 | **採用**。支援真實 Chromium 多尺寸（375/390/430/1280）、`colorScheme` 切換、網路攔截模擬地圖失敗、截圖與 Console 錯誤檢查。 |
| **Cloudflare Pages** | 靜態託管（並比較 Cloudflare Workers Static Assets） | 商業服務（免費方案） | 免費方案：靜態請求與頻寬**無上限**；Pages 500 builds/月、20,000 檔案、單檔 25 MiB | **建議確認託管選擇（詳見下方比較）**。因建置為純靜態 `dist/`，兩者皆可零成本部署且無鎖定。 |
| **Git / GitHub** | 版本控制與協作 | 免費（公開／私人 repo） | 免費方案足以支撐本專案 | **採用**。搭配 GitHub Actions（可選）做自動 Lint / Test / Build 檢查。 |

### 建議補充的輕量開源工具 `[技術建議]`

為提升品質與可維護性，建議額外引入以下極輕量、無運維成本的標準工具（若同意將於 Phase B 安裝）：
1. **Zod（MIT）**：驗證 `data/*.json` 與 `LocalStorage` 讀取結果，確保餐廳資料缺欄或格式錯誤在建置／測試期即被攔截，避免線上升級炸裂。
2. **Lucide React（ISC）**：shadcn/ui 預設圖示庫，線條極簡一致，契合 Apple / Airbnb 視覺調性，且支援 Tree-shaking。
3. **ESLint（Flat Config）+ Prettier（MIT）**：統一程式碼品質與自動排版。
4. **pnpm**：比 npm 更快的套件安裝速度與更嚴格的依賴隔離（環境已內建 `pnpm 12.21.0`）。

### 瀏覽器支援與相容性基準 `[已確認]`

| 技術依賴 | 最低瀏覽器版本要求 | 說明與注意事項 |
| :--- | :--- | :--- |
| **Tailwind CSS v4** | **Safari 16.4+（含 iOS Safari 16.4+）**、**Chrome 111+**、**Firefox 128+** | 依賴原生 `@property`、`color-mix()`、Cascade Layers 與原生 CSS Nesting（無舊瀏覽器 polyfill 路徑）。特別留意舊版 iPhone（iOS 16.3 以下）無法完整支援，本專案以 Playwright WebKit 模擬驗證 iOS Safari 排版與互動相容性。 |
| **MapLibre GL JS** | 支援 **WebGL** 之現代瀏覽器（ES2019+） | 不支援 WebGL 或 WebGL Context 遺失時，自動降級為完整可用之餐廳清單體驗。 |
| **Node.js / pnpm** | 鎖定 `Node.js >= 22.0.0 < 23` 與 `pnpm` (`packageManager` + `pnpm-lock.yaml`) | 確保跨開發者與 CI 環境之建置結果完全可重現。 |

---

## 三、關鍵技術比較與風險緩解策略 `[已確認]`

### 1. 靜態部署與平台中立原則

根據 2026 年 Cloudflare 官方文件，**Cloudflare Pages**（免費 500 builds/月、自訂網域免移轉 DNS）與 **Cloudflare Workers Static Assets**（官方主推新專案方案、免費 3,000 建置分鐘/月）於免費方案皆提供無限靜態請求與頻寬。
- **已確認策略**：開發期維持**純靜態 `dist/` 平台中立**，不綁定任何平台專屬 SDK 或伺服器運算，並確保 SPA 子路由（如 `/restaurant/:slug`）直接存取或重新整理時正確 fallback 至 `index.html`。正式部署前再由產品負責人拍板目標平台，未經授權不得執行公開部署。

### 2. 版本控管之極簡地圖樣式與深淺色策略

為避免依賴遠端預設樣式可能異動的固定圖層 ID，並徹底達成低對比 Apple × Airbnb 視覺風格：
1. **客製淺色與深色樣式納入版控**：於 `src/features/map/styles/` 維護本專案專用的極簡淺色與深色 MapLibre Style 定義（保留來源、授權與 OpenFreeMap / OpenMapTiles / OpenStreetMap 必要署名）。
2. **依標準 OpenMapTiles Schema 渲染**：保留背景、綠地公園、水體（如中正大學寧靜湖）、建築物輪廓、道路／巷弄／步行路徑（`transportation` 各層級）與適度道路名稱；**完全隱藏無關商業 POI、景點與過多雜亂文字**。
3. **防護性樣式過濾器**：提供純函式 `stripIrrelevantPoiLayers()`，確保任何匯入樣式均去除無關 `poi` 圖層，並可由 Vitest 獨立驗證。
4. **原生 WebGL 縮放自適應獨立資料層**：中正大學必要地標（`data/landmarks.json`）、三大餐飲區域（`data/dining-zones.json`）與餐廳標記皆使用獨立 GeoJSON Source 與 MapLibre 原生 WebGL `symbol` 圖層，完全捨棄 HTML DOM Marker；依縮放層級與 2D 碰撞結果自動切換「雙行餐廳名稱＋小字價格（`zoom >= 15.4`）」、「精簡餐廳名稱（`14.6 <= zoom < 15.4`）」與「簡化圓形餐具圖標（`zoom < 14.6` 或密集碰撞）」，透過 `styleimagemissing` 按需快取 `@2x` 精靈與 `useRef` 相機追蹤，維持 0 DOM Marker 與拖動期間 0 React 重繪。
5. **Google Maps 風格底部面板與狀態保留**：手機版以常駐全版地圖搭配 GPU `translate3d` 可拖曳底部面板（`map` / `split` / `list` 三段 Snap Points，支援單階拖動與「滑到底」快滑），桌面版以可收合左側抽屜切換；任何模式與淺／深色切換皆保留地圖中心、縮放比例與選取餐廳，且不重新掛載地圖實例。
6. **生活圈下拉導覽與精簡署名**：地圖左上整合「中正大學」回預設視角膠囊與「小吃／中吃／大吃」下拉選單；行動版採用預設摺疊之 `AttributionControl({ compact: true })`（右下角 `ⓘ` 按鈕緊貼底部面板上緣，點擊展開完整署名連結）。

### 3. 地圖可用性、簡潔圖源抽象與分級異常處理

圖源抽象層保持精簡（集中於 `src/features/map/tileSource.ts`，不預先過度設計多圖源切換系統），並嚴格區分**局部暫時錯誤**與**整體地圖不可用**：
- **局部暫時錯誤（非致命）**：個別圖磚請求暫時失敗時，記錄連續錯誤次數／時間窗，不立即中斷地圖或強制切到清單模式；若圖磚於短時間內恢復則自動清除警告。
- **整體地圖不可用（致命降級）**：發生以下任一情境時，顯示友善錯誤提示與「重試載入地圖」按鈕，同時確保餐廳清單與快速預覽可完整操作：
  1. WebGL 初始化失敗或不支援 WebGL。
  2. WebGL Context Loss（嘗試監聽 `webglcontextrestored` 自動恢復，無法恢復則進入降級）。
  3. 地圖樣式載入失敗或逾時。
  4. 連續圖磚請求失敗超過門檻（圖磚服務持續無法載入）。
  5. 瀏覽器偵測為離線（`navigator.onLine === false`）或網路連線異常。

### 4. 交通距離與時間計算（零持續營運成本靜態道路網路方案）`[已確認]`

OpenFreeMap 僅提供地圖向量圖磚而不含路線規劃服務，商業 Routing API 亦有長期計費風險。經 Task 004 技術可行性評估與產品負責人審核後，正式採用 **「預建置在地靜態路網 ＋ 校園交通規則疊加層 ＋ 瀏覽器端路徑計算 ＋ 誠實標示降級估算」**：

1. **原始 OSM 道路萃取與建置期路網（`scripts/build-road-graph.ts`）**：
   - 直接自 `api.openstreetmap.org/api/0.6/map` 取得中正大學校園、大吃／中吃／小吃、豐收、松山與民雄車站（約 `8.6 km × 5.5 km`）之原始 OSM 道路拓樸、權限標籤、單向道、階梯、`surface=bricks`、門禁與轉向限制（保存於 `data/routing/osm-highway-extract.json`；目前原始範圍內僅存在 1 筆上游殘缺 relation `13768668`，管線已記錄於含 `skippedReasons` 之 `restrictionDiagnostics`，並支援一般與運具特定限制並存、`no_u_turn` 同路段迴轉語意，以及誠實跳過記錄 `via=way`／時段條件等未支援形式）。
   - 壓縮為分米單位相對整數座標之靜態 JSON 圖資 `public/routing/ccu-road-graph.v1.json`（`9,186` 節點 / `10,086` 路段；約 `324.8 KB` raw / `111.8 KB` gzip / `77.8 KB` Brotli）。
2. **三種交通方式、邊狀態轉向限制與合法接駁（`data/campus-routing-overlay.json`、`src/features/routing/`）**：
   - **邊狀態 Dijkstra、交會節點出發／抵達與合法吸附**：採用「有向路段狀態」Dijkstra，支援起迄點精確或經分米反算位於單雙向交會節點時由所有合法出射／入射路段接駁而不受任意單向吸附段封鎖，並於非節點交會時完整執行 `no_turn`、`only_turn` 與運具例外規則；車輛直附限制於 `50m` 且禁止跨越階梯（`steps`）、上鎖／私人路段（`IS_PRIVATE_OR_BLOCKED`）或深層步行區。
   - **步行**：納入人行道、紅磚道、階梯（`walkingStepsFactor: 0.7`）與校園步行捷徑，不受汽機車單向限制（`4.5 km/h`）。
   - **電動自行車**：單一 UI 選項涵蓋電動輔助自行車與微型電動二輪車（附車證、掛牌／保險與安全帽提示；校外 `20 km/h`／校內慢車道 `15 km/h`）；嚴禁逆向與階梯，校內紅磚道與步行區依規範改採牽行速率（`4.5 km/h`），並維持一般限制與電動慢車合法保守原則。
   - **機車**：嚴禁進入校內道路與人行道（校外幹道 `35`／支道 `30`／巷弄 `22 km/h`，停取車緩衝各 `60` 秒），實作四種起迄情境並於轉乘段計入場內步行／機車出入口接駁距離；路網降級估算同樣尊重使用者指定停車場，校內步行覆寫仍明確標為 `rough_estimate`，未指定車證時僅以 `X/Y/Z` 全車證通用場站作參考。
3. **Web Worker 計算隔離、條件一致性與隱私保護（`routing.worker.ts`、`travelSessionStore.ts`）**：
   - 使用者主動點擊定位控制元件後才請求 GPS，且座標與自訂起點僅存活於本次記憶體（絕不寫入 `LocalStorage`／`IndexedDB`）；預設基準為已查證之「中正大學校門口」，並以單調遞增 `originRequestSeq`、`calcSeq` 與 `conditionKey`/`estimatesConditionKey` 契約確保切換起點／運具／停車場期間過時計算不冒充新條件結果。
   - 路網查詢於背景 Web Worker 執行（若瀏覽器不支援則安全降級至主執行緒或無路網轉乘粗估），清單、快速預覽、詳情頁與 `durationSeconds`／`exactDistanceMeters` 排序同步維持版面穩定更新狀態。

---

## 四、建議專案目錄結構 `[已確認]`

採用依功能切分（Feature-based）之模組化目錄，便於單人與 AI 分階段擴充與獨立測試：

```text
ccu_eat/
├── docs/                         # 產品與技術規格文件（含 DATA_COLLECTION_GUIDE.md）
├── scripts/                      # Node 22 原生 CLI 工具（validate-data.ts、build-road-graph.ts、import/export）
├── data/
│   ├── candidates/               # 待實地查證、衝突或邊界待確認候選餐廳（不進正式首頁）
│   ├── fixtures/                 # 自動化測試與原型降級用模擬資料（不進 dist/）
│   ├── routing/                  # 原始 OSM 道路萃取資料（osm-highway-extract.json）
│   ├── templates/                # CSV / JSON 餐廳與菜單維護範本
│   ├── campus-routing-overlay.json # 服務範圍、校園禁行區多邊形、4 座外圍機車停車場與模式參數
│   ├── dining-zones.json         # 小吃／中吃／大吃三層地理定義（Camera / Geometry / Label）
│   ├── landmarks.json            # 中正大學與民雄車站出發地標（已查證出入口）
│   └── restaurants.json          # 正式已查證餐廳資料（SSOT）
├── public/
│   └── routing/                  # 建置期靜態路網產物（ccu-road-graph.v1.json，執行期按需 fetch）
├── src/
│   ├── app/                      # 應用程式進入點、Router、Theme Provider
│   ├── features/
│   │   ├── map/                  # 懶載入 MapLibre 封裝、極簡樣式、WebGL 精靈、TravelModeSelector、OriginControlButton
│   │   ├── search/               # 精簡搜尋／單行快速篩選列、全螢幕草稿態篩選面板與距離／時間排序
│   │   ├── routing/              # 靜態路網引擎（graphEngine）、Web Worker、降級估算與記憶體出發點狀態
│   │   ├── restaurants/
│   │   │   ├── components/       # 清單（含 5 類誠實空結果診斷）、快速預覽與詳情頁模組（detail/* 含 Lightbox）
│   │   │   ├── data/             # Zod 正式 Schema、cuisineTaxonomy、tagDictionary、單例快取 Repository
│   │   │   └── domain/           # 純函式引擎（searchEngine、pricePolicy、zoneClassification、openingHours、freshness）
│   │   └── preferences/          # 本機偏好、收藏、「不知道吃什麼？」推薦引擎（Task 005，首版不含行為紀錄）
│   ├── shared/
│   │   ├── components/ui/        # shadcn/ui 基礎元件
│   │   ├── hooks/                # 系統主題、MediaQuery 等共用語意 Hooks
│   │   └── lib/                  # 共用工具（cn 等）
│   └── styles/
│       └── globals.css           # Tailwind v4、Apple/Airbnb Design Tokens、深淺色變數
├── tests/
│   ├── e2e/                      # Playwright 跨尺寸、主題、連動、路徑計算、詳情頁與錯誤降級測試
│   └── perf/                     # 隔離之 30/50/100 壓測與開發專用生活圈邊界對照頁（不進入 dist/）
├── AGENTS.md
└── README.md
```

---

## 五、待驗證技術問題（將於 Phase C / D 實測）`[待驗證問題]`

1. **OpenFreeMap 實際圖磚與繁體中文標籤品質**：中正大學周邊（民雄三興村／大學路／神農路）在 OpenFreeMap 向量圖磚中的建築輪廓、道路名稱與 `Noto Sans` 繁體中文字型渲染是否清晰？
2. **OpenFreeMap 樣式圖層過濾精準度**：實際載入 `positron` / `dark`（或自訂樣式）後，哪些 `source-layer` 與 `layer id` 對應無關 POI，過濾後是否能同時保留道路與建築物清晰度？
3. **本機測試環境 WebGL 渲染行為**：此開發環境已預裝 `/usr/bin/google-chrome`，需在 Phase D 實測 Playwright 無頭模式下 MapLibre WebGL 是否能正常渲染（或需啟用 SwiftShader / ANGLE 參數），以確保真實地圖畫面截圖驗證。
4. **SPA 路由重新整理相容性**：部署至靜態主機後，直接開啟 `/restaurant/:slug` 時 SPA Fallback 行為是否正確（Cloudflare Pages 預設無根目錄 `404.html` 即自動 fallback 至 `index.html`，Workers Static Assets 則透過 `not_found_handling: "single-page-application"` 設定）。

### Task 007 地圖雷達

- HomePage 從手機與桌面的 WhatToEatPanel 開啟延遲載入的 RadarDialog。原生 dialog 負責鍵盤焦點與阻擋底層操作。抽選期間不卸載首頁地圖、清單或推薦。
- src/features/radar/draw.ts 透過 filterAndSortRestaurants 與公開資料建立候選池，drawOne 接受亂數來源以便測試。候選 ID 排序後的集合識別不受排序權重影響。
- RadarStage 只在掃描與揭曉期間借用 CampusMap 的地圖。用 project 將候選位置轉為畫面座標，依相對方位讓點位亮起，再以短距離鏡頭鎖定已選出的座標。暫時鏡頭不寫入首頁快照。關閉、修改條件及導頁時清理計時器、事件和 ResizeObserver，還原圖層與鏡頭。
- 結果卡讀取首頁有效交通估算及既有價位、營業時間、特色、Google Maps 連結函式。未增加資料欄位、儲存鍵或外部服務。
- Task 007.1 由 scan.ts 以 Web Mercator 平面最遠點距離決定圓形取景。RadarStage 於鏡頭就定位後重新投影，使用同一動畫幀的指針角度判定各點退場，鎖定時追蹤中選位置。揭曉由掃描完成事件驅動，離開時取消動畫幀及轉場計時器。
- Task 007.2 在借用地圖前保存首頁鏡頭，將原地圖框位移折算為全螢幕畫布的 padding。取景與返回時以同一地圖實例內插 padding 和鏡頭，避免逐幀重設畫布大小。homeMotion.ts 用獨立的 translate 控制收合及還原，保留底部面板拖曳與清單捲動狀態。
