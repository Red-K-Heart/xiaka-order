# 副本專用測試版（261205_v60_test）

## 已完成的路徑隔離

- 唯一試算表ID：`1xRVe6mPYppgMSXU6j7-QJHIAEKMG_PB2yMPKnZ7qhjc`。
- 12個後端試算表取得點統一經過 `xiakaTestSpreadsheet_()`，明確使用 `SpreadsheetApp.openById()` 開啟副本。
- 如果把這份程式貼入其他綁定試算表的GAS專案，程式會停止，不會繼續讀寫。
- index與operator移除正式GAS部署網址。兩頁由這個測試GAS提供，用google.script.run呼叫同一測試專案。
- operator仍使用原本Google憑證、Staff_Accounts角色檢查、寫入鎖與重複請求檢查，沒有跳過登入。
- 測試頁使用獨立的瀏覽器暫存名稱，不註冊正式operator的Service Worker；測試index不啟動正式LINE LIFF。
- 這三個檔案必須安裝在副本的Apps Script；直接開GitHub HTML原始碼或本機HTML檔不是測試網頁。

## 目前網址

試算表副本： https://docs.google.com/spreadsheets/d/1xRVe6mPYppgMSXU6j7-QJHIAEKMG_PB2yMPKnZ7qhjc/edit

index與operator尚未部署，現在沒有有效的測試網頁網址。部署後，index使用該次部署的Web App網址，operator使用同網址加上`?page=operator`。請勿使用正式網站網址測試。

## 需由你在Google帳號中完成的操作

目前Google Drive連線能管理試算表，但沒有Apps Script原始碼與部署的操作介面；瀏覽器開啟副本時顯示Google登入頁。因此以下尚未在Google端套用。

### 1. 開啟副本的GAS

從上述副本試算表點「擴充功能 → Apps Script」。把專案命名為「呷喀_product2_測試用」。

必須由副本進入，不要從正式試算表進入。

### 2. 貼入這個資料夾的三個檔案

| 原始檔路徑 | 副本GAS的目的檔案 | 操作 |
| --- | --- | --- |
| test-product2/Code.gs | Code.gs（可能顯示為程式碼.gs） | 取代既有主要後端的完整內容 |
| test-product2/index.html | index.html | 取代現有內容；沒有時按「＋ → HTML」，名稱輸入index |
| test-product2/operator.html | operator.html | 取代現有內容；沒有時按「＋ → HTML」，名稱輸入operator |

開啟GitHub檔案後，用檔案右上角的複製原始碼功能，或點Raw後全選複製，再到GAS貼上。不要複製GitHub網頁的導覽文字。

同一個GAS專案不要同時保留兩份有相同doGet、doPost、saveOrderData_等函式的後端程式。其他既有HTML（例如PrintReceipt）暫時保留。

不需要自己替換前端GAS網址，也不要把試算表網址填入GAS_WEB_APP_URL：測試模板會自動取得本測試專案的部署網址。

### 3. 設定operator的Google登入Client ID

路徑：「Apps Script → 左側齒輪『專案設定』→ 指令碼屬性 → 新增指令碼屬性」。

屬性名稱：`OPERATOR_GOOGLE_CLIENT_ID`

屬性值：`384565693899-acvihnpcsrtpllgoi5kf9b9amks3tb1m.apps.googleusercontent.com`

這個值取自既有operator程式，是Google OAuth Client ID，不是密碼。測試operator會從同一屬性取得Client ID，前後端一致。副本Staff_Accounts中，你的Google Email還必須是啟用帳號，Role為店長或系統管理員，才能修改供應量。

如果出現origin_mismatch、The given origin is not allowed等Google登入錯誤，代表該OAuth Client尚未接受GAS測試頁的實際來源。這項設定在「Google Cloud Console → APIs與服務 → 憑證 → 對應OAuth 2.0用戶端 → 已授權的JavaScript來源」，不是試算表儲存格或GAS網址。

GAS呈現頁面的實際來源需由部署後瀏覽器的錯誤訊息確認，不能預先填成試算表網址或帶有/exec的完整網址。若無該Cloud專案權限，需要由Client擁有者處理；在此之前可先測試index及公式，operator登入尚不能視為驗收通過。

### 4. 執行唯讀連線檢查

儲存所有檔案。從GAS上方函式下拉選單選`verifyTestEnvironment`，按「執行」，依Google畫面完成此測試專案的授權。

執行記錄的spreadsheetId必須是：`1xRVe6mPYppgMSXU6j7-QJHIAEKMG_PB2yMPKnZ7qhjc`。

檢查googleClientIdConfigured為true。還沒有部署時，indexUrl和operatorUrl顯示「尚未部署」是正常結果。此函式只核對連線，不建立測試訂單。

### 5. 建立獨立測試部署

「部署 → 新增部署作業 → 類型選網頁應用程式」。說明填「product2副本測試」。初期自行測試可設「執行身分：我」「誰可以存取：只有我」，依帳號實際提供的選項操作。

按部署後，複製Google提供的網頁應用程式網址。這是index網址；同網址加`?page=operator`是operator網址。

也可再次執行`verifyTestEnvironment`，在執行記錄直接取得indexUrl與operatorUrl。若專案有多筆部署，以剛才部署視窗中的網址為準。

修改程式後，要更新這個測試部署的版本；不要更新正式專案的部署。

### 6. 準備供應數據並驗收

在副本product2選一個已有編號的商品，設定營業日期為當天、上架、下訂量10、保留量5、換算係數2、庫存單位個，實際取得與現場增減先留白。這是測試數據，不代表商品真實單位換算。

若副本該品項當天無既有訂單，總額度為7份。再填實際取得9、現場增減3，總額度變6份。接著測試下單2份、index取消、operator取消及超額拒單。

副本保留原始訂單與設定，當日已有訂單會影響剩餘量；Settings與Business_Calendar的營業時間也會照常限制下單。不要把尚未補齊的換算係數或營業日期當成程式失效。

## 驗證範圍

已驗證副本ID固定、錯誤綁定中止、未部署狀態、兩個HTML模板替換後的JavaScript語法，以及原有16項庫存／訂單隔離回歸情境。未登入Google Apps Script執行或部署；OAuth來源與實際頁面互動尚未驗證。
