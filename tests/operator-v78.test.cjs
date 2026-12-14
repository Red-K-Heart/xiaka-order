const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const codeDir=process.env.PRODUCT2_CODE_DIR||require('node:path').resolve(__dirname,'..');
class Sheet{
 constructor(name,rows){this.name=name;this.rows=rows.map(r=>r.slice());}
 getMaxRows(){return 10000;}insertRowsAfter(){}
 getMaxColumns(){return 100;}insertColumnsAfter(){}
 getLastRow(){return this.rows.length;}getLastColumn(){return Math.max(...this.rows.map(r=>r.length),0);}
 getDataRange(){return this.getRange(1,1,this.getLastRow(),this.getLastColumn());}
 getRange(r,c,n=1,m=1){const s=this;return {
  getValues(){return Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>s.rows[r+i-1]?.[c+j-1]??''));},
  getFormulas(){return this.getValues().map(row=>row.map(v=>typeof v==='string'&&v.startsWith('=')?v:''));},
  getDisplayValues(){return this.getValues().map(r=>r.map(String));},
  getValue(){return this.getValues()[0][0];},
  setValues(vals){for(let i=0;i<n;i++)for(let j=0;j<m;j++){s.rows[r+i-1]??=[];s.rows[r+i-1][c+j-1]=vals[i][j];}return this;},
  setValue(v){return this.setValues([[v]]);},
  setNumberFormat(format){s.formats??={};s.formats[`${r},${c}`]=format;return this;}
 };}
 appendRow(row){this.rows.push(row.slice());}deleteRow(r){this.rows.splice(r-1,1);}
}
const headers=['Product_ID','Item_Name','Category','Price','Unit','Rating','Online_Name','Description','Status','Purchase_Order_Qty','Retained_Reprocess_Qty','Actual_Received_Qty','Adjusted_Final_Qty','Supply_Subtotal','Conversion_Factor','Online_Supply_Total','Online_Order_Gross_Qty','Index_Cancel_Qty','Operator_Cancel_Qty','Online_Occupied_Qty','Online_Available_Qty','Business_Date','Inventory_Base_Unit','Sales_Unit'];
const orderHeaders=['Order_ID','Customer_Order_Code','Customer_Phone','Order_Time','Pickup_Date','Order_Status','Work_Status','Order_Type','Customer_Name','Total_Amount'];
const auditHeaders=['Audit_ID','Order_ID','Action','Before_JSON','After_JSON','Actor_ID','Actor_Name','Created_At','Request_ID'];
const sheets={};let uuid=0;
const ss={getSheetByName:n=>sheets[n]||null};
const formatDate=(v,tz,p)=>{if(v instanceof Date){const d=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(v);return p==='yyyyMMdd'?d.replaceAll('-',''):d;}return String(v??'');};
const ctx={console,Date,SpreadsheetApp:{getActiveSpreadsheet:()=>ss,flush(){}},LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){},tryLock(){return true;}})},Utilities:{formatDate,getUuid:()=>`test-${++uuid}`},Logger:{log(){}},PropertiesService:{getScriptProperties:()=>({})}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(codeDir+'/code.js','utf8'),ctx);
const day=ctx.xiakaDailyDate_();
function reset(){
 const desc=headers.map(h=>h==='Product_ID'?'品項編號':'');
 const p={Product_ID:'P1',Item_Name:'測試商品',Online_Name:'測試商品',Status:'上架',Price:30,Unit:'份',Business_Date:day,Purchase_Order_Qty:10,Retained_Reprocess_Qty:5,Actual_Received_Qty:'',Adjusted_Final_Qty:'',Conversion_Factor:2,Inventory_Base_Unit:'兩'};
 sheets.product=new Sheet('product',[headers,desc,[],headers.map(h=>p[h]??'')]);
 sheets.Settlement_Inventory_Counts=new Sheet('Settlement_Inventory_Counts',[['Settlement_Date','Product_ID','Item_Name','Unit','Incoming_Qty','Opening_Stock_Qty','Counted_Qty','Reorder_Qty'],['營業日期','商品編號','品名','單位']]);
 sheets.Orders=new Sheet('Orders',[orderHeaders,orderHeaders.map(h=>h==='Order_ID'?'訂單編號':'')]);
 sheets.OrderItems=new Sheet('OrderItems',[['Order_ID','Product_ID','Quantity','Is_Gift'],['訂單編號','品項編號','數量','是否贈品']]);
 sheets.Order_Audit_Log=new Sheet('Order_Audit_Log',[auditHeaders]);
}
function addOrder(id,q,status='新訂單',date=day){sheets.Orders.appendRow([id,'CODE'+id,'0912345678',day+' 12:00:00',date,status,status,'線上預訂','測試',30*q]);sheets.OrderItems.appendRow([id,'P1',q,false]);}
const manager={role:'店長',name:'測試',email:'test@example.invalid'};
let passes=0;function test(name,fn){reset();fn();passes++;console.log('PASS '+name);}
test('all override combinations, blank and explicit zero',()=>{
 for(const [a,b,want] of [['','',15],[9,'',14],['',3,13],[9,3,12],[0,'',5],[9,0,9],[0,0,0]]){
 const r=ctx.xiakaRecalc_({Purchase_Order_Qty:10,Retained_Reprocess_Qty:5,Actual_Received_Qty:a,Adjusted_Final_Qty:b,Conversion_Factor:2,Inventory_Base_Unit:'兩'});assert.equal(r.Supply_Subtotal,want);assert.equal(r.Online_Supply_Total,Math.floor(want/2));}
});
test('missing conversion and missing supply do not create availability',()=>{let p=ctx.xiakaProductMap_(ss).P1;p.Conversion_Factor='';assert.equal(ctx.xiakaRecalc_(p).Online_Supply_Total,'');for(const k of ['Purchase_Order_Qty','Retained_Reprocess_Qty','Actual_Received_Qty','Adjusted_Final_Qty'])p[k]='';p.Conversion_Factor=2;assert.equal(ctx.xiakaRecalc_(p).Supply_Subtotal,'');});
test('header based mapping works after shuffled columns',()=>{sheets.product.rows=sheets.product.rows.map(r=>headers.map((_,i)=>r[headers.length-1-i]??''));assert.equal(ctx.xiakaProductMap_(ss).P1.Item_Name,'測試商品');const table=ctx.xiakaProduct2Table_(ss),found=ctx.operatorFindProductRow_(table,'P1');assert.equal(found.rowNumber,4);ctx.operatorWriteCells_(table.sheet,found.rowNumber,table.headers,{Actual_Received_Qty:0});assert.equal(ctx.xiakaProductMap_(ss).P1.Actual_Received_Qty,0);});
test('aggregation includes duplicate product lines, gifts and completed orders',()=>{addOrder('A',2);sheets.OrderItems.appendRow(['A','P1',1,true]);addOrder('B',1,'已完成');let r=ctx.xiakaInventorySnapshot_(ss)[0];assert.equal(r.Online_Order_Gross_Qty,4);assert.equal(r.Online_Occupied_Qty,4);assert.equal(r.Online_Available_Qty,3);});
test('reservation rejects cumulative quantity, lower supply and unlisted products',()=>{addOrder('A',5);assert.throws(()=>ctx.xiakaPrepareReservation_(ss,day,[{Product_ID:'P1',Quantity:2},{Product_ID:'P1',Quantity:1}]),/庫存不足/);const t=ctx.xiakaProduct2Table_(ss);ctx.operatorWriteCells_(t.sheet,4,t.headers,{Actual_Received_Qty:0,Adjusted_Final_Qty:0});assert.throws(()=>ctx.xiakaPrepareReservation_(ss,day,[{Product_ID:'P1',Quantity:1}]),/庫存不足/);assert.equal(ctx.xiakaInventorySnapshot_(ss)[0].Online_Available_Qty,-5);ctx.operatorWriteCells_(t.sheet,4,t.headers,{Status:false});assert.throws(()=>ctx.xiakaPrepareReservation_(ss,day,[{Product_ID:'P1',Quantity:1}]),/已下架/);});
test('two serial reservations observe committed order and prevent overselling',()=>{ctx.xiakaPrepareReservation_(ss,day,[{Product_ID:'P1',Quantity:5}]);addOrder('A',5);ctx.xiakaCommitReservation_({ss});assert.throws(()=>ctx.xiakaPrepareReservation_(ss,day,[{Product_ID:'P1',Quantity:3}]),/庫存不足/);});
test('customer cancellation is idempotent and counts only index',()=>{addOrder('A',3);assert.throws(()=>ctx.cancelCustomerOrder_('CODEA','0900000000'),/不正確/);ctx.cancelCustomerOrder_('CODEA','0912345678');ctx.cancelCustomerOrder_('CODEA','0912345678');const r=ctx.xiakaInventorySnapshot_(ss)[0];assert.equal(r.Index_Cancel_Qty,3);assert.equal(r.Operator_Cancel_Qty,0);assert.equal(r.Online_Occupied_Qty,0);assert.equal(sheets.Order_Audit_Log.rows.length,2);assert.throws(()=>ctx.operatorWriteOrder_(ss,{orderId:'A',revision:1,changes:{status:'cancelled'}},manager,'updateOrderStatus'),/不可再次/);});
test('operator cancellation synchronizes both statuses and counts once',()=>{addOrder('B',2);ctx.operatorWriteOrder_(ss,{orderId:'B',revision:0,state:'r1',changes:{status:'cancelled'}},manager,'updateOrderStatus');ctx.cancelCustomerOrder_('CODEB','0912345678');const r=ctx.xiakaInventorySnapshot_(ss)[0];assert.equal(r.Operator_Cancel_Qty,2);assert.equal(r.Index_Cancel_Qty,0);assert.equal(r.Online_Order_Gross_Qty,2);});
test('completed orders cannot be cancelled',()=>{addOrder('C',2,'已完成');assert.throws(()=>ctx.cancelCustomerOrder_('CODEC','0912345678'),/已完成/);});
test('customer cancel handles already-cancelled Work_Status without double release',()=>{addOrder('D',2);const t=ctx.operatorTable_(ss,'Orders',[]);ctx.operatorWriteCells_(t.sheet,3,t.headers,{Work_Status:'已取消'});ctx.cancelCustomerOrder_('CODED','0912345678');assert.equal(ctx.xiakaInventorySnapshot_(ss)[0].Online_Occupied_Qty,0);assert.equal(sheets.Order_Audit_Log.rows.length,1);});
test('pick-up date, not timestamp, owns counts and wrong date rejects reservation',()=>{addOrder('E',2,'新訂單','2026-12-06');let r=ctx.xiakaInventorySnapshot_(ss)[0];assert.equal(r.Online_Order_Gross_Qty,day==='2026-12-06'?2:0);if(day!=='2026-12-06')assert.throws(()=>ctx.xiakaPrepareReservation_(ss,'2026-12-06',[{Product_ID:'P1',Quantity:1}]),/尚未設定/);});
test('manager inventory update preserves zero and rejects stale input / employee',()=>{const p=ctx.xiakaProductMap_(ss).P1;const expected=Object.fromEntries(ctx.XIAKA_PRODUCT2_INPUTS_.map(k=>[k,p[k]??'']));const payload={state:'r2',changes:{productId:'P1',Business_Date:day,Actual_Received_Qty:0,Adjusted_Final_Qty:0,expected}};assert.throws(()=>ctx.xiakaUpdateInventoryDaily_(ss,payload,{role:'員工'}),/權限/);ctx.xiakaUpdateInventoryDaily_(ss,payload,manager);assert.equal(ctx.xiakaInventorySnapshot_(ss)[0].Online_Supply_Total,0);assert.throws(()=>ctx.xiakaUpdateInventoryDaily_(ss,payload,manager),/已被其他人修改/);});
test('failed append rollback only removes its own order and preserves other rows',()=>{addOrder('KEEP',2);addOrder('FAIL',1);ctx.xiakaRollbackOrder_(ss,'FAIL');assert.equal(ctx.operatorReadRows_(ss,'Orders').filter(r=>r.Order_ID==='KEEP').length,1);assert.equal(ctx.operatorReadRows_(ss,'Orders').filter(r=>r.Order_ID==='FAIL').length,0);assert.equal(ctx.xiakaInventorySnapshot_(ss)[0].Online_Order_Gross_Qty,2);});
test('public product response excludes operating quantities and private costs',()=>{const s=sheets.product;s.rows[0].push('Current_Unit_Cost','Unit_Gross_Profit','Gross_Margin_Rate');s.rows[3].push(20,10,1/3);let p=ctx.getProductsForFrontend()[0];assert.equal(p.Online_Available_Qty,7);assert.equal(p.Purchase_Order_Qty,undefined);assert.equal(p.Online_Order_Gross_Qty,undefined);assert.equal(p.Current_Unit_Cost,undefined);assert.equal(p.Unit_Gross_Profit,undefined);assert.equal(p.Gross_Margin_Rate,undefined);assert.equal(p.Inventory_Managed,true);});
test('full order writer commits sales-unit counts and Boolean gift flag',()=>{
 ctx.getBusinessScheduleForDate_=()=>({acceptingOrders:true});ctx.isConfiguredPickupSlot_=()=>true;ctx.generateCustomerOrderCode_=()=>('CODE-'+(++uuid));
 const result=ctx.saveOrderData_({customerName:'測試',customerPhone:'0912345678',pickupDate:day,pickupTimeSlot:'16:00',items:[{id:'P1',name:'測試商品',qty:2,price:30,isGift:false}],totalAmount:60});
 assert.equal(result.status,'success');assert.equal(ctx.xiakaInventorySnapshot_(ss)[0].Online_Order_Gross_Qty,2);
 const item=ctx.operatorReadRows_(ss,'OrderItems').find(r=>r.Order_ID===result.order_id);assert.equal(item.Is_Gift,false);
});
test('full writer rolls back partial Orders append when detail write fails',()=>{
 ctx.getBusinessScheduleForDate_=()=>({acceptingOrders:true});ctx.isConfiguredPickupSlot_=()=>true;ctx.generateCustomerOrderCode_=()=>('CODE-'+(++uuid));
 const orig=sheets.OrderItems.getRange.bind(sheets.OrderItems);let once=true;
 sheets.OrderItems.getRange=function(...args){const range=orig(...args);const set=range.setValues.bind(range);range.setValues=vals=>{if(once&&args[0]>2){once=false;throw new Error('injected detail write failure');}return set(vals);};return range;};
 assert.throws(()=>ctx.saveOrderData_({customerName:'測試',customerPhone:'0912345678',pickupDate:day,pickupTimeSlot:'16:00',items:[{id:'P1',qty:2,price:30}],totalAmount:60}),/寫入失敗/);
 assert.equal(sheets.Orders.rows.length,2);assert.equal(sheets.OrderItems.rows.length,2);assert.equal(ctx.xiakaInventorySnapshot_(ss)[0].Online_Order_Gross_Qty,0);
});
test('LINE Pay and non-drawer expense do not enter cash drawer; transfers do not enter sales',()=>{
 const c={cashSales:1000,linePaySales:500,cashRefund:100,linePayRefund:50,cashAdded:200,cashRemoved:300,countedCash:800,status:'closed'};
 const r=ctx.xiakaSettlementCash_(c,[{amount:100,paymentSource:'錢櫃現金'},{amount:700,paymentSource:'LINE Pay'},{amount:600,paymentSource:'其他'}],100);
 assert.equal(r.Expected_Cash,800);assert.equal(r.Sales_Net_Amount,1350);assert.equal(r.Cash_Drawer_Expense_Amount,100);assert.equal(r.Counted_Cash,800);
 const r2=ctx.xiakaSettlementCash_({...c,linePaySales:99999,cashAdded:1000},[],100);assert.equal(r2.Expected_Cash,1700);assert.equal(r2.Sales_Net_Amount,100849);
});
test('uncounted cash remains blank; explicit zero confirms empty drawer and invalid money rejects',()=>{
 assert.equal(ctx.xiakaSettlementCash_({status:'draft'},[],0).Counted_Cash,'');
 assert.throws(()=>ctx.xiakaSettlementCash_({status:'closed'},[],0),/實盤現金/);
 assert.equal(ctx.xiakaSettlementCash_({status:'closed',countedCash:0},[],0).Counted_Cash,0);
 for(const v of [-1,Infinity,'bad'])assert.throws(()=>ctx.xiakaSettlementCash_({cashAdded:v},[],0),/非負數/);
});
test('daily supply archive uses date and header keys and preserves real closing count',()=>{
 const r=ctx.xiakaInventorySnapshot_(ss)[0];ctx.xiakaArchiveInventory_(ss,r);
 let t=ctx.operatorTable_(ss,'Settlement_Inventory_Counts',[]);ctx.operatorEnsureHeaders_(ss,'Settlement_Inventory_Counts',['Counted_Qty']);
 t=ctx.operatorTable_(ss,'Settlement_Inventory_Counts',[]);const f=ctx.operatorFindRow_(t,x=>x.Product_ID==='P1');ctx.operatorWriteCells_(t.sheet,f.rowNumber,t.headers,{Counted_Qty:3});
 ctx.xiakaArchiveInventory_(ss,{...r,Online_Available_Qty:0});
 ctx.xiakaArchiveInventory_(ss,{...r,Business_Date:'2027-01-01',Actual_Received_Qty:0});
 const rows=ctx.operatorReadRows_(ss,'Settlement_Inventory_Counts').filter(x=>x.Product_ID==='P1');
 assert.equal(rows.length,2);assert.equal(rows.find(x=>x.Settlement_Date===day).Counted_Qty,3);assert.equal(rows.find(x=>x.Settlement_Date==='2027-01-01').Actual_Received_Qty,0);
});
test('supply-only history loads before opening or settlement exists and exposes sales unit',()=>{
 ctx.xiakaArchiveInventory_(ss,ctx.xiakaInventorySnapshot_(ss)[0]);
 const snap=ctx.getOperatorReadSnapshot_();assert.equal(snap.settlements[day].inventory.P1.reserved,0);assert.equal(snap.products[0].unit,'份');
});
test('settlement save persists tender totals and expense payment source through real writer',()=>{
 sheets.Daily_Settlements=new Sheet('Daily_Settlements',[['Settlement_Date','Status','Opening_Float','Cash_Sales_Amount','Counted_Cash','Expense_Details_JSON','Revision','Waste_Cost_Manual','Notes','Closed_At','Closed_By'],['營業日期','狀態','備用金','','','',''],[day,'draft',100,0,'','[]',0]]);
 sheets.Expenses=new Sheet('Expenses',[['Expense_ID','Date','Category','Amount','Description','Recorded_By','Status'],['開支編號','日期','類別','金額','說明','人員','狀態']]);
 const changes={date:day,status:'closed',revision:0,cashSales:1000,linePaySales:500,cashAdded:100,cashRemoved:200,countedCash:950,expenses:[{category:'其他',name:'包材',amount:50,paymentSource:'錢櫃現金'}],inventory:{}};
 ctx.operatorWriteFinancialSettlement_(ss,{changes,state:'cash-test'},manager);
 const saved=ctx.operatorReadRows_(ss,'Daily_Settlements').find(r=>r.Settlement_Date===day);assert.equal(saved.Line_Pay_Sales_Amount,500);assert.equal(saved.Expected_Cash,850);assert.equal(saved.Counted_Cash,950);assert.equal(saved.Sales_Net_Amount,1500);
 assert.equal(ctx.operatorReadRows_(ss,'Expenses').find(r=>r.Amount===50).Payment_Source,'錢櫃現金');
 assert.throws(()=>ctx.operatorWriteFinancialSettlement_(ss,{changes:{...changes,financeRevision:1}},manager),/已結算/);
});
function openingInput(incoming,reserved){const p=ctx.xiakaProductMap_(ss).P1;return {incoming,reserved,quantityUnit:'份',expectedInventory:Object.fromEntries(ctx.XIAKA_PRODUCT2_INPUTS_.map(k=>[k,p[k]??'']))};}
function openingDaily(){sheets.Daily_Settlements=new Sheet('Daily_Settlements',[['Settlement_Date','Opening_Status','Opening_Float','Weather','Opening_Notes','Opened_At','Opened_By','Updated_At','Updated_By','Revision'],['營業日期']]);}
test('opening converts sales units and synchronizes product plus history with actual zero',()=>{
 openingDaily();let input=openingInput(8,0);const t=ctx.xiakaProduct2Table_(ss);ctx.operatorWriteCells_(t.sheet,4,t.headers,{Conversion_Factor:0.8});input=openingInput(8,0);
 const result=ctx.operatorWriteOpening_(ss,{state:'opening',changes:{date:day,status:'completed',inventory:{P1:input},floatAmount:100}},manager);
 const p=ctx.xiakaInventorySnapshot_(ss)[0];assert.equal(result.product2Synced,1);assert.equal(p.Actual_Received_Qty,6.4);assert.equal(p.Adjusted_Final_Qty,0);assert.equal(p.Online_Supply_Total,8);
 const row=ctx.operatorReadRows_(ss,'Settlement_Inventory_Counts').find(r=>r.Product_ID==='P1');assert.equal(row.Incoming_Qty,8);assert.equal(row.Actual_Received_Qty,6.4);assert.equal(row.Opening_Stock_Qty,0);
});
test('opening blank leaves estimated supply intact while explicit zero overrides',()=>{
 let plan=ctx.xiakaOpeningSupplyPlan_(ss,day,{P1:openingInput('',0)});ctx.xiakaApplyOpeningSupply_(ss,plan);let p=ctx.xiakaInventorySnapshot_(ss)[0];assert.equal(p.Actual_Received_Qty,'');assert.equal(p.Adjusted_Final_Qty,0);assert.equal(p.Supply_Subtotal,10);
 plan=ctx.xiakaOpeningSupplyPlan_(ss,day,{P1:openingInput(0,'')});ctx.xiakaApplyOpeningSupply_(ss,plan);p=ctx.xiakaInventorySnapshot_(ss)[0];assert.equal(p.Supply_Subtotal,0);
});
test('opening rejects missing conversion and stale inventory before marking opening complete',()=>{
 openingDaily();const input=openingInput(3,0),t=ctx.xiakaProduct2Table_(ss);ctx.operatorWriteCells_(t.sheet,4,t.headers,{Conversion_Factor:''});
 assert.throws(()=>ctx.operatorWriteOpening_(ss,{changes:{date:day,status:'completed',inventory:{P1:input}}},manager),/已更新/);assert.equal(sheets.Daily_Settlements.getLastRow(),2);
 assert.throws(()=>ctx.operatorWriteOpening_(ss,{changes:{date:day,status:'completed',inventory:{P1:openingInput(3,0)}}},manager),/換算係數/);assert.equal(sheets.Daily_Settlements.getLastRow(),2);
});
test('opening accepts fractional input and preserves old-day supply snapshot',()=>{
 const input=openingInput(0.5,1.25);const plan=ctx.xiakaOpeningSupplyPlan_(ss,'2027-01-01',{P1:input});ctx.xiakaApplyOpeningSupply_(ss,plan);
 const r=ctx.xiakaProductMap_(ss).P1;assert.equal(r.Actual_Received_Qty,1);assert.equal(r.Adjusted_Final_Qty,2.5);assert.equal(r.Business_Date,'2027-01-01');
 const history=ctx.operatorReadRows_(ss,'Settlement_Inventory_Counts').filter(r=>r.Product_ID==='P1');assert.equal(history.length,2);assert.equal(history.find(r=>r.Settlement_Date===day).Supply_Subtotal,15);
});
test('cash denomination quantities compute drawer cash without increasing sales',()=>{
 const counts={1000:1,500:2,100:3,50:4,10:5,5:6,1:7};
 const r=ctx.xiakaSettlementCash_({status:'closed',cashSales:300,linePaySales:200,cashCounts:counts},[],100);
 assert.equal(r.Counted_Cash,2587);assert.equal(r.Cash_Count_1000,1);assert.equal(r.Cash_Count_1,7);assert.equal(r.Sales_Net_Amount,500);assert.equal(r.Expected_Cash,400);
 assert.equal(ctx.xiakaSettlementCash_({status:'draft',cashCounts:{}},[],0).Counted_Cash,'');
 assert.equal(ctx.xiakaSettlementCash_({status:'closed',cashCounts:{1000:0}},[],0).Counted_Cash,0);
 for(const v of [-1,0.5,'invalid',Infinity])assert.throws(()=>ctx.xiakaSettlementCash_({cashCounts:{1000:v}},[],0),/數量|非負數/);
 assert.throws(()=>ctx.xiakaSettlementCash_({cashCounts:{1000:1},countedCash:999},[],0),/不一致/);
});
test('onsite LINE Pay and cash are stored separately and retries are idempotent',()=>{
 ctx.operatorEnsureHeaders_(ss,'Orders',['Payment_Status']);ctx.operatorEnsureHeaders_(ss,'OrderItems',['Item_Name','Unit_Price','Subtotal']);
 ctx.operatorCreateOnsiteOrder_(ss,{state:'paid-line',changes:{amount:55,paymentMethod:'line_pay'}},manager);
 ctx.operatorCreateOnsiteOrder_(ss,{state:'paid-cash',changes:{amount:60,paymentMethod:'cash'}},manager);
 const rows=ctx.operatorReadRows_(ss,'Orders').filter(r=>String(r.Order_ID).startsWith('POS-'));
 assert.equal(rows.length,2);assert.equal(rows[0].Payment_Status,'LINE Pay付款');assert.equal(rows[1].Payment_Status,'現金付款');
 ctx.operatorCreateOnsiteOrder_(ss,{state:'paid-line',changes:{amount:55,paymentMethod:'line_pay'}},manager);
 assert.equal(ctx.operatorReadRows_(ss,'Orders').filter(r=>String(r.Order_ID).startsWith('POS-')).length,2);
 assert.throws(()=>ctx.operatorCreateOnsiteOrder_(ss,{state:'bad',changes:{amount:55,paymentMethod:'bad'}},manager),/付款方式/);
});
test('denomination counts survive settlement save and snapshot readback',()=>{
 sheets.Daily_Settlements=new Sheet('Daily_Settlements',[['Settlement_Date','Status','Opening_Float','Cash_Sales_Amount','Counted_Cash','Expense_Details_JSON','Revision','Waste_Cost_Manual','Notes','Closed_At','Closed_By'],['營業日期'],[day,'draft',100,0,'','[]',0]]);
 sheets.Expenses=new Sheet('Expenses',[['Expense_ID','Date','Category','Amount','Description','Recorded_By','Status','Payment_Source']]);
 ctx.operatorWriteFinancialSettlement_(ss,{changes:{date:day,status:'draft',revision:0,cashSales:100,linePaySales:50,cashCounts:{100:2,10:0},inventory:{},expenses:[]}},manager);
 const r=ctx.operatorReadRows_(ss,'Daily_Settlements').find(r=>r.Settlement_Date===day);assert.equal(r.Cash_Count_100,2);assert.equal(r.Cash_Count_10,0);assert.equal(r.Counted_Cash,200);
 const read=ctx.getOperatorReadSnapshot_().settlements[day];assert.equal(read.cashCounts[100],2);assert.equal(read.cashCounts[10],0);assert.equal(read.cashCounts[1000],'');assert.equal(read.countedCash,200);
});
function onsiteReady(){ctx.operatorEnsureHeaders_(ss,'Orders',['Payment_Status']);ctx.operatorEnsureHeaders_(ss,'OrderItems',['Item_Name','Unit_Price','Subtotal']);}
test('product POS validates canonical prices and aggregates real item quantities',()=>{
 onsiteReady();const payload={state:'product-line',changes:{amount:90,paymentMethod:'line_pay',entryMode:'products',items:[{id:'P1',qty:1,price:30},{id:'P1',qty:2,price:30}],remarks:'測試產品'}};
 const res=ctx.operatorCreateOnsiteOrder_(ss,payload,manager);assert(res.success);const o=ctx.operatorReadRows_(ss,'Orders').find(o=>o.Order_ID==='POS-product-line');assert.equal(o.Total_Amount,90);assert.equal(o.Payment_Status,'LINE Pay付款');const items=ctx.operatorReadRows_(ss,'OrderItems').filter(i=>i.Order_ID===o.Order_ID);assert.equal(items.length,1);assert.equal(items[0].Product_ID,'P1');assert.equal(items[0].Quantity,3);assert.equal(items[0].Unit_Price,30);assert.equal(items[0].Subtotal,90);assert.equal(items[0].Is_Gift,false);
 const retried=ctx.operatorCreateOnsiteOrder_(ss,payload,manager);assert(retried.duplicate);assert.equal(ctx.operatorReadRows_(ss,'OrderItems').filter(i=>i.Order_ID===o.Order_ID).length,1);assert.equal(ctx.xiakaInventorySnapshot_(ss)[0].Online_Order_Gross_Qty,0);
});
test('product POS refuses changed prices, wrong totals and invalid quantities before write',()=>{
 onsiteReady();const base={state:'bad-product',changes:{amount:30,entryMode:'products',items:[{id:'P1',qty:1,price:30}]}};
 for(const item of [{id:'P1',qty:1,price:29},{id:'P1',qty:0.5,price:30},{id:'MISSING',qty:1,price:30}])assert.throws(()=>ctx.operatorCreateOnsiteOrder_(ss,{...base,changes:{...base.changes,items:[item]}},manager));
 assert.throws(()=>ctx.operatorCreateOnsiteOrder_(ss,{...base,changes:{...base.changes,amount:31}},manager),/不一致/);assert.equal(ctx.operatorReadRows_(ss,'Orders').filter(o=>String(o.Order_ID).startsWith('POS-')).length,0);
});
test('failed product detail append removes only its own partially created order',()=>{
 onsiteReady();addOrder('KEEP-EXISTING',1);const original=sheets.OrderItems.appendRow.bind(sheets.OrderItems);sheets.OrderItems.appendRow=row=>{if(row[sheets.OrderItems.rows[0].indexOf('Order_ID')]==='POS-fail-product')throw new Error('injected POS detail failure');original(row);};
 assert.throws(()=>ctx.operatorCreateOnsiteOrder_(ss,{state:'fail-product',changes:{amount:30,entryMode:'products',items:[{id:'P1',qty:1,price:30}]}},manager),/injected/);
 assert(!ctx.operatorReadRows_(ss,'Orders').some(o=>o.Order_ID==='POS-fail-product'));assert(ctx.operatorReadRows_(ss,'Orders').some(o=>o.Order_ID==='KEEP-EXISTING'));
});
test('operator product catalog includes canonical price without treating blank as free',()=>{
 const row=ctx.xiakaProductMap_(ss).P1;assert.equal(ctx.xiakaOperatorProduct_(row,{}).price,30);assert.equal(ctx.xiakaOperatorProduct_({...row,Price:''},{}).price,null);
});
test('inclusive allocation uses exact cents, validates ranges and keeps final remainder',()=>{
 const p=ctx.xiakaExpenseAllocation_({amount:100,allocationStart:'2026-12-31',allocationEnd:'2027-01-02'},day);
 assert.equal(p.days,3);assert.equal(p.rows[0].amount,33.33);assert.equal(p.rows[2].amount,33.34);
 assert.throws(()=>ctx.xiakaExpenseAllocation_({amount:1,allocationStart:'2026-02-30'},day),/不存在/);
 assert.throws(()=>ctx.xiakaExpenseAllocation_({amount:1,allocationStart:'2027-01-02',allocationEnd:'2027-01-01'},day),/先後/);
 assert.throws(()=>ctx.xiakaExpenseAllocation_({amount:1.001},day),/兩位/);
});
test('allocation repeat saves update rows and removed allocations zero out without duplicate charges',()=>{
 sheets.Expenses=new Sheet('Expenses',[['Expense_ID','Date','Category','Amount','Description','Recorded_By','Status'],['編號','日期']]);
 const items=[{amount:100,category:'工廠貨款',paymentSource:'錢櫃現金',allocationStart:'2026-12-31',allocationEnd:'2027-01-02'}];
 ctx.operatorWriteExpenseRecords_(ss,day,items,manager);ctx.operatorWriteExpenseRecords_(ss,day,items,manager);
 let rows=ctx.operatorReadRows_(ss,'Expenses').filter(r=>String(r.Expense_ID).startsWith('OPR-'));assert.equal(rows.length,3);assert.equal(rows.reduce((n,r)=>n+r.Amount,0),100);assert.ok(rows.every(r=>r.Payment_Date===day));
 ctx.operatorWriteExpenseRecords_(ss,day,[{...items[0],allocationEnd:'2026-12-31',amount:50}],manager);
 rows=ctx.operatorReadRows_(ss,'Expenses').filter(r=>String(r.Expense_ID).startsWith('OPR-'));assert.equal(rows.reduce((n,r)=>n+r.Amount,0),50);assert.equal(rows.filter(r=>r.Status==='啟用').length,1);
});
test('independent ledgers preserve cash, inventory, statuses and revisions',()=>{
 sheets.Daily_Settlements=new Sheet('Daily_Settlements',[['Settlement_Date','Status','Opening_Float','Revision','Cash_Sales_Amount','Notes'],['日期'],[day,'draft',100,0,0,'']]);
 sheets.Expenses=new Sheet('Expenses',[['Expense_ID','Date','Category','Amount','Description','Recorded_By','Status'],['編號']]);
 ctx.operatorWriteSettlement_(ss,{changes:{scope:'inventory',date:day,status:'closed',revision:0,wasteAmount:5,inventory:{P1:{reserved:2}},note:'盤點'}},manager);
 let row=ctx.operatorReadRows_(ss,'Daily_Settlements').find(r=>r.Settlement_Date===day);assert.equal(row.Finance_Status,'draft');assert.equal(row.Cash_Sales_Amount,0);
 const finance={date:day,status:'closed',financeRevision:0,cashSales:1000,countedCash:1000,cashAdded:99999,expenses:[{category:'菜錢',amount:100,paymentSource:'錢櫃現金',allocationStart:day,allocationEnd:day}],note:'財務'};
 ctx.operatorWriteFinancialSettlement_(ss,{changes:finance},manager);
 row=ctx.operatorReadRows_(ss,'Daily_Settlements').find(r=>r.Settlement_Date===day);assert.equal(row.Status,'closed');assert.equal(row.Revision,1);assert.equal(row.Finance_Revision,1);assert.equal(row.Expected_Cash,1000);assert.equal(row.Waste_Cost_Manual,5);assert.equal(row.Inventory_Notes,'盤點');assert.equal(row.Notes,'財務');
 ctx.operatorReopenSettlement_(ss,{changes:{date:day,revision:1}},manager);row=ctx.operatorReadRows_(ss,'Daily_Settlements').find(r=>r.Settlement_Date===day);assert.equal(row.Finance_Status,'closed');
 ctx.operatorReopenFinancialSettlement_(ss,{changes:{date:day,financeRevision:1}},manager);row=ctx.operatorReadRows_(ss,'Daily_Settlements').find(r=>r.Settlement_Date===day);assert.equal(row.Revision,2);assert.equal(row.Finance_Revision,2);
 assert.throws(()=>ctx.operatorWriteFinancialSettlement_(ss,{changes:finance},manager),/其他人更新/);
});
test('snapshot reads every sheet once and discards cache before next request',()=>{
 addOrder('INITIAL',1);sheets.Order_Audit_Log.appendRow(['X','INITIAL','test','{}','{}']);
 const reads={};for(const [name,sheet] of Object.entries(sheets)){const old=sheet.getDataRange.bind(sheet);sheet.getDataRange=()=>{reads[name]=(reads[name]||0)+1;return old()};}
 ctx.getOperatorReadSnapshot_();assert.equal(reads.Orders,1);assert.equal(reads.OrderItems,1);assert.equal(reads.product,1);assert.equal(reads.Order_Audit_Log,1);assert.equal(ctx.XIAKA_OPERATOR_GRID_CACHE_,null);
 addOrder('FRESH',1);const next=ctx.getOperatorReadSnapshot_();assert.ok(next.orders.some(o=>o.systemId==='FRESH'));assert.equal(reads.Orders,2);
});
test('past opening archives quantities without replacing current product',()=>{
 openingDaily();const before=JSON.stringify(ctx.xiakaProductMap_(ss).P1),date='2026-12-10';
 ctx.operatorWriteOpening_(ss,{changes:{date,status:'completed',revision:0,floatAmount:2000,inventory:{P1:openingInput(12,0)}}},manager);
 assert.equal(JSON.stringify(ctx.xiakaProductMap_(ss).P1),before);
 const rows=ctx.operatorReadRows_(ss,'Settlement_Inventory_Counts'),saved=rows.find(r=>r.Settlement_Date===date&&r.Product_ID==='P1');assert.equal(saved.Incoming_Qty,12);assert.equal(saved.Actual_Received_Qty,24);assert.equal(saved.Adjusted_Final_Qty,0);
});
test('batched header writes preserve formula columns and reject missing keys before mutation',()=>{
 const sheet=new Sheet('owned',[['ID','A','Formula','B','C'],['old',1,'=A1+1',2,3]]);let writes=0;const range=sheet.getRange.bind(sheet);sheet.getRange=(...a)=>{const r=range(...a),set=r.setValues.bind(r);r.setValues=v=>{writes++;return set(v)};return r;};
 ctx.operatorWriteCells_(sheet,2,sheet.rows[0],{C:30,ID:'new',B:20});assert.equal(sheet.rows[1][2],'=A1+1');assert.equal(sheet.rows[1][1],1);assert.equal(writes,2);
 assert.throws(()=>ctx.operatorWriteCells_(sheet,2,sheet.rows[0],{A:99,missing:1}),/缺少/);assert.equal(sheet.rows[1][1],1);
});
test('order edit writes phone as text to retain leading zero',()=>{
 addOrder('PHONE',1);ctx.operatorWriteOrder_(ss,{orderId:'PHONE',revision:0,changes:{phone:'0900000001'}},manager,'updateOrderDetails');
 const table=ctx.operatorTable_(ss,'Orders',[]),found=ctx.operatorFindRow_(table,r=>r.Order_ID==='PHONE');assert.equal(found.row.Customer_Phone,'0900000001');assert.equal(table.sheet.formats[found.rowNumber+','+(table.headers.indexOf('Customer_Phone')+1)],'@');
});
test('catalog accepts 商品分類 header and moved rule columns',()=>{
 sheets.Catalog_Rules=new Sheet('Catalog_Rules',[['說明'],['Prefix'],['商品分類','管理邏輯與說明','前綴代碼','品項範例'],['Q彈小點心','小點心','P','米血'],['鮮味海鮮','海鮮','SF','刻花枝']]);
 const r=ctx.getCatalogRules();assert.equal(r.length,2);assert.equal(r[0].Prefix,'P');assert.equal(r[0].Category_Name,'Q彈小點心');assert.equal(r[1].Prefix,'SF');assert.equal(r[1].Category_Name,'鮮味海鮮');delete sheets.Catalog_Rules;
});
test('moving product A-I preserves public and operator product reads and owned writes',()=>{
 const order=[8,3,6,2,4,1,0,7,5,...headers.slice(9).map((_,i)=>i+9)];
 sheets.product.rows=sheets.product.rows.map(row=>order.map(i=>row[i]??''));
 const pub=ctx.getProductsForFrontend()[0];assert.equal(pub.Product_ID,'P1');assert.equal(pub.Price,30);assert.equal(pub.Item_Name,'測試商品');
 const snap=ctx.getOperatorReadSnapshot_();assert.equal(snap.products[0].id,'P1');assert.equal(snap.products[0].price,30);assert.equal(snap.products[0].unit,'份');
 const t=ctx.xiakaProduct2Table_(ss);const f=ctx.operatorFindProductRow_(t,'P1');ctx.operatorWriteCells_(t.sheet,f.rowNumber,t.headers,{Actual_Received_Qty:0});assert.equal(ctx.xiakaProductMap_(ss).P1.Actual_Received_Qty,0);assert.equal(ctx.xiakaProductMap_(ss).P1.Price,30);
});
ss.getId=()=>ctx.XIAKA_MASTER_SPREADSHEET_ID_;
test('scoped bootstrap returns only core data, preserves explicit zero and hides costs',()=>{
 sheets.Daily_Settlements=new Sheet('Daily_Settlements',[['Settlement_Date','Opening_Status','Opening_Float','Weather','Revision'],['結算日期'],[day,'completed',0,'雨天',2],['2026-12-10','completed',100,'晴天',1]]);
 sheets.Settlement_Inventory_Counts.appendRow([day,'P1','測試','份',0,0,0,0]);
 const r=ctx.getOperatorScopedSnapshot_({scope:'bootstrap',date:day});assert.equal(r._read.version,78);assert.equal(r.openings[day].floatAmount,0);assert.equal(r.openings[day].inventory.P1.incoming,0);assert.equal(r.openings['2026-12-10'],undefined);assert.equal(r.orders,undefined);assert.equal(r.settlements,undefined);assert.equal(r.inventoryDaily,undefined);assert.equal(r.products[0].inventory.Price,undefined);assert.equal(r.products[0].inventory.Current_Unit_Cost,undefined);assert.equal(ctx.XIAKA_OPERATOR_READ_CONTEXT_,null);
});
test('orders-only read follows pickup date and excludes product and accounting sheets',()=>{
 addOrder('SELECTED',2,'新訂單','2026-12-10');addOrder('OTHER',3,'新訂單','2026-12-09');
 sheets.Order_Audit_Log.appendRow(['a','SELECTED','edit','','','','','','']);
 const r=ctx.getOperatorScopedSnapshot_({scope:'orders',date:'2026-12-10'});assert.equal(r.orders.length,1);assert.equal(r.orders[0].systemId,'SELECTED');assert.equal(r.orders[0].revision,1);assert.equal(r.products,undefined);assert.equal(r.openings,undefined);assert.equal(r._read.metrics.sheets.product,undefined);assert.equal(r._read.metrics.sheets.Daily_Settlements,undefined);assert.equal(r._read.metrics.sheets.Settlement_Inventory_Counts,undefined);
 const all=ctx.getOperatorScopedSnapshot_({scope:'orders',date:''});assert.equal(all.orders.length,2);
});
test('settings-only read does not touch orders, products or settlement histories',()=>{
 sheets.Settings=new Sheet('Settings',[['Setting_Key','Setting_Value'],['設定鍵'],['Store_Status','CLOSED']]);
 const r=ctx.getOperatorScopedSnapshot_({scope:'settings',date:'2026-12-10'});assert.equal(r.settings.closed,true);assert.equal(r.products,undefined);assert.equal(r.orders,undefined);assert.deepEqual(Object.keys(r._read.metrics.sheets),['Settings']);
});
test('bounded product scan avoids reading the full blank formula tail',()=>{
 for(let i=4;i<957;i++)sheets.product.rows.push(headers.map(()=>''));
 const r=ctx.getOperatorScopedSnapshot_({scope:'products',date:day});assert.equal(r.products.length,1);assert.ok(r._read.metrics.cellsRead<2000);assert.ok(r._read.metrics.cellsRead<sheets.product.rows.length*headers.length/5);
});
test('scoped date selection reads matching interleaved histories and retains closing counts',()=>{
 sheets.Daily_Settlements=new Sheet('Daily_Settlements',[['Settlement_Date','Opening_Status','Opening_Float','Status','Revision'],['結算日期'],['2026-12-10','completed',100,'closed',4],['2026-12-09','completed',200,'draft',1]]);
 sheets.Settlement_Inventory_Counts.appendRow(['2026-12-09','P1','測試','份',6,1,8,0]);sheets.Settlement_Inventory_Counts.appendRow(['2026-12-10','P1','測試','份',7,0,0,2]);
 const r=ctx.getOperatorScopedSnapshot_({scope:'settlement',date:'2026-12-10'});assert.equal(r.settlements['2026-12-10'].inventoryCounts.P1,0);assert.equal(r.settlements['2026-12-09'],undefined);assert.equal(r.openings['2026-12-10'].inventory.P1.incoming,7);assert.equal(r.openings['2026-12-10'].inventory.P1.reserved,0);
});
test('scoped reads preserve current-product order counts when viewing a historical day',()=>{
 addOrder('CURRENT',3,'新訂單',day);addOrder('HIST',1,'新訂單','2026-12-10');
 const r=ctx.getOperatorScopedSnapshot_({scope:'opening',date:'2026-12-10'});assert.equal(r.products[0].inventory.Online_Occupied_Qty,day==='2026-12-10'?4:3);assert.equal(r.orders,undefined);
});
test('scoped cache is rebuilt after cancellation rather than reusing an earlier request',()=>{
 addOrder('A',2);assert.equal(ctx.getOperatorScopedSnapshot_({scope:'products',date:day}).products[0].inventory.Online_Occupied_Qty,2);
 ctx.operatorWriteOrder_(ss,{orderId:'A',revision:0,state:'cancel-v78',changes:{status:'cancelled'}},manager,'updateOrderStatus');
 assert.equal(ctx.getOperatorScopedSnapshot_({scope:'products',date:day}).products[0].inventory.Online_Occupied_Qty,0);
});
test('scoped reads reject invalid scope/date and a backup spreadsheet identity',()=>{
 assert.throws(()=>ctx.getOperatorScopedSnapshot_({scope:'bad',date:day}),/範圍/);assert.throws(()=>ctx.getOperatorScopedSnapshot_({scope:'opening',date:'2026-02-30'}),/日期/);
 const original=ss.getId;ss.getId=()=> 'BACKUP';assert.throws(()=>ctx.getOperatorScopedSnapshot_({scope:'bootstrap',date:day}),/營運主檔/);ss.getId=original;assert.equal(ctx.XIAKA_OPERATOR_READ_CONTEXT_,null);
});
test('scoped readers continue to use headers after moving the first nine product columns',()=>{
 const order=[8,3,6,2,4,1,0,7,5,...headers.slice(9).map((_,i)=>i+9)];sheets.product.rows=sheets.product.rows.map(row=>order.map(i=>row[i]??''));
 const p=ctx.getOperatorScopedSnapshot_({scope:'products',date:day}).products[0];assert.equal(p.id,'P1');assert.equal(p.price,30);assert.equal(p.itemName,'測試商品');
});

test('authenticated bootstrap verifies once and returns core data in the auth response',()=>{
 const oldVerify=ctx.verifyOperatorGoogleCredential_,oldStore=ctx.operatorStoreResponse_;let checks=0,reply;
 ctx.verifyOperatorGoogleCredential_=()=>{checks++;return {success:true,user:manager};};ctx.operatorStoreResponse_=(state,message)=>{reply=message;};ctx.ContentService={MimeType:{TEXT:'text'},createTextOutput:()=>({setMimeType:()=> 'OK'})};
 ctx.handleOperatorAuthPost_({parameter:{operatorPayload:JSON.stringify({state:'a'.repeat(48),credential:'mock',action:'bootstrap',date:day})}});
 assert.equal(checks,1);assert.equal(reply.type,'XIAKA_OPERATOR_AUTH');assert.equal(reply.result.success,true);assert.equal(reply.result.data.products.length,1);assert.equal(reply.result.data.orders,undefined);assert.ok(reply.result.data._read.serverAuthMs>=0);
 ctx.verifyOperatorGoogleCredential_=oldVerify;ctx.operatorStoreResponse_=oldStore;
});
test('opening aggregates are correct before order details have been downloaded',()=>{
 addOrder('PENDING',2);addOrder('DONE',1,'已完成');addOrder('CANCEL',5,'已取消');
 const r=ctx.getOperatorScopedSnapshot_({scope:'bootstrap',date:day});assert.equal(r.inventoryByDate[day].P1.reserved,2);assert.equal(r.inventoryByDate[day].P1.sold,1);assert.equal(r.orders,undefined);
});
test('a sheet with only one data row is still date filtered',()=>{
 sheets.Daily_Settlements=new Sheet('Daily_Settlements',[['Settlement_Date','Opening_Status','Opening_Float'],['2026-12-09','completed',100]]);
 const r=ctx.getOperatorScopedSnapshot_({scope:'opening',date:'2026-12-10'});assert.equal(Object.keys(r.openings).length,0);
});
for(const file of ['index.html' ,'operator.html']){const html=fs.readFileSync(codeDir+'/'+file,'utf8');let scripts=0;for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){if(m[1].trim()){new vm.Script(m[1],{filename:file});scripts++;}}console.log('PASS '+file+' inline syntax: '+scripts+' blocks');}
console.log('Passed '+passes+' behavioral scenarios and both front-end syntax checks.');
