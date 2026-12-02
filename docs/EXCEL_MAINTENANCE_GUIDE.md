# CCU Eats 餐廳資料 Excel 雙向維護指南

本文件說明如何使用 `pnpm export:data:xlsx` 與 `pnpm import:data:xlsx` 進行「中正吃什麼？（CCU Eats）」餐廳資料的視覺化檢視、人工補完、實地查證回填與安全匯入。

---

## 一、核心架構與零打包成本原則

- **單一真相來源（Single Source of Truth）**：專案內所有正式資料仍以 [`data/restaurants.json`](../data/restaurants.json)、[`data/dining-zones.json`](../data/dining-zones.json)、[`data/candidates/pending-restaurants.json`](../data/candidates/pending-restaurants.json) 與 [`src/features/restaurants/data/tagDictionary.ts`](../src/features/restaurants/data/tagDictionary.ts) 為主。
- **零前端負擔**：`exceljs`（MIT License）僅安裝於 `devDependencies`，Excel 匯出與匯入工具皆為本機 Node.js CLI 工具，**完全不會打包進入前端 `dist/` 或公開部署至 Cloudflare Pages**。
- **不硬編碼**：每次執行 `pnpm export:data:xlsx` 皆即時讀取上述 JSON／TS 檔案與 `validateRestaurantDataset()` 結果動態產生工作簿。

---

## 二、指令速查

| 目的 | 指令 |
| :--- | :--- |
| 匯出最新 13 張工作表 Excel | `pnpm export:data:xlsx`（預設輸出至 `exports/CCU_Eats_餐廳資料總表.xlsx`） |
| 匯出至自訂路徑 | `pnpm export:data:xlsx --output exports/custom.xlsx` |
| **預覽匯入差異（預設安全模式）** | `pnpm import:data:xlsx --input exports/CCU_Eats_餐廳資料總表.xlsx --dry-run` |
| 確認無誤後正式原子寫回 JSON | `pnpm import:data:xlsx --input exports/CCU_Eats_餐廳資料總表.xlsx --apply` |
| 覆寫版本指紋警示（僅限確認無衝突） | `pnpm import:data:xlsx --input exports/CCU_Eats_餐廳資料總表.xlsx --dry-run --force-hash` |
| 寫入後全量資料驗證 | `pnpm validate:data` |

---

## 三、13 張工作表結構說明

| 工作表 | 內容與用途 | 可直接編輯回寫？ |
| :--- | :--- | :--- |
| `00_使用說明` | Schema 版本、匯出時間、Git Commit、`dataHash` 版本指紋、編輯規則與六色圖例 | 否（系統中繼資料） |
| `01_資料完整度總覽` | 即時統計各欄位填報率、驗證錯誤／警告數與候選統計 | 否（唯讀報表） |
| `02_餐廳總表` | 正式上架餐廳之主表（名稱、生活圈、地址、經緯度、聯絡、Google Maps、價位、摘要、查證狀態） | **是**（`id` / `slug` 不可更改） |
| `03_營業時間` | 每家餐廳週一至週日（0–6）兩段式營業時間與跨午夜時段 | **是** |
| `04_菜單與餐點` | 結構化菜單品項、分類、單價、招牌標記與來源 | **是** |
| `05_餐廳標籤` | 餐廳與受控標籤之關聯表（支援 `keep` / `add` / `remove`） | **是** |
| `06_標籤字典` | 全量 27 個受控標籤（含尚未使用標籤）、定義、同義詞與新標籤提案區 | 僅限新增 `proposalStatus=proposed` 提案 |
| `07_交通與便利性` | 每家餐廳步行／電動腳踏車／機車三種方式之便利度與備註 | **是** |
| `08_照片與授權` | 店面／菜單照片網址與授權狀態（阻斷 `pending_review` 與不合法網址） | **是** |
| `09_資料來源` | 逐家可追溯資料來源與查證日期（採累加保留歷史） | **是** |
| `10_候選餐廳` | 嚴格隔離之待查證候選餐廳（不進入正式地圖與 `dist/`） | **是** |
| `11_歇業與排除` | 確認永久歇業排除清單，避免未來誤收 | **是** |
| `12_待實地調查` | 由系統自動彙整之缺漏欄位、來源衝突、外送轉實價與無照片實地清單 | 參考用清單 |

---

## 四、六色視覺圖例

- **綠色**：`field_verified`（已實地查證）、`in_store_verified`（店內實價）、`verified`、`open`、`suitable`、`convenient`、`self_captured`
- **藍色**：`web_verified`（公開交叉查證）、`query_fallback`（Google 商家搜尋）、`manual_override`
- **黃色**：`delivery_reference`（外送平台參考價，非店內實價）、`estimated`、`ready_for_batch_2`、`proposed`
- **橘色**：`unverified`、`unknown`、`pending_field_check`、`boundary_review`、`needs_review`
- **紅色**：`conflict`（跨來源衝突）、`temporarily_closed`、`permanently_closed`、`high`（高優先實地核對）
- **灰色**：空白／待補

---

## 五、防呆與資料保護規則

1. **三態儲存格語意**：
   - **留白** = 保持原值不動（不會意外把既有資料清空）。
   - **填入新值** = 更新該欄位。
   - **填入 `[CLEAR]`** = 明確清空該選填欄位（必填欄位如 `name` 禁止清空）。
2. **穩定主鍵保護**：既有餐廳之 `id` 與 `slug` 不可修改；若需更名請直接修改 `name`，系統將維持原 `slug` 確保網址不失效。
3. **版本衝突偵測**：匯入時自動比對 `00_使用說明` 內的 `dataHash` 與現行 JSON 指紋，若底層 JSON 已被其他流程更新，系統會阻斷寫入避免覆蓋他人修改。
4. **高可信度與手動覆蓋保護**：
   - 已標記 `field_verified` 之餐廳／欄位不會被較低可信度（`web_verified` / `unverified`）覆寫。
   - 已標記 `zoneMethod = manual_override` 之生活圈不會被自動分類覆蓋。
5. **防誤刪保護**：從 `02_餐廳總表` 直接刪除一整列不會刪除 JSON 內的餐廳，系統將保留資料並顯示警告；若店家永久歇業，請將 `operatingStatus` 改為 `permanently_closed` 並另登錄於 `11_歇業與排除`。
6. **新增餐廳自動分流**：於 `02_餐廳總表` 新增之餐廳若資料齊全（含名稱、地址、合法經緯度、查證日與已查證狀態）會寫入 `data/restaurants.json`；若缺漏必要欄位則自動分流至 `data/candidates/pending-restaurants.json`，絕不污染正式地圖。
7. **標籤字典防汙染**：
   - `05_餐廳標籤` 僅允許填入 `06_標籤字典` 已註冊之 `tagId`。
   - 於 `06_標籤字典` 提出 `proposalStatus = proposed` 新標籤時，系統自動阻擋重複標籤、同義詞（如「便當」、「鹹酥雞」）以及動態屬性／區域名稱（如「百元內」、「營業中」、「大吃」），通過檢查者會列出待產品負責人核准清單。
8. **原子寫入（Atomic Write）**：`--apply` 僅在 **0 Errors 且 `validateRestaurantDataset()` 全部通過** 時，先寫入 `.tmp` 暫存檔再原子替換正式 JSON，避免寫入中斷損毀檔案。
