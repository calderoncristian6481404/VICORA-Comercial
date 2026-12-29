/* VICORA Comercial · Comandas (módulo optativo, misma sesión y catálogo). */
(() => {
'use strict';
const $id = id => document.getElementById(id);
const rootId = 'coModulo';
const activos = ['PENDIENTE','PREPARANDO','LISTO'];
const estados = {PENDIENTE:'Pendiente',PREPARANDO:'Preparando',LISTO:'Listo',COBRADA:'Cobrada',CANCELADA:'Cancelada'};
const tipos = {MESA:'Mesa',RETIRO:'Retiro',DELIVERY:'Delivery'};
const e = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dinero = x => Number(x).toLocaleString('es-AR',{style:'currency',currency:'ARS'});
const coTZ='America/Argentina/Buenos_Aires',historyPageSize=20;
const dayFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:coTZ,year:'numeric',month:'2-digit',day:'2-digit'});
function localDay(date=new Date()){const p=Object.fromEntries(dayFormatter.formatToParts(date).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;}
function dayRange(day){const start=new Date(day+'T00:00:00-03:00'),end=new Date(start.getTime()+86400000);return [start.toISOString(),end.toISOString()];}
const kitchenLine=l=>l.destino!=='DIRECTA';
const isCharge=action=>action==='COBRAR'||action==='COBRAR_DESCUENTO';
const btn = (label,action,id='',cl='') => `<button type="button" class="vi-client-btn ${cl}" data-co="${action}" data-id="${e(id)}">${e(label)}</button>`;
let ctx=null, view=null, cfg=false, disponible=false, busy=false, pendiente=null, configRoot=null;
let audio=null;
const notify = (title,msg,type='info') => notificarVicora(title,msg,type);
const same = c => ctx===c && typeof perfil!=='undefined' && perfil?.id_negocio===c.business && perfil?.auth_user_id===c.user;
const live = v => v && view===v && same(v.ctx) && v.root.isConnected;
const storageKey = () => ctx ? 'vicora:comandas:pendiente:'+ctx.user+':'+ctx.business : '';
function savePending(value){pendiente=value;try{if(value)sessionStorage.setItem(storageKey(),JSON.stringify(value));else sessionStorage.removeItem(storageKey());}catch(_){}}
function loadPending(){try{const p=JSON.parse(sessionStorage.getItem(storageKey())||'null');return p?.p_negocio===ctx.business && p?.p_token?p:null;}catch(_){return null;}}
function updateNav(){
 const order=$id('vicoraComandasMenu'),settings=$id('vicoraComandasConfig');
 if(order){order.hidden=!disponible||!cfg;order.style.display=order.hidden?'none':'';}
 if(settings){settings.hidden=!disponible||ctx?.role!=='ADMINISTRADOR';settings.style.display=settings.hidden?'none':'';}
}
async function install({db:client,role,business,user}){
 stop();ctx={client,role:String(role).toUpperCase(),business,user};const c=ctx;
 cfg=false;disponible=false;pendiente=loadPending();updateNav();
 try{
  const {data,error}=await client.from('vicora_comandas_config').select('habilitado').eq('id_negocio',business).maybeSingle();
  if(!same(c)||error)return; // Si la migración no existe, VICORA sigue funcionando.
  disponible=true;cfg=data?.habilitado===true;updateNav();
 }catch(_){}
}
function css(){
 if($id('coEstilos'))return;
 const el=document.createElement('style');el.id='coEstilos';
 el.textContent=`
 #coModulo,#coConfig{color:inherit}
 .co-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
 .co-top{justify-content:space-between;margin-bottom:16px}
 .co-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:14px;align-items:start}
 .co-grid.co-kitchen{grid-template-columns:1fr}
 .co-grid.co-kitchen.co-kitchen-board{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;align-items:start}
 .co-board-column{display:flex;flex-direction:column;gap:10px;min-width:0;padding:10px;border:1px solid #d8e2ed;border-radius:14px;background:#f0f4f9}
 .co-board-column[data-state="PENDIENTE"]{background:#fffbef;border-color:#f3dfac}
 .co-board-column[data-state="PREPARANDO"]{background:#f1f7ff;border-color:#c9dcfb}
 .co-board-column[data-state="LISTO"]{background:#f0faf4;border-color:#c7e7d3}
 .co-board-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 4px 7px}
 .co-board-head h3{margin:0;font-size:17px;font-weight:800;color:#172b43}
 .co-board-head .co-board-count{min-width:28px;text-align:center}
 .co-board-empty{margin:0;padding:16px 10px;text-align:center;color:#53667e;font-size:14px}
 .co-kitchen-board .co-card{min-width:0}
 .co-kitchen-board .co-card-toggle{gap:8px;padding:12px}
 .co-kitchen-board .co-card-detail{padding-inline:12px}
 .co-card,.co-panel{border:1px solid #d5e0ed;border-radius:14px;background:#fff;color:#172b43;padding:16px;box-shadow:0 3px 12px #172b4309}
 .co-card h3{margin:0;font-size:20px;overflow-wrap:anywhere}
 .co-card.co-compact{padding:0;overflow:hidden}
 .co-card-toggle{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px;width:100%;padding:13px 14px;text-align:left;border:0;background:#fff;color:#172b43;font:inherit;cursor:pointer}
 .co-card-toggle:focus-visible{outline:2px solid #2563eb;outline-offset:-3px;border-radius:14px}
 .co-card-toggle .co-summary-main{display:grid;gap:5px;min-width:0}
 .co-card-toggle .co-summary-title{font-size:18px;font-weight:800;overflow-wrap:anywhere}
 .co-card-toggle .co-summary-meta{font-size:12px;color:#53667e;overflow-wrap:anywhere}
 .co-card-toggle .co-summary-side{display:grid;justify-items:end;gap:6px}
 .co-card-toggle .co-expand-action{font-size:12px;font-weight:700;color:#1d4ed8;white-space:nowrap}
 .co-card-toggle .co-chevron{display:inline-block;font-size:16px;line-height:1;margin-left:3px}
 .co-card-toggle[aria-expanded="true"] .co-chevron{transform:rotate(180deg)}
 .co-card-detail{border-top:1px solid #e2e9f0;padding:0 14px 14px}
 .co-card-detail[hidden]{display:none!important}
 .co-card-detail .co-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px}
 .co-card-detail .co-actions button{padding:10px 9px;white-space:normal}
 .co-card-detail .co-total{font-size:18px;font-weight:800;margin:8px 0}
 .co-card-detail .co-line strong{font-size:16px}
 .co-kitchen .co-card-detail .co-line strong{font-size:20px}
 #contenidoPrincipal #coModulo button.co-add-button{background:#dcfce7!important;color:#166534!important;border:1px solid #86efac!important}
 #contenidoPrincipal #coModulo button.co-add-button:hover:not(:disabled){background:#bbf7d0!important}
 #contenidoPrincipal #coModulo button.co-add-button:disabled{opacity:.58!important}
 .co-destination-buttons{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 .co-destination-buttons button{min-height:44px;white-space:normal;padding:10px 8px}
 .co-line-destination{display:block;font-size:12px;font-weight:600;color:#53667e;margin-top:4px}
 .co-stock{margin:2px 0 6px;padding:8px 10px;border-radius:8px;background:#ecfdf5;color:#166534;font-size:14px;font-weight:700;line-height:1.35;overflow-wrap:anywhere}
 .co-stock[data-kind="error"]{background:#fff1f2;color:#991b1b;border:1px solid #fecdd3}
 .co-stock[hidden]{display:none!important}
 .co-card-detail .co-cancel-button,.co-danger{background:#b91c1c!important;color:#fff!important}
 .co-card-detail .co-cancel-button{background:#fff1f2!important;color:#991b1b!important;border:1px solid #fecdd3!important}
 .co-muted{color:#53667e;font-size:14px;margin:8px 0}
 .co-label{font-size:13px;font-weight:700;border-radius:999px;padding:5px 9px;background:#e5edf5;color:#244362}
 .co-PENDIENTE{background:#fff0cc;color:#875707}.co-PREPARANDO{background:#dceaff;color:#1d4c9e}.co-LISTO{background:#daf5e5;color:#136b3b}
 .co-card ul,.co-list{list-style:none;padding:0;margin:12px 0}
 .co-line{border-top:1px solid #e2e9f0;padding:10px 0;overflow-wrap:anywhere}
 .co-line strong{font-size:17px}.co-note{display:block;font-size:15px;color:#79530b;margin-top:5px}
 .co-kitchen .co-line strong{font-size:22px}.co-kitchen .co-card h3{font-size:24px}
 .co-status{padding:9px 0;font-size:14px}
 .co-warn{background:#fff2d6;color:#6b4500;border-radius:9px;padding:12px;margin:10px 0}
 /* Reset explícito: el CSS general de VICORA quita el margin:auto del diálogo nativo. */
 .co-dialog{position:fixed;inset:0;margin:auto;box-sizing:border-box;width:min(620px,calc(100% - 24px));max-width:none;max-height:calc(100vh - 24px);max-height:calc(var(--co-viewport-height,100dvh) - 24px);overflow:hidden;border:1px solid #d5e0ed;border-radius:18px;padding:16px;color:#172b43;background:#fff}
 .co-dialog[open]{display:flex;flex-direction:column;min-height:0}
 .co-dialog::backdrop{background:#15253a99}
 .co-dialog .co-head{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
 .co-dialog .co-head h2{font-size:20px;min-width:0;overflow-wrap:anywhere}
 .co-dialog .co-head button{flex:0 0 auto}
 .co-dialog form{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;overflow:hidden}
 .co-dialog .co-scroll{display:grid;grid-auto-rows:max-content;gap:12px;flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:2px 2px 10px;scroll-padding-block:12px}
 .co-dialog .co-footer{flex:0 0 auto;display:grid;gap:8px;background:#fff;border-top:1px solid #e2e9f0;padding-top:10px;padding-bottom:env(safe-area-inset-bottom,0px)}
 .co-dialog .co-footer p{font-weight:700;overflow-wrap:anywhere}
 .co-dialog .co-footer button{width:100%;min-height:44px}
 .co-dialog .co-feedback{flex:0 0 auto;border-radius:9px;background:#eff6ff;color:#1e40af;padding:10px 12px;margin-bottom:8px;font-size:14px;line-height:1.35;overflow-wrap:anywhere}
 .co-dialog .co-feedback[hidden]{display:none!important}
 .co-dialog .co-feedback[data-kind="error"]{background:#fff1f2;color:#991b1b;border:1px solid #fecdd3;font-weight:600}
 .co-dialog .co-feedback[data-kind="warning"]{background:#fff7ed;color:#9a3412;border:1px solid #fed7aa}
 .co-dialog.co-confirm{width:min(440px,calc(100% - 24px));height:auto}
 .co-dialog.co-confirm .co-scroll{padding:6px 2px 12px;line-height:1.5}
 .co-dialog.co-confirm .co-footer{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
 .co-dialog.co-confirm .co-footer button{padding:10px 8px;white-space:normal}
 .co-dialog.co-confirm .co-confirm-detail{color:#52647c;font-size:14px}
 .co-dialog .co-list .co-line>span{flex:1 1 0;min-width:0}
 .co-dialog .co-list .co-line>button{flex:0 0 auto;min-width:0}
 .co-dialog label{display:grid;gap:6px;font-weight:600;font-size:14px}
 .co-dialog input,.co-dialog select{font:inherit;min-width:0;width:100%;box-sizing:border-box;padding:10px;border:1px solid #b6c5d6;border-radius:8px;color:#172b43;background:#fff}
 .co-dialog .co-row>*{flex:1;min-width:100px}
 .co-dialog .co-results{max-height:200px;min-width:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-direction:column;align-items:stretch;gap:6px;scroll-padding:4px}
 .co-dialog .co-results .co-result{display:flex;flex:0 0 auto;flex-direction:column;align-items:flex-start;gap:4px;box-sizing:border-box;width:100%;height:auto;min-height:44px;max-height:none;min-width:0;text-align:left;white-space:normal;overflow-wrap:anywhere;background:#f3f6fb;border:1px solid #d8e2ed;border-radius:8px;padding:10px;font:inherit;line-height:1.35;color:#172b43;cursor:pointer}
 .co-dialog .co-result-main{display:block;max-width:100%;line-height:1.35}
 .co-dialog .co-result-stock{display:block;max-width:100%;font-size:13px;line-height:1.35;color:#47617b;font-weight:600}
 .co-history-tools{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;width:100%}
 .co-history-tools label{display:grid;gap:5px;color:#334155;font-size:14px;font-weight:600;flex:1;min-width:150px}
 #coHistoryDate{font:inherit;box-sizing:border-box;min-width:0;width:100%;min-height:42px;border:1px solid #b6c5d6;border-radius:8px;padding:8px 10px;color:#172b43;background:#fff}
 .co-history-pages{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:12px}
 .co-history-pages span{font-weight:600;font-size:14px;color:#53667e}
 .co-discount-summary{display:grid;gap:5px;border:1px solid #d8e2ed;background:#f3f6fb;border-radius:10px;padding:10px;font-size:14px}
 .co-discount-summary>div{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
 .co-discount-summary .co-final-price{font-size:17px;font-weight:800;color:#172b43}
 .co-discount-error{color:#991b1b;font-weight:600;font-size:13px}
 .co-discount-error[hidden]{display:none!important}
 #coConfig .co-confirm button.co-danger{background:#b91c1c!important;color:#fff!important;border-color:#b91c1c!important}
 .co-actions{margin-top:12px}.co-card button,.co-dialog button,#coModulo button,#coConfig button{min-height:42px}
 #coModulo button:disabled,#coConfig button:disabled,.co-dialog button:disabled{opacity:.5;cursor:not-allowed}
 @media(max-width:640px){
  #coModulo{padding-bottom:84px}
  .co-grid{grid-template-columns:1fr;gap:9px}.co-card{padding:13px}.co-card.co-compact{padding:0}.co-row .vi-client-btn{flex:1}
  .co-card-toggle{padding:12px;gap:8px}.co-card-toggle .co-summary-title{font-size:17px}.co-card-toggle .co-summary-meta{font-size:12px}
  .co-card-detail{padding:0 12px 12px}.co-card-detail .co-actions{grid-template-columns:repeat(2,minmax(0,1fr))}.co-card-detail .co-actions [data-co="cobrar"]{grid-column:1/-1;grid-row:1}
  .co-dialog{inset:auto;top:calc(var(--co-viewport-top,0px) + 8px);left:50%;transform:translateX(-50%);margin:0;width:calc(100% - 16px);height:calc(100vh - 16px);height:calc(var(--co-viewport-height,100dvh) - 16px);max-height:calc(100vh - 16px);max-height:calc(var(--co-viewport-height,100dvh) - 16px);padding:12px}
  .co-dialog.co-confirm{height:auto;top:calc(var(--co-viewport-top,0px) + var(--co-viewport-height,100dvh)/2);transform:translate(-50%,-50%);max-height:calc(var(--co-viewport-height,100dvh) - 16px)}
  .co-dialog .co-head h2{font-size:18px}
  .co-dialog input,.co-dialog select{font-size:16px}
  .co-dialog .co-list .co-line>button{flex:0 0 auto}
  .co-dialog .co-scroll{touch-action:pan-y pinch-zoom}
 }
 @media(max-height:420px){.co-dialog{padding:8px}.co-dialog .co-head{margin-bottom:5px}.co-dialog .co-footer{padding-top:5px;gap:4px}}
 `;
 document.head.append(el);
}
function pendingBox(){return pendiente?`<div class="co-warn">Hay una operación sin confirmación de respuesta. Verificá su resultado antes de registrar otra. ${btn('Verificar operación','reintentar')}</div>`:'';}
function locked(){return busy||!!pendiente;}
function refreshLocks(){
 for(const id of [rootId,'coConfig']){const r=$id(id);if(!r)continue;
  r.querySelectorAll('[data-co]').forEach(b=>{if(['crear','agregar','preparar','listo','cancelar','cobrar','configurar'].includes(b.dataset.co))b.disabled=locked();if(b.dataset.co==='reintentar')b.disabled=busy;});
 }
}
function showConfig(button){
 if(!disponible||ctx?.role!=='ADMINISTRADOR')return;
 stop();css();seleccionar(button);
 const container=$id('contenidoPrincipal');
 container.innerHTML='<section id="coConfig"><div id="coConfigBody"></div><div id="coConfigDialogs"></div></section>';configRoot=$id('coConfig');renderConfig();
}
function renderConfig(){
 if(!configRoot?.isConnected)return;
 $id('coConfigBody').innerHTML=`<h1 class="page-title">Módulos del comercio</h1><p class="page-subtitle">Activá solo las funciones que necesitás.</p>
 ${pendingBox()}<div class="co-panel"><div class="co-row co-top"><div><h2>Comandas y cocina</h2><p class="co-muted">Pedidos de mesas, retiro y delivery. Pantalla para cocina con los mismos usuarios.</p></div><span class="co-label">${cfg?'Activado':'Desactivado'}</span></div>${btn(cfg?'Desactivar módulo':'Activar módulo','configurar')}</div>`;
 configRoot.onclick=ev=>{const b=ev.target.closest('[data-co]');if(!b)return;
  if(b.dataset.co==='reintentar')return retry();
  if(b.dataset.co==='configurar'&&!locked())confirmConfig();};

 refreshLocks();
}
function confirmConfig(){
 if(!configRoot?.isConnected||!same(ctx)||ctx.role!=='ADMINISTRADOR'||locked())return;
 const next=!cfg,c=ctx,d=modal(null,next?'Activar Comandas':'Desactivar Comandas');if(!d)return;
 d.classList.add('co-confirm');const f=d.querySelector('form');
 f.innerHTML=`<div class="co-scroll"><p>${next?'Se habilitarán los pedidos y la pantalla de cocina para este comercio.':'El módulo se ocultará del menú. Cerrá o cancelá las comandas abiertas antes de desactivarlo.'}</p><p class="co-confirm-detail">No se borrarán pedidos, ventas ni el historial.</p></div><div class="co-footer"><button type="button" class="vi-client-btn alt" data-back>Volver</button><button type="submit" class="vi-client-btn ${next?'':'co-danger'}">${next?'Sí, activar':'Sí, desactivar'}</button></div>`;
 f.querySelector('[data-back]').onclick=()=>d.close();
 f.onsubmit=ev=>{ev.preventDefault();if(same(c)&&configRoot?.isConnected&&!locked()&&cfg!==next)operate('CONFIGURAR',null,{habilitado:next},d);};
}
function stop(){
 const v=view;view=null;
 if(!v)return;
 clearInterval(v.timer);clearTimeout(v.debounce);v.observer?.disconnect();v.boardObserver?.disconnect();if(v.boardResize)window.removeEventListener('resize',v.boardResize);v.modalCleanup?.();
 document.removeEventListener('visibilitychange',v.visibility);
 if(audio&&audio.state==='running')audio.suspend().catch(()=>{});
 if(v.channel)Promise.resolve(v.ctx.client.removeChannel(v.channel)).catch(()=>{});
}
function show(button){
 if(!cfg||!disponible||!same(ctx))return;
 stop();css();seleccionar(button);
 const container=$id('contenidoPrincipal');
 container.innerHTML=`<section id="${rootId}"><div class="module-header"><div><h1 class="page-title">Comandas</h1><p class="page-subtitle">Pedidos y cocina · ${e(negocio.nombre)}</p></div></div>
 <div class="co-row co-top" id="coTabs">${btn('Pedidos','pedidos')}${btn('Cocina','cocina','','alt')}${btn('Historial','historial','','alt')}${btn('Actualizar','actualizar','','alt')}</div>
 <div id="coPending"></div><div id="coTools" class="co-row co-top"></div><div id="coStatus" class="co-status" role="status" aria-live="polite">Cargando comandas…</div><div id="coCards"></div><div id="coHistoryPages"></div><div id="coDialogs"></div></section>`;
 const v={ctx,root:$id(rootId),tab:'pedidos',rows:[],expanded:new Set(),known:null,healthy:false,loading:false,queued:false,sound:false,lastSuccess:0,error:'',historyDate:localDay(),historyPage:0,historyHasNext:false};
 view=v;
 // Se basa en el ancho real del módulo, también si el menú lateral está abierto.
 v.boardWide=v.root.clientWidth>=900;
 v.boardResize=()=>{if(!live(v))return;const wide=v.root.clientWidth>=900;if(v.boardWide===wide)return;v.boardWide=wide;if(v.tab==='cocina')render(v);};
 if(typeof ResizeObserver==='function'){v.boardObserver=new ResizeObserver(v.boardResize);v.boardObserver.observe(v.root);}
 else window.addEventListener('resize',v.boardResize);
 v.root.onclick=ev=>click(v,ev);v.root.onchange=ev=>{if(ev.target.id==='coHistoryDate'&&v.tab==='historial'&&/^\d{4}-\d{2}-\d{2}$/.test(ev.target.value)&&ev.target.value<=localDay())changeHistory(v,ev.target.value,0);};
 v.observer=new MutationObserver(()=>{if(!v.root.isConnected)stop();});
 v.observer.observe(container,{childList:true});
 v.visibility=()=>{if(live(v)&&!document.hidden)refresh(v);};document.addEventListener('visibilitychange',v.visibility);
 try{
  v.channel=ctx.client.channel('vicora-comandas-'+crypto.randomUUID()).on('postgres_changes',
   {event:'*',schema:'public',table:'vicora_comandas',filter:'id_negocio=eq.'+ctx.business},()=>schedule(v))
   .subscribe(status=>{if(!live(v))return;v.healthy=status==='SUBSCRIBED';if(v.healthy)schedule(v);setStatus(v);});
 }catch(_){v.healthy=false;}
 // Solo existe mientras el módulo está abierto. Realtime + reconciliación acotada.
 v.timer=setInterval(()=>{if(live(v)&&!document.hidden&&(!v.healthy||Date.now()-v.lastSuccess>20000))refresh(v);},8000);
 render(v);refresh(v);
}
function schedule(v){if(!live(v)||document.hidden)return;clearTimeout(v.debounce);v.debounce=setTimeout(()=>refresh(v),250);}
function setStatus(v){
 if(!live(v))return;const st=$id('coStatus');
 st.textContent=v.error?'No se pudo actualizar. No registres cambios con datos desactualizados: '+v.error:
  (v.loading&&!v.lastSuccess?'Cargando comandas…':(v.healthy?'Conexión en tiempo real':'Actualización periódica')+(v.lastSuccess?' · '+new Date(v.lastSuccess).toLocaleTimeString('es-AR'):''));
}
function beep(){
 if(!audio||audio.state!=='running')return;
 try{const osc=audio.createOscillator(),gain=audio.createGain(),t=audio.currentTime;osc.type='sine';osc.frequency.value=760;gain.gain.setValueAtTime(.08,t);gain.gain.exponentialRampToValueAtTime(.001,t+.22);osc.connect(gain);gain.connect(audio.destination);osc.start(t);osc.stop(t+.24);}catch(_){}
}
async function enableSound(v){
 try{if(!audio)audio=new (window.AudioContext||window.webkitAudioContext)();await audio.resume();if(!live(v))return;v.sound=audio.state==='running';if(v.sound)beep();render(v);}catch(_){notify('Sonido no disponible','Activá el sonido del navegador.','advertencia');}
}
async function refresh(v){
 if(!live(v)||document.hidden)return;
 if(v.loading){v.queued=true;return;}
 v.loading=true;const tab=v.tab,day=v.historyDate,page=v.historyPage;
 const current=()=>live(v)&&v.tab===tab&&(tab!=='historial'||(v.historyDate===day&&v.historyPage===page));setStatus(v);
 try{
  const fields='id_comanda,numero,tipo,referencia,estado,revision,lineas,total,creado,actualizado,id_venta';
  let query=v.ctx.client.from('vicora_comandas').select(fields+(tab==='historial'?',venta:ventas!vicora_comandas_id_negocio_id_venta_fkey(subtotal,descuento,total)':'')).eq('id_negocio',v.ctx.business);
  let rows=[];
  if(tab==='historial'){
   const [from,to]=dayRange(day),offset=page*historyPageSize;
   query=query.in('estado',['COBRADA','CANCELADA']).gte('actualizado',from).lt('actualizado',to).order('actualizado',{ascending:false}).order('id_comanda');
   const {data,error}=await query.range(offset,offset+historyPageSize);if(error)throw error;if(!current())return;
   rows=(data||[]).slice(0,historyPageSize);v.historyHasNext=(data||[]).length>historyPageSize;
  }else{
   query=query.in('estado',activos).order('creado',{ascending:true}).order('id_comanda');
   // Paginación completa de activas, sin el límite silencioso de PostgREST.
   let offset=0;
   while(true){const {data,error}=await query.range(offset,offset+199);if(error)throw error;if(!current())return;rows.push(...(data||[]));if(!data||data.length<200)break;offset+=200;}
  }
  if(!current())return;
  if(tab==='cocina'){
   const known=new Set(rows.flatMap(p=>p.lineas.filter(l=>kitchenLine(l)&&l.estado==='PENDIENTE').map(l=>l.id_linea)));
   if(v.known&&v.sound&&[...known].some(id=>!v.known.has(id)))beep();
   v.known=known;
  }
  v.rows=rows;v.lastSuccess=Date.now();v.error='';render(v);
 }catch(err){if(current()){v.error=err.message||'Revisá Internet';render(v);}}
 finally{v.loading=false;if(live(v)){setStatus(v);if(v.queued){v.queued=false;schedule(v);}}}
}
function render(v){
 if(!live(v))return;
 for(const b of $id('coTabs').querySelectorAll('button')){b.setAttribute('aria-pressed',String(b.dataset.co===v.tab));b.classList.toggle('alt',b.dataset.co!==v.tab);}
 $id('coPending').innerHTML=pendingBox();
 const tools=$id('coTools');
 if(v.tab==='historial'){
  if(!$id('coHistoryDate'))tools.innerHTML=`<div class="co-history-tools"><label>Fecha de cierre<input type="date" id="coHistoryDate" max="${e(localDay())}" value="${e(v.historyDate)}"></label>${btn('Hoy','hoy','','alt')}</div>`;
  const input=$id('coHistoryDate');if(input.value!==v.historyDate)input.value=v.historyDate;input.max=localDay();
 }else tools.innerHTML=v.tab==='pedidos'?btn('+ Nuevo pedido','crear'):btn(v.sound?'Silenciar aviso':'Activar aviso sonoro','sonido','','alt');
 const box=$id('coCards'),board=v.tab==='cocina'&&v.boardWide;box.className='co-grid'+(v.tab==='cocina'?' co-kitchen':'')+(board?' co-kitchen-board':'');
 const visibleRows=v.tab==='cocina'?v.rows.filter(p=>p.lineas.some(kitchenLine)):v.rows;
 const renderCard=p=>{
  const kitchen=v.tab==='cocina',open=activos.includes(p.estado),lines=Array.isArray(p.lineas)?p.lineas.filter(l=>!kitchen||kitchenLine(l)):[];
  const pending=lines.some(l=>l.estado==='PENDIENTE'),prep=lines.some(l=>l.estado==='PREPARANDO');
  const buttons=kitchen?((pending?btn('Iniciar preparación','preparar',p.id_comanda):'')+(prep?btn('Marcar preparados como listos','listo',p.id_comanda):'')):open?
   btn('+ Agregar productos','agregar',p.id_comanda,'co-add-button')+(p.estado==='LISTO'?btn('Cobrar y confirmar venta','cobrar',p.id_comanda):'')+btn('Cancelar pedido','cancelar',p.id_comanda,'co-cancel-button'):
   (p.id_venta?btn('Ver venta / comprobante','venta',p.id_comanda,'alt'):'');
  const expanded=v.expanded.has(v.tab+':'+p.id_comanda),detailId='coDetalle-'+p.id_comanda;
  const title=(tipos[p.tipo]||p.tipo)+' '+p.referencia;
  const historic=v.tab==='historial',hora=new Date(historic?p.actualizado:p.creado).toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:coTZ});
  const venta=p.estado==='COBRADA'&&p.venta?(Array.isArray(p.venta)?p.venta[0]:p.venta):null;
  const amount=venta&&venta.total!=null?venta.total:p.total,discount=Number(venta?.descuento||0);
  const amountCaption=historic&&p.estado==='COBRADA'&&!venta?' · Subtotal ':' · ';
  return `<article class="co-card co-compact"><button type="button" class="co-card-toggle" data-co="detalle" data-id="${e(p.id_comanda)}" aria-expanded="${expanded}" aria-controls="${e(detailId)}">
   <span class="co-summary-main"><span class="co-summary-title">${e(title)}</span><span class="co-summary-meta">#${e(p.numero)} · ${e(hora)} · ${lines.length} ${lines.length===1?'ítem':'ítems'}${kitchen?'':amountCaption+e(dinero(amount))}</span></span>
   <span class="co-summary-side"><span class="co-label co-${e(p.estado)}">${e(estados[p.estado]||p.estado)}</span><span class="co-expand-action"><span data-co-expand-text>${expanded?'Ocultar':'Ver pedido'}</span><span class="co-chevron" aria-hidden="true">⌄</span></span></span>
  </button><div class="co-card-detail" id="${e(detailId)}"${expanded?'':' hidden'}>
  <ul>${lines.map(l=>`<li class="co-line"><div class="co-row" style="justify-content:space-between"><strong>${e(l.cantidad)} × ${e(l.nombre)}</strong><span class="co-label co-${e(l.estado)}">${e(estados[l.estado]||l.estado)}</span></div>${!kitchen&&l.destino==='DIRECTA'?'<small class="co-line-destination">Entrega directa</small>':''}${l.nota?`<span class="co-note">${e(l.nota)}</span>`:''}${kitchen?'':`<small>${e(dinero(l.cantidad*l.precio))}</small>`}</li>`).join('')}</ul>
  ${kitchen?'':`${discount>0?`<p class="co-muted">Subtotal ${e(dinero(venta.subtotal))} · Descuento −${e(dinero(discount))}</p>`:''}<p class="co-total">${historic&&p.estado==='COBRADA'&&!venta?'Subtotal del pedido':'Total'} ${e(dinero(amount))}</p>`}<div class="co-actions">${buttons}</div></div></article>`;
 };
 if(board){
  const headings={PENDIENTE:'Pendientes',PREPARANDO:'Preparando',LISTO:'Listos'};
  box.innerHTML=activos.map(state=>{
   const orders=visibleRows.filter(p=>p.estado===state);
   return `<section class="co-board-column" data-state="${state}" aria-labelledby="coBoard-${state}"><header class="co-board-head"><h3 id="coBoard-${state}">${headings[state]}</h3><span class="co-label co-${state} co-board-count" aria-label="${orders.length} pedidos">${orders.length}</span></header>${orders.map(renderCard).join('')||'<p class="co-board-empty">Sin pedidos</p>'}</section>`;
  }).join('');
 }else box.innerHTML=visibleRows.map(renderCard).join('')||'<div class="co-panel">'+(v.tab==='historial'?'No hay comandas cerradas para esta fecha.':'No hay comandas para mostrar.')+'</div>';
 const pages=$id('coHistoryPages');pages.innerHTML=v.tab==='historial'?`<div class="co-history-pages"><button class="vi-client-btn alt" type="button" data-co="anterior" ${v.historyPage===0?'disabled':''}>Anterior</button><span>Página ${v.historyPage+1}</span><button class="vi-client-btn alt" type="button" data-co="siguiente" ${v.historyHasNext?'':'disabled'}>Siguiente</button></div>`:'';

 refreshLocks();
 if(v.error||!v.lastSuccess)v.root.querySelectorAll('[data-co="crear"],[data-co="agregar"],[data-co="preparar"],[data-co="listo"],[data-co="cancelar"],[data-co="cobrar"]').forEach(b=>b.disabled=true);
 setStatus(v);v.updateOrderAvailability?.();
}
function changeHistory(v,day,page){
 if(!live(v)||v.tab!=='historial'||page<0)return;
 v.historyDate=day;v.historyPage=page;v.historyHasNext=false;v.rows=[];v.lastSuccess=0;v.error='';v.expanded.clear();render(v);refresh(v);
}
function click(v,ev){
 const b=ev.target.closest('[data-co]');if(!b||b.disabled||!live(v))return;
 const action=b.dataset.co,p=v.rows.find(x=>x.id_comanda===b.dataset.id);
 if(action==='detalle'&&p){
  const key=v.tab+':'+p.id_comanda,expanded=!v.expanded.has(key),detail=$id('coDetalle-'+p.id_comanda);
  if(expanded)v.expanded.add(key);else v.expanded.delete(key);
  b.setAttribute('aria-expanded',String(expanded));b.querySelector('[data-co-expand-text]').textContent=expanded?'Ocultar':'Ver pedido';if(detail)detail.hidden=!expanded;return;
 }
 if(['pedidos','cocina','historial'].includes(action)){if(v.tab!==action){v.tab=action;if(action==='historial'){v.historyDate=localDay();v.historyPage=0;v.historyHasNext=false;}v.rows=[];v.known=null;v.lastSuccess=0;v.error='';render(v);refresh(v);}return;}
 if(action==='actualizar')return refresh(v);
 if(action==='hoy')return changeHistory(v,localDay(),0);
 if(action==='anterior')return changeHistory(v,v.historyDate,v.historyPage-1);
 if(action==='siguiente'&&v.historyHasNext)return changeHistory(v,v.historyDate,v.historyPage+1);
 if(action==='sonido'){if(v.sound){v.sound=false;render(v);}else enableSound(v);return;}
 if(action==='reintentar')return retry();
 if(action==='venta'&&p?.id_venta)return openSale(p.id_venta,false);
 if(locked()||v.error||!v.lastSuccess||vicoraBloquearEdicion())return;
 if(action==='crear'||action==='agregar')return editOrder(v,p);
 if(action==='cobrar'&&p)return charge(v,p);
 if(action==='cancelar'&&p)return cancelOrder(v,p);
 if(action==='preparar'&&p)return operate('PREPARAR',p,{});
 if(action==='listo'&&p)return operate('LISTO',p,{});
}
function modal(v,title){
 const holder=$id(v?'coDialogs':'coConfigDialogs');if(!holder||(v?!live(v):!configRoot?.isConnected||!same(ctx)))return null;
 v?.modalCleanup?.();holder.replaceChildren();const d=document.createElement('dialog');d.className='co-dialog';d.setAttribute('aria-labelledby','coDialogTitle');d.innerHTML=`<div class="co-head"><h2 id="coDialogTitle">${e(title)}</h2><button type="button" class="vi-client-btn alt" data-close>Cerrar</button></div><div class="co-feedback" role="status" aria-live="polite" hidden></div><form></form>`;
 holder.append(d);
 // Android reduce el viewport visual al abrir el teclado; no el viewport de layout.
 const viewport=window.visualViewport;
 const fit=()=>{d.style.setProperty('--co-viewport-height',Math.floor(viewport?.height||window.innerHeight)+'px');d.style.setProperty('--co-viewport-top',Math.floor(viewport?.offsetTop||0)+'px');};
 const cleanup=()=>{viewport?.removeEventListener('resize',fit);viewport?.removeEventListener('scroll',fit);window.removeEventListener('resize',fit);if(v?.modalCleanup===cleanup)v.modalCleanup=null;};
 if(v)v.modalCleanup=cleanup;viewport?.addEventListener('resize',fit);viewport?.addEventListener('scroll',fit);window.addEventListener('resize',fit);
 d.querySelector('[data-close]').onclick=()=>d.close();d.addEventListener('close',()=>{cleanup();d.remove();},{once:true});fit();d.showModal();return d;
}
function feedback(d,title,msg='',kind='error'){
 if(!d?.open){if(title)notify(title,msg,kind==='error'?'error':kind==='warning'?'advertencia':'info');return;}
 const el=d.querySelector('.co-feedback');if(!el)return;
 if(!title){el.hidden=true;el.textContent='';return;}
 el.dataset.kind=kind;el.setAttribute('role',kind==='error'?'alert':'status');el.textContent=title+(msg?' '+msg:'');el.hidden=false;
}
function cancelOrder(v,p){
 const d=modal(v,'¿Cancelar pedido?');if(!d)return;
 d.classList.add('co-confirm');const f=d.querySelector('form');
 f.innerHTML=`<div class="co-scroll"><p><strong>${e((tipos[p.tipo]||p.tipo)+' '+p.referencia)} · #${e(p.numero)}</strong></p><p>Se cancelará toda la comanda. No se registrará una venta ni se descontará stock.</p><p class="co-confirm-detail">Total del pedido: ${e(dinero(p.total))}</p></div><div class="co-footer"><button type="button" class="vi-client-btn alt" data-back>Volver</button><button type="submit" class="vi-client-btn co-danger">Sí, cancelar pedido</button></div>`;
 f.querySelector('[data-back]').onclick=()=>d.close();
 f.onsubmit=ev=>{ev.preventDefault();if(!locked()&&live(v))operate('CANCELAR',p,{},d);};
}
function orderError(req,err){
 const msg=String(err?.message||'No se pudo registrar el cambio.');
 if(err?.code==='23505')return 'Ya existe una comanda abierta para esa mesa.';
 const match=msg.match(/Stock insuficiente para (.+?)\. Disponible:\s*([-\d.]+)/i);
 if(match&&isCharge(req.p_accion)){
  const order=view?.rows.find(p=>p.id_comanda===req.p_id),lines=(order?.lineas||[]).filter(l=>String(l.id_producto)===match[1]);
  const requested=lines.reduce((sum,l)=>sum+Number(l.cantidad||0),0),available=Number(match[2]),nf=new Intl.NumberFormat('es-AR',{maximumFractionDigits:3});
  return 'Stock insuficiente: '+(lines[0]?.nombre||match[1])+'. '+(lines.length?'Solicitado: '+nf.format(requested)+'. ':'')+'Disponible: '+(Number.isFinite(available)?nf.format(available):match[2])+'. No se registró la venta.';
 }
 return msg;
}
function editOrder(v,p){
 const d=modal(v,p?'Agregar productos':'Nuevo pedido');if(!d)return;
 const form=d.querySelector('form');let items=[],matches=[],selected=null,searchCounter=0,delay,checking=false;
 form.innerHTML=`<div class="co-scroll">${p?`<p>${e(tipos[p.tipo])} · ${e(p.referencia)}</p>`:'<div class="co-row"><label>Tipo<select name="tipo"><option value="MESA">Mesa</option><option value="RETIRO">Retiro</option><option value="DELIVERY">Delivery</option></select></label><label>Referencia<input name="referencia" placeholder="Ej.: 3 o Juan" maxlength="100" required></label></div>'}
 <label>Buscar producto<input name="buscar" autocomplete="off" placeholder="Escribí el nombre"></label><div class="co-results" aria-live="polite"></div><p class="co-muted" id="coSeleccionado">Seleccioná un producto.</p>
 <div class="co-row"><label>Cantidad<input name="cantidad" type="number" min="0" max="99999" step="1" value="1" inputmode="decimal"></label><label>Indicaciones (opcional)<input name="nota" maxlength="300" placeholder="Ej.: Sin cebolla"></label></div>
 <div class="co-stock" id="coStockDisponible" role="status" aria-live="polite" hidden></div>
 <div class="co-destination-buttons"><button type="button" class="vi-client-btn co-add-button" id="coDirecta" disabled>Entrega directa</button><button type="button" class="vi-client-btn" id="coSumar" disabled>Enviar a cocina</button></div><ul class="co-list"></ul></div><div class="co-footer"><p id="coEdTotal"></p><button class="vi-client-btn" type="submit">Guardar pedido</button></div>`;
 // Las flechas avanzan de a una unidad. Las fracciones manuales se validan al agregar;
 // el campo de cantidad no forma parte de la comanda hasta que se agrega el renglón.
 form.noValidate=true;
 const results=form.querySelector('.co-results'),list=form.querySelector('.co-list'),add=form.querySelector('#coSumar'),direct=form.querySelector('#coDirecta'),stockLabel=form.querySelector('#coStockDisponible');
 const qtyFmt=n=>Number(n).toLocaleString('es-AR',{maximumFractionDigits:3});
 const units=n=>Math.round(Number(n||0)*1000);
 const totalUnits=(lines,id)=>(lines||[]).reduce((sum,l)=>String(l.id_producto)===String(id)?sum+units(l.cantidad):sum,0);
 function availability(product){
  // Las comandas abiertas comprometen unidades, no modifican el stock real.
  const openOrders=v.rows.filter(o=>activos.includes(o.estado));
  const ordered=openOrders.reduce((sum,o)=>sum+totalUnits(o.lineas,product.id_producto),0)+(p&&!openOrders.some(o=>o.id_comanda===p.id_comanda)?totalUnits(p.lineas,product.id_producto):0);
  const stock=Number(product.stock??0),physical=Number.isFinite(stock)?Math.max(0,units(stock)):0;
  const draft=totalUnits(items,product.id_producto),available=Math.max(0,physical-ordered-draft);
  return {available:available/1000,ordered:ordered/1000,draft:draft/1000};
 }
 function quantityValid(n){return Number.isFinite(n)&&n>0&&n<=99999&&Math.abs(n*1000-Math.round(n*1000))<=1e-7;}
 function updateAvailability(){
  if(!d.open)return;
  const n=Number(form.elements.cantidad.value);
  add.textContent=checking?'Verificando…':'Enviar a cocina';direct.textContent=checking?'Verificando…':'Entrega directa';
  if(!selected){add.disabled=direct.disabled=true;stockLabel.hidden=true;return;}
  const a=availability(selected),short=quantityValid(n)&&units(n)>units(a.available);
  add.disabled=direct.disabled=checking||locked()||!quantityValid(n)||short||a.available<=0||!(Number(selected.precio_venta)>0);
  stockLabel.hidden=false;stockLabel.dataset.kind=short||a.available<=0?'error':'ok';
  stockLabel.textContent=(short||a.available<=0?'Stock insuficiente. ':'')+'Disponible para agregar: '+qtyFmt(a.available)+' unidades.'+(short?' Solicitado: '+qtyFmt(n)+'.':'')+(a.ordered||a.draft?' Ya comprometidas en pedidos: '+qtyFmt(a.ordered+a.draft)+'.':'');
 }
 v.updateOrderAvailability=updateAvailability;d.addEventListener('close',()=>{if(v.updateOrderAvailability===updateAvailability)v.updateOrderAvailability=null;},{once:true});
 function draw(){list.innerHTML=items.map((l,i)=>`<li class="co-line co-row" style="justify-content:space-between"><span>${e(l.cantidad)} × ${e(l.nombre)} ${e(l.nota)}<small class="co-line-destination">${l.destino==='DIRECTA'?'Entrega directa · Listo':'Enviar a cocina'}</small></span><button type="button" class="vi-client-btn alt" data-remove="${i}">Quitar</button></li>`).join('');form.querySelector('#coEdTotal').textContent='Total estimado: '+dinero(items.reduce((s,l)=>s+Math.round(l.cantidad*l.precio*100)/100,0));updateAvailability();}
 async function search(){
  const seq=++searchCounter,term=form.elements.buscar.value.trim().replace(/[%_\\]/g,'');
  if(!term){results.textContent='Escribí para buscar.';return;}
  results.textContent='Buscando…';
  try{const {data,error}=await v.ctx.client.from('productos').select('id_producto,nombre,precio_venta,stock').eq('id_negocio',v.ctx.business).eq('estado','ACTIVO').ilike('nombre','%'+term+'%').order('nombre').limit(40);
   if(!live(v)||!d.open||seq!==searchCounter)return;if(error)throw error;matches=data||[];
   results.innerHTML=matches.map((l,i)=>`<button type="button" class="co-result" data-match="${i}"><span class="co-result-main">${e(l.nombre)} · ${e(dinero(l.precio_venta))}</span><small class="co-result-stock">Disponibles: ${e(qtyFmt(availability(l).available))}</small></button>`).join('')||'Sin coincidencias.';
  }catch(err){if(d.open&&seq===searchCounter)results.textContent=err.message||'No se pudo buscar.';}
 }
 form.elements.buscar.oninput=()=>{searchCounter++;selected=null;matches=[];results.replaceChildren();form.querySelector('#coSeleccionado').textContent='Seleccioná un producto.';feedback(d,'');updateAvailability();clearTimeout(delay);delay=setTimeout(search,300);};
 form.elements.cantidad.oninput=()=>{feedback(d,'');updateAvailability();};
 results.onclick=ev=>{const b=ev.target.closest('[data-match]');if(!b)return;selected=matches[Number(b.dataset.match)];form.querySelector('#coSeleccionado').textContent=selected.nombre+' · '+dinero(selected.precio_venta);results.replaceChildren();feedback(d,'');updateAvailability();};
 list.onclick=ev=>{const b=ev.target.closest('[data-remove]');if(b){items.splice(Number(b.dataset.remove),1);feedback(d,'');draw();}};
 async function addItem(destino){
  if(checking||locked()||!live(v)||!d.open)return;
  const n=Number(form.elements.cantidad.value),note=form.elements.nota.value.trim(),product=selected;
  if(!product||!quantityValid(n)||!(Number(product.precio_venta)>0))return feedback(d,'Revisá el producto.','Seleccioná un producto con precio válido y una cantidad positiva.','warning');
  if(units(n)>units(availability(product).available)){updateAvailability();return;}
  if(items.length>=100)return feedback(d,'Límite de renglones.','Máximo 100 por comanda.','warning');
  // Releer el stock en el momento de agregar, por compras/ventas desde otra pantalla.
  checking=true;updateAvailability();
  try{
   const {data,error}=await v.ctx.client.from('productos').select('id_producto,nombre,precio_venta,stock').eq('id_negocio',v.ctx.business).eq('estado','ACTIVO').eq('id_producto',product.id_producto).maybeSingle();
   if(!live(v)||!d.open||selected!==product)return;if(error)throw error;
   if(!data||!(Number(data.precio_venta)>0)){selected=null;form.querySelector('#coSeleccionado').textContent='Seleccioná un producto.';return feedback(d,'Producto no disponible.','Volvé a buscarlo.','warning');}
   selected=data;form.querySelector('#coSeleccionado').textContent=selected.nombre+' · '+dinero(selected.precio_venta);
   if(Number(form.elements.cantidad.value)!==n||form.elements.nota.value.trim()!==note){return;}
   if(units(n)>units(availability(selected).available)){updateAvailability();return;}
   feedback(d,'');items.push({id_producto:selected.id_producto,nombre:selected.nombre,precio:Number(selected.precio_venta),cantidad:n,nota:note,destino});selected=null;
   form.elements.buscar.value='';form.elements.cantidad.value='1';form.elements.nota.value='';form.querySelector('#coSeleccionado').textContent='Seleccioná un producto.';draw();
  }catch(err){if(live(v)&&d.open)feedback(d,'No se pudo verificar el stock.',err?.message||'Volvé a intentar.','warning');}
  finally{checking=false;updateAvailability();}
 }
 add.onclick=()=>addItem('COCINA');direct.onclick=()=>addItem('DIRECTA');
 form.onsubmit=ev=>{ev.preventDefault();if(locked()||checking||!live(v))return;if(!items.length)return feedback(d,'Agregá productos.','Elegí Entrega directa o Enviar a cocina para agregar un producto.','warning');
  const datos={lineas:items.map(({id_producto,cantidad,nota,destino})=>({id_producto,cantidad,nota,destino}))};
  if(!p){if(!form.elements.referencia.reportValidity())return;datos.tipo=form.elements.tipo.value;datos.referencia=form.elements.referencia.value.trim();if(!datos.referencia)return feedback(d,'Indicá la mesa o referencia.','','warning');}
  operate(p?'AGREGAR_DESTINOS':'CREAR_DESTINOS',p,datos,d);
 };
 draw();
}
function charge(v,p){
 const d=modal(v,'Cobrar comanda #'+p.numero);if(!d)return;const f=d.querySelector('form');let clients=[],seq=0,delay,selected=null;
 f.innerHTML=`<div class="co-scroll"><div class="co-discount-summary"><div><span>Subtotal</span><strong>${e(dinero(p.total))}</strong></div><div><span>Descuento</span><strong id="coDescuentoImporte">${e(dinero(0))}</strong></div></div><div class="co-row"><label>Tipo de descuento<select name="tipo_descuento"><option value="PESOS">Pesos ($)</option><option value="PORCENTAJE">Porcentaje (%)</option></select></label><label>Descuento<input name="valor_descuento" type="number" min="0" step="0.01" value="0" inputmode="decimal"></label></div><p class="co-discount-error" id="coDescuentoError" role="status" hidden></p><label>Modalidad<select name="modalidad"><option value="CONTADO">Contado</option><option value="CUENTA_CORRIENTE">Cuenta corriente</option><option value="PARCIAL">Pago parcial</option></select></label>
 <label>Buscar cliente (opcional al contado)<input name="buscar" placeholder="Nombre" autocomplete="off"></label><div class="co-results"></div><p id="coCliente">Consumidor final</p><button type="button" class="vi-client-btn alt" id="coSinCliente">Usar consumidor final</button>
 <label id="coMedio">Medio de pago<select name="medio"><option value="EFECTIVO">Efectivo</option><option value="TRANSFERENCIA">Transferencia</option><option value="DEBITO">Débito</option><option value="CREDITO">Crédito</option><option value="OTRO">Otro</option></select></label>
 <label id="coAnticipo" style="display:none">Importe cobrado<input name="anticipo" type="number" min="0" step="0.01" value="0"></label>
 <p class="co-muted">Se verifica el stock, se confirma una única venta y se ofrecen los comprobantes disponibles.</p></div><div class="co-footer"><p class="co-final-price">Total a cobrar: <strong id="coTotalCobro">${e(dinero(p.total))}</strong></p><button class="vi-client-btn" type="submit">Confirmar venta</button></div>`;
 const res=f.querySelector('.co-results'),gross=Math.round(Number(p.total)*100),dType=f.elements.tipo_descuento,dValue=f.elements.valor_descuento;
 function discountDetails(){
  const raw=dValue.value.trim(),n=raw===''?0:Number(raw),hundredths=Math.round(n*100);
  if(dValue.validity.badInput||!Number.isFinite(n)||n<0||!Number.isSafeInteger(hundredths)||Math.abs(n*100-hundredths)>0.00001)return {error:'Ingresá un descuento válido, con hasta dos decimales.'};
  if(dType.value==='PORCENTAJE'&&hundredths>=10000)return {error:'El descuento debe ser menor al 100%.'};
  const cents=dType.value==='PORCENTAJE'?Number((BigInt(gross)*BigInt(hundredths)+5000n)/10000n):hundredths;
  if(n>0&&(cents<=0||cents>=gross))return {error:'El descuento debe ser mayor a cero y menor al subtotal.'};
  return {cents,net:(gross-cents)/100,amount:n,type:dType.value};
 }
 function refreshDiscount(){
  const dc=discountDetails(),err=f.querySelector('#coDescuentoError');
  err.hidden=!dc.error;err.textContent=dc.error||'';
  f.querySelector('#coDescuentoImporte').textContent=dc.error?'—':'− '+dinero(dc.cents/100);
  f.querySelector('#coTotalCobro').textContent=dc.error?'—':dinero(dc.net);
  f.querySelector('[type=submit]').disabled=!!dc.error||locked();
  f.elements.anticipo.max=dc.error?'0':String(Math.max(0,Math.round(dc.net*100-1)/100));
 }
 dType.onchange=()=>{dValue.value='0';feedback(d,'');refreshDiscount();};dValue.oninput=()=>{feedback(d,'');refreshDiscount();};
 refreshDiscount();
 f.elements.modalidad.onchange=()=>{f.querySelector('#coMedio').style.display=f.elements.modalidad.value==='CUENTA_CORRIENTE'?'none':'grid';f.querySelector('#coAnticipo').style.display=f.elements.modalidad.value==='PARCIAL'?'grid':'none';f.elements.anticipo.disabled=f.elements.modalidad.value!=='PARCIAL';};f.elements.modalidad.onchange();
 f.elements.buscar.oninput=()=>{selected=null;f.querySelector('#coCliente').textContent='Consumidor final';const current=++seq,term=f.elements.buscar.value.trim().replace(/[%_\\]/g,'');clearTimeout(delay);res.replaceChildren();if(!term)return;delay=setTimeout(async()=>{
  try{const {data,error}=await v.ctx.client.from('clientes').select('id_cliente,nombre,apellido').eq('id_negocio',v.ctx.business).eq('estado','ACTIVO').ilike('nombre','%'+term+'%').order('nombre').limit(40);if(!d.open||!live(v)||current!==seq)return;if(error)throw error;clients=data||[];res.innerHTML=clients.map((c,i)=>`<button type="button" class="co-result" data-client="${i}">${e([c.nombre,c.apellido].filter(Boolean).join(' '))}</button>`).join('')||'Sin coincidencias.';}catch(err){if(d.open&&current===seq)res.textContent=err.message;}
 },300);};
 res.onclick=ev=>{const b=ev.target.closest('[data-client]');if(!b)return;selected=clients[Number(b.dataset.client)];f.querySelector('#coCliente').textContent=[selected.nombre,selected.apellido].filter(Boolean).join(' ');res.replaceChildren();};
 f.querySelector('#coSinCliente').onclick=()=>{selected=null;f.elements.buscar.value='';seq++;res.replaceChildren();f.querySelector('#coCliente').textContent='Consumidor final';};
 f.onsubmit=async ev=>{
  ev.preventDefault();if(locked()||!live(v))return;
  if(vicoraBloquearEdicion())return feedback(d,'Operación no habilitada.','Revisá el estado de la suscripción.','warning');
  const modalidad=f.elements.modalidad.value,anticipo=Number(f.elements.anticipo.value),dc=discountDetails();
  if(dc.error)return feedback(d,'Descuento inválido.',dc.error,'warning');
  if(modalidad!=='CONTADO'&&!selected)return feedback(d,'Cliente requerido.','Seleccioná un cliente registrado.','warning');
  if(modalidad==='PARCIAL'&&!(Number.isFinite(anticipo)&&anticipo>0&&anticipo<dc.net&&Math.abs(anticipo*100-Math.round(anticipo*100))<0.00001))return feedback(d,'Anticipo inválido.','Debe ser mayor a cero y menor al total.','warning');
  const payload={modalidad,medio:f.elements.medio.value,anticipo:modalidad==='PARCIAL'?anticipo:0,id_cliente:selected?.id_cliente||null};
  busy=true;const submit=f.querySelector('[type=submit]'),fields=[...f.querySelectorAll('input,select')].filter(el=>!el.disabled);fields.forEach(el=>el.disabled=true);submit.disabled=true;feedback(d,'Verificando caja…','','info');refreshLocks();
  try{if(typeof venAdvertirCaja==='function'&&!(await venAdvertirCaja(modalidad))){feedback(d,'La venta no se registró.','Revisá Caja o volvé a intentar.','warning');return;}
   if(!live(v)||!d.open)return;
   if(dc.cents>0){payload.tipo_descuento=dc.type;payload.valor_descuento=dc.amount;}
   busy=false;await operate(dc.cents>0?'COBRAR_DESCUENTO':'COBRAR',p,payload,d);
  }catch(err){feedback(d,'No se pudo confirmar.',err.message||'Revisá la conexión.');}
  finally{busy=false;if(d.open){fields.forEach(el=>el.disabled=false);f.elements.modalidad.onchange();refreshDiscount();}refreshLocks();}
 };
}
async function openSale(id,reciente){
 try{if(typeof preAbrirVentaVinculada!=='function')throw Error('Buscá esta venta en el historial de Ventas: '+id);await preAbrirVentaVinculada(id,reciente);}
 catch(err){notify('Venta registrada',err.message||('Buscá '+id+' en Ventas.'),'advertencia');}
}
async function operate(action,p,data,dialog){
 if(locked()||!same(ctx))return;
 if(vicoraBloquearEdicion()){if(dialog?.open)feedback(dialog,'Operación no habilitada.','Revisá el estado de la suscripción.','warning');return;}
 const req={p_negocio:ctx.business,p_accion:action,p_token:crypto.randomUUID(),p_id:p?.id_comanda||null,p_revision:p?.revision??null,p_datos:data};
 return send(req,dialog);
}
async function retry(){if(!busy&&pendiente&&same(ctx))return send(pendiente);}
async function send(req,dialog){
 const c=ctx;busy=true;savePending(req);if(dialog){dialog.querySelectorAll('button').forEach(b=>b.disabled=true);feedback(dialog,isCharge(req.p_accion)?'Confirmando venta…':req.p_accion==='CANCELAR'?'Cancelando pedido…':'Guardando pedido…','','info');}renderConfig();if(live(view))render(view);refreshLocks();
 try{
  const {data,error}=await c.client.rpc('vicora_comanda_operar',req);
  if(!same(c))return;
  if(error){
   // Excepción SQL explícita => la transacción se revirtió. Fallos de transporte => mismo token.
   if(/^(P0001|22...|23...|42501|40...)$/.test(String(error.code||''))){savePending(null);
    feedback(dialog,isCharge(req.p_accion)?'No se pudo confirmar la venta.':'No se registró el cambio.',orderError(req,error),'error');
   }else {notify('Respuesta no confirmada','Usá «Verificar operación». No generes otro pedido o venta.','advertencia');dialog?.close();}
   return;
  }
  if(data?.ok!==true){notify('Respuesta no confirmada','Verificá la misma operación.','advertencia');dialog?.close();return;}
  savePending(null);dialog?.close();
  if(req.p_accion==='CONFIGURAR'){cfg=data.habilitado===true;updateNav();notify('Configuración guardada',cfg?'Comandas habilitadas.':'Comandas deshabilitadas.','exito');}
  else if(isCharge(req.p_accion)&&data.id_venta){notify('Venta confirmada','Venta '+data.id_venta,'exito');if(live(view))await openSale(data.id_venta,!data.repetida);}
  else notify('Comanda actualizada','El cambio quedó registrado.','exito');
 }catch(err){if(same(c)){notify('Respuesta no confirmada','Verificá la operación antes de intentar otra.','advertencia');dialog?.close();}}
 finally{busy=false;if(same(c)){if(dialog?.open)dialog.querySelectorAll('button').forEach(b=>b.disabled=false);renderConfig();if(live(view)){render(view);refresh(view);}refreshLocks();}}
}
window.vicoraComandasInstalar=install;
window.vicoraMostrarComandas=show;
window.vicoraMostrarComandasConfig=showConfig;
})();
