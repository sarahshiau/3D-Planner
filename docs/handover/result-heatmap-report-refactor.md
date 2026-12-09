# 第六批結果、熱圖與 PDF

## 改動前盤點

- 新模擬和歷史結果分別啟用，重複設定協定、範圍、熱圖及結果狀態，啟用時未一併同步熱圖切面高度。
- 熱圖等待 Plotly 與 PNG 時，可能讀到已切換的協定和模式。影像、hover、色條分散更新。
- PDF 收集矩陣時，暫時改動編輯頁的協定、引擎與切面欄位。第一個等待結束後才收集畫面資料。
- 建議安裝標記使用隨機候選點和功率。
- 目前已有報表文件組裝、圖表渲染和 PDF 分頁工具，可沿用並抽出頁面的協調工作。

## 第六批實作

- 新模擬和歷史結果共用啟用流程，同時設定結果快照、可用協定、指標、引擎及切面高度。結果替換時清空上一個任務的標記、快取和報告工作。
- ResultHeatmapData 接收明確的協定、引擎與高度。場景和報告共用矩陣轉換、覆蓋門檻、座標軸與缺值處理。缺值保留 null，v2 map 尺寸與解析度沿用輸入資料。
- LatestResultRender 依序操作同一個 Plotly 畫布。被後續選擇取代的工作在輸出 PNG 前後都檢查有效性，影像、hover 與色條只提交目前的選擇。缺少資料時隱藏舊圖並清空 hover。
- 候選基站與 RIS 標記依目前協定的 chosen 清單和場域位置配對，功率取自運算結果。
- ReportHeatmapBuilder 和 buildReportFieldObjects 組裝報告資料。ReportExportService 負責場景截圖、文件組裝與 PDF 匯出。報告開始時取得固定資料，收集不同協定或切面時使用明確參數。
- 結果替換或離頁時取消報告後續工作，PDF 下載前檢查取消狀態。

## 驗證

| 測試 | 核對內容 |
|---|---|
| 5G、Wi-Fi、雙協定 | 經過模擬提交入口，再儲存並重新開啟歷史結果。檢查協定、預設指標、兩個切面、缺值與圖例名稱。 |
| 快速切換 | 連續切換強度、品質、速率、協定及高度。刻意延遲舊 PNG，確認影像快取、hover 和色條使用目前選擇。 |
| 替換結果 | 舊 PNG 與報告等待中啟用另一份結果，新結果保留目前切面，舊 PNG 無法覆寫，舊報告收到取消狀態。 |
| Path Loss／Ray Tracing | 核對兩種引擎在 1.05 與 3 公尺切面的數值，缺少指標時清空舊圖。 |
| 候選標記 | 不同協定各選擇一個不同位置，確認標記數量及後端功率 31／17。 |
| PDF | 實際下載雙協定 PDF，大小約 1.6 MB。匯出期間切換到 Wi-Fi 與覆蓋模式，報告仍保有開始時的兩種協定矩陣，畫面保留最新選擇。 |
| 程式檢查 | TypeScript、Angular 建置與 13 項程式測試。第四批提交、輪詢與 ID 的瀏覽器回歸通過。 |

瀏覽器驗證使用本機 Chrome 與模擬 API。測試結果和歷史輸入是固定樣本，正式後端資料可用相同流程再核對。

## 重跑

先建置開發版，再執行測試。

```powershell
node node_modules/@angular/cli/bin/ng.js build --delete-output-path=false
node --test scripts/verify-result-heatmap-report.cjs scripts/verify-gis-task-workflow.cjs scripts/verify-gis-regional-division.cjs scripts/verify-scene-identity.cjs
node scripts/verify-result-heatmap-report-browser.cjs
```

瀏覽器測試可透過 PLAYWRIGHT_MODULE 和 CHROME_EXECUTABLE 指定既有 Playwright 與 Chrome。


# 第十二批 GIS 熱圖呈現

熱圖模組管理 Plotly 影像、色條、指標監聽及快取。游標座標換算依已產出的影像方向取樣。本次請求的 PNG 完成且仍是最新請求時，才提交顯示矩陣、游標座標與色條。快取回復使用同一份影像和游標資料。

TypeScript、Angular 開發建置、3 項熱圖 Node 測試及 Chrome 熱圖與 PDF 回歸通過。Chrome 延遲 PNG 回應後快速切換協定、高度與指標，核對等待時無游標資料、最終色條與實際游標數值、影像與快取來源一致。

## 第十三批報表場景截圖

報表截圖模組管理俯瞰與斜視相機、渲染目標、圖層平面、材質和暫存紋理。資源建立後立刻納入清理。在 GPU 回讀或等待下一幀時，取消會結束等待並釋放資源。場景相機及物件可見性在每次同步離屏渲染後還原。

TypeScript、Angular 開發建置、3 項相關 Node 測試及 Chrome 回歸通過。Chrome 驗證 GPU 回讀取消、第二個目標配置失敗、渲染中斷後的資源清理，也實際下載 PDF 並核對匯出快照與畫面選擇各自保留。

