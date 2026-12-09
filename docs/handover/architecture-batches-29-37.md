# 3D Planner 第 29～37 批架構驗收

延續[第 24～28 批驗收](architecture-batches-24-28.md)。第 29 批基準包含後續既有 RIS 取消修正，基準建置為 `e0baf678d877aa4d`。瀏覽器使用本機測試後端收集實際 HTTP 請求。

## 第 29 批｜障礙物設定

`field/obstacle-settings.ts` 組裝表單預填、材質和欄位轉換。`GisObstacleScene.applySettings` 只更新設定視窗所選的場域列，並用既有場景登錄與外觀工具同步 mesh。EditScene 開啟與關閉視窗，收到即時或確定事件時交給場景模組。GIS 與 GLB 共用同一個完整障礙物表單。已核對舊簡式建物表單的旗標在初始化和每次開啟時皆為 `false`，因此移除該分支。

基準使用 `node scripts/verify-map-building-export-browser.cjs`，在 `e0baf678d877aa4d` 通過歷史 OSM 建物、基本障礙物與景觀設定案例。開啟不寫入，數值與顏色的一次即時變更各案例提交一次，取消或點背景保留已寫入的值，確定再提交一次。場域 ID、mesh ID 與鄰件保持一致。景觀的色值寫入場域與請求，匯入材質保留原來的外觀。歷史多邊形的請求以輪廓表達平面尺寸。

`npm run check` 結束碼為 `0`。`5b3a1e5cc9c8754f` 開發建置通過 TypeScript、Angular 嚴格範本、Lint、格式檢查、60 項 Node 測試及六組 Chrome 回歸。三類障礙物在新建置通過相同的預填、回寫次數、取消、背景關閉、確定，以及 `storeTask` 欄位比對。既有 RIS 參數取消仍還原位置與角度，GIS／GLB 場域隔離通過。

## 第 30 批｜設備、分區與參數編輯

`field/device-settings.ts` 讓編輯頁和場域清單共用基地台寫入及既有 RIS 型號、配置和角度別名的轉換。相同模組處理候選 RIS 的安裝方式、分區路損預設與成對資料寫入，並持有場景右鍵的逐支天線草稿。場域清單的天線設定沿用原有寫入契約，場景右鍵的一般天線草稿仍只在當頁保存。

`GisSceneEditing` 鎖定參數面板的場域 ID 與 mesh，處理座標欄位換算、無場域列時的場景位置、確認後清除以及既有 RIS 取消還原。EditScene 保留面板的可見狀態與選單位置。

`node scripts/verify-gis-task-workflow-browser.cjs` 先以建置 `5b3a1e5cc9c8754f` 固定基地台確認與取消、功率別名、一般天線草稿重開後的值、候選基地台安裝設定，以及既有與候選 RIS 型號和配置。基準比對實際 `storeTask`，確認一般天線草稿留在當頁，既有 RIS 的型號、配置和安裝角仍送出。分區路損欄位與 RIS 位置取消沿用已覆蓋的場域及任務回歸。

`npm run check` 結束碼為 `0`。`778b9cf40eea42ac` 開發建置通過 TypeScript、Angular 嚴格範本、Lint、格式檢查、60 項 Node 測試及六組 Chrome 回歸。設備設定與請求基準、GIS 分區與 `regionalDivision` 同步、既有 RIS 參數取消後的位置與角度還原，以及 GIS／GLB 隔離皆通過。

## 第 31 批｜選取、右鍵目標與操作軸

`GisSceneSelection` 處理右鍵命中、主節點選取和地面排除。`GisSceneTargets` 透過 `GisSceneObjects` 解析選單、場域及結果清單指向的物件，保留既有場域 ID、場景節點、歷史 metadata 和 OSM 識別的查找順序。`GisObjectGestures` 決定點選要繼續選取、進入拖曳或切換操作軸。操作軸模組解析主節點、排除候選標記並辨認自己的控制柄。EditScene 開關選單、設定畫面位置並協調操作。

以 `778b9cf40eea42ac` 固定右鍵及清單的行為。Chrome 透過畫布指標事件驗證既有 RIS 的子 mesh、兩面同型號 RIS、候選 RIS、候選基地台和歷史 OSM 建物。右鍵顯示正確場域 ID，清單選取同一節點，取消選單和選取零回寫。候選標記不掛操作軸。

新建置 `d7116175aae21871` 的 `npm run check` 結束碼為 `0`。TypeScript、Angular 嚴格範本、Lint、格式檢查、60 項 Node 測試及六組 Chrome 回歸通過，包括上述選取、Escape、Alt 拖曳、取消還原、GIS／GLB 隔離及既有 RIS 儲存與模擬快照。

## 第 32 批｜放置與模式切換規則

`GisPlacement` 持有待放置工具與正在等待模型的點擊，解析工具、計算落點、選擇預設模型並丟棄過期的點擊。`GisProjectSettings` 提供工具列與放置共用的協定、規劃模式和 RIS 授權規則。網路切換的場域與場景刪除由 `GisSceneEditing` 協調。EditScene 提供工具事件、模式、確認對話框與畫布。

以 `d7116175aae21871` 固定行為。Chrome 透過工具列、畫布及確認視窗驗證地面 5G 基站、屋頂 Wi-Fi AP、再點同一工具取消、重複點擊、過期模型回應、協定切換確認與取消、規劃與模擬切換及 RIS 授權。確認切到 Wi-Fi 只移除不相容的 5G 基站和已選放置工具。規劃轉模擬沿用既有行為，場景候選標記與放置工具移除，原候選場域列仍保留。

新建置 `997d80c7e0703b02` 的 `npm run check` 結束碼為 `0`。TypeScript、Angular 嚴格範本、Lint、格式檢查、60 項 Node 測試及六組 Chrome 回歸通過。

## 第 33 批｜專案開啟與編輯工作生命週期

`GisProjectOpen` 管理場域重設、專案設定與任務 ID、地圖載入、座標原點、建物登錄、歷史還原及首次自動儲存的順序，也持有當次的地圖資源。`GisSceneRuntime` 在畫布掛載後進入編輯場景，並釋放離頁和失敗的相機、模型與控制事件。EditScene 提供畫布和開啟資料，顯示載入、失敗與重試。

基準 `997d80c7e0703b02` 與新建置 `d904b54ee40aa0c1` 均通過 Chrome 的失敗重試與快速離頁案例。失敗及中途離開均零次建立，成功進入各建立一次。首次請求含已登錄的 OSM 輪廓。重新開啟的專案使用新的任務 ID、原定 bbox 和相符的 GPS 原點。歷史專案重試保留專案及物件 ID、輪廓與底高，且不觸發建立。

`npm run check` 結束碼為 `0`。TypeScript、Angular 嚴格範本、Lint、格式檢查、60 項 Node 測試及六組 Chrome 回歸通過，包含遲到資源清理、歷史再開啟與 GIS／GLB 隔離。

## 第 34 批｜儲存、模擬與歷史結果讀取

`GisTaskWorkflow` 管理名稱查重、儲存／模擬／讀取結果的互斥與取消、歷史任務和 session 識別，以及實際 HTTP 請求與回應核對。GIS 任務快照模組共用準備入口，一次擷取資料並產生儲存與模擬請求。場景量測和工作流提供基站及射線追蹤的終端前置條件。EditScene 維護對話框與進度，將已核對的結果交給結果畫面。

先以 `d904b54ee40aa0c1` 驗證檔案面板更新、另存與名稱重複，以及歷史結果正確讀回與拒絕錯誤任務 ID／sessionId。新建置 `4de46ae539411f86` 的 `npm run check` 結束碼為 `0`，通過 TypeScript、Angular 嚴格範本、Lint、格式檢查、61 項 Node 測試及六組 Chrome 回歸。證據包含三種協定的請求和 ID、儲存副本等待期間的固定快照、異常進度與逾時、取消後重試、跨專案的遲到回應、互斥操作，以及透過編輯頁重新開啟已儲存結果的熱圖。

## 第 35 批｜結果切換與圖表資料

`GisResultView` 持有結果選項。`GisResultScene` 管理啟用與清理、取消過期影格、提交熱圖與色條、射線及建議位置。`GisHeatmapHover` 持有游標提示的資料。統計圖與報告共用 `result-sidebar-charts` 的序列資料建構。EditScene 傳遞控制事件，提供繪圖容器與顯示結果。

基準 `4de46ae539411f86` 與新建置 `5448ea2bb024454e` 均通過三種協定的新運算與歷史結果。Chrome 透過工具列快速切換協定、指標與切面，驗證等待新影像時舊平面、游標及色條均隱藏，完成時影像、色條、游標、統計圖及建議位置都對應最後選擇。後端缺少上行矩陣時沿用既有本機備援。返回編輯或離頁後釋放舊圖層與監聽器。

`npm run check` 結束碼為 `0`，通過 TypeScript、Angular 嚴格範本、Lint、格式檢查、61 項 Node 測試及六組 Chrome 回歸。

## 第 36 批｜匯出與報表

`GlbSceneExportService` 共用命名、節點篩選、下載與資源復原，並保有 GIS 與 GLB 原來的個別命名及排除規則。GIS 的 GLB＋JSON 方法在模板、路由、腳本與工作區文件沒有呼叫，連同專用的 mesh JSON 投影一併移除。`exportGisProjectReport` 在開始處理時固定報告資料與各協定切面，交由既有離屏攝影與 PDF 匯出模組處理。頁面提供下載操作、進度及訊息。

基準 `5448ea2bb024454e` 與新建置 `be6afafe00989841` 都通過。Chrome 從檔案面板下載 GLB、核對檔名和實際排除的射線與操作軸，並上傳原始下載資料比對頂點、索引與世界範圍。PDF 以實際按鈕下載，檔名與凍結的協定資料均正確。取消讀回、配置失敗及渲染失敗後，相機、可見性、材質與暫存資源都恢復。

`npm run check` 結束碼為 `0`，通過 TypeScript、Angular 嚴格範本、Lint、格式檢查、61 項 Node 測試及六組 Chrome 回歸。

## 第 37 批｜清理與頁面職責總驗收

依模板、路由、事件來源及整個工作區的引用，移除 GIS 舊結果側欄、示範結果資料及已無呼叫的過渡方法。GIS 頁面移除兩個開發除錯別名。瀏覽器腳本透過測試端的 `installGisEditorAccess` 取得 Angular 元件。場景登錄、模型等待、結果影格及拖曳行為改用對應模組的公開入口。障礙物回歸從畫布右鍵選單開啟設定。第 36 批建置先通過相同的六組瀏覽器回歸。

| 使用流程 | 職責歸屬 | 驗收 |
| --- | --- | --- |
| 障礙物設定 | `obstacle-settings` 處理表單與欄位轉換，`GisObstacleScene` 更新場域及場景 | 由右鍵選單開啟基本障礙物、樹木及歷史 OSM 建物設定。核對目標、即時寫入、確認、取消、背景關閉及儲存內容。 |
| 選取與放置 | `GisSceneTargets`、`GisSceneSelection`、`GisObjectGestures` 管理識別與操作，`GisPlacement` 使用 `GisProjectSettings` 的放置條件 | 核對子 mesh、同型號 RIS、候選標記、地面及屋頂放置、晚到模型、Alt 拖曳、Escape、複製及刪除。 |
| 歷史開啟 | `GisProjectOpen`、歷史還原模組及 `GisSceneRuntime` 接手開啟、掛載與清理 | 核對 ID、bbox、GPS 原點、OSM 輪廓、首次儲存次數、失敗重試、快速離頁和 GIS／GLB 隔離。 |
| 儲存與模擬 | `GisTaskWorkflow` 管理任務和 HTTP，`prepareGisProjectTaskPayloads` 以同一份快照產生請求 | 核對三種協定、查重、任務 ID、延遲儲存、取消重試及歷史讀回。既有 RIS 取消後，目標 mesh、場域列及儲存／模擬快照回到編輯前，回寫一次。確定保留修改。 |
| 結果切換 | `GisResultScene`、`GisResultView`、`GisHeatmapHover` 及圖表資料模組負責結果狀態與呈現資源 | 新運算及歷史結果快速切換時，核對熱圖、色條、游標、統計及建議位置，並驗證既有備援與返回編輯的清理。 |
| 匯出 | `GlbSceneExportService`、`exportGisProjectReport`、`ReportSceneCapture` 管理檔案與攝影資源 | 從檔案面板下載並重新上傳 GLB，核對命名、排除項目和幾何。從結果頁下載 PDF，核對固定快照及取消和失敗後的場景復原。 |

EditScene 負責畫面事件、面板、對話框、路由、模式、畫布掛載，以及進度、結果和錯誤的顯示。頁面將操作委派給上述模組，透過模組取得顯示資料。靜態核對涵蓋 mesh 建立及查找、場域直接寫入、API 呼叫與請求組裝。GIS 和 GLB 各自提供 `FieldDomainStoreService` 及 `ResultDataService`。架構驗收依六條操作流程及模組職責判定。

新建置 `bc892d3bea8dca5a` 的 `npm run check` 結束碼為 `0`。TypeScript、Angular 嚴格範本、Lint、格式檢查、開發建置、61 項 Node 測試及六組 Chrome 回歸全部通過。HTTP 請求由本機測試後端收錄。
