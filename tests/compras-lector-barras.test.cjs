const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../compras.js'),'utf8');
const productos=[
 {id_producto:'P1',codigo:'001234',nombre:'Café molido',precio_compra:2000,estado:'ACTIVO',stock:0},
 {id_producto:'P2',codigo:'1234',nombre:'Yerba',precio_compra:3000,estado:'ACTIVO'},
 {id_producto:'P3',codigo:'0012345',nombre:'Café grande',precio_compra:4000,estado:'ACTIVO'},
 {id_producto:'P4',codigo:'999',nombre:'Café inactivo',estado:'INACTIVO'},
 {id_producto:'P5',codigo:'555',nombre:'Té',precio_compra:100,estado:'ACTIVO'},
 {id_producto:'P6',codigo:'555',nombre:'Mate',precio_compra:200,estado:'ACTIVO'}
];
function escena(){
 const select={innerHTML:'',value:''},precio={value:''},cantidad={value:'',focus(){this.focused=true}};
 const campos={id_producto:select,precio_compra:precio,cantidad};
 const buscar={value:'',handlers:{},addEventListener(n,fn){this.handlers[n]=fn},focus(){this.focused=true}};
 const estado={textContent:''},contenedor={innerHTML:''},form={elements:{namedItem:n=>campos[n]}};
 const els={compraAgregarContenedor:contenedor,compraAgregarForm:form,compraProductoBuscar:buscar,compraBusquedaEstado:estado};
 const ctx=vm.createContext({document:{addEventListener(){}},$:id=>els[id],vicoraBloquearEdicion:()=>false,notificarVicora(){},productos});
 vm.runInContext(source+'\ncompraProductos=productos;',ctx);
 return {ctx,select,precio,cantidad,buscar,estado,contenedor,run:expr=>vm.runInContext(expr,ctx)};
}
test('Nombre sin tildes, código y exclusión de inactivos',()=>{
 const s=escena();
 assert.deepEqual(Array.from(s.run("compraCoincidenciasProductos(compraProductos,'CAFE').map(p=>p.id_producto)")),['P1','P3']);
 assert.deepEqual(Array.from(s.run("compraCoincidenciasProductos(compraProductos,'001234').map(p=>p.id_producto)")),['P1','P3']);
 assert.equal(s.run("compraCoincidenciasProductos(compraProductos,'999').length"),0);
});
test('Escaneo exacto conserva ceros, permite stock cero y sugiere precio sin guardar',()=>{
 const s=escena();s.run('compraMostrarAgregar()');
 assert.ok(s.buscar.focused);
 s.buscar.value='001234';
 s.buscar.handlers.input();
 assert.equal(s.select.value,'');
 let prevented=false,stopped=false;
 s.buscar.handlers.keydown({key:'Enter',preventDefault(){prevented=true},stopPropagation(){stopped=true}});
 assert.ok(prevented&&stopped);
 assert.equal(s.select.value,'P1');
 assert.equal(s.precio.value,'2000.00');
 assert.ok(s.cantidad.focused);
 assert.equal(s.cantidad.value,'');
});
test('Código parcial, duplicado o inexistente no selecciona ni conserva precio anterior',()=>{
 const s=escena();
 s.buscar.value='001234';s.run('compraFiltrarProductos(true)');
 for(const q of ['00123','555','999','000000']){
  s.buscar.value=q;s.run('compraFiltrarProductos(true)');
  assert.equal(s.select.value,'',q);assert.equal(s.precio.value,'',q);
 }
 s.buscar.value='555';s.run('compraFiltrarProductos(true)');
 assert.match(s.estado.textContent,/mismo código/);
});
test('Selección manual y búsqueda vacía permanecen disponibles',()=>{
 const s=escena();s.buscar.value='';s.run('compraFiltrarProductos()');
 assert.match(s.select.innerHTML,/P1/);assert.doesNotMatch(s.select.innerHTML,/P4/);
 s.select.value='P2';s.run('compraPrecioSugerido()');assert.equal(s.precio.value,'3000.00');
 s.select.value='';s.run('compraPrecioSugerido()');assert.equal(s.precio.value,'');
});
test('La protección de suscripción y la confirmación de stock se conservan',()=>{
 assert.match(source,/function compraMostrarAgregar\(\)\{if\(vicoraBloquearEdicion\(\)\)return/);
 assert.match(source,/async function agregarLineaCompra\(e\)\{e.preventDefault\(\);if\(vicoraBloquearEdicion\(\)\)return/);
 assert.match(source,/rpc\('confirmar_compra'/);
 assert.match(fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),/compras\.js\?v=20261221-recargo-compra-v1/);
});
