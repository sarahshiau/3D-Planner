# 3D Planner 第 38～46 批驗收

延續[第 29～37 批驗收](architecture-batches-29-37.md)。瀏覽器用本機測試後端觀察實際請求。

## 第 38 批｜GLB 儲存假成功

基準建置 `bc892d3bea8dca5a` 執行 `node scripts/verify-map-building-export-browser.cjs --glb-save`。檔案面板確認後顯示「儲存成功！」，送出零次儲存請求。上方工具列的專案儲存事件有相同結果，可見的「儲存結果」按鈕在確認後沒有後續動作。右側欄的儲存事件沒有提示。

三個入口共用 GLB 頁面的提示「GLB 專案目前尚未支援儲存。」檔案面板與上方工具列透過實際按鈕操作，側欄的儲存事件和上方工具列的既有專案儲存事件透過元件公開入口觸發。GIS 的結果儲存確認移到 GIS 頁面，保有確認後才送出 `storeResult` 的流程。

開發建置 `388f7e91fde2c946` 通過型別、Angular 嚴格範本、Lint、格式及 61 項 Node 測試。瀏覽器的 `verify-gis-task-workflow-browser.cjs` 用實際按鈕驗證三種協定的 GIS 結果確認與請求。`node scripts/verify-map-building-export-browser.cjs` 通過 GLB 的未支援提示及零次寫入，並下載、重新上傳 GIS 與 GLB 的匯出檔，比對頂點、索引與世界範圍。匯出成功與失敗都恢復原場景的幾何、材質與貼圖。

## 第 39 批｜GIS 重複儲存確認框

在建置 `388f7e91fde2c946` 執行 `node scripts/verify-gis-task-workflow-browser.cjs --save-confirmation`。延遲名稱查詢並雙擊檔案面板的儲存按鈕，重現兩次查詢及兩個確認框。

沿用 `GisTaskWorkflow` 的操作鎖，涵蓋名稱查詢、等待對話框和儲存請求。查詢失敗時顯示原因並允許重試。離頁時取消該操作並關閉確認框。確認後仍依原專案 ID 和名稱決定更新或另存。

開發建置 `6e479c3819289fb1` 通過型別、Angular 嚴格範本、Lint、格式及 61 項 Node 測試。完整 `node scripts/verify-gis-task-workflow-browser.cjs` 通過。查詢等待、確認框開啟、更新等待時重複觸發只產生一次查詢、一個確認框、一次更新。取消、查詢失敗、儲存失敗、查詢待回覆時離頁及確認框開啟時離頁，後續皆可正常儲存。保有更新、另存、名稱查重及三種協定的請求內容。

## 第 40 批｜部署順序

`node --test scripts/verify-deploy.cjs` 使用本機 Docker 替身，重現舊指令先停止並移除容器，之後才遇到映像建置失敗。修正後先建置映像，成功才查詢、停止及移除舊容器，再啟動新容器並查詢狀態。首次部署直接啟動。任一步失敗會回傳非零結束碼並指出出錯步驟。

Docker 替身的三組測試通過，涵蓋建置失敗時舊容器維持運作、成功切換、首次部署，以及查詢、停止、移除、啟動與狀態錯誤。`bash -n deploy.sh`、型別、Angular 嚴格範本、Lint 及格式檢查通過。部署驗收皆使用替身。

## 第 41 批｜GLB 預覽達標判定

`node scripts/verify-map-building-export-browser.cjs --glb-preview` 在建置 `6e479c3819289fb1` 透過上傳 GLB 和「開始運算」的實際入口，重現 94.5% 對 95% 卻被判為達標。修正後目標、整體覆蓋率和終端統計共用該次預覽的覆蓋率。達標由覆蓋率與目標門檻直接比較。

新建置 `7c4346bbecc6426b` 通過型別、Angular 嚴格範本、Lint、格式、65 項 Node 測試及 GLB 預覽的 Chrome 回歸。94.5% 對 95% 判為未達標。單元測試涵蓋低於、等於及高於門檻。

## 第 42 批｜無用途程式碼清理

瀏覽器測試先改用共用 API 座標工具及 `GisObstacleScene` 的公開座標入口，通過建置 `7c4346bbecc6426b` 的完整 `test:browser`。移除只供測試呼叫的 EditScene 座標轉接。結果卡片仍透過歷史座標模組識別物件。

查核路由、Angular 範本、工作區的動態引用和測試後，移除舊 `MapSceneComponent`、無呼叫的假儲存服務、第 39 批後只寫入的儲存欄位、未生效的儲存診斷，以及編輯器和面板的未使用符號。仍會更新幾何邊界的 GLB 呼叫保留，清除未讀取的回傳值。修訂地圖與儲存相關文件，歷史稽核保留當時的計數並註明舊元件已移除。

以 `tsc --noEmit --noUnusedLocals --noUnusedParameters` 獨立盤點。兩個編輯頁及 EditScene 的子面板已無未使用符號診斷。其餘診斷位於其他功能與仍有呼叫的熱圖診斷程式，本批保留這些診斷入口及其警告。

新建置 `43f3d0e6aff0421d` 的 `npm run check` 結束碼為 `0`。型別、Angular 嚴格範本、Lint、格式、65 項 Node 測試及六組 Chrome 回歸通過，包含地圖重試、歷史 OSM 輪廓與底高、GIS／GLB 物件隔離及匯出重新匯入。

## 第 43 批｜選取、拖曳與操作軸

以建置 `43f3d0e6aff0421d` 的瀏覽器回歸固定選取、候選標記、拖曳、操作軸及取消行為。`GisSceneSelection` 持有編輯目標、右鍵目標及手勢，重用場景登錄、操作軸與場域同步模組。選取、Alt 重新綁定、結束操作、套用姿態及移除後的清理由場景模組完成。EditScene 管理面板和選單。

建置 `8d7c2595d04ebdae` 通過型別、Angular 嚴格範本、Lint、格式及 65 項 Node 測試。`node scripts/verify-map-building-export-browser.cjs` 與 `node scripts/verify-scene-identity-browser.cjs` 通過，包含子 mesh、同型號 RIS、候選標記、Alt、Escape、取消及離頁後的監聽解除。新增斷言確認刪除作用中的物件時只回寫一次，解除操作軸及編輯目標，鄰近物件維持原狀。

## 第 44 批｜運算資格、結果接手與晚到確認

以建置 `8d7c2595d04ebdae` 執行 `node scripts/verify-gis-task-workflow-browser.cjs --late-actions`，重現離頁後協定切換與刪除對話框仍開啟，以及新運算與歷史結果在熱圖就緒前切換畫面。

`GisTaskWorkflow` 統一判定運算資格和原因。畫面在無基站及其他作業進行中顯示對應提示，射線追蹤缺少終端時保留既有提示流程。`GisResultScene` 確認結果與專案有效後才一起發佈結果及任務。取消、離頁或清理時會丟棄待發佈的結果。協定變更、刪除、儲存結果、規劃模式與返回編輯的確認框隨對應編輯頁或面板結束。

建置 `011ef0d0f179c38e` 通過型別、Angular 嚴格範本、Lint、格式及 65 項 Node 測試。`node scripts/verify-gis-task-workflow-browser.cjs` 通過無基站、缺終端、忙碌提示、取消重試、離頁後的兩種確認及兩種待呈現結果。`node scripts/verify-result-heatmap-report-browser.cjs` 以符合資格的場域驗證三種協定的新舊結果、無後端矩陣時的備援、無可用備援時的清理，以及 PDF。早期無設備的 HTTP 契約案例仍沿用原始預期，真實場景的資格另外驗證。

## 第 45 批｜專案接線、共用型別與命名

以第 44 批的三種協定請求、固定快照與既有地圖開啟回歸為基準。`GisProjectTasks` 組合專案資料、資源目錄、場景量測和序列化器，提供首次儲存、一般儲存、模擬共用的快照入口。專案模組管理命名、座標尺寸和快照預設值。歷史還原所需的設備預設值、場域投影和首次儲存由 `GisProjectOpen` 接線。

結果顯示開關、色階、運算引擎與物件選取使用共用型別。場域顯示篩選統一交由結果場景模組。編輯區掛載、放置事件及專案開啟改用描述實際用途的名稱。開啟失敗的測試從場景 Runtime 的公開掛載方法注入異常。

建置 `3a4c8132879b2d04` 通過型別、Angular 嚴格範本、Lint、格式及 65 項 Node 測試。`verify-gis-task-workflow-browser.cjs` 完整通過三種協定的請求比對、等待儲存時使用固定快照和 RIS 儲存設定。地圖與匯出的瀏覽器回歸通過初始化重試、快速離頁、歷史輪廓及底高。場域識別與資源目錄的瀏覽器回歸確認 GIS／GLB 狀態隔離及歷史設備 ID。

## 第 46 批｜總驗收

場景選取模組完成屬性變更及場域投影的提交。`GisSceneTargets` 自行解析結果卡片與歷史座標。瀏覽器回歸直接使用場景選取與操作軸公開入口。移除無讀取端的編輯旗標和模板中多餘的變換參數。

| 流程 | 規則 | 狀態與資源 | 行為證據 |
| --- | --- | --- | --- |
| 障礙物設定 | `obstacle-settings` 與 `GisObstacleScene` 轉換設定並同步外觀 | `FieldDomainStoreService` 持有欄位及場域列。`GisObstacleScene` 更新場景輪廓、底高和材質 | 由畫布右鍵開啟基本障礙物、景觀及歷史 OSM 建物。比對即時修改、確認、取消、背景關閉與儲存請求。 |
| 選取與放置 | `GisSceneTargets` 辨認物件。`GisProjectSettings` 提供放置資格。`GisPlacement` 處理落點和過期點擊 | `GisSceneSelection` 與 `GisObjectGestures` 持有目標、手勢及操作軸。`GisSceneRuntime` 管理相機和事件 | 核對子 mesh、候選標記、同型號 RIS、Alt 拖曳、Escape、屬性取消與刪除清理。地面、屋頂及晚到模型案例通過。 |
| 專案開啟 | `GisProjectOpen` 管理開啟順序、歷史還原及首次儲存。`GisProjectSettings` 解析設定 | `GisProjectOpen` 持有開啟嘗試與地圖資源。`GisSceneRuntime` 管理畫布掛載與離頁清理。`GisFieldSceneSync` 投影場域資料 | 確認 bbox、原點、物件 ID、首次建立次數、失敗重試與快速離頁。另核對 GIS／GLB 隔離。 |
| 儲存與模擬 | `GisProjectTasks` 擷取固定快照及組裝請求。`GisTaskWorkflow` 管理資格、查重、互斥、取消及 HTTP 契約 | 工作流持有專案 ID、進行中操作和歷史任務識別。快照持有本次作業資料 | 比對 5G、Wi-Fi、雙協定的請求，驗證延遲儲存固定快照、任務 ID、失敗重試、RIS 還原與防重複儲存。 |
| 結果切換 | `GisResultScene` 核對結果是否可接手畫面。圖表資料與結果側欄共用建構方法 | `GisResultView` 持有結果及選項。熱圖、色條、游標、射線及建議位置由場景呈現模組維護和清理 | 驗證新計算、歷史讀回、快切協定或切面、資料備援及離頁後的晚到結果。 |
| 匯出 | `GlbSceneExportService` 決定命名及篩選。`exportGisProjectReport` 擷取報告資料 | GLB 匯出模組與 `ReportSceneCapture` 處理下載及暫存場景資源，並復原原場景 | 下載原檔後重新上傳 GLB，比對頂點、索引及世界範圍。PDF 驗證固定快照、實際下載及取消或失敗後的資源復原。 |

EditScene 接收畫面事件，管理面板、對話框、路由、模式、畫布掛載及進度、結果、錯誤顯示。場域寫入、物件查找、場景操作、請求及資源清理由各模組的公開入口處理。原始碼核對了 mesh 建立及查找、場域直接寫入、座標解析、變換回寫和 API 呼叫的歸屬。GIS 與 GLB 各自提供場域和結果狀態。EditScene 的 TypeScript 與模板分別為 2,206 和 962 行，作為後續觀察值。

總驗收另重跑第 42 批的未使用符號診斷，兩個編輯頁及 EditScene 子面板維持零項。工作區的 120 項其餘診斷中，6 項屬仍有呼叫的熱圖診斷程式，114 項在其他頁面、對話框、建構器、服務與工具。

新建置 `4834c128bf031d75` 的 `npm run check` 結束碼為 `0`。TypeScript、Angular 嚴格範本、Lint、格式檢查、開發建置、65 項 Node 測試及六組 Chrome 回歸全部通過。另獨立重跑 `node scripts/verify-map-building-export-browser.cjs --glb-save` 和 `node scripts/verify-gis-task-workflow-browser.cjs --save-confirmation`。GLB 各入口顯示尚未支援且送出零次儲存請求。GIS 快速雙擊只產生一次查詢、一個確認框及一次更新。

`node scripts/measure-gis-scene-browser.cjs` 以 216 棟建物、48 個額外障礙物及 64×64 熱圖重跑三次。每次的拖曳回寫次數與場景資源數一致。離頁後場景、mesh、幾何、材質、貼圖及指標監聽的計數皆為零。
