'use strict';
const fs=require('node:fs'),vm=require('node:vm'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const source=fs.readFileSync(require.resolve('../ventas.js'),'utf8'),index=fs.readFileSync(require.resolve('../index.html'),'utf8');
let style={textContent:''},elements={};
const ctx={document:{getElementById:()=>null,createElement:()=>style,head:{appendChild(){}},addEventListener(){}},window:{},Intl,Date,Number,$:id=>elements[id]??={},console};
vm.createContext(ctx);vm.runInContext(source,ctx);ctx.venCss();ctx.venElegirComprobante('DEMO');
const globalStyles=[...index.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m=>m[1]).join('\n');
const fragment=elements.venModal.innerHTML;
const html='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+globalStyles+'\n'+style.textContent+'</style><div id="venModal">'+fragment+'</div><pre id="result"></pre><script>document.getElementById("result").textContent=["venElegirComun","venElegirArca","venElegirMasTarde"].map(id=>getComputedStyle(document.getElementById(id)).backgroundColor).join("|")</script>';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vicora-color-'));try{const file=path.join(dir,'test.html');fs.writeFileSync(file,html);const out=execFileSync('google-chrome',['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--window-size=390,844','--user-data-dir='+path.join(dir,'profile'),'--dump-dom','file://'+file],{encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','ignore']});assert(out.includes('<pre id="result">rgb(15, 118, 110)|rgb(37, 99, 235)|rgb(233, 238, 243)</pre>'),'Computed mobile colors do not match');console.log('MOBILE_COMPUTED_COLORS_PASS');}finally{fs.rmSync(dir,{recursive:true,force:true});}

// Real browser native number input stepping, using the actual sales renderer.
const qtyElements={venCarrito:{querySelectorAll:()=>[]}};
ctx.$=id=>qtyElements[id];ctx.esc=s=>String(s??'');
vm.runInContext("ventasUI.carrito=[{id:'P1',nombre:'Producto',stock:5,cantidad:1,precio:3000}]",ctx);
ctx.venCarritoPintar();
const qtyHtml='<!doctype html>'+qtyElements.venCarrito.innerHTML+'<pre id="result"></pre><script>const q=document.querySelector("[data-ven-qty]"),values=[q.value];q.stepUp();values.push(q.value);q.stepUp();values.push(q.value);q.stepDown();values.push(q.value);q.value="2.002";q.stepUp();values.push(q.value);q.value="2.002";q.stepDown();values.push(q.value);q.value="5";q.stepUp();values.push(q.value);document.getElementById("result").textContent=values.join("|")</script>';
const qtyDir=fs.mkdtempSync(path.join(os.tmpdir(),'vicora-qty-'));try{const file=path.join(qtyDir,'test.html');fs.writeFileSync(file,qtyHtml);const out=execFileSync('google-chrome',['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--user-data-dir='+path.join(qtyDir,'profile'),'--dump-dom','file://'+file],{encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','ignore']});assert(out.includes('<pre id="result">1|2|3|2|3|2|5</pre>'),'Native sales quantity stepping must use whole numbers');console.log('SALES_QUANTITY_INTEGER_STEPS_PASS');}finally{fs.rmSync(qtyDir,{recursive:true,force:true});}


// Real DOM, synthetic conversion/ARCA only: the same selector is opened from
// Presupuestos after the transaction; no external network or real documents.
const conversionDir=fs.mkdtempSync(path.join(os.tmpdir(),'vicora-pre-comprobante-'));
try{
 const preSource=fs.readFileSync(require.resolve('../presupuestos.js'),'utf8');
 fs.writeFileSync(path.join(conversionDir,'ventas.js'),source);
 fs.writeFileSync(path.join(conversionDir,'presupuestos.js'),preSource);
 const html='<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+globalStyles+'</style></head><body>'+
 '<aside class="sidebar"><button class="menu-item" onclick="mostrarModulo(\'ventas\', this)">Ventas</button></aside><main id="contenidoPrincipal"><div id="preModal"></div></main><pre id="resultado">PENDIENTE</pre>'+
 '<script>'+
 'const $=id=>document.getElementById(id);const esc=s=>String(s??"");const perfil={id_negocio:"LAB"},negocio={nombre:"Laboratorio"};'+
 'const calls=[];const db={rpc:async(name,args)=>{calls.push({name,args});return {data:{ok:true,id_venta:"VEN-LAB-7",total:8000},error:null};}};'+
 'const notificarVicora=()=>{};const clienteVerificarAcceso=async()=>{};const vicoraExigirSuscripcionVigente=async()=>{};'+
 'const vicoraBloquearEdicion=()=>false;const confirmarVicora=async()=>true;const seleccionar=b=>b.classList.add("active");'+
 'window.VICORA_ARCA_UI_HABILITADA=true;window.vicoraArcaIniciarEmision=async(s,o)=>{await o.beforeStart();calls.push({fiscal:s,print:o.print});};'+
 '</script><script src="ventas.js"></script><script src="presupuestos.js"></script><script>'+
 'venCargar=async()=>{};(async()=>{try{preEstilo();preAbrirConversion({id_presupuesto:"PRE-LAB-7",numero:7,id_cliente:"LAB-CLIENTE",cliente:"Laboratorio",total:8000});'+
 'await $("preConvConfirmar").onclick();const ids=["venElegirComun","venElegirArca","venElegirMasTarde"];'+
 'if(!ids.every(id=>$(id)&&!$(id).disabled&&$(id).getBoundingClientRect().width>0)||calls.length!==1||$("preModal"))throw Error("Selector incorrecto");'+
 'await $("venElegirArca").onclick();if(calls.length!==2||calls[0].name!=="vicora_convertir_presupuesto_venta"||calls[1].fiscal.saleRef!=="VEN-LAB-7"||calls[1].print!==true)throw Error("Referencia incorrecta");'+
 '$("resultado").textContent="CONVERSION_COMPROBANTE_PASS";}catch(e){$("resultado").textContent="FAIL: "+e.message;}})();'+
 '</script></body></html>';
 const file=path.join(conversionDir,'conversion.html');fs.writeFileSync(file,html);
 for(const viewport of ['390,844','1365,900']){
  const out=execFileSync('google-chrome',['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--window-size='+viewport,'--virtual-time-budget=5000','--user-data-dir='+path.join(conversionDir,'profile-'+viewport),'--dump-dom','file://'+file],{encoding:'utf8',timeout:30000,maxBuffer:5*1024*1024,stdio:['ignore','pipe','ignore']});
  assert(out.includes('<pre id="resultado">CONVERSION_COMPROBANTE_PASS</pre>'),'Budget conversion browser flow failed: '+viewport+' '+(out.match(/<pre id="resultado">([^<]*)/)||[])[1]);
 }
 console.log('BUDGET_CONVERSION_BROWSER_PASS');
}finally{fs.rmSync(conversionDir,{recursive:true,force:true});}
