# 第十七批 GIS 整體驗收

## 本機回歸

TypeScript 型別檢查、Angular 開發建置和 35 項 Node 測試均通過。Chrome 的任務流程、地圖與模型匯出、資源相容性、熱圖與報表、場景物件五組回歸均通過。瀏覽器比對 5G、Wi-Fi 與雙協定的實際 HTTP 請求，使用本機模擬後端回應。`EditScene.component.ts` 共 18,892 行。

## 大型場景

固定樣本包含 216 棟六點輪廓建物、48 個基本障礙物及兩張 64 × 64 熱圖。兩份 Angular 開發建置使用同一台機器、Chrome SwiftShader 與 1,024 × 720 視窗，各進出三次。每次暖機後取 48 個 Babylon 幀間隔，執行 25 次物件拖曳提交，組裝一次儲存資料，再從 SINR 切到 RSRP。下表為三次量測的中位數。幀間隔及拖曳所列的 P95 先在每次開啟內計算。

| 量測 | 第 14 批留存建置 | 第 16 批建置 |
| --- | ---: | ---: |
| 場景幀間隔 P95 | 20.2 ms | 20.4 ms |
| 拖曳提交 P95 | 0.2 ms | 0.3 ms |
| 快照擷取及儲存資料組裝 | 21.0 ms | 15.7 ms |
| SINR 切換至 RSRP 並完成下一幀 | 110.1 ms | 119.8 ms |

每次 25 次拖曳均寫入 25 次。兩份建置每次均量到 1 個場景、266 個 mesh、266 個幾何、267 個材質、4 個紋理與 6 個有效場景指標觀察器。六次離頁後這些計數皆為零。熱圖切換的單次量測介於 93.3 至 203.9 ms，本表只描述本機兩份建置的結果。

```powershell
$checks = Get-ChildItem -LiteralPath scripts -Filter 'verify-*.cjs' | Where-Object { $_.Name -notlike '*-browser.cjs' }
node --test $checks.FullName
node scripts/measure-gis-scene-browser.cjs .angular/batch17-baseline/digital-twin-ui dist/digital-twin-ui
```

量測指令可傳入任意兩個 Angular 開發建置目錄。瀏覽器使用 Playwright，可透過 `PLAYWRIGHT_MODULE` 和 `CHROME_EXECUTABLE` 指定已安裝的路徑。

## 測試後端

2026-12-01 使用已確認的後端，以固定 GIS 場域逐一驗證 5G、Wi-Fi 與雙協定。`storeTask` 的 `create`、`update`、`storeAsCopy`，以及 `simulation`、`progress`、`completeCalcResult`、`getHeatmap`、`storeResult`、`historyDetail` 均回 HTTP 200。三組進度皆達 100%，儲存後以 `historyDetail` 讀回同一任務與 `result = 1`。

`update` 沿用原專案 ID。`storeAsCopy` 取得獨立 ID，該後端的 `simulation` 回傳同一副本 ID。進度、結果、熱圖與結果儲存皆使用這個模擬 ID。下表列任務 ID 的 UUID 部分。熱圖尺寸及有效值來自前端實際渲染使用的矩陣。

| 協定 | 專案 ID | 副本／模擬 ID | 已渲染的熱圖 |
| --- | --- | --- | --- |
| 5G | `14b6c22a-eadb-45ef-a25b-b26a30486726` | `7b580ab2-d66f-4c12-9a9f-027eb7c125da` | 5G 56 × 56（3136 格） |
| Wi-Fi | `6e5c22b6-aa0a-4783-ab84-2e109023b36b` | `be18b42d-8431-4e74-accc-d0b5e12d5876` | Wi-Fi 56 × 56（3136 格） |
| 5G + Wi-Fi | `62ea2652-f14e-47bf-a0f7-b589cca2930d` | `f597d7c7-c0ed-4257-89f5-1bc867741e12` | 5G 56 × 56（3136 格），Wi-Fi 56 × 56（3136 格） |

後端驗收腳本從本機開發建置開啟登入頁。登入後會建立具名專案，放置協定所需的設備及行動終端，更新場域、儲存模擬副本、提交運算並讀取進度、結果和熱圖。驗證熱圖呈現後會儲存結果，再從歷史明細讀回。輸出包含測試專案名稱、任務 ID、熱圖尺寸與已驗證的端點。

```powershell
$env:GIS_ACCEPTANCE_API_ORIGIN = 'https://已確認的測試後端'
node scripts/check-gis-backend-browser.cjs 5G
```

測試帳號需具備建立專案和所選協定的權限。Wi-Fi 和雙協定分別傳入 `WiFi` 或 `5G+WiFi`。地圖瓦片與建物查詢使用固定本機樣本，所有規劃 API 都送往指定環境。腳本驗證可執行 `node --test scripts/verify-gis-backend-acceptance-browser.cjs`，此測試使用本機 HTTP 伺服器。
