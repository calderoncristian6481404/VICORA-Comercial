/* VICORA: importación local de catálogos. Sin dependencias externas. */
'use strict';
const VI_IMPORT_HEADERS=['codigo','nombre','descripcion','categoria','marca','unidad_medida','unidad','precio_compra','precio_venta','stock','stock_minimo'];
const VI_IMPORT_MAX=5000;
const VI_IMPORT_BYTES=8*1024*1024;
let viImportState=null;
function viImportNorm(v){return String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();}
function viImportHeader(v){
 const k=viImportNorm(v).replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
 return ({codigo_de_barras:'codigo',codigo_comercial:'codigo',producto:'nombre',nombre_del_producto:'nombre',presentacion:'unidad',precio_de_compra:'precio_compra',precio_de_venta:'precio_venta',precio_venta_final:'precio_venta',stock_inicial:'stock',unidad_de_medida:'unidad_medida',stock_minimo:'stock_minimo'})[k]||k;
}
function viImportCSV(text,delim){
 const out=[];let row=[],v='',q=false,closed=false;
 text=String(text).replace(/^\uFEFF/,'');
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(q){if(c==='"'){if(text[i+1]==='"'){v+='"';i++;}else{q=false;closed=true;}}else v+=c;continue;}
  if(c===delim||c==='\n'||c==='\r'){
   row.push(v);v='';closed=false;
   if(c!==delim){if(c==='\r'&&text[i+1]==='\n')i++;out.push(row);row=[];if(out.length>VI_IMPORT_MAX+1)throw Error('Máximo 5.000 filas por archivo.');}
   if(row.length>50)throw Error('Demasiadas columnas.');
  }else if(c==='"'&&!v&&!closed)q=true;
  else{if(closed||c==='"')throw Error('CSV con comillas incorrectas.');v+=c;}
 }
 if(q)throw Error('CSV con comillas sin cerrar.');
 if(row.length||v||closed){row.push(v);out.push(row);}
 if(out.length>VI_IMPORT_MAX+1)throw Error('Máximo 5.000 filas por archivo.');
 return out;
}
function viImportReadCSV(text, columnaRequerida='nombre'){
 for(const d of [';',',','\t']){
  try{const rows=viImportCSV(text,d);if(rows[0]?.map(viImportHeader).includes(columnaRequerida)&&rows[0].length>1)return rows;}catch(e){if(d==='\t')throw e;}
 }
 throw Error('No se reconoció el encabezado del CSV. Usá la plantilla de VICORA.');
}
function viImportNumber(value,scale){
 const s=String(value??'').trim().replace(',','.');
 if(!s)return 0;
 if(!/^\d+(?:\.\d+)?$/.test(s))throw Error('Número inválido: '+s.slice(0,40));
 const [ent,dec='']=s.split('.');
 if(ent.replace(/^0+/,'').length>14-scale||dec.length>scale)throw Error('Número fuera de rango o con demasiados decimales.');
 const n=Number(s);if(!Number.isFinite(n)||n<0)throw Error('Número inválido.');
 return n;
}
function viImportValidate(rows,existing,units){
 if(!rows.length)throw Error('El archivo está vacío.');
 if(rows[0].some(x=>typeof x==='object'&&x!==null))throw Error('El encabezado no debe contener fórmulas.');
 const headers=rows[0].map(viImportHeader);
 if(!headers.includes('nombre'))throw Error('Falta la columna nombre.');
 const used=headers.filter(x=>VI_IMPORT_HEADERS.includes(x));
 if(new Set(used).size!==used.length)throw Error('Hay columnas repetidas.');
 if(rows.length>VI_IMPORT_MAX+1)throw Error('Máximo 5.000 filas por archivo.');
 const codes=new Set(existing.map(p=>String(p.codigo??'').trim().toLowerCase()).filter(Boolean));
 const names=new Set(existing.filter(p=>!String(p.codigo??'').trim()).map(p=>viImportNorm(p.nombre)));
 const entries=[];
 for(let i=1;i<rows.length;i++){
  const r=rows[i];if(!r.some(x=>String(x??'').trim()))continue;
  const get=k=>r[headers.indexOf(k)]??'';
  const data={};let error='';
  try{
   for(const k of ['codigo','nombre','descripcion','categoria','marca','unidad_medida','unidad']){
    const raw=get(k);if(typeof raw==='object')throw Error('No se admiten fórmulas ni valores especiales.');
    if(k==='codigo'&&typeof raw==='number'&&(!Number.isSafeInteger(raw)||raw<0||String(raw).length>15))throw Error('Código numérico no seguro; guardalo como texto.');
    const s=String(raw).trim();if(s.length>250||/[\u0000-\u001f]/.test(s))throw Error('Texto inválido o demasiado largo en '+k+'.');
    data[k]=s;
   }
   if(!data.nombre)throw Error('Nombre obligatorio.');
   data.unidad_medida=units.find(u=>viImportNorm(u)===viImportNorm(data.unidad_medida||'Unidad'));
   if(!data.unidad_medida)throw Error('Unidad de medida no reconocida.');
   for(const k of ['precio_compra','precio_venta','stock','stock_minimo']){const raw=get(k);if(typeof raw==='object')throw Error('No se admiten fórmulas ni valores especiales.');data[k]=viImportNumber(raw,k.startsWith('precio')?2:3);}
   const code=data.codigo.toLowerCase(),name=viImportNorm(data.nombre);
   if(code?codes.has(code):names.has(name))throw Error(code?'Código repetido en el archivo o catálogo.':'Nombre repetido sin código.');
   if(code)codes.add(code);else names.add(name);
  }catch(e){error=String(e.message||e);}
  entries.push({fila:i+1,data,error,nombre:String(get('nombre')??'').slice(0,250),codigo:String(get('codigo')??'').slice(0,250)});
 }
 if(!entries.length)throw Error('No hay productos para importar.');
 return entries;
}
/* ZIP XLSX limitado: directorio central, sin rutas externas, sin macros,
   con límites de tamaño y descompresión nativa. No evalúa fórmulas. */
const viImportDecode=new TextDecoder('utf-8',{fatal:true});
function viImportZip(buffer){
 const b=new Uint8Array(buffer),v=new DataView(buffer);
 if(b.length<22||b.length>VI_IMPORT_BYTES)throw Error('Archivo XLSX inválido o demasiado grande.');
 let end=-1;
 for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(v.getUint32(i,true)===0x06054b50&&i+22+v.getUint16(i+20,true)===b.length){end=i;break;}
 if(end<0||v.getUint16(end+4,true)||v.getUint16(end+6,true))throw Error('ZIP XLSX no compatible.');
 const count=v.getUint16(end+10,true),size=v.getUint32(end+12,true),offset=v.getUint32(end+16,true);
 if(count>300||offset+size>end)throw Error('Archivo XLSX demasiado complejo.');
 const files=new Map();let p=offset,total=0;
 for(let i=0;i<count;i++){
  if(p+46>offset+size||v.getUint32(p,true)!==0x02014b50)throw Error('Directorio XLSX inválido.');
  const flags=v.getUint16(p+8,true),method=v.getUint16(p+10,true),packed=v.getUint32(p+20,true),raw=v.getUint32(p+24,true),n=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true),local=v.getUint32(p+42,true);
  if(p+46+n+extra+comment>offset+size||flags&1||![0,8].includes(method)||raw>16*1024*1024)throw Error('Archivo XLSX no compatible.');
  const name=viImportDecode.decode(b.subarray(p+46,p+46+n));
  if(files.has(name)||name.includes('..')||name.startsWith('/')||name.includes('\\'))throw Error('Ruta XLSX inválida.');
  total+=raw;if(total>32*1024*1024)throw Error('Archivo XLSX demasiado grande al descomprimir.');
  if(local+30>offset||v.getUint32(local,true)!==0x04034b50||v.getUint16(local+8,true)!==method)throw Error('Entrada XLSX inválida.');
  const start=local+30+v.getUint16(local+26,true)+v.getUint16(local+28,true);
  if(start+packed>offset)throw Error('Entrada XLSX fuera de límites.');
  files.set(name,{start,packed,raw,method});p+=46+n+extra+comment;
 }
 return async name=>{
  const f=files.get(name);if(!f)throw Error('Falta una parte del archivo XLSX: '+name);
  let bytes=b.subarray(f.start,f.start+f.packed);
  if(f.method===8){
   if(typeof DecompressionStream==='undefined')throw Error('Este navegador no admite XLSX. Usá Chrome actualizado o CSV.');
   const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
   const chunks=[];let total=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>f.raw||total>16*1024*1024)throw Error('XLSX excede el tamaño declarado.');chunks.push(value);}}
   finally{await reader.cancel().catch(()=>{});}
   bytes=new Uint8Array(total);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length;}
  }
  if(bytes.length!==f.raw)throw Error('Tamaño XLSX inválido.');
  return viImportDecode.decode(bytes);
 };
}
function viImportXML(text){
 if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('XML no compatible.');
 const doc=new DOMParser().parseFromString(text,'application/xml');
 if(doc.getElementsByTagName('parsererror').length)throw Error('XML de Excel inválido.');
 return doc;
}
function viImportTags(node,name){return Array.from(node.getElementsByTagNameNS('*',name));}
function viImportText(node){return viImportTags(node,'t').map(t=>t.textContent).join('');}
async function viImportXLSX(buffer){
 const get=viImportZip(buffer);
 const wb=viImportXML(await get('xl/workbook.xml'));
 const sheet=viImportTags(wb,'sheet')[0];if(!sheet)throw Error('No hay hojas en el archivo.');
 const relId=sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')||sheet.getAttribute('r:id');
 const rels=viImportXML(await get('xl/_rels/workbook.xml.rels'));
 const rel=viImportTags(rels,'Relationship').find(r=>r.getAttribute('Id')===relId);
 if(!rel||rel.getAttribute('TargetMode')==='External')throw Error('Hoja XLSX no compatible.');
 const target=rel.getAttribute('Target')||'';
 const path=target.startsWith('/')?target.slice(1):'xl/'+target;
 if(!/^xl\/worksheets\/[^/]+\.xml$/.test(path))throw Error('Ruta de hoja no compatible.');
 let shared=[];
 const sr=viImportTags(rels,'Relationship').find(r=>(r.getAttribute('Type')||'').endsWith('/sharedStrings'));
 if(sr){const t=sr.getAttribute('Target')||'';if(sr.getAttribute('TargetMode')==='External'||!['sharedStrings.xml','/xl/sharedStrings.xml'].includes(t))throw Error('Cadenas XLSX no compatibles.');shared=viImportTags(viImportXML(await get('xl/sharedStrings.xml')),'si').map(viImportText);}
 const doc=viImportXML(await get(path)),rows=[];
 for(const row of viImportTags(doc,'row')){
  const rn=Number(row.getAttribute('r'));if(!Number.isInteger(rn)||rn<1||rn>VI_IMPORT_MAX+1)throw Error('Máximo 5.000 filas de productos.');
  if(rows[rn-1])throw Error('Fila XLSX duplicada.');
  const values=[];
  for(const cell of viImportTags(row,'c')){
   const ref=/^([A-Z]+)(\d+)$/.exec(cell.getAttribute('r')||'');
   if(!ref||Number(ref[2])!==rn)throw Error('Celda XLSX inválida.');
   let col=0;for(const ch of ref[1])col=col*26+ch.charCodeAt(0)-64;
   const t=cell.getAttribute('t'),v=viImportTags(cell,'v')[0]?.textContent??'';
   const formula=viImportTags(cell,'f').length>0;
   if(!v&&!formula&&t!=='inlineStr')continue;
   if(col>50)throw Error('Máximo 50 columnas en el archivo.');
   if(formula){values[col-1]={formula:true};continue;}
   if(t==='inlineStr')values[col-1]=viImportText(cell);
   else if(t==='s'){const n=Number(v);if(!Number.isInteger(n)||n<0||n>=shared.length)throw Error('Texto XLSX inválido.');values[col-1]=shared[n];}
   else if(t==='str')values[col-1]=v;
   else if(t==='n'||!t){const n=Number(v);values[col-1]=Number.isFinite(n)?n:{invalid:true};}
   else values[col-1]={invalid:true};
  }
  rows[rn-1]=Array.from(values,x=>x??'');
 }
 return Array.from(rows,x=>x||[]);
}
/* XLSX mínimo, sin dependencias: columnas de texto y números,
   especialmente código de barras para preservar ceros iniciales. */
function viImportCRC(bytes){
 let crc=0xffffffff;
 for(const b of bytes){crc^=b;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 return (crc^0xffffffff)>>>0;
}
function viImportZipStore(parts){
 const enc=new TextEncoder(),chunks=[],central=[];let offset=0,centralSize=0;
 for(const [name,content] of Object.entries(parts)){
  const n=enc.encode(name),b=enc.encode(content),crc=viImportCRC(b);
  const local=new Uint8Array(30+n.length),lv=new DataView(local.buffer);
  lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(12,33,true);lv.setUint32(14,crc,true);lv.setUint32(18,b.length,true);lv.setUint32(22,b.length,true);lv.setUint16(26,n.length,true);local.set(n,30);
  const dir=new Uint8Array(46+n.length),dv=new DataView(dir.buffer);
  dv.setUint32(0,0x02014b50,true);dv.setUint16(4,20,true);dv.setUint16(6,20,true);dv.setUint16(14,33,true);dv.setUint32(16,crc,true);dv.setUint32(20,b.length,true);dv.setUint32(24,b.length,true);dv.setUint16(28,n.length,true);dv.setUint32(42,offset,true);dir.set(n,46);
  chunks.push(local,b);central.push(dir);offset+=local.length+b.length;centralSize+=dir.length;
 }
 const end=new Uint8Array(22),ev=new DataView(end.buffer);
 ev.setUint32(0,0x06054b50,true);ev.setUint16(8,central.length,true);ev.setUint16(10,central.length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);
 const out=new Uint8Array(offset+centralSize+end.length);let p=0;for(const chunk of [...chunks,...central,end]){out.set(chunk,p);p+=chunk.length;}return out;
}
function viImportTemplateBytes(tipo='productos'){
 const compra=tipo==='compras',headers=compra?['codigo','nombre','cantidad','precio_compra']:VI_IMPORT_HEADERS;
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const rel='http://schemas.openxmlformats.org/package/2006/relationships';
 const doc='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const cells=headers.map((h,i)=>'<c r="'+String.fromCharCode(65+i)+'1" t="inlineStr"><is><t>'+h+'</t></is></c>').join('');
 return viImportZipStore({
  '[Content_Types].xml':xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
  '_rels/.rels':xml+'<Relationships xmlns="'+rel+'"><Relationship Id="rId1" Type="'+doc+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml':xml+'<workbook xmlns="'+ns+'" xmlns:r="'+doc+'"><sheets><sheet name="'+(compra?'Compras':'Productos')+'" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':xml+'<Relationships xmlns="'+rel+'"><Relationship Id="rId1" Type="'+doc+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+doc+'/styles" Target="styles.xml"/></Relationships>',
  'xl/styles.xml':xml+'<styleSheet xmlns="'+ns+'"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  'xl/worksheets/sheet1.xml':xml+'<worksheet xmlns="'+ns+'"><dimension ref="A1:'+(compra?'D':'K')+'1"/><cols><col min="1" max="1" width="23" style="1" customWidth="1"/><col min="2" max="7" width="24" customWidth="1"/><col min="8" max="11" width="18" customWidth="1"/></cols><sheetData><row r="1">'+cells+'</row></sheetData></worksheet>'
 });
}
function viImportTemplate(){
 const url=URL.createObjectURL(new Blob([viImportTemplateBytes()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const a=document.createElement('a');a.href=url;a.download='VICORA_Plantilla_Productos.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function viImportOpen(){
 if(vicoraBloquearEdicion())return;
 const m=$('productosModal');if(!m)return;
 viImportState=null;
 m.innerHTML='<div class="vi-client-overlay"><div class="vi-client-dialog" style="width:min(1000px,100%)" role="dialog" aria-modal="true" aria-label="Importar productos"><h2>Importar productos desde Excel</h2><p>Solo productos nuevos. No se modifican productos existentes. Acepta Excel (.xlsx) y CSV, hasta 5.000 filas y 8 MB. La primera hoja debe tener los encabezados de la plantilla; las columnas adicionales se ignoran.</p><p style="font-size:13px;margin:10px 0">Guardá los códigos de barras como texto para conservar los ceros iniciales. Los precios de venta son finales (IVA incluido si corresponde). El IVA específico se configura luego desde Editar producto.</p><button type="button" class="vi-client-btn alt" id="viImportTemplate">Descargar plantilla Excel (.xlsx)</button><label style="display:block;margin:15px 0">Archivo de productos <input id="viImportFile" type="file" accept=".xlsx,.csv"></label><p id="viImportStatus" role="status">Seleccioná un archivo para revisar antes de guardar.</p><div id="viImportPreview" style="max-height:310px;overflow:auto"></div><div class="vi-client-footer"><button type="button" class="vi-client-btn alt" id="viImportClose">Cerrar</button><button type="button" class="vi-client-btn" id="viImportConfirm" disabled>Confirmar importación</button></div></div></div>';
 $('viImportTemplate').onclick=viImportTemplate;
 $('viImportClose').onclick=cerrarProductoModal;
 $('viImportFile').onchange=viImportLoad;
 $('viImportConfirm').onclick=viImportSave;
}
async function viImportLoad(){
 const fileEl=$('viImportFile'),file=fileEl?.files?.[0],status=$('viImportStatus'),preview=$('viImportPreview'),btn=$('viImportConfirm');
 if(!file||!status||!btn)return;
 viImportState=null;btn.disabled=true;preview.innerHTML='';status.textContent='Validando archivo...';fileEl.disabled=true;
 const biz=perfil.id_negocio;
 try{
  if(file.size>VI_IMPORT_BYTES)throw Error('El archivo supera 8 MB.');
  const rows=/\.xlsx$/i.test(file.name)?await viImportXLSX(await file.arrayBuffer()):/\.csv$/i.test(file.name)?viImportReadCSV(await file.text()):(()=>{throw Error('Usá un archivo .xlsx o .csv.');})();
  await vicoraExigirSuscripcionVigente();
  const catalog=await obtenerProductosDB();
  if(!status.isConnected||perfil.id_negocio!==biz)return;
  const entries=viImportValidate(rows,catalog,PRODUCTOS_UNIDADES),valid=entries.filter(x=>!x.error),bad=entries.length-valid.length;
  viImportState={rows,entries,biz,busy:false};
  status.textContent=valid.length+' válidos · '+bad+' con errores. '+(bad?'Corregí el archivo antes de importar.':'Revisá los datos y confirmá.');
  preview.innerHTML='<table class="vi-client-table"><thead><tr><th>Fila</th><th>Código</th><th>Nombre</th><th>Compra</th><th>Venta</th><th>Stock</th><th>Estado</th></tr></thead><tbody>'+[...entries.filter(e=>e.error),...entries.filter(e=>!e.error)].slice(0,100).map(e=>'<tr><td>'+e.fila+'</td><td>'+esc(e.codigo)+'</td><td>'+esc(e.nombre)+'</td><td>'+esc(e.data.precio_compra??'—')+'</td><td>'+esc(e.data.precio_venta??'—')+'</td><td>'+esc(e.data.stock??'—')+'</td><td>'+esc(e.error||'Válido')+'</td></tr>').join('')+'</tbody></table>'+(entries.length>100?'<p>Hasta 100 filas, con errores primero. Se validaron todas las filas del archivo.</p>':'');
  btn.disabled=bad>0||!valid.length;
 }catch(e){if(status.isConnected)status.textContent='No se pudo revisar: '+String(e.message||e);}
 finally{if(fileEl.isConnected)fileEl.disabled=false;}
}
async function viImportSave(){
 const s=viImportState,btn=$('viImportConfirm'),status=$('viImportStatus'),file=$('viImportFile'),close=$('viImportClose');
 if(!s||s.busy||!btn||s.entries.some(e=>e.error)||vicoraBloquearEdicion())return;
 s.busy=true;btn.disabled=true;file.disabled=true;close.disabled=true;
 let attempted=false;
 try{
  if(!await confirmarVicora('Confirmar importación','¿Registrar '+s.entries.length+' productos nuevos con sus precios y stock inicial? No se cambiarán productos existentes.'))return;
  if(perfil.id_negocio!==s.biz||!status.isConnected)throw Error('La sesión cambió.');
  await vicoraExigirSuscripcionVigente();
  const catalog=await obtenerProductosDB();
  const entries=viImportValidate(s.rows,catalog,PRODUCTOS_UNIDADES);
  if(entries.some(e=>e.error)||entries.length!==s.entries.length)throw Error('El catálogo cambió. Volvé a cargar el archivo.');
  if(perfil.id_negocio!==s.biz||!status.isConnected)throw Error('La sesión cambió.');
  const payload=entries.map(e=>({...e.data,id_negocio:s.biz,estado:'ACTIVO'}));
  status.textContent='Guardando '+payload.length+' productos...';
  attempted=true;
  const {error}=await db.from('productos').insert(payload);
  if(error)throw error;
  viImportState=null;status.textContent='Importación completada: '+payload.length+' productos registrados.';
  file.value='';$('viImportPreview').innerHTML='';await recargarProductos();
  notificarVicora('Importación completada',payload.length+' productos registrados.','exito');
 }catch(e){viImportState=null;status.textContent=(attempted?'No se pudo confirmar el resultado. Actualizá el catálogo antes de reintentar. ':'No se importaron productos. ')+String(e.message||e);}
 finally{s.busy=false;if(btn.isConnected){file.disabled=false;close.disabled=false;btn.disabled=viImportState!==s;}}
}

function viRecargoImportado(valor) {
 if (!String(valor ?? '').trim()) throw Error('Ingresá el recargo sobre el costo.');
 const recargo = viImportNumber(valor, 2);
 if (recargo > 10000) throw Error('Ingresá un recargo entre 0 y 10.000 %.');
 return recargo;
}

function viCostoImportado(valor) {
 // Conserva los números nativos y admite importes argentinos de proveedores.
 const moneda = typeof valor === 'string' && valor.trim().match(/^\$?\s*(\d{1,3}(?:\.\d{3})+|\d+),(\d{1,2})$/);
 return viImportNumber(moneda ? moneda[1].replaceAll('.', '') + '.' + moneda[2] : valor, 2);
}

function viPreciosValidar(rows, catalogo, recargo = null) {
 const costos = recargo !== null;
 const campo = costos ? 'precio_compra' : 'precio_venta';
 const encabezados = (rows[0] || []).map(valor => {
  const encabezado = viImportHeader(valor);
  if (costos && ['costo','precio_costo','precio_de_costo','costo_nuevo'].includes(encabezado)) return campo;
  return encabezado;
 });
 const columnas = ['codigo', campo];
 if (columnas.some(c => encabezados.filter(h => h === c).length !== 1))
  throw Error('El archivo debe tener una columna codigo y una columna '+campo+'.');
 const porCodigo = new Map();
 for (const p of catalogo) {
  const clave = String(p.codigo ?? '').trim().toLowerCase();
  if (clave) porCodigo.set(clave, porCodigo.has(clave) ? null : p);
 }
 const vistos = new Set();
 const entradas = [];
 for (let i = 1; i < rows.length; i++) {
  const fila = rows[i];
  if (!fila.some(valor => String(valor ?? '').trim())) continue;
  const codigo = fila[encabezados.indexOf('codigo')];
  const precio = fila[encabezados.indexOf(campo)];
  const entrada = {fila: i + 1, codigo: typeof codigo === 'object' ? '' : String(codigo ?? '').trim()};
  entradas.push(entrada);
  try {
   if (!entrada.codigo || entrada.codigo.length > 250 || /[\u0000-\u001f]/.test(entrada.codigo))
    throw Error('Ingresá un código válido.');
   if (typeof codigo === 'number' && (!Number.isSafeInteger(codigo) || codigo < 0 || String(codigo).length > 15))
    throw Error('Guardá el código completo como texto.');
   const clave = entrada.codigo.toLowerCase();
   if (vistos.has(clave)) throw Error('Código repetido en el archivo.');
   vistos.add(clave);
   const producto = porCodigo.get(clave);
   if (!producto) throw Error(producto === null ? 'Código ambiguo en el catálogo.' : 'Código no encontrado.');
   entrada.nombre = producto.nombre;
   if (producto.estado !== 'ACTIVO') throw Error('El producto está inactivo.');
   if (precio == null || !String(precio).trim() || typeof precio === 'object')
    throw Error('Ingresá el precio nuevo como número, sin fórmulas.');
   if (producto.precio_venta == null) throw Error('El producto no tiene un precio anterior verificable.');
   const anterior = viImportNumber(producto.precio_venta, 2);
   let nuevo = costos ? viCostoImportado(precio) : viImportNumber(precio, 2);
   const costosLote = {};
   if (costos) {
    if (producto.precio_compra == null) throw Error('El producto no tiene un costo anterior verificable.');
    costosLote.costo_anterior = viImportNumber(producto.precio_compra, 2);
    costosLote.costo_nuevo = nuevo;
    const centavos = BigInt(Math.round(nuevo * 100));
    const factor = 10000n + BigInt(Math.round(recargo * 100));
    const venta = (centavos * factor + 5000n) / 10000n;
    if (venta >= 100000000000000n) throw Error('El precio de venta calculado está fuera de rango.');
    nuevo = Number(venta) / 100;
   }
   entrada.cambio = {id_producto: producto.id_producto, codigo: producto.codigo, anterior, nuevo, ...costosLote};
  } catch (error) {
   entrada.error = error.message;
  }
 }
 if (!entradas.length) throw Error('El archivo no contiene precios para revisar.');
 return entradas;
}

function viPreciosOpen(costos = false) {
 if (vicoraBloquearEdicion()) return;
 const modal = $('productosModal');
 if (!modal) return;
 const titulo = costos ? 'Actualizar costos desde Excel' : 'Actualizar precios desde Excel';
 modal.innerHTML = `<div class="vi-client-overlay"><div class="vi-client-dialog" style="width:min(1000px,100%)" role="dialog" aria-modal="true" aria-label="${titulo}">
  <h2>${titulo}</h2>
  <p>${costos
   ? 'Subí un Excel (.xlsx) o CSV con las columnas <strong>codigo</strong> y <strong>precio_compra</strong> (o <strong>Precio de costo</strong>). El recargo se aplica a todos los productos de este archivo.'
   : 'Usá las columnas <strong>codigo</strong> y <strong>precio_venta</strong> de un Excel (.xlsx) o CSV. Podés usar el archivo de productos y dejar las demás columnas. Guardá los códigos como texto y cargá el precio final sin símbolo de moneda.'}</p>
  ${costos ? '<div style="padding:12px;margin-top:12px;background:#fff2df;border-radius:10px;color:#623616"><label for="viCostosRecargo"><strong>Recargo sobre el costo (%)</strong></label> <input id="viCostosRecargo" type="text" inputmode="decimal" placeholder="Ej.: 50" style="width:105px"><p style="margin:6px 0">Con 50%, un costo de $1.000 da un precio de venta de $1.500.</p><label><input id="viCostosGuardar" type="checkbox"> Guardar como predeterminado en este navegador</label></div>' : ''}

  <label style="display:block;margin:15px 0">${costos ? 'Archivo de costos' : 'Archivo de precios'} <input id="viPreciosArchivo" type="file" accept=".xlsx,.csv"></label>
  <p id="viPreciosEstado" role="status">Seleccioná un archivo para revisar los cambios.</p>
  <div id="viPreciosVista" style="max-height:310px;overflow:auto"></div>
  <div class="vi-client-footer"><button type="button" class="vi-client-btn alt" id="viPreciosCerrar">Cerrar</button><button type="button" class="vi-client-btn" id="viPreciosConfirmar" disabled>${costos ? 'Confirmar costos y precios' : 'Confirmar precios'}</button></div>
 </div></div>`;
 const archivo = $('viPreciosArchivo'), estado = $('viPreciosEstado'), vista = $('viPreciosVista');
 const confirmar = $('viPreciosConfirmar'), cerrar = $('viPreciosCerrar');
 const negocioId = perfil.id_negocio;
 const campoRecargo = costos ? $('viCostosRecargo') : null;
 const guardarRecargo = costos ? $('viCostosGuardar') : null;
 const claveRecargo = 'vicora.productos.recargoExcel.' + negocioId;
 if (costos) {
  try { campoRecargo.value = localStorage.getItem(claveRecargo) || ''; } catch (_) {}
 }
 let cambios = [], datos = null, recargo = null;
 const vigente = () => estado.isConnected && perfil?.id_negocio === negocioId;
 cerrar.onclick = cerrarProductoModal;

 function revisar() {
  cambios = [];
  confirmar.disabled = true;
  vista.innerHTML = '';
  if (!datos) return;
  try {
   recargo = costos ? viRecargoImportado(campoRecargo.value) : null;
   const entradas = viPreciosValidar(datos.rows, datos.catalogo, recargo);
   const errores = entradas.filter(e => e.error);
   const modificadas = entradas.filter(e => e.cambio && (e.cambio.anterior !== e.cambio.nuevo ||
    (costos && e.cambio.costo_anterior !== e.cambio.costo_nuevo)));
   cambios = modificadas.map(e => e.cambio);
   const sinCambios = entradas.length - errores.length - cambios.length;
   estado.textContent = cambios.length + ' cambios · ' + sinCambios + ' sin cambios · ' + errores.length +
    ' con errores.' + (errores.length ? ' Corregí el archivo antes de confirmar.' : '');
   const moneda = new Intl.NumberFormat('es-AR', {style:'currency', currency:'ARS'});
   const filas = [...errores, ...modificadas];
   const campos = costos ? ['costo_anterior','costo_nuevo','anterior','nuevo'] : ['anterior','nuevo'];
   const celdasCosto = costos ? '<th>Costo anterior</th><th>Costo nuevo</th>' : '';
   vista.innerHTML = filas.length ? '<table class="vi-client-table"><thead><tr><th>Fila</th><th>Código</th><th>Producto</th>'+celdasCosto+'<th>Precio anterior</th><th>Precio nuevo</th><th>Estado</th></tr></thead><tbody>' +
    filas.slice(0,100).map(e => '<tr><td>'+e.fila+'</td><td>'+esc(e.codigo)+'</td><td>'+esc(e.nombre || '—')+'</td>'+
     campos.map(c => '<td>'+(e.cambio ? moneda.format(e.cambio[c]) : '—')+'</td>').join('')+
     '<td>'+esc(e.error || 'Para actualizar')+'</td></tr>').join('')+'</tbody></table>'+
     (filas.length > 100 ? '<p>Se muestran hasta 100 filas, con los errores primero. Se revisó el archivo completo.</p>' : '') : '';
   confirmar.disabled = errores.length > 0 || !cambios.length;
  } catch (error) {
   estado.textContent = 'No se pudo revisar: ' + (error.message || error);
  }
 }
 if (costos) campoRecargo.oninput = revisar;

 archivo.onchange = async () => {
  const file = archivo.files[0];
  datos = null;
  revisar();
  if (!file) {
   estado.textContent = 'Seleccioná un archivo para revisar los cambios.';
   return;
  }
  archivo.disabled = true;
  estado.textContent = 'Revisando archivo…';
  try {
   if (file.size > VI_IMPORT_BYTES) throw Error('El archivo supera 8 MB.');
   let rows;
   if (/\.xlsx$/i.test(file.name)) rows = await viImportXLSX(await file.arrayBuffer());
   else if (/\.csv$/i.test(file.name)) rows = viImportReadCSV(await file.text(), 'codigo');
   else throw Error('Usá un archivo .xlsx o .csv.');
   await vicoraExigirSuscripcionVigente();
   const catalogo = await obtenerProductosDB();
   if (!vigente()) return;
   datos = {rows, catalogo};
   revisar();
  } catch (error) {
   if (vigente()) estado.textContent = 'No se pudo revisar: ' + (error.message || error);
  } finally {
   if (vigente()) archivo.disabled = false;
  }
 };

 confirmar.onclick = async () => {
  if (confirmar.disabled || !cambios.length || !vigente() || vicoraBloquearEdicion()) return;
  confirmar.disabled = archivo.disabled = cerrar.disabled = true;
  if (costos) campoRecargo.disabled = guardarRecargo.disabled = true;
  const lote = cambios;
  const ajuste = recargo;
  const recordar = costos && guardarRecargo.checked;
  let reintentar = true;
  try {
   const mensaje = costos
    ? '¿Actualizar el costo y el precio de venta de '+lote.length+' productos con un recargo del '+ajuste+' %?'
    : '¿Actualizar el precio de venta de '+lote.length+' productos?';
   if (!await confirmarVicora(costos ? 'Confirmar costos y precios' : 'Confirmar precios', mensaje)) return;
   await vicoraExigirSuscripcionVigente();
   if (!vigente()) return;
   estado.textContent = 'Guardando cambios…';
   reintentar = false;
   const parametros = {p_negocio:negocioId,p_cambios:lote};
   if (costos) parametros.p_recargo = ajuste;
   const rpc = costos ? 'vicora_actualizar_costos_productos' : 'vicora_actualizar_precios_productos';
   const {data,error} = await db.rpc(rpc, parametros);
   if (error) throw error;
   if (data !== lote.length) throw Error('El resultado del lote no se pudo confirmar.');
   datos = null;
   cambios = [];
   let aviso = '';
   if (recordar) {
    try {localStorage.setItem(claveRecargo, String(ajuste));}
    catch (_) {aviso = ' El navegador no guardó el recargo predeterminado.';}
   }
   if (vigente()) {
    archivo.value = '';
    vista.innerHTML = '';
    estado.textContent = (costos ? 'Costos y precios actualizados: ' : 'Precios actualizados: ')+data+' productos.'+aviso;
    await recargarProductos();
    notificarVicora(costos ? 'Costos y precios actualizados' : 'Precios actualizados', data+' productos actualizados.','exito');
   }
  } catch (error) {
   if (vigente()) {
    archivo.value = '';
    datos = null;
    cambios = [];
    reintentar = false;
    estado.textContent = 'No se pudo completar: '+(error.message || error)+' Seleccioná el archivo nuevamente para actualizar la vista previa.';
   }
  } finally {
   if (vigente()) {
    archivo.disabled = cerrar.disabled = false;
    if (costos) campoRecargo.disabled = guardarRecargo.disabled = false;
    confirmar.disabled = !reintentar;
   }
  }
 };
}
