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
