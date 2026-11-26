# 程式架構

Angular 單頁應用。使用者登入後新建或開啟專案，在 EditScene 編輯 3D 場域並送出模擬，結果畫在同一頁的右側面板。

各子目錄另有較細的 README。那些檔有些路由與後端位址已過期；目錄職責以本文件和程式為準。API 欄位對照見 `docs/handover/05-api-and-payload-source.md` 與 `self-planning-3D_api_20261022.yaml`。

## 目錄總覽

```
.
├── src/main.ts                 啟動 Angular
├── src/index.html              頁面外殼
├── src/styles.scss             全域樣式
├── src/styles/                 表單控制項等共用樣式
├── src/environments/           後端位址（見 README-安裝.md）
├── src/assets/                 語系、3D 模型、圖示、範本
├── src/app/                    應用程式本體
├── angular.json                建置與開發伺服器
├── proxy.conf.json             ng serve 的開發代理
├── nginx.conf                  容器內靜態檔與 OSM 轉發
├── Dockerfile / deploy.sh      映像建置與部署
└── docs/                       OSM 管線與 API 交接筆記
```

```
src/app/
├── app.module.ts               註冊全部元件與 Http、i18n、圖表
├── app-routing.module.ts       路由
├── app.component.*             外殼；登入頁以外顯示頂列
├── pages/                      一個路由一個頁面
├── components/                 跨頁面 UI（對話框、地圖選點、頂列）
├── services/                   狀態、HTTP、地圖、報表
├── models/                     型別，不含流程
├── builders/                   把畫面狀態編成後端 payload
├── extractors/                 從 API 回傳抽出欄位
├── helpers/                    畫面用的狀態文字與 CSS class
├── utils/                      純函式（座標、圖形、雜湊）
├── mocks/                      假資料；部分仍被正式流程當預設值
└── mappers/                    空目錄，預留給 model ↔ DTO
```

## 路由

定義在 `app-routing.module.ts`。除 `/login` 外都要過 `auth.guard.ts`（沒有 session 就回登入頁）。

| 路徑 | 元件 | 用途 |
|---|---|---|
| `/`、未知路徑 | 轉到 `/project/new` | 預設入口 |
| `/login` | `LoginComponent` | 帳號密碼，呼叫 `POST {apiUrl}/api/login` |
| `/project/new` | `NewProjectComponent` | 填專案、框地圖或選 GLB，讀歷史任務 |
| `/editscene` | `EditSceneComponent` | 地圖（GIS）場域的編輯頁。模擬完成後留在這一頁，切成結果模式 |
| `/GLBmap` | `GLBmapComponent` | 新增場域時上傳 GLB 後進入的編輯頁。結果同樣留在這一頁 |
| `/result` | `ComputeResultComponent` | 舊的獨立結果頁。程式裡導向這頁的程式已註解，畫面上不會進來 |
| `/osmscene` | `osmSceneComponent` | 早期試驗頁。寫死一塊經緯度，把 OSM 建物畫進 3D，新建專案不會進來 |
| `/map-test` | `MapTestComponent` | 早期試驗頁。左側地圖拉框、右側長出 OSM 建物，新建專案不會進來 |

## 主要資料流

```
Login → AuthService 把 session 存進 localStorage
NewProject
  ├─ 選 GIS、在地圖框選範圍 → /editscene（EditScene.component.ts）
  └─ 上傳 GLB → /GLBmap（glbmap.component.ts）
編輯頁 → FieldDomainStoreService 持有場域物件
      → builders 組成 payload
      → TaskApiService.postStoreTask()
      → SimulationApiService.postSimulation()
      → 輪詢進度 → ResultApiService 取結果與熱圖
      → ResultDataService 把 viewMode 改成 result
      → 還是同一個編輯頁，左側改顯示結果、右側 right-sidebar 顯示分析
```

場域物件種類：障礙物、既有基站、候選基站、RIS（智慧面板）、候選 RIS、終端（UE）、區域、觀測點、區域分割、觀測子場域。

## 座標系

場景裡用兩套座標，互轉在 `utils/field-coordinate.util.ts`：

| 名稱 | 原點 | 用在 |
|---|---|---|
| SceneCoord3D | 場域中心，Y 向上 | BabylonJS 畫面 |
| MathCoord3D | 左下角，Z 為高度 | Store 與內部計算 |

送給後端前再經 `utils/api-coordinate.util.ts`、`utils/gps-coordinate.util.ts`，依地圖設定改成 GPS 或公尺座標。改位置時要確認目前停在哪一層。

## pages

| 路徑 | 檔案 | 功能 |
|---|---|---|
| `Login/` | `login.component.ts` | 登入表單 |
| `NewProject/` | `new-project.component.ts` | 新專案與歷史清單 |
| `EditScene/` | `EditScene.component.ts`（另有 html、scss） | GIS 場域的編輯與結果。單一檔案非常大，改之前先搜尋相關函式 |
| `GLBmap/` | `glbmap.component.ts`（另有 html、scss） | 上傳 GLB 後的編輯與結果 |
| `ComputeResult/` | `compute-result.component.ts` | 舊的獨立結果頁，目前沒有入口 |
| `MapTest/` | `map-test.component.ts` | 地圖拉框長建物的試驗頁，沒有入口 |
| `OSMScene/` | `osmScene.component.ts` | 固定範圍 OSM 3D 的試驗頁，沒有入口 |

### EditScene/components

| 目錄 | 功能 |
|---|---|
| `banner/` | 頂列：模式、分布圖、存檔與匯出 |
| `left-sidebar/` | 左側工具（形體、標記、天線、RIS 等） |
| `map-scene/` | 場景內小地圖 |
| `right-sidebar/` | 模擬結果與觀測區分析。這是畫面上用的右側欄 |
| `panels/edit-field-panel/` | 場域物件清單 |
| `panels/edit-task-panel/` | 規劃模式與目標門檻 |
| `panels/edit-file-panel/` | 天線、材質、路損、RIS 的管理入口 |

`components/right-sidebar/`（在 `src/app/components`）是另一個同名元件，不是 EditScene 這份。

## components

| 目錄 | 功能 |
|---|---|
| `top-bar/` | 頂部導覽、語系、使用者、登出。子目錄 `topbar-panel/` 是其面板 |
| `confirm-dialog/` | 確認／成功／錯誤／提示，由 `AlertService` 叫出 |
| `save-project-dialog/` | 專案存檔對話框 |
| `map-picker/` | NewProject 用地圖框選範圍（Leaflet） |
| `coord-input/` | 座標輸入 |
| `modals/` | 各種設定視窗，見下表。`_modal-dialog-base.scss`、`_settings-modal-base.scss` 是共用版面 |

### modals

| 目錄 | 功能 |
|---|---|
| `antenna-add-modal` / `antenna-edit-modal` / `antenna-manage-modal` | 天線新增、編輯、清單 |
| `antenna-settings-modal` | 基站上的天線角度、頻率、port |
| `antenna-pattern-modal` | 天線方向圖 |
| `ris-add-modal` / `ris-edit-modal` / `ris-manage-modal` | RIS 新增、編輯、清單 |
| `ris-config-add-modal` / `ris-config-edit-modal` / `ris-config-manage-modal` | RIS profile 新增、編輯、清單 |
| `ris-config-pattern-modal` | RIS 方向圖 |
| `ris-angle-help-modal` | 角度示意 |
| `material-add-modal` / `material-edit-modal` / `material-manage-modal` | 材質 |
| `pathloss-model-add-modal` / `pathloss-model-edit-modal` / `pathloss-model-manage-modal` | 路損模型 |
| `object-settings-modal` | 一般 3D 物件尺寸與材質 |
| `existing-bs-settings-modal` | 既有基站 |
| `intelligent-panel-settings-modal` | RIS 面板 |
| `ue-settings-modal` | 終端 |
| `zone-pathloss-settings-modal` | 區域路損 |
| `overall-area-planning-dialog` | 整體區域規劃 |
| `area-planning-goal-list-dialog` | 區域規劃目標清單 |
| `observe-area-goal-dialog` | 觀測區目標 |
| `overall-quality-target-dialog` | SINR 目標 |
| `overall-strength-target-dialog` | RSRP 目標 |
| `overall-throughput-target-dialog` | 吞吐量目標 |
| `ue-delay-target-dialog` | 終端延遲目標 |

`pathloss-model-manage-modal/antenna-manage-modal.component.ts` 是放錯目錄的檔，維護時別和真正的天線管理搞混。

## services

皆為 `providedIn: 'root'` 的 singleton。

| 檔案 | 功能 |
|---|---|
| `auth.service.ts` | 登入、登出、session 與授權旗標 |
| `auth.guard.ts` | 路由守衛 |
| `field-domain-store.service.ts` | 場域物件的唯一狀態。新增、修改、刪除都不直接改原陣列 |
| `project-draft.service.ts` | NewProject 傳給 EditScene 的地圖與專案名稱，讀過即清空 |
| `project-file.service.ts` | 專案存檔、讀檔 |
| `result-data.service.ts` | 模擬結果，以及編輯／結果兩種畫面模式 |
| `task-api.service.ts` | 存任務、歷史明細、刪除任務、存結果 |
| `simulation-api.service.ts` | `POST /api/simulation` |
| `result-api.service.ts` | 進度、完整結果、熱圖 |
| `antenna.service.ts` | 天線清單與上傳 |
| `ris.service.ts` | RIS 與 profile |
| `ris-profile-xlsx.service.ts` | RIS profile 的 xlsx |
| `material.service.ts` | 材質（後端路徑名稱是 Obstacle） |
| `obstacle-master.service.ts` | 障礙物選項，與材質共用取得端點 |
| `pathloss-model.service.ts` | 路損模型與計算輪詢 |
| `map-preview.service.ts` | 依範圍在 Babylon 生成地面與建物 |
| `map-generator.service.ts` | 向 Overpass 取建物 |
| `map-coordinate.service.ts` | 場域 bbox、中心、公尺尺寸 |
| `glb-test.service.ts` / `glb-bounds.service.ts` | GLB 載入與邊界 |
| `model-tool-icon.service.ts` | 左側工具圖示 |
| `alert.service.ts` | 包一層確認對話框 |
| `translation.service.ts` | 語系 |
| `signal-test.service.ts` | 訊號試驗用 |
| `antenna-pattern/antenna-pattern-xlsx.service.ts` | 天線方向圖 Excel |
| `antenna-pattern/antenna-pattern-model.service.ts` | 方向圖 3D 模型 |
| `antenna-pattern/antenna-pattern.types.ts` | 方向圖型別 |
| `report/report-pdf.service.ts` | 輸出 PDF |
| `report/report-document.builder.ts` | 報告文件結構 |
| `report/report-scene-figure.util.ts` | 報告用場景圖 |
| `report/report-heatmap-figure.util.ts` | 報告用熱圖 |
| `report/report-colorscale.util.ts` | 色階 |
| `report/report.model.ts` | 報告型別 |

## builders

把 Store 裡的狀態編成後端要的 JSON。不進 Angular DI。

| 檔案 | 功能 |
|---|---|
| `base-task-payload.builder.ts` | 組模擬前的任務主體。內部仍用 `mocks/task-payload.mock.ts` 的預設值補空欄 |
| `store-task-v2.serializer.ts` | 收成目前後端的 v2 `storeTask` / `simulation` 格式 |
| `bs-legacy-serializer.ts` | 基站、天線、Wi-Fi AP |
| `obstacle-serializer.builder.ts` | 障礙物字串 |
| `ris-serializer.builder.ts` | RIS |
| `subfield-payload.serializer.ts` | 觀測子場域 |
| `regional-division-payload.serializer.ts` | 區域分割 |
| `evaluation-func.serializer.ts` | 評估函式／規劃目標 |
| `result-panel.builder.ts` | 右側結果面板的顯示資料 |
| `subfield-analysis.builder.ts` | 觀測區分析卡片 |

## models

| 檔案 | 功能 |
|---|---|
| `field-domain.model.ts` | 場域物件型別，Store 與 builder 的合約 |
| `field-domain.ts` | 舊的場域型別，與上一檔並存 |
| `task-payload.model.ts` | 舊版任務 payload |
| `store-task-v2.model.ts` | v2 任務輸入與結果 |
| `committed-map-data.model.ts` | 地圖框選結果 |
| `project-meta.model.ts` | 專案名稱等中繼資料 |
| `result-panel.model.ts` | 結果面板 |
| `subfield-analysis.vm.ts` | 觀測區分析 |
| `antenna.model.ts` | 天線主型別 |
| `antenna/antenna.api.dto.ts` | 天線 API 形狀 |
| `antenna/antenna.ui.model.ts` | 天線畫面形狀 |
| `antenna/antenna.draft.ts` | 天線編輯草稿 |
| `ris.model.ts` | RIS |
| `material.model.ts` | 材質 |
| `pathloss-model.model.ts` | 路損 |
| `existing-bs-defaults.helper.ts` | 既有基站預設值 |
| `existing-bs-settings.helper.ts` | 既有基站設定的整理 |

## utils / helpers / extractors / mocks

| 檔案 | 功能 |
|---|---|
| `utils/field-coordinate.util.ts` | 場景座標與數學座標互轉 |
| `utils/api-coordinate.util.ts` | 送 API 前改成 GPS 或公尺 |
| `utils/gps-coordinate.util.ts` | 經緯度與場域公尺 |
| `utils/field-object-id.util.ts` | 物件 id（名稱加序號） |
| `utils/map-pin.util.ts` | 場景裡的地圖針 |
| `utils/building-obstacle-normalize.helper.ts` | 建物障礙物尺寸補齊 |
| `utils/obstacle-material.util.ts` | 障礙物材質 |
| `utils/glb-export-material.util.ts` | 匯出 GLB 時的材質 |
| `utils/outdoor-standard-antenna-mesh.util.ts` | 戶外標準天線網格 |
| `utils/polygon-clip.util.ts` | 多邊形裁切 |
| `utils/antenna-excel.util.ts` | 天線 Excel |
| `utils/radio-band-options.util.ts` | 頻段選項 |
| `utils/wifi-channel.util.ts` | Wi-Fi 頻道 |
| `utils/default-path-loss-model.util.ts` | 預設路損 |
| `utils/solver-config.util.ts` | 求解器設定 |
| `utils/task-name.util.ts` | 任務名稱 |
| `utils/result-payload.util.ts` | 結果 JSON 轉成畫面與舊欄位用的形狀 |
| `utils/ray-tracing-analysis.util.ts` | 射線追蹤表格與圖 |
| `utils/sha256.util.ts` | 上傳檔案的雜湊 |
| `helpers/observation-area-status.helper.ts` | 觀測區卡片的狀態文字與樣式 |
| `extractors/subfield-result.extractor.ts` | 從計算結果取出子場域指標 |
| `mocks/task-payload.mock.ts` | 任務預設值，builder 仍會用到，不要刪 |
| `mocks/antenna.mock.ts` | 天線假資料 |
| `mocks/material.mock.ts` | 材質假資料 |
| `mocks/pathloss-model.mock.ts` | 路損假資料 |
| `mocks/ris.mock.ts` | RIS 假資料 |

## assets 與其他根目錄檔

| 路徑 | 功能 |
|---|---|
| `src/assets/i18n/zh.json`、`en.json` | 介面字串 |
| `src/assets/models/` | 樹、椅子、沙發、天線等 glTF |
| `src/assets/gltf/`、`templates/` | 範本模型 |
| `src/assets/icons/` | 圖示 |
| `scripts/remove-console-log.mjs` | 清 `console.log` 的一次性腳本，不是建置步驟 |
| `local-osm-api.yaml`、`self-planning-3D_api_20261022.yaml` | 後端 API 規格 |
| `docs/` | OSM 進 Babylon 的資料流，以及 `handover/` 裡的 API 筆記 |

物件 id 慣例在 `field-object-id.util.ts`：同類同名稱各自編號，例如 `tree_001`。舊資料仍可能是 `obs_1` 這類格式。
