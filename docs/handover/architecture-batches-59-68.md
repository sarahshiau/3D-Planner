# GLBmap 第 59～68 批重構與驗收

以第 58 批的 GLB 行動終端同步及 Chrome 回歸為基準。以程式責任歸屬和實際操作判定每批結果。

## 第 59 批｜既有基地台

既有基地台與行動終端共用 GLB 位置投影、拖曳提交與複製流程。基地台放置採用場域的既有 5G 頻段設定，主節點對齊模型底部及放置高度。複本取得自己的場域 ID、主節點 ID 和可見 mesh ID，並複製獨立的射頻設定。 [同步模組](../../src/app/features/planner/glb/glb-radio-sync.ts)

用第 58 批建置執行 `node scripts/verify-scene-identity-browser.cjs`，重現面板更新清單後模型未移動。修正後用開發建置 `526815b672bc1b8f` 重跑同一套 Chrome 案例。兩台基地台的面板位置與角度、世界座標拖曳、複製及刪除皆通過。每次有效操作寫入一次，重送或重播為零次，射頻設定及原件和相鄰基地台均經核對。 [案例](../../scripts/verify-scene-identity-browser.cjs)

`node scripts/check-quality.cjs typecheck`、`lint`、`format:check` 及 `node --test scripts/verify-scene-identity.cjs` 通過，場景 Node 測試共 12 項。格式檢查另以 Prettier 修正四個當前工作區已有的格式差異。

全量 `node scripts/check-quality.cjs test` 為 64 項通過、1 項失敗。GIS 網路設定的舊案例預期選擇 5G 時回傳待移除的 Wi-Fi AP，工作區規則回傳空清單。以第 58 批保留的驗證腳本搭配當前 GIS 設定重跑，可獨立重現同一差異。將這項差異列入第 68 批總驗收。 [目前規則](../../src/app/features/planner/project/gis-project-settings.ts) · [舊斷言](../../scripts/verify-gis-task-workflow.cjs)

## 第 60 批｜候選基地台

候選基地台接入共用投影、拖曳與複製，標記和清單以各自的場域與 mesh ID 對應。場域面板接收 GLB 頁面的規劃模式，進入規劃時可編輯候選基地台清單。 [同步模組](../../src/app/features/planner/glb/glb-radio-sync.ts) · [場域面板接線](../../src/app/pages/GLBmap/glbmap.component.html)

用第 59 批建置執行 `node scripts/verify-scene-identity-browser.cjs`，重現切到規劃後候選基地台清單仍缺席。修正後用開發建置 `ad19cc3fb4fd6d83` 重跑。兩個候選標記的面板座標、位置與高度、拖曳、複製及刪除皆通過。每次有效操作寫入一次，重複操作為零次。測試另核對複本的安裝方式以及既有基地台資料與位置。

`node scripts/check-quality.cjs typecheck`、`lint`、`format:check` 及 `node --test scripts/verify-scene-identity.cjs` 通過，場景 Node 測試共 12 項。

## 第 61 批｜既有 RIS

既有 RIS 的場域位置、高度和場景旋轉移到共用同步。位置更新同時維護 `position` 欄位。參數面板使用共用的型號、配置與安裝角度處理，拖曳提交場景角度時保留原本的安裝角度。 [同步模組](../../src/app/features/planner/glb/glb-radio-sync.ts) · [設備設定](../../src/app/features/planner/field/device-settings.ts)

用第 60 批建置執行 `node scripts/verify-scene-identity-browser.cjs`，重現既有 RIS 的清單位置修改後模型未移動。修正後用開發建置 `1260f0dc9482d16e` 重跑。兩個同型同配置 RIS 的場域卡片、子 mesh 右鍵目標、位置與角度、拖曳、複製與刪除皆通過。有效操作各寫入一次，重播為零次，RIS 設定和位置別名均一致。

`node scripts/check-quality.cjs typecheck`、`lint`、`format:check` 及 `node --test scripts/verify-scene-identity.cjs` 通過，場景 Node 測試共 12 項。

## 第 62 批｜候選 RIS

候選 RIS 接入 GLB 共用的標記登錄、場域投影、拖曳提交與複製。場域 ID、主節點 ID、可見 mesh ID 和原有型號、配置及安裝方式隨各自的標記對應。 [同步模組](../../src/app/features/planner/glb/glb-radio-sync.ts)

用第 61 批建置執行 `node scripts/verify-scene-identity-browser.cjs`，重現候選 RIS 清單改位置後標記未移動。修正後用開發建置 `a0da3e1a0b77ddcb` 重跑。兩個候選 RIS 的面板位置、高度、世界座標拖曳、複製與刪除通過。每次有效操作寫入一次，重複操作為零次。切至模擬時隱藏清單項，保留候選標記及資料，回到規劃後原項目重新顯示。切換各零次場域寫入。

`node scripts/check-quality.cjs typecheck`、`lint`、`format:check` 及 `node --test scripts/verify-scene-identity.cjs` 通過，場景 Node 測試共 12 項。

## 第 63 批｜自訂分區

分區位置和長寬、角度由區域同步模組投影，場景拖曳及操作軸透過同一模組提交。角度沿用場域平面度數，投影保持分區底部高度。複本的輪廓、場域 ID 與 mesh ID 各自獨立，保留來源的路損模型。 [區域同步](../../src/app/features/planner/glb/glb-region-sync.ts)

用第 62 批建置執行 `node scripts/verify-scene-identity-browser.cjs`，重現分區清單修改後可見邊界未更新。修正後用開發建置 `2d64f628a4ddc062` 重跑，兩個分區的面板位置、尺寸、角度、拖曳、操作軸、複製與刪除皆通過。可見四角和底部高度符合場域值，有效操作寫入一次、重播為零次。

`node scripts/check-quality.cjs typecheck`、`lint`、`format:check` 及 `node --test scripts/verify-scene-identity.cjs` 通過，場景 Node 測試共 12 項。

## 第 64 批｜觀測區

區域模組接手觀測區的位置、底部高度與可見輪廓。已有矩形子場域配對時，尺寸和旋轉隨同原有場域列提交，複製觀測區時同一次寫入建立獨立的子場域。一般 GLB 觀測區沿用原有欄位和建立方式。 [區域同步](../../src/app/features/planner/glb/glb-region-sync.ts) · [配對資料](../../src/app/services/field-domain-store.service.ts)

用第 63 批建置執行 `node scripts/verify-scene-identity-browser.cjs`，重現觀測區面板位置修改後模型位置沒有更新。修正後用開發建置 `c02e4a8d6bde13b9` 重跑。兩個帶配對的觀測區與既有 GLB 場景案例通過。測試核對可見四角、底部、配對頂點與獨立 ID。面板、拖曳、縮放、旋轉、複製及刪除各一次寫入，重複操作零次，原件與相鄰配對一致。

`node scripts/check-quality.cjs typecheck`、`lint`、`format:check` 及 `node --test scripts/verify-scene-identity.cjs` 通過，場景 Node 測試共 12 項。

## 第 65 批｜選取、拖曳與操作軸

GLB 互動模組管理子 mesh 命中、選取、拖曳、操作軸與屬性編輯目標。GIS 與 GLB 共用手勢的起始、提交及取消；GLB 保有原有拖曳速度與按鍵規則。刪除確認使用場景生命週期，關閉時取消對話框並隔離舊回應。 [GLB 互動](../../src/app/features/planner/glb/glb-object-interaction.ts) · [手勢模組](../../src/app/features/planner/scene/scene-object-gestures.ts)

用第 64 批建置執行 `node scripts/verify-map-building-export-browser.cjs --glb-interaction`，重現換模型後刪除確認仍留在畫面。開發建置 `fb7a70589ee9fad2` 的 `--glb-interaction`、`--glb-scene-retry` 及 `node scripts/verify-scene-identity-browser.cjs` 均通過。切換目標還原未完成的拖曳和操作軸，取消只還原原屬性目標，確認只刪除選定物件。換模型及離頁會關閉舊確認，重播舊按鈕零次寫入。

`node scripts/check-quality.cjs typecheck`、`lint`、`format:check` 與 `node --test scripts/verify-scene-identity.cjs` 通過，場景 Node 測試共 12 項。額外執行完整地圖／匯出瀏覽器套件，GLB 案例與兩路匯出再匯入通過，GIS 歷史障礙物案例等待目前範本已無的 `shape` 控制項而逾時。將此差異列入第 68 批總驗收。

## 第 66 批｜物件放置與專案設定

GLB 放置模組管理工具、候選物件條件、點選表面、模型尺寸與底部對齊，並用既有同步模組登錄物件。專案設定模組套用新建專案資料、模型原始尺寸及放置比例。基地台、天線及分區設定共用現有的資料更新函式。 [物件放置](../../src/app/features/planner/glb/glb-placement.ts) · [專案設定](../../src/app/features/planner/glb/glb-project-settings.ts)

新增 Chrome 案例後，先用第 65 批建置固定現有行為。開發建置 `3da805193e4af225` 的 `node scripts/verify-map-building-export-browser.cjs --glb-placement`、`--glb-interaction`、`--glb-scene-retry` 及 `node scripts/verify-scene-identity-browser.cjs` 均通過。十種工具各登錄一個物件，規劃模式控制候選工具，舞台尺寸沿用專案宣告值。重試後放行舊終端模型載入，新場景新增與清單寫入均為零。

`node scripts/check-quality.cjs typecheck`、`lint`、`format:check` 與 `node --test scripts/verify-scene-identity.cjs` 通過，場景 Node 測試共 12 項。

## 第 67 批｜預覽結果與圖表

GLB 預覽模組在目前操作可發布時組裝結果，預覽呈現模組產生各站速率、加權彙總及四張圖表。畫面從同一份目前結果讀取這些資料。圖表尺寸與釋放由現有的 ECharts 指令處理。 [預覽](../../src/app/features/planner/glb/glb-preview.ts) · [統計與圖表](../../src/app/features/planner/glb/glb-preview-presentation.ts)

先以第 66 批建置執行 `node scripts/verify-map-building-export-browser.cjs --glb-preview` 固定行為，再使用開發建置 `929236f325645bed` 重跑。預覽標示、0／1／20 終端的覆蓋率與達標判定、基站彙總、四張圖表數值及瀏覽器縮放皆通過。失敗可重試，取消後換模型與離頁均為零次結果寫入。該建置亦通過 `--glb-placement`、`--glb-scene-retry` 及 `node scripts/verify-scene-identity-browser.cjs`。

`node scripts/check-quality.cjs typecheck`、`lint`、`format:check` 與 `node --test scripts/verify-scene-identity.cjs scripts/verify-result-sidebar.cjs` 通過，Node 測試共 17 項，含可脫離頁面驗證的圖表及加權統計。

## 第 68 批｜總驗收

第 59～68 批已完成。全量品質檢查以開發建置 `789316750a72b271` 通過，包含 70 項 Node 測試及六組 Chrome 回歸。

### GLBmap 職責盤點

頁面共 966 行，負責接收檔案、掛載畫布、轉交畫面事件、控制面板與對話框、切換模式，以及顯示匯出與預覽狀態。最後一批將場域訂閱、ID 查找、複製、刪除、場域異動投影和拖曳回寫移至同步模組。相機重新取景由場景模組處理。 [頁面入口](../../src/app/pages/GLBmap/glbmap.component.ts) · [同步模組](../../src/app/features/planner/glb/glb-field-scene-sync.ts)

| 職責 | 實作位置 |
| --- | --- |
| 場域 ID、mesh ID、物件查找與雙向投影 | [場域與場景同步](../../src/app/features/planner/glb/glb-field-scene-sync.ts)、[障礙物](../../src/app/features/planner/glb/glb-obstacle-sync.ts)、[無線物件](../../src/app/features/planner/glb/glb-radio-sync.ts)、[區域](../../src/app/features/planner/glb/glb-region-sync.ts) |
| 選取、拖曳、操作軸與刪除確認的生命週期 | [物件互動](../../src/app/features/planner/glb/glb-object-interaction.ts) |
| 放置工具、模型生成及專案尺寸 | [放置](../../src/app/features/planner/glb/glb-placement.ts)、[專案設定](../../src/app/features/planner/glb/glb-project-settings.ts) |
| 預覽啟動與取消、資料與統計圖表 | [預覽](../../src/app/features/planner/glb/glb-preview.ts)、[圖表](../../src/app/features/planner/glb/glb-preview-presentation.ts) |
| 場景掛載、相機、匯入及資源釋放 | [場景生命週期](../../src/app/features/planner/glb/glb-scene-runtime.ts) |

### 本機品質檢查

環境沒有 `npm` 指令，直接執行 `package.json` 的 `check` 指令內容 `node scripts/check-quality.cjs`。TypeScript、Angular 嚴格範本、Lint、格式及開發建置 `789316750a72b271` 通過。修正純 5G 專案的 Wi-Fi AP 規則後，Node 全量 70 項通過。 [網路設定測試](../../scripts/verify-gis-task-workflow.cjs#L313) · [歷史資料測試](../../scripts/verify-map-building-export.cjs#L92)

`node --test scripts/verify-scene-identity.cjs scripts/verify-result-sidebar.cjs` 共 20 項通過。GLB 訂閱、投影、回寫、刪除、重複操作與解除訂閱可使用 Babylon NullEngine 驗證。專案設定和預覽新增無頁面案例，核對模型尺寸與專案宣告尺寸的優先順序、表單修改時的放置比例，以及過期或被取代的預覽讀取與發布皆為零次。 [場景、設定與預覽測試](../../scripts/verify-scene-identity.cjs) · [圖表測試](../../scripts/verify-result-sidebar.cjs)

### Chrome 回歸

以相同開發建置逐支執行六個瀏覽器腳本。GLB 匯入、十種工具放置、物件編輯與生命週期、預覽與圖表、成功及失敗的匯出、匯出再匯入，以及 GIS／GLB 往返隔離均通過。匯出再匯入比對了索引、巢狀世界座標與包圍盒。 [地圖與匯出](../../scripts/verify-map-building-export-browser.cjs) · [場景操作與路由切換](../../scripts/verify-scene-identity-browser.cjs)

新增 `node scripts/verify-map-building-export-browser.cjs --glb-export-lifecycle`，在前一個建置 `2d89f2b8b625cdb7` 重現重載後匯出按鈕被舊工作鎖住。修正後，匯出狀態依當前場景追蹤。舊工作在重載或離頁後的失敗不會提示，重載後正在執行的新匯出維持鎖定並能完成下載。 [匯出入口](../../src/app/pages/GLBmap/glbmap.component.ts#L424) · [重載及離頁測試](../../scripts/verify-map-building-export-browser.cjs#L243)

| 指令 | 結果 |
| --- | --- |
| `node scripts/verify-scene-identity-browser.cjs` | 通過。涵蓋身分、回寫、複製及刪除。GIS 進入 GLB 時會釋放舊 GIS 場景，GLB 返回歷史 GIS 時會釋放舊 GLB 場景並停止渲染，兩個方向的場域和結果各自獨立。 |
| `node scripts/verify-resource-compatibility-browser.cjs` | 通過。涵蓋相容入口、登入、資源匯入及歷史 RIS ID。 |
| `node scripts/verify-gis-backend-acceptance-browser.cjs` | 通過。以本機測試 API 回應驗證請求與熱圖。 |
| `node scripts/verify-map-building-export-browser.cjs` | 通過。以表單值核對既有障礙物形狀，另核對編輯後形狀與原件一致。歷史 OSM、基本障礙物、景觀與兩路匯出再匯入均通過。 [形狀測試](../../scripts/verify-map-building-export-browser.cjs#L1338) |
| `node scripts/verify-gis-task-workflow-browser.cjs` | 通過。涵蓋協定請求、儲存與模擬、既有 RIS、設備面板、切換到純 5G 移除 AP、側欄、運算條件與離頁確認。 [網路切換案例](../../scripts/verify-gis-task-workflow-browser.cjs#L734) |
| `node scripts/verify-result-heatmap-report-browser.cjs` | 通過。涵蓋本機熱圖備援、三種協定、延遲渲染、報告資源釋放及 PDF 下載。 [目前成功提示](../../src/app/pages/EditScene/EditScene.component.ts#L384) |

### 純 5G 專案的 Wi-Fi AP

依確認恢復第 58 批的規則。從雙協定切到純 5G 時，確認後才移除 Wi-Fi AP 的場域列和場景模型，取消則還原原本的網路與物件。純 5G 歷史專案重開時會略過舊存檔中的 AP，包含早期混存在基地台清單的 Wi-Fi 列。Wi-Fi 和雙協定專案保留 AP。 [網路切換](../../src/app/features/planner/project/gis-project-settings.ts#L141) · [歷史資料](../../src/app/features/planner/project/gis-project-history.ts#L105)

修正前，`node --test --test-name-pattern 'GIS project settings preserve|excludes persisted Wi-Fi' scripts/verify-gis-task-workflow.cjs scripts/verify-map-building-export.cjs` 重現切換未列出 AP 與歷史讀取帶回 AP 兩個問題。修正後兩項通過。Chrome 已比對確認後的場景模型、清單和儲存請求。 [Chrome 網路切換案例](../../scripts/verify-gis-task-workflow-browser.cjs#L734)
