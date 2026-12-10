'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),products=fs.readFileSync(path.join(root,'productos-importar.js'),'utf8'),purchase=fs.readFileSync(path.join(root,'compras-importar.js'),'utf8'),main=fs.readFileSync(path.join(root,'compras.js'),'utf8');
function ctx(extra={}){const c=vm.createContext({TextDecoder,TextEncoder,Uint8Array,DataView,Blob,DecompressionStream,...extra});vm.runInContext(products+'\n'+purchase,c);return c;}
const catalog=[{id_producto:'P1',codigo:'001',nombre:'Café',estado:'ACTIVO'},{id_producto:'P2',codigo:'002',nombre:'Yerba',estado:'ACTIVO'},{id_producto:'P3',codigo:'003',nombre:'Azúcar',estado:'INACTIVO'}];
test('Compra CSV: cantidad decimal, costo, código exacto con ceros y nombre opcional',()=>{
 const c=ctx(),r=c.viCompraReadCSV('Código de barras;Cantidad comprada;Costo unitario\n001;1,125;2000,50\n002;3;100');
 const e=c.viCompraValidate(r,catalog,[]);
 assert.equal(e.length,2);assert.equal(e[0].error,'');assert.equal(e[0].data.id_producto,'P1');assert.equal(e[0].nombre,'Café');assert.equal(e[0].data.subtotal,2250.56);assert.equal(e[1].data.subtotal,300);
});
test('Compra rechaza desconocidos, inactivos, duplicados, renglones existentes y códigos parciales',()=>{
 const c=ctx(),r=[['codigo','cantidad','precio_compra'],['001',1,1],['001',2,2],['002',1,1],['003',1,1],['000',1,1],['01',1,1]];
 const e=c.viCompraValidate(r,catalog,[{id_producto:'P2',cantidad:1,precio_compra:10}]);
 assert.equal(e[0].error,'');assert.match(e[1].error,/repetido/);assert.match(e[2].error,/borrador/);assert.match(e[3].error,/inactivo/);assert.match(e[4].error,/No existe/);assert.match(e[5].error,/No existe/);
});
test('Compra rechaza cantidades vacías, cero, negativas, fórmulas, costos negativos y totales desbordados',()=>{
 const c=ctx(),r=[['codigo','cantidad','precio_compra'],['001','',1],['001',0,1],['001',-1,1],['001',1,{formula:true}],['001',1,-1],['001',999999999,999999999],['001',1,0]];
 const e=c.viCompraValidate(r,catalog,[]);
 assert.ok(e.slice(0,6).every(x=>x.error));assert.equal(e[6].error,'');assert.equal(e[6].data.subtotal,0);
 assert.throws(()=>c.viCompraValidate([['codigo','cantidad'],['001',1]],catalog,[]),/Faltan columnas/);
});
test('Plantilla Excel de compras contiene solo cuatro encabezados y código como texto',async()=>{
 const c=ctx(),get=c.viImportZip(c.viImportTemplateBytes('compras').buffer),xml=await get('xl/worksheets/sheet1.xml');
 assert.match(xml,/<t>codigo<\/t>/);assert.match(xml,/<t>cantidad<\/t>/);assert.match(xml,/<t>precio_compra<\/t>/);assert.doesNotMatch(xml,/<t>stock<\/t>/);assert.match(await get('xl/workbook.xml'),/name="Compras"/);
});
test('Importación no modifica stock ni confirma compra, usa inserción atómica y relee borrador',()=>{
 assert.match(purchase,/db\.from\('compras_detalle'\)\.insert\(payload\)/);assert.doesNotMatch(purchase,/\.upsert\(|\.rpc\(|\.update\(/);
 assert.match(purchase,/await vicoraExigirSuscripcionVigente\(\)/);assert.match(purchase,/viCompraSnapshot\(s.biz,s.id\)/);
 assert.match(main,/Importar desde Excel/);assert.match(main,/rpc\('confirmar_compra'/);assert.match(main,/range\(desde,desde\+999\)/);
});
test('No guarda con filas inválidas ni sesión de solo lectura',async()=>{
 let writes=0;const c=ctx({$:()=>({}),vicoraBloquearEdicion:()=>false,db:{from(){writes++;throw Error('no debe guardar')}}});
 vm.runInContext("viCompraImportState={busy:false,entries:[{error:'duplicado'}]}",c);await c.viCompraImportSave();assert.equal(writes,0);
 c.vicoraBloquearEdicion=()=>true;vm.runInContext("viCompraImportState={busy:false,entries:[{error:''}]}",c);await c.viCompraImportSave();assert.equal(writes,0);
});

test('Compra mixta: códigos presentes y vacíos, nombres exactos con tildes y mayúsculas',()=>{
 const c=ctx(),rows=[['codigo','nombre','cantidad','precio_compra'],['001','',2,10],['',' YERBA ',3,20],['','Pan casero',1,100]];
 const es=c.viCompraValidate(rows,[...catalog,{id_producto:'P4',codigo:'',nombre:'Pan casero',estado:'ACTIVO'}],[]);
 assert.ok(es.every(e=>!e.error));assert.deepEqual(Array.from(es,e=>e.data.id_producto),['P1','P2','P4']);
 const only=c.viCompraReadCSV('Nombre;Cantidad;Costo unitario\nCAFE;2;10');
 assert.equal(c.viCompraValidate(only,catalog,[])[0].data.id_producto,'P1');
});
test('Sin código: rechaza nombres parciales, inexistentes, ambiguos, vacíos o inactivos',()=>{
 const c=ctx(),rows=[['codigo','nombre','cantidad','precio_compra'],['','Caf',1,1],['','Desconocido',1,1],['','Café',1,1],['','',1,1],['','Azúcar',1,1]];
 const es=c.viCompraValidate(rows,[...catalog,{id_producto:'P5',codigo:'005',nombre:'Cafe',estado:'INACTIVO'}],[]);
 assert.ok(es.every(e=>e.error));assert.match(es[2].error,/Nombre ambiguo/);assert.match(es[3].error,/código o el nombre/);assert.match(es[4].error,/inactivo/);
});
test('Código informado tiene prioridad; no recurre al nombre si el código no existe',()=>{
 const c=ctx(),rows=[['codigo','nombre','cantidad','precio_compra'],['999','Café',1,1],['002','Café',1,1],['','Yerba',1,1]];
 const es=c.viCompraValidate(rows,catalog,[]);
 assert.match(es[0].error,/No existe/);assert.equal(es[1].data.id_producto,'P2');assert.match(es[2].error,/repetido/);
});
test('Nombre sin código no permite repetir un producto ya agregado al borrador',()=>{
 const c=ctx(),rows=[['nombre','cantidad','precio_compra'],['CAFE',1,1]];
 assert.match(c.viCompraValidate(rows,catalog,[{id_producto:'P1',cantidad:1,precio_compra:1}])[0].error,/borrador/);
});


test('Plan de compras mixto: ofrece alta de productos nuevos con y sin código, sin alterar los existentes',()=>{
 const c=ctx(),rows=[['codigo','nombre','cantidad','precio_compra'],['001','',2,100],['004','Mate',5,300],['','Pan',2,150]];
 const plan=c.viCompraPlan(rows,catalog,[]);
 assert.ok(plan.entries.every(e=>!e.error));assert.deepEqual(Array.from(plan.pending,p=>p.nombre),['Mate','Pan']);
 const payload=c.viCompraBuildProducts(plan.pending,{3:{precio_venta:'400',categoria:'Almacén',unidad_medida:'Unidad'},4:{precio_venta:'200',unidad_medida:'Unidad'}},catalog,['Unidad'],[]);
 assert.equal(payload.length,2);assert.ok(payload.every(p=>p.stock===0&&p.estado==='ACTIVO'));assert.equal(payload[0].precio_compra,300);assert.equal(payload[0].precio_venta,400);assert.equal(payload[1].codigo,'');
 const fresh=[...catalog,{...payload[0],id_producto:'P4'},{...payload[1],id_producto:'P5'}];
 const checked=c.viCompraValidate(rows,fresh,[]);assert.ok(checked.every(e=>!e.error));assert.deepEqual(Array.from(checked,e=>e.data.id_producto),['P1','P4','P5']);
});
test('Alta desde compras: rechaza códigos conflictivos, nombres ambiguos, inactivos, duplicados y cantidades inválidas',()=>{
 const c=ctx(),h=['codigo','nombre','cantidad','precio_compra'];
 for(const r of [[['999','Café',1,1]],[['003','Azúcar',1,1]],[['999','',1,1]],[['004','Mate',0,1]],[['004','Mate',1,1],['004','Mate',1,1]],[['004','Mate',1,1],['005','Mate',1,1]],[['','Mate',1,1],['','MATE',1,1]]]){
  const p=c.viCompraPlan([h,...r],catalog,[]);assert.ok(p.entries.some(e=>e.error),JSON.stringify(r));
 }
 const ambiguous=c.viCompraPlan([h,['','Café',1,1]],[...catalog,{id_producto:'P4',codigo:'004',nombre:'Cafe',estado:'ACTIVO'}],[]);
 assert.equal(ambiguous.pending.length,0);assert.match(ambiguous.entries[0].error,/ambiguo/);
});
test('Alta exige precio de venta explícito, valida IVA y conserva stock cero',()=>{
 const c=ctx(),p=[{fila:2,codigo:'004',nombre:'Mate',precio_compra:300}];
 assert.throws(()=>c.viCompraBuildProducts(p,{2:{precio_venta:''}},catalog,['Unidad'],[]),/precio de venta/);
 assert.throws(()=>c.viCompraBuildProducts(p,{2:{precio_venta:'-1'}},catalog,['Unidad'],[]),/Número inválido/);
 assert.throws(()=>c.viCompraBuildProducts(p,{2:{precio_venta:'400',iva_fiscal:'5'}},catalog,['Unidad'],[]),/IVA no permitido/);
 assert.equal(c.viCompraBuildProducts(p,{2:{precio_venta:'400',iva_fiscal:'5'}},catalog,['Unidad'],['5'])[0].iva_fiscal,'5');
 assert.equal(c.viCompraBuildProducts(p,{2:{precio_venta:'0'}},catalog,['Unidad'],[])[0].stock,0);
});
test('No agrega al borrador si aún hay altas pendientes y no registra en modo consulta',async()=>{
 let writes=0;const c=ctx({$:()=>({}),vicoraBloquearEdicion:()=>false,db:{from(){writes++;throw Error('no debe guardar')}}});
 vm.runInContext("viCompraImportState={busy:false,pending:[{fila:2}],entries:[{error:''}]}",c);
 await c.viCompraImportSave();assert.equal(writes,0);
 c.vicoraBloquearEdicion=()=>true;await c.viCompraRegisterMissing();assert.equal(writes,0);
});


function missingHarness(fail=false){
 const rows=[['codigo','nombre','cantidad','precio_compra'],['001','',2,100],['004','Mate',5,300]];
 const old=[...catalog],fresh=[...catalog,{id_producto:'P4',id_negocio:'B',codigo:'004',nombre:'Mate',estado:'ACTIVO'}];
 let writes=[],reads=0,rendered=null;
 const status={isConnected:true,textContent:''},register={isConnected:true,disabled:false},save={isConnected:true,disabled:true};
 const controls=[register,save];
 const fieldset={dataset:{nuevoFila:'3'},querySelectorAll:()=>[{dataset:{campo:'precio_venta'},value:'400'},{dataset:{campo:'unidad_medida'},value:'Unidad'},{dataset:{campo:'categoria'},value:'Almacén'}]};
 const elems={viCompraStatus:status,comprasModal:{querySelectorAll:()=>controls},viCompraNew:{querySelectorAll:()=>[fieldset]},viCompraRegister:register,viCompraSave:save};
 const c=ctx({$:id=>elems[id],perfil:{id_negocio:'B'},compraSeleccionada:{id_compra:'C'},vicoraBloquearEdicion:()=>false,confirmarVicora:async()=>true,vicoraExigirSuscripcionVigente:async()=>{},PRODUCTOS_UNIDADES:['Unidad'],VICORA_IVA_PRODUCTOS:[['5','21%']],testRows:rows,testCatalog:old,testSnapshot:async()=>({catalog:++reads===1?old:fresh,lines:[]}),testRender:s=>{rendered=s;},db:{from(table){return {insert(payload){writes.push({table,payload});return {select:async()=>fail?{error:Error('respuesta incierta')}:{data:[fresh[3]],error:null}};}};}}});
 vm.runInContext("viCompraSnapshot=testSnapshot;viCompraFiscalRI=async()=>false;viCompraRender=testRender;viCompraImportState={rows:testRows,...viCompraPlan(testRows,testCatalog,[]),ri:false,biz:'B',id:'C',busy:false};",c);
 return {c,writes,status,register,save,rendered:()=>rendered};
}
test('Alta masiva desde compras: inserta catálogo una sola vez, verifica identidad y deja detalle sin confirmar',async()=>{
 const h=missingHarness();await h.c.viCompraRegisterMissing();
 assert.equal(h.writes.length,1);assert.equal(h.writes[0].table,'productos');assert.equal(h.writes[0].payload.length,1);
 const p=h.writes[0].payload[0];assert.equal(p.id_negocio,'B');assert.equal(p.stock,0);assert.equal(p.precio_compra,300);assert.equal(p.precio_venta,400);
 const r=h.rendered();assert.ok(r);assert.equal(r.pending.length,0);assert.deepEqual(Array.from(r.entries,e=>e.data.id_producto),['P1','P4']);
 assert.match(h.status.textContent,/Agregar al borrador/);
 await h.c.viCompraRegisterMissing();assert.equal(h.writes.length,1);
});
test('Resultado incierto del alta exige recargar y nunca reintenta ni agrega detalle automáticamente',async()=>{
 const h=missingHarness(true);await h.c.viCompraRegisterMissing();
 assert.equal(h.writes.length,1);assert.equal(h.rendered(),null);assert.match(h.status.textContent,/Volvé a cargar/);
 assert.equal(h.register.disabled,true);assert.equal(h.save.disabled,true);
 await h.c.viCompraRegisterMissing();await h.c.viCompraImportSave();assert.equal(h.writes.length,1);
});


test('Importador bloquea controles externos y restaura sus estados al cancelar',()=>{
 const c=ctx(),inside={disabled:false,isConnected:true},outside={disabled:false,isConnected:true},confirm={disabled:true,isConnected:true},footer={style:{display:''},isConnected:true};
 const modal={querySelector:()=>footer,querySelectorAll:()=>[inside,outside,confirm]},section={contains:el=>el===inside};
 const unlock=c.viCompraLockOutside(modal,section);
 assert.equal(inside.disabled,false);assert.equal(outside.disabled,true);assert.equal(confirm.disabled,true);assert.equal(footer.style.display,'none');
 unlock();assert.equal(inside.disabled,false);assert.equal(outside.disabled,false);assert.equal(confirm.disabled,true);assert.equal(footer.style.display,'');
});
