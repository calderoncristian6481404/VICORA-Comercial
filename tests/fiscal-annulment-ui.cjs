// Browser-independent unit regression for the existing commercial RPC handoff.
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('ventas.js','utf8');
async function scenario({error=null,confirm=true,blocked=false}={}){
 const calls=[],alerts=[],button={isConnected:true,disabled:false};
 const elements={venMotivo:{value:'Anulación legítima'},venDevolver:{value:'SI'},venMedioDevolucion:{value:'EFECTIVO'},venOrigenAnulacion:{value:'CAJA_DIARIA'},venConfirmarAnulacion:button};
 const ctx=vm.createContext({
  document:{addEventListener(){}}, window:{}, $:id=>elements[id],
  perfil:{id_negocio:'synthetic'}, clienteVerificarAcceso:async()=>{},
  vicoraBloquearEdicion:()=>blocked, confirmarVicora:async()=>confirm,
  notificarVicora:(...args)=>alerts.push(args),
  db:{rpc:async(...args)=>{calls.push(args);return error?{error}:{data:{ok:true,importe_devuelto:50,devolucion_pendiente:0}}}}
 });
 vm.runInContext(source,ctx);
 let closed=0,reloaded=0;
 ctx.venCerrar=()=>closed++;ctx.venCargar=async()=>{reloaded++};
 await ctx.venEjecutarAnulacion('synthetic-sale',50);
 return {calls,alerts,closed,reloaded,button};
}

async function creditDialogScenario({status='AUTORIZADO_PROD_VERIFICADO',verified=true,kind=13,changeSession=false,credit=true}={}){
 const arca=fs.readFileSync('arca.js','utf8');
 const start=arca.indexOf('async function showStatus(');
 const end=arca.indexOf('\n  }',start)+4;
 assert.ok(start>=0&&end>start);
 let resumed=0,token='session-a',view;
 const make=(tag,text='')=>({tag,textContent:text,children:[],dataset:{},append(...items){this.children.push(...items)},close(){this.open=false},showModal(){this.open=true}});
 const ctx=vm.createContext({
   db:{auth:{getSession:async()=>({data:{session:{access_token:token}}})}},
   generation:1,installation:1,business:'synthetic',node:make,
   dialog:()=>{view={d:make('dialog'),close:make('button','Cerrar')};return view;},
   root:{localStorage:{getItem:()=>null}},
   refresh:async()=>({credit_c_enabled:false})
 });
 vm.runInContext(arca.slice(start,end),ctx);
 await ctx.showStatus({saleRef:'s'},{status,authorization_verified:verified,document_available:true,receipt:{kind,point:1,number:2,cae:'00000000000001',expiry:'20261231'}},credit,token,null,{onVerified:async()=>{resumed++}});
 const next=view.d.children.find(x=>x.textContent==='Continuar anulación comercial');
 if(changeSession)token='session-b';
 if(next)await next.onclick();
 return {present:!!next,resumed};
}

(async()=>{
 const ok=await scenario();
 assert.equal(ok.calls.length,1); assert.equal(ok.calls[0][0],'anular_venta');
 assert.equal(ok.calls[0][1].p_origen_fondos,'CAJA_DIARIA');assert.equal(ok.closed,1);assert.equal(ok.reloaded,1);assert.equal(ok.alerts[0][0],'Venta anulada');
 const fail=await scenario({error:{message:'VICORA_FISCAL_CREDIT_REQUIRED'}});
 assert.equal(fail.calls.length,1);assert.equal(fail.closed,0);assert.equal(fail.reloaded,0);assert.equal(fail.alerts[0][0],'Anulación fiscal pendiente');assert.equal(fail.button.disabled,false);
 const other=await scenario({error:{message:'error cualquiera'}});
 assert.equal(other.alerts[0][0],'No se pudo anular');assert.equal(other.closed,0);
 assert.equal((await scenario({confirm:false})).calls.length,0);
 assert.equal((await scenario({blocked:true})).calls.length,0);
 assert.match(source,/venAnulacionFiscal/);
 assert.match(source,/VICORA_FISCAL_PARTIAL_UNSUPPORTED/);
 for(const kind of [3,8,13])assert.deepEqual(await creditDialogScenario({kind}),{present:true,resumed:1});
 assert.deepEqual(await creditDialogScenario({status:'AUTORIZADO_HOMO_VERIFICADO'}),{present:false,resumed:0});
 assert.deepEqual(await creditDialogScenario({status:'RESULTADO_INCIERTO'}),{present:false,resumed:0});
 assert.deepEqual(await creditDialogScenario({verified:false}),{present:false,resumed:0});
 assert.deepEqual(await creditDialogScenario({kind:11}),{present:false,resumed:0});
 assert.deepEqual(await creditDialogScenario({changeSession:true}),{present:true,resumed:0});
 assert.deepEqual(await creditDialogScenario({credit:false,kind:11}),{present:false,resumed:0});
 console.log('COMMERCIAL_ANNULMENT_UI_REGRESSIONS_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
