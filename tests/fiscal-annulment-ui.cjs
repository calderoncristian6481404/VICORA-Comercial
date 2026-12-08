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
 console.log('COMMERCIAL_ANNULMENT_UI_REGRESSIONS_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
