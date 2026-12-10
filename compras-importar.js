/* VICORA: carga masiva de renglones en borradores de compras. */
'use strict';
const VI_COMPRA_IMPORT_MAX=1000;
let viCompraImportState=null;
function viCompraHeader(v){
 const k=viImportHeader(v);
 return ({cantidad_comprada:'cantidad',unidades:'cantidad',costo_unitario:'precio_compra',precio_unitario:'precio_compra',precio_de_compra_unitario:'precio_compra',costo_de_compra:'precio_compra'})[k]||k;
}
function viCompraReadCSV(text){
 for(const d of [';',',','\t']){
  try{const rows=viImportCSV(text,d);const h=rows[0]?.map(viCompraHeader)||[];if(['cantidad','precio_compra'].every(k=>h.includes(k))&&(h.includes('codigo')||h.includes('nombre')))return rows;}catch(e){if(d==='\t')throw e;}
 }
 throw Error('Se requieren cantidad, precio_compra y al menos una columna de identificación: código o nombre.');
}
function viCompraCents(q,p){
 const mills=BigInt(Math.round(q*1000)),cents=BigInt(Math.round(p*100));
 return (mills*cents+500n)/1000n;
}
function viCompraValidate(rows,catalog,existing){
 if(!rows.length||rows.length>VI_COMPRA_IMPORT_MAX+1)throw Error('Usá hasta 1.000 renglones por archivo.');
 const h=rows[0].map(viCompraHeader),required=['cantidad','precio_compra'];
 if(!required.every(k=>h.includes(k))||!['codigo','nombre'].some(k=>h.includes(k)))throw Error('Faltan columnas: cantidad, precio_compra o identificación por código/nombre.');
 if([...required,'codigo','nombre'].some(k=>h.filter(x=>x===k).length>1))throw Error('Hay columnas repetidas.');
 const codes=new Map(),names=new Map();
 const add=(map,key,p)=>{if(!key)return;const list=map.get(key)||[];list.push(p);map.set(key,list);};
 for(const p of catalog){add(codes,String(p.codigo??'').trim().toLowerCase(),p);add(names,viImportNorm(p.nombre),p);}
 const present=new Set(existing.map(l=>l.id_producto)),seen=new Set(),entries=[];
 let total=existing.reduce((sum,l)=>sum+viCompraCents(Number(l.cantidad),Number(l.precio_compra)),0n);
 for(let i=1;i<rows.length;i++){
  const r=rows[i];if(!r.some(x=>String(x??'').trim()))continue;
  const get=k=>r[h.indexOf(k)]??'',raw=get('codigo'),code=String(raw).trim();
  const e={fila:i+1,codigo:code.slice(0,250),nombre:String(get('nombre')).slice(0,250),error:'',data:null};
  try{
   if(typeof raw==='object'||code.length>250||/[\u0000-\u001f]/.test(code)||typeof raw==='number'&&(!Number.isSafeInteger(raw)||raw<0||String(raw).length>15))throw Error('Código inválido. Usá código como texto.');
   const rawName=get('nombre'),name=String(rawName).trim();
   if(typeof rawName==='object'||name.length>250||/[\u0000-\u001f]/.test(name))throw Error('Nombre inválido.');
   if(!code&&!name)throw Error('Ingresá el código o el nombre exacto del producto.');
   // Un código informado siempre manda: nunca usar el nombre como alternativa a un código incorrecto.
   const ps=(code?codes.get(code.toLowerCase()):names.get(viImportNorm(name)))||[];
   if(!ps.length)throw Error('No existe en Productos. Registralo primero o revisá '+(code?'el código.':'el nombre exacto.'));
   if(ps.length!==1)throw Error(code?'Código ambiguo en el catálogo.':'Nombre ambiguo: hay varios productos con ese nombre. Indicá el código.');
   const p=ps[0];e.nombre=p.nombre;
   if(p.estado!=='ACTIVO')throw Error('Producto inactivo.');
   if(present.has(p.id_producto))throw Error('Ya está en este borrador. Revisá el detalle antes de importar.');
   if(seen.has(p.id_producto))throw Error('Producto repetido en el archivo. Unificá las cantidades.');
   const rq=get('cantidad'),rp=get('precio_compra');
   if(typeof rq==='object'||typeof rp==='object'||String(rq).trim()===''||String(rp).trim()==='')throw Error('Cantidad y precio obligatorios, sin fórmulas.');
   const q=viImportNumber(rq,3),price=viImportNumber(rp,2);
   if(q<=0||q>999999999||price>999999999)throw Error('Cantidad o precio fuera de rango.');
   const cents=viCompraCents(q,price);
   if(cents>99999999999999n||total+cents>99999999999999n)throw Error('El importe excede el límite de la compra.');
   e.data={id_producto:p.id_producto,cantidad:q,precio_compra:price,subtotal:Number(cents)/100};
   total+=cents;seen.add(p.id_producto);
  }catch(err){e.error=String(err.message||err);}
  entries.push(e);
 }
 if(!entries.length)throw Error('No hay productos para importar.');
 return entries;
}
// Solo se ofrecen altas para filas realmente nuevas; los errores de identidad
// (código incorrecto, nombre ambiguo, inactivos) nunca se resuelven automáticamente.
function viCompraPlan(rows,catalog,lines){
 const base=viCompraValidate(rows,catalog,lines),virtual=[],codes=new Set(catalog.map(p=>String(p.codigo??'').trim().toLowerCase()).filter(Boolean)),names=new Set(catalog.map(p=>viImportNorm(p.nombre)));
 for(const e of base){
  if(!e.error.startsWith('No existe en Productos.'))continue;
  const code=e.codigo.trim(),name=e.nombre.trim(),key=viImportNorm(name);
  if(!name||names.has(key)||code&&codes.has(code.toLowerCase()))continue;
  virtual.push({id_producto:'\u0000nuevo:'+e.fila,codigo:code,nombre:name,estado:'ACTIVO'});
  names.add(key);if(code)codes.add(code.toLowerCase());
 }
 const entries=viCompraValidate(rows,[...catalog,...virtual],lines);
 const pending=entries.filter(e=>!e.error&&virtual.some(p=>p.id_producto===e.data?.id_producto)).map(e=>({fila:e.fila,codigo:e.codigo.trim(),nombre:e.nombre,precio_compra:e.data.precio_compra}));
 return {entries,pending};
}
function viCompraBuildProducts(pending,fields,catalog,units,ivaOptions){
 const rows=[VI_IMPORT_HEADERS],ivas=[];
 for(const p of pending){
  const f=fields[p.fila];
  if(!f||String(f.precio_venta??'').trim()==='')throw Error('Indicá el precio de venta final de la fila '+p.fila+'.');
  if(f.iva_fiscal&&!ivaOptions.includes(f.iva_fiscal))throw Error('Tratamiento de IVA no permitido en fila '+p.fila+'.');
  rows.push([p.codigo,p.nombre,'',f.categoria??'','',f.unidad_medida??'Unidad','',p.precio_compra,f.precio_venta,0,0]);ivas.push(f.iva_fiscal||'');
 }
 const validated=viImportValidate(rows,catalog,units);
 const bad=validated.find(e=>e.error);if(bad)throw Error('Producto nuevo: '+bad.error);
 return validated.map((e,i)=>({...e.data,...(ivas[i]?{iva_fiscal:ivas[i]}:{}),stock:0,estado:'ACTIVO'}));
}
async function viCompraFiscalRI(biz){
 try{
  const r=await db.from('vicora_arca_solicitudes_comercio').select('condicion_iva').eq('id_negocio',biz).maybeSingle();
  return !r.error&&perfil.id_negocio===biz&&r.data?.condicion_iva==='RI';
 }catch(_){return false;}
}
function viCompraRender(s){
 const status=$('viCompraStatus'),preview=$('viCompraPreview'),btn=$('viCompraSave'),register=$('viCompraRegister'),panel=$('viCompraNew');
 const entries=s.entries,pending=s.pending,byRow=new Set(pending.map(p=>p.fila));
 const good=entries.filter(e=>!e.error),bad=entries.length-good.length;
 const total=good.reduce((sum,e)=>sum+viCompraCents(e.data.cantidad,e.data.precio_compra),0n);
 status.textContent=(good.length-pending.length)+' encontrados · '+pending.length+' nuevos · '+bad+' con errores · Total a agregar: '+compraMoney(Number(total)/100)+(bad?'. Corregí el archivo antes de continuar.':'');
 preview.innerHTML='<table class="vi-client-table"><thead><tr><th>Fila</th><th>Código</th><th>Producto</th><th>Cantidad</th><th>Costo</th><th>Subtotal</th><th>Estado</th></tr></thead><tbody>'+[...entries.filter(e=>e.error),...good].slice(0,100).map(e=>'<tr><td>'+e.fila+'</td><td>'+compraEsc(e.codigo)+'</td><td>'+compraEsc(e.nombre)+'</td><td>'+compraEsc(e.data?.cantidad??'—')+'</td><td>'+compraEsc(e.data?compraMoney(e.data.precio_compra):'—')+'</td><td>'+compraEsc(e.data?compraMoney(e.data.subtotal):'—')+'</td><td>'+compraEsc(e.error||(byRow.has(e.fila)?'Nuevo producto':'Válido'))+'</td></tr>').join('')+'</tbody></table>'+(entries.length>100?'<p>Hasta 100 filas, con errores primero. Se validaron todas.</p>':'');
 panel.innerHTML=pending.length?'<h4>Registrar productos faltantes</h4><p>Completá los datos de los nuevos productos. El precio de venta es final (IVA incluido si corresponde). Se darán de alta con stock 0. El alta es independiente de agregar el detalle y confirmar la compra.</p><div style="max-height:400px;overflow:auto">'+pending.map(p=>'<fieldset style="margin:10px 0;padding:10px" data-nuevo-fila="'+p.fila+'"><legend>'+compraEsc(p.nombre)+' — '+compraEsc(p.codigo||'Sin código')+'</legend><p>Costo unitario: '+compraEsc(compraMoney(p.precio_compra))+'</p><div class="vi-prov-fields"><label>Categoría<input data-campo="categoria" maxlength="250"></label><label>Unidad de medida<select data-campo="unidad_medida">'+PRODUCTOS_UNIDADES.map(u=>'<option value="'+compraEsc(u)+'">'+compraEsc(u)+'</option>').join('')+'</select></label><label>Precio de venta final *<input data-campo="precio_venta" inputmode="decimal" placeholder="Ej.: 1500,00" required></label>'+(s.ri?'<label>Tratamiento de IVA (opcional)<select data-campo="iva_fiscal">'+VICORA_IVA_PRODUCTOS.map(([k,t])=>'<option value="'+compraEsc(k)+'">'+compraEsc(t)+'</option>').join('')+'</select></label>':'')+'</div></fieldset>').join('')+'</div>':'';
 register.hidden=!pending.length;register.disabled=bad>0||!pending.length;btn.disabled=bad>0||!good.length||pending.length>0;
}
async function viCompraRegisterMissing(){
 const s=viCompraImportState,status=$('viCompraStatus'),panel=$('comprasModal'),newPanel=$('viCompraNew');
 if(!s||s.busy||!s.pending?.length||s.entries.some(e=>e.error)||!status||!panel||!newPanel||vicoraBloquearEdicion())return;
 const fields={};
 for(const el of newPanel.querySelectorAll('[data-nuevo-fila]')){
  const f={};for(const input of el.querySelectorAll('[data-campo]'))f[input.dataset.campo]=input.value;
  fields[el.dataset.nuevoFila]=f;
 }
 const controls=Array.from(panel.querySelectorAll('button,input,select,textarea')).map(el=>[el,el.disabled]);
 s.busy=true;for(const [el] of controls)el.disabled=true;
 let attempted=false,next=null;
 const assertSession=()=>{if(!status.isConnected||viCompraImportState!==s||perfil.id_negocio!==s.biz||compraSeleccionada?.id_compra!==s.id)throw Error('La compra o sesión cambió.');};
 try{
  assertSession();
  if(!await confirmarVicora('Registrar productos faltantes','¿Registrar '+s.pending.length+' productos nuevos con stock 0? Se guardarán en Productos aunque después no agregues o confirmes la compra.'))return;
  assertSession();await vicoraExigirSuscripcionVigente();
  const {lines,catalog}=await viCompraSnapshot(s.biz,s.id);
  const plan=viCompraPlan(s.rows,catalog,lines);
  if(JSON.stringify(plan.entries)!==JSON.stringify(s.entries)||JSON.stringify(plan.pending)!==JSON.stringify(s.pending))throw Error('El catálogo o borrador cambió. Volvé a seleccionar el archivo.');
  const ri=await viCompraFiscalRI(s.biz);
  const payload=viCompraBuildProducts(plan.pending,fields,catalog,PRODUCTOS_UNIDADES,ri?VICORA_IVA_PRODUCTOS.map(([k])=>k):[]).map(p=>({...p,id_negocio:s.biz}));
  assertSession();await vicoraExigirSuscripcionVigente();assertSession();
  status.textContent='Registrando productos nuevos con stock 0...';attempted=true;
  const {data,error}=await db.from('productos').insert(payload).select('id_negocio,id_producto,codigo,nombre,estado');
  if(error)throw error;
  if(!Array.isArray(data)||data.length!==payload.length||data.some(p=>p.id_negocio!==s.biz||p.estado!=='ACTIVO'))throw Error('No se pudo verificar el alta completa.');
  assertSession();
  const fresh=await viCompraSnapshot(s.biz,s.id);
  const verified=viCompraValidate(s.rows,fresh.catalog,fresh.lines),newIds=new Set(data.map(p=>p.id_producto)),pendingRows=new Set(s.pending.map(p=>p.fila));
  if(verified.length!==s.entries.length||verified.some((e,i)=>e.error||e.fila!==s.entries[i].fila||e.data.cantidad!==s.entries[i].data.cantidad||e.data.precio_compra!==s.entries[i].data.precio_compra||(pendingRows.has(e.fila)?!newIds.has(e.data.id_producto):e.data.id_producto!==s.entries[i].data.id_producto)))throw Error('Los productos se guardaron, pero cambió el catálogo o borrador. Revisá y volvé a cargar el archivo.');
  assertSession();next={rows:s.rows,entries:verified,pending:[],ri,biz:s.biz,id:s.id,busy:false};
 }catch(e){
  if(attempted){viCompraImportState=null;if(status.isConnected)status.textContent='El alta puede haber quedado guardada con stock 0. Volvé a cargar el archivo y revisá el catálogo antes de reintentar. '+String(e.message||e);}
  else if(status.isConnected)status.textContent='No se registraron productos. '+String(e.message||e);
 }finally{
  s.busy=false;for(const [el,disabled] of controls)if(el.isConnected)el.disabled=disabled;
  if(next&&status.isConnected){viCompraImportState=next;viCompraRender(next);status.textContent='Productos registrados con stock 0. Revisá y pulsá Agregar al borrador. El stock no cambió.';}
  else if(attempted&&status.isConnected){$('viCompraRegister').disabled=true;$('viCompraSave').disabled=true;}
 }
}
function viCompraTemplate(){
 const bytes=viImportTemplateBytes('compras');
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const a=document.createElement('a');a.href=url;a.download='VICORA_Plantilla_Compras.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function viCompraSnapshot(biz,id){
 await compraAcceso();
 if(perfil.id_negocio!==biz)throw Error('La sesión cambió.');
 const {data,error}=await db.from('compras').select('id_negocio,id_compra,estado').eq('id_negocio',biz).eq('id_compra',id).single();
 if(error)throw error;
 if(!data||data.id_negocio!==biz||data.id_compra!==id||data.estado!=='BORRADOR')throw Error('La compra ya no está en borrador.');
 const [lines,catalog]=await Promise.all([compraLeerDetalle(biz,id),compraLeerTabla('productos','id_negocio,id_producto,codigo,nombre,precio_compra,unidad_medida,stock,estado')]);
 if(perfil.id_negocio!==biz||catalog.some(p=>p.id_negocio!==biz))throw Error('La sesión cambió.');
 return {lines,catalog};
}
// Mientras la importación está abierta, ningún control externo debe reemplazarla.
function viCompraLockOutside(modal,section){
 const footer=modal.querySelector('.vi-prov-dialog > .vi-prov-footer');
 const display=footer?.style.display;
 const controls=Array.from(modal.querySelectorAll('button,input,select,textarea'))
  .filter(el=>!section.contains(el)).map(el=>[el,el.disabled]);
 for(const [el] of controls)el.disabled=true;
 if(footer)footer.style.display='none';
 return ()=>{
  for(const [el,disabled] of controls)if(el.isConnected)el.disabled=disabled;
  if(footer?.isConnected)footer.style.display=display;
 };
}
function viCompraImportOpen(){
 if(vicoraBloquearEdicion())return;
 const c=compraSeleccionada,el=$('compraAgregarContenedor');
 if(!el||!c||c.estado!=='BORRADOR'||c.id_negocio!==perfil.id_negocio||el.querySelector('#viCompraFile'))return;
 viCompraImportState=null;
 el.innerHTML='<section style="background:#f8fafc;border:1px solid #dbe3ec;border-radius:12px;padding:15px"><h3>Importar productos de la compra desde Excel</h3><p class="vi-muted">Importá productos activos por código o nombre exacto. Hasta 1.000 renglones, XLSX o CSV, máximo 8 MB. Si hay productos realmente nuevos, podrás completar sus datos y registrarlos con stock inicial 0 desde esta pantalla. Los productos repetidos deben unificarse; no se agregan productos ya presentes en este borrador.</p><p class="vi-muted">Si informás el código, se buscará por código. Si está vacío, se buscará por nombre exacto (sin distinguir tildes ni mayúsculas). Si hay más de una coincidencia, se rechazará la fila. Indicá cantidad y costo unitario sin fórmulas. El stock solo cambia al confirmar la compra.</p><button type="button" class="vi-client-btn alt" id="viCompraTemplate">Descargar plantilla Excel</button><label style="display:block;margin:12px 0">Archivo <input id="viCompraFile" type="file" accept=".xlsx,.csv"></label><p id="viCompraStatus" role="status">Seleccioná un archivo para revisar.</p><div id="viCompraPreview" style="max-height:300px;overflow:auto"></div><div id="viCompraNew"></div><p style="margin-top:14px;font-weight:600;color:#1e40af">Para guardar los productos de este archivo en la compra, pulsá Agregar al borrador. Si no querés continuar, pulsá Cancelar.</p><div class="vi-prov-footer"><button type="button" class="vi-client-btn alt" id="viCompraRegister" hidden disabled>Registrar productos faltantes</button><button type="button" class="vi-client-btn alt" id="viCompraCancel">Cancelar</button><button type="button" class="vi-client-btn" id="viCompraSave" disabled>Agregar al borrador</button></div></section>';
 const unlock=viCompraLockOutside($('comprasModal'),el);
 $('viCompraTemplate').onclick=viCompraTemplate;
 $('viCompraCancel').onclick=()=>{viCompraImportState=null;el.innerHTML='';unlock();};
 $('viCompraFile').onchange=viCompraImportLoad;
 $('viCompraSave').onclick=viCompraImportSave;
 $('viCompraRegister').onclick=viCompraRegisterMissing;
}
async function viCompraImportLoad(){
 const fileEl=$('viCompraFile'),file=fileEl?.files?.[0],status=$('viCompraStatus'),preview=$('viCompraPreview'),btn=$('viCompraSave'),c=compraSeleccionada;
 if(!file||!status||!btn||!c)return;
 const biz=c.id_negocio,id=c.id_compra;
 viCompraImportState=null;btn.disabled=true;fileEl.disabled=true;preview.innerHTML='';$('viCompraNew').innerHTML='';$('viCompraRegister').hidden=true;$('viCompraRegister').disabled=true;status.textContent='Validando archivo...';
 try{
  if(file.size>VI_IMPORT_BYTES)throw Error('Máximo 8 MB.');
  const rows=/\.xlsx$/i.test(file.name)?await viImportXLSX(await file.arrayBuffer()):/\.csv$/i.test(file.name)?viCompraReadCSV(await file.text()):(()=>{throw Error('Usá XLSX o CSV.');})();
  await vicoraExigirSuscripcionVigente();
  const {lines,catalog}=await viCompraSnapshot(biz,id);
  if(!status.isConnected||compraSeleccionada?.id_compra!==id||perfil.id_negocio!==biz)return;
  const plan=viCompraPlan(rows,catalog,lines),ri=plan.pending.length?await viCompraFiscalRI(biz):false;
  if(!status.isConnected||compraSeleccionada?.id_compra!==id||perfil.id_negocio!==biz)return;
  viCompraImportState={rows,...plan,ri,biz,id,busy:false};
  viCompraRender(viCompraImportState);
 }catch(e){if(status.isConnected)status.textContent='No se pudo revisar: '+String(e.message||e);}
 finally{if(fileEl.isConnected)fileEl.disabled=false;}
}
async function viCompraImportSave(){
 const s=viCompraImportState,status=$('viCompraStatus'),btn=$('viCompraSave');
 if(!s||s.busy||!btn||s.pending?.length||s.entries.some(e=>e.error)||vicoraBloquearEdicion())return;
 const panel=$('comprasModal'),controls=Array.from(panel.querySelectorAll('button,input,select,textarea')).map(el=>[el,el.disabled]);
 s.busy=true;for(const [el] of controls)el.disabled=true;
 let attempted=false;
 try{
  if(!await confirmarVicora('Agregar al borrador','¿Agregar '+s.entries.length+' renglones? No se modifica el stock ni se registra ningún pago.'))return;
  if(!status.isConnected||perfil.id_negocio!==s.biz||compraSeleccionada?.id_compra!==s.id)throw Error('La compra o sesión cambió.');
  await vicoraExigirSuscripcionVigente();
  const {lines,catalog}=await viCompraSnapshot(s.biz,s.id);
  const entries=viCompraValidate(s.rows,catalog,lines);
  if(entries.length!==s.entries.length||entries.some(e=>e.error)||entries.some((e,i)=>JSON.stringify(e.data)!==JSON.stringify(s.entries[i].data)))throw Error('El catálogo o borrador cambió. Volvé a seleccionar el archivo.');
  if(!status.isConnected||perfil.id_negocio!==s.biz||compraSeleccionada?.id_compra!==s.id)throw Error('La compra o sesión cambió.');
  const last=lines.reduce((m,l)=>Math.max(m,Number(l.numero_linea)),0);
  if(last+entries.length>2147483647)throw Error('Límite de numeración de renglones.');
  const payload=entries.map((e,i)=>({...e.data,id_negocio:s.biz,id_compra:s.id,numero_linea:last+i+1}));
  status.textContent='Agregando renglones...';attempted=true;
  const {error}=await db.from('compras_detalle').insert(payload);
  if(error)throw error;
  viCompraImportState=null;
  compraAviso('Importación completada',payload.length+' productos agregados al borrador. El stock no cambió.','exito');
  if(status.isConnected&&perfil.id_negocio===s.biz&&compraSeleccionada?.id_compra===s.id)await abrirCompraDetalle(s.id);
 }catch(e){viCompraImportState=null;if(status.isConnected)status.textContent=(attempted?'No se pudo confirmar el resultado. Cerrá y volvé a abrir la compra antes de reintentar. ':'No se importaron renglones. ')+String(e.message||e);}
 finally{s.busy=false;for(const [el,disabled] of controls)if(el.isConnected)el.disabled=disabled;if(btn.isConnected)btn.disabled=viCompraImportState!==s;}
}
