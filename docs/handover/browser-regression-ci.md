# 瀏覽器回歸測試與需求追蹤矩陣

[GitHub Actions](../../.github/workflows/browser-regression.yml) 會在 PR 建立、重新開啟或新增提交時跑核心測試。合併或直接推送至預設分支 `changes/3d-planner-local-updates` 時，會跑完整回歸。其他分支單獨推送、標籤及夜間均不觸發。預設分支改名時，請同步修改 workflow 的 `push.branches`。

| 事件 | 腳本 | 執行次數 | 附件保存 |
| --- | ---: | ---: | ---: |
| PR（含草稿） | 8 | 10 | 14 天 |
| 預設分支 Push | 22 | 22 | 30 天 |

## 瀏覽器測試 RTM

沿用[整合測試計畫](integration-test-plan.md)的需求編號。RTM 另以 PLN-01 至 PLN-05 分別表示 5G 整體場域、行動終端、觀測區、進度與結果判定、規劃被拒及無解。需求欄涵蓋該腳本的完整範圍。PR 只選跑 B08、B09 的部分情境，因此 PR 通過時仍需查看完整回歸的結果。

| 腳本 | 項目 | PR | 預設分支 Push | 關聯需求 |
| --- | --- | --- | --- | --- |
| [B01](../../scripts/verify-antenna-forms-browser.cjs) | 天線管理表單 | — | 完整 | CAT-02 |
| [B02](../../scripts/verify-editor-layout-browser.cjs) | 編輯器版面 | — | 完整 | UI-02、ENV-04 |
| [B03](../../scripts/verify-field-panel-styles-browser.cjs) | 場域面板樣式 | — | 完整 | UI-02、EDT-07 |
| [B04](../../scripts/verify-gis-backend-acceptance-browser.cjs) | GIS 後端驗收（模擬服務） | 完整 | 完整 | AUTH-01、PRJ-01、SAV-01、PLN-01、PLN-02、PLN-03、PLN-04、SIM-01、SIM-05、SIM-06 |
| [B05](../../scripts/verify-gis-context-menu-browser.cjs) | GIS 右鍵選單 | — | 完整 | EDT-03 |
| [B06](../../scripts/verify-gis-planning-browser.cjs) | GIS 規劃流程 | 完整 | 完整 | PRJ-02、CFG-01、PLN-01、PLN-02、PLN-03、PLN-04、PLN-05 |
| [B07](../../scripts/verify-gis-reopened-project-browser.cjs) | GIS 專案重新開啟 | 完整 | 完整 | PRJ-02、MAP-04、EDT-06、CFG-02、SAV-03、RES-03 |
| [B08](../../scripts/verify-gis-task-workflow-browser.cjs) | GIS 任務與模擬 | 2 個情境 | 完整 | AUTH-04、MAP-04、EDT-01、EDT-05、EDT-07、EDT-08、CFG-02、SAV-02、SAV-04、SAV-05、SIM-01、SIM-02、SIM-03、SIM-04、SIM-06、RES-03、CAT-02、CAT-08 |
| [B09](../../scripts/verify-map-building-export-browser.cjs) | 地圖建物及 GLB 匯出 | 2 個情境 | 完整 | MAP-02、MAP-03、MAP-06、EDT-01、EDT-03、EDT-04、EDT-07、SAV-04、GLB-01、GLB-02、GLB-03、GLB-04、GLB-05、CAT-04、ENV-03 |
| [B10](../../scripts/verify-material-catalog-forms-browser.cjs) | 材質管理表單 | — | 完整 | CAT-04 |
| [B11](../../scripts/verify-new-project-browser.cjs) | 新增專案 | 完整 | 完整 | PRJ-01、PRJ-04、MAP-02、SAV-05、GLB-01 |
| [B12](../../scripts/verify-object-settings-browser.cjs) | 物件設定對話框 | — | 完整 | UI-02、PRJ-05、EDT-05、CAT-04、CAT-05、ENV-04 |
| [B13](../../scripts/verify-pathloss-forms-browser.cjs) | 路徑損耗模型表單 | — | 完整 | CAT-05 |
| [B14](../../scripts/verify-planner-dialog-frames-browser.cjs) | 共用對話框版面 | — | 完整 | UI-02 |
| [B15](../../scripts/verify-planner-language-browser.cjs) | 多語系切換 | — | 完整 | UI-01、ENV-04 |
| [B16](../../scripts/verify-planning-goal-dialogs-browser.cjs) | 規劃目標對話框 | — | 完整 | UI-02、CFG-01 |
| [B17](../../scripts/verify-project-map-styles-browser.cjs) | 專案地圖樣式與操作 | 完整 | 完整 | MAP-01 |
| [B18](../../scripts/verify-resource-compatibility-browser.cjs) | 資源與權限相容性 | 完整 | 完整 | AUTH-01、AUTH-03、AUTH-04、AUTH-05、MAP-05、SIM-01、RES-07、CAT-01、CAT-02、CAT-03、CAT-07、CAT-08 |
| [B19](../../scripts/verify-result-heatmap-report-browser.cjs) | 結果熱圖與 PDF 報表 | — | 完整 | UI-02、CFG-02、RES-01、RES-02、RES-04、RES-05、RES-06、RES-07、ENV-03 |
| [B20](../../scripts/verify-ris-catalog-forms-browser.cjs) | RIS 管理表單 | — | 完整 | CAT-03 |
| [B21](../../scripts/verify-scene-identity-browser.cjs) | 場景物件識別與同步 | — | 完整 | PRJ-05、MAP-04、EDT-01、EDT-02、EDT-04、EDT-05、EDT-06、EDT-09、GLB-03、CAT-08 |
| [B22](../../scripts/verify-topbar-management-lists-browser.cjs) | 頂部管理清單 | — | 完整 | UI-02、CAT-01 |

B08 的 PR 情境為 `--request-snapshots`（模擬請求快照）及 `--network-placement`（設備放置）。B09 的 PR 情境為 `--glb-save`（儲存）及 `--glb-preview`（預覽）。每個參數都啟動獨立程序，避免腳本提早返回而漏測。完整回歸每支腳本各跑一次，不帶參數。

## 本機重現

使用 Node.js 22。第一次執行時在專案根目錄安裝相依套件與無頭瀏覽器。

```sh
npm ci
npx playwright install --with-deps --only-shell chromium
```

Linux 主機另需繁體中文字型，Ubuntu 可安裝 `fonts-noto-cjk`。在相同目錄一次執行一組，兩組都會先建置 Angular 開發版。

| 指令 | 用途 |
| --- | --- |
| `npm run test:browser:ci -- pr` | 重現 PR 期間的 10 次執行 |
| `npm run test:browser:ci -- full` | 重現預設分支的 22 次執行 |
| `node --test scripts/browser-ci/ci.test.cjs` | 驗證分組、紀錄遮蔽、報告與安裝失敗處理 |
| `npm run test:browser` | 沿用原有逐支執行指令，使用既有建置，遇到失敗即停止 |

兩組 CI 都使用本機模擬 API。B04 啟動自己的測試伺服器，B06 使用內建樣本。對真實 QA 寫入、外部 OpenAPI 規格驗證與效能驗收另行處理。工作流程只授予儲存庫內容讀取權限，不需要 QA 帳密。

## 判讀測試結果

1. 先看 Actions 執行摘要。失敗或逾時後會繼續跑下一項，這一批最後仍判定失敗。預設每次最多 5 分鐘，逾時後最多再等 5 秒擷取畫面及清理程序。沒有自動重試。
2. 下載該次的 `browser-regression-分組-執行編號-嘗試次數` 附件，解壓縮後開啟 `index.html`。本機報告位於 `browser-regression-results/` 的獨立子目錄。
3. 點擊「執行紀錄」或「截圖」查看失敗情境。若瀏覽器啟動失敗、程序中止或已無頁面可擷取，請查閱錯誤及紀錄。環境安裝或建置失敗時，尚未執行的測試會標示為「未執行」。
4. `results.json` 包含參數、開始時間、耗時、退出碼、錯誤和相對路徑。`junit.xml` 將逾時計為失敗，未執行的項目記為 skipped。`environment.json` 包含版本及提交資訊。執行紀錄與截圖分別在 `logs/` 和 `screenshots/`。

新增或更名測試時，請同步修改[分組清單](../../scripts/browser-ci/suites.cjs)、分組測試及本表。請保留既有 B 編號，並確保新腳本在關閉頁面前呼叫共用截圖工具。附件可能被公開下載，只能使用模擬資料。
