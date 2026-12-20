# v84：30／50 元商品規格

2026-12-20 已更新正式試算表與 GitHub Pages，Apps Script 既有 /exec 部署最終更新為 **174 版**，維持原執行身分及存取設定。

## 規格與資料

保留商品主編號 G001、G002、G003、G005、D002、P001、P002、P003、Q006。Product_Options 新增18筆規格，Option_ID 為商品編號加 _30／_50。其餘8項以原30元份為基準，50元為5/3；P003 大腸保留原50元1.3兩，30元為3/5＝0.78兩。product.Price、Conversion_Factor、上下架與供應日期維持原設定。

Product_Options 依英文 header 讀取。Enabled 為原生核取方塊；每份重量、庫存單位公式依 product 欄名查找，保留商品欄位調動能力。價格不可填30/50字串，請分兩筆數字。

OrderItems.Quantity 為實際包裝份數；新增 Option_ID、Option_Name、Inventory_Unit_Numerator、Inventory_Unit_Denominator、Inventory_Quantity、Inventory_Base_Qty、Inventory_Base_Unit 作成交快照。Inventory_Quantity 是原規格等值，不是包裝數。訂單名稱亦附規格，既有查詢／收據能辨識30元與50元。

庫存依15個整數刻度計算一基準份，避免5/3、3/5加總及取消產生浮點殘值。兩規格共用同商品網購額度，後端在原 ScriptLock 內核對規格、售價、合計及總需求；過期舊客戶端未提供雙價規格時要求重新整理。取消依成交快照回沖，不依後來修改的規格重算。歷史無規格資料每包仍視為原本1份。

維持既有原規格供應總量的取整規則與現場／網購配額政策。現場產品交易保留規格與等值貨量，仍不直接占用網購配額；未額外改造渠道配額。開店與盤點貨量採原規格基準份，非30／50元包裝份數；頁面補上單位說明。

Settlement_Inventory_Counts!F3、G3 的未完成保留／已售量公式改以欄名找出取餐日期、狀態及 Inventory_Quantity，舊明細空白時退回 Quantity。沿用原欄位並擴及現有1036列；讀回1034列結果，無公式錯誤。未增加第二份每日庫存表。

## 網頁

Index：同商品卡顯示30/50及各自加減數量；購物車按商品＋規格分列，共用貨量上限。保留分類合併與動態頁首定位。
Operator：產品計算機分別提供30元／50元商品按鈕；加減與付款明細按規格分列，商品盤點與收支仍獨立儲存。

## 驗證

- 53項既有後端行為及兩份HTML語法、按頁日期請求／草稿、兩帳本獨立、週六時段、分類合併等回歸通過。
- 8組新增行為通過：30元×2＋50元×3＝210元、消耗7基準份；共用額度不足；客戶與Operator取消回沖；大腸3/5；偽造價格／規格及小數包數拒絕；規格改動不影響歷史；現場明細；按需回傳；index共用購物車；Operator計算機。部分組內含多個斷言。
- 原分類獨立函式測試與Operator靜態基準同步適配新增必要單位說明；CSS與版面未改。
- Product_Options 18筆公式、核取方塊及大腸重量讀回正確；Google原生畫面檢查完成，OrderItems新欄位換行可讀。
- 線上index確認8項上架雙價商品各有30／50元選項；雞胗維持原下架，不會出現在顧客商品卡。
- 線上Operator已用管理員登入、顯示按需載入，讀到所有雙價按鈕；實際點雞胗30元與50元，畫面為80元，清除後回0。
- 未提交任何新交易，未變更今天或未來庫存。因現有供應日期為歷史日期，index可訂按鈕保持停用；未宣稱完成真實LINE下單至試算表的端到端交易驗收。
- 未建立日週月分析報表；新增成交欄位可供後續按規格及等值貨量分析。

## 入口

- https://red-k-heart.github.io/xiaka-order/index.html?v=261220_v84
- https://red-k-heart.github.io/xiaka-order/operator.html?v=261220_v84
- https://docs.google.com/spreadsheets/d/1e7UfNG598B523Ux0RjhrbLtE9TfcFLtDsnGhGKZbR4Q/edit?gid=2026122001#gid=2026122001
