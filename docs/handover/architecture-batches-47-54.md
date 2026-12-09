# 3D Planner 重構 v2 第 47～54 批驗收

延續[第 38～46 批驗收](architecture-batches-38-46.md)。瀏覽器回歸使用本機測試後端。

## 第 47 批｜GIS 重複儲存結果

以建置 `4834c128bf031d75` 執行 `node scripts/verify-gis-task-workflow-browser.cjs --store-result-confirmation`，快速觸發「儲存結果」兩次，重現兩個確認框。修正後 `GisTaskWorkflow` 在開啟確認框前鎖定結果儲存，直到取消或請求結束。成功及失敗訊息只在原場景、專案和結果仍有效時顯示。

建置 `ec3d7be9cbab853c` 通過 `node scripts/check-quality.cjs` 的 `typecheck`、`lint`、`format:check`、`build`、`test`（65 項），以及 `node scripts/verify-gis-task-workflow-browser.cjs`。快速觸發只開一個確認框，取消零次請求，確認一次 `/api/storeResult`，失敗後可重試。離頁後確認框關閉，晚到回應無法變更新專案。第 39 批專案儲存防重複回歸通過。

## 第 48 批｜GLB 預覽

以 `node scripts/verify-map-building-export-browser.cjs --glb-preview` 重現離頁後舊預覽仍發布一次，以及 1 個終端全數覆蓋卻顯示 94.5%。`features/planner/glb/glb-preview.ts` 管理可取消的預覽工作並用覆蓋數與總數產生結果。`glbmap.component.ts` 核對當前檔案與場景，並在重試、換模型或離頁時取消舊預覽。Banner 以獨立欄位呈現「GLB 預覽結果・示意資料」。

建置 `3eb21b92b338291e` 通過 `node scripts/check-quality.cjs` 的 `typecheck`、`lint`、`format:check`、`build`、`test`（65 項），以及完整的 `node scripts/verify-map-building-export-browser.cjs`。Chrome 核對 0 個終端為 0%、1／1 為 100%、19／20 為 95%，場域示意值 94.5% 對 95% 仍未達標。重試只發布一次，換模型及快速離頁後舊工作發布零次。四個 GLB 儲存入口均顯示提示且發送零次儲存請求，匯出再匯入與匯出失敗後資源還原通過。

## 第 49 批｜GIS 編輯場景生命週期

先以建置 `3eb21b92b338291e` 執行 `node scripts/verify-map-building-export-browser.cjs`，固定新建、歷史開啟、圖形與相機重試、快速離頁再開啟的每幀行為。`features/planner/scene/gis-scene-runtime.ts` 接手模型縮放、射線與標籤更新、場域投影連接、場景重置與關閉順序。`EditScene.component.ts` 提供畫布掛載、指標事件、專案取消和介面生命週期。

建置 `d441e421b93b49d7` 通過 `node scripts/check-quality.cjs` 的 `typecheck`、`lint`、`format:check`、`build`、`test`（65 項）。`node scripts/verify-map-building-export-browser.cjs`、`node scripts/verify-scene-identity-browser.cjs`、`node scripts/verify-result-heatmap-report-browser.cjs` 均通過。每個有效場景只有一個渲染迴圈，每幀三項更新各一次。離頁後原場景渲染、指標與相機事件停止，手動重播舊渲染回呼也執行零次。選取、拖曳、相機、標籤、射線及報表資源清理回歸通過。

總驗收時再以 `node scripts/verify-map-building-export-browser.cjs --gis-camera-lifecycle` 重現縮圖晚到會更新舊頁面。`EditScene` 現在以頁面終止訊號保護縮圖呈現，案例納入完整瀏覽器回歸。

## 第 50 批｜GIS 網路與規劃模式切換

先以建置 `d441e421b93b49d7` 執行 `node scripts/verify-gis-task-workflow-browser.cjs --network-placement`。`features/planner/project/gis-project-settings.ts` 管理擬議設定、設備相容性、提交與還原，只有目前的確認能生效。`features/planner/scene/gis-scene-runtime.ts` 套用設備刪除、放置工具清理及候選標記規則。`EditScene.component.ts` 顯示確認、轉交選擇並更新畫面。

建置 `bdb00049fbcb8038` 通過 `node scripts/check-quality.cjs` 的 `typecheck`、`lint`、`format:check`、`build`、`test`（65 項）及完整的 `node scripts/verify-gis-task-workflow-browser.cjs`。切入 Wi-Fi 或 5G 只移除不相容設備，取消保留原設備及放置狀態，切到雙協定不開確認框。離頁關閉舊確認且保留其設備資料。規劃轉模擬時，取消保留候選標記，確定清除場景標記及放置工具，場域候選列保留。切回規劃後工具重新顯示，先前標記維持既有清除行為。

## 第 51 批｜EditScene 成員及右側欄型別

核對 TypeScript、Angular 範本與瀏覽器測試的動態存取。`EditScene.component.ts` 移除 `analysisData`、`avgData` 及 `bsPerformancePositionText`，並將 `rightSidebarRef` 指定為 `RightSidebarComponent`。保留歷史結果等待及熱圖量測使用的存取器。

建置 `e7343e32efcc3921` 通過 `node scripts/check-quality.cjs` 的 `typecheck`、`lint`、`format:check`、`build`、`test`（65 項）。`node scripts/verify-result-heatmap-report-browser.cjs` 通過三種協定的右側欄資料卡、圖表與報表快照比對。實際下載 1,610,910 位元組的 PDF，並通過報表下載期間切換控制項與離屏資源清理的案例。

## 第 52 批｜請求建構器、地圖選取與熱圖診斷清理

核對實際 `build()` 呼叫、範本、地圖事件和測試引用。`base-task-payload.builder.ts` 刪除已無入口的基地台及無線規劃建構分支與其專用輔助方法。`obstacle-serializer.builder.ts` 刪除無輸出的診斷運算。`map-picker.component.ts` 刪除未啟用的預覽計時器、舊定位標記及未使用參數。`gis-heatmap-diagnostics.ts` 移除未輸出的矩陣與座標計算，保留缺少資料警告。以 `node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit --noUnusedLocals --noUnusedParameters` 比對四個目標檔案，未使用診斷從 32 項降到零。

建置 `fa586b0735b53702` 通過 `node scripts/check-quality.cjs` 的 `typecheck`、`lint`、`format:check`、`build`、`test`（65 項）。`node scripts/verify-gis-task-workflow-browser.cjs` 通過 5G、Wi-Fi、雙協定的儲存與模擬 HTTP 請求基準比對及延遲快照驗證。`node scripts/verify-map-building-export-browser.cjs` 及 `node scripts/verify-result-heatmap-report-browser.cjs` 通過地圖預覽、歷史還原、熱圖、射線及報表回歸。

## 第 53 批｜GIS 與 GLB 共用面板

任務面板、場域面板及右側欄搬到 `src/app/features/planner/panels/`。兩頁沿用原選擇器及事件。GIS 障礙物異動由 `GisObstacleScene` 提供，GLB 場域面板沿用一般場域寫入。三個共用面板的匯入由 `scripts/verify-planner-editor-events.cjs` 驗證，不依賴頁面類別。

建置 `8416c544e40d1756` 通過 `node scripts/check-quality.cjs` 的 `typecheck`、`lint`、`format:check`、`build`、`test`（65 項）。重建 Angular 本機快取後驗證遷移。`node scripts/verify-scene-identity-browser.cjs` 通過兩頁規劃模式與場域卡片事件、GIS 障礙物同步、GLB 物件編輯和跨頁場域及結果隔離。`node scripts/verify-map-building-export-browser.cjs --glb-save` 及 `node scripts/verify-result-heatmap-report-browser.cjs` 通過兩頁右側欄及 GIS PDF 回歸。

## 第 54 批｜GLB 場景實作

以 `node scripts/verify-map-building-export-browser.cjs --glb-scene-retry` 在建置 `8416c544e40d1756` 重現無效檔案載入失敗後，高亮圖層仍屬於舊場景。`features/planner/glb/glb-scene-runtime.ts` 接手渲染迴圈、場景與相機、模型載入分類、匯入網址、選取資源、地面選取與釋放順序。GLB 頁面提供上傳、畫布與載入狀態，並把分類後的可移動家具接入既有編輯流程。

建置 `7b7dde821224e037` 通過 `node scripts/check-quality.cjs` 的 `typecheck`、`lint`、`format:check`、`build`、`test`（65 項）。`node scripts/verify-map-building-export-browser.cjs --glb-scene-retry`、完整的 `node scripts/verify-map-building-export-browser.cjs` 及 `node scripts/verify-scene-identity-browser.cjs` 均通過。匯入與重試各保有一組渲染，高亮、可選取性、頂點、索引及世界邊界一致。晚到的舊載入沒有新增場域資料或替換現有模型，離頁後渲染及 Alt 監聽解除。GLB 物件編輯、匯出再匯入和第 48 批預覽皆通過。

## EditScene 職責核對

`EditScene.component.ts` 目前 2,151 行，含 75 個公開方法及 51 個公開存取器。逐項核對公開入口、Angular 範本及主要私有呼叫，頁面持有面板與選單狀態、對話框目標、畫布參照、載入進度、工具和結果頁的顯示狀態。各入口把實作交給下列模組。

| 入口 | EditScene 職責 | 實作歸屬與驗證 |
| --- | --- | --- |
| 新建、歷史開啟、重試與離頁 | 提供畫布、路由和載入狀態，呼叫掛載、重置、關閉 | `GisProjectOpen` 管理開啟與歷史交接，`GisSceneRuntime` 管理 Babylon、每幀更新與資源。Node 直接測場景生命週期，Chrome 核對新建、歷史、重試和快速離頁。 |
| 物件與場域表單、網路及規劃切換 | 接收選取和面板事件，顯示確認與結果 | `FieldDomainStoreService`、`GisSceneEditing`、`GisSceneSelection`、`GisObstacleScene`、`GisProjectSettings` 與 `GisSceneRuntime` 管理身分、幾何、互動、設備相容性與切換。Node 核對確認與還原，Chrome 比對場景與清單。 |
| 儲存、模擬、歷史結果 | 接收操作，顯示進度、確認與錯誤，交接結果與畫面 | `GisProjectTasks` 擷取固定快照並組裝資料，`GisTaskWorkflow` 管理 HTTP、識別、互斥、輪詢和取消。Node 獨立驗證快照與任務流程，Chrome 擷取儲存及模擬請求並核對時序。 |
| 熱圖、射線、右側欄及 PDF | 接收結果控制事件，提供顯示選項、對話框與報表進度 | `GisResultView`、`GisResultScene`、熱圖與射線模組、共用右側欄、報表與攝影模組持有對應資料和資源。Node 驗證結果啟用及影像佇列，Chrome 驗證切換、清理及 PDF 下載。 |

## 總驗收

最終建置 `2f52a5abf0dc585c` 的 `npm run check` 結束碼為 `0`，包含 TypeScript、Angular 嚴格範本、Lint、格式、開發建置、65 項 Node 測試及 6 組 Chrome 回歸。新增的晚到縮圖案例確認離頁後舊頁面更新零次。第 47～54 批各項職責與驗收均已核對。

另外重跑 `node scripts/verify-gis-task-workflow-browser.cjs --store-result-confirmation` 及 `node scripts/verify-map-building-export-browser.cjs --glb-preview`，結束碼均為 `0`。GIS 連按只開一個確認框，取消零次請求，確認後只送一次 `/api/storeResult`。GLB 重試發布一次，換模型與快速離頁後舊預覽發布零次。
