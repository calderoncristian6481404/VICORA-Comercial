'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('../arca.js');
const op='00000000-0000-4000-8000-000000000001',body={saleRef:'SYNTHETIC'};
const receipt={point:4,kind:11,number:1,cae:'12345678901234',expiry:'20261231',date:'2026-12-04'};
const verified={status:'AUTORIZADO_PROD_VERIFICADO',environment:'PRODUCCION',operation:op,receipt,authorization_verified:true,document_available:true,can_send:false,runtime_enabled:false};
function fixture(fn){let token='SYNTHETIC_TOKEN';const db={auth:{getSession:async()=>({data:{session:{access_token:token}}})}};return {c:client({db,apiOrigin:'https://fiscal.invalid',fetchImpl:fn}),change:()=>{token='NEW_SESSION';}};}
const ok=x=>({ok:true,json:async()=>({...x,can_send:false,runtime_enabled:false})});
const ready={state:verified,document_status:'READY',document:{operation:op,format:'A4',content_type:'application/pdf',base64:Buffer.from('%PDF-SYNTHETIC-ONLY').toString('base64')}};
test('one coordinated call yields a bound synthetic PDF; no browser authorization',async()=>{
 const calls=[];const {c}=fixture(async(u,o)=>{calls.push([u,o]);return ok(ready)});
 const r=await c.coordinated(body,null,'A4');assert.equal(await r.pdf.text(),'%PDF-SYNTHETIC-ONLY');assert.equal(calls.length,1);assert.deepEqual(JSON.parse(calls[0][1].body),{...body,format:'A4'});assert.equal(calls[0][1].cache,'no-store');
});
test('concurrent coordinated requests share one POST',async()=>{
 let posts=0;const {c}=fixture(async()=>{posts++;await new Promise(r=>setTimeout(r,5));return ok(ready)});
 await Promise.all([c.coordinated(body,null,'A4'),c.coordinated(body,null,'A4')]);assert.equal(posts,1);
});
test('timeout never triggers a fallback emission or second request',async()=>{
 let posts=0;const {c}=fixture(async()=>{posts++;throw new TypeError('NETWORK');});await assert.rejects(c.coordinated(body,null,'A4'));assert.equal(posts,1);
});
test('cross-operation, malformed PDF and unverified CAE cannot be printed',async()=>{
 for(const value of [{...ready,document:{...ready.document,operation:'OTHER'}},{...ready,document:{...ready.document,base64:Buffer.from('NOT_PDF').toString('base64')}},{...ready,state:{...verified,authorization_verified:false}},{...ready,state:{...verified,status:'DEMO_CONCILIADO_NO_FISCAL'}}])await assert.rejects(fixture(async()=>ok(value)).c.coordinated(body,null,'A4'));
});
test('session change while PDF is received discards it',async()=>{
 const f=fixture(async()=>{f.change();return ok(ready)});await assert.rejects(f.c.coordinated(body,'SYNTHETIC_TOKEN','A4'));
});
test('PDF failure preserves verified invoice without retrying emission',async()=>{
 const {c}=fixture(async()=>ok({state:verified,document_status:'UNAVAILABLE'}));const r=await c.coordinated(body,null,'A4');assert.equal(r.value.status,verified.status);assert.equal(r.pdf,null);
});
test('credit verified view skips only repeated status; document endpoint still authorizes',async()=>{
 const calls=[];let denied=false;const credit={...verified,receipt:{...receipt,kind:13}};
 const {c}=fixture(async(u)=>{const p=u.split('/').at(-1);calls.push(p);return p==='status'?ok(credit):{ok:!denied,headers:{get:()=> 'application/pdf'},blob:async()=>new Blob(['%PDF-SYNTHETIC'])};});
 const view=await c.creditStatus(body);await c.creditDocument(body,'A4',null,view);assert.deepEqual(calls,['status','document']);denied=true;await assert.rejects(c.creditDocument(body,'80mm',null,view));assert.deepEqual(calls,['status','document','document']);
});
test('copied credit status cannot bypass live status',async()=>{
 const calls=[];const credit={...verified,receipt:{...receipt,kind:13}};let revoked=false;
 const {c}=fixture(async u=>{calls.push(u);return ok(revoked?{status:'NO_DISPONIBLE'}:credit)});const view=await c.creditStatus(body);revoked=true;await assert.rejects(c.creditDocument(body,'A4',null,{...view}));assert.equal(calls.length,2);
});
test('protocol negotiation is bound to current token and never authorizes a request',async()=>{
 const f=fixture(async()=>ok({preparation_enabled:true,configuration_enabled:false,completion_enabled:true,completion_mode:'PRODUCCION',coordinated_completion_enabled:true,document_types:[11]}));
 await f.c.capabilities();assert.equal(f.c.supportsCoordinated('SYNTHETIC_TOKEN'),true);f.change();assert.equal(f.c.supportsCoordinated('NEW_SESSION'),false);
});
test('deferred independent consultation and PDF use only read continuation, no second issue',async()=>{
 const calls=[];const f=fixture(async(u)=>{const p=u.split('/').at(-1);calls.push(p);
 if(p==='complete')return ok({state:{...verified,status:'PENDIENTE_CONCILIACION',authorization_verified:false,document_available:false,receipt:undefined},consultation_performed:false,document_status:'NOT_REQUESTED'});
 if(p==='reconcile')return ok(verified);
 if(p==='document')return {ok:true,headers:{get:()=> 'application/pdf'},blob:async()=>new Blob(['%PDF-SYNTHETIC'])};
 throw Error('UNEXPECTED');});
 const r=await f.c.coordinated(body,null,'A4');assert.ok(r.pdf);assert.deepEqual(calls,['complete','reconcile','document']);
});
test('a changed operation during deferred consultation is rejected without another issue',async()=>{
 const calls=[];const f=fixture(async(u)=>{const p=u.split('/').at(-1);calls.push(p);return p==='complete'?ok({state:{...verified,status:'PENDIENTE_CONCILIACION',authorization_verified:false,document_available:false,receipt:undefined},consultation_performed:false,document_status:'NOT_REQUESTED'}):ok({...verified,operation:'00000000-0000-4000-8000-000000000099'});});
 await assert.rejects(f.c.coordinated(body,null,'A4'));assert.deepEqual(calls,['complete','reconcile']);
});

test('native UI accepts inline PDF only; legacy pending fallback does not delay print options',async()=>{
 const calls=[];const f=fixture(async(u)=>{const p=u.split('/').at(-1);calls.push(p);return p==='complete'?ok({state:{...verified,status:'PENDIENTE_CONCILIACION',authorization_verified:false,document_available:false,receipt:undefined},consultation_performed:false,document_status:'NOT_REQUESTED'}):ok(verified)});
 const result=await f.c.coordinated(body,null,'A4',true);
 assert.equal(result.pdf,null);assert.equal(result.value.status,verified.status);assert.deepEqual(calls,['complete','reconcile']);
});
