// Regresion de suscripciones: frontend + reglas estructurales SQL. SIN red ni datos reales.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const home=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const sales=fs.readFileSync(path.join(__dirname,'..','ventas.js'),'utf8');
const sql=fs.readFileSync(path.join(__dirname,'..','DB','MIGRACIONES','20261112_guardia_suscripcion_escrituras.sql'),'utf8');
const start=home.indexOf('async function vicoraExigirSuscripcionVigente()');
const end=home.indexOf('async function obtenerClientesDB()',start);
assert(start>=0 && end>start,'Missing write-only date gate');
const fn=home.slice(start,end);

function dateAR(){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{
    timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(new Date()).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
}
function relativeDate(days) {
  const d=new Date(dateAR()+'T12:00:00.000Z');
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
async function runGate(subscription,dbError=null){
  const eq=[];
  const ctx={
    perfil:{id_negocio:'NEG-SYNTHETIC'},
    clienteVerificarAcceso:async()=>{},
    vicoraSoloLecturaFijar:()=>{},
    db:{from(table){
      assert.equal(table,'suscripciones');
      return {select(fields){
        assert(fields.includes('fecha_fin_prueba'));
        assert(fields.includes('proximo_vencimiento'));
        return {eq(key,val){
          eq.push([key,val]);
          return this;
        },async maybeSingle(){return {data:subscription,error:dbError}}};
      }};
    }},
    Intl,Date,String,Object,Error
  };
  const check=vm.runInNewContext(fn+'; vicoraExigirSuscripcionVigente',ctx);
  let error=null;
  try {await check()} catch(e){error=String(e.message||e)}
  assert.deepEqual(eq,[['id_negocio','NEG-SYNTHETIC'],['id_sistema','SIS-000001']]);
  return error;
}
test('JavaScript principal y formulario de ventas compilan',()=>{
  const inlines=[...home.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script\s*>/gi)];
  for(const m of inlines) if(m[1].trim())new vm.Script(m[1]);
  new vm.Script(sales);
});
test('venta nueva y confirmacion revalidan la suscripcion',()=>{
  assert.match(sales,/async function venNueva\(\)\{if\(vicoraBloquearEdicion\(\)\)return;try\{await vicoraExigirSuscripcionVigente\(\);/);
  assert.match(sales,/let idVenta=null;try\{await venAcceso\(\);await vicoraExigirSuscripcionVigente\(\);/);
});
test('ACTIVA vigente y dia de vencimiento permiten operar',async()=>{
  assert.equal(await runGate({estado:'ACTIVA',proximo_vencimiento:relativeDate(1)}),null);
  assert.equal(await runGate({estado:'ACTIVA',proximo_vencimiento:relativeDate(0)}),null);
});
test('ACTIVA vencida, nula y sin registro niegan',async()=>{
  for(const s of [
    {estado:'ACTIVA',proximo_vencimiento:relativeDate(-1)},
    {estado:'ACTIVA',proximo_vencimiento:null},
    null
  ])assert.match(await runGate(s),/suscripci[oó]n/i);
});
test('prueba dentro del plazo y vencida',async()=>{
  assert.equal(await runGate({estado:'PRUEBA',fecha_fin_prueba:relativeDate(0)}),null);
  assert.match(await runGate({estado:'PRUEBA',fecha_fin_prueba:relativeDate(-1)}),/vencida/i);
});
test('estados VENCIDA, SUSPENDIDA y PENDIENTE niegan aun con fecha futura',async()=>{
  for(const estado of ['VENCIDA','SUSPENDIDA','PENDIENTE'])
    assert.match(await runGate({estado,proximo_vencimiento:relativeDate(20)}),/vencida/i);
});
test('error del servidor nunca permite operar',async()=>{
  assert.match(await runGate({estado:'ACTIVA',proximo_vencimiento:relativeDate(20)},new Error('offline')),/No se pudo verificar/i);
});
test('bloqueo en base incluye RPC SECURITY DEFINER y tablas operativas',()=>{
  assert.match(sql,/RETURNS trigger[\s\S]*SECURITY DEFINER/);
  assert.match(sql,/auth\.uid\(\)/);
  assert.match(sql,/s\.fecha_fin_prueba >= v_hoy/);
  assert.match(sql,/s\.proximo_vencimiento >= v_hoy/);
  assert.match(sql,/REVOKE ALL ON FUNCTION/);
  const m=sql.match(/tablas text\[\] := ARRAY\[([^\]]+)\]/);
  assert(m,'Missing protected table list');
  const protectedTables=[...m[1].matchAll(/'([a-z_]+)'/g)].map(x=>x[1]);
  assert.equal(protectedTables.length,23);
  for(const table of ['ventas','ventas_detalle','clientes','productos','compras','presupuestos','cajas','cobros_clientes'])
    assert(protectedTables.includes(table),table+' not guarded');
  for(const table of ['suscripciones','vicora_solicitudes_pago','pagos','usuarios','negocios'])
    assert(!protectedTables.includes(table),'Renewals/administration must remain accessible: '+table);
});
test('lectura historica de suscripcion no depende del estado ACTIVA',()=>{
  assert.match(home,/Conservamos acceso al historial y a Mi suscripcion/);
  assert.equal(home.includes("if(!suscripciones.some(s=>['ACTIVA','PRUEBA'].includes(String(s.estado||'').toUpperCase())))"),false);
});


// Recordatorio informativo de inicio, independiente de la autorización de escrituras.
const avisoInicio=home.indexOf('function vicoraAvisarVencimiento(lista)');
const avisoFin=home.indexOf('// CLIENTES · Consultas',avisoInicio);
assert(avisoInicio>=0&&avisoFin>avisoInicio,'Missing subscription reminder');
const avisoFn=home.slice(avisoInicio,avisoFin);
const avisoHoy='2026-12-26';
function fechaAviso(dias){
  const d=new Date(avisoHoy+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()+dias);
  return d.toISOString().slice(0,10);
}
function subAviso(estado,dias,extra={}){
  return {id_negocio:'NEG-SYNTHETIC',id_sistema:'SIS-000001',estado,
    fecha_fin_prueba:estado==='PRUEBA'?fechaAviso(dias):null,
    proximo_vencimiento:estado==='ACTIVA'?fechaAviso(dias):null,...extra};
}
function escenaAviso(){
  const memoria=new Map();
  let modal=null;
  function elemento(tag){
    return {tag,id:'',textContent:'',style:{},children:[],
      setAttribute(){},append(...items){this.children.push(...items)},
      focus(){},remove(){if(modal===this)modal=null}};
  }
  const document={
    createElement:elemento,
    getElementById(id){return modal?.id===id?modal:null},
    body:{append(el){modal=el}}
  };
  class FechaFija extends Date{
    constructor(...args){super(...(args.length?args:['2026-12-27T01:00:00Z']))}
  }
  const errores=[];
  const ctx={perfil:{id_negocio:'NEG-SYNTHETIC'},document,Intl,Date:FechaFija,
    sessionStorage:{getItem:k=>memoria.get(k),setItem:(k,v)=>memoria.set(k,v)},
    console:{warn(...args){errores.push(args)}}};
  const avisar=vm.runInNewContext(avisoFn+'; vicoraAvisarVencimiento',ctx);
  return {avisar,modal:()=>modal,errores,
    titulo:()=>modal?.children[0].children[1].textContent,
    destacado:()=>modal?.children[0].children[2].textContent,
    descripcion:()=>modal?.children[0].children[3].textContent,
    cta:()=>modal?.children[0].children[4].children[0].textContent,
    cerrar:()=>modal.children[0].children[4].children[1].onclick()};
}
test('Prueba gratuita recien registrada: nunca interrumpe con 7, 6, 5, 4 o 3 dias restantes',()=>{
  for(let dias=7;dias>=3;dias--){
    const s=escenaAviso();
    s.avisar([subAviso('PRUEBA',dias,{proximo_vencimiento:fechaAviso(1)})]);
    assert.equal(s.modal(),null,'Dias restantes: '+dias);
    assert.deepEqual(s.errores,[]);
  }
});
test('Prueba: aviso amable a 2, 1 y 0 dias, aun sin proximo_vencimiento',()=>{
  for(const [dias,destacado] of [[2,'Faltan 2 días'],[1,'Falta 1 día'],[0,'Último día gratis']]){
    const s=escenaAviso();
    s.avisar([subAviso('PRUEBA',dias)]);
    assert.ok(s.modal());
    assert.match(s.titulo(),/prueba gratuita/i);
    assert.equal(s.destacado(),destacado);
    assert.match(s.descripcion(),/sin compromiso/);
    assert.equal(s.cta(),'Consultar planes');
    assert.deepEqual(s.errores,[]);
  }
});
test('Prueba vencida: mensaje de fin de prueba, sin alterar reglas de consulta',()=>{
  const s=escenaAviso();
  s.avisar([subAviso('PRUEBA',-1)]);
  assert.equal(s.titulo(),'Tu prueba gratuita finalizó');
  assert.equal(s.cta(),'Consultar planes');
  assert.deepEqual(s.errores,[]);
});
test('Suscripcion mensual: conserva aviso desde 7 dias hasta el vencimiento',()=>{
  const lejos=escenaAviso();lejos.avisar([subAviso('ACTIVA',8)]);
  assert.equal(lejos.modal(),null);
  for(const dias of [7,3,1,0,-1]){
    const s=escenaAviso();
    s.avisar([subAviso('ACTIVA',dias)]);
    assert.ok(s.modal());
    assert.match(s.titulo(),/suscripción/i);
    assert.equal(s.cta(),'Consultar renovación');
    assert.deepEqual(s.errores,[]);
  }
});
test('Avisos respetan negocio, sistema, estado y fechas propias de la prueba',()=>{
  const s=escenaAviso();
  s.avisar([
    subAviso('PRUEBA',1,{id_negocio:'OTRO'}),
    subAviso('ACTIVA',1,{id_sistema:'OTRO'}),
    subAviso('SUSPENDIDA',1,{proximo_vencimiento:fechaAviso(1)}),
    subAviso('PRUEBA',1,{fecha_fin_prueba:null,proximo_vencimiento:fechaAviso(1)}),
    subAviso('PRUEBA',1,{fecha_fin_prueba:'sin fecha'})
  ]);
  assert.equal(s.modal(),null);
  assert.deepEqual(s.errores,[]);
});
test('Cerrar el aviso evita repetirlo en la misma sesion y fecha argentina',()=>{
  const s=escenaAviso(),sub=subAviso('PRUEBA',2);
  s.avisar([sub]);assert.ok(s.modal());
  s.cerrar();assert.equal(s.modal(),null);
  s.avisar([sub]);assert.equal(s.modal(),null);
  assert.deepEqual(s.errores,[]);
});
