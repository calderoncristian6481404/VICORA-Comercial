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
 .co-card,.co-panel{border:1px solid #d5e0ed;border-radius:14px;background:#fff;color:#172b43;padding:16px;box-shadow:0 3px 12px #172b4309}
 .co-card h3{margin:0;font-size:20px;overflow-wrap:anywhere}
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
 .co-dialog .co-list .co-line>span{flex:1 1 0;min-width:0}
 .co-dialog .co-list .co-line>button{flex:0 0 auto;min-width:0}
 .co-dialog label{display:grid;gap:6px;font-weight:600;font-size:14px}
 .co-dialog input,.co-dialog select{font:inherit;min-width:0;width:100%;box-sizing:border-box;padding:10px;border:1px solid #b6c5d6;border-radius:8px;color:#172b43;background:#fff}
 .co-dialog .co-row>*{flex:1;min-width:100px}
 .co-dialog .co-results{max-height:200px;overflow:auto;display:grid;gap:5px}
 .co-result{display:block;text-align:left;background:#f3f6fb;border:1px solid #d8e2ed;border-radius:8px;padding:10px;font:inherit;color:#172b43;cursor:pointer}
 .co-actions{margin-top:12px}.co-card button,.co-dialog button,#coModulo button,#coConfig button{min-height:42px}
 #coModulo button:disabled,#coConfig button:disabled,.co-dialog button:disabled{opacity:.5;cursor:not-allowed}
 @media(max-width:640px){
  .co-grid{grid-template-columns:1fr}.co-card{padding:13px}.co-row .vi-client-btn{flex:1}
  .co-dialog{inset:auto;top:calc(var(--co-viewport-top,0px) + 8px);left:50%;transform:translateX(-50%);margin:0;width:calc(100% - 16px);height:calc(100vh - 16px);height:calc(var(--co-viewport-height,100dvh) - 16px);max-height:calc(100vh - 16px);max-height:calc(var(--co-viewport-height,100dvh) - 16px);padding:12px}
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
 container.innerHTML='<section id="coConfig"></section>';configRoot=$id('coConfig');renderConfig();
}
function renderConfig(){
 if(!configRoot?.isConnected)return;
 configRoot.innerHTML=`<h1 class="page-title">Módulos del comercio</h1><p class="page-subtitle">Activá solo las funciones que necesitás.</p>
 ${pendingBox()}<div class="co-panel"><div class="co-row co-top"><div><h2>Comandas y cocina</h2><p class="co-muted">Pedidos de mesas, retiro y delivery. Pantalla para cocina con los mismos usuarios.</p></div><span class="co-label">${cfg?'Activado':'Desactivado'}</span></div>${btn(cfg?'Desactivar módulo':'Activar módulo','configurar')}</div>`;
 configRoot.onclick=ev=>{const b=ev.target.closest('[data-co]');if(!b)return;
  if(b.dataset.co==='reintentar')return retry();
  if(b.dataset.co==='configurar'&&!locked()&&confirm(cfg?'¿Desactivar Comandas para este comercio?':'¿Activar Comandas para este comercio?'))operate('CONFIGURAR',null,{habilitado:!cfg});};
 refreshLocks();
}
function stop(){
 const v=view;view=null;
 if(!v)return;
 clearInterval(v.timer);clearTimeout(v.debounce);v.observer?.disconnect();v.modalCleanup?.();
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
 <div id="coPending"></div><div id="coTools" class="co-row co-top"></div><div id="coStatus" class="co-status" role="status" aria-live="polite">Cargando comandas…</div><div id="coCards"></div><div id="coDialogs"></div></section>`;
 const v={ctx,root:$id(rootId),tab:'pedidos',rows:[],known:null,healthy:false,loading:false,queued:false,sound:false,lastSuccess:0,error:'',historyLimit:50};
 view=v;v.root.onclick=ev=>click(v,ev);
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
 v.loading=true;const tab=v.tab;setStatus(v);
 try{
  let query=v.ctx.client.from('vicora_comandas').select('id_comanda,numero,tipo,referencia,estado,revision,lineas,total,creado,actualizado,id_venta').eq('id_negocio',v.ctx.business);
  query=tab==='historial'?query.in('estado',['COBRADA','CANCELADA']).order('actualizado',{ascending:false}).order('id_comanda'):query.in('estado',activos).order('creado',{ascending:true}).order('id_comanda');
  // Paginación completa de activas, sin el límite silencioso de PostgREST.
  let rows=[],offset=0;
  while(true){const {data,error}=await query.range(offset,tab==='historial'?v.historyLimit-1:offset+199);if(error)throw error;if(!live(v)||v.tab!==tab)return;rows.push(...(data||[]));if(tab==='historial'||!data||data.length<200)break;offset+=200;}
  if(!live(v)||v.tab!==tab)return;
  if(tab==='cocina'){
   const known=new Set(rows.flatMap(p=>p.lineas.filter(l=>l.estado==='PENDIENTE').map(l=>l.id_linea)));
   if(v.known&&v.sound&&[...known].some(id=>!v.known.has(id)))beep();
   v.known=known;
  }
  v.rows=rows;v.lastSuccess=Date.now();v.error='';render(v);
 }catch(err){if(live(v)&&v.tab===tab){v.error=err.message||'Revisá Internet';render(v);}}
 finally{v.loading=false;if(live(v)){setStatus(v);if(v.queued){v.queued=false;schedule(v);}}}
}
function render(v){
 if(!live(v))return;
 for(const b of $id('coTabs').querySelectorAll('button')){b.setAttribute('aria-pressed',String(b.dataset.co===v.tab));b.classList.toggle('alt',b.dataset.co!==v.tab);}
 $id('coPending').innerHTML=pendingBox();
 $id('coTools').innerHTML=v.tab==='pedidos'?btn('+ Nuevo pedido','crear'):v.tab==='cocina'?btn(v.sound?'Silenciar aviso':'Activar aviso sonoro','sonido','','alt'):'';
 const box=$id('coCards');box.className='co-grid'+(v.tab==='cocina'?' co-kitchen':'');
 box.innerHTML=v.rows.map(p=>{
  const kitchen=v.tab==='cocina',open=activos.includes(p.estado),lines=Array.isArray(p.lineas)?p.lineas:[];
  const pending=lines.some(l=>l.estado==='PENDIENTE'),prep=lines.some(l=>l.estado==='PREPARANDO');
  const buttons=kitchen?((pending?btn('Iniciar preparación','preparar',p.id_comanda):'')+(prep?btn('Marcar preparados como listos','listo',p.id_comanda):'')):open?
   btn('+ Agregar productos','agregar',p.id_comanda)+(p.estado==='LISTO'?btn('Cobrar y confirmar venta','cobrar',p.id_comanda):'')+btn('Cancelar pedido','cancelar',p.id_comanda,'alt'):
   (p.id_venta?btn('Ver venta / comprobante','venta',p.id_comanda,'alt'):'');
  return `<article class="co-card"><div class="co-row co-top"><div><h3>${e(tipos[p.tipo]||p.tipo)} · ${e(p.referencia)}</h3><p class="co-muted">#${e(p.numero)} · ${e(new Date(p.creado).toLocaleString('es-AR',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}))}</p></div><span class="co-label co-${e(p.estado)}">${e(estados[p.estado]||p.estado)}</span></div>
  <ul>${lines.map(l=>`<li class="co-line"><div class="co-row" style="justify-content:space-between"><strong>${e(l.cantidad)} × ${e(l.nombre)}</strong><span class="co-label co-${e(l.estado)}">${e(estados[l.estado]||l.estado)}</span></div>${l.nota?`<span class="co-note">${e(l.nota)}</span>`:''}${kitchen?'':`<small>${e(dinero(l.cantidad*l.precio))}</small>`}</li>`).join('')}</ul>
  ${kitchen?'':`<h3>Total ${e(dinero(p.total))}</h3>`}<div class="co-row co-actions">${buttons}</div></article>`;
 }).join('')||'<div class="co-panel">No hay comandas para mostrar.</div>';
 if(v.tab==='historial'&&v.rows.length>=v.historyLimit&&v.historyLimit<200)box.insertAdjacentHTML('beforeend',btn('Ver más','mas','','alt'));
 refreshLocks();
 if(v.error||!v.lastSuccess)v.root.querySelectorAll('[data-co="crear"],[data-co="agregar"],[data-co="preparar"],[data-co="listo"],[data-co="cancelar"],[data-co="cobrar"]').forEach(b=>b.disabled=true);
 setStatus(v);
}
function click(v,ev){
 const b=ev.target.closest('[data-co]');if(!b||b.disabled||!live(v))return;
 const action=b.dataset.co,p=v.rows.find(x=>x.id_comanda===b.dataset.id);
 if(['pedidos','cocina','historial'].includes(action)){if(v.tab!==action){v.tab=action;v.rows=[];v.known=null;v.lastSuccess=0;v.error='';render(v);refresh(v);}return;}
 if(action==='actualizar')return refresh(v);
 if(action==='mas'){v.historyLimit+=50;return refresh(v);}
 if(action==='sonido'){if(v.sound){v.sound=false;render(v);}else enableSound(v);return;}
 if(action==='reintentar')return retry();
 if(action==='venta'&&p?.id_venta)return openSale(p.id_venta,false);
 if(locked()||v.error||!v.lastSuccess||vicoraBloquearEdicion())return;
 if(action==='crear'||action==='agregar')return editOrder(v,p);
 if(action==='cobrar'&&p)return charge(v,p);
 if(action==='cancelar'&&p&&confirm('¿Cancelar toda la comanda? No se registrará una venta.'))return operate('CANCELAR',p,{});
 if(action==='preparar'&&p)return operate('PREPARAR',p,{});
 if(action==='listo'&&p)return operate('LISTO',p,{});
}
function modal(v,title){
 const holder=$id('coDialogs');if(!live(v)||!holder)return null;
 v.modalCleanup?.();holder.replaceChildren();const d=document.createElement('dialog');d.className='co-dialog';d.setAttribute('aria-labelledby','coDialogTitle');d.innerHTML=`<div class="co-head"><h2 id="coDialogTitle">${e(title)}</h2><button type="button" class="vi-client-btn alt" data-close>Cerrar</button></div><form></form>`;
 holder.append(d);
 // Android reduce el viewport visual al abrir el teclado; no el viewport de layout.
 const viewport=window.visualViewport;
 const fit=()=>{d.style.setProperty('--co-viewport-height',Math.floor(viewport?.height||window.innerHeight)+'px');d.style.setProperty('--co-viewport-top',Math.floor(viewport?.offsetTop||0)+'px');};
 const cleanup=()=>{viewport?.removeEventListener('resize',fit);viewport?.removeEventListener('scroll',fit);window.removeEventListener('resize',fit);if(v.modalCleanup===cleanup)v.modalCleanup=null;};
 v.modalCleanup=cleanup;viewport?.addEventListener('resize',fit);viewport?.addEventListener('scroll',fit);window.addEventListener('resize',fit);
 d.querySelector('[data-close]').onclick=()=>d.close();d.addEventListener('close',()=>{cleanup();d.remove();},{once:true});fit();d.showModal();return d;
}
function editOrder(v,p){
 const d=modal(v,p?'Agregar productos':'Nuevo pedido');if(!d)return;
 const form=d.querySelector('form');let items=[],matches=[],selected=null,searchCounter=0,delay;
 form.innerHTML=`<div class="co-scroll">${p?`<p>${e(tipos[p.tipo])} · ${e(p.referencia)}</p>`:'<div class="co-row"><label>Tipo<select name="tipo"><option value="MESA">Mesa</option><option value="RETIRO">Retiro</option><option value="DELIVERY">Delivery</option></select></label><label>Referencia<input name="referencia" placeholder="Ej.: 3 o Juan" maxlength="100" required></label></div>'}
 <label>Buscar producto<input name="buscar" autocomplete="off" placeholder="Escribí el nombre"></label><div class="co-results" aria-live="polite"></div><p class="co-muted" id="coSeleccionado">Seleccioná un producto.</p>
 <div class="co-row"><label>Cantidad<input name="cantidad" type="number" min="0.001" max="99999" step="0.001" value="1"></label><label>Indicaciones para cocina<input name="nota" maxlength="300" placeholder="Ej.: Sin cebolla"></label></div>
 <button type="button" class="vi-client-btn alt" id="coSumar">Agregar a la comanda</button><ul class="co-list"></ul></div><div class="co-footer"><p id="coEdTotal"></p><button class="vi-client-btn" type="submit">Enviar a cocina</button></div>`;
 const results=form.querySelector('.co-results'),list=form.querySelector('.co-list');
 function draw(){list.innerHTML=items.map((l,i)=>`<li class="co-line co-row" style="justify-content:space-between"><span>${e(l.cantidad)} × ${e(l.nombre)} ${e(l.nota)}</span><button type="button" class="vi-client-btn alt" data-remove="${i}">Quitar</button></li>`).join('');form.querySelector('#coEdTotal').textContent='Total estimado: '+dinero(items.reduce((s,l)=>s+Math.round(l.cantidad*l.precio*100)/100,0));}
 async function search(){
  const seq=++searchCounter,term=form.elements.buscar.value.trim().replace(/[%_\\]/g,'');
  if(!term){results.textContent='Escribí para buscar.';return;}
  results.textContent='Buscando…';
  try{const {data,error}=await v.ctx.client.from('productos').select('id_producto,nombre,precio_venta').eq('id_negocio',v.ctx.business).eq('estado','ACTIVO').ilike('nombre','%'+term+'%').order('nombre').limit(40);
   if(!live(v)||!d.open||seq!==searchCounter)return;if(error)throw error;matches=data||[];
   results.innerHTML=matches.map((l,i)=>`<button type="button" class="co-result" data-match="${i}">${e(l.nombre)} · ${e(dinero(l.precio_venta))}</button>`).join('')||'Sin coincidencias.';
  }catch(err){if(d.open&&seq===searchCounter)results.textContent=err.message||'No se pudo buscar.';}
 }
 form.elements.buscar.oninput=()=>{searchCounter++;selected=null;matches=[];results.replaceChildren();form.querySelector('#coSeleccionado').textContent='Seleccioná un producto.';clearTimeout(delay);delay=setTimeout(search,300);};
 results.onclick=ev=>{const b=ev.target.closest('[data-match]');if(!b)return;selected=matches[Number(b.dataset.match)];form.querySelector('#coSeleccionado').textContent=selected.nombre+' · '+dinero(selected.precio_venta);results.replaceChildren();};
 list.onclick=ev=>{const b=ev.target.closest('[data-remove]');if(b){items.splice(Number(b.dataset.remove),1);draw();}};
 form.querySelector('#coSumar').onclick=()=>{
  const n=Number(form.elements.cantidad.value),note=form.elements.nota.value.trim();
  if(!selected||!Number.isFinite(n)||n<=0||n>99999||Math.abs(n*1000-Math.round(n*1000))>1e-7||!(Number(selected.precio_venta)>0))return notify('Revisá el producto','Seleccioná un producto con precio válido y una cantidad positiva.','advertencia');
  if(items.length>=100)return notify('Límite de renglones','Máximo 100 por comanda.','advertencia');
  items.push({id_producto:selected.id_producto,nombre:selected.nombre,precio:Number(selected.precio_venta),cantidad:n,nota:note});selected=null;
  form.elements.buscar.value='';form.elements.cantidad.value='1';form.elements.nota.value='';form.querySelector('#coSeleccionado').textContent='Seleccioná un producto.';draw();
 };
 form.onsubmit=ev=>{ev.preventDefault();if(locked()||!live(v))return;if(!items.length)return notify('Agregá productos','Usá el botón Agregar a la comanda antes de enviarla.','advertencia');
  const datos={lineas:items.map(({id_producto,cantidad,nota})=>({id_producto,cantidad,nota}))};
  if(!p){datos.tipo=form.elements.tipo.value;datos.referencia=form.elements.referencia.value.trim();if(!datos.referencia)return;}
  operate(p?'AGREGAR':'CREAR',p,datos,d);
 };
 draw();
}
function charge(v,p){
 const d=modal(v,'Cobrar comanda #'+p.numero);if(!d)return;const f=d.querySelector('form');let clients=[],seq=0,delay,selected=null;
 f.innerHTML=`<div class="co-scroll"><h3>Total: ${e(dinero(p.total))}</h3><label>Modalidad<select name="modalidad"><option value="CONTADO">Contado</option><option value="CUENTA_CORRIENTE">Cuenta corriente</option><option value="PARCIAL">Pago parcial</option></select></label>
 <label>Buscar cliente (opcional al contado)<input name="buscar" placeholder="Nombre" autocomplete="off"></label><div class="co-results"></div><p id="coCliente">Consumidor final</p><button type="button" class="vi-client-btn alt" id="coSinCliente">Usar consumidor final</button>
 <label id="coMedio">Medio de pago<select name="medio"><option value="EFECTIVO">Efectivo</option><option value="TRANSFERENCIA">Transferencia</option><option value="DEBITO">Débito</option><option value="CREDITO">Crédito</option><option value="OTRO">Otro</option></select></label>
 <label id="coAnticipo" style="display:none">Importe cobrado<input name="anticipo" type="number" min="0" step="0.01" value="0"></label>
 <p class="co-muted">Se verifica el stock, se confirma una única venta y se ofrecen los comprobantes disponibles.</p></div><div class="co-footer"><button class="vi-client-btn" type="submit">Confirmar venta</button></div>`;
 const res=f.querySelector('.co-results');
 f.elements.modalidad.onchange=()=>{f.querySelector('#coMedio').style.display=f.elements.modalidad.value==='CUENTA_CORRIENTE'?'none':'grid';f.querySelector('#coAnticipo').style.display=f.elements.modalidad.value==='PARCIAL'?'grid':'none';};
 f.elements.buscar.oninput=()=>{selected=null;f.querySelector('#coCliente').textContent='Consumidor final';const current=++seq,term=f.elements.buscar.value.trim().replace(/[%_\\]/g,'');clearTimeout(delay);res.replaceChildren();if(!term)return;delay=setTimeout(async()=>{
  try{const {data,error}=await v.ctx.client.from('clientes').select('id_cliente,nombre,apellido').eq('id_negocio',v.ctx.business).eq('estado','ACTIVO').ilike('nombre','%'+term+'%').order('nombre').limit(40);if(!d.open||!live(v)||current!==seq)return;if(error)throw error;clients=data||[];res.innerHTML=clients.map((c,i)=>`<button type="button" class="co-result" data-client="${i}">${e([c.nombre,c.apellido].filter(Boolean).join(' '))}</button>`).join('')||'Sin coincidencias.';}catch(err){if(d.open&&current===seq)res.textContent=err.message;}
 },300);};
 res.onclick=ev=>{const b=ev.target.closest('[data-client]');if(!b)return;selected=clients[Number(b.dataset.client)];f.querySelector('#coCliente').textContent=[selected.nombre,selected.apellido].filter(Boolean).join(' ');res.replaceChildren();};
 f.querySelector('#coSinCliente').onclick=()=>{selected=null;f.elements.buscar.value='';seq++;res.replaceChildren();f.querySelector('#coCliente').textContent='Consumidor final';};
 f.onsubmit=async ev=>{
  ev.preventDefault();if(locked()||!live(v)||vicoraBloquearEdicion())return;
  const modalidad=f.elements.modalidad.value,anticipo=Number(f.elements.anticipo.value);
  if(modalidad!=='CONTADO'&&!selected)return notify('Cliente requerido','Seleccioná un cliente registrado.','advertencia');
  if(modalidad==='PARCIAL'&&!(anticipo>0&&anticipo<Number(p.total)))return notify('Anticipo inválido','Debe ser mayor a cero y menor al total.','advertencia');
  const payload={modalidad,medio:f.elements.medio.value,anticipo:modalidad==='PARCIAL'?anticipo:0,id_cliente:selected?.id_cliente||null};
  busy=true;const submit=f.querySelector('[type=submit]');submit.disabled=true;refreshLocks();
  try{if(typeof venAdvertirCaja==='function'&&!(await venAdvertirCaja(modalidad)))return;
   if(!live(v)||!d.open)return;busy=false;await operate('COBRAR',p,payload,d);
  }catch(err){notify('No se pudo confirmar',err.message,'error');}
  finally{busy=false;submit.disabled=false;refreshLocks();}
 };
}
async function openSale(id,reciente){
 try{if(typeof preAbrirVentaVinculada!=='function')throw Error('Buscá esta venta en el historial de Ventas: '+id);await preAbrirVentaVinculada(id,reciente);}
 catch(err){notify('Venta registrada',err.message||('Buscá '+id+' en Ventas.'),'advertencia');}
}
async function operate(action,p,data,dialog){
 if(locked()||!same(ctx)||vicoraBloquearEdicion())return;
 const req={p_negocio:ctx.business,p_accion:action,p_token:crypto.randomUUID(),p_id:p?.id_comanda||null,p_revision:p?.revision??null,p_datos:data};
 return send(req,dialog);
}
async function retry(){if(!busy&&pendiente&&same(ctx))return send(pendiente);}
async function send(req,dialog){
 const c=ctx;busy=true;savePending(req);if(dialog)dialog.querySelectorAll('button').forEach(b=>b.disabled=true);renderConfig();if(live(view))render(view);refreshLocks();
 try{
  const {data,error}=await c.client.rpc('vicora_comanda_operar',req);
  if(!same(c))return;
  if(error){
   // Excepción SQL explícita => la transacción se revirtió. Fallos de transporte => mismo token.
   if(/^(P0001|22...|23...|42501|40...)$/.test(String(error.code||''))){savePending(null);
    notify('No se registró el cambio',error.code==='23505'?'Ya existe una comanda abierta para esa mesa.':error.message,'advertencia');
   }else {notify('Respuesta no confirmada','Usá «Verificar operación». No generes otro pedido o venta.','advertencia');dialog?.close();}
   return;
  }
  if(data?.ok!==true){notify('Respuesta no confirmada','Verificá la misma operación.','advertencia');dialog?.close();return;}
  savePending(null);dialog?.close();
  if(req.p_accion==='CONFIGURAR'){cfg=data.habilitado===true;updateNav();notify('Configuración guardada',cfg?'Comandas habilitadas.':'Comandas deshabilitadas.','exito');}
  else if(req.p_accion==='COBRAR'&&data.id_venta){notify('Venta confirmada','Venta '+data.id_venta,'exito');if(live(view))await openSale(data.id_venta,!data.repetida);}
  else notify('Comanda actualizada','El cambio quedó registrado.','exito');
 }catch(err){if(same(c)){notify('Respuesta no confirmada','Verificá la operación antes de intentar otra.','advertencia');dialog?.close();}}
 finally{busy=false;if(same(c)){if(dialog?.open)dialog.querySelectorAll('button').forEach(b=>b.disabled=false);renderConfig();if(live(view)){render(view);refresh(view);}refreshLocks();}}
}
window.vicoraComandasInstalar=install;
window.vicoraMostrarComandas=show;
window.vicoraMostrarComandasConfig=showConfig;
})();
