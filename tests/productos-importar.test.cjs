'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../productos-importar.js'),'utf8');
const page=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function ctx(extra={}){const c=vm.createContext({TextDecoder,TextEncoder,Uint8Array,DataView,Blob,DecompressionStream,...extra});vm.runInContext(source,c);return c;}
const units=['Unidad','Kg','Litro'];
test('CSV Excel: separador, comillas, tildes y código de texto con ceros',()=>{
 const c=ctx(),rows=c.viImportReadCSV('\ufeffCódigo de barras;Nombre;Precio de venta;Stock inicial;Unidad de medida\r\n001234;"Café; molido";2500,50;3,125;Kg\r\n');
 const es=c.viImportValidate(rows,[],units);
 assert.equal(es.length,1);assert.equal(es[0].error,'');
 assert.equal(es[0].data.codigo,'001234');assert.equal(es[0].data.nombre,'Café; molido');
 assert.equal(es[0].data.precio_venta,2500.5);assert.equal(es[0].data.stock,3.125);
});
test('Duplicados de archivo, catálogo incluso inactivo y nombres sin código',()=>{
 const c=ctx(),rows=[['codigo','nombre'],['A','Pan'],['a','Otro'],['B','Café'],['','Yerba'],['','yerba']];
 const es=c.viImportValidate(rows,[{codigo:'b',nombre:'Café',estado:'INACTIVO'}],units);
 assert.equal(es[0].error,'');assert.match(es[1].error,/Código repetido/);
 assert.match(es[2].error,/Código repetido/);assert.equal(es[3].error,'');assert.match(es[4].error,/Nombre repetido/);
});
test('No se admiten negativos, fórmulas, exceso de precisión, unidades desconocidas ni nombres vacíos',()=>{
 const c=ctx(),rows=[['codigo','nombre','precio_compra','stock','unidad_medida'],
 ['1','A','-1','0','Unidad'],['2','B','1.001','0','Unidad'],['3','C','1',{formula:true},'Unidad'],['4','D','1','0','Caja'],['5','','1','0','Unidad'],['6','E','1','0','Kg']];
 const es=c.viImportValidate(rows,[],units);
 assert.ok(es.slice(0,5).every(e=>e.error));assert.equal(es[5].error,'');
 assert.throws(()=>c.viImportValidate([['nombre','Producto'],['a','b']],[],units),/columnas repetidas/);
});
test('Plantilla XLSX auténtica: estructura ZIP, encabezados y formato texto para códigos',async()=>{
 const c=ctx(),bytes=c.viImportTemplateBytes();
 assert.equal(new DataView(bytes.buffer).getUint32(0,true),0x04034b50);
 const get=c.viImportZip(bytes.buffer);
 assert.match(await get('xl/worksheets/sheet1.xml'),/precio_venta/);
 assert.match(await get('xl/worksheets/sheet1.xml'),/min="1" max="1" width="23" style="1"/);
 assert.match(await get('xl/styles.xml'),/numFmtId="49"/);
 assert.throws(()=>c.viImportZip(new Uint8Array(30).buffer),/ZIP XLSX/);
});
test('La importación usa una sola inserción, sin upsert, conserva el control de vigencia y el registro rápido',()=>{
 assert.match(source,/await vicoraExigirSuscripcionVigente\(\)/);
 assert.match(source,/db\.from\('productos'\)\.insert\(payload\)/);
 assert.doesNotMatch(source,/\.upsert\(/);
 assert.match(page,/productos-importar\.js\?v=20261221-costos-excel-v1/);
 assert.match(page,/Guardar y agregar otro/);assert.match(page,/event\.submitter===otro/);
});
test('La vista previa con errores bloquea el guardado antes de llegar a la base',async()=>{
 let writes=0;const elements={viImportConfirm:{},viImportStatus:{},viImportFile:{},viImportClose:{}};
 const c=ctx({$:id=>elements[id],vicoraBloquearEdicion:()=>false,db:{from(){writes++;throw Error('no debe consultar')}}});
 vm.runInContext("viImportState={busy:false,entries:[{error:'duplicado'}]}",c);
 await c.viImportSave();assert.equal(writes,0);
});

test('Actualizar precios usa códigos de texto e identifica filas que requieren revisión',()=>{
 const c=ctx();
 const catalogo=[
  {id_producto:'p1',codigo:'00123',nombre:'Pan',estado:'ACTIVO',precio_venta:10},
  {id_producto:'p2',codigo:'ABC',nombre:'Café',estado:'INACTIVO',precio_venta:20},
  {id_producto:'p3',codigo:'XYZ',nombre:'Té',estado:'ACTIVO',precio_venta:30},
 ];
 const rows=c.viImportReadCSV('codigo;precio_venta;stock\n00123;12,50;999\nABC;28;3\n123;40;1\nXYZ;;1\n00123;20;1','codigo');
 const es=c.viPreciosValidar(rows,catalogo);
 assert.deepEqual({...es[0].cambio},{id_producto:'p1',codigo:'00123',anterior:10,nuevo:12.5});
 assert.match(es[1].error,/inactivo/);
 assert.match(es[2].error,/no encontrado/);
 assert.match(es[3].error,/precio nuevo/);
 assert.match(es[4].error,/repetido/);
 assert.throws(()=>c.viPreciosValidar([['codigo','precio_venta','Precio de venta'],['00123',1,2]],catalogo),/debe tener/);
 assert.match(page,/onclick="viPreciosOpen\(\)">Actualizar precios desde Excel/);
});

test('Actualizar costos calcula el precio final con recargo y conserva los códigos',()=>{
 const c=ctx();
 const producto={id_producto:'p1',codigo:'00123',nombre:'Pan',estado:'ACTIVO',precio_compra:800,precio_venta:1200};
 const rows=c.viImportReadCSV('codigo;Precio de costo\n00123;$ 1.000,00','codigo');
 const [entrada]=c.viPreciosValidar(rows,[producto],c.viRecargoImportado('50'));
 assert.deepEqual({...entrada.cambio},{id_producto:'p1',codigo:'00123',anterior:1200,nuevo:1500,costo_anterior:800,costo_nuevo:1000});
 const [redondeo]=c.viPreciosValidar([['codigo','precio_compra'],['00123',0.01]],[producto],50);
 assert.equal(redondeo.cambio.nuevo,0.02);
 assert.throws(()=>c.viRecargoImportado(''),/Ingresá el recargo/);
 assert.throws(()=>c.viRecargoImportado('10000,01'),/entre 0 y 10.000/);
 assert.match(page,/onclick="viPreciosOpen\(true\)">Actualizar costos desde Excel/);
});
