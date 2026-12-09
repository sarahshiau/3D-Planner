# 3D Planner 專案交接紀錄

**整理日期**　2026-12-08（台北時間）  
**前端工作目錄**　`C:\B40715\3D-planner-main`  
**套件名稱**　`digital-twin-ui`

這是一套無線場域規劃前端。使用者可在地圖框選 GIS 場域，或匯入 GLB 模型，在 3D 場景配置基地台、Wi-Fi AP、RIS、UE、障礙物及觀測區。儲存後可執行 5G、Wi-Fi 或雙協定模擬，在編輯頁查看結果、熱圖與分析，並匯出報告。

## 進度摘要

- 架構重構 v2、載入優化及 S00–S13 元件樣式工單已完成並有驗收紀錄。GIS 與 GLB 編輯頁負責畫面和流程協調。場域、場景、儲存、模擬與結果交由相關模組處理。兩條路由共用面板，編輯與結果狀態各自隔離。[架構計畫](docs/handover/target-architecture.md) · [重構 v2 驗收](docs/handover/refactor-v2-verification.md) · [GLB 第 59～68 批](docs/handover/architecture-batches-59-68.md) · [樣式工單](docs/handover/component-style-work-orders.md)
- 12 月 7 日驗收了重開 GIS 後的五分鐘自動儲存、結果頁基站與天線的 GPS 提示，以及新增天線名稱上限。當日需求紀錄為 **80 項自動化測試、19 組瀏覽器測試通過**。正式後端另驗到自動更新回覆 HTTP 200、沿用原專案 ID，從清單重開後仍有新增的基站和 UE。[七項需求與驗收](specs/README.md)
- 後續調整英文版表單、工具列和結果頁的窄寬排版。Chrome 曾核對 **320–1280 px** 六種寬度及手機橫向，也切回繁體中文核對。手機的 **Display options** 可收合，表單標籤及操作按鈕可換行。來源為專案聊天「細節需求修改」。

## 功能需求與既有行為

| 功能 | 目前約定 |
| --- | --- |
| 結果頁 GPS | 結果卡和 3D 提示顯示基站、天線各自的緯度與經度，省略高度。同址可共用座標，異址依各自位置。游標離開設備回到覆蓋圖時顯示單點資訊。 |
| 障礙物設定 | 移除形狀欄位，改尺寸或材質保留原形。長、寬、高同列，旋轉角度在下一列，重開表單後可讀回各自的值。 |
| GIS 自動儲存 | 有變更時每五分鐘儲存。重開既有專案後以原 ID 更新，切到當次運算結果仍可儲存。無變更、載入、拖曳或切換期間會跳過，離頁取消排程。GLB 走手動儲存。 |
| 天線名稱 | 新增時鍵入與貼上皆限制 16 字。天線管理及基站設定可透過提示讀到既有長名稱。 |
| 介面語言 | 預設繁中，頂欄「中／EN」可即時切換介面、選項和通知，重新整理後保留語言偏好。 |
| 場域尺寸 | GIS 與 GLB 的場域設定分別顯示長、寬及公尺單位。GLB 恢復預設長寬會保留高度。 |
| 純 5G 的 AP | 編輯選單、場域清單、3D 場景和結果面板隱藏 Wi-Fi AP。切回混合網路可恢復原物件，歷史資料仍保留 AP 設定。 |

既有驗收也涵蓋選取加亮、規劃與模擬各自的選單和文字，以及障礙物複製後保留原高度。[需求規格索引](specs/README.md)

## 程式入口與資料流

- **技術棧**　Angular 17、TypeScript 5.3、BabylonJS 7、Leaflet、Angular Material、RxJS、ngx-translate。場域及畫面狀態透過 service、BehaviorSubject 和 Signal 管理。圖表使用 Plotly／ECharts，報告使用 jsPDF／html2canvas。[套件清單](package.json)
- **路由**　`/login` 登入，`/project/new` 新建或重開歷史專案，`/editscene` 編輯 GIS，`/GLBmap` 編輯匯入模型。兩個編輯器都在原路由切換到結果模式。另保留 `/result` 和 `/map-test` 路由。舊 `/osmscene` 走未知路徑導向 `/project/new`，未登入會進 `/login`。[路由設定](src/app/app-routing.module.ts) · [架構說明](README-架構.md)
- **模組**　`src/app/pages/` 是路由頁面。`src/app/features/planner/` 的現行子目錄為 `editing`、`field`、`glb`、`maps`、`panels`、`project`、`result`、`scene`。編輯頁協調操作，`FieldDomainStoreService` 持有場域資料，Babylon 場景同步 mesh。共用面板負責呈現與發出操作。畫面上的「規劃目標」設定門檻與限制，「場域設定」管理尺寸和物件，兩者從右側欄進入。[場域 Store](src/app/services/field-domain-store.service.ts) · [架構說明](README-架構.md)
- **座標與識別**　場域資料用左下角為水平原點，以公尺表示，`x/y` 是水平位置、`z` 是高度。Babylon 使用場域中心，`x/z` 是水平位置、`y` 是高度。GPS 轉換在外部任務資料進出時處理。移動沿用場域物件 ID，複製分配新 ID，重建場景會重新建立 mesh 對照。[術語](GLOSSARY.md) · [座標轉換](src/app/utils/field-coordinate.util.ts) · [API 座標](src/app/utils/api-coordinate.util.ts)
- **儲存與模擬**　面板或 3D 操作提交到場域資料。手動儲存、自動儲存和模擬沿用共用的快照與 payload 組裝規則。GIS 開始運算時用 `storeTask` 的 `storeAsCopy` 建立副本，再用副本 ID 呼叫 `simulation`。以回傳的模擬 ID 輪詢 `progress`，完成後讀取 `completeCalcResult` 與 `getHeatmap`。使用者選擇儲存結果時呼叫 `storeResult`。後續編輯存檔仍使用原編輯專案 ID。等待期間的編輯變更進入下一次提交。[GIS 任務流程](docs/handover/gis-task-workflow.md) · [任務快照](src/app/features/planner/project/gis-project-task-snapshot.ts) · [Payload 組裝](src/app/builders/project-task-payload.ts)
- **結果**　`features/planner/result/` 處理結果資料、達標判定、熱圖、GLB 預覽圖表及 GIS PDF。目標卡與 GIS PDF 都按實際結果判定，`0%` 是有效值，缺少指標時顯示無法判定，5G 與 Wi-Fi 分開取值。[結果與 PDF 驗收](docs/handover/refactor-v2-verification.md)
- **後端合約**　規格、前端實際呼叫及環境回應要一起核對。規劃服務的規格在 `self-planning-3D_api_20261022.yaml`，地圖服務另有 OSM 瓦片、地址查詢及建物資料來源。專案聊天「分析 3D Planner API」曾比對同層的 `nvp_backend_go-master`，該份 Go 原始碼提供 ISAC NVP 網元驗證 API。追查 `storeTask` 或 `simulation` 的伺服器內部實作需要對應的 Planner 後端原始碼。[API 與 Payload 對照](docs/handover/05-api-and-payload-source.md) · [Planner OpenAPI](self-planning-3D_api_20261022.yaml)

## 已記錄的驗收與量測

| 紀錄 | 結果與量測範圍 |
| --- | --- |
| 載入優化（12 月 3 日） | 路由、圖表、試算表、PDF 與地圖樣式改按需載入，並縮減全域樣式及 Plotly 圖種。最早留存的初始 JS／CSS 從 **15,907,995 B 降至 478,212 B（−96.99%）**。可啟動版本的本機登入就緒中位數為 **137 → 111 ms**。新建專案和地圖測試頁的中位數分別增加 4、20 ms，五次樣本區間有重疊。 |
| S13 樣式結案（12 月 4 日） | Production 初始 JS／CSS **477,981 B**。型別、Angular 模板、Lint、格式、development 與 production 建置通過。**79 個 Node 測試、18 支本機 Chrome 回歸腳本**通過。13 個元件樣式警告留有逐項說明。 |
| GIS 大型場景 | 本機 Chrome 軟體渲染，固定 216 棟建物、48 個方塊、64 × 64 熱圖。三次進出場景後，記錄的六項資源計數均歸零。現版的幀間隔 P95 中位數為 **23.0 ms**，拖曳提交 P95 中位數為 **0.2 ms**。 |
| GIS 測試後端（12 月 1 日） | 5G、Wi-Fi、雙協定均驗過建立、更新、建立副本、送模擬、進度、結果、熱圖、結果儲存及歷史回讀。三組進度皆達 100%。 |

上述為不同日期和樣本的歷史紀錄。建置大小來自指定的 production 產物，登入和場景數字來自本機條件。[載入與場景實測](docs/handover/optimization-local-benchmark.md) · [樣式工單](docs/handover/component-style-work-orders.md) · [GIS 整體驗收](docs/handover/gis-final-verification.md)

## 待確認事項

- **正式環境另存新名**　12 月 7 日在既有 QA 專案操作「另存新名」時，後端回傳原專案 ID，前端顯示儲存失敗。當次改用新建專案完成其他驗收。問題的觸發條件及後端行為仍待確認。該次正式運算已驗到結果畫面，永久儲存該次結果未執行。來源為專案聊天「細節需求修改」。
- **下拉選單底色**　原需求清單列為暫緩，現版沿用既有配色。[需求清單](specs/README.md)
- **效能量測範圍**　現有量測涵蓋本機建置、固定場域及 Chrome 軟體渲染。實際 GPU、大型真實地圖與後端運算延遲仍待量測。[本機實測](docs/handover/optimization-local-benchmark.md)

## 本機重跑與參考資料

在前端工作目錄執行 `npm install`、`npm start`，開啟 `http://localhost:4200`。`npm run check` 依序執行型別與模板檢查、Lint、格式檢查、development 建置、Node 測試和瀏覽器回歸。可用 `npm test`、`npm run test:browser` 個別重跑。正式版用 `npm run build -- --configuration production`。瀏覽器測試依賴 Playwright 與本機可用的 Chromium／Chrome。S13 完整驗收使用 Node 24.22.3，安裝文件記載的開發環境為 Node 22。[安裝說明](README-安裝.md) · [檢查腳本](scripts/check-quality.cjs)

- 七項功能的逐幕操作示範、簡報和 12 月 7 日的前後架構對照在 `C:\Users\user\Documents\ChatGPT\3D Planner`。可查看 `七項功能驗收示範.html` 或 `outputs\3d-planner-structure-20261207\3d-planner-architecture-guide.html`。
- 本紀錄整理自現有原始碼、需求文件、驗收文件和近期專案聊天。整理當下的前端目錄沒有可查的 Git 歷史，版本以留存紀錄的日期、工單及建置為準。本次整理未重跑建置、瀏覽器測試或後端驗收。

## 貼到新聊天室時可加上的一句話

> 這份 Markdown 是 3D Planner 的專案交接背景。請保留已驗收的既有行為，接著依我下一則訊息的目標處理。若能存取專案，請先核對目前原始碼和這份紀錄的差異。若需要我提供資料，請指出需要的檔案、重現資訊或驗收環境。
