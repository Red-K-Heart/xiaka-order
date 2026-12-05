# product2 商品與庫存欄位更新（261205_v60）

商品總額度改從 product2 讀取，不再使用 Products.Stock_Qty、Products.Reserved_Qty 或 Inventory_Daily 的分流配額。

## 欄位與公式

product2 保留原始11欄，加入已確認的17欄，共28欄；前兩列為英文欄位名稱與中文說明。

| 欄位 | 定義 |
| --- | --- |
| Purchase_Order_Qty | 向加盟工廠下訂的數量 |
| Retained_Reprocess_Qty | 前一日保留／再製量 |
| Actual_Received_Qty | 實際取得貨量；空白沿用下訂量，0覆蓋 |
| Adjusted_Final_Qty | 保留／再製修正後最終數量；空白沿用保留量，0覆蓋 |
| Supply_Subtotal | 兩組替代欄位判斷後相加 |
| Conversion_Factor | 每一銷售單位所需的庫存單位數 |
| Online_Supply_Total | 小結÷換算係數，整數無條件捨去 |
| Online_Order_Gross_Qty | 依取餐日期累計成立訂單量，含贈品與已完成訂單 |
| Index_Cancel_Qty | 顧客取消數量 |
| Operator_Cancel_Qty | 操作人員取消數量 |
| Online_Occupied_Qty | 累計成立量－兩種取消量 |
| Online_Available_Qty | 供應總量－已占用量；保留負數供後台檢查 |
| Business_Date | 該商品供應資料的營業日期 |
| Daily_Product_ID / Daily_Item_Name / Sales_Unit | 引用原有 Product_ID、Item_Name、Unit |
| Inventory_Base_Unit | 下訂、保留、取得、修正四欄共同使用的庫存單位 |

下訂10、保留5、實際取得9、修正後保留3，小結為12。換算係數2時，可供應6份。

## 執行方式

- GAS 商品欄位依標題定位，資料列依商品編號及實際列號定位；允許欄位換序與中間空白列。
- Orders / OrderItems 為訂單數量的來源，product2 的網購與取消數量可重算，避免兩端取消重複回沖。
- 顧客取消以 Order_Audit_Log 的 customerCancelOrder 識別；operator 取消使用既有 updateOrderStatus 稽核。
- 舊取消訂單若沒有來源紀錄，歸入 operator 取消量；總占用量仍按訂單狀態計算。
- 每個品項目前保留一組營業日期與供應量，尚未加入多日供應歷史。切換日期會關閉舊日期的新單，前端會先提示；舊訂單明細仍保留。
- 缺少供應資料、庫存單位或有效換算係數時，不接受新單。後台可保留負的剩餘量，客戶端可訂量最低顯示0。
- 營業設定的數量改由每日庫存區統一調整；原有上下架切換沿用 Status。
- 訂單送出與後台操作沿用 ScriptLock；新訂單明細寫入失敗會移除該新訂單已寫入的列。秒級內部編號若碰撞會拒絕第二筆，顧客查詢編碼規則維持原樣。

## 來源與版本

- index.html、operator.html：以 GitHub main 的 c25102ee0ae57ca6c28e82db07bfb169442b4c34 為基礎。
- code.js：以 Drive 的 code.gs_261122_v59.txt 為基礎；目前沒有直接讀取 GAS 線上編輯器的版本，部署前需與實際版本比對。
- 原 Products 保留供尚未切換的網站使用與復原；新分頁 product2 已另行建立。

## 切換與復原

1. 匯出或複製目前 Google 試算表，備份 GAS 原始碼與目前部署版本。原 Products 與 Inventory_Daily 暫時保留。
2. 補齊 product2 的營業日期、四個來源量、庫存單位與換算係數；只填已知實際值，請勿將缺少資料填成0。
3. 若只想保留預估量，Actual_Received_Qty 與 Adjusted_Final_Qty 留空；需要確認為0時填數字0。
4. 在獨立的測試試算表與 GAS 部署驗收，勿在正式訂單中建立測試資料。將 code.js 內容替換 GAS 既有 Code.gs／後端檔，不要同時新增兩套相同函式。
5. 確認前後端對同一測試部署可讀寫後，安排正式切換。先切換 GAS 後端，再更新前端；切換窗口暫停新訂單，完成後恢復。
6. 驗收商品清單、數量上限、客戶查詢與取消、operator取消、開店上下架及收攤頁；另以桌面與Android檢查。
7. 復原時恢復舊GAS部署及舊版index/operator，繼續使用保留的Products。若新版本已接單，先依Orders/OrderItems核對舊配額，再恢復接單。

本次未部署GAS、未合併GitHub主分支，也未在正式資料建立測試訂單。

## 驗證

執行 `node tests/product2.test.cjs`。16項模擬情境涵蓋替代公式、0與空白、換算缺漏、欄位換序、實際列號、贈品、完成訂單、庫存不足、兩端取消、跨日及失敗回復。兩個HTML的內嵌JavaScript另做語法檢查。

模擬測試不能代替GAS部署驗收與實機操作。Google Sheets原生畫面與Android互動尚未驗證。
