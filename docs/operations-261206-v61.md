# 261206_v61 每日貨量與收款

沿用 product2、Daily_Settlements、Settlement_Inventory_Counts、Expenses，不新增重複帳本。

- product2 的 Supply_Subtotal 中文名稱為重量單位小結；Conversion_Factor 右側新增唯讀 Conversion_Unit_Note，依係數、庫存單位與銷售單位組成，例如 2 兩／份。
- 儲存每日供應量時，以營業日期＋商品編號保存在 Settlement_Inventory_Counts 的新增欄位；切換日期先保存舊日期，日結時更新該日期供應快照。Counted_Qty 為收攤實盤，不以網購剩餘量代入。
- Cash_Sales_Amount 與 Line_Pay_Sales_Amount 為退款前手動收款總額，退款分欄記錄，不能將已扣退款的數字再輸入收款欄。
- 應有現金＝開店備用金＋現金收款－現金退款－錢櫃現金支出＋補入－取出。LINE Pay 不進錢櫃；補入與取出不算營收或費用。
- Expenses.Payment_Source 使用錢櫃現金、LINE Pay、其他；支出只填一次，錢櫃支出由明細計算。舊明細不猜付款來源，修改時要求確認。
- 銷售淨收入＝現金收款＋LINE Pay 收款－兩種退款；不是利潤，也不是銀行實際入帳額。未串接 LINE Pay API 或自動對帳。
- Counted_Cash 草稿可空白；結算必須確認，無現金填0。Cash_Difference 為試算表公式，未有新版 Expected_Cash 的歷史列沿用舊計算。
- operator 未登入／未連線為藍灰色，驗證／載入中為琥珀色標頭，成功登入且讀取資料後回到原暖棕色。自動刷新失敗回到未連線色。

驗證：21項隔離行為情境，另檢查 index/operator JavaScript 語法；無正式測試訂單或付款交易。正式接單保持 CLOSED。更新前試算表副本：1KHMD7-Ft5QSH6xdPIw77YVTe0DbyVehYwvaie2vyBPU。
