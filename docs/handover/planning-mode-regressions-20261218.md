# 3D 規劃模式 18 項修正與驗收

2026-12-18　前端基準 `776ceee`，後端參照 `feature/planning-mode` 的 `24bbe99` 和 `self-planning-3D_api_20261218.yaml`。

本次依 3D 程式與驗收資料修正前端。Chrome 使用本機建置和模擬 API，另以 OpenAPI 驗證瀏覽器送出的 `/api/calculate` 請求。未連線寫入後端資料庫，也未執行 2D 對照測試。

## 五批結果

每批修正後重跑測試。下表的數字是各批當時跑過的測試總數，包含前幾批的回歸案例。

| 批次 | 原報告編號 | 改動與驗收重點 | 當批測試 |
| --- | --- | --- | --- |
| 1　5G 參數 | F02、F03、F07、F36、F77 | 既有站依頻段限制中心頻率、子載波間距與頻寬。候選站依上下行頻率分別提供選項。支援 n1、n41。以協定篩選天線，舊資料無協定才參考名稱。0.25 W 讀回並確認為 250 mW。 | 95/95 |
| 2　天線編輯 | F42、F67 | GIS 右鍵和側欄按天線編號更新。編號 4、8 的既有清單新增為 9，只改第 8 支時保留第 4 支。自訂角度、固定狀態、增益與安裝方式均寫回。 | 96/96 |
| 3　RIS | F24、F43、F44、F68 | 兩種回應順序都只採用當前型號的配置。模型旋轉和表單安裝角同步。壁掛、吸頂分別送出 90°、180°。垂直角允許 ±90°，拒絕 ±91°。 | 98/98 |
| 4　另存與重開 | F41、F45 | 依 SAV-02，改名另存用 `create` 和空 `taskId`，回傳新 ID 才切換。同名更新維持 `update`。有建物清單時依存檔還原，空陣列代表已刪光。建物查詢服務中斷時仍能還原已存外框、底高與編號。 | 100/100 |
| 5　規劃結果 | F25、F53、F60、F61、F66 | 依來源區分百分比與比例。新站和既有站加裝天線分列，地圖、卡片、懸停資訊與 PDF 使用相同站號和天線編號。候選點 ID 用於位置對應。 | 109/109 |

## 最終回歸

- 補測舊站缺少無線參數和同站多支天線改頻率後，完整測試 **111/111**。其中 [規劃模式專項測試](../../scripts/verify-planning-regressions.cjs) 共 14 項。型別、Angular 範本、Lint、格式檢查和開發建置通過。建置仍有第三方 CommonJS 相依警告。
- 逐一比對後端 `src/radio-tables/3gpp.json` 的六個頻段、上下行範圍和頻寬清單。既有站 133 組、候選站依 FR1 與 FR2 區分的 54 組均相符。
- [GIS 工作流程](../../scripts/verify-gis-task-workflow-browser.cjs) 驗證三種網路設定、另存與模擬副本、歷史站台、多天線與 RIS。n1 FDD 從下行 2110、上行 1980 MHz 改為 2145、1955 MHz，儲存內容保留各方向頻寬、天線編號、型號和增益。
- [規劃流程](../../scripts/verify-gis-planning-browser.cjs) 驗證整體場域、行動終端、觀測區域、儲存結果、重開與失敗重試。[建物重開](../../scripts/verify-map-building-export-browser.cjs) 驗證有外框時不再查詢建物。[對話框](../../scripts/verify-planner-dialog-frames-browser.cjs) 驗證 1280 和 390 像素寬度的另存操作。
- [結果與 PDF](../../scripts/verify-result-heatmap-report-browser.cjs) 實際下載 PDF，並檢查轉圖前的表格。只有統計值 1% 時，畫面和報告對 95% 目標均顯示「未達標」。同一份報告同時列出「基站 7 加裝天線 9」、「建議基站 21」、天線 9 和 8 的位置。另以程式測試 0%、0.5%、1%、1.01%、95% 和評估比例 1。

## 相容性與範圍

- 舊站缺少頻段和無線參數時採用場域設定對應的預設值。明確存入但不合法的頻率會要求修正。天線資料缺少編號才以清單順序補號。
- 已存 GIS 專案仍需要底圖圖磚。只有未提供 `obstacleList` 的舊 GIS 專案才會重新查詢建物。多邊形建物缺少有效外框時會顯示錯誤，避免拿目前地圖的同名建物代替。
- [後端配合與實機驗收清單](planning-mode-backend-acceptance-20261218.md) 列出現有後端已支援的行為，以及部署環境仍需驗證的情境。

## 重跑方式

在前端專案根目錄執行。瀏覽器腳本可用 `CHROME_EXECUTABLE` 指定 Chrome。將後端規劃分支的 OpenAPI 檔案路徑放入 `PLANNER_OPENAPI` 環境變數，才會一併檢查請求結構。

```powershell
node scripts/check-quality.cjs test
node scripts/check-quality.cjs typecheck
node scripts/check-quality.cjs lint
node scripts/check-quality.cjs format:check
node node_modules/@angular/cli/bin/ng.js build --configuration development --progress=false --output-path dist/planning-acceptance
$env:PLANNER_BROWSER_DIST = '../dist/planning-acceptance'
node scripts/verify-gis-task-workflow-browser.cjs
node scripts/verify-gis-planning-browser.cjs $env:PLANNER_OPENAPI
node scripts/verify-map-building-export-browser.cjs --gis-building
node scripts/verify-planner-dialog-frames-browser.cjs
node scripts/verify-result-heatmap-report-browser.cjs
```
