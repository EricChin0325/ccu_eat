# CCU Eats｜Antigravity 接手筆記

## 從這裡接手

- GitHub 專案 `EricChin0325/ccu_eat`。先確認本機沒有未保存工作，再執行 `git fetch origin`、`git switch feat/task-006-menu`、`git pull --ff-only origin feat/task-006-menu`。若分支已分歧，先比對，保留雙方修改。
- [PR #2](https://github.com/EricChin0325/ccu_eat/pull/2) 的整合目標為 `feat/task-002-restaurant-data`。維持開發分支，不合併 main、不正式部署。
- 交接前最後功能提交 `47dec93cd538c38386bb786c043c985c6bd24fea`。[對應預覽](https://1cb0cb66.ccu-eat.pages.dev/) 可用於比對。交接提交只新增本文件。
- 先看 `AGENTS.md`、`docs/ARCHITECTURE.md`、`docs/DECISIONS.md`。階段報告及研究包中的統計、預演與 Excel 都是當時快照。

## 已完成與必須保留的決策

- Task 005 已完成 14/14 實機驗收。保留搜尋、偏好、收藏、三間推薦、路網交通、地圖聚焦及三段式清單。首頁已移除出發位置列。
- Task 006 已整合餐廳、菜單、地標及預算。當前 `data/restaurants.json` 共 58 家、521 筆餐點、58 家有單人參考區間，53 家有圖片。Git 已含 `public/menus/` 的 65 張菜單與 65 張縮圖。詳情顯示精選餐點與圖片，完整結構化菜單保留供搜尋。
- 地址與地標分開維護，不以門牌重算覆蓋座標，不挪動座標解決重疊。保留動態標籤和重疊選擇器。一般預算比下限，嚴格預算比上限。飲料、甜品按單人消費估算，排除外送價。團隊整理與實地查證分開記錄。
- Task 007.2 已實作。推薦區的「抽一間」沿用獨立篩選副本，按正式店家 ID 去重後等機率、不放回抽選。首抽約 2.75 秒，連抽約 1.92 秒，關閉還原鏡頭與清單。保留無地圖及減少動態效果模式。入口與程式見 `src/features/preferences/WhatToEatPanel.tsx`、`src/features/radar/`。
- 最新文字改為「營業中」「休息中」，狀態仍由既有時段推算，未知與公休分開。勿改成即時查證狀態。

## 資料維護與待辦

- 正式雙軌 Excel 位於 `exports/`，使用 `docs/EXCEL_MAINTENANCE_GUIDE.md`、`docs/FIELDWORK_GUIDE.md`。舊研究包請存放於專案外，切勿直接回匯、放進 public 或上傳原始研究檔。保留已確認的地標和菜單編輯順序。
- 缺圖的五家為薩克廚房、蔬香是家、Simple Fit 簡單瘦．健身餐、早叄早午餐、白色山茶 Coffee & Tea。花圓巧芋、楊家、即食樂、i嘎嗶及品味香使用整理版。南方快炒經授權暫用 2024 年 6 月舊菜單，待更新。詳見 `docs/task006i/menu-review.md`。
- 地標過近與資料衝突以 `pnpm validate:data` 輸出逐項覆核。尚待產品負責人用實機確認雷達收圈、重抽、返回手感。程式驗證與實機驗收分開記錄。

## 環境與驗證

Node.js 22、pnpm 12.21.0。執行 `pnpm install --frozen-lockfile`、`pnpm dev`。常用檢查為 `pnpm lint`、`pnpm typecheck`、`pnpm validate:data`、`pnpm test --maxWorkers=1`、`pnpm build`。先安裝 Playwright 的 Chromium 和 WebKit，再執行 `pnpm test:e2e`，預覽使用 4173 埠。

007.2 已跑相關 57 項單元測試，雷達 E2E 5 通過、1 依瀏覽器跳過。最新營業標籤改動另跑 22 項測試。未在最後提交重跑完整 E2E。雲端軟體渲染曾出現動畫採樣不穩，Excel 測試與建置並行也曾逾時，建議分開執行並保留原驗證標準。
