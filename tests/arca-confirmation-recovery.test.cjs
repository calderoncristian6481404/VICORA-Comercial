const {test}=require('node:test');
const assert=require('node:assert/strict');
const {client}=require('../arca.js');
const pending={status:'PENDIENTE_CONCILIACION',environment:'PRODUCCION',authorization_verified:false,document_available:false,can_send:false,runtime_enabled:false};
const verified=kind=>({status:'AUTORIZADO_PROD_VERIFICADO',environment:'PRODUCCION',authorization_verified:true,document_available:true,can_send:false,runtime_enabled:false,receipt:{point:4,kind,number:2,cae:'12345678901234',expiry:'20261212',date:'2026-12-02'}});
const caps={preparation_enabled:true,configuration_enabled:true,completion_enabled:true,completion_mode:'PRODUCCION',credit_c_enabled:true,document_types:[11,13],reconciliation_enabled:true,can_send:false,runtime_enabled:false};
const blocked={...pending,status:'EMISION_BLOQUEADA'};
const body={saleRef:'TEST-001'};
function fixture(responses,attempts=3){
 const calls=[];let token='session-1';
 const api=client({db:{auth:{getSession:async()=>({data:{session:{access_token:token}}})}},apiOrigin:'https://fiscal.example',businessContext:'test-business',recoveryAttempts:attempts,sleep:async()=>{},fetchImpl:async(url,options)=>{
 const path=url.split('/v1/fiscal/')[1];calls.push(path);
 assert.equal(options.headers.Authorization,'Bearer session-1');
 if(path==='capabilities')return new Response(JSON.stringify(caps));
 const value=responses[path]?.shift();assert.notEqual(value,undefined,'unexpected call '+path);
 if(value==='gateway')return new Response('gateway timeout',{status:504});
 if(value==='network')throw new TypeError('network');
 return new Response(JSON.stringify(value));}});
 return {api,calls,switchSession:()=>{token='session-2';}};
}
test('authentic pending credit reconciles immediately without another status read or another request',async()=>{
 const {api,calls}=fixture({'credit/request':[pending],'credit/reconcile':[verified(13)]});
 assert.equal((await api.creditAuthorizeAndConfirm(body,'session-1')).receipt.kind,13);
 assert.deepEqual(calls,['capabilities','credit/request','credit/reconcile']);
});
test('gateway timeout may use one status and reconciliation cycle without repeating issuance',async()=>{
 const {api,calls}=fixture({'credit/request':['gateway'],'credit/status':[blocked,pending],'credit/reconcile':[verified(13)]});
 assert.equal((await api.creditAuthorizeAndConfirm(body,'session-1')).authorization_verified,true);
 assert.deepEqual(calls,['capabilities','credit/request','credit/status','credit/status','credit/reconcile']);
});
test('unconfirmed gateway timeout is not a fiscal error or permission to reissue',async()=>{
 const {api,calls}=fixture({'request':['gateway'],'status':[blocked,blocked,blocked]},2);
 const result=await api.authorizeAndConfirm(body,'session-1');
 assert.equal(result.status,'CONFIRMACION_PENDIENTE');
 assert.equal(result.document_available,false);assert.equal(result.can_send,false);
 assert.equal(calls.filter(x=>x==='request').length,1);
 assert.ok(!calls.includes('reconcile'));
});
test('later consultation can recover saved credit without sending any new request',async()=>{
 const {api,calls}=fixture({'credit/status':[pending],'credit/reconcile':[verified(13)]});
 assert.equal((await api.confirmPending(body,'session-1',true)).authorization_verified,true);
 assert.deepEqual(calls,['credit/status','credit/reconcile']);
});
test('failed consultation returns pending without another automatic cycle',async()=>{
 const {api,calls}=fixture({'credit/request':[pending],'credit/reconcile':['gateway']},5);
 const result=await api.creditAuthorizeAndConfirm(body,'session-1');
 assert.equal(result.status,'PENDIENTE_CONCILIACION');assert.equal(result.document_available,false);
 assert.deepEqual(calls,['capabilities','credit/request','credit/reconcile']);
});
test('manual invoice reconciliation does not loop on a persistent unknown result',async()=>{
 const unknown={...pending,status:'RESULTADO_INCIERTO'};
 const {api,calls}=fixture({'status':[unknown],'reconcile':[unknown]},5);
 assert.equal((await api.confirmPending(body,'session-1')).status,'RESULTADO_INCIERTO');
 assert.deepEqual(calls,['status','capabilities','reconcile']);
});
test('automatic invoice reconciliation does not loop or reissue a persistent unknown result',async()=>{
 const unknown={...pending,status:'RESULTADO_INCIERTO'};
 const {api,calls}=fixture({'request':[unknown],'reconcile':[unknown]},5);
 assert.equal((await api.authorizeAndConfirm(body,'session-1')).status,'RESULTADO_INCIERTO');
 assert.deepEqual(calls,['capabilities','request','capabilities','reconcile']);
});
test('session change prevents further fiscal calls',async()=>{
 const {api,calls,switchSession}=fixture({});
 switchSession();
 await assert.rejects(api.confirmPending(body,'session-1',true),/sesión cambió/);
 assert.deepEqual(calls,[]);
});
