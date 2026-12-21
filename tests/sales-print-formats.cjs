const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('ventas.js','utf8');
const saved=new Map();
const elements={venModal:{},venPapel:{},venAvisoCaja:{},venConfigCancelar:{},venConfigGuardar:{}};
let html='';
const w={document:{open(){},write(s){html=s},close(){}},addEventListener(){},focus(){},print(){}};
const ctx=vm.createContext({
 document:{addEventListener(){}},window:{open:()=>w},perfil:{id_negocio:'test-a'},negocio:{nombre:'Prueba'},
 localStorage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)},
 $:id=>elements[id],esc:String,notificarVicora(){}
});
vm.runInContext(source,ctx);
ctx.venAvisoCajaActivo=()=>true;ctx.venAvisoCajaKey=()=> 'cash-warning';
ctx.venCerrar=()=>{};ctx.venToast=()=>{};ctx.venFecha=String;ctx.venDinero=String;ctx.venNumero=String;
const key=ctx.venClaveImpresion();
for(const [value,expected] of [['58','80'],['80','80'],['A4','A4'],['unknown','80']]){
 saved.set(key,JSON.stringify({papel:value}));
 assert.equal(ctx.venPreferenciasImpresion().papel,expected);
 if(value==='58')assert.equal(JSON.parse(saved.get(key)).papel,'80');
 ctx.venConfigImpresion();
 assert.equal(elements.venPapel.value,expected);
 assert.deepEqual([...elements.venModal.innerHTML.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]),['80','A4']);
 ctx.venImprimir80({id_venta:'synthetic',fecha_venta:'2026-12-08',total:1},[],[],w);
 assert.ok(html.includes(expected==='A4'?'@page{size:A4;':'@page{size:80mm 200mm;'));
 assert.ok(html.includes(expected==='A4'?'width:210mm':'width:80mm'));
 assert.ok(!html.includes('58mm'));
}
elements.venPapel.value='58';elements.venConfigGuardar.onclick();
assert.equal(JSON.parse(saved.get(key)).papel,'80');
assert.equal(saved.get('cash-warning'),'true');
ctx.perfil.id_negocio='test-b';assert.equal(ctx.venPreferenciasImpresion().papel,'80');
saved.set(ctx.venClaveImpresion(),'{broken');assert.equal(ctx.venPreferenciasImpresion().papel,'80');
const version=JSON.parse(fs.readFileSync('tests/fiscal-assets.json','utf8')).version;
assert.ok(fs.readFileSync('index.html','utf8').includes('ventas.js?v='+version+'"'));
console.log('SALES_PRINT_A4_80_REGRESSIONS_PASS');
