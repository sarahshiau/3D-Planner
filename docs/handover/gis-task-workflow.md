# GIS 儲存與模擬任務

**目前規則請看 [F40、F116 與重開專案設定交接](gis-save-settings-rotation.md)。** 沒有已存結果就更新原 ID，已有結果就另存並切換到新 ID。[三種協定測試樣本](gis-task-workflow-baseline.json)已依此更新。下方保留舊版流程的歷史紀錄。

## 改動前的 HTTP 紀錄

用第三批的 Angular 建置開啟 GIS 編輯頁，攔截實際送出的 HTTP 請求，再用固定回應重跑 5G、Wi-Fi 與雙協定。樣本保留任務欄位、無線設備清單、分區、觀測區與設定。結果回應中重複的輸入省略。

| 操作 | 請求 ID | 測試回應 | 當時頁面行為 |
|---|---|---|---|
| `POST /api/storeTask`，`create` | 空字串 | `{"taskId":"project-A"}` | 記住專案 A |
| `POST /api/storeTask`，`update` | `project-A` | `{"taskId":"project-A"}` | 保留專案 A |
| `POST /api/storeTask`，`storeAsNew` | `project-A` | `{"taskId":"project-B"}` | 切換到專案 B |
| `POST /api/storeTask`，`storeAsCopy` | 空字串 | `{"taskId":"copy-C"}` | 把目前專案 ID 覆蓋為副本 C |
| `POST /api/simulation` | `copy-C` | `{"taskid":"job-D"}` | 把目前專案 ID 再覆蓋為任務 D |
| 輪詢與結果 | 路徑帶 `job-D` 與測試 session `fixture` | 進度 `{"pathLoss":{"progress":100},"rayTracing":null}`，結果含 `metadata.taskId` | 仍以任務 D 作為編輯專案 ID |

三種模式都重現 ID 被覆蓋。副本或模擬回應缺少 ID 時，舊流程可能使用前一個 ID。取消只關閉畫面。專案 API 規格提供進度與結果端點，未列出伺服器終止端點。[專案 API 規格](../../self-planning-3D_api_20261022.yaml)

## 第四批的 ID 規則

| ID | 來源 | 使用位置 |
|---|---|---|
| 編輯專案 ID | 建立、另存或開啟歷史專案 | 下一次更新或另存 |
| 模擬副本 ID | 以空 `taskId` 提交 `storeAsCopy` 的回應 | 同次 `POST /api/simulation`，沿用建立副本的 session |
| 模擬任務 ID | 提交模擬後收到的 `taskId`，也支援舊 `taskid` | 進度、結果、熱圖及儲存結果 |

每個 GIS 編輯頁各有一個任務流程。儲存依序送出，避免自動建立與手動儲存各建一份。更新回應若省略 ID，沿用這次明確指定的更新 ID。建立、另存、模擬副本與模擬啟動都必須取得有效 ID。另存成功後，先前專案的結果資格清除。

單一引擎完成即可取結果，若回應包含兩個引擎就等兩者完成。進度請求逾時會重試，閘道 504 會顯示失敗。取消或離開時中止前端訂閱，停止排程後續輪詢。開始重試後，舊請求無法更新畫面或結果，若同頁另存已切換專案也會拒絕舊結果。伺服器已開始的計算仍可能繼續，現有 API 規格沒有遠端終止端點。

## 第九批的專案快照

GIS 在送出 storeAsCopy 前補齊 RIS 資源，收集場域與規劃設定、座標原點、建物尺寸及物件資料，並擷取成同一份快照。組裝模組從這份快照產生儲存請求，在儲存回應確認後用相同資料產生模擬請求。頁面負責讀取編輯狀態及量測場景，請求組裝可直接使用一般資料測試。

Chrome 測試在副本回應暫停期間新增一座基地台，並將求解器最大深度從 3 改為 5。本次模擬使用原本的一座基地台和深度 3，下次模擬才使用兩座基地台和深度 5。另逐欄比較三種協定共 27 份重構前後的 HTTP 請求，排除建立時間後內容一致。既有樣本中的空場域模擬預設基地台資料隨現有相容行為保留。

## 驗證與重跑

- Chrome 搭配模擬 API。5G、Wi-Fi 和雙協定都重跑建立、更新、另存、模擬副本、模擬、查詢結果與儲存結果。已對照改動前的 HTTP 樣本，並加入實際基站和 AP 比對兩類清單。模擬後再更新仍指向編輯專案。
- Chrome 覆蓋缺少模擬 ID、取消後重試、輪詢期間切換專案。已取消和已離開的任務均未要求結果或熱圖。
- 程式測試涵蓋儲存排隊、缺 ID、錯 ID、session 不符、單次輪詢逾時、504、雙引擎進度及回應晚到。TypeScript、Angular 建置與 11 項程式測試通過。

```powershell
node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit
node node_modules/@angular/cli/bin/ng.js build --delete-output-path=false
node --test scripts/verify-gis-task-workflow.cjs scripts/verify-gis-regional-division.cjs scripts/verify-scene-identity.cjs
node scripts/verify-gis-task-workflow-browser.cjs
```

瀏覽器測試使用可用的 Playwright 和 Chromium。外部安裝可使用 `PLAYWRIGHT_MODULE` 與 `CHROME_EXECUTABLE` 指定既有路徑。測試使用本機與模擬回應。

## 第十六批的快照與任務流程

`buildGisProjectTaskSnapshot` 從場域狀態、座標與量測資料建立獨立快照。EditScene 提供當前場域與場景量測，`GisTaskWorkflow` 為每次模擬持有同一次擷取組出的儲存與模擬資料。副本回應後檢查登入與專案，再提交模擬。

TypeScript、Angular 開發建置和 8 項 Node 測試通過。Node 直接測試一般資料、延遲回應與登入變更。Chrome 沿用 5G、Wi-Fi 和雙協定的 HTTP 請求樣本，核對延遲儲存時變更基地台、觀測區及求解器僅影響下一次模擬，也核對取消重試和晚到回應使用的任務 ID。

