# CCU Eats 真實餐廳資料蒐集與維護指南

本指南提供給產品負責人與維護者，用於日常新增、更新、實地查證與發布國立中正大學周邊的真實餐廳資料。

---

## 1. 四種資料區嚴格隔離

| 檔案位置 | 用途 | 是否顯示於正式首頁地圖與清單 |
| :--- | :--- | :--- |
| `data/restaurants.json` | 通過最低上架標準之真實餐廳（Single Source of Truth） | **是** |
| `data/candidates/pending-restaurants.json` | 待查證、缺座標、營業狀態存疑、來源衝突或位於生活圈邊界之候選店家 | **否**（僅供實地查證與後續整理） |
| `data/dining-zones.json` | 小吃／中吃／大吃之鏡頭範圍、幾何邊界與標籤定位 | 僅使用鏡頭與淡雅地名，**不渲染彩色邊界色塊** |
| `data/fixtures/mock-restaurants.json` | 自動化測試與原型降級用模擬資料（`isMockData: true`） | **否**（正式資料載入成功時嚴格隔離） |

---

## 2. 餐廳正式上架最低標準

一筆餐廳必須同時滿足以下條件，才可收錄進 `data/restaurants.json`：
1. **真實存在且未永久歇業**（`operatingStatus` 不得為 `permanently_closed`）。
2. **有可查證地址與正確座標**（WGS84 `{ lng, lat }`，且位於中正延伸生活圈合理範圍）。
3. **生活圈歸屬明確**（依幾何自動判定或產品負責人 `manual_override`）。
4. **至少 1 筆可追溯資料來源**（`provenance.sources`）與明確查證日期（`provenance.lastVerifiedAt`，`YYYY-MM-DD`）。
5. **非衝突狀態**（`provenance.verificationStatus` 不得為 `conflict`；若有位置／停業衝突請先放進 `data/candidates/pending-restaurants.json`）。

---

## 3. 禁止捏造與缺漏值規範

- **不知道就填 `null` 或 `unknown`**，絕不為了讓畫面好看而填寫推測數字或主觀評語。
- **價位**：未知時 `pricing` / `typicalMealPrice` 填 `null`，**嚴禁填 `0`**。若取自外送平台公開菜單，務必於 `pricing.typicalMealRange.basis` 與 `menu.sourceNote` 註明「外送平台公開參考，店內價待實地查證」。
- **營業時間**：跨午夜時段直接寫實值（例如 `{ "open": "18:00", "close": "02:00" }`），系統會自動以 `Asia/Taipei` 處理跨日營業；未知時設 `status: "unknown"`。
- **交通資訊**：`walk`、`ebike`、`scooter` 僅記錄實地觀察到的可及性與注意事項（例如巷弄停車難度），**不得捏造步行／騎車分鐘數與公尺距離**。
- **圖片與授權**：僅允許使用團隊自拍（`self_captured`）、官方授權（`official_authorized`）或可驗證創用 CC（`cc_licensed`）圖片。嚴禁盜連外站圖片或使用 AI 生成食物照；尚無授權圖片時保持 `photos: []`。

---

## 4. 新增與更新標準作業流程

### 步驟 A：填寫範本
- 批次整理多筆店家：複製 `data/templates/restaurants-template.csv`，欄位依表頭填寫（多標籤以 `|` 分隔，例如 `lunch|dinner`）。
- 細部維護單筆完整資料或菜單：參考 `data/templates/restaurant-template.json` 與 `data/templates/menu-template.json`。
- 可用的受控標籤 ID 請對照 `src/features/restaurants/data/tagDictionary.ts`。

### 步驟 B：先執行 Dry-Run 預覽差異
```bash
pnpm import:data --input path/to/your-batch.csv --dry-run
```
工具會自動：
- 依 `id` → `slug` →「標準化店名＋40 公尺內距離」比對既有店家；
- **保留既有穩定 `id` 與 `slug`**（不破壞既有分享網址）；
- 對 `zone: "unclassified"` 依 `data/dining-zones.json` 幾何自動分類；
- **保護已實地查證（`field_verified`）與人工覆寫生活圈（`manual_override`）欄位**，不被較低可信度的網路匯入覆蓋，並輸出衝突清單。

### 步驟 C：正式寫入並執行資料驗證
```bash
pnpm import:data --input path/to/your-batch.csv
pnpm validate:data
```
- `ERROR`（例如重複 slug、座標順序顛倒、正式檔混入 mock 資料、未授權圖片）會使驗證失敗並阻擋發布。
- `WARNING`（例如距上次查證超過 90 天、營業時間待查證、接近生活圈邊界）不阻擋建置，但會列出清單供後續現地補完。

---

## 5. 生活圈人工覆寫方式

若某店位於生活圈邊界，產品負責人實地認定屬於特定生活圈，請將該餐廳的 `zoneAssignment` 設為：
```json
"zoneAssignment": {
  "zoneId": "dachi",
  "method": "manual_override",
  "status": "verified",
  "overrideReason": "產品負責人實地確認，學生慣稱屬大吃東側範圍",
  "verifiedAt": "2026-12-01"
}
```
系統於自動驗證與後續匯入時將一律尊重 `manual_override`，不會覆蓋或誤報生活圈不符。

---

## 6. 資料新鮮度與定期複查

- 預設新鮮度檢查門檻為 **90 天**（集中定義於 `src/features/restaurants/domain/freshness.ts` 的 `DEFAULT_FRESHNESS_THRESHOLD_DAYS`）。
- 特別建議於每學期開學（2 月、9 月）與寒暑假前透過 `pnpm validate:data` 檢視逾期項目，優先複查：營業狀態、營業時間、消費價位與菜單照片。

---

## 7. 學生實地調查與菜單照片蒐集（Task 002.3）

- 團隊進行實地調查時，請使用 `pnpm export:data:fieldwork` 產出繁體中文 6 工作表版本 `exports/CCU_Eats_人工資料蒐集版.xlsx`，完整操作示範與照片命名規則（`餐廳名稱_照片類型_YYYYMMDD_序號.jpg`）請參閱 [docs/FIELDWORK_GUIDE.md](./FIELDWORK_GUIDE.md)。
- 調查者不需抄寫整張菜單，亦不需編寫 JSON 或英文代碼；回收單份或多份工作簿後統一執行 `pnpm convert:data:fieldwork` 進行三方合併、衝突攔截、自然語言營業時間解析與既有驗證器 Dry-run 檢查。

