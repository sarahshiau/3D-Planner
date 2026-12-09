# 重構 v2 驗收紀錄

五批依序通過 `node scripts/check-quality.cjs`。最終一次涵蓋 TypeScript、Angular 模板、lint、格式、development 建置、76 項 Node 測試及 6 組 Chrome 回歸。Chrome 使用本機應用、固定樣本與受控的 API 回應。

| 批次 | 修改位置 | 驗收結果 |
|---|---|---|
| 1 規劃目標與 GIS PDF | [目標判定](../../src/app/features/planner/result/result-panel.builder.ts)、[GIS 報告快照](../../src/app/features/planner/result/gis-report-snapshot.ts) | 先重現 20% 和 99% 均顯示 96.5% 達標，再以實際結果判定。實際匯出 20%、99% 與缺指標三份 PDF，核對第 4 頁與目標卡。0% 為有效結果，95% 達標，5G 與 Wi-Fi 分開取值。 |
| 2 分離結果職責 | [結果資料來源](../../src/app/features/planner/result/result-panel-data-source.ts)、[格式相容讀取](../../src/app/features/planner/result/result-panel-input.ts)、[達標規則](../../src/app/features/planner/result/planning-goal-metrics.ts)、[圖表組裝](../../src/app/features/planner/result/result-sidebar-charts.ts) | 固定的新、舊 API 格式樣本在改動前後的結果卡、分析、圖表輸入與報告快照一致。GIS → GLB → 歷史 GIS 切換維持專案結果隔離。 |
| 3 集中結果程式 | [結果功能目錄](../../src/app/features/planner/result/) | 集中 20 個結果專用檔案，更新引用。掃描 231 個 TypeScript 檔案，結果模組無頁面依賴，搬移前後只有同一組既有的天線編輯／管理視窗循環。結果頁、GLB 預覽、GIS PDF 通過回歸。 |
| 4 分離預設值與樣本 | [任務相容預設值](../../src/app/features/planner/project/task-payload-defaults.ts)、[GLB 專案設定](../../src/app/features/planner/glb/glb-project-settings.ts)、[請求回歸](../../scripts/verify-gis-task-workflow-browser.cjs) | 5G、Wi-Fi、雙協定各 8 筆 Chrome 儲存或模擬請求，以及帶偏移座標和自訂求解器的歷史樣本 2 筆請求，前後完整 JSON 一致。空結果仍無法判定。舊格式還原與 GLB 路損預設通過。 |
| 5 移除舊 OSM 頁面 | [路由](../../src/app/app-routing.module.ts)、[瀏覽器路由回歸](../../scripts/verify-resource-compatibility-browser.cjs) | 已登入直開 `/osmscene` 實際到 `/project/new`，未登入實際到 `/login`。`/map-test` 顯示 Leaflet 地圖與 Babylon 畫布，GIS 凹多邊形 OSM 建物載入及歷史還原通過。`/editscene`、`/GLBmap`、`/result` 通過回歸。 |

## 95% 覆蓋率的畫面與 PDF

| 運算結果 | 右側目標卡 | 實際匯出的 GIS PDF |
|---|---|---|
| 99% | 覆蓋率 = 99%，達標 | 覆蓋率 = 99%，達標 |
| 20% | 覆蓋率 = 20%，未達標 | 覆蓋率 = 20%，未達標 |
| 完成但缺少覆蓋率 | 覆蓋率 = —，無法判定 | 覆蓋率 = —，無法判定 |

增補案例位於 [結果資料回歸](../../scripts/verify-result-sidebar.cjs) 和 [目標卡及 PDF 瀏覽器回歸](../../scripts/verify-result-heatmap-report-browser.cjs)。完整檢查包含這些案例。
