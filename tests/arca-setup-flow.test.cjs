'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
async function setup({enabled=true,version=2,representation='DELEGADA',issuerCondition='MONOTRIBUTO',saleCustomer=null,saleFailure=false,defaultVat=null,customerCondition=null}={}){
 const dialogs=[],calls=[],auth=[],reads=[],button=element('button');const settings={receivers:{},products:{OTHER:5},branding:{logo_base64:'EXISTING'}};let token='MAIN',rejectAuth=false;
 let profile={version,issuer:'20123456789',condition:issuerCondition,point:4,representation,enabled,state:'REQUIERE_REVALIDACION'};
 function element(tag){
  const handlers={};
  return {tag,dataset:{},style:{},children:[],value:'',textContent:'',disabled:false,append(...c){this.children.push(...c);},insertBefore(n,ref){const i=this.children.indexOf(ref);assert.ok(i>=0);this.children.splice(i,0,n);},addEventListener(k,fn){(handlers[k]??=[]).push(fn);},remove(){},setAttribute(k,v){this[k]=v;},focus(){},showModal(){this.open=true;dialogs.push(this);},close(){this.open=false;for(const fn of handlers.close||[])fn();}};
 }
 const document={getElementById:id=>id==='vicoraArcaConfiguracion'?button:null,createElement:element,head:element('head'),body:element('body')};
 const browser={VICORA_ARCA_CONFIG:{enabled:true,showSetup:true,apiOrigin:'https://fiscal.invalid'},confirm:()=>true,fetch:async(url,o)=>{
  const path=url.split('/').at(-1),method=o.method;calls.push({path,method,headers:o.headers,body:o.body?JSON.parse(o.body):null});let value;
  if(path==='capabilities')value={preparation_enabled:true,configuration_enabled:true,document_types:[11],daily_enabled:true,completion_enabled:false,technical_representative:'20999999999'};
  else if(path==='enrollment'&&method==='GET')value={state:profile.state,environment:'PRODUCCION'};
  else if(path==='config'&&method==='GET')value={profile:{...profile}};
  else if(path==='config'&&method==='PUT'){profile={...profile,...JSON.parse(o.body),version:profile.version+1};value={profile:{...profile}};}
  else if(path==='enrollment'&&method==='POST'){profile.state='HABILITADO';value={state:'HABILITADO',environment:'PRODUCCION'};}
  else if(saleFailure&&path==='status')value={status:'NO_DISPONIBLE'};
  else if(saleFailure&&path==='prepare')return {ok:false,json:async()=>({error:'DAILY_OPERATION_BLOCKED',can_send:false,runtime_enabled:false})};
  else if(path==='settings'&&method==='GET')value={version:9,data:settings};
  else if(path==='settings'&&method==='PUT')value={version:10,data:JSON.parse(o.body).data};
  else throw Error('UNEXPECTED_FISCAL_CALL');
  return {ok:true,json:async()=>({...value,can_send:false,runtime_enabled:false})};
 }};
 const db={auth:{getSession:async()=>({data:{session:{access_token:token}}}),getUser:async()=>({data:{user:{id:'SUBJECT',email:'synthetic@example.invalid'}}})},from:table=>{
  if(table==='usuarios')return {select:()=>({eq:()=>({limit:async()=>({data:[{id_negocio:'BIZ',rol:'ADMINISTRADOR',estado:'ACTIVO'}]})})})};
  assert.equal(saleFailure,true);reads.push(table);
  const scope=(col,id)=>{assert.equal(col,'id_negocio');assert.equal(id,'BIZ');
   if(table==='ventas')return {eq:(key,value)=>{assert.equal(key,'id_venta');assert.equal(value,'SALE');return {single:async()=>({data:{id_cliente:saleCustomer}})};}};
   if(table==='vicora_arca_solicitudes_comercio')return {maybeSingle:async()=>({data:{condicion_iva:issuerCondition,iva_predeterminado:defaultVat}})};
   if(table==='clientes')return {eq:(key,value)=>{assert.equal(key,'id_cliente');assert.equal(value,saleCustomer);return {single:async()=>({data:{id_cliente:saleCustomer,nombre:'Cliente demo',documento:'12345678',condicion_iva_receptor:customerCondition}})};}};
   if(table==='ventas_detalle')return {eq:async(key,value)=>{assert.equal(key,'id_venta');assert.equal(value,'SALE');return {data:[{id_producto:'P1'},{id_producto:'P1'},{id_producto:'OTHER'}]};}};
   if(table==='productos')return {in:async(key,ids)=>{assert.equal(key,'id_producto');assert.equal(JSON.stringify(ids),'["P1","OTHER"]');return {data:[{id_producto:'P1',nombre:'Producto demo'},{id_producto:'OTHER',nombre:'Ya configurado'}]};}};
   throw Error('UNEXPECTED_TABLE');
  };return {select:()=>({eq:scope})};
 }};
 const ctx={window:browser,document,URL,AbortController,setTimeout,clearTimeout,structuredClone};vm.createContext(ctx);vm.runInContext(fs.readFileSync(require.resolve('../arca.js'),'utf8'),ctx);
 await browser.vicoraArcaInstalar({db,role:'ADMINISTRADOR',createAuthClient:()=>({auth:{signInWithPassword:async args=>{auth.push(args);return rejectAuth?{error:new Error('bad')}:{data:{user:{id:'SUBJECT'},session:{access_token:'FRESH'}}};}}})});
 await button.onclick();return {browser,dialogs,calls,auth,reads,main:dialogs[0],switchSession:()=>token='OTHER',reject:()=>rejectAuth=true};
}
function all(n){return [n,...n.children.flatMap(all)]}
function find(n,p){const x=all(n).find(p);assert.ok(x,'element missing');return x;}
const field=(n,k)=>find(n,x=>x.name===k),btn=(n,label)=>find(n,x=>x.tag==='button'&&x.textContent===label);
const submit=n=>find(n,x=>x.tag==='form').onsubmit({preventDefault(){}});
const writes=s=>s.calls.filter(c=>c.method!=='GET');
async function waitDialog(s){for(let i=0;i<20&&s.dialogs.length<2;i++)await new Promise(r=>setImmediate(r));assert.equal(s.dialogs.length,2);return s.dialogs[1];}
async function confirm(s,secret='synthetic-password'){const d=await waitDialog(s),pw=field(d,'password');pw.value=secret;submit(d);assert.equal(pw.value,'');return d;}
test('configuration has ordered sections and no password until an explicit action',async()=>{const s=await setup();assert.deepEqual(all(s.main).filter(n=>n.tag==='h3').map(n=>n.textContent),['1. Datos fiscales del comercio','2. Datos para el comprobante','Guardar y verificar']);assert.ok(!all(s.main).some(n=>n.type==='password'));assert.equal(writes(s).length,0);assert.equal(btn(s.main,'Verificar permisos con ARCA').disabled,false);});
test('dirty data blocks verification; save confirms with VICORA password and preserves exact payload',async()=>{const s=await setup();field(s.main,'point').value='5';field(s.main,'point').oninput();assert.equal(btn(s.main,'Verificar permisos con ARCA').disabled,true);await btn(s.main,'Verificar permisos con ARCA').onclick();assert.equal(writes(s).length,0);const work=submit(s.main);await confirm(s);await work;assert.equal(writes(s).length,1);assert.deepEqual(writes(s)[0].body,{version:2,issuer:'20123456789',condition:'MONOTRIBUTO',point:5,representation:'DELEGADA',enabled:true});assert.equal(writes(s)[0].headers['X-Vicora-Reauth'],'FRESH');assert.equal(s.auth.length,1);assert.equal(btn(s.main,'Verificar permisos con ARCA').disabled,false);});
test('cancelled password confirmation does not authenticate or write',async()=>{const s=await setup(),work=submit(s.main);const d=await waitDialog(s);field(d,'password').value='not-sent';btn(d,'Cancelar').onclick();await work;assert.equal(field(d,'password').value,'');assert.equal(s.auth.length,0);assert.equal(writes(s).length,0);});
test('verification confirms identity and sends only saved version, never requests invoice',async()=>{const s=await setup(),work=btn(s.main,'Verificar permisos con ARCA').onclick();await confirm(s);await work;assert.equal(writes(s).length,1);assert.equal(writes(s)[0].path,'enrollment');assert.deepEqual(writes(s)[0].body,{version:2});assert.equal(writes(s)[0].headers['X-Vicora-Reauth'],'FRESH');});
test('rejected identity or changed session never sends writes',async()=>{for(const mode of ['reject','switchSession']){const s=await setup(),work=submit(s.main);await waitDialog(s);s[mode]();await confirm(s);await work;assert.equal(writes(s).length,0);}});
test('no verification before saved enabled profile; historical representation never silently changes',async()=>{for(const opts of [{enabled:false},{version:0},{representation:'PROPIA'}]){const s=await setup(opts);assert.equal(btn(s.main,'Verificar permisos con ARCA').disabled,true);await btn(s.main,'Verificar permisos con ARCA').onclick();assert.equal(writes(s).length,0);if(opts.representation)assert.equal(field(s.main,'representation').value,'PROPIA');}});

test('enrollment shows only issuer and invoice details, no customer/product metadata or logo controls',async()=>{const s=await setup();const allText=all(s.main).map(n=>n.textContent||'').join(' ');assert.ok(!/Condiciones fiscales de clientes|IVA de productos|Guardar logo|Quitar logo/i.test(allText));assert.ok(!all(s.main).some(n=>n.type==='file'));assert.equal(all(s.main).filter(n=>n.dataset.action==='section').length,2);assert.equal(writes(s).length,0);});

async function openSaleReview(opts){const s=await setup({...opts,saleFailure:true});s.main.close();await s.browser.vicoraArcaIniciarEmision({saleRef:'SALE'});assert.equal(s.dialogs.length,2);await btn(s.dialogs[1],'Revisar datos de esta venta').onclick();assert.equal(s.dialogs.length,3);return {...s,review:s.dialogs[2]};}
test('C without identified customer never reads product catalog or requests tax metadata',async()=>{const s=await openSaleReview({});assert.deepEqual(s.reads,['ventas']);assert.equal(all(s.review).filter(n=>n.tag==='select').length,0);assert.ok(all(s.review).some(n=>/No se detectaron datos fiscales faltantes/.test(n.textContent)));assert.equal(writes(s).filter(c=>c.path==='settings').length,0);assert.equal(s.calls.filter(c=>c.path==='prepare').length,1);assert.ok(!s.calls.some(c=>c.path==='request'));});
test('C with identified customer requests only missing document type and fiscal condition',async()=>{const s=await openSaleReview({saleCustomer:'C1'});assert.deepEqual(s.reads,['ventas','clientes']);const fields=all(s.review).filter(n=>n.tag==='select');assert.equal(fields.length,2);fields[0].value='96';fields[1].value='5';await btn(s.review,'Guardar datos faltantes').onclick();const put=writes(s).filter(c=>c.path==='settings');assert.equal(put.length,1);assert.deepEqual(put[0].body,{version:9,data:{receivers:{C1:{source_document:'12345678',document_type:96,tax_condition:5}},products:{OTHER:5},branding:{logo_base64:'EXISTING'}}});assert.ok(!s.calls.some(c=>c.path==='request'));});
test('A/B review only the missing product of the actual sale; no logo UI or automatic retry',async()=>{const s=await openSaleReview({issuerCondition:'RI'});assert.deepEqual(s.reads,['ventas','vicora_arca_solicitudes_comercio','ventas_detalle','productos']);const fields=all(s.review).filter(n=>n.tag==='select');assert.equal(fields.length,1);assert.ok(!all(s.review).some(n=>n.type==='file'||/Guardar logo|Quitar logo/.test(n.textContent)));fields[0].value='4';await btn(s.review,'Guardar datos faltantes').onclick();const put=writes(s).filter(c=>c.path==='settings');assert.equal(put.length,1);assert.deepEqual(put[0].body.data.products,{OTHER:5,P1:4});assert.equal(s.calls.filter(c=>c.path==='prepare').length,1);assert.ok(!s.calls.some(c=>c.path==='request'));});

test('RI with confirmed 21% does not require individual product VAT',async()=>{const s=await openSaleReview({issuerCondition:'RI',defaultVat:5});assert.equal(all(s.review).filter(n=>n.tag==='select').length,0);assert.ok(!s.calls.some(c=>c.path==='request'));});
test('registered customer condition is reused instead of asking again',async()=>{const s=await openSaleReview({saleCustomer:'C1',customerCondition:5});assert.equal(all(s.review).filter(n=>n.tag==='select').length,0);assert.ok(!s.calls.some(c=>c.path==='request'));});

test('commercial name is explicit, scoped, preserves fiscal metadata and never issues',async()=>{const s=await setup();const link=find(s.main,n=>n['aria-label']==='Abrir Nombre comercial');await link.onclick();for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));const d=s.dialogs[1];assert.ok(d);assert.equal(writes(s).length,0);field(d,'commercialName').value='VITALIA';await btn(d,'Guardar nombre comercial').onclick();const w=writes(s);assert.equal(w.length,1);assert.equal(w[0].path,'settings');assert.deepEqual(w[0].body,{version:9,data:{receivers:{},products:{OTHER:5},branding:{logo_base64:'EXISTING',commercial_name:'VITALIA'}}});assert.ok(!s.calls.some(c=>['request','prepare'].includes(c.path)));});
