# 中正吃什麼？（CCU Eats）

專為**國立中正大學（National Chung Cheng University）**學生打造的校園及延伸生活圈美食探索網站。

> [!NOTE]
> **目前階段**：已完成 **Task 001（Phase A 規格文件、Phase B 專案基礎、Phase C 最小可行互動原型、Phase D 跨瀏覽器自動化驗證）**，等待產品負責人成果驗收後進入 Week 2 正式資料與詳情頁開發。

---

## 核心目標（已確認）

- 探索中正大學校內及延伸校園生活圈的餐廳（民雄市區暫不納入首版）。
- 提供比一般地圖更貼近學生真實需求的餐廳資訊（價格區間、宵夜、多人聚餐、步行／電動腳踏車／機車交通時間與便利性、資料來源與查證日期）。
- 結合極簡互動地圖與清單雙向連動，搭配免登入本機個人化推薦，協助學生快速決定吃什麼。
- 維持零營運成本、開源免費技術優先、Mobile First 且支援淺色／深色自動切換。

---

## 專案文件導覽

| 文件 | 說明 |
| :--- | :--- |
| [AGENTS.md](./AGENTS.md) | AI 協作開發規範、工作流程、測試標準與決策升級機制 |
| [docs/PRD.md](./docs/PRD.md) | 完整產品需求文件（區分已確認需求、暫定方案與待驗證問題） |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | 技術架構、官方規格驗證、瀏覽器相容性基準與模組規劃 |
| [docs/ROADMAP.md](./docs/ROADMAP.md) | 八週開發里程碑與各階段驗收條件 |
| [docs/DATA_SPEC.md](./docs/DATA_SPEC.md) | 餐廳 JSON / GeoJSON 資料結構、來源查證與 LocalStorage 規範 |
| [docs/DECISIONS.md](./docs/DECISIONS.md) | 重大架構決策紀錄（ADR-001 ~ ADR-008）與方案取捨 |

---

## 已確認技術架構（Static-First SPA）

- **前端框架與建置**：React 19 + TypeScript（strict）+ Vite + React Router v7（Declarative Mode）
- **樣式與元件**：Tailwind CSS v4（最低瀏覽器基準：Safari 16.4+ / iOS Safari 16.4+、Chrome 111+、Firefox 128+）+ shadcn/ui + Lucide React
- **地圖與圖資**：MapLibre GL JS + OpenFreeMap（版本控管極簡淺／深色樣式、獨立餐廳與地標圖層、分級異常降級）
- **資料與本機個人化**：靜態 JSON / GeoJSON + Zod 結構驗證（允許缺漏未知值）+ LocalStorage
- **測試與品質**：ESLint + Prettier + Vitest + Testing Library + Playwright（Chromium + WebKit）
- **靜態部署**：開發期維持純靜態 `dist/` 平台中立（正式部署前拍板 Cloudflare Pages 或 Workers Static Assets）

詳細選型理由、授權條款與瀏覽器相容性請參閱 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) 與 [docs/DECISIONS.md](./docs/DECISIONS.md)。

---

## 啟動與測試指令

需求環境：`Node.js 22.x`、`pnpm 10+`（已透過 `packageManager` 與 `pnpm-lock.yaml` 鎖定可重現版本）。

```bash
# 安裝依賴
pnpm install

# 啟動本機開發伺服器
pnpm dev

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

# 執行瀏覽器端對端測試（Playwright: Chromium + WebKit）
pnpm test:e2e
```

---

## 地圖資料來源與授權署名

本專案規劃使用開源地圖工具與開放地理資料，所有包含地圖的頁面皆須保留必要署名：

- 地圖資料：`© OpenStreetMap contributors`（[ODbL](https://opendatacommons.org/licenses/odbl/)）
- 向量圖磚架構：`OpenMapTiles`（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) / BSD-3-Clause）
- 圖磚託管服務：`OpenFreeMap`（[MIT License](https://github.com/hyperknot/openfreemap/blob/main/LICENSE.md)）
- 地圖渲染引擎：`MapLibre GL JS`（[BSD-3-Clause](https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt)）

---

## 資料真實性原則

- 嚴禁捏造任何真實餐廳資訊、餐點價格、營業時間、資料來源或學生評價。
- 開發與技術驗證階段使用之模擬資料，必須存放於獨立測試目錄並於介面明確標示「測試資料」。
- 正式上線餐廳資料皆須附帶資料來源與產品負責人最後查證日期。