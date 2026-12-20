
/**
 * ============================================================
 * 1. 網頁應用程式進入點
 * ============================================================
 */
function doGet(e) {
  // ============================================================
  // GitHub Pages API：提供前端讀取 Google Sheets 資料
  // ============================================================
  if (e && e.parameter && e.parameter.api) {

    var apiName = e.parameter.api;
    var callback = e.parameter.callback || "";

    // JSONP callback 名稱安全檢查
    if (!/^[A-Za-z_$][0-9A-Za-z_$\.]*$/.test(callback)) {
      return ContentService
        .createTextOutput("Invalid callback")
        .setMimeType(ContentService.MimeType.TEXT);
    }

    var result;

    try {

      if (apiName === "operatorPoll") {
        result = operatorPollResponse_(e.parameter.state, e.parameter.mode, e.parameter.part);

      } else if (apiName === "products") {
        result = getProductsForFrontend();

      } else if (apiName === "catalogRules") {
        result = getCatalogRules();

      } else if (apiName === "storeSettings") {
        result = getStoreSettings();

      } else if (apiName === "submitOrder") {

        var orderData =
          e.parameter.data
            ? JSON.parse(e.parameter.data)
            : null;

        if (!orderData) {
          result = {
            status: "error",
            message: "沒有收到訂單資料。"
          };
        } else {
          result = submitOrderData(orderData);
        }

      } else if (apiName === "orderStatus") {

        var orderId =
          e.parameter.orderId || "";

        var phone =
          e.parameter.phone || "";

        result =
          getOrderStatus(
            orderId,
            phone
          );

      } else {
        result = {
          success: false,
          message: "未知的 API: " + apiName
        };
      }

      var jsonpPayload = JSON.stringify(result).replace(/</g, "\\u003c");
      return ContentService
        .createTextOutput(
          callback + "(" + jsonpPayload + ");"
        )
        .setMimeType(ContentService.MimeType.JAVASCRIPT);

    } catch (error) {

      var errorResult = {
        success: false,
        message: error.message
      };

      var errorJsonpPayload = JSON.stringify(errorResult).replace(/</g, "\\u003c");
      return ContentService
        .createTextOutput(
          callback + "(" + errorJsonpPayload + ");"
        )
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
  }

  var page = (e && e.parameter && e.parameter.page)
    ? e.parameter.page
    : '';

  /**
   * 80mm 收據列印頁
   */
  if (page === 'print') {

    var template = HtmlService.createTemplateFromFile('PrintReceipt');

    var orderId = (e && e.parameter && e.parameter.order_id)
      ? e.parameter.order_id
      : '';

    var receiptData = null;

    try {

      if (typeof getOrderDetailsForReceipt === 'function') {
        receiptData = getOrderDetailsForReceipt(orderId);
      }

    } catch (err) {

      Logger.log(
        "⚠️ 呼叫 getOrderDetailsForReceipt 失敗: " +
        err.toString()
      );

    }

    if (receiptData) {

      template.order = receiptData;
      template.items = receiptData.items || [];
      template.normalItems = receiptData.normalItems || [];
      template.vegItems = receiptData.vegItems || [];

    } else {

      template.order = {
        Order_ID: orderId || '無效編號',
        order_id: orderId || '無效編號',
        Customer_Name: "查無資料",
        customer_name: "查無資料"
      };

      template.items = [];
      template.normalItems = [];
      template.vegItems = [];
    }

    return template
      .evaluate()
      .setTitle(
        '80mm 列印收據 - ' +
        (orderId || '列印')
      )
      .setXFrameOptionsMode(
        HtmlService.XFrameOptionsMode.ALLOWALL
      );
  }

  /**
   * 一般顧客點餐頁
   */
  return HtmlService
    .createHtmlOutputFromFile('index')
    .setTitle('呷喀煙燻滷味 - 線上點餐')
    .setXFrameOptionsMode(
      HtmlService.XFrameOptionsMode.ALLOWALL
    );
}


/**
 * ============================================================
 * 2. index.html 專用
 *
 * index.html 呼叫：
 *
 * google.script.run.submitOrderData(payload)
 *
 * ============================================================
 */
function submitOrderData(data) {

  return saveOrderData_(data);
}


/**
 * ============================================================
 * 3. 舊版函式相容
 *
 * 如果其他程式仍呼叫：
 *
 * submitOrderToSheet(data)
 *
 * 仍然可以正常運作。
 *
 * 實際寫入仍統一交給 saveOrderData_()
 * ============================================================
 */
function submitOrderToSheet(data) {

  return saveOrderData_(data);
}


/**
 * ============================================================
 * 4. 統一訂單寫入核心
 * ============================================================
 */
function saveOrderData_(data) {

  var lock = LockService.getScriptLock();

  try {

    /**
     * 避免同時間多筆訂單同時寫入造成資料衝突
     */
    lock.waitLock(10000);

    data = data || {};

    var ss = SpreadsheetApp.getActiveSpreadsheet();

    /**
     * --------------------------------------------------------
     * 4-1. 建立訂單編號
     * --------------------------------------------------------
     */
    var now = new Date();

    var orderId =
      "ORD" +
      Utilities.formatDate(
        now,
        "Asia/Taipei",
        "yyyyMMddHHmmss"
      );

    var timestamp =
      Utilities.formatDate(
        now,
        "Asia/Taipei",
        "yyyy-MM-dd HH:mm:ss"
      );

    var todayStr =
      Utilities.formatDate(
        now,
        "Asia/Taipei",
        "yyyy-MM-dd"
      );


    /**
     * --------------------------------------------------------
     * 4-2. 讀取前端資料
     *
     * 支援 index.html 目前使用的 camelCase
     * 同時支援資料庫原本使用的欄位名稱。
     * --------------------------------------------------------
     */

    var lineUid = getInputValue_(
      data,
      [
        "lineUserId",
        "Line_UID",
        "LINE_UID",
        "line_uid"
      ],
      ""
    );

    var customerName = getInputValue_(
      data,
      [
        "customerName",
        "Customer_Name",
        "customer_name"
      ],
      ""
    );

    var rawPhone = getInputValue_(
      data,
      [
        "customerPhone",
        "Customer_Phone",
        "customer_phone"
      ],
      ""
    );

    /**
     * 清理電話
     */
    var phone = String(rawPhone || "")
      .trim()
      .replace(/^'/, "")
      .replace(/[\s-]/g, "");

    /**
     * Google Sheet 強制文字格式
     * 保留電話前面的 0
     */
    var formattedPhone = phone
      ? "'" + phone
      : "";


    var pickupDate = getInputValue_(
      data,
      [
        "pickupDate",
        "Pickup_Date",
        "pickup_date"
      ],
      todayStr
    );

    var pickupTimeSlot = getInputValue_(
      data,
      [
        "pickupTimeSlot",
        "Pickup_Time_Slot",
        "pickup_time_slot"
      ],
      ""
    );

    // 伺服器端再次套用 Settings 與 Business_Calendar 規則，避免停用時段仍能送出訂單。
    var orderSchedule = getBusinessScheduleForDate_(pickupDate, now);
    if (!orderSchedule.acceptingOrders) {
      throw new Error(orderSchedule.message || "目前不接受新訂單。");
    }
    if (!isConfiguredPickupSlot_(pickupTimeSlot, orderSchedule)) {
      throw new Error("所選取餐時段目前未開放，請重新選擇時段。");
    }
    var overallPepper = getInputValue_(
      data,
      [
        "overallPepper",
        "Overall_Pepper",
        "overall_pepper"
      ],
      "正常"
    );

    var overallChiliPowder = getInputValue_(
      data,
      [
        "overallChiliPowder",
        "Overall_Chili_Powder",
        "overall_chili_powder"
      ],
      "不加"
    );

    var overallChiliSauce = getInputValue_(
      data,
      [
        "overallChiliSauce",
        "Overall_Chili_Sauce",
        "overall_chili_sauce"
      ],
      "不加"
    );

    var vegSeparate = getInputValue_(
      data,
      [
        "vegSeparate",
        "Veg_Separate",
        "veg_separate"
      ],
      "否"
    );

    var extraPepper = Number(
      getInputValue_(
        data,
        [
          "extraPepper",
          "Extra_Pepper_Pack",
          "extra_pepper_pack"
        ],
        0
      )
    ) || 0;

    var extraChili = Number(
      getInputValue_(
        data,
        [
          "extraChili",
          "Extra_Chili_Pack",
          "extra_chili_pack"
        ],
        0
      )
    ) || 0;

    var extraSauce = Number(
      getInputValue_(
        data,
        [
          "extraSauce",
          "Extra_Sauce_Pack",
          "extra_sauce_pack"
        ],
        0
      )
    ) || 0;

    var promoCode = getInputValue_(
      data,
      [
        "promoCode",
        "Promo_Code_Used",
        "promo_code_used"
      ],
      ""
    );

    var remarks = getInputValue_(
      data,
      [
        "remarks",
        "Remarks",
        "remarks"
      ],
      ""
    );

    var totalAmount = Number(
      getInputValue_(
        data,
        [
          "totalAmount",
          "Total_Amount",
          "total_amount"
        ],
        0
      )
    ) || 0;

    var discountAmount = Number(
      getInputValue_(
        data,
        [
          "discountAmount",
          "Discount_Amount",
          "discount_amount"
        ],
        0
      )
    ) || 0;

    var paymentStatus = getInputValue_(
      data,
      [
        "paymentStatus",
        "Payment_Status",
        "payment_status"
      ],
      "未付款"
    );

    var orderStatus = getInputValue_(
      data,
      [
        "orderStatus",
        "Order_Status",
        "order_status"
      ],
      "新訂單"
    );

    var orderType = getInputValue_(
      data,
      [
        "orderType",
        "Order_Type",
        "order_type"
      ],
      "線上預訂"
    );


    /**
     * --------------------------------------------------------
     * 4-3. 整理商品明細
     * --------------------------------------------------------
     */

    var rawItems = getInputValue_(
      data,
      [
        "items"
      ],
      []
    );

    if (!Array.isArray(rawItems)) {
      rawItems = [];
    }

    if (rawItems.length === 0) {

      throw new Error(
        "訂單沒有商品明細，無法送出訂單。"
      );
    }


    var normalizedItems = [];

    for (var i = 0; i < rawItems.length; i++) {

      var item = rawItems[i] || {};

      var productId = getInputValue_(
        item,
        [
          "id",
          "productId",
          "product_id",
          "Product_ID"
        ],
        ""
      );

      var itemName = getInputValue_(
        item,
        [
          "name",
          "itemName",
          "item_name",
          "Item_Name"
        ],
        ""
      );

      var quantity = Number(
        getInputValue_(
          item,
          [
            "qty",
            "quantity",
            "Quantity"
          ],
          0
        )
      ) || 0;

      var unitPrice = Number(
        getInputValue_(
          item,
          [
            "price",
            "unitPrice",
            "unit_price",
            "Unit_Price"
          ],
          0
        )
      ) || 0;

      var subtotalValue = getInputValue_(
        item,
        [
          "subtotal",
          "Subtotal"
        ],
        null
      );

      var subtotal;

      if (
        subtotalValue !== null &&
        subtotalValue !== "" &&
        subtotalValue !== undefined
      ) {

        subtotal = Number(subtotalValue) || 0;

      } else {

        subtotal = quantity * unitPrice;

      }


      /**
       * ------------------------------------------------------
       * Is_Gift
       *
       * 這裡特別處理成真正的 Boolean
       *
       * TRUE  = 贈品
       * FALSE = 一般商品
       *
       * 不再寫入「是／否」
       * ------------------------------------------------------
       */
      var isGift = normalizeBoolean_(
        getInputValue_(
          item,
          [
            "isGift",
            "is_gift",
            "Is_Gift"
          ],
          false
        )
      );


      normalizedItems.push({

        Item_Entry_ID:
          orderId + "_" + (i + 1),

        Option_ID: String(item.optionId || item.Option_ID || "").trim(),

        Product_ID:
          String(productId || "").trim(),

        Item_Name:
          String(itemName || "").trim(),

        Quantity:
          quantity,

        Unit_Price:
          unitPrice,

        Subtotal:
          subtotal,

        Is_Gift:
          isGift

      });
    }


    normalizedItems = xiakaNormalizeOptionOrder_(ss, normalizedItems);
    if(normalizedItems.some(function(item){return !!item.Option_ID;})){
      var canonicalTotal=normalizedItems.reduce(function(sum,item){return sum+Number(item.Subtotal);},0)-discountAmount;
      if(discountAmount!==0||!Number.isSafeInteger(canonicalTotal*100)||totalAmount!==canonicalTotal)throw new Error('訂單金額與規格明細不一致，請重新整理購物車。');
    }
    var inventoryReservation = xiakaPrepareReservation_(ss, String(pickupDate), normalizedItems);

    /**
     * --------------------------------------------------------
     * 4-4. Orders
     * --------------------------------------------------------
     */

    var ordersSheet =
      ss.getSheetByName("Orders");

    if (!ordersSheet) {

      ordersSheet =
        ss.insertSheet("Orders");

      ordersSheet.appendRow([

        "Order_ID",
        "Customer_Order_Code",
        "LINE_UID",
        "Order_Time",
        "Pickup_Date",
        "Pickup_Time_Slot",
        "Customer_Name",
        "Customer_Phone",
        "Overall_Pepper",
        "Overall_Chili_Powder",
        "Overall_Chili_Sauce",
        "Veg_Separate",
        "Extra_Pepper_Pack",
        "Extra_Chili_Pack",
        "Extra_Sauce_Pack",
        "Total_Amount",
        "Discount_Amount",
        "Promo_Code_Used",
        "Payment_Status",
        "Order_Status",
        "Order_Type",
        "Remarks"

      ]);
    }


    /**
     * 取得 Orders 第一列欄位名稱
     */
    var ordersHeaderInfo =
      getHeaderInfo_(ordersSheet);

    var ordersHeaders =
      ordersHeaderInfo.headers;

    var customerOrderCode = generateCustomerOrderCode_(
      now,
      phone,
      todayStr,
      ordersSheet
    );

    /**
     * 建立「欄位名稱 → 值」
     *
     * 不使用固定欄號。
     */
    var ordersValues = {};

    setFieldAliases_(
      ordersValues,
      orderId,
      [
        "Order_ID",
        "訂單編號"
      ]
    );

    setFieldAliases_(
      ordersValues,
      customerOrderCode,
      [
        "Customer_Order_Code",
        "客戶訂單編號"
      ]
    );

    setFieldAliases_(
      ordersValues,
      lineUid,
      [
        "LINE_UID",
        "Line_UID",
        "下單用戶UID"
      ]
    );

    setFieldAliases_(
      ordersValues,
      timestamp,
      [
        "Order_Time",
        "Timestamp",
        "下單時間"
      ]
    );

    setFieldAliases_(
      ordersValues,
      pickupDate,
      [
        "Pickup_Date",
        "預約取餐日期"
      ]
    );

    setFieldAliases_(
      ordersValues,
      pickupTimeSlot,
      [
        "Pickup_Time_Slot",
        "預計取餐時段"
      ]
    );

    setFieldAliases_(
      ordersValues,
      customerName,
      [
        "Customer_Name",
        "客戶姓名"
      ]
    );

    setFieldAliases_(
      ordersValues,
      formattedPhone,
      [
        "Customer_Phone",
        "客戶電話"
      ]
    );

    setFieldAliases_(
      ordersValues,
      overallPepper,
      [
        "Overall_Pepper",
        "Pepper",
        "整單胡椒鹽(不加/小/中/大)"
      ]
    );

    setFieldAliases_(
      ordersValues,
      overallChiliPowder,
      [
        "Overall_Chili_Powder",
        "Chili_Powder",
        "整單辣椒粉(不加/小/中/大)"
      ]
    );

    setFieldAliases_(
      ordersValues,
      overallChiliSauce,
      [
        "Overall_Chili_Sauce",
        "Chili_Sauce",
        "整單辣醬(要/不加)"
      ]
    );

    setFieldAliases_(
      ordersValues,
      vegSeparate,
      [
        "Veg_Separate",
        "蔬菜分裝選項"
      ]
    );

    setFieldAliases_(
      ordersValues,
      extraPepper,
      [
        "Extra_Pepper_Pack",
        "胡椒鹽夾鏈包數量"
      ]
    );

    setFieldAliases_(
      ordersValues,
      extraChili,
      [
        "Extra_Chili_Pack",
        "辣椒粉夾鏈包數量"
      ]
    );

    setFieldAliases_(
      ordersValues,
      extraSauce,
      [
        "Extra_Sauce_Pack",
        "辣醬夾鏈包數量"
      ]
    );

    setFieldAliases_(
      ordersValues,
      totalAmount,
      [
        "Total_Amount",
        "實際結帳金額NT$"
      ]
    );

    setFieldAliases_(
      ordersValues,
      discountAmount,
      [
        "Discount_Amount",
        "折扣金額NT$"
      ]
    );

    setFieldAliases_(
      ordersValues,
      promoCode,
      [
        "Promo_Code_Used",
        "Promo_Code",
        "套用的行銷代碼"
      ]
    );

    setFieldAliases_(
      ordersValues,
      paymentStatus,
      [
        "Payment_Status",
        "付款狀態"
      ]
    );

    setFieldAliases_(
      ordersValues,
      orderStatus,
      [
        "Order_Status",
        "Status",
        "訂單狀態與叫號"
      ]
    );

    setFieldAliases_(
      ordersValues,
      orderType,
      [
        "Order_Type",
        "取餐類型"
      ]
    );

    setFieldAliases_(
      ordersValues,
      remarks,
      [
        "Remarks",
        "訂單備註(含優惠說明)"
      ]
    );


    /**
     * 根據實際欄位名稱建立整列資料
     */
    var ordersRowData =
      buildRowByHeaders_(
        ordersHeaders,
        ordersValues
      );


    /**
     * 寫入 Orders
     */
    if(operatorReadRows_(ss,'Orders').some(function(r){return String(r.Order_ID||'')===orderId;}))throw new Error('同秒訂單編號已使用，請稍後重新送出。');
    var product2OrderWriteStarted = true;
    operatorSetOrderCodeTextFormat_(ordersSheet, ordersSheet.getLastRow() + 1, ordersHeaders);
    ordersSheet
      .getRange(
        ordersSheet.getLastRow() + 1,
        1,
        1,
        ordersRowData.length
      )
      .setValues([ordersRowData]);


    /**
     * --------------------------------------------------------
     * 4-5. OrderItems
     * --------------------------------------------------------
     */

    var itemsSheet =
      ss.getSheetByName("OrderItems");

    if (!itemsSheet) {

      itemsSheet =
        ss.insertSheet("OrderItems");

      itemsSheet.appendRow([

        "Item_Entry_ID",
        "Order_ID",
        "Product_ID",
        "Item_Name",
        "Quantity",
        "Unit_Price",
        "Subtotal",
        "Is_Gift"

      ]);
    }


    operatorEnsureHeaders_(ss,'OrderItems',XIAKA_OPTION_SNAPSHOT_HEADERS_);
    var itemsHeaderInfo =
      getHeaderInfo_(itemsSheet);

    var itemsHeaders =
      itemsHeaderInfo.headers;


    /**
     * 一次建立所有明細列
     */
    var itemRows = [];

    for (var j = 0; j < normalizedItems.length; j++) {

      var normalizedItem =
        normalizedItems[j];

      var itemValues = {};

      setFieldAliases_(
        itemValues,
        normalizedItem.Item_Entry_ID,
        [
          "Item_Entry_ID",
          "明細編號"
        ]
      );

      setFieldAliases_(
        itemValues,
        orderId,
        [
          "Order_ID",
          "訂單編號"
        ]
      );

      setFieldAliases_(
        itemValues,
        normalizedItem.Product_ID,
        [
          "Product_ID",
          "商品編號"
        ]
      );

      setFieldAliases_(
        itemValues,
        normalizedItem.Item_Name,
        [
          "Item_Name",
          "品項名稱"
        ]
      );

      setFieldAliases_(
        itemValues,
        normalizedItem.Quantity,
        [
          "Quantity",
          "購買數量"
        ]
      );

      setFieldAliases_(
        itemValues,
        normalizedItem.Unit_Price,
        [
          "Unit_Price",
          "結帳單價"
        ]
      );

      setFieldAliases_(
        itemValues,
        normalizedItem.Subtotal,
        [
          "Subtotal",
          "小計公式"
        ]
      );


      /**
       * ★★★ 重要 ★★★
       *
       * Is_Gift 寫入真正 Boolean
       *
       * true  → Google Sheet TRUE
       * false → Google Sheet FALSE
       *
       * 不再使用：
       * "是"
       * "否"
       */
      setFieldAliases_(
        itemValues,
        normalizedItem.Is_Gift,
        [
          "Is_Gift",
          "是否為贈品(TRUE/FALSE)"
        ]
      );


      XIAKA_OPTION_SNAPSHOT_HEADERS_.forEach(function(key){setFieldAliases_(itemValues,normalizedItem[key]===undefined?'':normalizedItem[key],[key]);});
      itemRows.push(
        buildRowByHeaders_(
          itemsHeaders,
          itemValues
        )
      );
    }


    /**
     * 一次寫入所有 OrderItems
     */
    if (itemRows.length > 0) {

      itemsSheet
        .getRange(
          itemsSheet.getLastRow() + 1,
          1,
          itemRows.length,
          itemsHeaders.length
        )
        .setValues(itemRows);
    }


    xiakaCommitReservation_(inventoryReservation);

    /**
     * --------------------------------------------------------
     * 4-6. 回傳給 index.html
     * --------------------------------------------------------
     */

    return {

      status: "success",

      order_id: orderId,

      Order_ID: orderId,

      customer_order_code: customerOrderCode,

      Customer_Order_Code: customerOrderCode,

      message: "訂單建立成功"

    };


  } catch (err) {
    if(typeof product2OrderWriteStarted!=='undefined'&&product2OrderWriteStarted){
      try{xiakaRollbackOrder_(ss,orderId);}catch(rollbackError){throw new Error('訂單寫入中斷且回復未完成，請勿重複送出，請聯絡店家核對。');}
    }
    Logger.log(
      "saveOrderData_ 錯誤: " +
      err.toString()
    );

    throw new Error(
      "訂單寫入失敗：" +
      err.toString()
    );

  } finally {

    try {
      lock.releaseLock();
    } catch (e) {
      // 忽略 Lock 釋放錯誤
    }

  }
}


/**
 * 產生客戶查詢編號：台北時間 MMdd + 每日三碼流水號 001～999。
 * 線上與現場共用當日流水號；呼叫端持有 ScriptLock。
 * 不含年份，遇到歷史相同編號時跳號，保留舊單查詢的唯一性。
 */
function generateCustomerOrderCode_(now, phone, todayStr, ordersSheet) {
  if (!(now instanceof Date) || !isFinite(now.getTime())) {
    throw new Error("無法建立客戶訂單編號：下單時間無效。");
  }

  var day = Utilities.formatDate(now, "Asia/Taipei", "yyyyMMdd");
  var prefix = Utilities.formatDate(now, "Asia/Taipei", "MMdd");
  var properties = PropertiesService.getScriptProperties();
  var key = "CUSTOMER_ORDER_NUMERIC_SEQUENCE_" + day;
  var saved = properties.getProperty(key);
  var last = saved === null ? 0 : Number(saved);

  if ((saved !== null && !/^\d+$/.test(saved)) ||
      !isFinite(last) || Math.floor(last) !== last || last < 0 || last > 999) {
    throw new Error("無法建立客戶訂單編號：當日流水號狀態異常，請檢查後再送出。");
  }
  if (last >= 999) {
    throw new Error("當日訂單流水號已達 999，無法再建立三碼流水號。");
  }

  var used = {};
  if (ordersSheet && ordersSheet.getLastRow() > 1) {
    var headers = getHeaderInfo_(ordersSheet).headers;
    var column = headers.indexOf("Customer_Order_Code");
    if (column < 0) column = headers.indexOf("客戶訂單編號");
    if (column < 0) throw new Error("Orders 缺少客戶訂單編號欄位。");
    ordersSheet.getRange(2, column + 1, ordersSheet.getLastRow() - 1, 1).getValues().forEach(function(row) {
      used[String(row[0] == null ? "" : row[0]).trim()] = true;
    });
  }
  var next = last + 1;
  while (next <= 999 && used[prefix + ("000" + next).slice(-3)]) next++;
  if (next > 999) throw new Error("可用訂單流水號已達 999，無法建立三碼流水號。");
  properties.setProperty(key, String(next));
  return prefix + ("000" + next).slice(-3);
}


/**
 * ============================================================
 * 5. 取得訂單資料供 PrintReceipt.html 使用
 * ============================================================
 */
function getOrderDetailsForReceipt(orderId) {

  try {

    var ss =
      SpreadsheetApp.getActiveSpreadsheet();

    var ordersSheet =
      ss.getSheetByName("Orders");

    var itemsSheet =
      ss.getSheetByName("OrderItems");

    var productsSheet =
      ss.getSheetByName("product") ||
      ss.getSheetByName("product");


    if (!ordersSheet || !itemsSheet) {
      return null;
    }


    /**
     * --------------------------------------------------------
     * 5-1. 建立蔬菜 Product_ID 對照
     * --------------------------------------------------------
     */

    var vegProductIdSet = {};


    if (productsSheet) {

      var productsData =
        productsSheet
          .getDataRange()
          .getValues();

      if (productsData.length > 1) {

        var productHeaderInfo =
          getHeaderInfo_(productsSheet);

        var productHeaders =
          productHeaderInfo.headers;


        for (var p = 1; p < productsData.length; p++) {

          var productRow =
            productsData[p];

          var productId =
            String(
              getValueFromRowByHeaders_(
                productRow,
                productHeaders,
                [
                  "Product_ID",
                  "商品編號"
                ],
                ""
              )
            ).trim();


          var category =
            String(
              getValueFromRowByHeaders_(
                productRow,
                productHeaders,
                [
                  "Category",
                  "分類"
                ],
                ""
              )
            ).trim();


          var productName =
            String(
              getValueFromRowByHeaders_(
                productRow,
                productHeaders,
                [
                  "Item_Name",
                  "品項名稱",
                  "Online_Name",
                  "線上點餐名稱"
                ],
                ""
              )
            ).trim();


          /**
           * 排除 product 第二列的欄位說明文字
           */
          if (
            productId === "商品編號" ||
            productId === "Product_ID"
          ) {
            continue;
          }


          if (
            productId &&
            (
              category.indexOf("蔬菜") !== -1 ||
              category.indexOf("青菜") !== -1 ||
              productId.toUpperCase().indexOf("V") === 0 ||
              productName.indexOf("蔬菜") !== -1 ||
              productName.indexOf("青菜") !== -1
            )
          ) {

            vegProductIdSet[
              productId.toUpperCase()
            ] = true;
          }
        }
      }
    }


    /**
     * --------------------------------------------------------
     * 5-2. 讀取 Orders
     * --------------------------------------------------------
     */

    var ordersData =
      ordersSheet
        .getDataRange()
        .getValues();

    if (ordersData.length <= 1) {
      return null;
    }


    var ordersHeaderInfo =
      getHeaderInfo_(ordersSheet);

    var ordersHeaders =
      ordersHeaderInfo.headers;


    var orderObj = null;


    for (var i = 1; i < ordersData.length; i++) {

      var orderRow =
        ordersData[i];

      var currentOrderId =
        String(
          getValueFromRowByHeaders_(
            orderRow,
            ordersHeaders,
            [
              "Order_ID",
              "訂單編號"
            ],
            ""
          )
        ).trim();


      if (
        currentOrderId ===
        String(orderId).trim()
      ) {

        var rawPhone =
          String(
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Customer_Phone",
                "客戶電話"
              ],
              ""
            )
          ).replace(/^'/, "");


        orderObj = {

          Order_ID:
            currentOrderId,

          Order_Time:
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Order_Time",
                "Timestamp",
                "下單時間"
              ],
              ""
            ),

          Pickup_Time_Slot:
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Pickup_Time_Slot",
                "預計取餐時段"
              ],
              ""
            ),

          Customer_Name:
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Customer_Name",
                "客戶姓名"
              ],
              ""
            ),

          Customer_Phone:
            rawPhone,

          Overall_Pepper:
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Overall_Pepper",
                "Pepper",
                "整單胡椒鹽(不加/小/中/大)"
              ],
              "正常"
            ) || "正常",

          Overall_Chili_Powder:
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Overall_Chili_Powder",
                "Chili_Powder",
                "整單辣椒粉(不加/小/中/大)"
              ],
              "不加"
            ) || "不加",

          Overall_Chili_Sauce:
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Overall_Chili_Sauce",
                "Chili_Sauce",
                "整單辣醬(要/不加)"
              ],
              "不加"
            ) || "不加",

          Veg_Separate:
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Veg_Separate",
                "蔬菜分裝選項"
              ],
              "否"
            ) || "否",

          Total_Amount:
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Total_Amount",
                "實際結帳金額NT$"
              ],
              0
            ) || 0,

          Discount_Amount:
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Discount_Amount",
                "折扣金額NT$"
              ],
              0
            ) || 0,

          Remarks:
            getValueFromRowByHeaders_(
              orderRow,
              ordersHeaders,
              [
                "Remarks",
                "訂單備註(含優惠說明)"
              ],
              ""
            ) || ""
        };

        break;
      }
    }


    if (!orderObj) {
      return null;
    }


    /**
     * --------------------------------------------------------
     * 5-3. 讀取 OrderItems
     * --------------------------------------------------------
     */

    var itemsData =
      itemsSheet
        .getDataRange()
        .getValues();

    if (itemsData.length <= 1) {

      orderObj.items = [];
      orderObj.normalItems = [];
      orderObj.vegItems = [];

      return orderObj;
    }


    var itemsHeaderInfo =
      getHeaderInfo_(itemsSheet);

    var itemsHeaders =
      itemsHeaderInfo.headers;


    var allItems = [];
    var normalItems = [];
    var vegItems = [];


    for (var j = 1; j < itemsData.length; j++) {

      var itemRow =
        itemsData[j];


      var itemOrderId =
        String(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            [
              "Order_ID",
              "訂單編號"
            ],
            ""
          )
        ).trim();


      if (
        itemOrderId !==
        String(orderId).trim()
      ) {

        continue;
      }


      var productId =
        String(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            [
              "Product_ID",
              "商品編號"
            ],
            ""
          )
        ).trim();


      var itemName =
        String(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            [
              "Item_Name",
              "品項名稱"
            ],
            ""
          )
        ).trim();


      var qty =
        Number(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            [
              "Quantity",
              "購買數量"
            ],
            0
          )
        ) || 0;


      var unitPrice =
        Number(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            [
              "Unit_Price",
              "結帳單價"
            ],
            0
          )
        ) || 0;


      var subtotal =
        Number(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            [
              "Subtotal",
              "小計公式"
            ],
            0
          )
        ) || (qty * unitPrice);


      var isGift =
        normalizeBoolean_(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            [
              "Is_Gift",
              "是否為贈品(TRUE/FALSE)"
            ],
            false
          )
        );


      var itemObj = {

        Product_ID:
          productId,

        Item_Name:
          itemName,

        Quantity:
          qty,

        Unit_Price:
          unitPrice,

        Subtotal:
          subtotal,

        Is_Gift:
          isGift
      };


      allItems.push(itemObj);


      /**
       * 判斷是否為蔬菜 / 青菜
       */
      var pidUpper =
        productId.toUpperCase();


      if (
        vegProductIdSet[pidUpper] ||
        pidUpper.indexOf("V") === 0 ||
        itemName.indexOf("青菜") !== -1 ||
        itemName.indexOf("蔬菜") !== -1
      ) {

        vegItems.push(itemObj);

      } else {

        normalItems.push(itemObj);
      }
    }


    orderObj.items =
      allItems;

    orderObj.normalItems =
      normalItems;

    orderObj.vegItems =
      vegItems;


    return orderObj;


  } catch (err) {

    Logger.log(
      "getOrderDetailsForReceipt 發生錯誤: " +
      err.toString()
    );

    return null;
  }
}

/**
 * ============================================================
 * 6. 顧客訂單查詢／訂單狀態
 *
 * 查詢條件：
 * 訂單編號 + 電話
 *
 * 回傳：
 * 訂單基本資料 + 商品明細
 * ============================================================
 */
function getOrderStatus(orderId, phone) {

  try {

    /**
     * --------------------------------------------------------
     * 6-1. 基本資料檢查
     * --------------------------------------------------------
     */
    orderId = String(orderId || "").trim().toUpperCase();
    phone = String(phone || "")
      .trim()
      .replace(/^'/, "")
      .replace(/[\s-]/g, "");

    if (!orderId) {
      return {
        status: "error",
        message: "請輸入訂單編號。"
      };
    }

    if (!phone) {
      return {
        status: "error",
        message: "請輸入電話號碼。"
      };
    }


    /**
     * --------------------------------------------------------
     * 6-2. 取得工作表
     * --------------------------------------------------------
     */
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var ordersSheet = ss.getSheetByName("Orders");
    var itemsSheet = ss.getSheetByName("OrderItems");

    if (!ordersSheet || !itemsSheet) {
      return {
        status: "error",
        message: "訂單資料庫不存在。"
      };
    }


    /**
     * --------------------------------------------------------
     * 6-3. 讀取 Orders
     * --------------------------------------------------------
     */
    var ordersData = ordersSheet.getDataRange().getValues();

    if (ordersData.length <= 1) {
      return {
        status: "error",
        message: "查無訂單資料。"
      };
    }

    var ordersHeaders =
      getHeaderInfo_(ordersSheet).headers;

    var orderObj = null;
    var matchedOrderId = "";

    for (var i = 1; i < ordersData.length; i++) {

      var row = ordersData[i];

      var currentOrderId = String(
        getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Order_ID", "訂單編號"],
          ""
        )
      ).trim();

      var currentCustomerOrderCode = String(
        getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Customer_Order_Code", "客戶訂單編號"],
          ""
        )
      ).trim();

      if (
        currentOrderId !== orderId &&
        currentCustomerOrderCode !== orderId
      ) {
        continue;
      }

      var storedPhone = String(
        getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Customer_Phone", "客戶電話"],
          ""
        )
      )
        .trim()
        .replace(/^'/, "")
        .replace(/[\s-]/g, "");

      if (storedPhone !== phone) {
        return {
          status: "error",
          message: "訂單編號或電話號碼不正確。"
        };
      }

      matchedOrderId = currentOrderId;

      orderObj = {
        status: "success",

        order_id: currentOrderId,

        customer_order_code: currentCustomerOrderCode,

        order_time: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Order_Time", "Timestamp", "下單時間"],
          ""
        ),

        pickup_date: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Pickup_Date", "預約取餐日期"],
          ""
        ),

        pickup_time_slot: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Pickup_Time_Slot", "預計取餐時段"],
          ""
        ),

        customer_name: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Customer_Name", "客戶姓名"],
          ""
        ),

        total_amount: Number(
          getValueFromRowByHeaders_(
            row,
            ordersHeaders,
            ["Total_Amount", "實際結帳金額NT$"],
            0
          )
        ) || 0,

        payment_status: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Payment_Status", "付款狀態"],
          ""
        ),

        overall_pepper: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Overall_Pepper", "整單胡椒鹽(不加/小/中/大)", "整單胡椒鹽"],
          ""
        ),

        overall_chili_powder: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Overall_Chili_Powder", "整單辣椒粉(不加/小/中/大)", "整單辣椒粉"],
          ""
        ),

        overall_chili_sauce: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Overall_Chili_Sauce", "整單辣醬(要/不加)", "整單辣醬"],
          ""
        ),

        veg_separate: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Veg_Separate", "蔬菜分裝選項", "蔬菜分裝"],
          ""
        ),

        extra_pepper_pack: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Extra_Pepper_Pack", "胡椒鹽夾鏈包數量"],
          0
        ),

        extra_chili_pack: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Extra_Chili_Pack", "辣椒粉夾鏈包數量"],
          0
        ),

        extra_sauce_pack: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Extra_Sauce_Pack", "辣醬夾鏈包數量"],
          0
        ),

        discount_amount: Number(
          getValueFromRowByHeaders_(
            row,
            ordersHeaders,
            ["Discount_Amount", "折扣金額NT$", "折扣金額"],
            0
          )
        ) || 0,

        promo_code_used: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Promo_Code_Used", "套用的行銷代碼"],
          ""
        ),

        order_status: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Order_Status", "Status", "訂單狀態與叫號"],
          "新訂單"
        ),

        order_type: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Order_Type", "取餐類型"],
          ""
        ),

        remarks: getValueFromRowByHeaders_(
          row,
          ordersHeaders,
          ["Remarks", "訂單備註(含優惠說明)"],
          ""
        ),

        items: []
      };

      break;
    }

    if (!orderObj) {
      return {
        status: "error",
        message: "訂單編號或電話號碼不正確。"
      };
    }


    /**
     * --------------------------------------------------------
     * 6-4. 讀取 OrderItems
     * --------------------------------------------------------
     */
    var itemsData = itemsSheet.getDataRange().getValues();

    if (itemsData.length <= 1) {
      return orderObj;
    }

    var itemsHeaders =
      getHeaderInfo_(itemsSheet).headers;


    /**
     * --------------------------------------------------------
     * 6-5. 建立商品明細
     * --------------------------------------------------------
     */
    for (var j = 1; j < itemsData.length; j++) {

      var itemRow = itemsData[j];

      var itemOrderId = String(
        getValueFromRowByHeaders_(
          itemRow,
          itemsHeaders,
          ["Order_ID", "訂單編號"],
          ""
        )
      ).trim();

      if (itemOrderId !== matchedOrderId) {
        continue;
      }

      var item = {

        product_id: String(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            ["Product_ID", "商品編號"],
            ""
          )
        ).trim(),

        item_name: String(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            ["Item_Name", "品項名稱"],
            ""
          )
        ).trim(),

        quantity: Number(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            ["Quantity", "購買數量"],
            0
          )
        ) || 0,

        unit_price: Number(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            ["Unit_Price", "結帳單價"],
            0
          )
        ) || 0,

        subtotal: Number(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            ["Subtotal", "小計公式"],
            0
          )
        ) || 0,

        is_gift: normalizeBoolean_(
          getValueFromRowByHeaders_(
            itemRow,
            itemsHeaders,
            ["Is_Gift", "是否為贈品(TRUE/FALSE)"],
            false
          )
        )
      };

      orderObj.items.push(item);
    }


    /**
     * --------------------------------------------------------
     * 6-6. 回傳
     * --------------------------------------------------------
     */
    return orderObj;

  } catch (err) {

    Logger.log(
      "getOrderStatus 發生錯誤: " +
      err.toString()
    );

    return {
      status: "error",
      message: "查詢訂單時發生錯誤。"
    };
  }
}


/**
 * ============================================================
 * 7. 外部 HTTP POST
 * ============================================================
 */
function doPost(e) {

  if (e && e.parameter && e.parameter.operatorRead === "1") {
    return handleOperatorReadPost_(e);
  }

  // 現場作業頁 Google 登入請求；其他 POST 維持原有訂單處理流程。
  if (e && e.parameter && e.parameter.operatorAuth === "1") {
    return handleOperatorAuthPost_(e);
  }

  if (e && e.parameter && e.parameter.operatorWrite === "1") {
    return handleOperatorWritePost_(e);
  }

  // 顧客查詢訂單頁取消訂單：先由此路由處理，避免落入一般訂單寫入。
  if (e && e.parameter && e.parameter.customerCancel === "1") {
    return handleCustomerCancelPost_(e);
  }
  var isFormPost =
    !!(
      e &&
      e.parameter &&
      e.parameter.payload
    );

  try {

    if (!e) {

      return ContentService
        .createTextOutput(
          JSON.stringify({
            status: "error",
            message:
              "沒有收到 HTTP POST 請求。"
          })
        )
        .setMimeType(
          ContentService.MimeType.JSON
        );
    }


    var data;


    /**
     * GitHub Pages：
     * 訂單資料會放在 e.parameter.payload
     */
    if (isFormPost) {

      data =
        JSON.parse(
          e.parameter.payload
        );

    }


    /**
     * 保留原本 JSON POST 的相容性
     */
    else if (
      e.postData &&
      e.postData.contents
    ) {

      data =
        JSON.parse(
          e.postData.contents
        );

    }


    /**
     * 沒有收到有效訂單資料
     */
    else {

      return ContentService
        .createTextOutput(
          JSON.stringify({
            status: "error",
            message:
              "沒有收到訂單資料。"
          })
        )
        .setMimeType(
          ContentService.MimeType.JSON
        );
    }


    /**
     * 統一走新的訂單寫入流程
     */
    var result =
      submitOrderData(data);


    /**
     * GitHub Pages：
     * 透過隱藏 iframe 回傳結果
     */
    if (isFormPost) {

      var message =
        JSON.stringify({
          type:
            "XIAKA_ORDER_RESULT",
          result:
            result
        }).replace(
          /</g,
          "\\u003c"
        );


      return HtmlService
        .createHtmlOutput(
          "<script>" +
          "window.top.postMessage(" +
          message +
          ", '*');" +
          "</script>"
        );
    }


    /**
     * 原本 JSON POST：
     * 維持 JSON 回傳
     */
    return ContentService
      .createTextOutput(
        JSON.stringify(result)
      )
      .setMimeType(
        ContentService.MimeType.JSON
      );


  } catch (err) {

    Logger.log(
      "doPost Error: " +
      err.toString()
    );


    var errorResult = {
      status:
        "error",
      message:
        err.toString()
    };


    /**
     * GitHub Pages：
     * 發生錯誤時也通知前端
     */
    if (isFormPost) {

      var errorMessage =
        JSON.stringify({
          type:
            "XIAKA_ORDER_RESULT",
          result:
            errorResult
        }).replace(
          /</g,
          "\\u003c"
        );


      return HtmlService
        .createHtmlOutput(
          "<script>" +
          "window.top.postMessage(" +
          errorMessage +
          ", '*');" +
          "</script>"
        );
    }


    /**
     * 原本 JSON POST：
     * 維持 JSON 錯誤回傳
     */
    return ContentService
      .createTextOutput(
        JSON.stringify(errorResult)
      )
      .setMimeType(
        ContentService.MimeType.JSON
      );
  }
}


/**
 * ============================================================
 * 8. 讀取 product 給前端
 * ============================================================
 */
// 合併自舊版 saveOrderToDatabase.gs：客戶取消、營業日規則與維護工具。

function handleCustomerCancelPost_(e) {
  var result;
  try {
    var payload = JSON.parse((e.parameter && e.parameter.customerCancelPayload) || "{}");
    result = cancelCustomerOrder_(payload.orderId, payload.phone);
  } catch (err) {
    result = {
      status: "error",
      message: err && err.message ? err.message : "取消訂單失敗。"
    };
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}


/**
 * 以客戶訂單編號（或舊制 Order_ID）及完整電話核對後，更新訂單狀態。
 */

function cancelCustomerOrder_(orderId, phone) {
  orderId = String(orderId || "").trim().toUpperCase();
  phone = String(phone || "").trim().replace(/^'/, "").replace(/[\s-]/g, "");
  if (!orderId || !phone) {
    throw new Error("請提供客戶訂單編號和完整電話號碼。 ");
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss && ss.getSheetByName("Orders");
    if (!sheet || sheet.getLastRow() < 2) {
      throw new Error("查無訂單資料。 ");
    }

    var headerInfo = getHeaderInfo_(sheet);
    var headers = headerInfo.headers;
    var statusColumn = -1;
    ["Order_Status", "Status", "訂單狀態與叫號"].some(function (name) {
      var index = headerInfo.indexByKey[normalizeHeader_(name)];
      if (index !== undefined) {
        statusColumn = index;
        return true;
      }
      return false;
    });
    if (statusColumn < 0) {
      throw new Error("Orders 工作表找不到訂單狀態欄位。 ");
    }

    var workStatusColumn = headerInfo.indexByKey[normalizeHeader_("Work_Status")];
    var rows = sheet.getDataRange().getValues();
    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      var rowOrderId = String(getValueFromRowByHeaders_(
        row, headers, ["Order_ID", "訂單編號"], ""
      )).trim().toUpperCase();
      var rowCustomerCode = String(getValueFromRowByHeaders_(
        row, headers, ["Customer_Order_Code", "客戶訂單編號"], ""
      )).trim().toUpperCase();

      if (rowOrderId !== orderId && rowCustomerCode !== orderId) continue;

      var storedPhone = operatorPhoneWithLeadingZero_(getValueFromRowByHeaders_(
        row, headers, ["Customer_Phone", "客戶電話"], ""
      )).replace(/[\s-]/g, "");
      if (storedPhone !== phone) {
        throw new Error("訂單編號或完整電話號碼不正確。 ");
      }

      var currentStatus = String(row[statusColumn] || "").trim().toLowerCase();
      var currentWorkStatus = workStatusColumn === undefined
        ? ""
        : String(row[workStatusColumn] || "").trim().toLowerCase();
      if (["已完成", "完成", "completed"].indexOf(currentStatus) >= 0 ||
          ["已完成", "完成", "completed"].indexOf(currentWorkStatus) >= 0) {
        throw new Error("此訂單已完成，無法由顧客取消。 ");
      }

      if (["已取消", "取消", "cancelled"].indexOf(currentStatus) < 0 &&
          ["已取消", "取消", "cancelled"].indexOf(currentWorkStatus) < 0) {
        operatorAudit_(ss,rowOrderId,'customerCancelOrder',{Order_Status:currentStatus},{Order_Status:'已取消'}, {name:'顧客',email:'customer'},'');
        sheet.getRange(r + 1, statusColumn + 1).setValue("已取消");
      }
      if (workStatusColumn !== undefined &&
          ["已取消", "取消", "cancelled"].indexOf(currentWorkStatus) < 0) {
        sheet.getRange(r + 1, workStatusColumn + 1).setValue("已取消");
      }

      if(["已取消","取消","cancelled"].indexOf(currentStatus)<0)sheet.getRange(r+1,statusColumn+1).setValue('已取消');
      xiakaReleaseOrderInventory_(ss,rowOrderId);
      return { status: "success", order_status: "已取消" };
    }

    throw new Error("查無符合的訂單。 ");
  } finally {
    lock.releaseLock();
  }
}


/**
 * ============================================================
 * 8. 讀取 product 給前端
 * ============================================================
 */

function getBusinessScheduleForDate_(dateValue, now) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var settingsRows = operatorReadRows_(ss, "Settings");
  var settings = {};
  settingsRows.forEach(function (row) {
    var key = String(row.Setting_Key || "").trim();
    if (key) settings[key] = row.Setting_Value;
  });

  var date = dateValue instanceof Date
    ? Utilities.formatDate(dateValue, "Asia/Taipei", "yyyy-MM-dd")
    : String(dateValue || "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    date = Utilities.formatDate(now || new Date(), "Asia/Taipei", "yyyy-MM-dd");
  }

  var businessDays = String(settings.Business_Days || "MON,TUE,WED,THU,FRI,SAT,SUN")
    .toUpperCase().split(/[\s,，]+/).filter(function (day) { return !!day; });
  var dayCodes = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  var utcDay = new Date(date + "T12:00:00Z").getUTCDay();
  var weeklyOpen = businessDays.indexOf(dayCodes[utcDay]) >= 0;
  var openTime = operatorFormatTime_(settings.Auto_Open_Time) || "06:00";
  var closeTime = operatorFormatTime_(settings.Auto_Close_Time) || "17:30";
  var pickupStart = operatorFormatTime_(settings.Pickup_Start_Time) || "16:00";
  var pickupEnd = operatorFormatTime_(settings.Pickup_End_Time) || "17:30";
  // v79: Saturday pickup starts independently; date-specific special opening still takes precedence.
  if (dayCodes[utcDay] === "SAT") {
    pickupStart = operatorFormatTime_(settings.Saturday_Pickup_Start_Time) || pickupStart;
  }
  var interval = Number(settings.Pickup_Slot_Interval_Minutes) || 30;
  var disabledSlots = String(settings.Disabled_Time_Slots || "").split(",").map(function (item) { return item.trim(); }).filter(Boolean);
  var globalClosed = String(settings.Store_Status || "OPEN").trim().toUpperCase() === "CLOSED";
  var exception = operatorReadRows_(ss, "Business_Calendar").filter(function (row) {
    return operatorFormatDate_(row.Business_Date, "yyyy-MM-dd") === date;
  })[0] || null;

  var businessType = exception ? String(exception.Business_Type || "").trim().toUpperCase() : "";
  // 舊版欄位相容：若分頁尚未改用 Business_Type，仍辨識 Is_Closed。
  if (!businessType && exception && (exception.Is_Closed === true || ["TRUE", "1", "是", "休息"].indexOf(String(exception.Is_Closed || "").trim().toUpperCase()) >= 0)) {
    businessType = "CLOSED";
  }
  var isClosedException = businessType === "CLOSED";
  var isSpecialOpen = businessType === "SPECIAL_OPEN";
  var isOpenDay = isSpecialOpen || (!isClosedException && weeklyOpen);
  var note = exception ? String(exception.Note || exception.Special_Note || "") : "";

  if (exception) {
    openTime = operatorFormatTime_(exception.Order_Open_Time) || openTime;
    closeTime = operatorFormatTime_(exception.Order_Close_Time) || closeTime;
  }
  if (exception && isSpecialOpen) {
    pickupStart = operatorFormatTime_(exception.Pickup_Start_Time) || pickupStart;
    pickupEnd = operatorFormatTime_(exception.Pickup_End_Time) || pickupEnd;
    interval = Number(exception.Pickup_Slot_Interval_Minutes) || interval;
  }

  var acceptingOrders = isOpenDay && !globalClosed;
  var message = "";
  if (globalClosed) message = "店鋪目前全店暫停接單。";
  else if (isClosedException) message = note || "本日店休，不接受新訂單。";
  else if (!isOpenDay) message = "本日為每週公休日，不接受新訂單。";

  // 自動開關店時間也在伺服器端檢查；處理跨午夜的營業時段。
  if (acceptingOrders && now && date === Utilities.formatDate(now, "Asia/Taipei", "yyyy-MM-dd")) {
    var current = Number(Utilities.formatDate(now, "Asia/Taipei", "HHmm"));
    var start = Number(openTime.replace(":", ""));
    var end = Number(closeTime.replace(":", ""));
    var withinHours = start <= end ? current >= start && current < end : current >= start || current < end;
    if (!withinHours) {
      acceptingOrders = false;
      message = "目前不在訂餐網頁開放時間（" + openTime + "–" + closeTime + "）。";
    }
  }

  return {
    date: date, openTime: openTime, closeTime: closeTime,
    pickupStartTime: pickupStart, pickupEndTime: pickupEnd,
    pickupIntervalMinutes: interval, disabledSlots: disabledSlots,
    businessDays: businessDays, isOpenDay: isOpenDay,
    acceptingOrders: acceptingOrders, globalClosed: globalClosed,
    businessType: businessType || (weeklyOpen ? "REGULAR" : "CLOSED"),
    note: note, message: message
  };
}

function isConfiguredPickupSlot_(slotValue, schedule) {
  var match = String(slotValue || "").match(/(\d{1,2}:\d{2})\s*[-–至]\s*(\d{1,2}:\d{2})/);
  if (!match) return false;
  function minutes(value) {
    var parts = value.split(":");
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  var selectedStart = minutes(match[1]);
  var selectedEnd = minutes(match[2]);
  var rangeStart = minutes(schedule.pickupStartTime);
  var rangeEnd = minutes(schedule.pickupEndTime);
  var interval = Number(schedule.pickupIntervalMinutes) || 30;
  if (selectedStart < rangeStart || selectedEnd > rangeEnd || selectedEnd <= selectedStart) return false;
  if ((selectedStart - rangeStart) % interval !== 0 || selectedEnd !== Math.min(selectedStart + interval, rangeEnd)) return false;
  var disabled = schedule.disabledSlots || [];
  for (var i = 0; i < disabled.length; i++) {
    var blocked = String(disabled[i]).replace(/\s/g, "").match(/(\d{1,2}:\d{2})-(\d{1,2}:\d{2})/);
    if (blocked && selectedStart < minutes(blocked[2]) && selectedEnd > minutes(blocked[1])) return false;
  }
  return true;
}


/**
 * ============================================================
 * 11. 時間解析
 * ============================================================
 */

function operatorPhoneWithLeadingZero_(value) {
  if (value === null || value === undefined || value === "") return "";
  var phone = String(value).trim().replace(/^'/, "");
  var digits = phone.replace(/\D/g, "");
  if (/^9\d{8}$/.test(digits)) return "0" + digits;
  if (/^8869\d{8}$/.test(digits)) return "0" + digits.slice(3);
  return phone;
}

function fixCustomerPhoneLeadingZeros() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss && ss.getSheetByName("Orders");
  if (!sheet || sheet.getLastRow() < 1) throw new Error("找不到 Orders 工作表或標題列。");
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (value) { return String(value || "").trim(); });
  var phoneColumn = headers.indexOf("Customer_Phone");
  if (phoneColumn < 0) phoneColumn = headers.indexOf("客戶電話");
  if (phoneColumn < 0) throw new Error("Orders 工作表找不到 Customer_Phone 欄位。");
  if (sheet.getLastRow() < 2) return "沒有訂單資料需要修正。";
  var range = sheet.getRange(2, phoneColumn + 1, sheet.getLastRow() - 1, 1);
  var values = range.getValues();
  var changed = 0;
  var fixed = values.map(function (row) {
    var original = row[0];
    var normalized = operatorPhoneWithLeadingZero_(original);
    if (String(original === null || original === undefined ? "" : original) !== normalized) changed++;
    return [normalized];
  });
  range.setNumberFormat("@");
  range.setValues(fixed);
  return "已將 Customer_Phone 設為純文字並補回 " + changed + " 筆手機號碼的開頭 0。";
}

function authorizeUrlFetchForOperator() {
  UrlFetchApp.fetch("https://www.googleapis.com", {
    muteHttpExceptions: true
  });
}

function getProductsForFrontend() {
  var ss=SpreadsheetApp.getActiveSpreadsheet(),products=xiakaProductMap_(ss),counts=xiakaOrderCounts_(ss),options=xiakaOptionsMap_(ss);
  return Object.keys(products).filter(function(id){return xiakaListed_(products[id]);}).map(function(id){
    var p=Object.assign({},products[id]);xiakaDecorateProduct_(ss,p,counts);
    return {Product_ID:p.Product_ID,Item_Name:p.Item_Name,Online_Name:p.Online_Name,Category:p.Category,
      Price:p.Price,Unit:p.Unit,Rating:p.Rating,Description:p.Description,Status:p.Status,
      Inventory_Managed:true,Online_Available_Qty:p.Online_Available_Qty,Has_Options:Object.prototype.hasOwnProperty.call(options,id),Options:xiakaPublicOptions_(options[id]||[],p.Online_Available_Qty)};
  });
}


/**
 * ============================================================
 * 9. 讀取 CATALOG_RULES
 * ============================================================
 */
function getCatalogRules() {

  var diagnosticStartedAt = Date.now();
  var diagnosticStageAt = diagnosticStartedAt;

  try {

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    Logger.log(
      "[GAS-DIAG] getCatalogRules 開啟 Spreadsheet：" +
      (Date.now() - diagnosticStageAt) +
      " ms"
    );
    diagnosticStageAt = Date.now();

    var sheet =
      ss.getSheetByName("CATALOG_RULES") ||
      ss.getSheetByName("catalog_rules") ||
      ss.getSheetByName("Catalog_Rules");
    Logger.log(
      "[GAS-DIAG] getCatalogRules 尋找工作表：" +
      (Date.now() - diagnosticStageAt) +
      " ms"
    );

    if (!sheet) {

      Logger.log("未找到 CATALOG_RULES 工作表");

      return [];
    }


    diagnosticStageAt = Date.now();
    var data = sheet.getDataRange().getValues();
    Logger.log(
      "[GAS-DIAG] getCatalogRules 讀取儲存格：" +
      (Date.now() - diagnosticStageAt) +
      " ms；範圍 " +
      data.length +
      " 列 × " +
      (data.length ? data[0].length : 0) +
      " 欄"
    );
    diagnosticStageAt = Date.now();

    if (!data || data.length === 0) {

      return [];
    }


    /*
     * ============================================================
     * ① 自動尋找真正的欄位標題列
     *
     * CATALOG_RULES 目前結構：
     *
     * 第1列：說明標題
     * 第2列：Prefix
     * 第3列：前綴代碼 | 分類名稱 | ...
     *
     * 所以不能固定使用第1列當 Header。
     * ============================================================
     */

    var headerRowIndex = -1;


    for (var r = 0; r < data.length; r++) {

      var row = data[r];

      var hasPrefixHeader = false;
      var hasCategoryHeader = false;


      for (var c = 0; c < row.length; c++) {

        var cell =
          String(row[c] || "")
            .trim();


        if (
          cell === "前綴代碼" ||
          cell === "Prefix"
        ) {

          hasPrefixHeader = true;
        }


        if (
          cell === "商品分類" ||
          cell === "分類名稱" ||
          cell === "Category_Name" ||
          cell === "Category Name"
        ) {

          hasCategoryHeader = true;
        }
      }


      if (
        hasPrefixHeader &&
        hasCategoryHeader
      ) {

        headerRowIndex = r;

        break;
      }
    }


    if (headerRowIndex === -1) {

      Logger.log(
        "CATALOG_RULES 找不到正式欄位標題列"
      );

      Logger.log(
        "目前資料：" +
        JSON.stringify(data)
      );

      return [];
    }


    Logger.log(
      "CATALOG_RULES 正式標題列：" +
      (headerRowIndex + 1)
    );


    /*
     * ============================================================
     * ② 取得正式 Header
     * ============================================================
     */

    var headers = data[headerRowIndex];


    Logger.log(
      "CATALOG_RULES Headers：" +
      JSON.stringify(headers)
    );


    /*
     * ============================================================
     * ③ 找出 Prefix 與分類名稱欄位
     *
     * 仍然以欄位名稱判斷，不依賴固定欄號。
     * ============================================================
     */

    var prefixHeaderIndex = -1;
    var categoryHeaderIndex = -1;


    for (var h = 0; h < headers.length; h++) {

      var header =
        String(headers[h] || "")
          .trim();


      if (
        header === "前綴代碼" ||
        header === "Prefix"
      ) {

        prefixHeaderIndex = h;
      }


      if (
        header === "商品分類" ||
        header === "分類名稱" ||
        header === "Category_Name" ||
        header === "Category Name"
      ) {

        categoryHeaderIndex = h;
      }
    }


    if (
      prefixHeaderIndex === -1 ||
      categoryHeaderIndex === -1
    ) {

      Logger.log(
        "CATALOG_RULES 找不到 Prefix 或分類名稱欄位"
      );

      return [];
    }


    /*
     * ============================================================
     * ④ 從正式 Header 下一列開始讀取資料
     * ============================================================
     */

    var rules = [];


    for (
      var i = headerRowIndex + 1;
      i < data.length;
      i++
    ) {

      var row = data[i];


      var prefix =
        String(
          row[prefixHeaderIndex] || ""
        )
        .trim()
        .toUpperCase();


      var categoryName =
        String(
          row[categoryHeaderIndex] || ""
        )
        .trim();


      /*
       * 空白資料列直接跳過
       */

      if (!prefix && !categoryName) {

        continue;
      }


      /*
       * 沒有 Prefix 的資料不是分類規則
       */

      if (!prefix) {

        continue;
      }


      /*
       * ==========================================================
       * 統一回傳格式
       *
       * index.html 只需要使用：
       *
       * rule.Prefix
       * rule.Category_Name
       * ==========================================================
       */

      var ruleObj = {

        Prefix: prefix,

        Category_Name: categoryName

      };


      /*
       * 同時保留 CATALOG_RULES 原始欄位
       * 方便未來其他功能使用。
       */

      for (
        var j = 0;
        j < headers.length;
        j++
      ) {

        var originalHeader =
          String(headers[j] || "")
            .trim();


        if (!originalHeader) {

          continue;
        }


        var value = row[j];


        if (
          value !== undefined &&
          value !== null
        ) {

          if (value instanceof Date) {

            value =
              Utilities.formatDate(
                value,
                "Asia/Taipei",
                "yyyy-MM-dd"
              );

          } else {

            value =
              String(value).trim();

          }

        } else {

          value = "";
        }


        ruleObj[originalHeader] = value;
      }


      rules.push(ruleObj);
    }


    /*
     * ============================================================
     * ⑤ 記錄診斷資訊
     * ============================================================
     */

    Logger.log(
      "getCatalogRules 成功讀取：" +
      rules.length +
      " 筆；整理資料：" +
      (Date.now() - diagnosticStageAt) +
      " ms；函式總時間：" +
      (Date.now() - diagnosticStartedAt) +
      " ms"
    );


    if (rules.length > 0) {

      Logger.log(
        "第一筆 CATALOG_RULES：" +
        JSON.stringify(rules[0])
      );

    }


    return rules;


  } catch (err) {

    Logger.log(
      "getCatalogRules 錯誤：" +
      err.toString() +
      "；函式總時間：" +
      (Date.now() - diagnosticStartedAt) +
      " ms"
    );

    return [];
  }
}


/**
 * ============================================================
 * 10. 取得 Settings 分頁的營業設定
 *
 * 目前保留原本設定邏輯。
 * ============================================================
 */
function getStoreSettings() {

  var now = new Date();
  var date = Utilities.formatDate(now, "Asia/Taipei", "yyyy-MM-dd");
  var schedule = getBusinessScheduleForDate_(date, now);
  return {
    openTime: schedule.openTime,
    closeTime: schedule.closeTime,
    pickupStartTime: schedule.pickupStartTime,
    pickupEndTime: schedule.pickupEndTime,
    pickupIntervalMinutes: schedule.pickupIntervalMinutes,
    disabledSlots: schedule.disabledSlots,
    businessDays: schedule.businessDays,
    isOpenDay: schedule.isOpenDay,
    acceptingOrders: schedule.acceptingOrders,
    closedReason: schedule.message,
    specialNote: schedule.note,
    businessType: schedule.businessType
  };
}

/** 依全店狀態 > 指定日期例外 > 每週營業日套用營業規則。 */

function parseTimeString(
  val,
  defaultTime
) {

  if (!val) {
    return defaultTime;
  }


  if (val instanceof Date) {

    return Utilities.formatDate(
      val,
      "Asia/Taipei",
      "HH:mm"
    );
  }


  var str =
    String(val)
      .trim()
      .replace(/：/g, ":");


  /**
   * 中文上午 / 下午
   */
  if (
    str.indexOf("下午") !== -1 ||
    str.indexOf("上午") !== -1
  ) {

    var isPM =
      str.indexOf("下午") !== -1;


    var timePart =
      str
        .replace(/[上下]午/g, "")
        .trim();


    var parts =
      timePart.split(":");


    var h =
      parseInt(
        parts[0],
        10
      ) || 0;


    var m =
      parseInt(
        parts[1],
        10
      ) || 0;


    if (
      isPM &&
      h < 12
    ) {

      h += 12;
    }


    if (
      !isPM &&
      h === 12
    ) {

      h = 0;
    }


    return (
      String(h).padStart(2, "0") +
      ":" +
      String(m).padStart(2, "0")
    );
  }


  /**
   * 一般 HH:mm
   */
  var parts =
    str.split(":");


  if (parts.length >= 2) {

    var hour =
      parseInt(
        parts[0],
        10
      ) || 0;


    var minute =
      parseInt(
        parts[1],
        10
      ) || 0;


    return (
      String(hour).padStart(2, "0") +
      ":" +
      String(minute).padStart(2, "0")
    );
  }


  return defaultTime;
}


/**
 * ============================================================
 * 12. Google Sheet 開啟時建立選單
 * ============================================================
 */
function onOpen() {

  var ui =
    SpreadsheetApp.getUi();


  ui.createMenu(
    '🔥 呷喀智慧營運系統'
  )

    .addItem(
      '🛒 開啟顧客點餐網頁',
      'openOrderPage'
    )

    .addToUi();
}


/**
 * ============================================================
 * 13. 開啟點餐網頁
 * ============================================================
 */
function openOrderPage() {

  var WEB_APP_URL =
    "https://script.google.com/macros/s/AKfycbzvNQOzzm16906irmZtSA_3mfWO2GDWqZSjTVEMa3Ao5A638n-JdfrRYov197A_DM1TOA/exec";


  var html =
    HtmlService.createHtmlOutput(

      '<p style="font-family:sans-serif; text-align:center; margin-top:20px;">' +

      '請點擊下方按鈕開啟點餐頁面：<br><br>' +

      '<a href="' +
      WEB_APP_URL +
      '" target="_blank" ' +

      'style="padding:10px 20px; background:#e67e22; color:white; text-decoration:none; border-radius:5px; font-weight:bold;">' +

      '立即開啟點餐系統 🚀' +

      '</a>' +

      '</p>'

    )
    .setWidth(350)
    .setHeight(150);


  SpreadsheetApp
    .getUi()
    .showModalDialog(
      html,
      '呷喀煙燻滷味 - 線上點餐'
    );
}


/**
 * ============================================================
 * 14. 工具：取得 Sheet 第一列欄位名稱
 * ============================================================
 */
function getHeaderInfo_(sheet) {

  var lastColumn =
    sheet.getLastColumn();


  if (lastColumn < 1) {

    return {

      headers: [],

      indexByKey: {}

    };
  }


  var headers =
    sheet
      .getRange(
        1,
        1,
        1,
        lastColumn
      )
      .getValues()[0];


  var indexByKey = {};


  for (var i = 0; i < headers.length; i++) {

    var key =
      normalizeHeader_(
        headers[i]
      );


    if (key) {

      indexByKey[key] = i;
    }
  }


  return {

    headers:
      headers,

    indexByKey:
      indexByKey
  };
}


/**
 * ============================================================
 * 15. 工具：標準化欄位名稱
 * ============================================================
 */
function normalizeHeader_(value) {

  return String(
    value === undefined ||
    value === null
      ? ""
      : value
  )

    .replace(/[\r\n\t]/g, "")

    .replace(/^\uFEFF/, "")

    .trim()

    .toLowerCase();
}


/**
 * ============================================================
 * 16. 工具：設定欄位別名
 * ============================================================
 */
function setFieldAliases_(
  target,
  value,
  aliases
) {

  for (
    var i = 0;
    i < aliases.length;
    i++
  ) {

    target[
      normalizeHeader_(
        aliases[i]
      )
    ] = value;
  }
}


/**
 * ============================================================
 * 17. 工具：依 Header 建立資料列
 * ============================================================
 */
function buildRowByHeaders_(
  headers,
  values
) {

  var row = [];


  for (
    var i = 0;
    i < headers.length;
    i++
  ) {

    var key =
      normalizeHeader_(
        headers[i]
      );


    if (
      key &&
      Object.prototype.hasOwnProperty.call(
        values,
        key
      )
    ) {

      row.push(
        values[key]
      );

    } else {

      row.push("");
    }
  }


  return row;
}


/**
 * ============================================================
 * 18. 工具：依 Header 從資料列取得資料
 * ============================================================
 */
function getValueFromRowByHeaders_(
  row,
  headers,
  keyNames,
  defaultValue
) {

  for (
    var i = 0;
    i < keyNames.length;
    i++
  ) {

    var targetKey =
      normalizeHeader_(
        keyNames[i]
      );


    for (
      var j = 0;
      j < headers.length;
      j++
    ) {

      var currentKey =
        normalizeHeader_(
          headers[j]
        );


      if (
        currentKey ===
        targetKey
      ) {

        if (
          row[j] !== undefined &&
          row[j] !== null
        ) {

          return row[j];
        }
      }
    }
  }


  return defaultValue;
}


/**
 * ============================================================
 * 19. 工具：從物件取得輸入值
 * ============================================================
 *
 * 支援：
 * camelCase
 * snake_case
 * PascalCase
 * 資料庫欄位名稱
 * ============================================================
 */
function getInputValue_(
  obj,
  keys,
  defaultValue
) {

  if (
    !obj ||
    typeof obj !== "object"
  ) {

    return defaultValue;
  }


  for (
    var i = 0;
    i < keys.length;
    i++
  ) {

    var key =
      keys[i];


    if (
      Object.prototype.hasOwnProperty.call(
        obj,
        key
      )
    ) {

      var value =
        obj[key];


      if (
        value !== undefined &&
        value !== null &&
        value !== ""
      ) {

        return value;
      }


      /**
       * 如果值是 0 或 false
       * 仍然必須保留
       */
      if (
        value === 0 ||
        value === false
      ) {

        return value;
      }
    }
  }


  return defaultValue;
}


/**
 * ============================================================
 * 20. 工具：統一 Boolean
 * ============================================================
 *
 * TRUE / "TRUE" / "true" / 1 / "1" / 是
 * → true
 *
 * 其他
 * → false
 *
 * 這是 Is_Gift 的核心處理。
 * ============================================================
 */
function normalizeBoolean_(value) {

  if (value === true) {
    return true;
  }


  if (value === false) {
    return false;
  }


  var str =
    String(
      value === undefined ||
      value === null
        ? ""
        : value
    )
    .trim()
    .toLowerCase();


  return (
    str === "true" ||
    str === "1" ||
    str === "yes" ||
    str === "y" ||
    str === "是"
  );
}

/**
 * 現場作業頁 Google 帳號驗證（試用版）
 * tokeninfo 僅適合試用／除錯，正式營運前須改成正式 ID token 簽章驗證。
 */
function handleOperatorAuthPost_(e) {
  var state = "";
  var origin = "https://red-k-heart.github.io";
  var result;
  try {
    var payload = JSON.parse((e.parameter && (e.parameter.operatorPayload || e.parameter.payload)) || "{}");
    state = String(payload.state || "");
    if (!/^[a-f0-9]{48}$/.test(state)) throw new Error("登入驗證狀態無效。");
    var authStarted=Date.now();
    result = verifyOperatorGoogleCredential_(String(payload.credential || ""));
    var authElapsed=Date.now()-authStarted;
    if(payload.action==="bootstrap"){result.data=getOperatorScopedSnapshot_({scope:"bootstrap",date:payload.date});result.data._read.serverAuthMs=authElapsed;result.data._read.serverTotalMs=Date.now()-authStarted;}
  } catch (err) {
    result = { success: false, message: err && err.message ? err.message : "Google 登入驗證失敗。" };
  }
  operatorStoreResponse_(state, { type: "XIAKA_OPERATOR_AUTH", state: state, result: result });
  return ContentService.createTextOutput("OK").setMimeType(ContentService.MimeType.TEXT);
}

function verifyOperatorGoogleCredential_(idToken) {
  if (!idToken) throw new Error("沒有收到 Google 登入憑證。");
  var clientId = PropertiesService.getScriptProperties().getProperty("OPERATOR_GOOGLE_CLIENT_ID");
  if (!clientId) throw new Error("GAS 尚未設定 OPERATOR_GOOGLE_CLIENT_ID。");
  var response = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error("Google 憑證無效或已過期，請重新登入。");
  var claims = JSON.parse(response.getContentText());
  var validIssuer = claims.iss === "accounts.google.com" || claims.iss === "https://accounts.google.com";
  var verified = claims.email_verified === true || String(claims.email_verified).toLowerCase() === "true";
  if (!validIssuer || claims.aud !== clientId || !verified || Number(claims.exp) <= Math.floor(Date.now() / 1000) || !claims.email) throw new Error("Google 帳號驗證未通過。");
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Staff_Accounts");
  if (!sheet || sheet.getLastRow() < 2) throw new Error("Staff_Accounts 尚未建立可登入的人員帳號。");
  var rows = sheet.getDataRange().getValues();
  var headers = rows[0].map(function (value) { return String(value).trim(); });
  var col = { id: headers.indexOf("Staff_ID"), sub: headers.indexOf("Google_Subject"), email: headers.indexOf("Google_Email"), name: headers.indexOf("Display_Name"), role: headers.indexOf("Role"), status: headers.indexOf("Status") };
  if (Object.keys(col).some(function (key) { return col[key] < 0; })) throw new Error("Staff_Accounts 欄位標題不完整。");
  var email = String(claims.email).trim().toLowerCase();
  var validRoles = ["系統管理員", "店長", "員工"];
  for (var r = 1; r < rows.length; r++) {
    var row = rows[r];
    var rowEmail = String(row[col.email] || "").trim().toLowerCase();
    var status = String(row[col.status] || "").trim();
    var subject = String(row[col.sub] || "").trim();
    var role = String(row[col.role] || "").trim();
    if (rowEmail === email && status === "啟用" && validRoles.indexOf(role) >= 0 && (!subject || subject === String(claims.sub || ""))) {
      return { success: true, user: { staffId: String(row[col.id] || ""), email: email, name: String(row[col.name] || claims.name || "").trim(), role: role } };
    }
  }
  throw new Error("此 Google Email 尚未列為啟用中的作業人員，或 Google_Subject 不符。");
}

/**
 * 現場作業頁唯讀資料 API。每次請求都重新驗證 Google ID token，
 * 僅回傳訂單、商品／庫存、營業設定與結算資料，不執行任何寫入。
 */
function handleOperatorReadPost_(e) {
  var state = "";
  var origin = "https://red-k-heart.github.io";
  var result;
  try {
    var payload = JSON.parse((e.parameter && (e.parameter.operatorPayload || e.parameter.payload)) || "{}");
    state = String(payload.state || "");
    if (!/^[a-f0-9]{48}$/.test(state)) throw new Error("讀取請求狀態無效。");
    var authStarted=Date.now();
    var auth = verifyOperatorGoogleCredential_(String(payload.credential || ""));
    var authElapsed=Date.now()-authStarted;
    if (!auth || !auth.success || !auth.user) throw new Error("帳號驗證失敗。");
    if (payload.action !== "readSnapshot") throw new Error("不支援的唯讀操作。");
    result = { success: true, user: auth.user, data: payload.scope ? getOperatorScopedSnapshot_(payload) : getOperatorReadSnapshot_() };
    if(result.data._read){result.data._read.serverAuthMs=authElapsed;result.data._read.serverTotalMs=Date.now()-authStarted;}
  } catch (err) {
    result = { success: false, message: err && err.message ? err.message : "讀取作業資料失敗。" };
  }
  operatorStoreResponse_(state, { type: "XIAKA_OPERATOR_READ", state: state, result: result });
  return ContentService.createTextOutput("OK").setMimeType(ContentService.MimeType.TEXT);
}

function handleOperatorWritePost_(e) {
  var payload = {};
  try { payload = JSON.parse((e.parameter && (e.parameter.operatorPayload || e.parameter.payload)) || "{}"); } catch (_) {}
  var state = String(payload.state || "");
  if (!/^[a-f0-9]{48}$/.test(state)) return ContentService.createTextOutput("Invalid operator state").setMimeType(ContentService.MimeType.TEXT);
  var result;
  try {
    var auth = verifyOperatorGoogleCredential_(String(payload.credential || ""));
    if (!auth || !auth.success || !auth.user) throw new Error("帳號驗證失敗，請重新登入。");
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) throw new Error("目前有其他作業正在寫入，請稍後重試。");
    try {
      var seenRequest = operatorReadRows_(SpreadsheetApp.getActiveSpreadsheet(), "Order_Audit_Log").some(function (row) { return String(row.Request_ID || "") === state; });
      result = seenRequest ? { success: true, duplicate: true } : operatorApplyWrite_(payload, auth.user);
      SpreadsheetApp.flush();
    }
    finally { lock.releaseLock(); }
  } catch (err) {
    result = { success: false, message: err && err.message ? err.message : "寫入失敗，資料沒有變更。" };
  }
  operatorStoreResponse_(state, { type: "XIAKA_OPERATOR_WRITE", state: state, result: result });
  return ContentService.createTextOutput("OK").setMimeType(ContentService.MimeType.TEXT);
}

/** GAS 寫入入口：所有欄位皆以標題名稱定位，並在鎖內做權限、版本與狀態檢查。 */
function operatorApplyWrite_(payload, actor) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("無法取得此 GAS 綁定的試算表。");
  var action = String(payload.action || "");
  var changes = payload.changes || {};
  var admin = actor.role === "系統管理員";
  var manager = admin || actor.role === "店長";
  if (["updateBusinessSettings", "updateProductStatus", "updateOrderDetails", "saveOpening", "saveSettlement", "reopenSettlement", "saveFinancialSettlement", "reopenFinancialSettlement", "updateInventoryDaily"].indexOf(action) >= 0 && !manager) throw new Error("此操作需要店長或系統管理員權限。");
  if (["updateOrderStatus", "updateBusinessSettings", "updateProductStatus", "updateOrderDetails", "saveOpening", "saveSettlement", "reopenSettlement", "saveFinancialSettlement", "reopenFinancialSettlement", "createOnsiteOrder", "updateInventoryDaily"].indexOf(action) < 0) throw new Error("不支援的寫入操作。");
  var result;
  if (action === "updateOrderStatus" || action === "updateOrderDetails") result = operatorWriteOrder_(ss, payload, actor, action);
  else if (action === "updateBusinessSettings") result = operatorWriteSettings_(ss, payload, actor);
  else if (action === "updateProductStatus") result = operatorWriteProductStatus_(ss, payload, actor);
  else if (action === "updateInventoryDaily") result = xiakaUpdateInventoryDaily_(ss, payload, actor);
  else if (action === "saveOpening") result = operatorWriteOpening_(ss, payload, actor);
  else if (action === "saveSettlement") result = operatorWriteSettlement_(ss, payload, actor);
  else if (action === "reopenSettlement") result = operatorReopenSettlement_(ss, payload, actor);
  else if (action === "saveFinancialSettlement") result = operatorWriteFinancialSettlement_(ss, payload, actor);
  else if (action === "reopenFinancialSettlement") result = operatorReopenFinancialSettlement_(ss, payload, actor);
  else result = operatorCreateOnsiteOrder_(ss, payload, actor);
  return result;
}

function operatorTable_(ss, name, requiredHeaders) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error("找不到試算表分頁：" + name);
  if (sheet.getLastRow() < 1) throw new Error(name + " 尚未有標題列。");
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (v) { return String(v || "").trim(); });
  (requiredHeaders || []).forEach(function (header) {
    if (headers.indexOf(header) < 0) throw new Error(name + " 缺少必要欄位：" + header);
  });
  var values=operatorReadGrid_(sheet,name),rows=[],rowNumbers=[];
  for(var r=1;r<values.length;r++){
    var row={};headers.forEach(function(h,i){if(h)row[h]=values[r][i];});
    if(!Object.keys(row).some(function(k){return row[k]!==''&&row[k]!==null&&row[k]!==undefined;}))continue;
    rows.push(row);rowNumbers.push(r+1);
  }
  return {sheet:sheet,headers:headers,rows:rows,rowNumbers:rowNumbers};
}

function operatorEnsureHeaders_(ss, name, names) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error("找不到試算表分頁：" + name);
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (v) { return String(v || "").trim(); });
  names.forEach(function (header) {
    if (headers.indexOf(header) < 0) {
      var column = headers.length + 1;
      if (sheet.getMaxColumns() < column) sheet.insertColumnsAfter(sheet.getMaxColumns(), column - sheet.getMaxColumns());
      sheet.getRange(1, column).setValue(header);
      headers.push(header);
    }
  });
  return operatorTable_(ss, name, names);
}

function operatorFindRow_(table, predicate) {
  for (var i = 0; i < table.rows.length; i++) if (predicate(table.rows[i])) return { row: table.rows[i], rowNumber: table.rowNumbers ? table.rowNumbers[i] : i + 2 };
  return null;
}

/** Locate products by header and actual row number; description and blank rows are ignored. */
function operatorFindProductRow_(table,productId){
  var id=String(productId||'').trim();
  if(!id||['商品編號','品項編號','Product_ID'].indexOf(id)>=0)return null;
  var matches=[];
  table.rows.forEach(function(row,i){if(String(row.Product_ID||'').trim()===id)matches.push({row:row,rowNumber:table.rowNumbers[i]});});
  if(matches.length>1)throw new Error('商品編號重複：'+id);
  return matches[0]||null;
}

function operatorWriteCells_(sheet,rowNumber,headers,values) {
  var entries=Object.keys(values).map(function(key){var index=headers.indexOf(key);if(index<0)throw new Error("缺少必要欄位："+key);return {index:index,value:values[key]};}).sort(function(a,b){return a.index-b.index;});
  // Write only owned columns in contiguous runs; leave formula and unrelated cells untouched.
  for(var i=0;i<entries.length;){var start=entries[i].index,cells=[entries[i].value];i++;while(i<entries.length&&entries[i].index===start+cells.length){cells.push(entries[i].value);i++;}sheet.getRange(rowNumber,start+1,1,cells.length).setValues([cells]);}
}

function operatorFirstEmptyDataRow_(sheet, headers, keyHeader, firstDataRow) {
  var column = headers.indexOf(keyHeader) + 1;
  if (column < 1) throw new Error("缺少定位欄位：" + keyHeader);
  var startRow = Math.max(3, Number(firstDataRow) || 3);
  var lastRow = Math.max(sheet.getLastRow(), startRow);
  var keys = sheet.getRange(startRow, column, lastRow - startRow + 1, 1).getDisplayValues();
  for (var i = 0; i < keys.length; i++) {
    if (!String(keys[i][0] || "").trim()) return startRow + i;
  }
  return lastRow + 1;
}

function operatorSetOrderCodeTextFormat_(sheet, rowNumber, headers) {
  var index = headers.indexOf("Customer_Order_Code");
  if (index < 0) index = headers.indexOf("客戶訂單編號");
  if (index < 0) throw new Error("Orders 缺少客戶訂單編號欄位。");
  sheet.getRange(rowNumber, index + 1).setNumberFormat("@");
}

function operatorAppendRow_(sheet, headers, values) {
  var row = headers.map(function (header) { return Object.prototype.hasOwnProperty.call(values, header) ? values[header] : ""; });
  if (Object.prototype.hasOwnProperty.call(values, "Customer_Order_Code")) {
    operatorSetOrderCodeTextFormat_(sheet, sheet.getLastRow() + 1, headers);
  }
  sheet.appendRow(row);
  return sheet.getLastRow();
}

function operatorAudit_(ss, orderId, action, before, after, actor, requestId) {
  var table = operatorTable_(ss, "Order_Audit_Log", ["Audit_ID", "Order_ID", "Action", "Before_JSON", "After_JSON", "Actor_ID", "Actor_Name", "Created_At", "Request_ID"]);
  var id = "AUD-" + Utilities.getUuid();
  operatorAppendRow_(table.sheet, table.headers, {
    Audit_ID: id, Order_ID: orderId || "", Action: action,
    Before_JSON: JSON.stringify(before || {}), After_JSON: JSON.stringify(after || {}),
    Actor_ID: actor.staffId || actor.email, Actor_Name: actor.name || "", Created_At: new Date(), Request_ID: requestId || ""
  });
}

function operatorOrderRevision_(ss, orderId) {
  return operatorReadRows_(ss, "Order_Audit_Log").filter(function (row) { return String(row.Order_ID || "") === String(orderId); }).length;
}

function operatorWriteOrder_(ss, payload, actor, action) {
  var table = operatorTable_(ss, "Orders", ["Order_ID"]);
  var key = String(payload.orderId || "");
  var found = operatorFindRow_(table, function (row) { return String(row.Order_ID || "") === key || String(row.Customer_Order_Code || "") === key; });
  if (!found) throw new Error("找不到這筆訂單，請重新整理訂單清單。");
  var orderId = String(found.row.Order_ID || "");
  var revision = operatorOrderRevision_(ss, orderId);
  if (Number(payload.revision || 0) !== revision) throw new Error("訂單已被其他人更新。請重新整理後確認最新資料再操作。");
  var before = {};
  var values = {};
  if (action === "updateOrderStatus") {
    var statusField = table.headers.indexOf("Work_Status") >= 0 ? "Work_Status" : (table.headers.indexOf("Order_Status") >= 0 ? "Order_Status" : "");
    if (!statusField) throw new Error("Orders 缺少 Work_Status 或 Order_Status 欄位。");
    var current = String(found.row[statusField] || "新訂單");
    if([found.row.Order_Status,found.row.Work_Status].some(function(v){return ['已完成','完成','completed','已取消','取消','cancelled'].indexOf(String(v||'').trim().toLowerCase())>=0;}))throw new Error('已完成或已取消的訂單不可再次變更狀態。');
    var next = String((payload.changes || {}).status || "");
    var map = { pending: "待處理", preparing: "準備中", completed: "已完成", cancelled: "已取消" };
    if (!map[next]) throw new Error("訂單狀態無效。");
    if (["已完成", "完成", "已取消", "取消"].indexOf(current) >= 0) throw new Error("已完成或已取消的訂單不可再次變更狀態。");
    before[statusField] = current; values[statusField] = map[next];
    if(next==='cancelled'){
      ['Order_Status','Work_Status'].forEach(function(k){if(table.headers.indexOf(k)>=0){before[k]=found.row[k];values[k]='已取消';}});
    }
  } else {
    var c = payload.changes || {};
    var fieldMap = { pickupDate: "Pickup_Date", pickupTime: "Pickup_Time_Slot", name: "Customer_Name", phone: "Customer_Phone", amount: "Total_Amount", remarks: "Remarks" };
    Object.keys(fieldMap).forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(c, key)) return;
      var field = fieldMap[key];
      if (table.headers.indexOf(field) < 0) throw new Error("Orders 缺少必要欄位：" + field);
      var value = c[key];
      if (key === "amount") { value = Number(value); if (!isFinite(value) || value < 0) throw new Error("訂單金額無效。"); }
      if (key === "phone") value = String(value || "").trim();
      if ((key === "pickupTime" || key === "name") && !String(value || "").trim()) throw new Error("取餐時段與客戶姓名不可空白。");
      if (key === "pickupDate" && !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) throw new Error("取餐日期格式無效。");
      if(key==='pickupDate'&&String(value)!==operatorFormatDate_(found.row.Pickup_Date,'yyyy-MM-dd').slice(0,10)){
        if(operatorNormalizeWorkStatus_(found.row.Work_Status||found.row.Order_Status)==='cancelled')throw new Error('已取消訂單不可變更取餐日期。');
        var moveItems=operatorReadRows_(ss,'OrderItems').filter(function(item){return String(item.Order_ID||'')===orderId;});
        xiakaPrepareReservation_(ss,String(value),moveItems);
      }
      before[field] = (key === "phone" || key === "name") ? (found.row[field] ? "已設定" : "未設定") : found.row[field]; values[field] = value;
    });
    if (!Object.keys(values).length) throw new Error("沒有可更新的訂單欄位。");
  }
  if(Object.prototype.hasOwnProperty.call(values,"Customer_Phone"))table.sheet.getRange(found.rowNumber,table.headers.indexOf("Customer_Phone")+1).setNumberFormat("@");
  operatorWriteCells_(table.sheet, found.rowNumber, table.headers, values);
  var auditAfter = JSON.parse(JSON.stringify(values));
  if (Object.prototype.hasOwnProperty.call(auditAfter, "Customer_Phone")) auditAfter.Customer_Phone = "已更新";
  if (Object.prototype.hasOwnProperty.call(auditAfter, "Customer_Name")) auditAfter.Customer_Name = "已更新";
  operatorAudit_(ss, orderId, action, before, auditAfter, actor, payload.state);
  xiakaSyncProduct2_(ss);
  return { success: true, revision: revision + 1 };
}

function operatorWriteSettings_(ss, payload, actor) {
  var changes = payload.changes || {};
  if (Object.prototype.hasOwnProperty.call(changes, "todayOrderHours")) {
    return operatorWriteTodayOrderHours_(ss, payload, actor);
  }
  var table = operatorTable_(ss, "Settings", ["Setting_Key", "Setting_Value"]);
  var expected = changes.expected || {};
  var keys = { openTime: "Auto_Open_Time", closeTime: "Auto_Close_Time", pickupStartTime: "Pickup_Start_Time", pickupEndTime: "Pickup_End_Time", pickupIntervalMinutes: "Pickup_Slot_Interval_Minutes", businessDays: "Business_Days", disabledSlots: "Disabled_Time_Slots" };
  if (Object.prototype.hasOwnProperty.call(changes, "saturdayPickupStartTime")) keys.saturdayPickupStartTime = "Saturday_Pickup_Start_Time";
  var current = {};
  table.rows.forEach(function (row) { current[String(row.Setting_Key || "")] = row.Setting_Value; });
  var before = {}, after = {};
  Object.keys(keys).forEach(function (key) {
    var settingKey = keys[key];
      var currentValue = current[settingKey] == null ? "" : String(current[settingKey]).trim();
      if (["Auto_Open_Time", "Auto_Close_Time", "Pickup_Start_Time", "Pickup_End_Time", "Saturday_Pickup_Start_Time"].indexOf(settingKey) >= 0) currentValue = operatorFormatTime_(current[settingKey]);
    var expectedValue = expected[key];
    if (key === "businessDays") {
      var currentDays = currentValue.split(",").map(function (v) { return v.trim(); }).filter(Boolean).sort().join(",");
      var expectedDays = Array.isArray(expectedValue) ? expectedValue.slice().sort().join(",") : "";
      if (expectedValue !== undefined && currentDays !== expectedDays) throw new Error("每週營業日設定已被其他人修改，請重新載入。");
      if (!Array.isArray(changes.businessDays) || changes.businessDays.some(function (d) { return ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].indexOf(d) < 0; })) throw new Error("每週營業日資料無效。");
      after[settingKey] = changes.businessDays.join(",");
    } else if (key === "disabledSlots") {
      if (expectedValue !== undefined && currentValue.replace(/\s/g, "") !== String(expectedValue || "").replace(/\s/g, "")) throw new Error("停用取餐時段已被其他人修改，請重新載入。");
      after[settingKey] = Array.isArray(changes.disabledSlots) ? changes.disabledSlots.join(",") : "";
    } else {
      if (expectedValue !== undefined && String(expectedValue) !== currentValue) throw new Error(settingKey + " 已被其他人修改，請重新載入。");
      var value = key === "pickupIntervalMinutes" ? Number(changes[key]) : String(changes[key] || "");
      if (key === "pickupIntervalMinutes" && (!Number.isInteger(value) || value < 1 || value > 720)) throw new Error("取餐時段間隔必須為 1 至 720 的整數。");
      if (key !== "pickupIntervalMinutes" && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error(settingKey + " 時間格式無效。");
      after[settingKey] = value;
    }
    before[settingKey] = currentValue;
  });
  if (String(after.Auto_Open_Time) === String(after.Auto_Close_Time)) throw new Error("可訂餐開始時間與結束時間不可相同。");
  var pickupStartMinutes = Number(String(after.Pickup_Start_Time).slice(0, 2)) * 60 + Number(String(after.Pickup_Start_Time).slice(3, 5));
  var pickupEndMinutes = Number(String(after.Pickup_End_Time).slice(0, 2)) * 60 + Number(String(after.Pickup_End_Time).slice(3, 5));
  if (pickupEndMinutes <= pickupStartMinutes) throw new Error("可取餐結束時間必須晚於開始時間。");
  var saturdayStart = after.Saturday_Pickup_Start_Time || operatorFormatTime_(current.Saturday_Pickup_Start_Time);
  if (saturdayStart && after.Business_Days.split(",").indexOf("SAT") >= 0) {
    var saturdayMinutes = Number(saturdayStart.slice(0, 2)) * 60 + Number(saturdayStart.slice(3, 5));
    if (pickupEndMinutes <= saturdayMinutes) throw new Error("可取餐結束時間必須晚於週六開始時間。");
  }
  (Array.isArray(changes.disabledSlots) ? changes.disabledSlots : []).forEach(function (range) {
    if (!/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(String(range || "").replace(/\s/g, ""))) throw new Error("停用取餐時段格式無效。");
  });
  var stockChanges = Array.isArray(changes.stock) ? changes.stock : [];
  var validatedStock = [];
  if(stockChanges.length){
    var productTable=xiakaProduct2Table_(ss),counts=xiakaOrderCounts_(ss);
    stockChanges.forEach(function(item){
      var found=operatorFindProductRow_(productTable,item.id);if(!found)throw new Error('找不到商品：'+item.id);
      var snapshot=xiakaOperatorProduct_(found.row,counts);
      if(Number(item.expectedQuantity)!==snapshot.stockQty||Number(item.expectedReservedQty)!==snapshot.reservedQty||String(item.expectedListingStatus)!==snapshot.listingStatus)throw new Error('商品已更新，請重新載入後再儲存。');
      if(Number(item.quantity)!==snapshot.quantity)throw new Error('請使用每日庫存欄位調整供應量。');
      var nextStatus=item.manualHidden?'下架':(snapshot.manualHidden?'上架':found.row.Status);
      validatedStock.push({id:String(item.id),rowNumber:found.rowNumber,before:found.row.Status,status:nextStatus});
    });
  }
  var date = new Date();
  Object.keys(after).forEach(function (key) {
    var match = operatorFindRow_(table, function (row) { return String(row.Setting_Key || "").trim() === key; });
    if (match) operatorWriteCells_(table.sheet, match.rowNumber, table.headers, { Setting_Value: after[key] });
    else operatorAppendRow_(table.sheet, table.headers, { Setting_Key: key, Setting_Value: after[key], Description: "作業頁更新" });
  });
  validatedStock.forEach(function(item){
    if(String(item.before)===String(item.status))return;
    operatorWriteCells_(productTable.sheet,item.rowNumber,productTable.headers,{Status:item.status});
    operatorAudit_(ss,'PRODUCT-'+item.id,'updateProductStatus',{Status:item.before},{Status:item.status},actor,payload.state);
  });
  operatorAudit_(ss, "SETTINGS", "updateBusinessSettings", before, after, actor, payload.state);
  return { success: true, updatedAt: date.toISOString() };
}

function operatorWriteProductStatus_(ss, payload, actor) {
  var changes = payload.changes || {};
  var productId = String(changes.productId || "").trim();
  var nextStatus = String(changes.status || "").trim();
  if (!productId) throw new Error("缺少商品編號。");
  if (["上架", "下架"].indexOf(nextStatus) < 0) throw new Error("商品上架狀態無效。");
  var table = operatorTable_(ss, "product", ["Product_ID", "Status"]);
  var found = operatorFindProductRow_(table, productId);
  if (!found) throw new Error("找不到商品：" + productId);
  var rawStatus = found.row.Status;
  var currentStatus = rawStatus === false ? "FALSE" : (rawStatus === true ? "TRUE" : String(rawStatus == null ? "" : rawStatus).trim());
  var expectedStatus = String(changes.expectedStatus == null ? "" : changes.expectedStatus).trim();
  if (currentStatus !== expectedStatus) throw new Error("商品上架狀態已被其他人修改，請重新載入後再操作。");
  if (currentStatus === nextStatus) return { success: true, status: nextStatus, unchanged: true };
  operatorWriteCells_(table.sheet, found.rowNumber, table.headers, { Status: nextStatus });
  SpreadsheetApp.flush();
  var savedStatus = String(table.sheet.getRange(found.rowNumber, table.headers.indexOf("Status") + 1).getValue() || "").trim();
  if (savedStatus !== nextStatus) throw new Error("商品狀態寫入後核對失敗：" + productId);
  operatorAudit_(ss, "PRODUCT-" + productId, "updateProductStatus", { Status: currentStatus }, { Status: nextStatus }, actor, payload.state);
  return { success: true, status: nextStatus };
}

function operatorDailyRecord_(ss, date) {
  var table = operatorEnsureHeaders_(ss, "Daily_Settlements", ["Settlement_Date", "Status", "Opening_Float", "Waste_Cost_Manual", "Notes", "Closed_At", "Closed_By", "Reopened_At", "Reopened_By", "Cash_Sales_Amount", "Counted_Cash", "Opening_Status", "Expense_Details_JSON", "Updated_At", "Updated_By", "Revision", "Inventory_Notes", "Finance_Status", "Finance_Revision", "Finance_Updated_At", "Finance_Updated_By", "Finance_Closed_At", "Finance_Closed_By"].concat(XIAKA_CASH_HEADERS_));
  var found = operatorFindRow_(table, function (row) { return operatorFormatDate_(row.Settlement_Date, "yyyy-MM-dd") === date; });
  return { table: table, found: found };
}

function operatorInventoryRows_(ss, date, inventory, mode, actor) {
  var table = operatorTable_(ss, "Settlement_Inventory_Counts", ["Settlement_Date", "Product_ID"]);
  var productTable = operatorTable_(ss, "product", ["Product_ID"]);
  Object.keys(inventory || {}).forEach(function (productId) {
    var item = inventory[productId] || {};
    if(mode==="opening"&&xiakaBlank_(item.incoming)&&xiakaBlank_(item.reserved))return;
    [item.incoming, item.reserved, item.orderPrep].forEach(function (quantity) {
      if (!xiakaBlank_(quantity) && (!isFinite(Number(quantity)) || Number(quantity) < 0 || false)) throw new Error("商品貨量必須為非負數，可填原規格等值小數。");
    });
    var product = operatorFindRow_(productTable, function (row) { return String(row.Product_ID || "") === productId; });
    if (!product) throw new Error("找不到商品編號：" + productId);
    var found = operatorFindRow_(table, function (row) { return operatorFormatDate_(row.Settlement_Date, "yyyy-MM-dd") === date && String(row.Product_ID || "") === productId; });
    var values = { Settlement_Date: date, Product_ID: productId };
    if (mode === "opening") {
      values.Incoming_Qty = xiakaBlank_(item.incoming)?"":xiakaNum_(item.incoming,"進貨數量");
      values.Opening_Stock_Qty = xiakaBlank_(item.reserved)?"":xiakaNum_(item.reserved,"保留數量");
    } else {
      values.Counted_Qty = Math.max(0, Number(item.reserved) || 0);
      values.Reorder_Qty = Math.max(0, Number(item.orderPrep) || 0);
    }
    if (found) operatorWriteCells_(table.sheet, found.rowNumber, table.headers, values);
    else {
      values.Item_Name = product.row.Online_Name || product.row.Item_Name || productId;
      values.Unit = product.row.Unit || "";
      var inventoryRow = operatorFirstEmptyDataRow_(table.sheet, table.headers, "Settlement_Date", 3);
      operatorWriteCells_(table.sheet, inventoryRow, table.headers, values);
    }
  });
}

function xiakaDateMillis_(value) {
  var text=String(value||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(text))throw new Error('攤分日期格式無效。');
  var stamp=Date.parse(text+'T00:00:00Z');
  if(!isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==text)throw new Error('攤分日期不存在。');
  return stamp;
}
function xiakaExpenseAllocation_(item,date) {
  var start=String(item.allocationStart||date),end=String(item.allocationEnd||start);
  var first=xiakaDateMillis_(start),last=xiakaDateMillis_(end),days=(last-first)/86400000+1;
  if(days<1||days>366)throw new Error('攤分日期需依先後順序，最多 366 天。');
  var amount=Number(item.amount);
  if(!isFinite(amount)||amount<0||!Number.isSafeInteger(Math.round(amount*100))||Math.abs(amount*100-Math.round(amount*100))>1e-6)throw new Error('支出金額須為非負數，最多兩位小數。');
  var cents=Math.round(amount*100),base=Math.floor(cents/days),rows=[];
  for(var i=0;i<days;i++)rows.push({date:new Date(first+i*86400000).toISOString().slice(0,10),amount:(i===days-1?cents-base*(days-1):base)/100});
  return {start:start,end:end,days:days,rows:rows};
}
/** Patch only one owned expense row; preserve other columns and native formulas. */
function xiakaPatchExpenseRow_(sheet,rowNumber,headers,values) {
  var range=sheet.getRange(rowNumber,1,1,headers.length),row=range.getValues()[0],formulas=range.getFormulas()[0];
  headers.forEach(function(header,i){if(formulas[i])row[i]=formulas[i];if(Object.prototype.hasOwnProperty.call(values,header))row[i]=values[header];});
  range.setValues([row]);
}
function operatorWriteExpenseRecords_(ss,date,expenses,actor) {
  var plans=(expenses||[]).map(function(item){return {item:item,allocation:xiakaExpenseAllocation_(item,date)};});
  var table=operatorEnsureHeaders_(ss,'Expenses',['Expense_ID','Date','Category','Amount','Description','Recorded_By','Status','Payment_Source','Payment_Date','Source_Expense_ID','Allocation_Start_Date','Allocation_End_Date']);
  var prefix='OPR-'+date.replace(/-/g,'')+'-',existing={},active={},append=[];
  table.rows.forEach(function(row,index){var id=String(row.Expense_ID||'');if(id.indexOf(prefix)===0){if(existing[id])throw new Error('支出明細編號重複，請先核對。');existing[id]=table.rowNumbers[index];}});
  plans.forEach(function(plan,index){
    var item=plan.item,allocation=plan.allocation,source=prefix+('000'+(index+1)).slice(-3);
    allocation.rows.forEach(function(part){
      var id=allocation.days===1?source:source+'-'+part.date.replace(/-/g,'');active[id]=true;
      var values={Expense_ID:id,Date:part.date,Category:String(item.category||'其他'),Amount:part.amount,Description:[String(item.name||''),String(item.note||'')].filter(Boolean).join('｜'),Recorded_By:actor.name||actor.email,Status:'啟用',Payment_Source:item.paymentSource,Payment_Date:date,Source_Expense_ID:source,Allocation_Start_Date:allocation.start,Allocation_End_Date:allocation.end};
      if(existing[id])xiakaPatchExpenseRow_(table.sheet,existing[id],table.headers,values);else append.push(table.headers.map(function(h){return Object.prototype.hasOwnProperty.call(values,h)?values[h]:'';}));
    });
  });
  Object.keys(existing).forEach(function(id){if(!active[id])xiakaPatchExpenseRow_(table.sheet,existing[id],table.headers,{Amount:0,Status:'已移除'});});
  if(append.length){var start=table.sheet.getLastRow()+1,last=start+append.length-1;if(last>table.sheet.getMaxRows())table.sheet.insertRowsAfter(table.sheet.getMaxRows(),last-table.sheet.getMaxRows());table.sheet.getRange(start,1,append.length,table.headers.length).setValues(append);}
}

function operatorWriteOpening_(ss, payload, actor) {
  var c = payload.changes || {};
  var date = String(c.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ["draft", "completed"].indexOf(c.status) < 0) throw new Error("開店日期或狀態無效。");
  var record = operatorDailyRecord_(ss, date), table = record.table;
  var found = record.found;
  var openingStatus = found ? String(found.row.Opening_Status || "").trim() : "";
  var wasCompleted = openingStatus.toLowerCase() === "completed" || openingStatus.indexOf("已完成") >= 0;
  var editingCompleted = c.allowCompletedEdit === true;
  if (wasCompleted && !editingCompleted) throw new Error("這一天已完成開店，請使用「修改開店資料」後再儲存。");
  if (editingCompleted && (!found || !wasCompleted || c.status !== "completed")) throw new Error("開店修改狀態無效，請重新載入後操作。");
  var revision = found ? Number(found.row.Revision) || 0 : 0;
  if (Number(c.revision || 0) !== revision) throw new Error("開店資料已被其他人更新，請重新載入後核對。");
  var requestedProductStatuses = c.productStatuses && typeof c.productStatuses === "object" ? c.productStatuses : {};
  var productStatusUpdates = [];
  var productStatusKeys = Object.keys(requestedProductStatuses);
  if(date<xiakaDailyDate_()&&productStatusKeys.length)throw new Error("歷史日期僅可補登貨量；商品上下架請在當日操作。");
  if (productStatusKeys.length) {
    var productStatusTable = operatorTable_(ss, "product", ["Product_ID", "Status"]);
    productStatusKeys.forEach(function (productId) {
      var change = requestedProductStatuses[productId] || {};
      var nextStatus = String(change.status || "").trim();
      if (["上架", "下架"].indexOf(nextStatus) < 0) throw new Error("商品上架狀態無效：" + productId);
      var product = operatorFindProductRow_(productStatusTable, productId);
      if (!product) throw new Error("找不到商品：" + productId);
      var rawStatus = product.row.Status;
      var currentStatus = rawStatus === false ? "FALSE" : (rawStatus === true ? "TRUE" : String(rawStatus == null ? "" : rawStatus).trim());
      var expectedStatus = String(change.expectedStatus == null ? "" : change.expectedStatus).trim();
      if (currentStatus !== expectedStatus) throw new Error("商品「" + productId + "」上架狀態已被其他人修改，請重新載入後再儲存。");
      if (currentStatus !== nextStatus) productStatusUpdates.push({ id: String(productId), rowNumber: product.rowNumber, currentStatus: currentStatus, nextStatus: nextStatus });
    });
  }
  var supplyPlan=xiakaOpeningSupplyPlan_(ss,date,c.inventory||{});
  var values = { Settlement_Date: date, Opening_Status: c.status, Opening_Float: Math.max(0, Number(c.floatAmount) || 0), Weather: String(c.weather || ""), Opening_Notes: String(c.note || ""), Updated_At: new Date(), Updated_By: actor.name || actor.email, Revision: revision + 1 };
  if (c.status === "completed" && !wasCompleted) { values.Opened_At = new Date(); values.Opened_By = actor.name || actor.email; }
  if (found) operatorWriteCells_(table.sheet, found.rowNumber, table.headers, values);
  else {
    var openingRow = operatorFirstEmptyDataRow_(table.sheet, table.headers, "Settlement_Date", 3);
    operatorWriteCells_(table.sheet, openingRow, table.headers, values);
  }
  operatorInventoryRows_(ss, date, c.inventory, "opening", actor);
  xiakaApplyOpeningSupply_(ss,supplyPlan);
  if (productStatusUpdates.length) {
    productStatusUpdates.forEach(function (item) {
      operatorWriteCells_(productStatusTable.sheet, item.rowNumber, productStatusTable.headers, { Status: item.nextStatus });
      operatorAudit_(ss, "PRODUCT-" + item.id, "updateProductStatus", { Status: item.currentStatus }, { Status: item.nextStatus }, actor, payload.state);
    });
    SpreadsheetApp.flush();
    productStatusUpdates.forEach(function (item) {
      var savedStatus = String(productStatusTable.sheet.getRange(item.rowNumber, productStatusTable.headers.indexOf("Status") + 1).getValue() || "").trim();
      if (savedStatus !== item.nextStatus) throw new Error("商品狀態寫入後核對失敗：" + item.id);
    });
  }
  operatorAudit_(ss, "SETTLEMENT-" + date, editingCompleted ? "editCompletedOpening" : "saveOpening", { status: openingStatus, revision: revision }, { status: c.status, floatAmount: values.Opening_Float, weather: values.Weather, inventory: c.inventory || {}, product2Synced:supplyPlan.length }, actor, payload.state);
  return { success: true, product2Synced:date<xiakaDailyDate_()?0:supplyPlan.length, historySynced:supplyPlan.length };
}

function operatorWriteSettlement_(ss,payload,actor) {
  var c=payload.changes||{},date=String(c.date||'');
  if(c.scope!=='inventory')throw new Error('請重新載入新版 operator，商品盤點與收支帳需分開儲存。');
  xiakaDateMillis_(date);
  if(['draft','closed'].indexOf(c.status)<0)throw new Error('盤點狀態無效。');
  var record=operatorDailyRecord_(ss,date),table=record.table,found=record.found,revision=found?Number(found.row.Revision)||0:0;
  if(Number(c.revision||0)!==revision)throw new Error('盤點資料已被其他人更新，請重新載入。');
  if(found&&/^(closed|已結算|完成)$/i.test(String(found.row.Status||'').trim()))throw new Error('商品盤點已結算，請先重開。');
  var values={Settlement_Date:date,Status:c.status,Waste_Cost_Manual:xiakaNum_(c.wasteAmount,'報廢成本'),Inventory_Notes:String(c.note||''),Updated_At:new Date(),Updated_By:actor.name||actor.email,Revision:revision+1};
  if(!found||!found.row.Finance_Status)values.Finance_Status=xiakaFinanceStatus_(found?found.row:{});
  if(c.status==='closed'){values.Closed_At=new Date();values.Closed_By=actor.name||actor.email;}
  operatorInventoryRows_(ss,date,c.inventory,'settlement',actor);
  xiakaInventorySnapshot_(ss).forEach(function(r){if(r.Business_Date===date)xiakaArchiveInventory_(ss,r);});
  var rowNumber=found?found.rowNumber:operatorFirstEmptyDataRow_(table.sheet,table.headers,'Settlement_Date',3);
  operatorWriteCells_(table.sheet,rowNumber,table.headers,values);
  operatorAudit_(ss,'SETTLEMENT-'+date,'saveSettlement',{revision:revision},{status:c.status,inventory:c.inventory||{},wasteAmount:values.Waste_Cost_Manual},actor,payload.state);
  return {success:true,revision:revision+1};
}
function xiakaFinanceStatus_(row) {
  return String(row.Finance_Status||(/^(closed|已結算|完成)$/i.test(String(row.Status||'').trim())?'closed':'draft'));
}
function operatorWriteFinancialSettlement_(ss,payload,actor) {
  var c=payload.changes||{},date=String(c.date||'');xiakaDateMillis_(date);
  if(['draft','closed'].indexOf(c.status)<0)throw new Error('收支帳狀態無效。');
  var record=operatorDailyRecord_(ss,date),table=record.table,found=record.found,row=found?found.row:{},revision=Number(row.Finance_Revision)||0;
  if(Number(c.financeRevision||0)!==revision)throw new Error('收支帳已被其他人更新，請重新載入。');
  if(xiakaFinanceStatus_(row)==='closed')throw new Error('收支帳已結算，請先重開收支帳。');
  if(!Array.isArray(c.expenses)||c.expenses.length>300)throw new Error('支出明細無效。');
  var expenses=c.expenses.map(function(item){
    var allocation=xiakaExpenseAllocation_(item,date),source=String(item.paymentSource||'');
    if(['錢櫃現金','LINE Pay','其他'].indexOf(source)<0)throw new Error('請確認每筆支出的付款來源。');
    return {category:String(item.category||'其他'),name:String(item.name||''),amount:Number(item.amount),note:String(item.note||''),paymentSource:source,allocationStart:allocation.start,allocationEnd:allocation.end};
  });
  var cash=xiakaSettlementCash_(Object.assign({},c,{cashAdded:Number(row.Cash_Added_Amount)||0}),expenses,row.Opening_Float||0);
  var values={Settlement_Date:date,Expense_Details_JSON:JSON.stringify(expenses),Notes:String(c.note||''),Finance_Status:c.status,Finance_Revision:revision+1,Finance_Updated_At:new Date(),Finance_Updated_By:actor.name||actor.email};
  Object.keys(cash).forEach(function(k){values[k]=cash[k];});
  if(c.status==='closed'){values.Finance_Closed_At=new Date();values.Finance_Closed_By=actor.name||actor.email;}
  operatorWriteExpenseRecords_(ss,date,expenses,actor);
  var rowNumber=found?found.rowNumber:operatorFirstEmptyDataRow_(table.sheet,table.headers,'Settlement_Date',3);
  operatorWriteCells_(table.sheet,rowNumber,table.headers,values);
  operatorAudit_(ss,'FINANCE-'+date,'saveFinancialSettlement',{revision:revision},{status:c.status,cash:cash,expenses:expenses},actor,payload.state);
  return {success:true,financeRevision:revision+1};
}
function operatorReopenFinancialSettlement_(ss,payload,actor) {
  var c=payload.changes||{},date=String(c.date||'');xiakaDateMillis_(date);
  var record=operatorDailyRecord_(ss,date),found=record.found;
  if(!found||xiakaFinanceStatus_(found.row)!=='closed')throw new Error('收支帳尚未完成結算。');
  var revision=Number(found.row.Finance_Revision)||0;
  if(Number(c.financeRevision||0)!==revision)throw new Error('收支帳已更新，請重新載入。');
  operatorWriteCells_(record.table.sheet,found.rowNumber,record.table.headers,{Finance_Status:'reopened',Finance_Revision:revision+1,Finance_Updated_At:new Date(),Finance_Updated_By:actor.name||actor.email});
  operatorAudit_(ss,'FINANCE-'+date,'reopenFinancialSettlement',{revision:revision},{status:'reopened'},actor,payload.state);
  return {success:true,financeRevision:revision+1};
}

function operatorReopenSettlement_(ss, payload, actor) {
  var date = String((payload.changes || {}).date || ""), record = operatorDailyRecord_(ss, date), found = record.found;
  var currentStatus = found ? String(found.row.Status || "").trim() : "";
  if (!found || !(currentStatus.toLowerCase() === "closed" || currentStatus.indexOf("已結算") >= 0 || currentStatus === "完成")) throw new Error("找不到已完成的結算資料。");
  var revision = Number(found.row.Revision) || 0;
  if (Number((payload.changes || {}).revision || 0) !== revision) throw new Error("結算資料已被其他人更新，請重新載入。");
  operatorWriteCells_(record.table.sheet, found.rowNumber, record.table.headers, { Finance_Status: xiakaFinanceStatus_(found.row), Status: "reopened", Reopened_At: new Date(), Reopened_By: actor.name || actor.email, Updated_At: new Date(), Updated_By: actor.name || actor.email, Revision: revision + 1 });
  operatorAudit_(ss, "SETTLEMENT-" + date, "reopenSettlement", { status: "closed" }, { status: "reopened" }, actor, payload.state);
  return { success: true, revision: revision + 1 };
}

/** Validate product quantities and canonical prices before any onsite write. */
function xiakaOnsiteProductLines_(ss,items) {
  if(!Array.isArray(items)||!items.length||items.length>200)throw new Error('產品訂單必須有有效商品明細。');
  var products=xiakaProductMap_(ss),options=xiakaOptionsMap_(ss),byId={};
  items.forEach(function(item){
    var id=String(item.id||'').trim(),q=Number(item.qty),product=products[id];
    if(!product)throw new Error('找不到商品：'+id);
    if(!Number.isSafeInteger(q)||q<=0)throw new Error('商品數量必須為正整數。');
    var line=xiakaCanonicalOptionLine_(product,{Product_ID:id,Quantity:q,Unit_Price:Number(item.price),Subtotal:Number(item.price)*q,Option_ID:item.optionId||'',Is_Gift:false},options,true);
    var key=id+'|'+line.Option_ID;
    if(byId[key]){
      byId[key].Quantity+=q;
      var ticks=xiakaLineTicks_(byId[key]);byId[key].Inventory_Quantity=ticks/15;
      byId[key].Inventory_Base_Qty=Number((Number(product.Conversion_Factor||0)*ticks/15).toFixed(10));
      byId[key].Subtotal=byId[key].Quantity*byId[key].Unit_Price;
    }else byId[key]=line;
    if(!Number.isSafeInteger(byId[key].Subtotal*100))throw new Error('商品金額過大。');
  });return Object.keys(byId).map(function(key){return byId[key];});
}
function xiakaRemoveOnsiteOrder_(ss,id) {
  ['OrderItems','Orders'].forEach(function(name){
    var table=operatorTable_(ss,name,['Order_ID']);
    for(var i=table.rows.length-1;i>=0;i--)if(String(table.rows[i].Order_ID||'')===id)table.sheet.deleteRow(table.rowNumbers[i]);
  });
}
function operatorCreateOnsiteOrder_(ss, payload, actor) {
  var c=payload.changes||{},amount=Number(c.amount),productMode=c.entryMode==='products';
  if(!isFinite(amount)||amount<=0)throw new Error('現場訂單金額必須大於 0。');
  var paymentMethod=c.paymentMethod===undefined?'cash':String(c.paymentMethod);
  if(['cash','line_pay'].indexOf(paymentMethod)<0)throw new Error('付款方式無效。');
  var paymentStatus=paymentMethod==='line_pay'?'LINE Pay付款':'現金付款';
  var orders=operatorTable_(ss,'Orders',['Order_ID','Payment_Status']),details=operatorTable_(ss,'OrderItems',['Order_ID']);
  var now=new Date(),systemId='POS-'+String(payload.state||'');
  var existing=operatorFindRow_(orders,function(row){return String(row.Order_ID||'')===systemId;});
  if(existing){
    if(Number(existing.row.Total_Amount)!==amount||String(existing.row.Payment_Status)!==paymentStatus)throw new Error('此交易已記錄，金額或付款方式不一致，請核對訂單。');
    var existingDetail=operatorFindRow_(details,function(row){return String(row.Order_ID||'')===systemId;});
    if(!existingDetail){
      if(productMode)throw new Error('此產品訂單明細不完整，請先核對，勿重複收款。');
      operatorAppendRow_(details.sheet,details.headers,{Order_ID:systemId,Product_ID:'POS',Item_Name:'現場計算',Quantity:1,Unit_Price:amount,Subtotal:amount});
    }
    return {success:true,orderId:String(existing.row.Customer_Order_Code||systemId),duplicate:true};
  }
  var lines=productMode?xiakaOnsiteProductLines_(ss,c.items):[{Product_ID:'POS',Item_Name:'現場計算',Quantity:1,Unit_Price:amount,Subtotal:amount}];
  if(productMode){
    var cents=lines.reduce(function(sum,line){return sum+Math.round(line.Subtotal*100);},0);
    if(!Number.isSafeInteger(cents)||Math.abs(amount*100-cents)>1e-6)throw new Error('商品小計與訂單金額不一致。');
    details=operatorEnsureHeaders_(ss,'OrderItems',['Order_ID','Product_ID','Item_Name','Quantity','Unit_Price','Subtotal','Is_Gift'].concat(XIAKA_OPTION_SNAPSHOT_HEADERS_));
  }
  var code=generateCustomerOrderCode_(now,'','',orders.sheet),started=false;
  try{
    started=true;
    operatorAppendRow_(orders.sheet,orders.headers,{Order_ID:systemId,Customer_Order_Code:code,Order_Time:now,Pickup_Date:Utilities.formatDate(now,'Asia/Taipei','yyyy-MM-dd'),Pickup_Time_Slot:'現場',Customer_Name:'現場交易',Customer_Phone:'',Total_Amount:amount,Payment_Status:paymentStatus,Order_Status:'已完成',Work_Status:'已完成',Order_Type:'現場交易',Remarks:String(c.remarks||'')});
    lines.forEach(function(line){operatorAppendRow_(details.sheet,details.headers,Object.assign({},line,{Order_ID:systemId}));});
    operatorAudit_(ss,systemId,'createOnsiteOrder',{}, {amount:amount,payment:paymentStatus,entryMode:productMode?'products':'calculator',items:lines},actor,payload.state);
    return {success:true,orderId:code};
  }catch(error){
    if(started){try{xiakaRemoveOnsiteOrder_(ss,systemId);}catch(rollback){throw new Error('現場訂單寫入中斷且回復未完成，請勿重複送出，請先核對。');}}
    throw error;
  }
}

/**
 * 將 POST 的回覆暫存，供前端以 JSONP 分段輪詢取得。
 * state 由前端使用 48 位十六進位隨機值產生；快取期限短，避免回覆長期留存。
 */
function operatorStoreResponse_(state, message) {
  state = String(state || "");
  if (!/^[a-f0-9]{48}$/.test(state)) throw new Error("作業頁回覆狀態無效。");
  var serialized = JSON.stringify(message);
  var chunkSize = 24000; // <=72 KB UTF-8, below each cache entry limit.
  var chunks = [];
  for (var start = 0; start < serialized.length;) {
    var end = Math.min(start + chunkSize, serialized.length);
    // 不要把 UTF-16 surrogate pair 切成兩段，避免中文字以外的符號損壞。
    if (end < serialized.length && end > start) {
      var lastCode = serialized.charCodeAt(end - 1);
      if (lastCode >= 0xD800 && lastCode <= 0xDBFF) end--;
    }
    chunks.push(serialized.slice(start, end));
    start = end;
  }
  if (chunks.length < 1 || chunks.length > 500) throw new Error("作業頁回覆資料過大，無法暫存。");
  var cache = CacheService.getScriptCache();
  var prefix = "operator:" + state + ":";
  for (var i = 0; i < chunks.length; i++) cache.put(prefix + "chunk:" + i, chunks[i], 180);
  cache.put(prefix + "meta", JSON.stringify({ ready: true, chunkCount: chunks.length }), 180);
}

function operatorPollResponse_(state, mode, part) {
  state = String(state || "");
  mode = String(mode || "");
  if (!/^[a-f0-9]{48}$/.test(state)) return { error: "作業頁回覆狀態無效。" };
  var cache = CacheService.getScriptCache();
  var prefix = "operator:" + state + ":";
  if (mode === "meta") {
    var meta = cache.get(prefix + "meta");
    if(!meta)return {pending:true};
    var result=JSON.parse(meta),first=cache.get(prefix+"chunk:0");
    if(first!==null)result.firstChunk=first;
    return result;
  }
  if (mode === "chunk") {
    var index = Number(part);
    if (!Number.isInteger(index) || index < 0 || index >= 500) return { error: "回覆分段編號無效。" };
    var chunk = cache.get(prefix + "chunk:" + index);
    return chunk === null ? { pending: true } : { value: chunk };
  }
  return { error: "不支援的作業頁輪詢模式。" };
}

var XIAKA_OPERATOR_GRID_CACHE_ = null;
/** Request-local only: never reuse a snapshot between requests or writes. */
function operatorReadGrid_(sheet,name) {
  if(!XIAKA_OPERATOR_GRID_CACHE_)return sheet.getDataRange().getValues();
  if(!Object.prototype.hasOwnProperty.call(XIAKA_OPERATOR_GRID_CACHE_,name))XIAKA_OPERATOR_GRID_CACHE_[name]=sheet.getDataRange().getValues();
  return XIAKA_OPERATOR_GRID_CACHE_[name];
}
function getOperatorReadSnapshot_(context) {
  var previous=XIAKA_OPERATOR_GRID_CACHE_;
  XIAKA_OPERATOR_GRID_CACHE_={};
  try{return getOperatorReadSnapshotUncached_(context); }finally{XIAKA_OPERATOR_GRID_CACHE_=previous;}
}
function getOperatorReadSnapshotUncached_(context) {
  var ss = context ? context.view : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("無法取得此 GAS 綁定的試算表。");

  var orderItemsById = {};
  var orderItemRows = operatorReadRows_(ss, "OrderItems");
  orderItemRows.forEach(function (row) {
    var orderId = String(row.Order_ID || "").trim();
    if (!orderId || orderId === "訂單編號") return;
    if (!orderItemsById[orderId]) orderItemsById[orderId] = [];
    var name = String(row.Item_Name || row.Product_ID || "商品").trim();
    var qty = Number(row.Quantity) || 0;
    orderItemsById[orderId].push(name + " × " + qty);
  });

  var auditRevisionByOrder = {};
  operatorReadRows_(ss, "Order_Audit_Log").forEach(function (row) {
    var id = String(row.Order_ID || "");
    if (id) auditRevisionByOrder[id] = (auditRevisionByOrder[id] || 0) + 1;
  });
  var orderRows = operatorReadRows_(ss, "Orders");
  var orderMetaById = {};
  var orders = orderRows.map(function (row) {
    var orderId = String(row.Order_ID || "").trim();
    if (!orderId || orderId === "訂單編號") return null;
    var workStatus = String(row.Work_Status || row.Order_Status || "").trim();
    var status = operatorNormalizeWorkStatus_(workStatus);
    orderMetaById[orderId] = { date: operatorFormatDate_(row.Pickup_Date, "yyyy-MM-dd"), status: status };
    return {
      id: String(row.Customer_Order_Code || orderId),
      systemId: orderId,
      orderTime: operatorFormatDate_(row.Order_Time, "yyyy-MM-dd HH:mm"),
      pickupDate: operatorFormatDate_(row.Pickup_Date, "yyyy-MM-dd"),
      pickupTime: String(row.Pickup_Time_Slot || ""),
      name: String(row.Customer_Name || ""),
      phone: String(row.Customer_Phone || ""),
      amount: Number(row.Total_Amount) || 0,
      payment: String(row.Payment_Status || ""),
      status: status,
      items: orderItemsById[orderId] || [],
      remarks: String(row.Remarks || ""),
      revision: auditRevisionByOrder[orderId] || 0
    };
  }).filter(function (row) { return !!row; });

  var productCounts=(!context||context.options.includeProducts)?xiakaOrderCounts_(ss):{},productOptions=(!context||context.options.includeProducts)?xiakaOptionsMap_(ss):{};
  var products=(!context||context.options.includeProducts)?operatorReadRows_(ss,'product').map(function(row){return xiakaOperatorProduct_(row,productCounts,productOptions);}).filter(Boolean):[];

  var settingRows = operatorReadRows_(ss, "Settings");
  var settingsMap = {};
  settingRows.forEach(function (row) {
    if (row.Setting_Key) settingsMap[String(row.Setting_Key).trim()] = row.Setting_Value;
  });
  var statusValue = String(settingsMap.Store_Status || "OPEN").trim().toUpperCase();

  var pickupSlots = operatorReadRows_(ss, "Pickup_Slots").map(function (row) {
    if (String(row.Pickup_Date || "") === "取餐日期") return null;
    return {
      date: operatorFormatDate_(row.Pickup_Date, "yyyy-MM-dd"),
      time: String(row.Start_Time || "") + (row.End_Time ? "–" + String(row.End_Time) : ""),
      enabled: row.Is_Enabled === true || ["TRUE", "1", "是", "開放"].indexOf(String(row.Is_Enabled).toUpperCase()) >= 0
    };
  }).filter(function (row) { return !!row; });

  var businessCalendar = operatorReadRows_(ss, "Business_Calendar").map(function (row) {
    var date = operatorFormatDate_(row.Business_Date, "yyyy-MM-dd");
    if (!date || date === "營業日期") return null;
    var closedValue = String(row.Is_Closed || "").trim().toUpperCase();
    return {
      date: date,
      businessType: String(row.Business_Type || "").trim().toUpperCase(),
      closed: String(row.Business_Type || "").trim().toUpperCase() === "CLOSED" || (!String(row.Business_Type || "").trim() && (row.Is_Closed === true || ["TRUE", "1", "是", "休息"].indexOf(closedValue) >= 0)),
      openTime: operatorFormatTime_(row.Order_Open_Time),
      closeTime: operatorFormatTime_(row.Order_Close_Time),
      note: String(row.Special_Note || "")
    };
  }).filter(function (row) { return !!row; });

  var allocatedCostsByDate={};
  operatorReadRows_(ss,"Expenses").forEach(function(e){if(e.Source_Expense_ID){var key=operatorFormatDate_(e.Date,"yyyy-MM-dd");allocatedCostsByDate[key]=(allocatedCostsByDate[key]||0)+(Number(e.Amount)||0);}});
  var settlements = {};
  var openings = {};
  operatorReadRows_(ss, "Daily_Settlements").forEach(function (row) {
    var date = operatorFormatDate_(row.Settlement_Date, "yyyy-MM-dd");
    if (!date || date === "結算日期") return;
    var rawStatus = String(row.Status || "").trim();
    var settlementStatus = rawStatus.indexOf("已結算") >= 0 || rawStatus.toLowerCase() === "closed"
      ? "closed"
      : (rawStatus.indexOf("重開") >= 0 || rawStatus.toLowerCase() === "reopened" ? "reopened" : "draft");
    settlements[date] = {
      date: date,
      status: settlementStatus,
      cashSales: Number(row.Cash_Sales_Amount) || 0,
      wasteAmount: Number(row.Waste_Cost_Manual) || 0,
      floatAmount: Number(row.Opening_Float) || 0,
      countedCash: xiakaBlank_(row.Counted_Cash) ? "" : Number(row.Counted_Cash),
      cashCounts: Object.fromEntries(XIAKA_CASH_DENOMINATIONS_.map(function(value){return [value,xiakaBlank_(row["Cash_Count_"+value]) ? "" : Number(row["Cash_Count_"+value])];})),
      linePaySales: Number(row.Line_Pay_Sales_Amount) || 0,
      linePayRefund: Number(row.Line_Pay_Refund_Amount) || 0,
      cashRefund: Number(row.Cash_Refund_Amount) || 0,
      cashAdded: Number(row.Cash_Added_Amount) || 0,
      cashRemoved: Number(row.Cash_Removed_Amount) || 0,
      cashDrawerExpense: xiakaBlank_(row.Cash_Drawer_Expense_Amount) ? "" : Number(row.Cash_Drawer_Expense_Amount),
      expectedCash: xiakaBlank_(row.Expected_Cash) ? "" : Number(row.Expected_Cash),
      salesNet: xiakaBlank_(row.Sales_Net_Amount) ? "" : Number(row.Sales_Net_Amount),
      note: String(!row.Finance_Status && !row.Inventory_Notes ? row.Notes || "" : row.Inventory_Notes || ""),
      financeNote: String(row.Notes || ""),
      financeStatus: xiakaFinanceStatus_(row),
      financeRevision: Number(row.Finance_Revision) || 0,
      financeUpdatedAt: operatorFormatDate_(row.Finance_Updated_At || row.Updated_At, "yyyy-MM-dd HH:mm"),
      financeActor: String(row.Finance_Updated_By || row.Updated_By || ""),
      expenseBaseAmount: String(row.Expense_Details_JSON || "").trim() ? 0 : Math.max(0,(Number(row.Expense_Total)||0)-(allocatedCostsByDate[date]||0)),
      expenses: (function () { try { return JSON.parse(String(row.Expense_Details_JSON || "[]")); } catch (_) { return []; } })(),
      allocatedExpenseAmount: Number(row.Expense_Total) || 0,
      expenseAmount: (function(){try{return JSON.parse(String(row.Expense_Details_JSON||"[]")).reduce(function(sum,item){return sum+(Number(item.amount)||0);},0);}catch(_){return Number(row.Expense_Total)||0;}})(),
      revision: Number(row.Revision) || 0,
      updatedAt: operatorFormatDate_(row.Updated_At || row.Closed_At || row.Created_At, "yyyy-MM-dd HH:mm"),
      actor: String(row.Updated_By || row.Closed_By || row.Created_By || ""),
      inventoryCounts: {},
      inventory: {}
    };
    if (row.Opening_Status) openings[date] = {
      date: date,
      status: /^(completed|已完成|完成)$/i.test(String(row.Opening_Status).trim()) ? "completed" : "draft",
      floatAmount: Number(row.Opening_Float) || 0,
      weather: String(row.Weather || ""),
      note: String(row.Opening_Notes || ""),
      updatedAt: operatorFormatDate_(row.Updated_At || row.Opened_At, "yyyy-MM-dd HH:mm"),
      actor: String(row.Updated_By || row.Opened_By || ""),
      revision: Number(row.Revision) || 0,
      inventory: {}
    };
  });

  operatorReadRows_(ss, "Settlement_Inventory_Counts").forEach(function (row) {
    var date = operatorFormatDate_(row.Settlement_Date, "yyyy-MM-dd");
    var productId = String(row.Product_ID || "").trim();
    if (!date || date === "盤點日期" || !productId) return;
    if (!settlements[date]) settlements[date] = { date: date, status: "draft", inventoryCounts: {}, inventory: {} };
    if (!settlements[date].inventory) settlements[date].inventory = {};
    settlements[date].inventoryCounts[productId] = Number(row.Counted_Qty) || 0;
    settlements[date].inventory[productId] = {
      sold: Number(row.Sold_Qty) || 0,
      waste: Number(row.Waste_Qty) || 0,
      reserved: Number(row.Counted_Qty) || 0,
      orderPrep: Number(row.Reorder_Qty) || 0
    };
    if (openings[date]) openings[date].inventory[productId] = {
      incoming: xiakaBlank_(row.Incoming_Qty)?"":Number(row.Incoming_Qty),
      reserved: xiakaBlank_(row.Opening_Stock_Qty)?"":Number(row.Opening_Stock_Qty),
      ordered: Number(row.Reserved_Qty) || 0
    };
  });

  // 直接依 Orders／OrderItems 建立每日已訂與售出數；報廢數讀 Waste_Log 明細。
  var inventoryByDate = {};
  function addAutoCount(date, productId, field, qty) {
    if (!date || !productId) return;
    if (!inventoryByDate[date]) inventoryByDate[date] = {};
    if (!inventoryByDate[date][productId]) inventoryByDate[date][productId] = { sold: 0, reserved: 0, waste: 0 };
    inventoryByDate[date][productId][field] += Math.max(0, Number(qty) || 0);
  }
  orderItemRows.forEach(function (row) {
    var orderId = String(row.Order_ID || "").trim(), order = orderMetaById[orderId];
    if (!order || order.status === "cancelled") return;
    var productId = String(row.Product_ID || "").trim();
    if (!productId) return;
    addAutoCount(order.date, productId, order.status === "completed" ? "sold" : "reserved", xiakaLineTicks_(row)/15);
  });
  operatorReadRows_(ss, "Waste_Log").forEach(function (row) {
    var dateValue = row.Waste_Date || row.Waste_Date_Time || row.Date || row.Record_Date || row.Created_At || row.Waste_Time;
    var date = operatorFormatDate_(dateValue, "yyyy-MM-dd");
    var productId = String(row.Product_ID || row.Product_Code || row.Item_ID || "").trim();
    var quantity = row.Waste_Qty !== undefined ? row.Waste_Qty : (row.Waste_Quantity !== undefined ? row.Waste_Quantity : (row.Quantity !== undefined ? row.Quantity : (row.Qty !== undefined ? row.Qty : row.Qty_Wasted)));
    addAutoCount(date, productId, "waste", quantity);
  });

  return {
    orders: orders,
    inventoryDaily: context ? undefined : xiakaInventorySnapshot_(ss),
    products: products,
    settings: {
      closed: statusValue === "CLOSED",
      openTime: operatorFormatTime_(settingsMap.Auto_Open_Time),
      closeTime: operatorFormatTime_(settingsMap.Auto_Close_Time),
      pickupStartTime: operatorFormatTime_(settingsMap.Pickup_Start_Time),
      saturdayPickupStartTime: operatorFormatTime_(settingsMap.Saturday_Pickup_Start_Time),
      pickupEndTime: operatorFormatTime_(settingsMap.Pickup_End_Time),
      pickupIntervalMinutes: Number(settingsMap.Pickup_Slot_Interval_Minutes) || 30,
      businessDays: String(settingsMap.Business_Days || "MON,TUE,WED,THU,FRI,SAT").split(",").map(function (v) { return v.trim(); }).filter(Boolean),
      disabledSlots: String(settingsMap.Disabled_Time_Slots || "").split(",").map(function (v) { return v.trim(); }).filter(Boolean),
      note: String(settingsMap.Special_Note || "")
    },
    businessCalendar: businessCalendar,
    pickupSlots: pickupSlots,
    settlements: settlements,
    openings: openings,
    inventoryByDate: inventoryByDate
  };
}

function operatorReadRows_(ss, sheetName) {
  var readContext=XIAKA_OPERATOR_READ_CONTEXT_;
  if(readContext&&Object.prototype.hasOwnProperty.call(readContext.rowObjects,sheetName))return readContext.rowObjects[sheetName];
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = operatorReadGrid_(sheet,sheetName);
  var headers = values[0].map(function (value) { return String(value || "").trim(); });
  var mapped=values.slice(1).map(function (cells) {
    var row = {};
    headers.forEach(function (header, index) { if (header) row[header] = cells[index]; });
    return row;
  }).filter(function (row) { return Object.keys(row).some(function (key) { return row[key] !== "" && row[key] !== null; }); });
  if(readContext)readContext.rowObjects[sheetName]=mapped;
  return mapped;
}

function operatorNormalizeWorkStatus_(value) {
  var status = String(value || "").trim();
  if (status === "準備中") return "preparing";
  if (status === "已完成" || status === "完成") return "completed";
  if (status === "已取消" || status === "取消") return "cancelled";
  return "pending";
}

function operatorFormatDate_(value, pattern) {
  if (value instanceof Date && !isNaN(value.getTime())) return Utilities.formatDate(value, "Asia/Taipei", pattern);
  return String(value || "").trim();
}

function operatorFormatTime_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) return Utilities.formatDate(value, "Asia/Taipei", "HH:mm");
  if (typeof value === "number" && value >= 0 && value < 1) {
    var minutes = Math.round(value * 1440);
    return ("0" + Math.floor(minutes / 60)).slice(-2) + ":" + ("0" + (minutes % 60)).slice(-2);
  }
  var text = String(value || "").trim();
  var match = text.match(/^(\d{1,2}):(\d{2})$/);
  return match ? ("0" + match[1]).slice(-2) + ":" + match[2] : text;
}


/** 今日訂餐時間：由既有 updateBusinessSettings 路徑在 ScriptLock 及店長權限驗證後呼叫。 */
function operatorWriteTodayOrderHours_(ss, payload, actor) {
  if (!actor || ["系統管理員", "店長"].indexOf(actor.role) < 0) throw new Error("此操作需要店長或系統管理員權限。");
  var c = payload.changes.todayOrderHours || {};
  var today = Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy-MM-dd");
  if (c.date !== today) throw new Error("僅可修改今日訂餐時間，請重新載入。");
  var clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!clock.test(String(c.openTime || "")) || !clock.test(String(c.closeTime || "")) || c.openTime === c.closeTime) throw new Error("訂餐起訖時間格式無效或時間相同。");
  var current = getBusinessScheduleForDate_(today, null);
  var expected = c.expected || {};
  if (expected.date !== today || expected.openTime !== current.openTime || expected.closeTime !== current.closeTime) throw new Error("今日訂餐時間已被修改，請重新載入再調整。");
  var table = operatorTable_(ss, "Business_Calendar", ["Business_Date", "Order_Open_Time", "Order_Close_Time"]);
  var matches = table.rows.filter(function (row) { return operatorFormatDate_(row.Business_Date, "yyyy-MM-dd") === today; });
  if (matches.length > 1) throw new Error("今日營業日曆有重複資料，請先整理後再儲存。");
  var found = operatorFindRow_(table, function (row) { return operatorFormatDate_(row.Business_Date, "yyyy-MM-dd") === today; });
  var values = { Order_Open_Time: c.openTime, Order_Close_Time: c.closeTime };
  if (found) operatorWriteCells_(table.sheet, found.rowNumber, table.headers, values);
  else {
    values.Business_Date = today;
    operatorAppendRow_(table.sheet, table.headers, values);
  }
  operatorAudit_(ss, "BUSINESS-" + today, "updateTodayOrderHours", { openTime: current.openTime, closeTime: current.closeTime }, { date: today, openTime: c.openTime, closeTime: c.closeTime }, actor, payload.state);
  return { success: true, date: today, openTime: c.openTime, closeTime: c.closeTime };
}


/** product inventory, 261205_v60. Quantities are sales units after conversion. */
var XIAKA_PRODUCT_SHEET_ = 'product';
var XIAKA_PRODUCT2_INPUTS_ = ['Business_Date','Purchase_Order_Qty','Retained_Reprocess_Qty','Actual_Received_Qty','Adjusted_Final_Qty','Conversion_Factor','Inventory_Base_Unit'];
var XIAKA_PRODUCT2_CALC_ = ['Supply_Subtotal','Online_Supply_Total','Online_Order_Gross_Qty','Index_Cancel_Qty','Operator_Cancel_Qty','Online_Occupied_Qty','Online_Available_Qty'];
function xiakaDailyDate_() { return Utilities.formatDate(new Date(),'Asia/Taipei','yyyy-MM-dd'); }
function xiakaBlank_(v) { return v === '' || v === null || v === undefined; }
function xiakaNum_(v, field) {
  if (xiakaBlank_(v)) return 0;
  if (typeof v === 'boolean' || !isFinite(Number(v)) || Number(v) < 0) throw new Error(field+' 必須為非負數。');
  return Number(v);
}
function xiakaProduct2Table_(ss) { return operatorTable_(ss,XIAKA_PRODUCT_SHEET_,['Product_ID','Item_Name','Status'].concat(XIAKA_PRODUCT2_INPUTS_,XIAKA_PRODUCT2_CALC_)); }
function xiakaProductMap_(ss) {
  var table=xiakaProduct2Table_(ss), map={};
  table.rows.forEach(function(r){var id=String(r.Product_ID||'').trim();
    if(!id || ['商品編號','品項編號','Product_ID'].indexOf(id)>=0)return;
    if(map[id])throw new Error('product 商品編號重複：'+id);map[id]=r;
  });return map;
}
function xiakaListed_(p) {
  var status=String(p.Status == null ? '' : p.Status).trim().toUpperCase();
  return ['', '上架','ACTIVE','營業中','TRUE','1'].indexOf(status)>=0;
}
function xiakaRecalc_(r) {
  var hasSupply=['Purchase_Order_Qty','Retained_Reprocess_Qty','Actual_Received_Qty','Adjusted_Final_Qty'].some(function(k){return !xiakaBlank_(r[k]);});
  var incoming=xiakaBlank_(r.Actual_Received_Qty)?r.Purchase_Order_Qty:r.Actual_Received_Qty;
  var retained=xiakaBlank_(r.Adjusted_Final_Qty)?r.Retained_Reprocess_Qty:r.Adjusted_Final_Qty;
  r.Supply_Subtotal=hasSupply?xiakaNum_(incoming,'實際取得／下訂單數量')+xiakaNum_(retained,'保留／再製確認量'):'';
  var per=xiakaNum_(r.Conversion_Factor,'換算係數');
  r.Online_Supply_Total=hasSupply && per>0 && !xiakaBlank_(r.Inventory_Base_Unit)?Math.floor((r.Supply_Subtotal/per)+1e-10):'';
  var gross=xiakaNum_(r.Online_Order_Gross_Qty,'累計網購量');
  var cancel1=xiakaNum_(r.Index_Cancel_Qty,'index 取消量'),cancel2=xiakaNum_(r.Operator_Cancel_Qty,'operator 取消量');
  r.Online_Occupied_Qty=(Math.round(gross*15)-Math.round(cancel1*15)-Math.round(cancel2*15))/15;
  if(r.Online_Occupied_Qty<0)throw new Error('取消量超過累計網購量，請檢查訂單。');
  r.Online_Available_Qty=r.Online_Supply_Total===''?'':(Math.round(r.Online_Supply_Total*15)-Math.round(r.Online_Occupied_Qty*15))/15;
  return r;
}
/** Orders / OrderItems are authoritative; product counter cells are rebuildable caches. */
function xiakaOrderCounts_(ss) {
  if(XIAKA_OPERATOR_READ_CONTEXT_&&XIAKA_OPERATOR_READ_CONTEXT_.orderCounts)return XIAKA_OPERATOR_READ_CONTEXT_.orderCounts;
  var sources={},orders={},counts={};
  operatorReadRows_(ss,'Order_Audit_Log').forEach(function(a){
    var id=String(a.Order_ID||'').trim();if(!id)return;
    if(a.Action==='customerCancelOrder')sources[id]='index';
    if(a.Action==='updateOrderStatus'){
      var after;try{after=JSON.parse(String(a.After_JSON||'{}'));}catch(e){throw new Error('取消紀錄格式異常，請先檢查 Order_Audit_Log。');}
      if([after.Work_Status,after.Order_Status].some(function(s){return ['已取消','取消','cancelled'].indexOf(String(s||'').toLowerCase())>=0;}))sources[id]='operator';
    }
  });
  operatorReadRows_(ss,'Orders').forEach(function(o){
    var id=String(o.Order_ID||'').trim();if(!id||['訂單編號','Order_ID'].indexOf(id)>=0)return;
    if(orders[id])throw new Error('訂單編號重複，請先檢查 Orders。');
    orders[id]=o;
  });
  operatorReadRows_(ss,'OrderItems').forEach(function(item){
    var id=String(item.Order_ID||'').trim(),o=orders[id],pid=String(item.Product_ID||'').trim();
    if(!o||!pid||pid==='POS'||String(o.Order_Type||'')==='現場交易')return;
    var date=operatorFormatDate_(o.Pickup_Date,'yyyy-MM-dd').slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error('訂單取餐日期無效，無法核對庫存。');
    var q=xiakaLineTicks_(item);
    var key=date+'|'+pid;if(!counts[key])counts[key]={Online_Order_Gross_Qty:0,Index_Cancel_Qty:0,Operator_Cancel_Qty:0};
    counts[key].Online_Order_Gross_Qty+=q;
    var cancelled=[o.Order_Status,o.Work_Status].some(function(s){return ['已取消','取消','cancelled'].indexOf(String(s||'').trim().toLowerCase())>=0;});
    // Historical cancellations without a source record are grouped under operator.
    if(cancelled)counts[key][sources[id]==='index'?'Index_Cancel_Qty':'Operator_Cancel_Qty']+=q;
  });Object.keys(counts).forEach(function(key){Object.keys(counts[key]).forEach(function(field){counts[key][field]/=15;});});if(XIAKA_OPERATOR_READ_CONTEXT_)XIAKA_OPERATOR_READ_CONTEXT_.orderCounts=counts;return counts;
}
function xiakaWithCounts_(r,counts) {
  var date=operatorFormatDate_(r.Business_Date,'yyyy-MM-dd').slice(0,10);
  var c=counts[date+'|'+String(r.Product_ID||'').trim()]||{Online_Order_Gross_Qty:0,Index_Cancel_Qty:0,Operator_Cancel_Qty:0};
  return xiakaRecalc_(Object.assign({},r,c,{Business_Date:date}));
}
function xiakaSyncProduct2_(ss) {
  var table=xiakaProduct2Table_(ss),counts=xiakaOrderCounts_(ss);
  table.rows.forEach(function(row){
    var id=String(row.Product_ID||'').trim();if(!id||['商品編號','品項編號','Product_ID'].indexOf(id)>=0)return;
    var found=operatorFindProductRow_(table,id),r=xiakaWithCounts_(row,counts),values={};
    XIAKA_PRODUCT2_CALC_.forEach(function(k){values[k]=r[k];});
    operatorWriteCells_(table.sheet,found.rowNumber,table.headers,values);
  });
}
function xiakaInventorySnapshot_(ss) {
  var map=xiakaProductMap_(ss),counts=xiakaOrderCounts_(ss);
  return Object.keys(map).map(function(id){return xiakaWithCounts_(map[id],counts);});
}
function xiakaUpdateInventoryDaily_(ss,payload,actor) {
  if(!actor||['系統管理員','店長'].indexOf(actor.role)<0)throw new Error('此操作需要店長或系統管理員權限。');
  var c=payload.changes||{},id=String(c.productId||'').trim(),table=xiakaProduct2Table_(ss);
  var found=operatorFindProductRow_(table,id);if(!found)throw new Error('找不到商品：'+id);
  if(!c.expected)throw new Error('請重新載入商品資料後再修改。');
  XIAKA_PRODUCT2_INPUTS_.forEach(function(k){
    var current=k==='Business_Date'?operatorFormatDate_(found.row[k],'yyyy-MM-dd').slice(0,10):found.row[k];
    var expected=c.expected[k];
    if(String(xiakaBlank_(current)?'':current)!==String(xiakaBlank_(expected)?'':expected))throw new Error('商品資料已被其他人修改，請重新載入。');
  });
  var r=Object.assign({},found.row),values={};
  XIAKA_PRODUCT2_INPUTS_.forEach(function(k){if(!Object.prototype.hasOwnProperty.call(c,k))return;
    var v=c[k];
    if(k==='Business_Date'){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(String(v)))throw new Error('營業日期格式無效。');
    }else if(k==='Inventory_Base_Unit'){v=String(v||'').trim();if(!v)throw new Error('請填寫庫存單位。');}
    else{v=xiakaBlank_(v)?'':xiakaNum_(v,k);if(k==='Conversion_Factor'&&v!==''&&v<=0)throw new Error('換算係數必須大於0。');}
    r[k]=v;values[k]=v;
  });
  r=xiakaWithCounts_(r,xiakaOrderCounts_(ss));
  XIAKA_PRODUCT2_CALC_.forEach(function(k){values[k]=r[k];});
  var previousDate=operatorFormatDate_(found.row.Business_Date,'yyyy-MM-dd').slice(0,10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(previousDate)) xiakaArchiveInventory_(ss,xiakaWithCounts_(found.row,xiakaOrderCounts_(ss)));
  xiakaArchiveInventory_(ss,r);
  operatorWriteCells_(table.sheet,found.rowNumber,table.headers,values);
  operatorAudit_(ss,'PRODUCT-'+id,'updateInventoryDaily',found.row,values,actor,payload.state);
  return {success:true,record:r,warning:r.Online_Available_Qty!==''&&r.Online_Available_Qty<0?'供應總量低於已接訂單量，已停止新單，請處理供應差額。':''};
}
function xiakaPrepareReservation_(ss,date,items) {
  var products=xiakaProductMap_(ss),counts=xiakaOrderCounts_(ss),qtyById={};
  items.forEach(function(item){var id=String(item.Product_ID||'').trim(),p=products[id],q=Number(item.Quantity);
    if(!p||!xiakaListed_(p))throw new Error('商品不存在或已下架：'+id);
    if(!Number.isInteger(q)||q<=0)throw new Error('商品數量必須為正整數：'+id);
    qtyById[id]=(qtyById[id]||0)+xiakaLineTicks_(item);
  });
  Object.keys(qtyById).forEach(function(id){var r=xiakaWithCounts_(products[id],counts);
    if(r.Business_Date!==date||r.Online_Supply_Total==='')throw new Error('商品尚未設定該日供應量或換算單位：'+id);
    if(qtyById[id]>Math.round(Number(r.Online_Available_Qty)*15))throw new Error('商品 '+id+' 庫存不足，請重新整理購物車。');
  });return {ss:ss};
}
function xiakaCommitReservation_(prepared){xiakaSyncProduct2_(prepared.ss);}
function xiakaReleaseOrderInventory_(ss,orderId){xiakaSyncProduct2_(ss);}
function xiakaDecorateProduct_(ss,p,counts) {
  if(!p.Product_ID||['品項編號','商品編號'].indexOf(p.Product_ID)>=0)return;
  var r=xiakaWithCounts_(p,counts||xiakaOrderCounts_(ss));
  p.Online_Available_Qty=r.Business_Date===xiakaDailyDate_()&&r.Online_Available_Qty!==''?Math.max(0,r.Online_Available_Qty):0;
  p.Inventory_Managed=true;
}
function xiakaOperatorProduct_(row,counts,optionsMap){
  var id=String(row.Product_ID||'').trim();if(!id||['商品編號','品項編號','Product_ID'].indexOf(id)>=0)return null;
  var r=xiakaWithCounts_(row,counts),today=r.Business_Date===xiakaDailyDate_();
  return {id:id,name:String(row.Online_Name||row.Item_Name||id),itemName:String(row.Item_Name||row.Online_Name||id),
    quantity:today&&r.Online_Available_Qty!==''?Math.max(0,r.Online_Available_Qty):0,
    stockQty:today?Number(r.Online_Supply_Total)||0:0,reservedQty:today?r.Online_Occupied_Qty:0,
    manualHidden:!xiakaListed_(row),listingStatus:String(row.Status==null?'':row.Status),
    price:xiakaBlank_(row.Price)||!isFinite(Number(row.Price))||Number(row.Price)<0?null:Number(row.Price),
    hasOptions:Object.prototype.hasOwnProperty.call(optionsMap||{},id),options:xiakaPublicOptions_((optionsMap||{})[id]||[],today?r.Online_Available_Qty:0),inventoryManaged:true,inventory:r,unit:String(row.Sales_Unit||row.Unit||''),rating:String(row.Rating||''),description:String(row.Description||'')};
}
/** Remove only rows of a failed newly-created order while the ScriptLock is held. */
function xiakaRollbackOrder_(ss,id){
  ['OrderItems','Orders'].forEach(function(name){
    var sheet=ss.getSheetByName(name);if(!sheet)return;
    var table=operatorTable_(ss,name,['Order_ID']);
    var data=sheet.getDataRange().getValues(),column=table.headers.indexOf('Order_ID');
    for(var i=data.length-1;i>=1;i--)if(String(data[i][column]||'')===id)sheet.deleteRow(i+1);
  });xiakaSyncProduct2_(ss);
}


/** v61: daily financial totals share Daily_Settlements; no duplicate cash ledger. */
var XIAKA_CASH_DENOMINATIONS_ = [1000,500,100,50,10,5,1];
var XIAKA_CASH_HEADERS_ = ['Line_Pay_Sales_Amount','Line_Pay_Refund_Amount','Cash_Refund_Amount','Cash_Drawer_Expense_Amount','Cash_Added_Amount','Cash_Removed_Amount','Expected_Cash','Sales_Net_Amount'].concat(XIAKA_CASH_DENOMINATIONS_.map(function(value){return 'Cash_Count_'+value;}));
function xiakaSettlementCash_(c, expenses, openingFloat) {
  var fields={cashSales:'Cash_Sales_Amount',linePaySales:'Line_Pay_Sales_Amount',linePayRefund:'Line_Pay_Refund_Amount',cashRefund:'Cash_Refund_Amount',cashAdded:'Cash_Added_Amount',cashRemoved:'Cash_Removed_Amount'}, r={};
  Object.keys(fields).forEach(function(k){r[fields[k]]=xiakaNum_(c[k],k);});
  r.Cash_Drawer_Expense_Amount=expenses.reduce(function(sum,e){return sum+(e.paymentSource==='錢櫃現金'?e.amount:0);},0);
  r.Counted_Cash=xiakaBlank_(c.countedCash)?'':xiakaNum_(c.countedCash,'實盤現金');
  if (c.cashCounts !== undefined) {
    if (!c.cashCounts || typeof c.cashCounts !== 'object' || Array.isArray(c.cashCounts)) throw new Error('現金面額資料無效。');
    var entered=false,total=0;
    XIAKA_CASH_DENOMINATIONS_.forEach(function(value){
      var raw=c.cashCounts[value],q=xiakaBlank_(raw)?'':xiakaNum_(raw,'面額數量');
      if(q!=='' && !Number.isSafeInteger(q))throw new Error('面額數量必須為非負整數。');
      if(q!=='')entered=true;
      r['Cash_Count_'+value]=q;total+=value*(q||0);
    });
    if(!Number.isSafeInteger(total))throw new Error('現金面額合計過大。');
    if(entered){
      if(r.Counted_Cash!=='' && r.Counted_Cash!==total)throw new Error('面額合計與實盤現金不一致，請重新核對。');
      r.Counted_Cash=total;
    }
  }

  if(c.status==='closed' && r.Counted_Cash==='')throw new Error('完成結算前請輸入實盤現金；確認無現金請填0。');
  r.Expected_Cash=xiakaNum_(openingFloat,'開店備用金')+r.Cash_Sales_Amount-r.Cash_Refund_Amount-r.Cash_Drawer_Expense_Amount+r.Cash_Added_Amount-r.Cash_Removed_Amount;
  r.Sales_Net_Amount=r.Cash_Sales_Amount+r.Line_Pay_Sales_Amount-r.Cash_Refund_Amount-r.Line_Pay_Refund_Amount;
  // Cash_Difference remains a native spreadsheet formula; LINE Pay never enters the drawer.
  return r;
}
/** Product2 is the current working view; daily supply snapshots reuse the existing inventory history. */
function xiakaArchiveInventory_(ss,r) {
  var date=operatorFormatDate_(r.Business_Date,'yyyy-MM-dd').slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
  var fields=XIAKA_PRODUCT2_INPUTS_.filter(function(k){return k!=='Business_Date';}).concat(XIAKA_PRODUCT2_CALC_,['Sales_Unit']);
  var t=operatorEnsureHeaders_(ss,'Settlement_Inventory_Counts',['Settlement_Date','Product_ID','Item_Name','Unit'].concat(fields));
  var found=operatorFindRow_(t,function(row){return operatorFormatDate_(row.Settlement_Date,'yyyy-MM-dd')===date&&String(row.Product_ID||'')===String(r.Product_ID);});
  var values={Settlement_Date:date,Product_ID:r.Product_ID};
  fields.forEach(function(k){values[k]=r[k]===undefined?'':r[k];});
  values.Sales_Unit=r.Sales_Unit||r.Unit||'';
  if(!found){values.Item_Name=r.Item_Name||'';values.Unit=r.Inventory_Base_Unit||'';}
  var rowNumber=found?found.rowNumber:operatorFirstEmptyDataRow_(t.sheet,t.headers,'Settlement_Date',3);
  operatorWriteCells_(t.sheet,rowNumber,t.headers,values);
}

/** v62: opening quantities use displayed sales units, converted once into product base units. */
function xiakaOpeningSupplyPlan_(ss,date,inventory) {
  var t=xiakaProduct2Table_(ss), counts=xiakaOrderCounts_(ss),plan=[];
  Object.keys(inventory).forEach(function(id){
    var input=inventory[id]||{}, found=operatorFindProductRow_(t,id);
    if(!found)throw new Error('找不到商品：'+id);
    if(xiakaBlank_(input.incoming)&&xiakaBlank_(input.reserved))return;
    if(!input.expectedInventory)throw new Error('請重新整理新版 operator 後再儲存；尚未同步 product。');
    XIAKA_PRODUCT2_INPUTS_.forEach(function(k){
      var current=k==='Business_Date'?operatorFormatDate_(found.row[k],'yyyy-MM-dd').slice(0,10):found.row[k];
      if(String(xiakaBlank_(current)?'':current)!==String(xiakaBlank_(input.expectedInventory[k])?'':input.expectedInventory[k]))throw new Error('商品 '+id+' 供應資料已更新，請重新載入再儲存。');
    });
    var salesUnit=String(found.row.Sales_Unit||found.row.Unit||'').trim();
    if(input.quantityUnit!==salesUnit)throw new Error('商品 '+id+' 輸入單位已變更，請重新載入。');
    var per=xiakaNum_(found.row.Conversion_Factor,'換算係數'),base=String(found.row.Inventory_Base_Unit||'').trim();
    var positive=[input.incoming,input.reserved].some(function(v){return !xiakaBlank_(v)&&xiakaNum_(v,'開店數量')>0;});
    if(positive&&(!base||per<=0))throw new Error('商品 '+id+' 缺少有效換算係數或庫存單位；未寫入開店資料，請先補齊。');
    var r=Object.assign({},found.row,{Business_Date:date}), values={Business_Date:date};
    if(operatorFormatDate_(found.row.Business_Date,'yyyy-MM-dd').slice(0,10)!==date){
      ['Actual_Received_Qty','Adjusted_Final_Qty'].forEach(function(k){r[k]='';values[k]='';});
    }
    [['incoming','Actual_Received_Qty'],['reserved','Adjusted_Final_Qty']].forEach(function(pair){
      if(xiakaBlank_(input[pair[0]]))return;
      var q=xiakaNum_(input[pair[0]],'開店數量');
      values[pair[1]]=Number((q*per).toFixed(10));r[pair[1]]=values[pair[1]];
    });
    r=xiakaWithCounts_(r,counts);XIAKA_PRODUCT2_CALC_.forEach(function(k){values[k]=r[k];});
    plan.push({table:t,rowNumber:found.rowNumber,before:found.row,record:r,values:values});
  });return plan;
}
function xiakaApplyOpeningSupply_(ss,plan) {
  var counts=xiakaOrderCounts_(ss);
  plan.forEach(function(item){
    var oldDate=operatorFormatDate_(item.before.Business_Date,'yyyy-MM-dd').slice(0,10);
    if(/^\d{4}-\d{2}-\d{2}$/.test(oldDate))xiakaArchiveInventory_(ss,xiakaWithCounts_(item.before,counts));
    if(item.record.Business_Date>=xiakaDailyDate_())operatorWriteCells_(item.table.sheet,item.rowNumber,item.table.headers,item.values);
    xiakaArchiveInventory_(ss,item.record);
  });
}








/** v78: fixed operational master; backups are never read as live data. */
var XIAKA_MASTER_SPREADSHEET_ID_ = '1e7UfNG598B523Ux0RjhrbLtE9TfcFLtDsnGhGKZbR4Q';
var XIAKA_OPERATOR_READ_CONTEXT_ = null;

function xiakaReadRequest_(payload) {
  var scope=String(payload.scope||'opening');
  if(['bootstrap','opening','orders','settlement','settings','products'].indexOf(scope)<0)throw new Error('不支援的資料讀取範圍。');
  var date=payload.date===undefined?xiakaDailyDate_():String(payload.date);
  if(date!==''||scope!=='orders')xiakaDateMillis_(date);
  return {scope:scope,date:date,includeProducts:scope==='bootstrap'||scope==='opening'||scope==='products'||scope==='settlement'||payload.includeProducts===true};
}
function xiakaScopedContext_(ss,options) {
  var allowed={Orders:1,OrderItems:1,Order_Audit_Log:1};
  if(options.scope==='settings')allowed={Settings:1,Business_Calendar:1};
  if(options.includeProducts){allowed.product=1;allowed.Product_Options=1;allowed.Orders=1;allowed.OrderItems=1;allowed.Order_Audit_Log=1;}
  if(['bootstrap','opening','settlement'].indexOf(options.scope)>=0){allowed.Settings=1;allowed.Business_Calendar=1;allowed.Daily_Settlements=1;allowed.Settlement_Inventory_Counts=1;}
  if(options.scope==='settlement'){allowed.Expenses=1;allowed.Waste_Log=1;}
  var ctx={options:options,grids:{},rowObjects:{},orderCounts:null,metrics:{gridReads:0,rangeReads:0,cellsRead:0,sheets:{}},ss:ss};
  function rangeValues(sheet,r,c,n,m){ctx.metrics.rangeReads++;ctx.metrics.cellsRead+=n*m;return sheet.getRange(r,c,n,m).getValues();}
  function grid(name){
    if(Object.prototype.hasOwnProperty.call(ctx.grids,name))return ctx.grids[name];
    var sheet=ss.getSheetByName(name);if(!sheet)return ctx.grids[name]=[];
    var last=sheet.getLastRow(),width=sheet.getLastColumn();if(!last||!width)return ctx.grids[name]=[];
    var smallGrid=last<=128?rangeValues(sheet,1,1,last,width):null;
    var header=smallGrid?smallGrid[0]:rangeValues(sheet,1,1,1,width)[0],headers=header.map(function(h){return String(h||'').trim();}),wanted=null,key='';
    if(name==='product')key='Product_ID';
    else if(name==='Daily_Settlements'||name==='Settlement_Inventory_Counts'){key='Settlement_Date';wanted=[options.date];}
    else if(name==='Expenses'){key='Date';wanted=[options.date];}
    else if(name==='Waste_Log'){key=['Waste_Date','Waste_Date_Time','Date','Record_Date','Created_At','Waste_Time'].filter(function(k){return headers.indexOf(k)>=0;})[0]||'';wanted=[options.date];}
    else if(name==='Orders'){
      key='Pickup_Date';wanted=options.scope==='orders'&&options.date===''?null:[options.date];
      if(wanted&&options.includeProducts){var p=grid('product'),di=p.length?p[0].indexOf('Business_Date'):-1;if(di>=0)p.slice(1).forEach(function(r){var d=operatorFormatDate_(r[di],'yyyy-MM-dd');if(/^\d{4}-\d{2}-\d{2}$/.test(d)&&wanted.indexOf(d)<0)wanted.push(d);});}
    }else if(name==='OrderItems'||name==='Order_Audit_Log'){
      key='Order_ID';var orders=grid('Orders'),oi=orders.length?orders[0].indexOf('Order_ID'):-1;wanted=oi<0?[]:orders.slice(1).map(function(r){return String(r[oi]||'');}).filter(Boolean);
    }
    var keyIndex=headers.indexOf(key),selected=[];
    if(key&&keyIndex<0)throw new Error(name+' 缺少範圍定位欄位：'+key);
    if(keyIndex<0||last<2||(wanted===null&&name!=='product')){
      ctx.grids[name]=smallGrid||rangeValues(sheet,1,1,last,width);
    }else{
      var keys=smallGrid?smallGrid.slice(1).map(function(row){return [row[keyIndex]];}):rangeValues(sheet,2,keyIndex+1,last-1,1),lookup={};(wanted||[]).forEach(function(v){lookup[String(v)]=1;});
      keys.forEach(function(row,i){var v=row[0],text=key==='Order_ID'?String(v||''):operatorFormatDate_(v,'yyyy-MM-dd');if(name==='product'?String(v||'').trim()!==''&&['Product_ID','品項編號','商品編號'].indexOf(String(v))<0:!!lookup[text])selected.push(i+2);});
      var groups=[];selected.forEach(function(row){var g=groups[groups.length-1];if(g&&row-g.end<=4)g.end=row;else groups.push({start:row,end:row});});
      if(groups.length>12)groups=[{start:selected[0],end:selected[selected.length-1]}];
      var keep={};selected.forEach(function(n){keep[n]=1;});var out=[header];
      if(smallGrid)selected.forEach(function(row){out.push(smallGrid[row-1]);});
      else groups.forEach(function(g){rangeValues(sheet,g.start,1,g.end-g.start+1,width).forEach(function(row,i){if(keep[g.start+i])out.push(row);});});ctx.grids[name]=out;
    }
    ctx.metrics.gridReads++;ctx.metrics.sheets[name]={rows:ctx.grids[name].length,columns:width};return ctx.grids[name];
  }
  ctx.view={getSheetByName:function(name){if(!allowed[name])return null;var sheet=ss.getSheetByName(name);if(!sheet)return null;return {getLastRow:function(){return sheet.getLastRow();},getLastColumn:function(){return sheet.getLastColumn();},getRange:function(){return sheet.getRange.apply(sheet,arguments);},getDataRange:function(){return {getValues:function(){return grid(name);}};}};}};
  return ctx;
}
function getOperatorScopedSnapshot_(payload) {
  var started=Date.now(),options=xiakaReadRequest_(payload),ss=SpreadsheetApp.getActiveSpreadsheet();
  if(!ss||ss.getId()!==XIAKA_MASTER_SPREADSHEET_ID_)throw new Error('作業頁未連接指定的營運主檔，已停止讀取。');
  var ctx=xiakaScopedContext_(ss,options),previous=XIAKA_OPERATOR_READ_CONTEXT_,snapshot;
  try{XIAKA_OPERATOR_READ_CONTEXT_=ctx;snapshot=getOperatorReadSnapshot_(ctx);}finally{XIAKA_OPERATOR_READ_CONTEXT_=previous;}
  var result={},scope=options.scope;
  if(options.includeProducts)result.products=snapshot.products.map(function(p){var inventory={};XIAKA_PRODUCT2_INPUTS_.concat(XIAKA_PRODUCT2_CALC_,['Sales_Unit']).forEach(function(k){inventory[k]=p.inventory[k]===undefined?'':p.inventory[k];});var item=Object.assign({},p,{inventory:inventory});delete item.description;return item;});
  if(scope==='orders'){result.orders=snapshot.orders.filter(function(o){return !options.date||o.pickupDate===options.date;});}
  if(['bootstrap','opening','settlement','settings'].indexOf(scope)>=0){result.settings=snapshot.settings;result.businessCalendar=snapshot.businessCalendar;}
  if(scope==='bootstrap'||scope==='opening'||scope==='settlement'){result.openings=snapshot.openings;result.inventoryByDate={};if(snapshot.inventoryByDate[options.date])result.inventoryByDate[options.date]=snapshot.inventoryByDate[options.date];}
  if(scope==='settlement'){result.settlements=snapshot.settlements;}
  result._read={version:78,scope:scope,date:options.date,complete:true,generatedAt:new Date().toISOString(),serverReadMs:Date.now()-started,metrics:ctx.metrics};
  return result;
}


/** v84: package counts and inventory equivalents are distinct. 15 ticks cover 1, 5/3 and 3/5 exactly. */
var XIAKA_OPTION_SNAPSHOT_HEADERS_=['Option_ID','Option_Name','Inventory_Unit_Numerator','Inventory_Unit_Denominator','Inventory_Quantity','Inventory_Base_Qty','Inventory_Base_Unit'];
function xiakaOptionsMap_(ss) {
  var map={},ids={};
  operatorReadRows_(ss,'Product_Options').forEach(function(r){
    var id=String(r.Option_ID||'').trim(),pid=String(r.Product_ID||'').trim();
    if(!id||id==='規格編號'||id==='Option_ID')return;
    if(!/^[A-Za-z0-9_-]+$/.test(id))throw new Error('商品規格編號只能使用英數字、底線或連字號。');
    if(ids[id])throw new Error('商品規格編號重複：'+id);ids[id]=true;
    if(!pid)throw new Error('商品規格缺少商品編號：'+id);
    if(!map[pid])map[pid]=[];
    if(!normalizeBoolean_(r.Enabled))return;
    var n=Number(r.Inventory_Unit_Numerator),d=Number(r.Inventory_Unit_Denominator),price=Number(r.Price);
    if(!Number.isSafeInteger(n)||n<=0||!Number.isSafeInteger(d)||d<=0||15%d!==0||!Number.isSafeInteger(n*(15/d))||!isFinite(price)||price<=0||!Number.isSafeInteger(price*100))throw new Error('商品規格價格或份量比例無效：'+id);
    map[pid].push({id:id,name:String(r.Option_Name||price+'元份'),price:price,numerator:n,denominator:d,sort:Number(r.Sort_Order)||0});
  });
  Object.keys(map).forEach(function(id){map[id].sort(function(a,b){return a.sort-b.sort||a.price-b.price;});});return map;
}
function xiakaLineTicks_(item) {
  var q=Number(item.Quantity),hasN=!xiakaBlank_(item.Inventory_Unit_Numerator),hasD=!xiakaBlank_(item.Inventory_Unit_Denominator);
  if(!Number.isSafeInteger(q)||q<=0)throw new Error('訂單商品數量必須為正整數。');
  if(hasN!==hasD)throw new Error('訂單規格份量快照不完整。');
  var n=hasN?Number(item.Inventory_Unit_Numerator):1,d=hasD?Number(item.Inventory_Unit_Denominator):1;
  if(!Number.isSafeInteger(n)||n<=0||!Number.isSafeInteger(d)||d<=0||15%d!==0)throw new Error('訂單規格份量快照無效。');
  var ticks=q*n*(15/d);if(!Number.isSafeInteger(ticks))throw new Error('訂單商品數量過大。');return ticks;
}
function xiakaCanonicalOptionLine_(product,item,optionsMap,requireOption) {
  var pid=String(product.Product_ID),configured=Object.prototype.hasOwnProperty.call(optionsMap,pid),oid=String(item.Option_ID||item.optionId||'').trim(),o;
  if(configured){
    o=optionsMap[pid].filter(function(x){return x.id===oid;})[0];
    if(!o)throw new Error('請重新整理並選擇有效商品規格：'+pid);
  }else{
    if(oid)throw new Error('商品規格已更新，請重新整理：'+pid);
    o={id:'',name:'',price:Number(product.Price),numerator:1,denominator:1};
  }
  var price=Number(item.Unit_Price!==undefined?item.Unit_Price:item.price);
  if(configured||requireOption){if((!configured&&xiakaBlank_(product.Price))||!isFinite(o.price)||o.price<0||!Number.isSafeInteger(o.price*100)||price!==o.price)throw new Error('商品售價已更新，請重新載入並核對：'+pid);}
  var line=Object.assign({},item,{Option_ID:o.id,Option_Name:o.name,Inventory_Unit_Numerator:o.numerator,Inventory_Unit_Denominator:o.denominator});
  var q=Number(line.Quantity),ticks=xiakaLineTicks_(line),factor=Number(product.Conversion_Factor)||0;
  if(configured&&factor<=0)throw new Error('商品缺少有效換算係數：'+pid);
  line.Inventory_Quantity=ticks/15;
  line.Inventory_Base_Qty=Number((factor*ticks/15).toFixed(10));line.Inventory_Base_Unit=String(product.Inventory_Base_Unit||'');
  line.Item_Name=String(product.Online_Name||product.Item_Name||pid)+(o.name?'【'+o.name+'】':'');
  if(configured){line.Unit_Price=o.price;line.Subtotal=o.price*q;if(Number(item.Subtotal)!==line.Subtotal)throw new Error('商品小計與規格不一致：'+pid);}
  return line;
}
function xiakaNormalizeOptionOrder_(ss,items) {
  var options=xiakaOptionsMap_(ss),products=xiakaProductMap_(ss);
  return items.map(function(item){var p=products[item.Product_ID];if(!p)throw new Error('找不到商品：'+item.Product_ID);return xiakaCanonicalOptionLine_(p,item,options,false);});
}
function xiakaPublicOptions_(options,available) {
  return options.map(function(o){return {id:o.id,name:o.name,price:o.price,numerator:o.numerator,denominator:o.denominator,availableQty:Math.max(0,Math.floor((Number(available)||0)*15/(o.numerator*(15/o.denominator))+1e-9))};});
}
