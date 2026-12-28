/* Offline Chromium mobile regression: no Supabase, no real transactions. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {spawn,spawnSync} = require('node:child_process');
const root = path.resolve(__dirname,'../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'vicora-comandas-ui-'));
const chrome = process.env.CHROME_BIN || ['google-chrome','google-chrome-stable','chromium'].find(c=>spawnSync(c,['--version'],{stdio:'ignore'}).status===0);
assert(chrome,'Chromium/Chrome is required');
const index = fs.readFileSync(path.join(root,'index.html'),'utf8');
const head = index.slice(0,index.indexOf('</head>'));
const styles = [...head.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m=>'<style>'+m[1]+'</style>').join('\n');
const app = fs.readFileSync(path.join(root,'comandas.js'),'utf8');
const fixture = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}</head><body>
<div id="sistema" style="display:block"><main class="main"><div id="contenidoPrincipal"></div></main></div>
<button id="vicoraComandasMenu" hidden></button><button id="vicoraComandasConfig" hidden></button>
<script>
const perfil={id_negocio:'TEST',auth_user_id:'test-user',rol:'ADMINISTRADOR'},negocio={nombre:'Prueba'};
const calls=[],notifications=[];
window.calls=calls;window.notifications=notifications;
window.notificarVicora=(...args)=>notifications.push(args);
window.seleccionar=()=>{};
window.vicoraBloquearEdicion=()=>false;
window.venAdvertirCaja=async()=>true;
window.preAbrirVentaVinculada=async(id)=>{window.saleOpened=id;};
const readyOrder={id_comanda:'ready',numero:8,tipo:'MESA',referencia:'8',estado:'LISTO',revision:1,total:1000,creado:'2026-12-28T12:00:00Z',lineas:[{id_linea:'old',id_producto:'p1',nombre:'Producto de prueba',cantidad:10,precio:100,estado:'LISTO',nota:'Sin cebolla'}]};
const orders=[readyOrder,...Array.from({length:7},(_,i)=>({...readyOrder,id_comanda:'mesa-'+i,numero:i+10,referencia:String(i+10),lineas:Array.from({length:5},(_,j)=>({...readyOrder.lineas[0],id_linea:'item-'+i+'-'+j,id_producto:'p-other'}))}))];
window.mockStock=32;const product=()=>({id_producto:'p1',nombre:'Producto de prueba con nombre largo',precio_venta:100,stock:window.mockStock});
window.manyProducts=false;
const products=()=>[product(),...Array.from({length:7},(_,i)=>({id_producto:'p-list-'+i,nombre:i===2?'Producto de prueba con nombre muy largo que se tiene que acomodar en varias líneas sin pisar el stock disponible de este u otro producto':'Producto '+(i+2),precio_venta:3500+i*100,stock:i+19}))];
let failedOnce=false;
const fake={
 from(table){const q={};for(const key of ['select','eq','in','order','ilike','limit'])q[key]=()=>q;
 q.maybeSingle=async()=>({data:table==='productos'?product():{habilitado:true},error:null});
 q.range=async()=>({data:orders,error:null});
 q.then=(resolve,reject)=>Promise.resolve({data:table==='productos'?(window.manyProducts?products():[product()]):[],error:null}).then(resolve,reject);
 return q;},
 channel(){const c={on(){return c;},subscribe(cb){setTimeout(()=>cb('SUBSCRIBED'),0);return c;}};return c;},
 removeChannel:async()=>{},
 rpc:async(name,req)=>{calls.push({name,req});if(req.p_accion==='COBRAR'&&!failedOnce){failedOnce=true;return {data:null,error:{code:'P0001',message:'Stock insuficiente para p1. Disponible: 3.000'}};}return {data:{ok:true,id_venta:req.p_accion==='COBRAR'?'VENTA-SIMULADA':null},error:null};}
};
</script><script>${app}</script>
<script>window.ready=vicoraComandasInstalar({db:fake,role:'ADMINISTRADOR',business:'TEST',user:'test-user'}).then(()=>vicoraMostrarComandas(document.getElementById('vicoraComandasMenu')));</script></body></html>`;
const file = path.join(tmp,'fixture.html'); fs.writeFileSync(file,fixture);
const proc = spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+tmp+'/profile','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,description,timeout=15000){const end=Date.now()+timeout;while(Date.now()<end){const value=await fn();if(value)return value;await sleep(60);}throw Error('Timeout: '+description);}
let ws,seq=0,pending=new Map();
async function attach(){
 const active=path.join(tmp,'profile','DevToolsActivePort');
 const port=await until(()=>fs.existsSync(active)&&fs.readFileSync(active,'utf8').split('\n')[0],'Chrome CDP port');
 const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 ws=new WebSocket(tabs.find(x=>x.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
 ws.onmessage=ev=>{const msg=JSON.parse(ev.data);if(msg.id&&pending.has(msg.id)){const {resolve,reject}=pending.get(msg.id);pending.delete(msg.id);if(msg.error)reject(Error(msg.error.message));else resolve(msg.result);}};
}
function send(method,params={}){return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});}
async function evalPage(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
async function size(width,height,mobile=true){await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile,screenWidth:width,screenHeight:height});await send('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:1});}
async function layout(){
 return evalPage(`(()=>{const d=document.querySelector('dialog[open]'),b=d.querySelector('[type=submit]'),s=d.querySelector('.co-scroll'),h=d.querySelector('.co-head'),rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};let r=b.getBoundingClientRect();const at=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {dialog:rect(d),button:rect(b),head:rect(h),scroll:rect(s),scrollHeight:s.scrollHeight,clientHeight:s.clientHeight,scrollTop:s.scrollTop,hit:at===b||b.contains(at),vw:visualViewport.width,vh:visualViewport.height,top:visualViewport.offsetTop}})()`);
}
function assertVisible(m,label){
 assert(m.dialog.top>=m.top-1,label+' dialog top clipped '+JSON.stringify(m));
 assert(m.dialog.bottom<=m.top+m.vh+1,label+' dialog bottom clipped '+JSON.stringify(m));
 assert(m.dialog.left>=-1&&m.dialog.right<=m.vw+1,label+' dialog width clipped '+JSON.stringify(m));
 assert(m.button.top>=m.head.bottom&&m.button.bottom<=m.top+m.vh+1,label+' submit clipped '+JSON.stringify(m));
 assert(m.button.height>=42&&m.hit,label+' submit not reachable '+JSON.stringify(m));
}
async function tap(rect){
 const p={x:Math.floor(rect.x+rect.width/2),y:Math.floor(rect.y+rect.height/2)};
 await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
 await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
async function addLines(count){
 await evalPage(`(async()=>{const d=document.querySelector('dialog[open]'),f=d.querySelector('form');f.elements.referencia.value='1';const pause=ms=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<${count};i++){f.elements.buscar.value='Producto';f.elements.buscar.dispatchEvent(new Event('input',{bubbles:true}));for(let tries=0;tries<40&&!f.querySelector('[data-match]');tries++)await pause(25);const match=f.querySelector('[data-match]');if(!match)throw Error('Missing product search result');match.click();f.elements.nota.value='Nota de cocina '+i;const previous=f.querySelectorAll('.co-list li').length;f.querySelector('#coSumar').click();for(let tries=0;tries<40&&f.querySelectorAll('.co-list li').length===previous;tries++)await pause(25);if(f.querySelectorAll('.co-list li').length!==previous+1)throw Error('Stock check did not add product');}return f.querySelectorAll('.co-list li').length;})()`);
}
async function selectProduct(){
 await evalPage("(()=>{const f=document.querySelector('dialog[open] form');f.elements.buscar.value='Producto';f.elements.buscar.dispatchEvent(new Event('input',{bubbles:true}));})()");
 await until(()=>evalPage("!!document.querySelector('dialog[open] [data-match]')"),'product result');
 await evalPage("document.querySelector('dialog[open] [data-match]').click()");
}
async function assertManyResults(label){
 await evalPage("window.manyProducts=true;(()=>{const f=document.querySelector('dialog[open] form');f.elements.buscar.value='Producto';f.elements.buscar.dispatchEvent(new Event('input',{bubbles:true}));})()");
 await until(()=>evalPage("document.querySelectorAll('dialog[open] [data-match]').length===8"),label+' many products');
 const m=await evalPage(`(()=>{const list=document.querySelector('dialog[open] .co-results'),rs=[...list.querySelectorAll('[data-match]')],bounds=rs.map(button=>{const r=button.getBoundingClientRect(),main=button.querySelector('.co-result-main').getBoundingClientRect(),stock=button.querySelector('.co-result-stock').getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,mainTop:main.top,mainBottom:main.bottom,mainRight:main.right,stockTop:stock.top,stockBottom:stock.bottom,stockRight:stock.right};});return {bounds,clientHeight:list.clientHeight,scrollHeight:list.scrollHeight,clientWidth:list.clientWidth,scrollWidth:list.scrollWidth};})()`);
 assert(m.scrollHeight>m.clientHeight,label+' result list must scroll');
 assert(m.scrollWidth<=m.clientWidth+1,label+' horizontal overflow');
 m.bounds.forEach((b,i)=>{
  assert(b.mainTop>=b.top&&b.mainBottom<=b.stockTop+1&&b.stockBottom<=b.bottom-2,label+' text must stay inside product '+i);
  assert(b.mainRight<=b.right+1&&b.stockRight<=b.right+1,label+' wrapped text must fit product '+i);
  if(i)assert(b.top>=m.bounds[i-1].bottom+3,label+' products must not overlap');
 });
 await evalPage("(()=>{const list=document.querySelector('dialog[open] .co-results');list.scrollTop=list.scrollHeight;})()");
 assert(await evalPage("(()=>{const list=document.querySelector('dialog[open] .co-results'),last=list.lastElementChild.getBoundingClientRect(),r=list.getBoundingClientRect();return list.scrollTop>0&&last.bottom<=r.bottom+1;})()"),label+' final product reachable');
 await evalPage("document.querySelectorAll('dialog[open] [data-match]')[7].click();window.manyProducts=false;");
 assert(await evalPage("document.querySelector('#coSeleccionado').textContent.includes('Producto 8')"),label+' last result selectable');
}
async function quantity(n){await evalPage("(()=>{const input=document.querySelector('dialog[open] [name=cantidad]');input.value="+n+";input.dispatchEvent(new Event('input',{bubbles:true}));})()");}
(async()=>{
 await attach();await send('Page.enable');await size(360,620);
 await send('Page.navigate',{url:pathToFileURL(file).href});
 await until(()=>evalPage("!!document.querySelector('[data-co=crear]')&&!document.querySelector('[data-co=crear]').disabled"),'module ready');
 assert.equal(await evalPage("document.querySelectorAll('.co-card.co-compact').length"),8);
 assert.equal(await evalPage("document.querySelectorAll('.co-card-detail:not([hidden])').length"),0);
 assert(await evalPage("Array.from(document.querySelectorAll('.co-card')).every(x=>x.getBoundingClientRect().height<125)"),'collapsed mesas must fit within compact cards');
 await evalPage("document.querySelector('[data-co=detalle][data-id=ready]').click()");
 assert.equal(await evalPage("document.getElementById('coDetalle-ready').hidden"),false);
 assert.equal(await evalPage("document.querySelectorAll('.co-card-detail:not([hidden])').length"),1);
 await evalPage("document.querySelector('[data-co=actualizar]').click()");
 await sleep(350);
 assert.equal(await evalPage("document.getElementById('coDetalle-ready').hidden"),false,'expanded card persists on refresh');
 assert.equal(await evalPage("getComputedStyle(document.querySelector('[data-co=agregar][data-id=ready]')).backgroundColor"),'rgb(220, 252, 231)');
 await evalPage("document.querySelector('[data-co=agregar][data-id=ready]').click()");
 await selectProduct();await quantity(23);
 assert(await evalPage("document.querySelector('#coSumar').disabled&&document.querySelector('#coStockDisponible').textContent.includes('Disponible para agregar: 22')"));
 await evalPage("document.querySelector('dialog[open] [data-close]').click()");
 await until(()=>evalPage("!document.querySelector('dialog[open]')"),'existing order dialog closed');
 await evalPage("document.querySelector('[data-co=detalle][data-id=ready]').click()");
 assert.equal(await evalPage("document.getElementById('coDetalle-ready').hidden"),true);
 await evalPage("document.querySelector('[data-co=crear]').click()");
 await assertManyResults('360px mobile');
 await selectProduct();await quantity(80);
 assert(await evalPage("document.querySelector('#coSumar').disabled&&document.querySelector('#coStockDisponible').textContent.includes('Stock insuficiente')&&document.querySelector('#coStockDisponible').textContent.includes('Solicitado: 80')"));
 assert.equal(await evalPage("document.querySelectorAll('.co-list li').length"),0);
 assert.equal(await evalPage("window.calls.length"),0);
 // Producto válido al buscar, pero el stock cambia antes de agregar.
 await quantity(15);await evalPage("window.mockStock=20;document.querySelector('#coSumar').click()");
 await until(()=>evalPage("document.querySelector('#coStockDisponible').textContent.includes('Disponible para agregar: 10')&&document.querySelector('#coSumar').disabled"),'fresh stock recheck');
 assert.equal(await evalPage("document.querySelectorAll('.co-list li').length"),0);
 await evalPage("window.mockStock=32");
 await quantity(1);await addLines(12);
 await selectProduct();await quantity(11);
 assert(await evalPage("document.querySelector('#coSumar').disabled&&document.querySelector('#coStockDisponible').textContent.includes('Disponible para agregar: 10')"),'draft quantity counted');
 await evalPage("(()=>{const f=document.querySelector('dialog[open] form');f.elements.buscar.value='';f.elements.buscar.dispatchEvent(new Event('input',{bubbles:true}));f.elements.cantidad.value='1';f.elements.cantidad.dispatchEvent(new Event('input',{bubbles:true}));})()");

 assert.equal(await evalPage("document.querySelectorAll('.co-list li').length"),12);
 let m=await layout();assertVisible(m,'360x620');assert(m.scrollHeight>m.clientHeight,'long list must scroll');
 const footerBottom=m.button.bottom;
 await evalPage("document.querySelector('.co-scroll').scrollTop=document.querySelector('.co-scroll').scrollHeight");
 m=await layout();assert(m.scrollTop>0,'inner scrolling did not move');assert(Math.abs(m.button.bottom-footerBottom)<=1,'footer moved with the list');assertVisible(m,'scrolled list');
 await size(360,390);await sleep(120);m=await layout();assertVisible(m,'keyboard-sized viewport');
 await size(390,720);await sleep(120);m=await layout();assertVisible(m,'390x720');await tap(m.button);
 await until(()=>evalPage("window.calls.length===1"),'touch submits order');
 let call=await evalPage("window.calls[0]");assert.equal(call.req.p_accion,'CREAR');assert.equal(call.req.p_datos.lineas.length,12);
 await until(()=>evalPage("!document.querySelector('dialog[open]')"),'order dialog closed');
 await evalPage("document.querySelector('[data-co=detalle][data-id=ready]').click()");
 assert.equal(await evalPage("document.getElementById('coDetalle-ready').hidden"),false);
 await evalPage("document.querySelector('[data-co=cobrar][data-id=ready]').click()");
 m=await layout();assertVisible(m,'charge mobile');
 await size(360,390);await sleep(120);m=await layout();assertVisible(m,'charge small viewport');
 await tap(m.button);
 await until(()=>evalPage("window.calls.length===2&&document.querySelector('dialog[open] .co-feedback:not([hidden])')?.textContent.includes('Stock insuficiente')&&!document.querySelector('dialog[open] [type=submit]').disabled"),'visible stock error');
 const error=await evalPage("document.querySelector('dialog[open] .co-feedback').textContent");
 assert(error.includes('Producto de prueba')&&error.includes('Solicitado: 10')&&error.includes('Disponible: 3')&&error.includes('No se registró la venta'));
 assert.equal(await evalPage("Boolean(window.saleOpened)"),false);
 m=await layout();assertVisible(m,'stock error small viewport');
 await tap(m.button);
 await until(()=>evalPage("window.calls.length===3&&window.saleOpened==='VENTA-SIMULADA'"),'touch submits next mock payment');
 call=await evalPage("window.calls[2]");assert.equal(call.req.p_accion,'COBRAR');
 await until(()=>evalPage("!document.querySelector('dialog[open]')"),'payment dialog closed');
 await size(390,720);await sleep(120);
 await evalPage("document.querySelector('[data-co=cancelar][data-id=ready]').click()");
 m=await layout();assertVisible(m,'VICORA cancellation dialog');assert(m.dialog.height<400,'confirmation should be compact');
 assert(await evalPage("document.querySelector('dialog[open]').classList.contains('co-confirm')"));
 await evalPage("document.querySelector('dialog[open] [data-back]').click()");
 await until(()=>evalPage("!document.querySelector('dialog[open]')"),'cancel dismissed');
 assert.equal(await evalPage("window.calls.length"),3);
 await evalPage("document.querySelector('[data-co=cancelar][data-id=ready]').click()");
 m=await layout();assertVisible(m,'cancel confirm mobile');await tap(m.button);
 await until(()=>evalPage("window.calls.length===4"),'cancel RPC');
 assert.equal(await evalPage("window.calls[3].req.p_accion"),'CANCELAR');
 await until(()=>evalPage("!document.querySelector('dialog[open]')"),'cancel dialog closed');
 await size(1200,800,false);await sleep(120);await evalPage("document.querySelector('[data-co=crear]').click()");
 await assertManyResults('1200px desktop');
 await addLines(5);m=await layout();assertVisible(m,'desktop');assert(Math.abs((m.vw-m.dialog.width)/2-m.dialog.left)<3,'desktop dialog not centered');
 console.log('Comandas UI OK: 8 search results, wrapped text and no overlap at mobile/desktop, green add buttons, 80 blocked before adding, existing/open/draft units deducted from availability, fresh stock recheck, compact cards, mobile scrolling and fixed send/pay, final stock error, branded cancel and desktop.');
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>{try{ws?.close();proc.kill();}catch{}});
