# 第七批地圖、建物與模型匯出

## 改動前盤點

- 地圖框選只更新待確認 bbox，按確認才生成預覽。預覽使用請求編號排除舊回應，但框選變更未取消載入，同一個可變座標原點仍用於非同步完成後的建物轉換。小於 20 公尺的範圍變更可能沿用舊場景。
- OSM 依序呼叫本機與三個備援端點，只有伺服器查詢設定逾時。前端 HTTP 和地圖圖片未設等待上限。預覽失敗時已建立的根節點與貼圖可能留下。
- 建物來源是帶 building 標籤與 geometry 的 OSM way。高度先讀 height，再讀 building:levels 乘 3，最後使用 12 公尺。移除結尾重複點，以地板矩形裁切，面積小於 0.5 平方公尺時略過。場景保留裁切後的 footprint、OSM ID、原始經緯度範圍、材質衰減與長寬角度。
- GIS／GLB 都等待場景就緒、暫換匯出材質、呼叫 Babylon GLB 匯出、下載並還原材質。GIS 排除射線與 gizmo，GLB 另排除 picking ground 和 highlight。材質準備本身若中途失敗，原流程無法取得還原函式。

既有建物入口以單一 way 輪廓為樣本，沿用多邊形裁切與 earcut 擠出。驗收使用矩形、跨邊界建物、缺少高度與凹形建物。

## 第七批實作

- MapPreviewLoad 持有當次預覽的取消訊號及資產。變更 bbox、取消和離頁時終止上一個工作，完成後確認仍屬於目前請求。小範圍變更也使用實際 bbox，不再沿用 20 公尺內的舊預覽。
- MapPreviewService 固定當次座標原點，取消或失敗時釋放根節點與拼接貼圖。前端單個 OSM 端點最多等待 15 秒，整次地圖生成上限 60 秒。保留本機及三個備援端點，耗盡後交由畫面重試。
- OsmBuildingParser 只轉換資料，MapGeneratorService 負責建立 mesh 和材質。保留 OSM ID、裁切後 footprint、原始經緯度範圍、長寬角度與衰減。有效 height 優先，否則使用有效樓層數乘 3，兩者都缺少時使用 12 公尺。
- GlbSceneExportService 集中匯出及還原，保留 GIS／GLB 各自的輔助物件排除規則。匯出或材質準備失敗都會還原。共用幾何的建物暫用獨立幾何烘焙頂點色，結束後回到原幾何，PBR 複製出來的貼圖也會釋放。
- GLB 載入保留原始父子階層及匯入器的座標轉換，移除額外 X 軸鏡射。重新匯入的世界位置與匯出前一致。

## 驗證紀錄

| 樣本 | 結果 |
|---|---|
| 快速切換 A → B → 小幅移動 B | A 的請求收到取消。釋放延遲回應後，仍是 B。小於 20 公尺的變更也載入精確的新 bbox，場景只有一個地圖根節點。 |
| 逾時 | 程式測試推進 15 秒計時，確認使用備援端點。Chrome 模擬四個端點均回 504，確認失敗後根節點為 0，使用相同 bbox 重試後恢復。 |
| 建物 | 測跨邊界矩形、跨邊界凹形輪廓、範圍外建物、重複點、無效幾何、缺高度與樓層補值。場景與場域清單核對三棟建物，高度 9／9／12 公尺，凹形保持六個頂點。模型底部為 0，放大高度仍貼地。 |
| GIS 匯出再匯入 | 實際下載 GLB，透過上傳入口重新開啟。含平移和旋轉父節點的物件，其三軸世界邊界、頂點數及索引數一致。 |
| GLB 匯出再匯入 | 對已載入的模型再匯出、再上傳，核對相同幾何和位置，並檢查輔助地板未匯出。 |
| 匯出失敗 | 在兩個編輯頁刻意讓序列化失敗，確認忙碌狀態結束，原材質、貼圖、幾何及頂點色相同。程式另測材質準備中途失敗，確認已改動部分也還原。 |
| 回歸 | TypeScript、Angular 建置與 18 項程式測試通過。GIS／GLB 物件操作、歷史還原、專案切換，以及第六批結果、熱圖和實際 PDF 下載回歸通過。 |

瀏覽器測試使用本機 Chrome 和固定 OSM／API 回應，GLB 使用實際 Babylon 匯出及載入。建物樣本涵蓋既有 way 輪廓入口。大型真實地圖的效能尚未量測。

## 重跑

```powershell
node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit
node node_modules/@angular/cli/bin/ng.js build --delete-output-path=false
node --test scripts/verify-map-building-export.cjs scripts/verify-result-heatmap-report.cjs scripts/verify-gis-task-workflow.cjs scripts/verify-gis-regional-division.cjs scripts/verify-scene-identity.cjs
node scripts/verify-map-building-export-browser.cjs
```

瀏覽器測試可用 PLAYWRIGHT_MODULE 與 CHROME_EXECUTABLE 指定既有安裝路徑。

