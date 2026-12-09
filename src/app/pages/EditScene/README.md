# EditScene — 主場景頁面

路由：`/editscene`（應用預設入口）

`EditScene.component.ts` 協調 GIS 編輯與結果畫面。地圖由共用 `MapPickerComponent` 選取，`GisProjectOpen` 載入編輯場景。

## 子元件（components/ 子目錄）

| 元件 | 功能 |
|---|---|
| `banner/` | 頂部工具列（模式切換、分布圖控制、存檔匯出） |
| `left-sidebar/` | 左側工具面板（物件類型選擇） |
| `right-sidebar/` | 右側結果面板（模擬結果、觀測區分析） |
| `panels/edit-field-panel/` | 場域物件清單面板（obstacle / bs / ris / ue 等） |
| `panels/edit-task-panel/` | 任務設定面板（規劃模式、目標門檻） |
| `panels/edit-file-panel/` | 檔案面板（天線/材質/路損/RIS 管理入口） |

## 共用型別

| 型別 | 說明 |
|---|---|
| `RightPanelType` | 右側面板選項，位於 `models/editor-panel.model.ts` |
| `LeftToolType` | 左側工具選項，位於 `models/editor-panel.model.ts` |

## 使用到的主要 Services

- `FieldDomainStoreService` — 讀寫所有場域物件狀態
- `MapPreviewService` — 生成 BabylonJS 3D 場景
- `ResultDataService` — 切換 edit/result 視圖、儲存結果
- `ProjectDraftService` — 讀取新建專案傳遞的 committedMap
- `GisTaskWorkflow` — 協調儲存、模擬及歷史結果的 HTTP 請求

## 座標系注意事項

本專案使用兩種座標系，互轉邏輯在 `utils/field-coordinate.util.ts`：

- **SceneCoord3D**：BabylonJS 場景空間（中心為原點，Y 軸向上）
- **MathCoord3D**：後端 / 場域數學空間（左下角為原點，Z 軸為高度）

場域物件的位置存入 `FieldDomainStore` 和送出 API payload 前，需注意使用哪個座標系。
