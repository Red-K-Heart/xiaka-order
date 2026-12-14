const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync((process.env.PRODUCT2_CODE_DIR||require('path').resolve(__dirname,'..'))+'/operator.html','utf8');
function functionCode(name){const start=html.indexOf('      '+(name==='saveLedger'?'async ':'')+'function '+name+'(');const end=html.indexOf('\n      function ',start+10),asyncEnd=html.indexOf('\n      async function ',start+10);return html.slice(start,Math.min(...[end,asyncEnd].filter(n=>n>=0)));}
const fields={'#settlementDate':{value:'2026-12-13'},'#wasteAmount':{value:'5'},'#settlementNote':{value:'盤點未存'},'#financeNote':{value:'財務未存'}};
const drafts={inventory:{},finance:{}};let requests=[],reloads=0;
const sandbox={sectionReady:()=>true,console,Number,Date,Math,Error,canClose:()=>true,$:id=>fields[id]??(fields[id]={disabled:false}),data:{settlements:{'2026-12-13':{revision:7,financeRevision:3,cashSales:0}}},readOnlyData:{},offlineMode:false,signedInOperator:true,operatorCredential:'mock',inventorySettlementDrafts:drafts.inventory,financialSettlementDrafts:drafts.finance,settlementExpenseDrafts:[{amount:100,paymentSource:'錢櫃現金',allocationStart:'2026-12-13',allocationEnd:'2026-12-15'}],collectCashValues:()=>({cashSales:1000,countedCash:1000}),collectSettlementValues:()=>({inventory:{A:{reserved:4}},inventoryCounts:{A:4}}),showToast(){},renderSettlement(){},loadOperatorSnapshot:async()=>{reloads++;return true;},requestOperatorWrite:async(action,order,changes)=>{requests.push({action,changes})},saveLocal(){}};
vm.createContext(sandbox);
for(const n of ['captureSettlementDraft','saveLedger','saveSettlement','saveFinancialSettlement'])vm.runInContext(functionCode(n),sandbox);
(async()=>{
 sandbox.sectionReady=()=>false;await sandbox.saveSettlement('draft');assert.equal(requests.length,0);sandbox.sectionReady=()=>true;
 sandbox.captureSettlementDraft(false);sandbox.captureSettlementDraft(true);
 assert.equal(drafts.inventory['2026-12-13'].note,'盤點未存');assert.equal(drafts.finance['2026-12-13'].financeNote,'財務未存');
 await sandbox.saveSettlement('draft');assert.equal(requests[0].action,'saveSettlement');assert.equal(requests[0].changes.scope,'inventory');assert.equal(requests[0].changes.expenses,undefined);assert.equal(requests[0].changes.cashSales,undefined);assert.ok(drafts.finance['2026-12-13']);assert.equal(drafts.inventory['2026-12-13'],undefined);
 sandbox.captureSettlementDraft(false);await sandbox.saveFinancialSettlement('draft');assert.equal(requests[1].action,'saveFinancialSettlement');assert.equal(requests[1].changes.financeRevision,3);assert.equal(requests[1].changes.inventory,undefined);assert.equal(requests[1].changes.wasteAmount,undefined);assert.ok(drafts.inventory['2026-12-13']);assert.equal(drafts.finance['2026-12-13'],undefined);assert.equal(reloads,2);
 console.log('PASS UI: independent save payloads, finance revision, untouched counterpart drafts, and snapshot reloads.');
})().catch(e=>{console.error(e);process.exit(1)});
