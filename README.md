# 中正吃什麼？（CCU Eats）

專為**國立中正大學（National Chung Cheng University）**學生打造的校園及延伸生活圈美食探索網站。

> [!NOTE]
> **目前階段**：Task 005／005.1／005.2 已由產品負責人完成實機驗收 **14/14**。後續以 `feat/task-002-restaurant-data` 的 `ed45047` 為程式基線，整合目標仍為同一功能分支。`main` 與舊版線上預覽不代表這次驗收版本。詳見 [工程結案與 Task 006 規劃](./docs/ROADMAP.md#task-005-closeout)。
>
> **歷史里程碑**
> - **Task 001 / 001.1 / 001.2**：已於 `main` 完成並通過產品負責人實體手機 **17/17 項全部驗收結案**（線上預覽：`https://ccu-eat.pages.dev/`）。
> - **Task 002 / 002.1 / 002.2 / 002.2.1**（分支 `feat/task-002-restaurant-data`）：已完成真實餐廳資料系統、正式詳情頁、平滑 `@3x` Bézier 水滴圖釘與精簡 `displayName`（15/15 通過）、手機選取隱藏 Bottom Sheet／移除手機縮放按鈕／四階段 `400ms` 切換動畫（原始 17/17 + 動畫 6/6 通過）。
> - **Task 002.3（最終收尾）**（分支 `feat/task-002-restaurant-data`）：已正式套用 PO 核准之 **11 大類＋15 料理細分類**（46 個受控標籤、`cafe`/`dessert` 沿用既有 ID、暫緩並阻斷 `便當`）、建立未來搜尋純函式契約、修正 15 家正式餐廳料理查證狀態與未查證招牌／人氣宣稱、升級人工蒐集版 Excel `v1.2.0`（6 工作表）與工程版 Excel `v2.4.0`（15 工作表），經產品負責人最終人工驗收 **10/10 全部通過**，**Task 002 系列開發正式結案**。
> - **Task 002 結案開發基線**：凍結基線提交 `110e0ea`（工程 `f5046d2`｜Excel `e1f6733`）｜人工版 `v1.2.0`｜工程版 `v2.4.0`｜`dataHash: 6f96ba90524089c5`｜人工最終驗收 **10/10**。
> - **Task 003（正式驗收結案）**（分支 `feat/task-002-restaurant-data`，初版 `369f55b` → 一修 `cc21226` → 二修 `42c723d`）：移除首頁獨立品牌橫幅、精簡首頁搜尋控制區（手機 `79px`／電腦 `53px`）、單列 5 項快速篩選（**`食物種類` → `預算` → `營業中` → `免費續` → `其他特色`**；移除首頁獨立排序鈕，保留於完整篩選面板）、**免費續（4 項）**＋**其他特色（6 項）**、**`$50–$300` 元**每 `10` 元調整之零延遲 GPU 橫向預算滑桿（預設不限、舊有 `>300` 自動夾限）、快速篩選即時生效與全螢幕草稿態篩選面板、單一來源地圖／清單同步與詳情頁狀態保留，經產品負責人第二次實機複驗 **8/8 全部通過**，**Task 003 正式結案**。
> - **Task 004（正式結案，授權進入 Task 005）**（分支 `feat/task-002-restaurant-data`，工程基線 `6629bcc`；初版 `5cedbaa` → 一修 `8deac5c` → 二修 `8fcd61c` → 三修 `af42a7f` → 四修 `6629bcc`）：新增預建置原始 OSM 在地靜態路網（`public/routing/ccu-road-graph.v1.json`，`9,186` 節點 / `10,086` 路段，`324.8 KB` raw / `77.8 KB` Brotli）、校園交通規則疊加層（`data/campus-routing-overlay.json`，步行／電動自行車牽行與合法步行接駁 195/195 可達／機車 4 外圍停車場＋校門邊界明確指定轉乘）、有向邊狀態轉向限制、Web Worker 運算、`conditionKey` 條件一致性契約、首次進站每階段一次主動定位＋GPS-01 競態防護＋零 `LocalStorage`/`IndexedDB` 寫盤、全站消費級 UI 精簡、電腦版按鈕錨定快速篩選、路網降級誠實狀態與自動／手動重試，以及詳情頁主動勾選起點 Google Maps 導航。結案實測 Vitest **176/176** 通過、Playwright E2E（Chromium + WebKit，40 項）**39/40 首次通過＋1/1 複驗通過**（Task 004 專項 18/18 全過，僅 1 項舊版 Chromium 390px 關閉動畫影格取樣偶發波動）、`dist/` 嚴格隔離零洩漏、正式資料 `dataHash: 6f96ba90524089c5` 與雙軌 Excel 零異動。*已知限制如實記錄：交通時間模型尚未經大量實地碼錶計時校準，且受 OSM 路網完整度與停車場／步行接駁推估影響，未執行之實地人工計時測試不列為已通過。*

---

## 核心目標（已確認）

- 探索中正大學校內及延伸校園生活圈的餐廳（民雄市區暫不納入首版）。
- 提供比一般地圖更貼近學生真實需求的餐廳資訊（價格區間、宵夜與跨午夜時段、多人聚餐、步行／電動腳踏車／機車交通備註、資料來源與查證日期）。
- 結合極簡互動地圖與清單雙向連動，搭配免登入本機個人化推薦，協助學生快速決定吃什麼。
- 維持零營運成本、開源免費技術優先、Mobile First 且支援淺色／深色自動切換。

---

## 專案文件導覽

| 文件 | 說明 |
| :--- | :--- |
| [AGENTS.md](./AGENTS.md) | AI 協作開發規範、工作流程、測試標準與決策升級機制 |
| [docs/PRD.md](./docs/PRD.md) | 完整產品需求文件（區分已確認需求、暫定方案與待驗證問題） |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | 技術架構、官方規格驗證、瀏覽器相容性基準、懶載入拆分與模組規劃 |
| [docs/ROADMAP.md](./docs/ROADMAP.md) | 八週開發里程碑與各階段驗收進度（含 Task 005 結案與 Task 006 資料擴充規劃） |
| [docs/DATA_SPEC.md](./docs/DATA_SPEC.md) | 正式餐廳／菜單／生活圈幾何／在地路網與出發地標規範 |
| [docs/DATA_COLLECTION_GUIDE.md](./docs/DATA_COLLECTION_GUIDE.md) | 真實餐廳資料蒐集、CSV/JSON 範本匯入、人工保護覆寫與驗證維護指南 |
| [docs/FIELDWORK_GUIDE.md](./docs/FIELDWORK_GUIDE.md) | **學生實地調查版 Excel（`v1.2.0`，6 工作表）快速操作指南、8 大示範、照片命名與多人合併流程** |
| [docs/EXCEL_MAINTENANCE_GUIDE.md](./docs/EXCEL_MAINTENANCE_GUIDE.md) | 15 工作表雙向工程版 Excel（`.xlsx` `v2.4.0`）匯出、店內實價政策、`candidateId` 與 46 受控標籤治理指南 |
| [docs/DECISIONS.md](./docs/DECISIONS.md) | 重大架構決策紀錄（ADR-001 ~ ADR-020）與方案取捨 |

---

## 已確認技術架構（Static-First SPA）

- **前端框架與建置**：React 19 + TypeScript（strict）+ Vite + React Router v7（Declarative Mode）
- **樣式與元件**：Tailwind CSS v4（最低瀏覽器基準：Safari 16.4+ / iOS Safari 16.4+、Chrome 111+、Firefox 128+）+ shadcn/ui + Lucide React
- **地圖與圖資**：MapLibre GL JS（首頁以 `React.lazy` 動態載入，詳情頁零地圖下載）+ OpenFreeMap（版本控管極簡淺／深色樣式、底端定位針＋右側自適應 WebGL 文字標記、分級異常降級）
- **資料與驗證管線**：靜態 JSON / GeoJSON + Zod 嚴格驗證（店內實價政策、允許缺漏未知值、單例快取解析）+ `pnpm validate:data` + `pnpm export:data:xlsx` / `pnpm import:data:xlsx` + `pnpm export:data:fieldwork` / `pnpm convert:data:fieldwork`（僅限開發期工具，不打包進 `dist/`）
- **測試與品質**：ESLint + Prettier + Vitest + Testing Library + Playwright（Chromium + WebKit）
- **靜態部署**：純靜態 `dist/` 平台中立；目前透過 GitHub 私人儲存庫連動 Cloudflare Pages 免費方案提供測試預覽（含 `noindex, nofollow`）

詳細選型理由、授權條款與瀏覽器相容性請參閱 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) 與 [docs/DECISIONS.md](./docs/DECISIONS.md)。

---

## 啟動與測試指令

Task 005 驗證使用 Node.js `22.24.0` 與 `packageManager` 指定的 pnpm `12.21.0`。新環境請先確認工具版本，再依鎖定檔安裝。

```bash
# 安裝依賴
pnpm install --frozen-lockfile

# 啟動本機開發伺服器
pnpm dev

# 驗證正式餐廳、生活圈與在地靜態路網資料（區分 Error 與 Warning）
pnpm validate:data

# 重新從原始 OSM 道路萃取建置靜態壓縮路網 (public/routing/ccu-road-graph.v1.json)
pnpm build:routing

# 匯出 6 工作表學生實地調查版 Excel（v1.2.0，輸出至 exports/CCU_Eats_人工資料蒐集版.xlsx）
pnpm export:data:fieldwork

# 將單份或多份人工填寫工作簿安全轉換、檢查多人衝突並執行工程版 Dry-run（不直接覆寫正式 JSON）
pnpm convert:data:fieldwork --input exports/CCU_Eats_人工資料蒐集版.xlsx

# 匯出 15 工作表工程維護版 Excel 總表（v2.4.0，輸出至 exports/CCU_Eats_餐廳資料總表.xlsx）
pnpm export:data:xlsx

# 將修改後的工程版 Excel 回寫至系統 JSON（預設 --dry-run，確認無誤再加 --apply）
pnpm import:data:xlsx --input exports/CCU_Eats_餐廳資料總表.xlsx --dry-run

# 匯入或更新 CSV/JSON 餐廳範本（建議先加 --dry-run 檢視差異與人工查證保護衝突）
pnpm import:data --input data/templates/restaurants-template.csv --dry-run

# 程式碼風格檢查（ESLint）與排版檢查（Prettier）
pnpm lint
pnpm format:check

# TypeScript 型別檢查
pnpm typecheck

# 執行單元與元件測試（Vitest）
pnpm test

# 建置正式靜態檔案（輸出至 dist/）
pnpm build

# 預覽正式建置結果（http://127.0.0.1:4173）
pnpm preview

# 首次執行前安裝 Playwright 瀏覽器（Linux 另需對應的系統函式庫）
pnpm exec playwright install chromium webkit

# 執行瀏覽器端對端測試（Playwright: Chromium + WebKit）
pnpm test:e2e
```

---

## 地圖資料來源與授權署名

所有包含地圖的頁面皆須保留必要署名（行動版採預設摺疊之精簡 `ⓘ` 按鈕，點擊展開完整連結）：

- 地圖資料：`© OpenStreetMap contributors`（[ODbL](https://opendatacommons.org/licenses/odbl/)）
- 向量圖磚架構：`OpenMapTiles`（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) / BSD-3-Clause）
- 圖磚託管服務：`OpenFreeMap`（[MIT License](https://github.com/hyperknot/openfreemap/blob/main/LICENSE.md)）
- 地圖渲染引擎：`MapLibre GL JS`（[BSD-3-Clause](https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt)）

---

## 資料真實性原則

- 嚴禁捏造任何真實餐廳資訊、餐點價格、營業時間、交通分鐘數、資料來源、照片或學生評價。
- 正式餐廳（`data/restaurants.json`）、待查證／衝突候選（`data/candidates/pending-restaurants.json`）與自動化測試模擬資料（`data/fixtures/mock-restaurants.json`）嚴格隔離，且 `dist/` 不打包任何模擬資料、壓測或除錯圖層。
- 所有正式上線餐廳皆須附帶可追溯資料來源與最後查證日期，並由 90 天新鮮度檢查機制提醒覆查。