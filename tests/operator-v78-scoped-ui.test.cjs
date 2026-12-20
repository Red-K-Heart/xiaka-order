const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync((process.env.PRODUCT2_CODE_DIR||require('node:path').resolve(__dirname,'..'))+'/operator.html','utf8');
const block=html.slice(html.indexOf('      // v78: one fixed'),html.indexOf('      function startOrdersAutoRefresh()'));
function setup(){
 const state={active:'opening',pending:[],renders:[],persist:[],toasts:[]},fields={};
 for(const k of ['openingDate','settlementDate','settingDate','orderDate'])fields['#'+k]={value:'2026-12-10'};
 const scopePanel={opening:'openingPanel',settlement:'settlementPanel',settings:'settingsPanel',orders:'ordersPanel'};
 const ctx={console,Map,Set,Object,Array,String,Number,Date,Error,Promise,performance:{now:()=>2500},today:'2026-12-10',signedInOperator:{name:'test',role:'店長'},operatorCredential:'token',offlineMode:false,offlineSnapshotCache:null,navigator:{onLine:true},document:{hidden:false,body:{dataset:{}}},
  $:s=>s==='.tab[aria-selected="true"]'?{getAttribute:()=>scopePanel[state.active]}:(fields[s]??(fields[s]={hidden:false,textContent:'',value:''})),
  data:{orders:[],openings:{},settlements:{}},readOnlyData:null,
  makeAuthState:()=>String(state.pending.length+1),requestOperatorResponse:(flag,payload)=>new Promise((resolve,reject)=>state.pending.push({flag,payload,resolve,reject})),
  persistRemoteSnapshot:s=>state.persist.push(JSON.parse(JSON.stringify(s))),saveLocal(){},activateOfflineCache(){},canClose:()=>true,isOpeningCompleted:r=>r?.status==='completed',openingEditMode:false,
  renderOpening:()=>state.renders.push('opening'),renderOrders:()=>state.renders.push('orders'),renderSettings:()=>state.renders.push('settings'),renderSettlement:()=>state.renders.push('settlement'),setConnectionBackground(){},startOrdersAutoRefresh(){},showToast:m=>state.toasts.push(m),collectOpeningInventory:()=>({P1:{incoming:0,reserved:''}})};
 vm.createContext(ctx);vm.runInContext(block,ctx);
 const reply=(i,data)=>{const p=state.pending[i];p.resolve({type:'XIAKA_OPERATOR_READ',state:p.payload.state,result:{success:true,data}});};
 return {ctx,state,fields,reply,eval:s=>vm.runInContext(s,ctx)};
}
const data=(scope,date,extra={})=>({_read:{version:78,scope,date},...extra});
(async()=>{
 let t=setup(),a=t.ctx.requestOperatorSnapshot('orders','2026-12-10'),b=t.ctx.requestOperatorSnapshot('orders','2026-12-10');assert.equal(a,b);assert.equal(t.state.pending.length,1);t.reply(0,data('orders','2026-12-10',{orders:[]}));await a;
 console.log('PASS identical section/date reads share one network request');
 t=setup();t.state.active='orders';a=t.ctx.loadOperatorSnapshot({scope:'orders',date:'2026-12-10'});t.fields['#orderDate'].value='2026-12-09';b=t.ctx.loadOperatorSnapshot({scope:'orders',date:'2026-12-09'});
 t.reply(1,data('orders','2026-12-09',{orders:[{id:'NEW'}]}));assert.equal(await b,true);t.reply(0,data('orders','2026-12-10',{orders:[{id:'OLD'}]}));assert.equal(await a,false);assert.equal(t.ctx.data.orders[0].id,'NEW');
 console.log('PASS late date responses cannot overwrite the selected date');
 t=setup();a=t.ctx.loadOperatorSnapshot({scope:'opening'});t.eval('readWriteEpoch++');b=t.ctx.loadOperatorSnapshot({scope:'opening'});t.reply(0,data('opening','2026-12-10',{openings:{'2026-12-10':{revision:1}}}));assert.equal(await a,false);t.reply(1,data('opening','2026-12-10',{openings:{'2026-12-10':{revision:2}}}));assert.equal(await b,true);assert.equal(t.ctx.data.openings['2026-12-10'].revision,2);
 console.log('PASS writes invalidate pre-write read replies and in-flight reuse');
 t=setup();a=t.ctx.loadOperatorSnapshot({scope:'opening'});t.eval('readAuthEpoch++');t.reply(0,data('opening','2026-12-10',{products:[{id:'STALE'}]}));assert.equal(await a,false);assert.equal(t.ctx.readOnlyData.products,undefined);
 console.log('PASS old account replies are discarded');
 t=setup();t.ctx.readOnlyData={products:[{id:'P1'}],openings:{'2026-12-09':{revision:9}},settlements:{'2026-12-09':{financeRevision:4}}};t.ctx.data.openings={'2026-12-10':{pendingLocal:true,note:'未存草稿'}};
 t.ctx.mergeOperatorSection(data('opening','2026-12-10',{openings:{'2026-12-10':{revision:2,note:'remote'}}}),'opening','2026-12-10');
 assert.equal(t.ctx.data.openings['2026-12-10'].note,'未存草稿');assert.equal(t.ctx.readOnlyData.settlements['2026-12-09'].financeRevision,4);assert.equal(t.state.persist[0].products[0].id,'P1');assert.equal(t.ctx.readOnlyData.openings['2026-12-09'].revision,9);
 console.log('PASS partial responses retain other dates, offline sections and pending drafts');
 t=setup();t.ctx.data.orders=[{id:'DEMO'}];a=t.ctx.loadOperatorSnapshot({scope:'bootstrap',date:'2026-12-10',startedAt:0,response:{data:data('bootstrap','2026-12-10',{products:[{id:'P1'}],openings:{}})}});assert.equal(await a,true);assert.equal(t.state.pending.length,0);assert.equal(t.ctx.data.orders.length,0);assert.equal(t.ctx.sectionReady('opening','2026-12-10'),true);assert.ok(t.fields['#connectionStatus'].textContent.includes('2.5 秒'));
 console.log('PASS bootstrap uses the authenticated response and includes full wait in the timer');
 t=setup();t.ctx.readOnlyData={products:[{id:'P1'}],loading:false};a=t.ctx.loadOperatorSnapshot({scope:'settlement'});t.state.pending[0].reject(new Error('failed'));assert.equal(await a,false);assert.equal(t.ctx.readOnlyData.products[0].id,'P1');assert.equal(t.ctx.sectionReady('settlement','2026-12-10'),false);
 console.log('PASS one failed section does not erase previously loaded sections');
 t=setup();t.eval('readProductsDirty=true');t.state.active='orders';a=t.ctx.loadOperatorSnapshot({scope:'orders'});assert.equal(t.state.pending[0].payload.includeProducts,true);t.reply(0,data('orders','2026-12-10',{orders:[],products:[{id:'P1'}]}));await a;assert.equal(t.eval('readProductsDirty'),false);
 console.log('PASS affected products refresh with the post-write order response');
 const mask=s=>s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'<script>JS</script>');assert.equal(require('node:crypto').createHash('sha256').update(mask(html)).digest('hex'),'f0c452a9c20e1f1c827b537bae45356688295317649f0199c186b06d7218356d');
 console.log('PASS layout, CSS, colors and static markup are unchanged');
})().catch(e=>{console.error(e);process.exit(1)});

