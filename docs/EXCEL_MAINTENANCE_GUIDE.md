# CCU Eats — Excel（`.xlsx`）雙向資料維護指南（Schema v2.4.0）

本指南說明產品負責人與資料維護團隊如何透過 **`exports/CCU_Eats_餐廳資料總表.xlsx`**（15 張標準工作表、Excel Schema `v2.4.0`，向下相容 `v2.1.0`/`v2.2.0`/`v2.3.0`）檢視、實地查證、批次更新並安全回寫中正大學周邊餐廳資料至系統 JSON（`data/restaurants.json` 與 `data/candidates/pending-restaurants.json`）。

> [!IMPORTANT]
> **安全性與隔離保證**：
> - `exceljs`（MIT License）僅安裝於 `devDependencies`，**絕不進入前端 `dist/` 建置產物**。
> - `exports/CCU_Eats_餐廳資料總表.xlsx`、`data/candidates/pending-restaurants.json` 與 `data/research/internal-price-research.json` **均不打包進公開網站**。
> - 匯入工具預設執行 `--dry-run` 預覽差異，僅於明確加上 `--apply` 且 **0 Errors** 時才以原子寫入更新 JSON。

---

## 一、標準維護工作流

```bash
# 1. 由最新 JSON 匯出 15 工作表 Excel 總表（含版本 SHA-256 指紋與內部研究價格參考）
pnpm export:data:xlsx

# 2. 以 Excel / LibreOffice / Google Sheets 開啟 exports/CCU_Eats_餐廳資料總表.xlsx 編輯並另存

# 3. 執行 Dry-run 預覽差異、檢查店內實價政策、PO 核准門檻與人工保護衝突（不會改寫檔案）
pnpm import:data:xlsx --input exports/CCU_Eats_餐廳資料總表.xlsx --dry-run

# 4. 確認差異報告完全無誤後正式寫入 JSON
pnpm import:data:xlsx --input exports/CCU_Eats_餐廳資料總表.xlsx --apply

# 5. 驗證資料並重新匯出最新指紋之 Excel
pnpm validate:data && pnpm export:data:xlsx
```

---

## 二、店內實際價格政策與人工評估規範

CCU Eats 公開價格**僅採用學生實際到店消費之店內實價**，資料正確性永遠優先於資料完整度：

### 1. 允許公開的 5 種價格來源（`priceSource` 下拉選單）
1. `field_menu_photo`：人工實地拍攝的最新店內菜單（最高優先）
2. `merchant_provided`：店家直接提供的價格
3. `official_store_menu`：已確認適用於該分店的官方門市菜單
4. `official_pickup_verified`：已確認與店內同價的官方自取點餐價格
5. `recent_public_in_store_ref`：具明確日期、分店與店內依據的近期公開參考
*(相容別名：`in_store_verified`)*

### 2. 嚴格禁止匯入公開價格欄位的來源
- `delivery_reference`（Uber Eats / Foodpanda 等外送平台價）
- `online_unverified`（無法確認與店內同價的線上點餐平台）
- `outdated_menu`（已過期或無法確認時效之菜單／歷史食記）
- `ai_estimated` / `estimated`（AI 推估或無店內依據推估）
- **禁止**以外送價格打折或扣抽成反推店內價。若於 `02_餐廳總表` 或 `04_菜單與餐點` 填入上述來源，匯入工具將以 **`PROHIBITED_PUBLIC_PRICE_SOURCE`** 直接阻斷。
- 原先蒐集之外送與歷史食記價皆保存於 **`13_內部研究價格參考`**（唯讀，匯入工具完全忽略），僅供實地調查比對參考。

### 3. 人工設定一般一餐消費區間（`priceMin`–`priceMax`）原則
- 代表學生到店點一份主餐或合理餐點組合之實付消費，**不等於單點配料最低價至菜單最高價**。
- 飲料店／甜點店採合理單次消費區間，不強套正餐定義。
- 數值未知時請**保留空白**，切勿於數字欄填寫「待確認」或 `0`。
- 請同時填寫 `priceBasis`（評估依據）、`priceVerifiedAt`（查證日期）、`priceVerificationStatus`（`field_verified` 受保護不被低可信度覆寫）與 `priceReviewNote`。

---

## 三、15 張標準工作表總覽與雙向權限

每張資料表皆採用**雙語標題列（第 1 列）＋中文欄位權限說明列（第 2 列）**並凍結標題與左側識別欄；**灰色底為系統唯讀欄，白色底為可編輯欄**。

| # | 工作表名稱 | 匯入行為 | 核心用途與重點強化（v2.1.0） |
| :-: | :--- | :---: | :--- |
| 00 | `00_使用說明` | 讀取 Metadata | 版本 `2.4.0`、`dataHash`、店內實價政策、三態規則、Enum 中英對照與 `12` 表指引 |
| 01 | `01_資料完整度總覽` | 唯讀忽略 | 即時完整度儀表板（僅計入合規店內價） |
| 02 | `02_餐廳總表` | **雙向回寫** | 38 欄；提供 `正式完整名稱 (name)`、`精簡顯示名稱 (displayName)`、`別稱 (aliases)`、完整店內價位與審查欄位＋**`poApprovedPublish`（新增餐廳須填 `Y` 始得上架）** |
| 03 | `03_營業時間` | **雙向回寫** | 支援單日 **3 段以上**（`slot1`–`slot3` + `extraSlots`）、**特殊日期 `specialDates`** 與**臨時休業 `tempClosed`** |
| 04 | `04_菜單與餐點` | **雙向回寫** | 獨立 `priceSource`（阻擋外送價）、**規格選項 `specOptions`（`大碗:90`）**、**加購選項 `addonOptions`（`加起司:+15`）**、`verificationStatus` 與 `reviewNote` |
| 05 | `05_餐廳標籤` | **雙向回寫** | 受控標籤關聯（支援 `cuisine` / `cuisine_subcategory` / `flavor` / `occasion` / `feature`）＋`tagSource`、`verificationStatus`、`lastVerifiedAt`、`reviewNote`（同步至 `tags.tagMeta`） |
| 06 | `06_標籤字典` | 提案審核 | **46 個受控標籤定義**（`12 cuisine + 13 cuisine_subcategory + 6 flavor + 9 occasion + 6 feature`，含 `parentId` 階層與 `existingIdMapping`）；自動阻擋重複／同義／動態詞／暫緩細分類（`便當`） |
| 07 | `07_交通與便利性` | **雙向回寫** | 步行／電動腳踏車／機車 3 種交通方式便利性、停車備註與 `travelSummary` |
| 08 | `08_照片與授權` | **雙向回寫** | 僅接受 `self_captured` / `official_authorized` / `cc_licensed`；`pending_review` 一律阻斷 |
| 09 | `09_資料來源` | **雙向回寫** | 同時維護 `provenance.sources`（`recordKind=source_url`，含 `targetField`）與 **`provenance.fieldSources` 欄位層級查證紀錄（`recordKind=field_audit`）** |
| 10 | `10_候選餐廳` | **雙向回寫** | 新增 `lng`/`lat`、`confirmedZone`、`verifiedAt`、`reviewStatus`、`promoteRequest`、`reviewNotes`（**升格申請不自動公開**） |
| 11 | `11_歇業與排除` | **雙向回寫** | 永久歇業排除清單（避免重複收錄） |
| 12 | `12_待實地調查` | 追蹤表（見說明） | **100% 涵蓋 15 家缺店內價正式店＋全部 33 家候選店**，含地址、調查結果、日期、完成狀態、照片備註與「可匯入正式欄位說明」 |
| 13 | `13_內部研究價格參考` | **唯讀忽略** | 隔離保存外送參考與過期食記價位，**匯入工具完全忽略，絕不進公開網站** |
| 14 | `14_填寫範例` | **唯讀忽略** | 新增餐廳、菜單規格／加購、標籤、多段特休營業與候選升格之完整複製範例 |

---

## 四、完整資料欄位審計對照表（Schema vs JSON vs Excel v2.1.0）

明確區分每一個欄位屬於「可編輯雙向回寫」、「唯讀／自動產生」、「匯入保留原值」或「尚未支援 Excel 編輯」：

### A. 正式餐廳（`RestaurantSchema` / `data/restaurants.json`）

| 資料欄位路徑 | 分類狀態 | 對應 Excel 工作表與欄位 | 說明與保護規則 |
| :--- | :---: | :--- | :--- |
| `id` | 🔒 唯讀／自動產生 | `02_餐廳總表` (`id`) | 既有餐廳鎖定主鍵；新增留空由系統依生活圈與 slug 產生 |
| `slug` | 🔒 唯讀（既有不可變） | `02_餐廳總表` (`slug`) | 既有餐廳竄改會觸發 `SLUG_IMMUTABLE` 阻斷，保護正式網址 |
| `isMockData` | 🔒 唯讀／自動產生 | 系統鎖定 `false` | 正式資料嚴禁 `true`（`dataValidator` 阻斷） |
| `name` / `displayName` / `aliases` / `operatingStatus` | ✅ Excel 雙向編輯 | `02_餐廳總表` | 必填 `name` 保留正式含分店名稱禁止 `[CLEAR]`；`displayName` 為地圖／清單／快速預覽精簡名（支援 `[CLEAR]`）；空白保留原值 |
| `zone` / `zoneAssignment.method` | ✅ Excel 雙向編輯 | `02_餐廳總表` (`zone`, `zoneMethod`) | `manual_override` 受保護須同為 `manual_override` 才可覆蓋 |
| `zoneAssignment.status` / `overrideReason` / `verifiedAt` | 🔒 自動產生／保留原值 | `02_餐廳總表` (`zoneStatus` 唯讀) | 新增或重算時由幾何分類引擎產生，既有覆寫原因保留原值 |
| `address` / `coordinates.lng` / `coordinates.lat` | ✅ Excel 雙向編輯 | `02_餐廳總表` | 驗證台灣嘉義經緯度與 `[lng, lat]` 順序防顛倒 |
| `contact.phone` / `googlePlaceId` / `googleMapsUrl` / `googleMapsVerificationStatus` / `officialUrl` / `orderingUrl` | ✅ Excel 雙向編輯 | `02_餐廳總表` | 電話文字格式保留前導 `0`；網址強制 `https://` |
| `contact.externalMapUrl` / `contact.googleMapsVerifiedAt` | 🛡️ 自動同步／保留原值 | 由 `googleMapsUrl` 同步 | 匯入時同步相容欄位並保留既有核對日期 |
| `pricing.minItemPrice` / `typicalMealRange.{min,max,priceSource,basis,updatedAt,verificationStatus,reviewNote}` / `priceNote` | ✅ Excel 雙向編輯 | `02_餐廳總表` | **嚴格阻擋外送／過期／AI 來源**；`field_verified` 受保護 |
| `pricing.currency` / `typicalMealRange.isEstimated` | 🔒 自動產生 | 系統依 `priceSource` 推導 | 固定 `TWD`；僅 `recent_public_in_store_ref` 設 `isEstimated=true` |
| `typicalMealPrice`（舊版相容欄） | 🛡️ 匯入清除／保留 | 不公開獨立編輯 | 新政策下清空；僅模擬測試資料使用 |
| `hoursSummary` / `openingHours.status` | ✅ Excel 雙向編輯 | `02_餐廳總表` & `03_營業時間` | 兩表一致同步 |
| `openingHours.regular`（每週 7 天，支援 3+ 段與跨午夜） | ✅ Excel 雙向編輯 | `03_營業時間` (`slot1`–`slot3` + `extraSlots`) | 嚴格驗證 `HH:MM` 與起迄不可相同 |
| `openingHours.specialDates` / `temporaryClosure` / `closedDaysLabel` / `seasonalNote` / `sourceNote` | ✅ Excel 雙向編輯 | `03_營業時間` | 支援 `[CLEAR]` 清除與完整雙向回寫 |
| `openingHours.timezone` / `openingHours.verifiedAt` | 🔒 自動產生 | 固定 `Asia/Taipei`／匯入日 | 系統自動維護 |
| `signatureDishes` | ✅ Excel 雙向編輯 | `02_餐廳總表` (`signatureDishes`) | 以 `|` 分隔 |
| `menu.items[]`（`id`, `name`, `category`, `price`, `priceSource`, `options` 規格＋加購, `description`, `comboNote`, `isSignature`, `isRecommended`, `recommendationReason`, `source`, `verificationStatus`, `reviewNote`, `lastVerifiedAt`） | ✅ Excel 雙向編輯 | `04_菜單與餐點` | 有填價格時強制合規店內 `priceSource`；支援規格價與加購價 |
| `menu.items[].photo`（單一品項獨立小圖） | ⏳ 尚未支援 Excel 編輯（匯入保留原值） | 暫由 JSON 維護 | 單品照目前為 0 張，後續有需求可於 `08_照片與授權` 擴充 `itemId` |
| `menu.menuPhotos[]` / `photos[]` | ✅ Excel 雙向編輯（新增） | `08_照片與授權` | 嚴禁 `pending_review`；目前支援新增與既有保留，移除請改 JSON |
| `menu.sourceNote` / `menu.lastVerifiedAt` | 🛡️ 匯入保留原值 | 系統保留 | 新增菜單時自動設預設值，既有備註保留 |
| `tags.{cuisines,flavors,occasions}` & `tags.tagMeta` | ✅ Excel 雙向編輯 | `05_餐廳標籤` | 僅允許 `06_標籤字典` 既有代碼；同步維護來源與查證紀錄 |
| `cuisineTypes` | 🔒 自動同步 | 由 `05_餐廳標籤` (`cuisine`) 同步 | 確保舊介面相容 |
| `featureTags`（舊版自由標籤） | 🛡️ 匯入保留原值 | 不開放自由編輯 | 首版全面改採受控標籤字典治理 |
| `groupDining.{status,hint}` & `groupDiningSuitable` | ✅ Excel 雙向編輯 | `02_餐廳總表` | `groupDining.source` 保留原值 |
| `transport.{walk,ebike,scooter}` & `travelSummary` | ✅ Excel 雙向編輯 | `07_交通與便利性` | 3 種交通方式完整雙向回寫 |
| `provenance.{sourceLabel,verificationStatus,lastVerifiedAt,conflictNotes}` | ✅ Excel 雙向編輯 | `02_餐廳總表` | `field_verified` 受保護不被低信任度覆蓋 |
| `provenance.sources[]`（含 `targetField`）& `provenance.fieldSources` | ✅ Excel 雙向編輯 | `09_資料來源` | 區分 `source_url` 與 `field_audit` 兩層級雙向維護 |
| `provenance.fetchedAt` | 🛡️ 匯入保留原值 | 系統自動記錄 | 保留原始取得日期 |

### B. 候選名單、歇業名單與內部研究檔

| 資料檔案與欄位 | 分類狀態 | 對應 Excel 工作表 | 說明 |
| :--- | :---: | :--- | :--- |
| `pending-restaurants.json` (`candidates[]` 全部 17 欄，含穩定 `candidateId`、經緯度、人工確認生活圈、查證日期、審查狀態、升格申請、人工備註) | ✅ Excel 雙向編輯 | `10_候選餐廳` | 依穩定 `candidateId` 配對（向下相容舊版 `v2.1.0`）；升格申請僅發出待 PO 審核提醒，**絕不自動公開** |
| `pending-restaurants.json` (`excludedClosed[]`) | ✅ Excel 雙向編輯（新增） | `11_歇業與排除` | 永久歇業店家紀錄 |
| `pending-restaurants.json` (`metadata`) | 🛡️ 匯入保留原值 | 不由 Excel 覆蓋 | 維持檔案元資訊 |
| `data/research/internal-price-research.json` | 🔒 唯讀參考 | `13_內部研究價格參考` | 僅供匯出檢視（含 2 筆歷史移出規格加價追溯），匯入完全忽略，絕不進 `dist/` |
| `12_待實地調查`（自動依缺漏產生） | 📋 唯讀缺漏追蹤表 | `12_待實地調查` | 自動依缺漏產生；**實地調查填寫請優先使用 `CCU_Eats_人工資料蒐集版.xlsx`**，經 `pnpm convert:data:fieldwork` 與 Dry-run 審查後回填正式 JSON |

---

## 五、防呆與安全機制一覽（`v2.4.0` 強化）

1. **三態儲存格規則**：空白＝不變更；`[CLEAR]`＝清除可空欄位；填新值＝更新。
2. **版本衝突偵測（`VERSION_CONFLICT`）**：比對 `00_使用說明` 之 `dataHash` 與現行 JSON；背景已有變動時阻斷（確認覆蓋須明確加 `--force-hash`）。
3. **Schema 版本相容檢查（`SCHEMA_VERSION_MISMATCH`）**：支援 `v2.1.0`、`v2.2.0`、`v2.3.0` 與 `v2.4.0`，阻斷過期 `v1.0.0` 舊格式工作簿，避免欄位錯位。
4. **產品負責人公開把關（`NEW_RESTAURANT_REQUIRES_PO_APPROVAL`）**：於 `02_餐廳總表` 新增餐廳即使欄位齊全，未填 `poApprovedPublish = Y` 仍自動暫存 `10_候選餐廳`，絕不自動上架。
5. **防誤刪保護（`ROW_MISSING_PROTECTED`）**：從 Excel 刪除整列不會刪掉 JSON 紀錄；歇業請將 `operatingStatus` 改為 `permanently_closed`。
6. **人工查證保護（`PROTECTED_FIELD_SKIP`）**：既有 `field_verified` 紀錄（含店內價位與欄位查證）不會被 `web_verified` 或 `unverified` 覆蓋。
7. **`v2.2.0` ~ `v2.4.0` 操作與階層式分類強化**：
   - 全部篩選工作表之 AutoFilter 涵蓋完整資料列（`A1:XX<最後資料列>`），預置可編輯空白緩衝列達 **50 列**，並對系統唯讀欄啟用無密碼軟保護。
   - `05_餐廳標籤` 與 `06_標籤字典` 升級支援 **46 個受控標籤**（`12 cuisine + 13 cuisine_subcategory + 6 flavor + 9 occasion + 6 feature`），新增 `父分類 (parentId)` 與 `既有ID對照 (existingIdMapping)` 欄位（`cafe` 與 `dessert` 沿用既有穩定 ID 不重複建立）。
   - 嚴格阻斷未核准／暫緩之料理細分類（如 `便當` / `rice.bento`，錯誤碼 `DEFERRED_SUBCATEGORY_PROHIBITED`）直接啟用。

---

## 六、學生實地調查專用人工版流程（Task 002.3 最終版 `v1.2.0`）

一般學生實地調查請使用繁體中文低負擔 6 工作表版本 **`CCU_Eats_人工資料蒐集版.xlsx`**（完整操作示範見 [docs/FIELDWORK_GUIDE.md](./FIELDWORK_GUIDE.md)）：

```bash
# 1. 由最新 JSON 匯出學生填寫版 v1.2.0（6 工作表：48 店總表、11 大類＋15 PO 核准細類＋10 核心特色、46 正式標籤治理、跨表照片登記、Level 1/2/3 進度）
pnpm export:data:fieldwork

# 2. 回收單份或多份學生填寫後工作簿，執行安全轉換、三方多人合併衝突檢查與工程版 Importer Dry-run
pnpm convert:data:fieldwork --input 同學A.xlsx --input 同學B.xlsx --out-xlsx exports/converted_preview.xlsx
```

轉換工具絕不直接覆寫正式 JSON；所有變更須經 Dry-run 差異報告與產品負責人審核後方可寫入。


