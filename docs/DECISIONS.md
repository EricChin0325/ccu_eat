# 重大技術決策與取捨紀錄（ADR）— CCU Eats

本文件記錄 CCU Eats 專案所有重大架構決策、替代方案比較與取捨依據。

狀態定義：
- **`[已確認]`**：已由產品負責人確認定案。
- **`[暫定方案]`**：依已確認方針推進，待後續階段視實測結果微調。

---

## ADR-001：採用 Static-First SPA 架構（首版零後端、無會員系統）
- **狀態**：`[已確認]`
- **決策**：全站以純靜態前端（Vite + React SPA）建置，餐廳資料以 Git 管理的靜態 JSON 載入，個人化資料僅儲存於瀏覽器 `LocalStorage`，不引入 SSR 或不必要的後端。
- **取捨分析**：
  - **優點**：營運成本為 `$0`、無伺服器維運負擔、無資料庫冷啟動或連線瓶頸、隱私風險最低、8 週開發速度最快。
  - **代價**：無法跨裝置同步收藏、不支援即時動態使用者留言（已明確列為首版暫緩項目）、更新餐廳資料需透過 Git commit 觸發重建部署。
  - **演進彈性**：資料讀取與領域邏輯與 UI 元件分離，未來若擴充後端 API 可平滑替換資料來源。

---

## ADR-002：前端技術棧（React + Vite + TypeScript + Tailwind CSS v4 + shadcn/ui + React Router v7 Declarative Mode）
- **狀態**：`[已確認]`
- **決策**：
  - 核心採用 React + Vite + TypeScript（strict mode）+ Tailwind CSS v4（`@tailwindcss/vite`）+ shadcn/ui + **React Router v7 Library / Declarative Mode**（`BrowserRouter` / `Routes` / `Route`）。
  - 補充輕量開源依賴：**Zod**（MIT）、**Lucide React**（ISC）、**ESLint + Prettier**，並以 **pnpm** 搭配鎖定之 `packageManager`、`engines` 與 `pnpm-lock.yaml` 確保跨環境可重現建置。
- **瀏覽器相容性取捨（Tailwind CSS v4）**：
  - Tailwind CSS v4 依賴現代原生 CSS 能力（`@property`、`color-mix()`、Cascade Layers、原生 CSS Nesting），官方最低瀏覽器支援版本為 **Safari 16.4+（含 iOS Safari 16.4+）**、**Chrome 111+**、**Firefox 128+**。
  - 中正大學學生使用之行動裝置（iOS 16.4 發布於 2023 年 3 月）覆蓋率高，採 v4 可獲得 CSS-first `@theme` Design Tokens 與極速建置效益；惟需於測試與技術文件明確記錄此相容門檻，並於 Playwright 納入 WebKit 引擎驗證。
- **替代方案與取捨**：
  - **React Router Framework Mode（SSR）vs. Declarative Mode（SPA）**：本專案為純靜態 SPA，採用 Declarative Mode 最輕量且完全相容任意靜態主機。

---

## ADR-003：地圖引擎、圖源抽象層與異常分級降級策略（MapLibre GL JS + OpenFreeMap）
- **狀態**：`[已確認]`
- **決策**：採用 **MapLibre GL JS（BSD-3-Clause）** 搭配 **OpenFreeMap（MIT / OSM ODbL）** 向量圖磚服務，建立**簡潔可替換圖源抽象層**（不預先過度設計多圖源系統）與**分級異常處理機制**：
  - **致命異常（自動切換降級提示並提供重試，清單維持完整可用）**：WebGL 初始化失敗、WebGL Context Loss（含自動恢復嘗試）、地圖樣式載入失敗、連續多次圖磚請求失敗導致整體地圖不可用、離線／網路連線異常。
  - **局部暫時異常（不中斷地圖操作）**：個別圖磚偶發載入失敗時，僅於內部記錄並顯示輕量非阻斷狀態或靜默重試，不立即強制切換至純清單模式。
- **替代方案與取捨**：
  - **Leaflet vs. MapLibre GL JS**：向量地圖能自訂低對比極簡底圖、移除無關 POI 與流暢切換深淺色；透過完善 WebGL 偵測與降級確保不可用裝置仍可使用清單。
  - **OpenFreeMap 無 SLA 備援**：所有圖源 URL 與歸屬資訊集中於 `src/features/map/tileSource.ts`，未來必要時可單點替換為自託管 PMTiles（如 Cloudflare R2）或其他 OpenMapTiles 相容服務。

---

## ADR-004：版本控管之客製極簡淺／深色地圖樣式與原生 WebGL 獨立餐廳圖層
- **狀態**：`[已確認]`（Task 001.1 / 001.2 優化更新）
- **決策**：
  1. **版本控管樣式**：將客製化之淺色與深色 MapLibre 樣式直接納入 Git 版本管理（保留 OpenFreeMap / OpenMapTiles / OpenStreetMap 來源、授權與必要署名），直接對接標準 OpenMapTiles Vector Schema（`landcover`、`landuse`、`park`、`water`、`waterway`、`building`、`transportation`、`transportation_name`、`place`），**不依賴遠端預設樣式可能變動的固定圖層 ID**；同時保留純函式樣式過濾器作為防護層，確保任何底圖樣式輸入皆過濾無關商業 POI。
  2. **視覺層級與生活圈快速導覽**：保留道路、巷弄、步行路徑、建築物輪廓、中正大學必要地標（`data/landmarks.json`）與統一視覺層級之三大餐飲區域標籤（`小吃`、`中吃`、`大吃`，來自 `data/dining-zones.json`，含結構化 `center`、`zoom`、`bounds` 供下拉選單跳轉與未來篩選共用，不繪製大面積色塊）；地圖左上整合「中正大學」膠囊與生活圈下拉按鈕。
  3. **原生 WebGL 縮放自適應三層餐廳標記（GeoJSON Source + Symbol Layer）**：
     - 餐廳標記完全捨棄 HTML DOM `maplibregl.Marker`，由單一獨立 GeoJSON Source（`ccu-restaurants-source`）驅動四個原生 WebGL `symbol` 圖層，並透過 MapLibre `styleimagemissing` 按需快取繪製 `@2x` 精靈（`src/features/map/markerImages.ts`），維持 **0 DOM Marker** 與互動過程 **0 次 React 重繪**：
       - **放大（`zoom >= 15.4`）**：顯示雙行卡片標記（第一行餐廳名稱為主、第二行小字價格為輔），彼此碰撞重疊時自動退回底層簡化餐具圖標。
       - **中度縮放（`14.6 <= zoom < 15.4`）**：顯示精簡單行餐廳名稱膠囊，碰撞時退回簡化餐具圖標。
       - **縮小或密集重疊（`zoom < 14.6` 或發生碰撞）**：自動切換為簡化圓形餐具圖標（fork & knife icon），避免文字互疊遮擋。
       - **選取態（`ccu-restaurants-selected`）**：永遠置頂且不因碰撞隱藏，放大與中度縮放顯示高對比珊瑚紅雙行詳情標記，縮小狀態顯示高對比珊瑚紅圓形餐具圖標。
  4. **Google Maps 風格底部面板與行動版空間配置**：
     - 手機版捨棄頂部三分段 Tabs，改採 GPU `translate3d` 驅動之可拖曳三段式底部面板（`map` / `split` / `list`，實作於 `MobileBottomSheet.tsx` 與純函式狀態機 `bottomSheet.ts`），底層地圖維持常駐不卸載、不閃爍，並以 MapLibre `padding` 與 `--map-bottom-inset` 自動避開底部面板；桌面版則採可收合左側抽屜與展開全清單按鈕。
     - 行動版維持預設摺疊之 `AttributionControl({ compact: true })`（右下角 `ⓘ` 按鈕緊貼底部面板上緣，點擊展開完整署名連結）。
  5. **中文字型策略**：搭配 MapLibre `localIdeographFontFamily` 與 OpenFreeMap Noto Sans 字型，兼顧繁體中文清晰度與低網路開銷。

---

## ADR-005：資料架構、Schema 驗證與未知值處理（JSON / GeoJSON + Zod）
- **狀態**：`[已確認]`
- **決策**：
  - 以結構化 JSON 儲存餐廳資料，並以 **Zod** 進行嚴格 Schema 驗證；資料讀取透過獨立 Repository / Data Access 層與 UI 元件完全分離，保留未來替換資料來源的能力。
  - 明確區分測試資料（`data/fixtures/`，`isMockData: true`）與正式資料（`data/restaurants.json`）。
  - **允許缺漏／未知值**：若真實餐廳部分資訊（如電話、菜單照片、部分時段）尚未查證取得，Schema 必須允許 `null` 或 `undefined`，UI 顯示「待查證／未提供」，嚴禁為通過型別檢查而虛構資料。

---

## ADR-006：靜態託管平台（開發期維持平台中立）
- **狀態**：`[已確認]`
- **決策**：
  - 開發階段保持**純靜態 `dist/` 平台中立**，不綁定 Cloudflare Pages 或 Cloudflare Workers Static Assets，不引入平台專屬 SDK、付費服務或伺服器運算，且未經授權不執行公開部署。
  - 建置產物須確保 SPA 子路由（如 `/restaurant/:slug`）直接開啟與重新整理時能正確回退至 `index.html`。
  - 正式部署前再依當時 Cloudflare Pages 與 Workers Static Assets 的官方方案與限制拍板。

---

## ADR-007：自動化測試與實機／模擬區分策略（Vitest + Playwright）
- **狀態**：`[已確認]`
- **決策**：
  - **Vitest + Testing Library**：驗證資料 Schema、錯誤／缺漏資料防禦、樣式過濾器、地圖錯誤分類器、狀態管理與元件互動。
  - **Playwright（Chromium + WebKit）**：驗證 `375px`、`390px`、`430px`、`1280px` 視口、觸控操作與零水平溢出、地圖與清單雙向連動、三模式與深淺色切換之狀態保留、地圖隱藏後重新顯示、地圖載入異常與重試、Console 零錯誤與基礎效能指標。
  - **實機與模擬誠實區分**：本開發環境為遠端 Linux VM，Playwright 僅代表瀏覽器模擬測試（Emulation），報告中明確區分「瀏覽器模擬驗證」與「真實手機實機測試」，絕不混為一談。

---

## ADR-008：零付費 API 的距離與交通時間估算
- **狀態**：`[暫定方案]`（Week 3 實作前確認細節）
- **決策方向**：首版不串接任何計費 Routing API；改以「Haversine 直線距離 × 道路曲折係數 + 交通方式速率模型」估算，並允許每家餐廳在 JSON 內填寫實地查證之覆寫時間與便利性備註；導航需求導向外部地圖連結，不儲存使用者精確 GPS 軌跡。在 Week 3 估算引擎未上線前，詳情頁嚴禁捏造距離與分鐘數，僅展示實地查證之交通便利性備註。

---

## ADR-009：生活圈三層地理模型分離（Camera Bounds / Zone Geometry / Label Anchor）與規則式分類引擎
- **狀態**：`[已確認]`（Task 002-A 實作）
- **決策**：
  1. `data/dining-zones.json` 嚴格分離三組地理用途：`center / zoom / bounds`（僅供下拉導覽鏡頭跳轉）、`geometry` / `corridorLine`（GeoJSON `Polygon` / `LineString`，對齊產品負責人手繪標註圖與 OpenStreetMap 路網，僅供自動分類與開發期驗收對照）、`labelCoordinates`（僅供地圖低對比純文字標示）。
  2. **正式首頁絕不渲染彩色生活圈多邊形色塊**；開發期邊界對照圖隔離於 `tests/perf/zone-preview.html`，不納入 `dist/` 建置。
  3. 餐廳生活圈歸屬（`src/features/restaurants/domain/zoneClassification.ts`）依固定優先序判定：`manual_override` → `verified_local_info` → `geometry_match`（距邊界 `< 10m` 標註 `boundary_review`）→ `on_campus` → 距離受限之 `road_address_match` → `extended_area` / `needs_review`，絕不以盲目最近中心點強行指派。

---

## ADR-010：詳情頁零地圖下載拆包（React.lazy）與單例快取資料讀取層
- **狀態**：`[已確認]`（Task 002-F / 002-G 實作）
- **決策**：
  1. 將 `CampusMap`（含 `maplibre-gl` 與 `maplibre-gl.css`）改以 `React.lazy` 動態載入，確保使用者直接透過分享網址開啟 `/restaurant/:slug` 時完全不下載 ~1 MB 地圖引擎 JS 與 ~70 KB 地圖 CSS。
  2. 將 `loadProductionRestaurants()`（`data/restaurants.json`）與 `loadPrototypeRestaurants()`（`data/fixtures/mock-restaurants.json`）分離為獨立模組，使正式建置產物 `dist/` 零模擬資料殘留；並以模組單例快取 Zod 解析結果，消除跨頁切換重複驗證成本。
  3. 透過輕量記憶體狀態層（`src/features/map/homeViewState.ts`）保留首頁地圖中心、縮放、選取餐廳、Bottom Sheet 模式、啟用生活圈與清單捲動位置，達成「首頁 ↔ 詳細頁」無縫往返體驗。

---

## ADR-011：Google Maps 風格底端定位圖標、容器內清單捲動、官方導航網址與雙向 Excel 維護管線
- **狀態**：`[已確認]`（Task 002.1 實作）
- **決策**：
  1. **底端定位針 + 右側自適應 WebGL 文字（取代置中寬膠囊）**：餐廳標記全面改為底端尖點錨定（`icon-anchor: 'bottom'`）之 4 張共用 `@2x` 水滴定位精靈（`ccu-pin:{light|dark}:{def|sel}`），文字採 MapLibre 原生 `symbol` 圖層右側顯示（`text-anchor: 'left'`、`text-justify: 'left'`、`text-offset` 與 `['format', ...]` 條件式雙行），未知價位時直接省略第二行以消除視覺雜訊，維持 **0 DOM Marker** 與拖動 **0 次 React 重繪**。
  2. **容器隔離捲動修復手機地圖模式底部空白**：移除 `RestaurantList` 中會連帶捲動 `<main>` 的原生 `Element.scrollIntoView()`，改為僅在清單可見（`viewMode !== 'map'`）時透過 `scrollContainer.scrollTo()` 捲動專屬捲動容器，並搭配 `overflow-clip` 與地圖模式清單收合（`maxHeight: 0`）徹底防止行動版視口位移。
  3. **免費官方 Google Maps 網址規則**：導航連結採 `https://www.google.com/maps/dir/?api=1&destination=...`、商家檢視連結採 `https://www.google.com/maps/search/?api=1&query=...`，優先以完整「餐廳名 + 清理後地址」組成語意化查詢，僅於地址完全缺漏時誠實降級為座標，零付費 API、嚴禁捏造 Place ID。
  4. **開發期專屬雙向 Excel 維護工具（`exceljs`，MIT License）**：將 `exceljs` 嚴格置於 `devDependencies`，透過 `pnpm export:data:xlsx` 與 `pnpm import:data:xlsx`（預設 `--dry-run`、三態儲存格規則、SHA-256 版本衝突檢查、`field_verified` 與 `manual_override` 保護、標準工作表）提供產品負責人批次維護與實地核對工作流，並確保 `dist/` 建置產物與公開網站零打包任何 Excel 套件、試算表檔案或候選／歇業名單。

---

## ADR-012：店內實際價格政策、內部研究價格隔離與 Excel Schema v2.0.0 人工治理強化
- **狀態**：`[已確認]`（Task 002.1 補充需求定案）
- **決策**：
  1. **嚴格店內實際價格政策**：公開價格（地圖、清單、快速預覽、詳情頁、菜單品項與未來 Task 003 預算篩選／排序）僅採用 5 種合規店內來源（`field_menu_photo`、`merchant_provided`、`official_store_menu`、`official_pickup_verified`、`recent_public_in_store_ref`，含相容別名 `in_store_verified`）。全面移出 Uber Eats / Foodpanda 外送參考價、過期食記價與任何推估價格；缺漏時公開介面顯示「店內價格待更新」（地圖直接省略第二行，絕不顯示 `$0` 或外送價）。
  2. **合法研究資料獨立保存、零外洩建置**：既有合法蒐集之外送與歷史食記價格不直接刪除，全數移轉至獨立研究檔案 `data/research/internal-price-research.json`（並唯讀顯示於 Excel `13_內部研究價格參考`），且透過 `dataValidator.ts`、`excelImporter.ts` 與 `dist/` 建置掃描三重防線保證絕不回流公開網站。
  3. **Excel Schema 升級至 `2.0.0`（15 工作表）與產品負責人把關**：
     - 雙語標題列＋凍結第 2 列中文欄位權限說明＋凍結左側識別欄，大幅降低人工誤填門檻，並新增 `14_填寫範例` 唯讀工作表。
     - 全面補強 `02_餐廳總表`（完整店內價與 `poApprovedPublish` 把關）、`03_營業時間`（支援單日 3 段以上、特殊日期與臨時休業）、`04_菜單與餐點`（獨立 `priceSource`、規格價、加購價、查證狀態與審查備註）、`05_餐廳標籤`（標籤來源、查證狀態、查證日期與備註）、`09_資料來源`（欄位層級 `fieldSources` 雙向維護）、`10_候選餐廳`（經緯度、人工確認生活圈、查證日期、審查狀態、升格申請與備註）、`12_待實地調查`（100% 涵蓋 15 家缺店內價正式餐廳與全部 33 家候選餐廳）。
     - **不自動公開原則**：新增正式餐廳須顯式填寫 `poApprovedPublish = Y` 始得進入 `data/restaurants.json`，否則即使格式完全合法仍先暫存於 `10_候選餐廳` 等待產品負責人核准。

---

## ADR-013：單一封閉 Cubic Bézier @3x 向量定位圖釘與餐廳精簡顯示名稱（`displayName`）分層
- **狀態**：`[已確認]`（Task 002.2 補充實作）
- **背景**：Task 002.1 實體手機驗收通過核心功能，但發現舊版定位圖釘以圓弧與三角形拼接產生肩部折角、選取光暈呈圓盤狀與水滴輪廓不協調，且地圖／清單顯示完整分店後綴（如「（民雄中正大學店）」）略顯冗長。
- **決策**：
  1. **單一封閉 $C^1$ Cubic Bézier 向量路徑 + `@3x` 精靈（[`pinVector.ts`](../src/features/map/pinVector.ts)、[`markerImages.ts`](../src/features/map/markerImages.ts)）**：
     - 改以 4 段嚴格切線連續（$C^1$）之單一封閉三次貝茲曲線繪製水滴輪廓，先繪製 `2 × borderWidth` 圓角白色外框再覆蓋珊瑚紅主體填充，確保全周長與尖端白框粗細完全一致且不侵蝕內徑。
     - 選取態改以與水滴輪廓完全一致之垂直漸層高斯光暈（於尖端前平滑淡出至透明度 `0`），消除水平裁切與圓盤違和感，並維持預設／選取兩態皆固定 `padBottom = 1.0` 邏輯像素，確保 `icon-anchor: 'bottom'` 切換選取時 **0px 錨點偏移**。
     - 將共用 4 張圖釘精靈升級為 `pixelRatio: 3`（`@3x`），匹配現代 3× 高 DPI 手機原生顯示並提供電腦版更細緻的抗鋸齒縮放，同時維持 0 DOM Marker 架構。
  2. **人工逐家設定 `displayName`（Schema 與 Excel 升級至 `v2.1.0`）**：
     - 保留正式完整名稱 `name`（供詳細頁與 Google Maps 導航／查看商家使用），新增可透過 Excel `02_餐廳總表` 雙向維護的 `displayName` 供地圖標記、首頁餐廳清單與快速預覽卡片使用，嚴禁以正規表示式盲刪括號；同步提供 `getRestaurantSearchableNames()` 供未來 Task 003 搜尋完整覆蓋 `name`、`displayName` 與 `aliases`。
  3. **偶發括號裁切紀錄**：電腦版曾偶發之左括號裁切於重新整理後已消失且無法重現，列入紀錄並維持中英文、全形括號與特殊符號基本回歸測試，不進行無根據之過度重構。

---

## ADR-014：手機選取餐廳時 Bottom Sheet 衍生暫時隱藏與行動版縮放按鍵精簡
- **狀態**：`[已確認]`（Task 002.2.1 實作）
- **決策**：
  1. **衍生暫時隱藏狀態與四階段協調動畫（零第 4 種永久 Snap Point、零狀態衝突）**：
     - 保留使用者實際選擇之 `viewMode`（`'map' | 'split' | 'list'`）與 `listScrollTop` 不被選取餐廳覆寫；以純函式 `shouldTemporarilyHideBottomSheet({ isDesktop, hasSelection })` 衍生手機暫時隱藏狀態，並以純狀態機 [`previewTransition.ts`](../src/features/map/previewTransition.ts) 管理暫態動畫生命週期（`'closed' | 'opening' | 'open' | 'closing'`），不新增第四種永久 Bottom Sheet 模式。
     - 開啟預覽時，[`MobileBottomSheet`](../src/features/map/MobileBottomSheet.tsx) 立即以 `transform 400ms cubic-bezier(0.25, 0.8, 0.25, 1)` 平滑下滑，前 `260ms` 維持 `opacity: 1`（僅於離場尾段 `260–400ms` 柔和淡出）；`QuickPreviewCard` 透過首幀強制提交離場座標後於 `60ms` 時序差接續自畫面下方以相同 `400ms` 曲線滑入並設 `pointer-events-none` / `aria-hidden="true"` / `tabIndex={-1}` 於隱藏清單上。
     - 關閉預覽時，`QuickPreviewCard` 維持掛載並保留最後選取餐廳於 `'closing'` 階段先向下平滑滑出（`400ms`，前 `260ms` 維持不透明），清單於 `60ms` 時序差以對稱 `400ms` 曲線平滑上滑還原原 `viewMode` 與 `scrollTop`，待 `transitionend`（輔以背景分頁安全備援）後才卸載預覽元件；快速中斷（開啟中關閉、關閉中重選）直接反轉目前進度，連續切換餐廳不重播清單收合動畫，系統啟用 `prefers-reduced-motion: reduce` 時則跳過過渡即時結算。
     - 以 `ResizeObserver`（讀取不受 `translate3d` 影響的 `offsetHeight`）量測手機快速預覽卡片高度並透過 `computeMobileMapBottomInset()` 動態調整 MapLibre `padding.bottom` 與精簡 `(i)` 署名（同步 `400ms cubic-bezier(0.25, 0.8, 0.25, 1)` 過渡），確保署名與選取標記皆清晰露出於卡片上方。
  2. **依既有斷點（`min-width: 1024px`）精簡手機右上角縮放按鍵**：
     - [`CampusMap`](../src/features/map/CampusMap.tsx) 接收 `showZoomControls={isDesktop}`，行動版不掛載 `NavigationControl`（不留空白控制容器與不可見觸控層），完整保留原生雙指縮放、雙擊縮放、地圖拖曳、鍵盤縮放與地圖來源署名；桌面版維持右上角 `+`/`-` 按鍵與側邊清單不收合。

---

## ADR-015：雙軌 Excel 維護（工程維護版 v2.2.0 + 人工蒐集版 v1.0.0）、多人三方合併與學生標籤提案治理
- **狀態**：`[已確認]`（Task 002.3 實作）
- **決策**：
  1. **保留 JSON 唯一真相來源，採「人工版 → 安全轉換 → 既有 Importer Dry-run → PO 審查 → 正式 JSON」單向管線**：
     - 保留既有 15 張工作表之工程版 [`CCU_Eats_餐廳資料總表.xlsx`](../exports/CCU_Eats_餐廳資料總表.xlsx)（升級為 `v2.2.0`，向下相容 `v2.1.0`，修正完整 AutoFilter 範圍、+50 預格式空白列、`14_填寫範例` 營業時間 Enum 改為 `verified`、唯讀系統欄無密碼軟保護，並為全部 33 家候選餐廳補齊決定性穩定 `candidateId`）。
     - 新增專供學生實地調查填寫之 6 工作表 [`CCU_Eats_人工資料蒐集版.xlsx`](../exports/CCU_Eats_人工資料蒐集版.xlsx)（`pnpm export:data:fieldwork`），全面採用繁體中文欄位與下拉、48 家正式與候選整合總表、27 個正式標籤矩陣（`有 / 無 / 待確認 / 不適用`）、38 項學生需求提案（嚴格標示 `待PO審核提案`，不自動啟用）、照片檔名登記（免抄整張菜單）與依實際缺漏排定優先級之調查進度表。
  2. **自然語言營業時間解析與三方多人合併防衝突（[`naturalHoursParser.ts`](../src/features/restaurants/domain/naturalHoursParser.ts)、[`fieldworkConverter.ts`](../src/features/restaurants/domain/fieldworkConverter.ts)）**：
     - `pnpm convert:data:fieldwork` 支援同時讀入多份同版本匯出之人工工作簿，先檢核 `dataHash` 防舊版覆蓋，再以三方合併安全整併不衝突欄位；若同一餐廳同一欄位出現不同修改立即中止自動合併並輸出衝突表。
     - 規則明確欄位採 100% 確定性轉換；自然語言繁中營業時間（含多段、跨午夜、固定公休、臨時休業、寒暑假備註）統一以 `Asia/Taipei` 解析並保留原文，無法明確解析者一律進入待審核清單（絕不猜測），最終全數經既有 `planExcelWorkbookImport()` 與 `validateRestaurantDataset()` 把關，絕不建立第二套不相容驗證引擎。





---

## ADR-016：精簡公開標籤架構（10 項核心非料理標籤）、在地階層式料理分類提案與低負擔人工蒐集（Excel v1.1.0 / v2.3.0）
- **狀態**：`[已確認 — 標籤核准與 Excel 精簡]` / `[提案待 PO 審核 — 在地階層式料理細分類]`（Task 002.3 驗收修正）
- **背景**：降低學生實地調查與長期維護負擔，同時聚焦 CCU Eats 相較 Google Maps 的差異化學生需求與在地資訊，並解決新增店家後跨表補標籤／照片之操作摩擦。
- **決策**：
  1. **落實 38 項提案審核決策並完整保留既有 27 標籤與歷史關聯**：
     - 核准新增 6 個正式受控標籤於 `feature` 分類（[`tagDictionary.ts`](../src/features/restaurants/data/tagDictionary.ts)）：`large_portion`（份量大）、`free_rice_refill`（免費加飯）、`free_noodle_refill`（免費續麵）、`free_soup_refill`（免費續湯）、`free_drink`（提供免費飲料）、`open_during_vacations`（寒暑假營業）；定義核准不等於已套用至任何餐廳（目前套用數皆為 `0`）。
     - 固定公開非料理特色聚焦 **10 個核心標籤**：B. 學生需求（6：`份量大`、`免費加飯`、`免費續麵`、`免費續湯`、`提供免費飲料`、`提供蔬食選項`［沿用 `flavor:vegetarian_friendly`］）、C. 適合用餐時段（2：`非正餐時段`、`宵夜`，優先由可靠供餐時段推導）、D. 特殊需求（2：`適合多人聚餐`、`寒暑假營業`，後者須保留年度／期間與查證依據）。
     - 16 個駁回提案封存於歷史決策紀錄（[`tagProposals.ts`](../src/features/restaurants/domain/tagProposals.ts)）並移出日常調查表；11 個重疊提案沿用既有正式 ID、2 個素食細分暫併入既有蔬食標籤、3 個交通提案沿用既有結構化 `transport.*` 欄位。
     - 既有 11 個非核心標籤（5 口味保留隱藏、4 餐期改由營業時間動態推導、2 單人／快速保留隱藏）絕不刪除原 ID 與歷史餐廳關聯，僅移出人工必查矩陣。
  2. **在地階層式料理字典維持提案狀態（[`cuisineTaxonomyProposal.ts`](../src/features/restaurants/domain/cuisineTaxonomyProposal.ts)）**：
     - 根據現行 15 家正式 + 33 家候選餐廳之真實線索提出 11 大類（向下相容 12 個既有 `cuisine:*` ID，其中 `cafe` 與 `dessert` 建議整併呈現為「咖啡與甜點」）與 11 個具在地依據之細分類提案；無足夠依據者（如 `便當`、`乾麵／湯麵`、單店異國細分類）暫不建立。所有細分類均標註 `pending_po_approval`，待 PO 審核前絕不寫入公開資料。
  3. **Level 1 / 2 / 3 資料完整度分級與人工版 `v1.1.0` / 工程版 `v2.3.0` 升級**：
     - 定義內部資料完整度三層級（非公開評分），明確區隔 AI 整理與人工 Level 2 優先任務；`02_餐廳特色` 改以多值料理欄位（區分 AI 建議與人工確認）＋ 10 欄核心特色矩陣；`02_餐廳特色` 底部空白列與 `04_菜單與照片` 之 `餐廳名稱` 掛載 `'01_餐廳總表'!$A$3:$A$100` 柔性下拉，新增店家可在同一份工作簿一次補齊特色與照片並由轉換器以同一 `candidateId` 自動連動。
     - 於 [`dataValidator.ts`](../src/features/restaurants/domain/dataValidator.ts) 增設 `UNVERIFIED_RECOMMENDED_ITEM` 錯誤防護，阻斷未經實地查證之外送／食記品項被標示為 `isRecommended: true`。

---

## ADR-017：正式階層式料理分類定案（11 大類 ＋ 15 核准細分類）、查證狀態修正與未查證招牌清理（Excel v2.4.0 / v1.2.0）
- **狀態**：`[已確認並結案]`（Task 002.3 最終收尾；產品負責人最終人工驗收 **10/10 全部通過**，Task 002 系列正式結案）
- **背景**：產品負責人完成料理細分類審核，核准 15 個細分類、要求 `咖啡廳`／`甜點` 沿用既有穩定 ID、暫緩 `便當` 細分類，並要求誠實呈現 15 家正式餐廳之網路查證狀態與清理未查證招牌品項／外送人氣宣稱，以達成 Task 002.3 最終結案並銜接未來 Task 003 搜尋篩選。
- **決策**：
  1. **正式階層式料理字典（[`cuisineTaxonomy.ts`](../src/features/restaurants/data/cuisineTaxonomy.ts)、[`tagDictionary.ts`](../src/features/restaurants/data/tagDictionary.ts)）**：
     - 沿用 **11 個料理大類**（`rice`、`noodles`、`breakfast`、`hotpot`、`stir_fry`、`taiwanese_snacks`、`fried_food`、`exotic`、`beverages`、`cafe_dessert`、`healthy`）並正式啟用 **15 個 PO 核准細分類**：
       - 飯類（3）：`rice.fried_rice`（炒飯）、`rice.donburi`（丼飯／蓋飯）、`rice.curry_rice`（咖哩飯）；**`便當`（`rice.bento`）嚴格維持 `deferred` 暫緩狀態，系統阻斷直接啟用或套用**。
       - 麵類（5）：`noodles.dry_soup_noodle`（乾麵／湯麵）、`noodles.beef_noodle`（牛肉麵）、`noodles.pot_noodle`（鍋燒麵）、`noodles.stir_fried_noodle`（炒麵）、`noodles.pasta`（義大利麵）。
       - 台式小吃（4）：`taiwanese_snacks.potsticker_dumpling`（鍋貼／水餃）、`taiwanese_snacks.soup_dumpling`（湯包）、`taiwanese_snacks.luwei`（滷味）、`taiwanese_snacks.salty_chicken`（鹹水雞）。
       - 異國料理（1）：`exotic.western_steak`（西式排餐／牛排）。
       - 咖啡與甜點（2）：**直接沿用既有穩定 ID `cafe`（咖啡廳）與 `dessert`（甜點）**，絕不建立重複 ID。
     - 正式受控字典共 **46 個標籤**（`12 cuisine + 13 cuisine_subcategory + 6 flavor + 9 occasion + 6 feature`）；完整記錄歷史提案拆分（`丼飯／咖哩／蓋飯` 拆 2、`鍋貼／水餃／湯包` 拆 2、`滷味／鹹水雞` 拆 2）與改名（`西式簡餐／平價牛排` → `西式排餐／牛排`）對照。核准定義不等於自動套用至任何餐廳（目前 15 家正式餐廳 `tags.cuisineSubcategories` 皆為空）。
  2. **未來搜尋階層式篩選純函式契約（不先做搜尋 UI）**：
     - 實作 `matchHierarchicalCuisineFilter()` 與 `matchRestaurantFilterQuery()`：選大類涵蓋大類與其全部子類（且不強迫選細類，僅確認大類之店家仍可正確被大類篩出）；同大類多選細分類為 `OR`；與 10 項核心學生／時段／特殊標籤跨面向組合為 `AND`；`cafe_dessert` 同時對應既有 `cafe` 與 `dessert`。
  3. **料理分類確認狀態誠實呈現（Section 4）**：
     - 修正先前將 13 家僅具 `web_verified` 公開網路來源之正式餐廳誤標為 `已人工確認` 之問題；新增 **`公開網路資料查證（待實地確認）`** 狀態，僅當 `provenance.verificationStatus === 'field_verified'` 或 `tags.tagMeta` 具實地核對紀錄時才標為 `已人工確認`（目前 15 家正式餐廳：`0` 家 `已人工確認`、`13` 家 `公開網路資料查證（待實地確認）`、`2` 家 `待實地確認`）。
  4. **未查證招牌品項與外送人氣排名清理（Section 5）**：
     - 清理 `data/restaurants.json` 中 16 筆未查證 `isSignature: true`、8 家共 37 筆未查證 `signatureDishes` 及 1 筆「外送平台人氣第 1 名」描述（零改動已驗收 UI），並將全數原資料完整封存於 `data/research/internal-price-research.json`（`unverifiedMenuSignatureArchive`）以供追溯；於 [`dataValidator.ts`](../src/features/restaurants/domain/dataValidator.ts) 增設 `UNVERIFIED_SIGNATURE_ITEM`（Error）、`DELIVERY_POPULARITY_CLAIM`（Error）與 `UNVERIFIED_SIGNATURE_DISHES`（Warning）。
  5. **雙軌 Excel 升級（工程版 `v2.4.0` / 人工版 `v1.2.0`）**：
     - 工程版 `v2.4.0`（向下相容 `v2.1.0`/`v2.2.0`/`v2.3.0`）新增 `cuisine_subcategory` 分類與 `06_標籤字典` `parentId` 階層欄位；人工版 `v1.2.0`（向下相容 `v1.0.0`/`v1.1.0`）支援 15 核准細分類安全回寫 `tags.cuisineSubcategories`、於各表全面以 `DEFERRED_SUBCATEGORY_PROHIBITED` 阻斷未核准 `便當` 細分類，並保留 6 工作表與 10 核心特色低負擔架構。
- **結案驗收與 Task 003 開發基線**：
  - 工程提交 `f5046d2`｜Excel 交付提交 `e1f6733`｜人工版 `v1.2.0`｜工程版 `v2.4.0`｜`dataHash: 6f96ba90524089c5`｜單元與整合測試 **115/115**｜E2E **14/14**｜產品負責人最終人工驗收 **10/10 全部通過**。
  - 完整鎖定現有資料契約、46 受控標籤字典、階層式料理搜尋純函式契約與已驗收網站 UI，作為後續 Task 003 正式開發基線。

---

## ADR-018：首頁移除獨立品牌橫幅、精簡搜尋列與全螢幕草稿態篩選架構（Task 003）
- **狀態**：`[已確認並結案]`（Task 003 含兩次驗收修正；產品負責人第二次實機複驗 **8/8 全部通過**，Task 003 正式結案）
- **背景**：在 `375px` 手機上同時保留獨立 `57px` 品牌橫幅、搜尋輸入框、快速篩選與底部餐廳面板會嚴重壓縮地圖可用高度；同時需在不更動既有正式餐廳資料／Excel（`dataHash: 6f96ba90524089c5`）前提下，落地精準且誠實的搜尋、階層式料理篩選、10 核心特色篩選、預算篩選、即時營業判定與穩定排序。
- **決策**：
  1. **移除首頁視覺品牌橫幅，改以 `sr-only` `<h1>` 與緊湊控制列取代**：
     - 手機版頂部搜尋與單行橫向捲動快速篩選列總高壓縮至 **`79px`**（不含 `safe-area-inset-top`），且快速篩選列嚴格維持單行（`flex-nowrap`）不換行、零水平溢出；電腦版將搜尋、快速篩選、全部篩選與檢視切換整合於單一 **`53px`** 工具列，桌面地圖高度達 **`747px`**。
     - 保留 `<title>`、favicon、詳情頁導覽列與 `sr-only` 頁面標題，兼顧無障礙語意與首頁視覺空間。
  2. **手機全螢幕篩選面板（獨立草稿態）＋ 桌面置中 Dialog**：
     - 手機點擊「篩選」改開啟全螢幕覆蓋層（[`FilterModal.tsx`](../src/features/search/FilterModal.tsx)）而非疊加第二層 Bottom Sheet，並以純狀態機（[`filterModalTransition.ts`](../src/features/search/filterModalTransition.ts)）驅動 `340ms cubic-bezier(0.25, 0.8, 0.25, 1)` GPU 動畫與中斷反轉。
     - 面板內採獨立 `draftState` 即時預覽符合筆數；「清除全部」僅清草稿、「關閉／取消／Esc」捨棄草稿、「套用篩選」才一次性同步地圖與清單；首頁快速篩選則維持即時套用。
  3. **純函式單一來源搜尋引擎（[`searchEngine.ts`](../src/features/restaurants/domain/searchEngine.ts)）與誠實原則**：
     - **文字搜尋**：比對正式名稱、`displayName`、別稱、已確認料理大類／細分類與已確認核心特色同義詞，支援 NFKC 全半形正規化、大小寫／標點容錯與中文輸入法 IME 組字保護；**嚴格不比對未查證菜單品項或內部外送研究資料**。
     - **階層式料理篩選**：完整套用 11 大類＋15 PO 核准細分類契約（沿用 `cafe`/`dessert`、`便當` 維持暫緩），**目前 0 家正式餐廳的細分類預設隱藏**，但保留字典與已選取態，未來資料補入即自動浮現。
     - **預算上限規則（`typicalMealRange.max <= maxBudget`）**：同步更新 [`pricePolicy.ts`](../src/features/restaurants/domain/pricePolicy.ts)，僅以已查證店內實價上限比對（例：`$80–$120` 不符 `100 元以內`、符合 `150 元以內`），未知與外送價永不納入有限預算；價格排序依 `max` 升冪（同上限再比 `min` 並維持原順序穩定度），未知價固定置底且不強制重移地圖視角。
     - **單一來源地圖／清單同步與 5 種誠實空結果診斷**：`CampusMap`、`MobileBottomSheet` 與桌面 `RestaurantList` 共用同一 `filteredRestaurants` 陣列，且篩選更新僅呼叫 `source.setData()` 而不重建 MapLibre 或重置鏡頭；若已選取店家被篩除則自動平滑關閉 QuickPreview；無結果時誠實區分店內價格待補充、特色待確認、目前無確認營業中、無關鍵字匹配與條件交集為空，絕不自動清除條件或回填不符店家。
  4. **Vite Vendor 拆包（[`vite.config.ts`](../vite.config.ts)）**：新增 `react` 獨立 chunk，維持 `CampusMap`／`maplibre` 懶載入策略。
  5. **Task 003 兩次驗收修正定案（快速篩選精簡、`$50–$300` 預算滑桿與零延遲拖曳）**：
     - 首頁快速篩選固定為 5 入口單列橫向滑動：**`食物種類` → `預算` → `營業中` → `免費續` → `其他特色`**，並移除首頁獨立快速排序鈕（排序保留於完整篩選面板）。
     - 共用橫向滑桿元件（[`BudgetSliderControl.tsx`](../src/features/search/BudgetSliderControl.tsx)）範圍定案為 **`$50–$300`**（步進 **`$10`**、等距刻度 `$50/$100/$150/$200/$250/$300`，舊有超過 `$300` 狀態自動正規化夾限至 `$300`）；預設 `null`（「不限預算」）且展開不自動套用有限預算。
     - **零延遲拖曳架構**：移除進度條 `75ms` CSS `width` 過渡改以零重排 GPU `transform: scaleX()` 鎖定 22px 控制點圓心（`0.0px` 偏移），拖曳當幀同步更新進度條與金額文字，搭配 rAF 合併通知（含卸載前未送出值 flush 保護）、`HomePage` `useDeferredValue` 並發解耦與 `CampusMap` 同結果集略過冗餘 `source.setData()`（並於 `handleStyleLoad` 同步簽章）。
     - 於前端介面層（[`featureGroups.ts`](../src/features/search/featureGroups.ts)）將 10 項核心特色拆分為「**免費續**（4 項：免費加飯、免費續麵、免費續湯、提供免費飲料）」與「**其他特色**（6 項：份量大、提供蔬食選項、非正餐時段、宵夜、適合多人聚餐、寒暑假營業）」，不異動正式標籤字典與資料契約。
- **結案驗收與 Task 004 開發基線**：
  - 演進提交：Task 002 凍結基線 `110e0ea` → Task 003 初版 `369f55b` → 一修 `cc21226` → 二修 `42c723d`；`main` 維持 `5d6b4ce`；`dataHash: 6f96ba90524089c5`（人工版 `v1.2.0`、工程版 `v2.4.0` 零異動）。
  - 驗證結果：Vitest **135/135**｜Playwright E2E（Chromium + WebKit）**22/22 單次全通過**｜`dist/` 隔離掃描零洩漏｜產品負責人最終實機複驗 **8/8 全部通過**。
  - **後續注意事項（Task 004）**：現行 15 家正式餐廳之店內實價、6 項新核心特色與 13 項新細分類待實地補齊；若 Task 004 新增會改變地圖標記外觀的本機狀態（如收藏標記），須一併納入 `CampusMap.tsx` `lastGeoJsonKeyRef` 簽章，並適時檢視主 chunk 拆包策略。

---

## ADR-019：預建置在地靜態路網、校園交通規則疊加層與無追蹤出發點架構（Task 004）
- **狀態**：`[已確認並結案]`（演進至 `6629bcc` 並經產品負責人授權 Task 004 正式結案）
- **背景**：在零持續營運成本、保留 MapLibre/OpenFreeMap 與既有 UI 體驗的前提下，提供中正大學學生依出發位置與步行／電動自行車／機車三種交通方式查看真實道路距離與時間估算，並嚴格遵守校內車輛管制與隱私不寫盤規定。
- **決策**：
  1. **原始 OSM 道路萃取與靜態壓縮路網（[`scripts/build-road-graph.ts`](../scripts/build-road-graph.ts)）**：
     - 直接向 OpenStreetMap API v0.6 萃取約 `8.6 km × 5.5 km` 涵蓋中正大學、大吃／中吃／小吃、豐收、松山與民雄車站之真實道路拓樸與權限標籤，產出 `public/routing/ccu-road-graph.v1.json`（`9,186` 節點 / `10,086` 路段；`324.8 KB` raw / `111.8 KB` gzip / `77.8 KB` Brotli）。解析器採用屬性順序無關 XML 擷取、`no_u_turn` 同路段迴轉區分（不阻斷直行）、一般限制與 `restriction:motorcycle`／`restriction:bicycle` 獨立解析並存不遮蔽，以及含 `skippedReasons`（區分 `via=way`、時段條件、未識別型別、缺成員等）之 `restrictionDiagnostics`。經查證上游 OSM v0.6 該範圍目前僅存 1 筆已缺 `from`/`to` 路段之歷史 relation（`13768668`）。
  2. **三種交通方式、邊狀態 Dijkstra、交會節點出發與合法接駁（`data/campus-routing-overlay.json`、[`graphEngine.ts`](../src/features/routing/graphEngine.ts)、[`fallbackEstimator.ts`](../src/features/routing/fallbackEstimator.ts)）**：
     - **邊狀態路徑、交會節點與轉向限制**：改為有向路段狀態 Dijkstra；支援位於單／雙向交會節點（含分米反算座標）之起點與終點正確由所有合法出射／入射路段接駁，不因任意吸附單向段方向而封鎖出發；非交會起點與終點進路皆受轉向限制約束；車輛直附門檻限縮至 `50m` 且禁止跨階梯（`steps`）或私人封閉路段（`IS_PRIVATE_OR_BLOCKED`）盲目吸附；移除所有直線距離下界夾限，並以 `durationSeconds` / `exactDistanceMeters` 進行清單排序。
     - **步行**：納入人行道、紅磚道、階梯（`0.7` 係數）與校園捷徑（`4.5 km/h`），不受汽機車單向限制。
     - **電動自行車**：單一 UI 選項涵蓋電輔車與微電車（校外 `20`／校內車道 `15`／紅磚道牽行 `4.5 km/h`），禁止逆向及階梯，維持一般限制與電動慢車合法保守原則，並提示車證、掛牌／保險與安全帽規定。
     - **機車**：嚴禁進入校內（校外幹道 `35`／支道 `30`／巷弄 `22 km/h`，停取車緩衝各 `60` 秒），納入 4 座外圍停車場出入口與場內接駁距離；降級估算同步尊重指定停車場，校內步行覆寫誠實標示為 `rough_estimate`（`粗略估算（校內改計步行）`），`auto` 未指定車證時僅採 `X/Y/Z` 通用場站並標示資格未確認。
  3. **Web Worker 隔離與 WebKit 導覽卸載實證處理（[`routing.worker.ts`](../src/features/routing/routing.worker.ts)、[`routingClient.ts`](../src/features/routing/routingClient.ts)、[`RestaurantDetailPage.tsx`](../src/pages/RestaurantDetailPage.tsx)）**：
     - 使用獨立 ESM 模組 Worker 執行圖建置與邊狀態 Dijkstra；主執行緒搭配 `beforeunload` / `pagehide` `AbortController` 與 Worker `terminate()`。保留經 Playwright WebKit `--repeat-each=5` 實測支持之詳情頁冷啟動 `600ms` 穩定延遲，避免快速重整觸發 `due to access control checks` 子資源中斷錯誤。
  4. **預設基準、條件一致性契約、GPS-01 最後明確操作優先、降級重試與隱私揭露（[`travelSessionStore.ts`](../src/features/routing/travelSessionStore.ts)）**：
     - 預設基準「中正大學校門口」，搭配 ADR-020 首次進站每階段一次主動詢問定位；以 `conditionKey` 與 `estimatesConditionKey` 綁定每筆計算結果，切換起點／運具／停車場（含 Slow 4G 冷啟動期間）即時隔離過時數據並於清單／快速預覽／詳情頁／排序同步顯示更新狀態。
     - **GPS-01 語意**：採「最後一次明確操作優先」，進入地圖點選模式（`setMapPickOriginMode(true)`）即遞增 `originRequestSeq` 使等待中的 GPS 回呼失效並結束定位中提示，同時於 [`CampusMap.tsx`](../src/features/map/CampusMap.tsx) 加入 `!isPickingMapOriginRef.current` 防護避免相機跳移；取消選點僅關閉選點模式、回到最後已確認起點，不復活先前遭取代之 GPS 請求。
     - **路網降級誠實呈現與復原**：路網載入失敗時，清單基準列顯示「`粗略估算模式`」＋「`重試路網`」按鈕，詳情頁註腳同步改示非實際路網聲明＋「`重試載入路網`」按鈕，並於瀏覽器 `online` 事件自動重試；零 `LocalStorage`/`IndexedDB` 寫入，並如實告知底圖圖磚會向 OpenFreeMap 請求可視範圍視窗。
  5. **UI 配置（Scheme B）與小螢幕浮層可達性**：
     - 地圖左上保留生活圈選單，右上同一水平線配置精簡 [`TravelModeSelector.tsx`](../src/features/map/TravelModeSelector.tsx)；定位元件 [`OriginControlButton.tsx`](../src/features/map/OriginControlButton.tsx) 置於右下角（電腦版縮放 `+/-` 上移至其上方）；完整篩選面板提供 `距離最近` 與 `時間最短` 排序。
     - 依地圖實際可視高度動態計算 `maxMenuHeightPx`，確保 iPhone SE（`375×667`）與 iPhone 16（`393×852`）在 `split` 模式下 GPS、地圖選點、全部地標與機車停車場皆可完整捲動觸達、不誤拖底圖且開啟浮層動態提升 `z-30` 避免與右下定位鈕重疊；以 `@layer components` `.glass-popover`（98% 混色＋`blur(20px)`）修正底圖文字透字問題，並隱藏原生 `input[type='search']` 清除鈕以維持單一清除控制。

---

## ADR-020：Task 004 第四次驗收修正與正式結案 — 首次進站主動定位、校門口機車轉乘、電輔車步行接駁與全站消費級精簡
- **狀態**：`[已確認並結案]`（產品負責人正式授權以 `6629bcc` 為 Task 004 工程定版基線結案並啟動 Task 005 規劃）
- **背景**：產品負責人實機測試後，針對五項影響真實學生體驗的關鍵議題核定修正方向：(1) 未定位（預設校門口）切換機車停車場對校外店家無變化；(2) 真實 GPS 室內／廣場座標切電動自行車頻繁失敗（「起點無合法直接道路」）；(3) 政策調整為首次進站主動詢問定位；(4) 全站移除工程與查證雜訊、朝消費型美食地圖精簡；(5) 電腦版快速篩選浮層改由對應按鈕下方展開。
- **決策**：
  1. **校門邊界明確指定停車場語意（[`campusOverlay.ts`](../src/features/routing/campusOverlay.ts)、[`graphEngine.ts`](../src/features/routing/graphEngine.ts)、[`fallbackEstimator.ts`](../src/features/routing/fallbackEstimator.ts)）**：
     - 實測預設起點 `landmark-ccu-gate` 位於 `campusInteriorPolygon` 外緣僅 `15 m`（14 家校外餐廳均 `≥ 70 m`，民雄車站 `3,814 m`）。新增 `isNearCampusBoundary(origin, overlay, 50)`：於校門邊界內若使用者**明確指定**任一座外圍機車停車場，即啟用步行至指定停車場取車＋騎乘的複合計算（5 種停車場選項皆呈現真實差異）；未指定（`auto`）維持校門直騎；遠離校區的校外起點（如民雄車站）維持直騎並於選單顯示精簡提示。
  2. **電輔車／機車合法步行接駁與主連通分量過濾（[`graphEngine.ts`](../src/features/routing/graphEngine.ts)）**：
     - 實測發現原 `50 m` 直接吸附會導致校內 195 點網格 25% 失敗（42/195）及部分被階梯包圍之中庭孤島（如管理學院）吸附受困。新增各運具主連通分量遮罩（`majorComponentEdgeMask`，門檻 `≥ 50%` 最大分量）與 `runVehicleOriginDijkstraWithWalkAccess()`：優先 `≤ 50 m` 合法主幹吸附，否則先經合法步行路網（`≤ 350 m`，嚴格套用階梯 `0.7x` 步速並阻斷私有／封閉道路）接駁至合法慢車／機慢車道，或於無室內路網建物區採 `≤ 200 m` 人行路緣接駁（仍嚴格拒跨私人路／無橋接階梯；終點吸附維持嚴格合法）。校內 195 點網格電動自行車可達率由 **75%（146/195）→ 100%（195/195）**、「起點無合法直接道路」由 **42 → 0**；15 處真實校園室內／廣場 GPS 點由 **12/15 → 15/15**。
  3. **首次進站主動詢問 GPS（每階段一次、低干擾降級）**：
     - 依產品負責人新定定位政策，於 [`HomePage.tsx`](../src/pages/HomePage.tsx) 掛載時呼叫 `requestInitialGpsLocationIfNeeded()`（以記憶體旗標 `hasAttemptedInitialGps` 確保同一工作階段僅自動詢問一次，詳情頁往返絕不重複彈窗）。自動定位進行中不顯示干擾性浮層；拒絕／逾時／不可用時維持校門口基準並於右下角呈現單行低干擾提示與「選地點」快捷鍵；完整沿用 `originRequestSeq`（G1–G6）與零 `LocalStorage`/`IndexedDB` 寫盤保護。
  4. **全站 UI/UX 消費級精簡**：
     - 精簡地圖提示條、交通方式與定位選單、清單基準列、快速預覽（移除查證日期）、篩選面板，並清理詳情頁無照片灰框政策宣告、空白「校園往返交通備註」佔位、菜單原始查證段落，將「資料來源與更新紀錄」收合為可展開 `<details>`（保留過期警示與待核對資訊立即露出），維持 100% 誠實資料與歸屬署名。
  5. **電腦版快速篩選按鈕錨定展開（[`SearchControlBar.tsx`](../src/features/search/SearchControlBar.tsx)、[`globals.css`](../src/styles/globals.css)）**：
     - 以 `triggerRefs` 搭配 `useLayoutEffect` 即時量測點擊按鈕相對位置，於對應篩選按鈕正下方展開（寬度依內容自適應 `340–440px`），並具視窗右緣碰撞夾限、resize／橫向捲動重算與尊重 `prefers-reduced-motion` 之微幅展開動畫；行動版維持 `inset-x-2.5` 體驗不變。
- **結案驗證與已知限制（Task 005 開發基線）**：
  - **結案基線**：工程提交 `6629bcc`（`feat/task-002-restaurant-data`；`main` 維持 `5d6b4ce`）｜正式資料 `dataHash: 6f96ba90524089c5` 與雙軌 Excel（`v1.2.0` / `v2.4.0`）零異動。
  - **自動化驗證**：`format:check` / `lint` / `typecheck` / `validate:data` 0 Errors｜Vitest **176/176**（22 測試檔）全部通過｜Playwright E2E（40 項，Chromium + WebKit）**39/40 首次通過＋1/1 複驗通過**（Task 004 專項 18/18 一次全過，僅 1 項舊版 Chromium 390px 關閉動畫影格取樣偶發波動）｜`pnpm build` 與 `dist/` 隔離掃描確認零洩漏。
  - **已知限制（如實記錄）**：(1) 交通時間與各運具速率係依模型參數估算（`isCalibratedFieldTiming: false`），尚未經大量實地碼錶計時校準；(2) 靜態路網受限於上游 OSM 圖資完整度與臨時道路變動；(3) 校園建物中庭步行接駁與外圍機車停車場轉乘係以固定緩衝與代表出入口估算，未涵蓋車位滿位尋位時間；(4) 上述未執行之人工實地計時測試不列為已通過。


---

## ADR-021：本機收藏、個人偏好記憶與「不知道吃什麼？」當下選餐推薦（Task 005）
- **狀態**：`[Task 005 系列已由產品負責人實機驗收 14/14 通過，定版於 ed45047]`
- **背景**：在維持零營運成本、無會員系統、嚴格隱私邊界及首頁極簡佈局（不壓縮地圖與清單空間）的前提下，為中正大學學生提供本機收藏、個人偏好記憶與「不知道吃什麼？」當下選餐推薦。
- **決策（涵蓋 D1–D6 核准方向與產品補充決策 #1–#6）**：
  1. **本機設定版控與延遲寫盤（[`preferencesStorage.ts`](../src/features/preferences/preferencesStorage.ts)、[`preferencesStore.ts`](../src/features/preferences/preferencesStore.ts)）**：
     - 單一版本鍵 `ccu_eats.preferences.v1` 經 Zod 嚴格驗證，以 `useSyncExternalStore` 搭配跨分頁 `storage` 事件同步。
     - **零干擾延遲寫入**：使用者尚未更動任何設定或收藏前不寫入 `LocalStorage`；重設回預設值或一鍵清除後即移除該鍵，並完整防護無痕模式／儲存配額／損毀資料異常。
     - **嚴禁持久化位置歷史**：僅允許儲存明確選定的「預設校園地標 ID」（如 `landmark-ccu-gate`）、預設交通方式與機車停車場 ID；絕不寫入精確 GPS 座標、地圖自訂選點座標或移動軌跡。已儲存預設值僅作為初始預設，絕不覆寫即時 GPS 或使用者當下手動切換之起點。
  2. **首版範圍收斂（產品決策 #4）**：
     - **刻意不實作**瀏覽紀錄蒐集、搜尋紀錄蒐集與行為式偏好推論，僅以使用者明確設定之個人偏好與收藏為依據，以降低首版複雜度與隱私認知負擔。
     - 於 [`types.ts`](../src/features/preferences/types.ts) 預留 `BehavioralSignalProvider` 型別介面供未來經明確同意後擴充，並於本決策同步記錄。
  3. **誠實當下選餐推薦引擎（[`recommendationEngine.ts`](../src/features/preferences/recommendationEngine.ts)）**：
     - 完整沿用使用者當前的搜尋、篩選、出發點、交通方式與個人偏好，不要求重複填寫條件；嚴格區分硬性限制（未知資料絕不視為符合硬性條件）與柔性偏好加權。
     - **營業狀態三層處置（產品決策 #3）**：優先推薦已確認營業中／即將打烊店家（Tier 1）；若未勾選「營業中」且第一層不足 3 家，才將營業時間待確認／衝突店家以明確「`次級候補`」標示補齊（Tier 2）；已確認打烊、暫停或歇業店家**嚴格排除**於當下選餐推薦外（一般清單與收藏仍正常顯示）。
     - **最多 3 家不湊數與真實理由（產品決策 #2、#6）**：不足 3 家時絕不強行湊數；支援確定性「換一批」輪播；所有推薦理由必須基於真實已驗證欄位與當前有效交通估算，絕不將未知價格、未查證標籤或粗略估算包裝為已確認事實。
  4. **低占用 UI 與既有架構保護（[`WhatToEatPanel.tsx`](../src/features/preferences/WhatToEatPanel.tsx)、[`PreferencesModal.tsx`](../src/features/preferences/PreferencesModal.tsx)）**：
     - 005.1 將預設收合的「不知道吃什麼？」移至搜尋與快速篩選列下方，桌面版位於左欄。展開後最多顯示 3 張推薦卡。005.2 精簡偏好與詳情文案，修正彈窗安全區，選取店家後地圖自動聚焦並避開預覽卡。
     - 維持首頁既有 5 顆快速篩選膠囊結構不變；於頂部篩選鈕旁增設精簡「收藏／偏好」入口；完整篩選面板新增「`只看收藏`」開關與「`個人偏好`」排序；地圖端透過原生 WebGL `ccu-restaurants-favorite-ring` 圖層標示收藏餐廳並同步更新 `lastGeoJsonKeyRef` 簽章（延續 ADR-018）。
     - 主題覆寫支援 `跟隨系統` / `淺色` / `深色`（`data-theme-override`），預設為 `跟隨系統`。




## Task 006-I｜單人消費與特色更新

[006-I 決策與逐店差異](task006i/README.md) 取代舊版預算上限預設規則及寒暑假營業標籤。保留歷史決策供追溯。

## Task 007｜地圖雷達抽選

「換一批」保留個人化推薦排序。「抽一間」使用首頁條件的獨立副本，清除與修改只影響這次抽選。所有料理沿用正式大類與既有細分類縮限，料理之間取聯集，其他條件取交集。預設保留休息中或時段未知的店家並在結果明示狀態，開啟「只抽營業中」只納入推算營業中與即將打烊。

每輪以符合條件的正式店家 ID 去重，在按下按鈕時從剩餘店家等機率取一間。無候選不放寬，單一選擇直接揭曉。抽完由使用者指定重新開始，有其他店時排除上一輪最後一間一次。調整條件或候選集合變動時重建，關閉即清除。不記錄定位、抽選紀錄或搜尋字詞。

沿用首頁同一個 MapLibre 實例，把鏡頭與圖層變更限制在抽選介面內，結束時還原。地圖未就緒時用實際經緯度的相對位置做示意，保留詳情與地圖連結。抽選本身不要求 GPS，也不改變原有交通起點。

### Task 007.1｜雷達掃描節奏

沿用等機率抽選結果。條件面板先退場 220 毫秒，鏡頭取景預留 520 毫秒，指針順時針掃描一圈（首抽 2350 毫秒，連抽 1700 毫秒）。掃過的非中選點淡出，停留 340 毫秒後以 700 毫秒聚焦。揭曉時以品牌色短彩帶提示結果。只剩一家或開啟減少動態效果時略過掃描。

### Task 007.2｜沿用地圖視角與反向收合

取代 007.1 的時間設定。正常動態下首抽共約 2.75 秒（取景 610，前 220 毫秒同步收合條件面板、掃描 1450、停留 180、鎖定 510 毫秒），重抽約 1.92 秒。收合雷達圓圈時持續追蹤中選店家的投影。關閉及返回條件時反向還原原有地圖與控制列。單一候選與減少動態效果仍略過掃描。

## 地圖視覺層級與資訊密度優化（方案 B 定案）

- **狀態**：`[已確認]`（經原版、方案 A、方案 B 同條件實機渲染比較後，由產品負責人選定方案 B 定案）
- **決策**：
  1. **圖標層級簡化（[`CampusMap.tsx`](../src/features/map/CampusMap.tsx)）**：所有未選取餐廳統一採小型品牌珊瑚圓點（`3.6–4.8px`），僅目前選取餐廳顯示完整 `@3x` 水滴圖釘；移除顯眼 `+1`/`+2` 紅底方塊，視覺不可分之共址／重疊位置（`< 9px`）改採微偏移堆疊雙圓點（`ccu-dot-stack`）提示，保留 `44px` 觸控範圍與 `PinChooser`。
  2. **地圖專用簡稱與字重層級（[`mapLabels.ts`](../src/features/map/mapLabels.ts)、[`mapVisualTheme.ts`](../src/features/map/mapVisualTheme.ts)）**：僅於地圖標籤移除分店括號與雙語重複（正式資料、詳情頁與搜尋不變）；一般店名採舒適中性墨色／暖白 `Noto Sans Bold`，價格降權為次要灰 `Noto Sans Regular`（`0.84x`，地圖採 `$min–$max` 精簡格式），品牌珊瑚色保留予圓點與選取高亮。
  3. **四向緊貼排版、地標避讓與選取降噪（[`density.ts`](../src/features/map/density.ts)）**：改採右／左／下／上四向對齊緊貼圓點（取消斜向漂浮），將校園地標、生活圈標籤與底部署名納入障礙避讓，選取餐廳時自動淡退周圍未選取標記以聚焦目標。

### Task 007.3｜隨機抽選動畫銜接與原生快速預覽整合

- **動畫順序與低階裝置防護（[`RadarStage.tsx`](../src/features/radar/RadarStage.tsx)、[`scan.ts`](../src/features/radar/scan.ts)）**：按下「幫我抽一間」後立即投影全部符合條件的餐廳圓點，鏡頭移動縮放至掃描視角期間圓點持續貼合真實街道座標移動，不再出現空白地圖或同時湧現；鏡頭抵達後雷達環與掃描指針才自然淡入並順時針淘汰非中選點；確認結果後雷達淡出，鏡頭平滑聚焦至中選店家並恢復首頁控制列（首抽約 2.64 秒、重抽約 1.94 秒，採階段相對計時避免低效能裝置跳過掃描）。
- **圓點視覺統一（[`radar.css`](../src/features/radar/radar.css)、[`mapVisualTheme.ts`](../src/features/map/mapVisualTheme.ts)）**：抽選圓點直接沿用方案 B 淺／深色調盤（`#DF473D`/`#FFFFFF` 與 `#FF7466`/`#141A24`、`1.35px` 外框）與依縮放倍率插值之直徑（`7.2px–9.6px`），掃描期間僅保留純圓點與掃過高亮／中選脈衝，不顯示全部店名與價格。
- **統一結果介面與關閉零跳動（[`QuickPreviewCard.tsx`](../src/features/restaurants/components/QuickPreviewCard.tsx)、[`HomePage.tsx`](../src/pages/HomePage.tsx)、[`CampusMap.tsx`](../src/features/map/CampusMap.tsx)、[`homeViewState.ts`](../src/features/map/homeViewState.ts)）**：移除獨立抽選結果抽屜，結束後直接交接原生探索地圖（含水滴圖釘與周圍餐廳）與共用 `QuickPreviewCard`，僅於抽選結果左下角新增精簡次要按鈕「再抽一間」（單店隱藏、同輪抽完顯示「重新開始」），一般手動點擊不顯示。聚焦目標改以 `computeUnpaddedFocusCenter` 計算無 padding 中心點，且關閉抽選預覽（`×`）時完整保留當下地圖中心與縮放倍率（含使用者手動拖曳／縮放後的視角），不自動飛回抽選前位置或校園全景；僅中途取消掃描（`Esc`／關閉鈕）時才還原掃描前視角。進入詳情頁再返回亦於記憶體層保留當次抽選狀態與重抽能力。

---

## 2026-12-21 — 完整英文版介面（`zh-TW` / `en`）與外籍生友善專有名詞策略

### 決策背景
中正大學有大量外籍學生（英文與東南亞、日韓等非中文語系使用者），需要能在不更動既有正式餐廳資料與 Excel 的前提下，無痛使用中正吃什麼（CCU Eats）探索周邊餐廳、看懂品項與現場招牌，並支援中英文雙語搜尋。

### 核心設計決策
- **預設跟隨系統／瀏覽器語言（[`language.tsx`](../src/shared/i18n/language.tsx)）**：偵測 `navigator.languages` / `navigator.language`；任何 `zh*` 語系解析為 `zh-TW`，英文與非中文國際語系（如 `en-US`、`vi-VN`、`id-ID`、`ja-JP`、`ko-KR` 等）統一解析為 `en`。首次造訪未主動變更設定時，維持零 LocalStorage 寫入原則；動態同步 `<html lang>`、`data-locale` 與 `document.title`，並監聽 `languagechange` 事件。
- **切換入口配置於偏好詳細頁中下方（[`PreferencesModal.tsx`](../src/features/preferences/PreferencesModal.tsx)、[`preferencesStorage.ts`](../src/features/preferences/preferencesStorage.ts)）**：於「外觀主題」下方、「隱私與本機儲存說明」上方新增 `顯示語言 / Language` 區塊，提供 `跟隨系統 / System`、`繁體中文`、`English` 三段式即時切換（保留母語自稱確保使用者隨時能切回），並向後相容既有未含 `languageOverride` 欄位的本機偏好資料。
- **外籍生友善專有名詞與雙語現場對照（[`restaurantLocale.ts`](../src/shared/i18n/restaurantLocale.ts)、[`messages.ts`](../src/shared/i18n/messages.ts)、[`searchEngine.ts`](../src/features/restaurants/domain/searchEngine.ts)）**：
  - 於獨立語系對應層維護全部 58 間正式餐廳的英文顯示名、地圖短標籤（`mapPrimary`/`mapCompact`）與英文檢索詞（不更動 `data/restaurants.json` 與 Excel）。
  - 英文模式下於快速預覽與餐廳詳細頁同時顯示英文名稱與 `Chinese Signboard: <原始中文店名>`、民雄英文地址與原中文地址、以及餐點英文譯名搭配原始中文菜名副標，方便外籍生理解餐點內容並於現場對照招牌或指菜單點餐。
  - 地圖圖層切換語言時直接以 `GeoJSONSource.setData()` 即時更新餐廳、生活圈、地標與起點標籤，不重建 MapLibre 實例亦不重置鏡頭視角。

### Task 007｜雷達收合與修改條件
- 掃描結束後，圓圈隨中選點的即時投影收合。沿用現有鏡頭時長，交接原生快速預覽時在落點播放短彩帶。單一候選與減少動態效果模式直接揭曉。
- 抽選結果可從原生卡片修改條件，沿用本輪設定，取消時保留結果。一般手動選店不顯示抽選操作。

### 手機直向首頁
寬度小於 768 CSS 像素的直向視窗初次載入時採地圖模式，保留底部清單把手。其他尺寸仍為分割模式。旋轉裝置及從詳情返回不重設使用者選擇。
