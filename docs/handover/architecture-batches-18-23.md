# 3D Planner 第 18～23 批架構驗收

## 第 18 批｜共用編輯事件與驗收基準

GIS、GLB 與兩個編輯面板都直接從 `features/planner/editing/editor-events.ts` 匯入規劃模式及場域卡片事件型別。型別檢查第一次執行時辨識出頁面的重複宣告，集中後通過。

同一個 Chrome 測試在修改前與修改後的開發建置均通過。GIS 與 GLB 各完成規劃模式切換、取消與確認，再從場域卡片選取正確的 mesh。跨頁測試另外驗證場域、結果及座標原點按專案隔離。

| 檢查 | 指令與結果 |
| --- | --- |
| TypeScript | `node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit` 通過 |
| Angular | `node node_modules/@angular/cli/bin/ng.js build --configuration development --delete-output-path=false --progress=false` 通過，建置雜湊 `81d192ebf8445a88` |
| 共用型別及場景物件 | `node --test scripts/verify-planner-editor-events.cjs scripts/verify-scene-identity.cjs` 通過 6 項 |
| GIS／GLB | `node scripts/verify-scene-identity-browser.cjs` 通過重構前與重構後的基準 |
| 嚴格 TypeScript | `node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit --strict --pretty false` 前後皆為 61 項診斷 |
| 嚴格 Angular 範本 | 用繼承 `tsconfig.app.json` 的暫存設定，指定 `noEmit` 與 `angularCompilerOptions.strictTemplates: true` 執行 `ngc`。基準為 33 項診斷 |

嚴格檢查基準使用工作區已安裝的 TypeScript 5.3.3 與 Angular 編譯器。GIS／GLB 路由由 `app-routing.module.ts` 直接指定元件。編輯頁使用預設變更偵測，範本中有結果值和游標格式化的方法呼叫。OnPush、路由延遲載入與範本效能保留為後續評估項目。

## 第 19 批｜熱圖切換

`ResultHeatmapData` 按明確的協定、引擎、切面、指標及覆蓋門檻選擇資料，並產生影格快取鍵。`LatestResultRender` 負責序列化繪製、快取命中、還原與過期影格檢查。EditScene 提供目前場景和結果身份，將選取後的通用影格接到既有 Babylon 呈現。

`node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit` 與 Angular 開發建置通過。`node --test scripts/verify-result-heatmap-report.cjs` 通過 5 項，包含不建立 Angular 或 Babylon 的選取、快取及過期測試。`node scripts/verify-result-heatmap-report-browser.cjs` 在前後建置均通過三種協定、Path Loss／Ray Tracing、兩個切面、缺資料、延遲 PNG、結果替換及 PDF 下載。畫面、色條和實際游標取樣都對應最後一次選擇。TypeScript strict 診斷由 61 降至 55 項。

## 第 20 批｜歷史專案與場景還原

`gis-project-history` 集中歷史協定、範圍、尺寸、切面及設備清單的解讀。歷史清單和 GIS 回退保留各自原有的名稱、頻段、空切面與缺範圍處理。`gis-history-scene` 負責還原順序、候選位置去重、區域與場域列配對及實體重建。重試與取消仍由單次專案開啟管理。

TypeScript 與 Angular 開發建置通過，建置雜湊為 `a0f417d9fb23420f`。`node --test scripts/verify-map-building-export.cjs scripts/verify-scene-identity.cjs` 通過 14 項，核對三種協定、舊資料預設、缺欄位及中止後到達的模型。`node scripts/verify-map-building-export-browser.cjs` 和 `node scripts/verify-scene-identity-browser.cjs` 前後均通過歷史 ID、bbox、建物輪廓與底高、失敗重試及 GIS／GLB 隔離。TypeScript strict 診斷降至 53 項。

## 第 21 批｜場域更新、選取與場景資源

`GisSceneSelection` 持有點選、命中優先順序、光圈、高亮及顯示觀察器。刪除時釋放目標選取，重建場景階段與離頁時清理模組資源。場景轉換流程將 Babylon 位置投影成場域異動，`FieldDomainStoreService` 集中處理 RIS 座標配對與其他設備的更新。

TypeScript 與 Angular 開發建置通過，建置雜湊 `6de37f1b901ab3fa`。`node --test scripts/verify-scene-identity.cjs scripts/verify-gis-regional-division.cjs` 通過 9 項。`node scripts/verify-map-building-export-browser.cjs` 與 `node scripts/verify-scene-identity-browser.cjs` 前後均通過拖曳、Alt 垂直拖曳、操作軸、取消、複製、刪除、重試及 GIS／GLB 隔離。TypeScript strict 診斷降至 45 項。

## 第 22 批｜頁面精簡與右側欄資料整理

結果模組負責右側欄路損目錄查詢與歷史 ID 對照、物件卡片以及場域和終端圖表資料。畫面與 PDF 共用卡片和統計轉換。切換面板或結果時可取消待繪製圖表及舊目錄請求。熱圖呈現模組持有平面、材質及紋理，報表輸出模組持有本頁匯出的取消狀態。EditScene 串接模式切換和各模組的清理入口。

| 檢查 | 指令與結果 |
| --- | --- |
| 型別與建置 | `node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit` 及 Angular 開發建置通過，建置雜湊 `6281f88544608b76` |
| 模組回歸 | `node --test scripts/verify-result-sidebar.cjs scripts/verify-result-heatmap-report.cjs scripts/verify-gis-task-workflow.cjs` 通過 16 項，包含卡片識別、舊版與多切面統計、目錄失敗及取消 |
| Chrome 結果和報表 | `node scripts/verify-result-heatmap-report-browser.cjs` 通過三種協定的卡片和圖表、影格替換、返回編輯清理、離屏讀取取消及實際 PDF 下載 |
| Chrome 儲存與模擬 | `node scripts/verify-gis-task-workflow-browser.cjs` 通過三種協定請求比對、快照、任務 ID、失敗重試及跨頁晚到回應 |
| 嚴格型別診斷 | TypeScript strict 從 45 項降至 42 項，剩餘診斷及 Angular 嚴格範本交由第 23 批收尾 |

## 第 23 批｜型別安全與總驗收

專案設定已啟用 TypeScript `strict` 與 Angular `strictTemplates`。規劃目標表單使用各欄位的 `FormControl` 型別，GIS 和 GLB 範本改從對應的輸入元件讀值。兩條路由與場域面板共用 `FieldSettings`。GLB 未設定 GPS 原點時使用空經緯度及零高度。天線場型圖由現有的天線管理視窗開啟。

熱圖選值與快取由結果模組處理。`gis-backend-heatmap-frame` 產生同一份影格的 PNG、游標範圍及最強點座標，配合結果工作佇列拒絕過期輸出。右側欄的基地台、RIS 與終端資料可直接測試歷史欄位回退、型錄資料和顯示值。場景模組也接手程序生成的 RIS 模型。

### 可重跑的檢查

使用 Node.js 22.13 以上的 22.x 或 Node.js 24。執行 `npm ci` 後，可用 `npx playwright install chromium` 安裝測試瀏覽器。也可設定 `CHROME_EXECUTABLE` 指向已安裝的 Chrome。`npm run check` 依序執行型別與範本、Lint、格式、Angular 開發建置、Node 回歸及所有本機瀏覽器驗證。`npm run typecheck`、`npm run lint`、`npm run format:check`、`npm test` 及 `npm run test:browser` 可分開執行。瀏覽器檢查使用已建好的開發版本和本機測試回應。

ESLint 檢查 `src` 的 TypeScript 和 `scripts` 的回歸程式。Prettier 檢查 `features/planner`、新增的品質檢查與右側欄測試、專案及編譯設定。既有大頁面的全面格式化保留為後續整理項目。OnPush、路由延遲載入和範本效能維持第 18 批的觀察紀錄。

### 職責與相依方向

| 修改情境 | 規則歸屬 | 可獨立執行的回歸 |
| --- | --- | --- |
| 熱圖的協定、指標、切面、影格或快取 | `ResultHeatmapData`、`LatestResultRender`、`gis-backend-heatmap-frame`、`GisHeatmapPresentation` | `scripts/verify-result-heatmap-report.cjs` |
| 歷史欄位解讀、資料還原順序或晚到模型 | `gis-project-history`、`GisProjectOpen`、`gis-history-scene` | `scripts/verify-map-building-export.cjs` |
| 場域位置配對、物件命中、拖曳提交與資源 | `FieldDomainStoreService`、`gis-scene-field-transform`、`GisSceneSelection` 及既有場景手勢模組 | `scripts/verify-scene-identity.cjs`、`scripts/verify-gis-regional-division.cjs` |

上述入口由 EditScene 傳入目前專案、畫面事件及場景資源。規劃功能目錄未發現反向匯入 GIS 或 GLB 頁面。EditScene 仍持有部分 Babylon 場景啟動、建物幾何與舊模擬分支。

### 總驗收結果

在獨立副本以 `npm ci --ignore-scripts --no-audit --no-fund` 按鎖定檔乾淨安裝。應用程式原始碼、範本、樣式與腳本共 320 個檔案與工作區逐一比對。驗證使用已安裝的 Chrome，完整 `npm run check` 退出碼為 0。

| 檢查 | 結果 |
| --- | --- |
| TypeScript 與 Angular 範本 | 兩項嚴格檢查通過。TypeScript 診斷由第 18 批的 61 項歸零 |
| Lint 與格式 | ESLint 和 Prettier 通過 |
| Angular 開發建置 | 通過，最終建置雜湊 `ba1c2260fa9c5d8a`。依賴最佳化的 CommonJS 警告仍存在 |
| Node 回歸 | 通過 47 項，零失敗、零略過 |
| 本機 Chrome 回歸 | 後端驗收腳本、儲存與模擬、地圖與 GLB 匯出、資源相容、熱圖與 PDF、場景識別共六組通過 |
| 失敗阻擋 | 在驗證副本新增 lint 測試檔。`npm run check` 以退出碼 1 在建置前停止。移除測試檔後完整重跑通過。此工作區沒有可執行的遠端 CI |

結果模式沿用編輯模式才顯示最強點診斷標記的規則。影格最強點座標、游標範圍及過期 PNG 由模組測試核對，瀏覽器檢查快取還原、色條、游標和返回編輯的清理。三種協定的儲存及模擬請求格式已和既有樣本比對，PDF 測試也驗證檔案下載與取消後的資源釋放。
