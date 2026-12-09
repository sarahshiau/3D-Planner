# 第八批：資源匯入與相容入口

## 現行路由

重構 v2 第 5 批移除了 `/osmscene` 頁面。直接開啟舊網址會走未知路徑規則，已登入者到 `/project/new`，未登入者到 `/login`。`/map-test`、GIS 的 OSM 建物及共用地圖程式均保留。下文記錄第八批當時的狀態。

## 修改前行為（2026-11-30）

- RIS 新增面板及新增配置各自掃描所有工作表，接受 A2～A8 的中文標籤，以 B2～B7、C3、C4 回填配置。編輯配置另用 `RisProfileXlsxService`，只讀第一張表，掃描輻射場型的列／行索引。該掃描將空白轉成 0，可能錯算為 5000 欄、50000 列。新增面板以整張表的 `!ref` 粗略核對元件數，會把說明區算入。
- RIS 範本包含說明欄；輻射場型表頭為 A8，C8 起是欄索引，B9 起是列索引，C9 起是相位。數值 0 有效，空白不可當成索引。現存範本名稱為 `ITRI_RIS_Profile_template.xlsx`。
- 天線新增視窗與 HTTP 上傳已共用 `parseAntennaWorkbookMetadata`，讀 B1／B2，並相容 ANT1_4850、port1_4850／port1-4850 等舊表名。頻率以內容優先，名稱去重形成埠數。實際舊範本 `ITRI_antenna_template_2G04X6B_20240708.xlsx` 有 12 張表、4 個埠、4800～4900 MHz。下載的新空白範本需填值才能上傳。另外的 port/band 表格解析仍有呼叫；後續追蹤發現只把結果寫入 `parsedMeta`，沒有讀取端，確認模板也未使用後才移除。
- 天線預覽優先讀 API rawData，無資料時載入預設 XLSX；`loadDefaultTemplate` 原先重複下載同一檔案兩次。
- GIS 天線預載選 user=default，否則第一筆；放置再按名稱辨識 Wi-Fi／非 Wi-Fi。RIS 預設值及儲存補值在 EditScene 內直接請求 API，空目錄、失敗或無憑證時會套用 mock RIS／profile ID，可能把不屬於目前帳號的 ID 送出。
- 登入保存 `son_auth_state`，另寫 `son_session`、`sessionId`、`window.__sonSession`。AuthService 重載只讀主狀態；RIS 與 GIS 各自讀舊憑證，判定不一致。登出成功由 service 清除；失敗時由 top-bar 清除。
- 受保護網址維持 `/project/new`、`/GLBmap`、`/editscene`、`/osmscene`、`/map-test`、`/result`。未登入導向 `/login`，登入完成導向 `/project/new`。GIS／GLB 缺少啟動資料時返回新建頁。`/result` 沒有記憶體結果時顯示空結果頁，不能從網址還原未保存的結果。空路徑及未知路徑導向新建頁。

## 本批目標

1. 共用 RIS 工作表選取、基本資料與有限的場型矩陣解析；新增、配置新增、編輯使用相同規則。保留 xls／xlsx 及原始檔上傳合約。
2. 集中資源目錄預設選取，空目錄回傳空值，不以測試 ID 補正式專案。保留歷史專案已記錄的有效 ID。
3. 集中登入相容讀取及清理。主狀態優先，舊純憑證不補授權；登出清除全部相容鍵。
4. 保留已宣告路由，逐個測直接進入。刪除前查核程式、模板及路由。

## 實作與資料流

| 入口 | 負責模組與資料流 |
|---|---|
| RIS 面板新增、配置新增、配置編輯 | 視窗 → `RisProfileXlsxService.parse` → `parseRisWorkbook` → 配置基本資料與矩陣；上傳仍將原始檔、SHA-256 及配置欄位交給 RisService 的既有 HTTP 合約。編輯保留使用者目前的文字／角度表單，檔案解析結果供場型使用。 |
| 天線新增及檔案更新 | 視窗／AntennaService → `parseAntennaFileMetadata` → `parseAntennaWorkbookMetadata`；顯示與送出共用埠名稱及頻段規則。預設場型範本改成下載一次。 |
| GIS RIS 預設及儲存補值 | EditScene → `ResourceCatalogService` → 已登入帳號的 RIS／配置 API。純 ID 選取及天線預設規則在 `resource-catalog.util.ts`。目錄成功但為空時回空值；請求失敗直接回報，不取測試資料。 |
| 登入、重載、登出 | AuthService → `auth-storage.util.ts` → 主狀態及舊鍵；RIS、GIS 與路由守衛都只向 AuthService 讀取憑證。主狀態優先，主狀態損壞不回頭使用舊鍵。只有舊憑證時以零權限還原，必須重新登入才能取得授權。 |

RIS 依有效的中文標籤選表，可跳過前置說明工作表；場型表頭可在第 8 列或後方。欄／列索引以實際工作表範圍及連續數值為界，空白終止，0 保留。矩陣內空值或非數值拒絕匯入，最多 1000000 個元件、5000 欄、50000 列；超過索引上限也拒絕，避免截斷資料。面板新增以實際矩陣核對 X 欄、Y 列。

三個 RIS 視窗及天線新增視窗以目前選檔版本判定完成結果；換檔、取消或銷毀後，舊解析不再回填。RIS 目錄快取在登入身分變更時清除，舊帳號的成功或失敗回應都不能覆蓋新目錄。目錄請求有 15 秒上限，儲存補值接受終止訊號。

歷史物件已有 RIS／profile ID 時保留並避免不必要的目錄請求。缺少 RIS 時，原本沒有父型號的 profile 不能任意與新預設配對。空目錄仍可顯示及操作場景物件，但缺少必要 ID 會擋下儲存／模擬，避免序列化時無聲漏掉 RIS；介面會要求先建立或指定型號及配置。

登出一開始即清除本機主狀態、全部相容鍵及 window 憑證，HTTP 仍使用登出前的 sessionId。成功及失敗都保持登出，晚到的舊登入回應不能重新登入。Top-bar 不再另行重複清除。

## 刪除前查核

查核涵蓋 `src` 的 TypeScript、HTML、模板連結、AppModule 宣告、路由、angular.json 及應用程式 tsconfig 入口；再以完整建置與瀏覽器測試核對。

| 移除項目 | 引用及模板證據 |
|---|---|
| `components/modals/pathloss-model-manage-modal/antenna-manage-modal.component.ts` | 無任何 import 或路由指向此路徑。AppModule 宣告與模板 `app-antenna-manage-modal` 都使用另一個 `antenna-manage-modal/` 目錄的正式元件，保留正式版本。 |
| `ris-config-edit-modal.component.html.html` | 與正式 `.html` 檔內容完全相同；templateUrl 只指向正式檔，沒有其他引用。 |
| 天線新增的舊 signature helpers、`parsePatternMeta` 及 `parsedMeta` | 私有 helper 僅在這段舊分支間呼叫；解析結果只有賦值和清空，無讀取端、模板或路由使用。現行 metadata 解析與模板保留。 |
| AntennaService 的 `LEGACY_ANTENNA_MOCK`、mock 上傳／更新／刪除及舊轉換器 | 全專案沒有呼叫端；正式流程均使用 HTTP 方法與現行 DTO 正規化器。 |
| NewProject 的 `pickFirstLocalStorageValue` | 只有方法定義，沒有程式或模板使用；新建頁向 AuthService 讀取憑證。 |

第八批保留了 `/osmscene`、`/map-test`、`/result` 及所有受支援的範本。當時這些入口仍有 AppModule、路由或下載流程使用。

## 驗證紀錄（完成）

- `node scripts/verify-resource-compatibility.cjs`：10 項通過。含實際 RIS 範本、前置說明頁、xls／xlsx、空白／非數值、過大矩陣、新填值天線範本、實際 12 表舊範本、舊表名退回規則、檔案及 SHA 上傳、空目錄、失敗／終止／換帳號、登入相容鍵、重載及登出、晚到檔案解析、範本只下載一次。
- `node scripts/verify-resource-compatibility-browser.cjs`：5 組通過。從實際檔案輸入及確認按鈕驗證天線與 RIS 上傳請求；三個 RIS 視窗都可解析前置說明頁的 XLS，X／Y 不符時拒絕。GIS 空目錄會擋缺 ID 的儲存；已記錄 701／702 的歷史物件保留原 ID。
- 直接網址：六個受保護入口未登入都到 `/login`；登入重載保留主狀態。登入後 `/GLBmap`、`/editscene` 無啟動資料時到新建頁，`/osmscene`、`/map-test` 正常建立畫面，`/result` 無結果時顯示空結果頁。未知路徑到新建頁。舊 `son_session` 可還原為零權限狀態，登出成功或 HTTP 500 都清除所有憑證，重載及再開舊網址不會復活。
- 前批 18 項邏輯測試通過，加本批 10 項共 28 項。Chrome 另回歸場景身分／歷史還原、5G／Wi-Fi／雙協定儲存模擬及任務 ID、結果與熱圖切換、實際 PDF 下載、bbox 切換與逾時、GIS／GLB 匯出及重匯入。場景測試改為明確提供 RIS 目錄 50／配置 51，避免依賴已移除的隱含測試 ID。
- TypeScript `--noEmit` 與 Angular 開發建置通過，仍有既有 CommonJS 套件警告。

瀏覽器使用本機 Chrome 與模擬 HTTP 回應，未連接正式帳號或正式 API。天線舊範本使用專案內實檔；RIS 的舊相容案例是由現存中文範本製成 XLS 並加入前置說明頁，沒有另一份未提供的歷史範本可供比對。未量測大型真實專案的執行效能。
