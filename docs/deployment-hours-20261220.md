# 2026-12-20 營業時間與 Index 聯絡連結部署紀錄

- Index 地址新增 Google 地圖外連，另開分頁並設 noopener noreferrer；頁面底部加入 mailto:brachium1881@gmail.com。
- 線上 index.html blob 已核對為 66ad87b0ac8758398488bd000367dd22eebffbb1，與本次 GitHub 提交一致。
- Settings.Business_Days 改為 MON,TUE,WED,THU,FRI,SAT；平日 Pickup_Start_Time=16:00，結束=21:00；新增 Saturday_Pickup_Start_Time=17:00。
- 線上預訂開放時間仍為 06:00–22:00，停用取餐時段維持原值；未將營業時間直接當成預訂開放時間。
- Apps Script 編輯器現用程式未包含 V78 getOperatorScopedSnapshot_。為避免覆蓋現有部署內容，本次僅以編輯器讀取全文為基礎，加入週六 pickupStart 分支；貼回後完整內容逐字核對相符再儲存。
- 原正式部署 169（V77）已更新為 GAS 170，說明：261220_hours 平日16-21、週六17-21、週日公休；保留既有功能，維持測試。原 /exec 網址、執行身分、存取權限均沿用。
- 注意：GitHub main code.js 仍含 V78 按需讀取實作並另加入同一週六規則；GAS 170 是 V77 基礎的最小營業時間修正，不代表 V78 按需讀取已部署。
- 驗證：Index 與後端 JavaScript 語法；兩個連結的 href；平日、週六、週日、特殊日期覆寫、全店暫停共5項邏輯測試；正式 storeSettings API 在2026-12-20週日回覆 isOpenDay=false、acceptingOrders=false，營業日不含 SUN。週六邏輯以測試環境驗證，未調整正式日期或建立模擬訂單。
