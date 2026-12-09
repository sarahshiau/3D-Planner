# 3D Planner 優化項目與本機實測

量測日期為 2026-12-03（台北時間）。盤點以目前工作區的原始碼、12 月 2 日四批載入優化的留存產物，以及 GIS 效能交接紀錄為準。工作區沒有可查詢的 Git 歷史，因此以留存產物辨識批次。

目前正式版的初始 JS／CSS 共 **478,212 B**，較最早留存基準的 **15,907,995 B 減少 96.99%**。可完整啟動的第 4 批正式版與現版相比，登入頁的本機就緒時間中位數由 **137 ms 降至 111 ms**。新建專案和地圖測試頁的載入時間則分別增加 4 ms 和 20 ms，量測範圍及各次樣本見下表。

## 載入優化項目

| 批次 | 項目 | 實作內容與驗證 |
| --- | --- | --- |
| 第 1 批 | 功能路由按需載入 | 登入頁留在主程式。新建專案、GIS 編輯、GLB 編輯、地圖測試與結果頁分開載入。現版也把帶頂欄的共用路由版面切成獨立模組，登入時無須載入頂欄依賴。[路由設定](../../src/app/app-routing.module.ts) |
| 第 1 批 | 地圖選取與 GLB 尺寸量測按需載入 | 地圖選取器有獨立 chunk。使用者選取 GLB 檔案後才匯入 `GlbBoundsService`，再用 Babylon 量測模型包圍盒。[新建專案](../../src/app/pages/NewProject/new-project.component.ts) |
| 第 1 批／現版 | 天線及 RIS 方向圖檢視器延後載入 | 開啟各自的方向圖視窗才匯入檢視器模組；Babylon 核心由需要 3D 的功能共用。[天線方向圖](../../src/app/components/modals/antenna-pattern-modal/antenna-pattern-modal.component.ts) · [RIS 方向圖](../../src/app/components/modals/ris-config-pattern-modal/ris-config-pattern-modal.component.ts) |
| 第 2 批 | Plotly 按需載入 | GIS 熱圖、GLB 預覽／結果圖表及 PDF 圖層共用延遲載入入口。舊批次的完整 Plotly 拆成 4,772,666 B 的獨立 chunk，現版再裁減圖種。[Plotly 載入入口](../../src/app/features/planner/result/load-plotly.ts) |
| 第 2 批 | ECharts 按需載入 | 共用面板透過 `ngx-echarts` 的載入函式匯入 ECharts，PDF 在產生相關圖表時才匯入。ECharts 自成 1,128,590 B 的 chunk。[共用面板](../../src/app/features/planner/panels/planner-panels.module.ts) · [PDF 匯出](../../src/app/features/planner/result/report/report-pdf.service.ts) |
| 第 2 批 | PDF 與場景截圖按需載入 | 匯出入口需要 3D 截圖時載入 `ReportSceneCapture`。產生 PDF 時平行載入 html2canvas、jsPDF，兩個 chunk 分別為 200,280 B、411,945 B。[GIS 報表資料](../../src/app/features/planner/result/gis-report-data.ts) · [PDF 匯出](../../src/app/features/planner/result/report/report-pdf.service.ts) |
| 第 3 批 | 縮減全域樣式 | 移除全域 Font Awesome、PrimeFlex、Leaflet 與 Leaflet Draw 樣式。Leaflet／Draw 樣式由使用地圖的元件掛載。留存產物的全域 CSS 由 538,051 B 降至 94,524 B，減少 82.43%。[全域樣式](../../src/styles.scss) · [地圖樣式](../../src/app/features/planner/maps/leaflet-styles.component.scss) |
| 第 4 批 | XLSX 按需載入 | 解析天線、RIS 或路損模型試算表時才載入 XLSX，RIS 解析器另有延遲入口。XLSX chunk 為 423,044 B。新建專案、地圖及登入頁的樣本都未請求此 chunk。[天線解析](../../src/app/utils/antenna-excel.util.ts) · [RIS 解析](../../src/app/services/ris-profile-xlsx.service.ts) · [路損匯入](../../src/app/components/modals/pathloss-model-add-modal/pathloss-model-add-modal.component.ts) |
| 現版 | Angular Material 從登入入口拆出 | 共用頂欄版面隨受保護路由載入。Material 主題透過 resolver 按需插入，先於專案的樣式覆寫載入，成功後共用已完成的 Promise，失敗時可在下一次進入路由重試。全域 CSS 由第 4 批的 94,524 B 降至 7,442 B，減少 92.13%。[應用程式模組](../../src/app/app.module.ts) · [Material 主題](../../src/app/material-theme.resolver.ts) |
| 現版 | 裁減 Plotly 圖種 | 以 Plotly core 原有的 scatter 與 PNG 能力為基礎，只額外註冊 bar、heatmap。單一 Plotly chunk 由 4,772,666 B 降至 1,128,323 B，減少 76.36%。以相同 gzip 設定量測，1,451,049 B 降至 391,560 B，減少 73.02%。[Plotly 圖種](../../src/app/features/planner/result/planner-plotly.ts) |

### 正式版初始檔案大小

依本機檔案量測 `main`、`runtime`、`styles`，gzip 採 Node.js `zlib.gzipSync` 預設設定，逐檔加總。單位為 bytes（B）。HTML、字型、圖片與延遲 chunk 另計。

| 正式版產物 | 初始原始大小 | 初始 gzip | 原始大小相對最早基準 |
| --- | ---: | ---: | ---: |
| 12/02 載入優化前 | 15,907,995 | 4,202,794 | 基準 |
| 第 1 批 · 路由與功能拆分 | 1,930,302 | 467,543 | −87.87% |
| 第 2 批 · 圖表與報表拆分 | 1,930,385 | 467,599 | −87.87% |
| 第 3 批 · 全域 CSS 精簡 | 1,486,858 | 408,414 | −90.65% |
| 第 4 批 · XLSX 與結果入口拆分，最終留存版 | 1,047,225 | 260,602 | −93.42% |
| 12/03 目前原始碼重建 | 478,212 | 145,451 | **−96.99%** |

第 2 批主要影響進入 GIS 編輯器時的延遲載入內容，初始總量增加 83 B。原先 5,853,066 B 的 EditScene 主 chunk 拆成 406,192 B 的頁面 chunk 及獨立的圖表／報表資源。這是指定 chunk 的差值，整條路由還會依賴其他共用資源。

現版相較第 4 批減少 **569,013 B（54.34%）**，gzip 減少 **115,151 B（44.19%）**。正式建置成功，Angular CLI 回報 **467.00 kB 原始大小、123.73 kB 預估傳輸量**，低於原有的 500 kB 初始警告門檻與 1 MB 錯誤門檻。CLI 預估傳輸量採自己的壓縮估算口徑。個別元件樣式和 CommonJS 相依仍有建置警告。[Angular 建置設定](../../angular.json)

### Chrome 路由載入實測

比較可直接啟動的 12/02 第 4 批與 12/03 的正式建置。Windows 11（10.0.26200）、Intel Core i7-14700、15.6 GiB RAM、Chrome 157.0.8103.79 headless、Playwright 1.58.2、Node.js 24.22.3。每條路由在各版本以新的瀏覽器 context 執行五次，視窗 1,024 × 720，使用本機 HTTP 伺服器、固定登入狀態及模擬 API。載入時間從導覽開始計到 `load` 完成且目標元件掛載，包含 Playwright 的等待開銷。JS／CSS 以 Resource Timing 的 `encodedBodySize` 加總，HTTP 測試伺服器未啟用壓縮。

| 路由 | 第 4 批 JS／CSS（請求數） | 現版 JS／CSS（請求數） | 第 4 批就緒樣本（ms） | 現版就緒樣本（ms） | 中位數（ms） |
| --- | ---: | ---: | --- | --- | ---: |
| 登入 `/login` | 1,047,225 B（3） | 478,212 B（3） | 171、137、148、132、135 | 163、121、110、108、111 | **137 → 111** |
| 新建專案 `/project/new` | 1,154,992 B（8） | 1,145,454 B（11） | 187、176、180、210、214 | 193、185、191、178、196 | 187 → 191 |
| 地圖測試 `/map-test` | 6,719,077 B（8） | 6,676,092 B（11） | 483、408、337、337、336 | 353、350、357、380、381 | 337 → 357 |

30 次導覽皆掛載目標元件且未捕捉到 JavaScript `pageerror`。現版登入只請求初始 3 個 JS／CSS；新建專案與地圖測試才請求 Material CSS 及共用版面。地圖測試仍載入約 5.37 MB 的 Babylon 共用 chunk，解釋其資源量明顯高於其他兩條路由。各路由的就緒樣本區間重疊，無法從五次本機量測確認穩定的延遲變化。較早的載入基準僅保留部分建置檔，因此只用於檔案大小比較。

## GIS 場景與編輯路徑

| 項目 | 實作內容與驗證 |
| --- | --- |
| 場景與模組清理 | GIS／GLB 依場景生命週期管理 resize、render loop、指標事件和 gizmo；離頁時清理各自資源，已失效的模型載入完成後也會釋放。大型 GIS 場景連續進出驗證見下表。[GIS 場景生命週期](architecture-batches-24-28.md) · [GLB 驗收](architecture-batches-59-68.md) |
| 放置、選取與拖曳同步 | 用登錄表對應場域 ID 與 Babylon 節點，從子 mesh 可找回擁有者。共用編輯事件和拖曳提交路徑，在操作提交時同步場域資料並避免投影回寫。實測每組 25 次拖曳各有 25 次場域寫入。[場景物件管理](scene-identity-refactor.md) · [場域更新](architecture-batches-18-23.md) |
| 建物與模型資源複用 | 地圖建物保留原 mesh、輪廓與底高供場景及序列化使用；模型範本共用載入，取消或被取代時清理所屬容器；匯出失敗也會還原共用幾何、材質、紋理和頂點顏色。[建物與匯出](map-building-export-refactor.md) · [地圖重試及場景](gis-project-open-retry.md) |
| 地圖預覽與資源請求 | 新的地圖選取可取消預覽；Overpass 有逾時及備援，過期結果會被忽略。資源目錄與版面工作以目前專案或登入狀態為準。以回歸案例核對錯誤、切換及重試。[地圖重試](gis-project-open-retry.md) · [資源匯入相容性](resource-compatibility-refactor.md) |
| 熱圖呈現與圖表重繪 | 熱圖按結果、協定、引擎、切面與模式等選取條件使用影像快取。單一 Plotly 容器依序繪製、略過過期要求，影像、色標及游標同步提交；側欄圖表更新合併到繪圖幀。下表量測首次從 SINR 切換到 RSRP。[熱圖與 PDF](result-heatmap-report-refactor.md) · [最新結果渲染](../../src/app/features/planner/result/latest-result-render.ts) · [側欄圖表](../../src/app/features/planner/result/result-sidebar-charts.ts) |
| 固定任務快照 | 一次擷取場域、建物量測及資源預設值，儲存副本與模擬沿用同一份資料；進行中編輯會留給下一次提交。量測包含快照擷取及儲存資料組裝。[任務工作流](gis-task-workflow.md) |
| 避免重複儲存及過期作業 | GIS 自動儲存採 5 分鐘節拍，略過無變更、載入、拖曳或切換中狀態，與手動工作流互斥；取消或離頁中止請求。專案開啟和結果讀取持有當次作業識別，避免晚到回應覆蓋新狀態。Node 回歸涵蓋這些分支。[自動儲存](../../src/app/features/planner/project/gis-project-autosave.ts) · [專案開啟與重試](gis-project-open-retry.md) · [任務工作流](gis-task-workflow.md) |

### 大型場景實測

使用現版 Angular 開發建置和本機 Chrome SwiftShader。固定樣本含 216 棟六點輪廓建物、48 個方塊及 64 × 64 的 SINR、RSRP 熱圖。進出場景三次，每次暖機後取 48 個 Babylon 幀間隔與 25 次拖曳提交。P95 在各次進入時各自計算；快照和熱圖切換每次各量一次。熱圖切換計到新圖出現後的下一幀。

| 量測（ms） | 第 1 次 | 第 2 次 | 第 3 次 | 中位數 |
| --- | ---: | ---: | ---: | ---: |
| 場景幀間隔 P95 | 20.5 | 23.7 | 23.0 | **23.0** |
| 拖曳提交 P95 | 0.3 | 0.2 | 0.1 | **0.2** |
| 快照擷取及儲存資料組裝 | 27.7 | 22.8 | 18.8 | **22.8** |
| SINR → RSRP 並完成下一幀 | 220.8 | 176.7 | 132.9 | **176.7** |

每次量到 1 個場景、266 個 mesh、266 個幾何、267 個材質、4 個紋理、6 個有效場景指標觀察器。三次離頁後六項計數都歸零，`scene.isDisposed` 皆為 `true`。以上為軟體渲染、固定輸入下的前端樣本；實際 GPU、真實地圖規模及後端運算延遲尚未量測。

歷史交接另記錄第 14 → 16 批同次比較的中位數。幀間隔 P95 為 20.2 → 20.4 ms、拖曳提交 P95 為 0.2 → 0.3 ms、快照為 21.0 → 15.7 ms（−25.2%）、熱圖切換為 110.1 → 119.8 ms。本次也嘗試以現有腳本重跑第 14 批留存建置，但舊版編輯器缺少腳本預期的座標存取介面，於放置樣本方塊前停止。因此現版與歷史數字僅供跨次對照。[GIS 整體驗收](gis-final-verification.md)

## 相關架構與品質改善

下列交接涵蓋維護性、相容性及正確性改善，效能證據以原紀錄或上表為準。

| 範圍 | 已記錄的改善 |
| --- | --- |
| GIS 第 1～17 批 | 觀測區與自訂分區配對、場域身分及座標統一、任務 ID 與輪詢取消、地圖重試、熱圖與 PDF、OSM 建物與 GLB 匯出、資源相容、場景生命週期、歷史還原及固定快照。[批次與驗收](target-architecture.md) |
| 第 18～28 批 | 共用編輯事件、熱圖切換、場域還原與單次寫入、頁面／側欄整理、型別與品質檢查、場景生命週期、物件同步、專案開啟與快照、結果呈現及舊分支清理。[18～23 批](architecture-batches-18-23.md) · [24～28 批](architecture-batches-24-28.md) |
| 第 29～37 批 | 分離障礙物、設備、分區、選取及放置規則，集中專案工作、結果、圖表、匯出及報表入口。[29～37 批](architecture-batches-29-37.md) |
| 第 38～54 批 | 修正 GLB 儲存假成功、GIS 重複確認、部署替換順序、GLB 達標判定、拖曳及晚到操作；集中專案接線、網路切換、型別、請求、地圖、共用面板和 GLB 場景實作，清理無用途程式。[38～46 批](architecture-batches-38-46.md) · [47～54 批](architecture-batches-47-54.md) |
| 第 55～68 批 | GLB 障礙物相關回歸保存在第 55～58 批本機測試紀錄；第 59～68 批交接涵蓋既有／候選基地台及 RIS、分區、觀測區、選取拖曳、放置、專案設定、預覽及圖表。[59～68 批](architecture-batches-59-68.md) |
| 重構 v2 其餘交接 | 規劃目標、GIS PDF 使用相同結果來源；結果模組集中、任務預設值分離，移除舊 OSM 頁面並沿用未知路徑規則。[重構 v2 驗收](refactor-v2-verification.md) |

現版 Node 回歸 **77 項通過、0 項失敗**。以本次開發建置重跑兩組 Chrome 回歸並通過：

- 熱圖與報表涵蓋 5G、Wi-Fi、雙協定的結果呈現、圖表、過期 PNG、截圖資源釋放及實際 PDF 下載。[熱圖與報表測試](../../scripts/verify-result-heatmap-report-browser.cjs)
- 資源相容涵蓋登入與舊路由、GIS／GLB 頂欄、天線與 RIS 的舊檔案及新版範本、檔案上傳，以及 Leaflet 地圖與 Babylon 畫布。[資源相容測試](../../scripts/verify-resource-compatibility-browser.cjs)

既有交接把 OnPush 與範本運算成本列為待評估項目，路由延遲則已在目前版本實作。[品質檢查](../../scripts/check-quality.cjs) · [當時的待評估項目](architecture-batches-18-23.md)

## 重跑方式

在專案根目錄使用 PowerShell 執行。以獨立輸出目錄建置，方便和留存產物比對。

```powershell
node node_modules/@angular/cli/bin/ng.js build --configuration production --stats-json --progress=false --output-path dist/optimization-report-production
node node_modules/@angular/cli/bin/ng.js build --configuration development --output-path dist/optimization-report-local
node scripts/check-quality.cjs test

$env:CHROME_EXECUTABLE = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
node scripts/measure-gis-scene-browser.cjs dist/optimization-report-local
node .angular/optimization-report-probe.cjs .angular/loading-batch4-20261202-171307-647
node .angular/optimization-report-probe.cjs dist/optimization-report-production

node -e 'const fs=require("node:fs"),z=require("node:zlib"); const dir=process.argv[1]; for(const n of fs.readdirSync(dir).filter(n=>/^(main|runtime|styles)\..*\.(js|css)$/.test(n))){const b=fs.readFileSync(dir+"/"+n);console.log(n,b.length,z.gzipSync(b).length)}' dist/optimization-report-production
```

初始大小表對應的 12/02 留存資料夾按列為 `.angular/loading-baseline-20261202-165122-634`、`.angular/loading-batch1-20261202-165702-380`、`.angular/loading-batch2-20261202-170540-812`、`.angular/loading-batch3-20261202-170812-607` 和 `.angular/loading-batch4-20261202-171307-647`。本次正式版建置的雜湊為 `e3e836b99d330204`，開發版為 `1fece0ff8cfb0478`。路由量測的本機輔助腳本與逐次原始資料位於 `.angular/optimization-report-probe.cjs` 及 `.angular/optimization-report-browser.log`。
