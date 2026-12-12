# 261212_v62 開店盤點同步 product2

問題：原 saveOpening 僅保存 Daily_Settlements、Settlement_Inventory_Counts；product2 維持舊日期與舊貨量，造成開店已完成但可供應量未更新。

修正：同一開店儲存流程，先驗證所有商品編號、換算係數、輸入單位及預期版本，再保存開店／盤點與 product2 供應量。依畫面明示的銷售單位輸入，乘以 product2.Conversion_Factor 轉為庫存單位。

- incoming → Actual_Received_Qty；reserved → Adjusted_Final_Qty，並設定 Business_Date，重算重量單位小結、供應總量與訂單占用／剩餘量。
- 空白不覆蓋既有供應來源；0 明確覆蓋。支援非負小數。輸入的銷售單位及換算係數有變動時，拒絕過期畫面儲存。
- 儲存前驗證非零數量需要有效係數與庫存單位，缺漏時不先標記完成開店。
- 切換日期前保存舊供應快照，新的供應快照沿用 Settlement_Inventory_Counts，不覆蓋實盤 Counted_Qty。
- operator 儲存後重新讀回 product2，逐項核對日期與兩項貨量，成功才提示已同步。未登入／離線僅保留本機草稿，不提示完成寫入。
- 沿用原 ScriptLock、角色驗證與部署網址；直接更新 main，無另建測試分支。

驗證：25項隔離行為情境與 index/operator JavaScript 語法通過，新增開店完整寫入、單位換算、空白／0、小數、缺係數、並行版本與跨日歷史案例。
