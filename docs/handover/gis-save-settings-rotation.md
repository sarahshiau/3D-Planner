# GIS 專案儲存、設定還原與區域旋轉

這份交接涵蓋 F40、F116、F83～F89。前端已調整。後端需要確認兩件事。第一，只有使用者已存下結果的版本才需要另存，舊版本必須能獨立重開。第二，運算引擎要讀取 `verticesRotated`，才會使用與 3D 畫面相同的區域。

## F40、F116 共用的儲存規則

手動儲存、五分鐘自動儲存、開始模擬和開始規劃都使用下表。自動儲存只在有變更時送出。「已有結果」指目前版本的 `metadata.result = 1`，或本次已成功呼叫 `/api/storeResult`。算完但尚未儲存的暫存結果依現有 API 視為未存結果。

| 目前狀態 | `POST /api/storeTask` | 後端應做的事 | 成功後編輯與運算使用的 ID |
|---|---|---|---|
| 新建專案或明確另存新名稱 | `create`，`taskId: ""` | 建立獨立專案，回傳新 ID | 新專案 ID |
| 版本 A 尚無已存結果 | `update`，`taskId: "A"` | 更新 A 的完整設定並清空 A 的結果，維持原 ID | A |
| 版本 A 已有已存結果 | `storeAsCopy`，`taskId: ""`，沿用專案名、使用者及 session | 在同一群組建立版本 B，回傳 B 的新 ID。B 使用送入的完整設定，`result = 0`，不沿用熱圖或結果。A 的設定、結果和熱圖都保留 | B |
| B 尚未存過結果，再次儲存或重算 | `update`，`taskId: "B"` | 只更新 B，不建立第三筆 | B |

- `update` 建議回傳原 ID。前端也接受成功且省略 ID 的既有回應。建立或另存必須回傳全新、非空的 `taskId`。失敗時不可改寫原版本。
- `/api/simulation`、`/api/calculate` 帶上剛存妥的版本 ID。建議回傳同一 ID。若另發運算 ID，後端須維護版本與運算的關聯。前端會用運算回應 ID 查 `progress`、`completeCalcResult`、`getHeatmap`，並呼叫 `storeResult`。後續編輯仍使用版本 ID。
- `storeResult` 成功後，從專案清單重開該版本時，`historyDetail` 應回傳正確的 `metadata.taskId`、`metadata.sessionId`、`metadata.result = 1` 和對應結果。即使暫時省略 `output`，也要回傳結果狀態。未儲存結果請明確回傳 `0`。
- 副本建立失敗，前端留在 A 並停止送算。若 B 已建立而後續運算失敗、取消或逾時，編輯留在 B，A 仍可從歷史清單開啟。前端取消只停止等待，不保證伺服器已停止運算。

## F83～F88 需原值回存的設定

請讓 `historyDetail.input` 與 `completeCalcResult.input` 保留送入的設定、型別及識別碼。使用預設值前先判斷欄位是否缺少，保留合法的 `0` 和 `false`。這些修正沿用現有 API。

| 問題 | 需保留的資料 | 驗收方式 |
|---|---|---|
| F83 規劃模式 | `bsList.candidateBs.position`、`candidateBs.antenna`、`risList.candidateRis`、`algorithm.enabled`、`algorithm.bs`、`algorithm.ris`、`algorithm.evaluationFunc`、`field.ueScalingFactor` | 放 2 個候選點、佈建 1 台、覆蓋目標 90%、係數 0.75。重開後仍顯示「開始規劃」。再存一次比對候選點、台數、無線電設定與目標。觀測區目標依 `subfieldId` 對應。 |
| F84 覆蓋門檻 | `field.threshold.rsrp`、`field.threshold.sinr` | 設為 −105 dBm 和 0 dB，重開再存、再算都維持原值。 |
| F85 求解器 | `solverConfig.maxDepth`、`reflection`、`refraction`、`diffraction` | 用 0 和三個 `false` 驗證。 |
| F86 Wi-Fi | 各台 `apList.defaultAp[].params` 的 `band`、`channel`、`bandwidth`、`wifiProtocol`，以及天線頻率 | API 頻段為 `2.4G`、`5G`、`6G`、`900M`。同場域不同 AP 各自開啟設定，直接按「確定」。5 GHz 的通道 36、頻寬 20 MHz 應保持不變。 |
| F87 天線 | `bsList.defaultBs[].antenna[]` 的完整清單，包含 `id`、`modelId`、`gain` 和 `position` | 直接確認及複製雙天線基站，型號、增益與各天線相對基站的位置都相同。 |
| F88 取消切換 | `field.defaultPathLossModel` 的 `5g` 和 `wifi` | 選用 27 號模型後切換網路並取消，再存檔確認仍為 27。取消操作由前端還原。 |

### RIS 角度的契約版本

專案內的 20261022 契約原本只列 `insHorizontal` 與 `insVertical`，會拒絕前端既有的 `risList.candidateRis[].angle`。20261209 契約已定義 `RisAngle`。本地契約依此補上既有和候選 RIS 使用的 `angle: { phiDeg, thetaDeg }`，其中 `thetaDeg` 範圍為 0～180，並保留舊格式相容性。這次沒有改動 RIS 的傳送格式。後端若已採用 20261209 格式，只需確認部署版本能完整讀回。RIS 方位與 F89 的區域頂點旗標各自處理。

## F89 運算時只旋轉一次

請更新後端正式 OpenAPI 的 `ShapeBase`，以及使用它的 `Shape`、資料模型、儲存及讀回流程。前端庫的[契約檔](../../self-planning-3D_api_20261022.yaml)已補上欄位。欄位拼法是 **`verticesRotated`**，型別為 JSON 布林值，放在每個 `shape` 裡。

| 位置 | 需要配合的端點或用途 |
|---|---|
| `field.regionalDivision[].shape` | `/api/storeTask`、`/api/simulation`、`/api/calculate`，自訂分區路損 |
| `field.subfieldList[].shape` | 同上，觀測區統計與規劃評分 |
| `input.field` 之下的兩份清單 | `/api/historyDetail`、`/api/completeCalcResult` 應完整回傳旗標、頂點、中心及角度 |

| 收到的值 | 運算外框 |
|---|---|
| `true`，新版 3D 送出 | 直接使用 `vertices`。保留 `rotateAngle` 與 `rotateCenter` 供編輯。 |
| `false` 或新請求省略，沿用 2D 行為 | 以 `rotateCenter` 為中心依 `rotateAngle` 轉一次。經緯度應先轉到同一個公尺座標系。讀回時仍回傳原始頂點與 `false`。 |
| 字串 `"true"`、數字 `1` 等非布林值 | 回傳 HTTP 422。維持原有點數、凸性、座標格式及非零角度必須有中心的驗證。 |

只在運算時轉換，避免把轉後頂點配上 `false` 存回。圓形仍用中心與半徑。障礙物的 `angle`、`footprintPoints` 及輸出熱圖格式不變。

### 可直接比對的 30° 案例

取 40 × 20 公尺、中心 (100, 50) 的矩形。2D 送四點 (80, 40)、(120, 40)、(120, 60)、(80, 60)，並帶 `false`。3D 同一個矩形送出以下內容。

```json
{
  "id": 0,
  "vertices": [
    { "xM": 87.6795, "yM": 31.3397 },
    { "xM": 122.3205, "yM": 51.3397 },
    { "xM": 112.3205, "yM": 68.6603 },
    { "xM": 77.6795, "yM": 48.6603 }
  ],
  "radius": 0,
  "rotateCenter": { "xM": 100, "yM": 50 },
  "rotateAngle": 30,
  "verticesRotated": true
}
```

兩份輸入應得到相同的 30° 外框。自訂分區、觀測區及規劃目標各跑一次，用下面兩點檢查引擎實際採用的範圍。重開再存後也要核對頂點未移動。

| 公尺座標 | 正確的 30° | 誤轉成 60° |
|---|---|---|
| (115, 50) | 在區域內 | 在區域外 |
| (100, 65) | 在區域外 | 在區域內 |

### 部署及舊資料

1. 先讓後端接收、儲存、回傳及使用旗標，並同步更新正式 API 契約。尚未支援的後端可能忽略旗標而重複旋轉，或直接拒絕新欄位。
2. 舊資料須按來源補值。已轉好的舊 3D 外框補 `true`，原始 2D 外框補 `false`。來源未知且有旋轉的紀錄請先抽查，避免一律回填 `false`。新請求的預設值和舊資料遷移應分開處理。
3. 部署新版 3D。讀回明確的 `false` 時，3D 在公尺座標轉一次，之後以最終外框和 `true` 儲存。讀回 `true` 時直接顯示。為相容舊 3D，歷史回應完全缺少旗標時沿用已轉好的外框。因此未標記的舊 2D 資料須由後端補值。
4. 在測試環境從清單分別重開 A 和 B，比對原結果、熱圖、新設定，並用上述兩份幾何輸入核對引擎。前端本機測試有攔截 HTTP 及使用本機模擬服務，無法證明實際資料庫及運算引擎已遵守這些規則。

## 本機驗證紀錄

使用 Node 24.24.0 和 Playwright 搭配無頭 Chromium，測試資料來自本機服務與固定回應。驗證日期為 2026-12-21。

| 檢查範圍 | 結果 |
|---|---|
| TypeScript、Angular 範本、ESLint、Prettier | 通過 |
| 程式回歸 | 130 項通過，0 失敗，0 跳過 |
| 瀏覽器回歸 | 22 支腳本全部通過，涵蓋 5G、Wi-Fi、混合網路、重開、手動及自動儲存、失敗重試、熱圖與報表 |
| 開發與正式建置 | 兩者皆成功。正式版仍有部分元件樣式超過警告門檻，以及 CommonJS 相依套件的最佳化警告 |
| 契約與幾何 | 比對規劃請求與 YAML 範例，驗證兩種區域的布林旗標、非法型別、30° 頂點與驗收點。外框依序從 2D 讀入、3D 儲存、再次開啟及儲存後保持一致 |

從專案根目錄重跑下列指令。若使用另裝的 Chromium，先將 `CHROME_EXECUTABLE` 指向瀏覽器執行檔。瀏覽器回歸使用開發建置，正式建置請輸出到另一個目錄。

```powershell
npm run check
node scripts/verify-gis-planning-browser.cjs self-planning-3D_api_20261022.yaml
node scripts/verify-gis-reopened-project-browser.cjs self-planning-3D_api_20261022.yaml
npm run build -- --configuration production --output-path dist/production-check
```
