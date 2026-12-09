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
function viCompraImportOpen(){
 if(vicoraBloquearEdicion())return;
 const c=compraSeleccionada,el=$('compraAgregarContenedor');
 if(!el||!c||c.estado!=='BORRADOR'||c.id_negocio!==perfil.id_negocio)return;
 viCompraImportState=null;
 el.innerHTML='<section style="background:#f8fafc;border:1px solid #dbe3ec;border-radius:12px;padding:15px"><h3>Importar productos de la compra desde Excel</h3><p class="vi-muted">Usá productos existentes y activos, identificados por código o nombre exacto. Hasta 1.000 renglones, XLSX o CSV, máximo 8 MB. Si falta un producto, registralo primero en Productos (stock inicial 0 si la mercadería ingresará con esta compra). Los productos repetidos deben unificarse; no se agregan productos ya presentes en este borrador.</p><p class="vi-muted">Si informás el código, se buscará por código. Si está vacío, se buscará por nombre exacto (sin distinguir tildes ni mayúsculas). Si hay más de una coincidencia, se rechazará la fila. Indicá cantidad y costo unitario sin fórmulas. El stock solo cambia al confirmar la compra.</p><button type="button" class="vi-client-btn alt" id="viCompraTemplate">Descargar plantilla Excel</button><label style="display:block;margin:12px 0">Archivo <input id="viCompraFile" type="file" accept=".xlsx,.csv"></label><p id="viCompraStatus" role="status">Seleccioná un archivo para revisar.</p><div id="viCompraPreview" style="max-height:300px;overflow:auto"></div><div class="vi-prov-footer"><button type="button" class="vi-client-btn alt" id="viCompraCancel">Cancelar</button><button type="button" class="vi-client-btn" id="viCompraSave" disabled>Agregar al borrador</button></div></section>';
 $('viCompraTemplate').onclick=viCompraTemplate;
 $('viCompraCancel').onclick=()=>{viCompraImportState=null;el.innerHTML='';};
 $('viCompraFile').onchange=viCompraImportLoad;
 $('viCompraSave').onclick=viCompraImportSave;
}
async function viCompraImportLoad(){
 const fileEl=$('viCompraFile'),file=fileEl?.files?.[0],status=$('viCompraStatus'),preview=$('viCompraPreview'),btn=$('viCompraSave'),c=compraSeleccionada;
 if(!file||!status||!btn||!c)return;
 const biz=c.id_negocio,id=c.id_compra;
 viCompraImportState=null;btn.disabled=true;fileEl.disabled=true;preview.innerHTML='';status.textContent='Validando archivo...';
 try{
  if(file.size>VI_IMPORT_BYTES)throw Error('Máximo 8 MB.');
  const rows=/\.xlsx$/i.test(file.name)?await viImportXLSX(await file.arrayBuffer()):/\.csv$/i.test(file.name)?viCompraReadCSV(await file.text()):(()=>{throw Error('Usá XLSX o CSV.');})();
  await vicoraExigirSuscripcionVigente();
  const {lines,catalog}=await viCompraSnapshot(biz,id);
  if(!status.isConnected||compraSeleccionada?.id_compra!==id||perfil.id_negocio!==biz)return;
  const entries=viCompraValidate(rows,catalog,lines),good=entries.filter(e=>!e.error),bad=entries.length-good.length;
  const total=good.reduce((s,e)=>s+viCompraCents(e.data.cantidad,e.data.precio_compra),0n);
  viCompraImportState={rows,entries,biz,id,busy:false};
  status.textContent=good.length+' válidos · '+bad+' con errores · Total a agregar: '+compraMoney(Number(total)/100)+(bad?'. Corregí el archivo antes de continuar.':'');
  preview.innerHTML='<table class="vi-client-table"><thead><tr><th>Fila</th><th>Código</th><th>Producto</th><th>Cantidad</th><th>Costo</th><th>Subtotal</th><th>Estado</th></tr></thead><tbody>'+[...entries.filter(e=>e.error),...good].slice(0,100).map(e=>'<tr><td>'+e.fila+'</td><td>'+compraEsc(e.codigo)+'</td><td>'+compraEsc(e.nombre)+'</td><td>'+compraEsc(e.data?.cantidad??'—')+'</td><td>'+compraEsc(e.data?compraMoney(e.data.precio_compra):'—')+'</td><td>'+compraEsc(e.data?compraMoney(e.data.subtotal):'—')+'</td><td>'+compraEsc(e.error||'Válido')+'</td></tr>').join('')+'</tbody></table>'+(entries.length>100?'<p>Hasta 100 filas, con errores primero. Se validaron todas.</p>':'');
  btn.disabled=bad>0||!good.length;
 }catch(e){if(status.isConnected)status.textContent='No se pudo revisar: '+String(e.message||e);}
 finally{if(fileEl.isConnected)fileEl.disabled=false;}
}
async function viCompraImportSave(){
 const s=viCompraImportState,status=$('viCompraStatus'),btn=$('viCompraSave');
 if(!s||s.busy||!btn||s.entries.some(e=>e.error)||vicoraBloquearEdicion())return;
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
