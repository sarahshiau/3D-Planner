# 3D 規劃模式後端配合與實機驗收

2026-12-18　依後端 `feature/planning-mode` 的 `24bbe99` 核對。

這 18 項目前沒有確認必須修改的後端程式。前端已用模擬 API 和該分支的 OpenAPI 檢查請求。以下情境需要實際服務、資料庫或運算引擎才能完成端到端驗收。若部署版符合表內預期，可直接結案。

| 順序 | 案例 | 聯測操作與通過條件 | 後端依據 |
| --- | --- | --- | --- |
| 1 | F41　另存保留原結果 | 使用已儲存結果的 A 另存為 B。確認 `POST /api/storeTask` 的 `action=create`、`taskId=""` 取得新 ID。歷史清單同時有 A、B，A 的既有結果可開啟。繼續編輯 B 只更新 B。 | `src/features/task/task.service.js` 中 `create` 新增任務，`storeAsNew` 會改寫原任務。請保留兩者的語意。 |
| 2 | F45　GIS 建物還原 | 儲存旋轉、有底高的多邊形。重開後比對 `historyDetail` 回傳的頂點順序、位置、高度、角度、材質和名稱。再刪光建物儲存，確認 `input.obstacleList` 為空陣列。 | `src/operations/task/childTables.js` 以資料列建立陣列。`src/parsers/db/obstacle.js` 處理外框，形狀 4 需要至少三個有效點。 |
| 3 | F02、F03、F07、F36、F77、F42、F67　無線設備 | 使用 n1、n41 和同站兩支非連號天線。n1 設下行 2145、上行 1955 MHz，功率 250 mW。儲存、重開、運算後比對上下行、功率、天線 ID、型號、增益和固定角度。清單的 `protocol` 須能區分 5G 與 Wi-Fi。 | `src/radio-tables/3gpp.json`、`src/features/task/schemas/computeDuplex.schema.js` 及 `taskInputPayload.schema.js`。 |
| 4 | F24、F43、F44、F68　RIS | 使用同一型號合法配置送出既有與候選 RIS，確認壁掛、吸頂的 `thetaDeg` 分別為 90、180。另以錯配的 `modelId`、`profileId` 確認運算前回傳 422。 | `src/operations/task/libraryEnrichment.js` 已檢查配置所屬型號，`task.service.js` 在運算前檢查參照。 |
| 5 | F25、F53、F60、F61、F66　規劃結果 | 提供一筆含新站與既有站加裝天線的結果。確認 `chosenBsList.plannedBs` 和 `defaultBs[].antenna[]` 保留站號、天線編號和對應的 `candidateId`。另驗 1% 覆蓋，統計值 `coverage=1` 和評估值 `ratio=0.01` 應等價。 | 運算輸出的 `chosenBsList.js`、`fieldStatisticsAnalysis.js` 及 `subfieldStatisticsAnalysis.js`。 |

如有差異，請先記錄部署版本、去識別化的請求與回應，以及重開前後差異。這些資料可用來區分部署版本差異、歷史資料缺漏和需要修正的 API 行為。
