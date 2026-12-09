# 3D Planner 第 24～28 批架構驗收

基準與模組沿用[第 18～23 批驗收紀錄](architecture-batches-18-23.md)。本輪在本機 Chrome 使用測試後端驗證場景和請求行為。

## 第 24 批｜場景生命週期

`GisSceneRuntime` 持有 Babylon 引擎、場景、基礎相機與燈光、渲染迴圈、尺寸監聽、排定的畫面工作及場景觀察器。編輯階段沿用 `GisEditCamera` 和 `GisStageModels`，並由場景模組重設操作軸及攝影機。EditScene 提供畫布、面板所需的事件回呼並協調掛載、重試和離頁。

重構前的開發建置 `b30f697088689b68` 通過相機、手勢、重試與離頁基準，包含每個畫布只啟動一個渲染迴圈。新增 WebGL 啟動失敗測試在舊建置重現重試按鈕未出現。新建置回復圖形環境後可從畫面重試，並在同一場景調整畫布尺寸。

| 檢查 | 指令與結果 |
| --- | --- |
| TypeScript 與 Angular 範本 | `node scripts/check-quality.cjs typecheck` 通過 |
| Lint、格式 | `node scripts/check-quality.cjs lint`、`node scripts/check-quality.cjs format:check` 通過 |
| Angular 開發建置 | `node scripts/check-quality.cjs build` 通過，建置雜湊 `a91208c089327145` |
| 模組回歸 | `node --test scripts/verify-map-building-export.cjs scripts/verify-scene-identity.cjs` 由基準 16 項增為 17 項，全數通過 |
| Chrome 場景與地圖 | `node scripts/verify-map-building-export-browser.cjs` 通過圖形初始化失敗重試、尺寸變更、相機輸入只處理一次、快速離頁再進入、舊場景及渲染迴圈釋放，以及 GIS／GLB 匯出 |
| Chrome 物件識別 | `node scripts/verify-scene-identity-browser.cjs` 通過 GIS／GLB 選取、物件編輯及跨專案隔離 |
| Chrome 結果與 PDF | `node scripts/verify-result-heatmap-report-browser.cjs` 通過三種協定的結果切換、熱圖清理、報表取消及 PDF 下載 |

## 第 25 批｜物件操作與場域同步

`GisSceneEditing` 透過 `GisSceneObjects` 解析命中的子節點、登錄主節點並協調複製、刪除與拖曳提交。場域 store 管理物件 ID、欄位資料及 RIS、分區、子場域的配對更新。`GisFieldSceneSync` 持有場域訂閱，阻擋同一次場景提交的同步回寫，並在刪除後清理對應節點。`GisObstacleScene` 處理基本障礙物、景觀與 OSM 多邊形的雙向投影，管理輪廓、底高、尺寸和幾何更新。`GisSceneEditing` 建立終端、景觀、基本障礙物與分區。`GisRadioScenePlacement` 建立基地台、Wi-Fi AP、RIS 和候選標記。EditScene 接收放置及編輯事件，提供樣板和資源目錄並更新選取、標籤與面板。

先以新鮮場域和歷史場域確認凹多邊形建物複製的輪廓、底高和 ID，再將複製、同步、提交及放置逐一切換到場景模組。新增取消拖曳案例在拆分前建置 `3b36a937be09d79c` 通過。拆分後的無頁面測試核對場域高度更新、實際 mesh 輪廓、拖曳提交一次、重複提交零次與相鄰物件隔離。

| 檢查 | 指令與結果 |
| --- | --- |
| TypeScript 與 Angular 範本 | `node scripts/check-quality.cjs typecheck` 通過 |
| Lint、格式 | `node scripts/check-quality.cjs lint`、`node scripts/check-quality.cjs format:check` 通過 |
| Angular 開發建置 | `node scripts/check-quality.cjs build` 通過，建置雜湊 `1eeb869650ad29d8` |
| Node 回歸 | `node scripts/check-quality.cjs test`，52 項通過 |
| Chrome 場景與建物 | `node scripts/verify-map-building-export-browser.cjs` 通過放置只執行一次、晚到的模型載入隔離、OSM 輪廓與底高、拖曳取消還原且零回寫、複製刪除、匯出及歷史還原 |
| Chrome 物件及配對 | `node scripts/verify-scene-identity-browser.cjs` 通過 GIS 與 GLB 的面板、拖曳、複製與刪除、分區與觀測區配對、歷史新舊專案切換與狀態隔離 |
| Chrome 任務流程 | `node scripts/verify-gis-task-workflow-browser.cjs` 通過 5G、Wi-Fi 與雙協定請求、任務 ID、延遲儲存期間修改場域及晚到回應隔離 |
| Chrome 資源相容 | `node scripts/verify-resource-compatibility-browser.cjs` 通過天線與 RIS 舊資料相容、空目錄及歷史 RIS 識別保留 |

## 第 26 批｜專案開啟、歷史還原與快照

`GisProjectOpen` 保持一次開啟所使用的草稿、任務 ID 與地圖範圍。`restoreGisHistoryScene` 使用 `GisSceneEditing`、`GisRadioScenePlacement` 和 `GisObstacleScene` 建立歷史物件，透過場景登錄與場域 store 保留物件識別和配對。既有 OSM 建物由場景模組登錄，重複登錄沿用原 mesh 與場域列。歷史還原等待舊模型期間若開啟已被取消，停止場景及場域寫入。

`GisSceneTaskMeasurements` 量測輪廓、底高、建物及樓高。`captureGisProjectTaskSnapshot` 補齊缺少的 RIS 型號與配置，從同一次量測擷取固定資料，再由原有任務工作流產生儲存副本與模擬請求。報表也使用相同的障礙物量測與序列化。

延遲儲存回應的案例先在第 25 批建置 `1eeb869650ad29d8` 固定既有行為。場域新增基地台、移動觀測區、修改求解器及 OSM 建物的底高與輪廓後，第一次模擬沿用原副本，第二次模擬才採用修改。兩次均逐欄比對瀏覽器實際送出的 JSON。

| 檢查 | 指令與結果 |
| --- | --- |
| TypeScript 與 Angular 範本 | `node scripts/check-quality.cjs typecheck` 通過 |
| Lint、格式 | `node scripts/check-quality.cjs lint`、`node scripts/check-quality.cjs format:check` 通過 |
| Angular 開發建置 | `node scripts/check-quality.cjs build` 通過，建置雜湊 `34c6c287dd274387` |
| Node 回歸 | `node scripts/check-quality.cjs test`，55 項通過，包含固定快照、歷史物件、取消晚到模型及重複登錄 |
| Chrome 任務流程 | `node scripts/verify-gis-task-workflow-browser.cjs` 通過 5G、Wi-Fi 與雙協定的請求內容與任務 ID、延遲儲存期間的場域和建物修改、跨專案的晚到回應隔離 |
| Chrome 地圖與物件 | `node scripts/verify-map-building-export-browser.cjs`、`node scripts/verify-scene-identity-browser.cjs` 通過歷史重試的原專案與原 bbox、建物輪廓與底高、場域配對及 GIS／GLB 隔離 |
| Chrome 資源和報表 | `node scripts/verify-resource-compatibility-browser.cjs`、`node scripts/verify-result-heatmap-report-browser.cjs` 通過歷史 RIS 識別、結果和 PDF 一致、下載以及取消或配置失敗時的資源清理 |

## 第 27 批｜結果呈現與舊分支

`GisHeatmapPresentation` 管理影格、平面、紋理、色條和最強點標記。`GisHeatmapHover` 管理游標觀察器、網格取樣、物件命中及提示資料。`GisResultRays` 管理射線幾何、材質、相機縮放時的像素寬度和渲染群組。`GisSuggestedInstalls` 管理建議位置、標籤、動畫及原有材質和顯示狀態的恢復。EditScene 協調選項、結果切換及面板；原有 PDF 流程沿用場景排除資訊。

沿 TypeScript 呼叫關係、Angular 範本、瀏覽器腳本及動態名稱核對舊入口。移除無呼叫端的 DynamicTexture 熱圖模擬、訊號線疊圖、示範覆蓋圓與舊游標計時器。現有 Plotly 備援仍可從熱圖入口到達，已納入同一個渲染佇列並檢查是否過期。結果服務的 MVP 資料仍由結果啟用流程寫入。

先在第 26 批建置 `34c6c287dd274387` 加入真實射線幾何樣本。新建置同時核對色條及提示內容、滑鼠離開隱藏提示、射線切換與離頁清理。游標瀏覽器測試使用 Babylon 的公開拾取與指標觀察器，支援精確的網格角落取樣。

| 檢查 | 指令與結果 |
| --- | --- |
| TypeScript 與 Angular 範本 | `node scripts/check-quality.cjs typecheck` 通過 |
| Lint、格式 | `node scripts/check-quality.cjs lint`、`node scripts/check-quality.cjs format:check` 通過 |
| Angular 開發建置 | `node scripts/check-quality.cjs build` 通過，建置雜湊 `c7c46cdc4c715256` |
| Node 回歸 | `node scripts/check-quality.cjs test`，56 項通過，包含射線替換、材質釋放及渲染群組設定恢復 |
| Chrome 結果與 PDF | `node scripts/verify-result-heatmap-report-browser.cjs` 通過三種協定的結果、游標和色條、快速切換及過期影格、射線和觀察器清理，以及 PDF 下載、取消和配置失敗 |
| Chrome 場域與任務 | `node scripts/verify-scene-identity-browser.cjs`、`node scripts/verify-gis-task-workflow-browser.cjs` 通過 GIS／GLB 隔離、場域配對、三種協定請求及固定快照 |

## 第 28 批｜EditScene 職責總驗收

EditScene 接收 Angular 面板與場景事件，協調路由和模式，維護選取、對話框及顯示控制，並呈現進度及錯誤。地圖 mesh 初始化、手動屬性與操作軸、熱圖光柵及開發用場景標記都由場景模組處理。

| 實際入口 | 職責歸屬 | 驗收證據 |
| --- | --- | --- |
| 場域面板選取 → 複製選單 | `GisSceneEditing` 解析目標，透過 `GisSceneObjects` 複製 mesh 並登錄。場域 store 建立獨立 ID，保留輪廓及底高。 | Chrome 從實際面板事件與選單入口複製凹多邊形，核對新增一次、獨立 ID、鄰件不變及刪除清理。Node 透過模組入口從子節點複製並核對登錄。 |
| 開啟歷史 GIS → 載入地圖 → 失敗重試 | `GisProjectOpen` 管理一次開啟、重試及遲到資源。`GisProjectSettings` 持有專案設定、地圖尺寸和 GPS 原點。`prepareGisCommittedMap` 初始化地圖 mesh，`restoreGisHistoryScene` 透過場景和場域模組重建。 | Chrome 核對原專案 ID、精確 bbox、原有建物輪廓與底高。Node 讓舊模型晚到並核對零變更，再以獨立場景驗證歷史 ID、物件實體與登錄。 |
| 儲存／開始模擬 → 儲存副本 → 提交 | `captureGisProjectTaskSnapshot` 擷取固定資料，`GisSceneTaskMeasurements` 提供普通量測資料，`prepareProjectTaskPayloads` 組裝端點內容，`GisTaskWorkflow` 管理任務 ID、提交、輪詢與取消。 | Chrome 逐項比對三種協定的實際 HTTP 請求。等待儲存副本時修改基地台、觀測區、求解器和建物，本次模擬比對原版本，下一次比對新版本。 |
| 選結果、協定、指標或切面 → 熱圖 | `GisResultView` 持有當前結果、任務及選取規則。`GisHeatmapPresentation` 準備與套用影格，`GisHeatmapHover` 取樣實際顯示的網格，`GisResultRays` 和 `GisSuggestedInstalls` 管理場景標示。`LatestResultRender` 管理排程與晚到影格。`readLocalGisHeatmap` 提供既有本機備援。 | Chrome 驗證快切、舊 PNG 被捨棄、色條與游標同一影格、切回編輯與離頁清理。PDF 驗證成功下載、失敗與取消。Node 用 Babylon 場景獨立核對備援取樣及射線清理。 |

複製回歸先在第 27 批建置 `c7c46cdc4c715256` 透過面板選取與選單事件通過。結果延遲案例改在熱圖模組公開的 PNG 匯出介面設置延遲。操作軸的取消測試透過 Babylon 相機公開的控制方法計數，並保留原有的三次解除與三次恢復驗收值。

參數面板的欄位寫入由 `GisSceneEditing` 與 `GisObstacleScene` 處理，和拖曳共用場域 store 的 `updateGisRadioPose`。先在 `ce508faf5b591af3` 固定既有 RIS 的位置別名、旋轉、單次寫入及重複值零寫入，再用 `9e15105b58fbc369` 驗證。確認只是結束即時編輯。取消還原 mesh，場域資料保留已即時寫入的值，維持原有行為。

`GisProjectSettings` 管理歷史預設、網路設定確認及還原，也維護手動 GPS 原點。建置 `03b74352fe5d4666` 通過三種協定請求比對、延遲儲存、歷史與新專案切換以及 GIS／GLB 隔離。`GisResultView` 把備援與後端影格共用的選項、色階及結果啟用移出頁面。建置 `8c36246918dea0fa` 通過三種協定的結果與 PDF 回歸，瀏覽器使用畫面公開的模式欄位查核選取。

場景模組持有基地台標籤的投影與可見狀態、物件類別的可見性、指標命中、屬性讀值及報表截圖策略。`prepareGisReportData` 從當次結果、座標原點與量測產生圖層和物件表。瀏覽器透過下載入口攔截送入 `ReportExportService` 的資料，核對報表與畫面矩陣一致；另有實際 PDF 下載及取消回歸。

### 最終驗收

2026 年 12 月 1 日，`npm run check` 結束碼為 `0`，開發建置雜湊為 `74ba3839d6793d1a`。TypeScript 嚴格型別、Angular 嚴格範本、Lint、格式及 60 項 Node 回歸均通過。下列六組本機 Chrome 回歸使用同一份開發建置。HTTP 比對使用本機測試後端。

| 回歸腳本 | 驗證結果 |
| --- | --- |
| `verify-gis-backend-acceptance-browser.cjs` | 通過登入、建立與更新、模擬副本、任務 ID、結果回讀和熱圖的完整流程。 |
| `verify-gis-task-workflow-browser.cjs` | 通過 5G、Wi-Fi 與雙協定請求及 ID 比對、失敗與取消、等待儲存期間的場域和建物隔離。 |
| `verify-map-building-export-browser.cjs` | 通過初始化失敗重試、相機與事件清理、凹多邊形複製保留輪廓和底高、重複操作、歷史還原及 GIS／GLB 匯出。 |
| `verify-resource-compatibility-browser.cjs` | 通過受保護路由、既有天線和 RIS 資源格式、空目錄、匯入及歷史識別。 |
| `verify-result-heatmap-report-browser.cjs` | 通過協定與切面快切、過期影格丟棄、畫面與 PDF 資料一致、報表成功下載、取消及配置失敗後釋放。 |
| `verify-scene-identity-browser.cjs` | 通過面板與場景物件配對、單次寫入、各類複製刪除、GIS／GLB 跨專案隔離及新舊場域座標原點切換。 |

查核 `EditScene` 四條流程及其 TypeScript 呼叫端。頁面提供畫布與面板事件、協調路由和模式，並顯示進度、結果與錯誤。Babylon 場景建立、mesh 掃描與拾取、變換寫入、場景觀察器和實際請求提交皆由各自的模組處理。Planner 模組未直接引用 GIS 或 GLB 頁面。`EditScene.component.ts` 在本次查核為 6,569 行，行數僅供觀察。
