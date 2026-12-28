/* Actual UI functions in an isolated DOM harness; no Supabase/ARCA calls. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {client}=require('../arca.js');
function screen(enabled=false,paper='80'){
 const elements={},writes=[],events=[];
 const ctx={document:{addEventListener(){}},window:{VICORA_ARCA_UI_HABILITADA:enabled,vicoraArcaIniciarEmision:async(b,options={})=>{if(options.beforeStart)await options.beforeStart();events.push(['fiscal',b,options]);},open:()=>({document:{open(){},write:s=>writes.push(s),close(){}},addEventListener(){}})},
  localStorage:{getItem:()=>JSON.stringify({papel:paper})},perfil:{id_negocio:'COMMERCE-A'},negocio:{nombre:'Comercio'},esc:s=>String(s??''),Intl,Date,Number,console,
  $:id=>elements[id]??=( {} ),notificarVicora:(...a)=>events.push(['message',...a]),clienteVerificarAcceso:async()=>{},db:{},vicoraBloquearEdicion:()=>false,vicoraExigirSuscripcionVigente:async()=>{}};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(require.resolve('../ventas.js'),'utf8'),ctx);
 vm.runInContext('venDetalle=async id=>events.push(["ticket",id]);venCerrar=()=>events.push(["close"]);',Object.assign(ctx,{events}));
 return {ctx,elements,writes,events};
}
test('ordinary ticket requires no fiscal identity/client and is explicitly nonfiscal on 80mm/58mm/A4',()=>{
 for(const paper of ['80','58','A4']){
  const {ctx,writes,events}=screen(false,paper);
  ctx.venImprimir80({id_venta:'SALE-A',estado:'CONFIRMADA',total:10},[],[]);
  assert.match(writes[0],/NO FISCAL/);assert.match(writes[0],/No válido como factura fiscal/);
  assert.doesNotMatch(writes[0],/CAE N|codAut|Token|Sign/);assert.deepEqual(events,[]);
 }
});
test('per-sale selector never sends automatically and ordinary-ticket/later choices do not call fiscal API',async()=>{
 const {ctx,elements,events}=screen(true);ctx.venElegirComprobante('SALE-A');
 assert.deepEqual(events,[]);assert.match(elements.venModal.innerHTML,/Ticket común \(no fiscal\)/);
 await elements.venElegirComun.onclick();elements.venElegirMasTarde.onclick();
 assert.equal(events.filter(e=>e[0]==='fiscal').length,0);assert.equal(events.filter(e=>e[0]==='ticket').length,1);
});
test('una habilitación del comercio permite elegir libremente el ticket de cada venta, sin reactivar ARCA',async()=>{
 const {ctx,elements,events}=screen(true);
 ctx.venElegirComprobante('VENTA-FISCAL');
 assert.match(elements.venModal.innerHTML,/Ticket común \(no fiscal\)/);
 assert.match(elements.venModal.innerHTML,/Factura electrónica ARCA/);
 assert.equal((elements.venModal.innerHTML.match(/<button\b/g)||[]).length,3);
 assert.doesNotMatch(elements.venModal.innerHTML,/venElegirImprimirArca/);
 assert.doesNotMatch(elements.venModal.innerHTML,/Solicitar habilitación|Habilitar para esta venta/);
 elements.venElegirArca.onclick();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(events.filter(e=>e[0]==='fiscal').map(e=>e[1].saleRef),['VENTA-FISCAL']);
 assert.equal(events.find(e=>e[0]==='fiscal')[2].print,true);
 ctx.venElegirComprobante('VENTA-COMUN');
 await elements.venElegirComun.onclick();
 ctx.venElegirComprobante('VENTA-LUEGO');
 elements.venElegirMasTarde.onclick();
 assert.deepEqual(events.filter(e=>e[0]==='fiscal').map(e=>e[1].saleRef),['VENTA-FISCAL']);
 assert.deepEqual(events.filter(e=>e[0]==='ticket').map(e=>e[1]),['VENTA-COMUN']);
 const disabled=screen(false);
 disabled.ctx.venElegirComprobante('VENTA-SIN-ARCA');
 assert.match(disabled.elements.venModal.innerHTML,/Ticket común/); // selector remains useful without fiscal availability
});

test('explicit invoice choice sends only the existing sale reference, never a commercial mutation',async()=>{
 const {ctx,events}=screen(true);await ctx.venEmitirFiscalDesdeVenta('SALE-A');
 const call=events.find(e=>e[0]==='fiscal');assert.equal(JSON.stringify(call[1]),JSON.stringify({saleRef:'SALE-A'}));
});
test('expired commercial subscription blocks fiscal preparation before calling API',async()=>{
 const {ctx,events}=screen(true);ctx.vicoraExigirSuscripcionVigente=async()=>{throw Error('expired');};
 await ctx.venEmitirFiscalDesdeVenta('SALE-A');assert.equal(events.filter(e=>e[0]==='fiscal').length,0);
});
test('concurrent client retries share one preparation and server errors cannot become success',async()=>{
 let calls=0,resolve;const waiting=new Promise(r=>resolve=r);
 const db={auth:{getSession:async()=>({data:{session:{access_token:'SYNTHETIC'}}})}};
 const c=client({db,apiOrigin:'https://fiscal.invalid',fetchImpl:async()=>{calls++;await waiting;return {ok:true,json:async()=>({status:'PREPARADO_NO_EMITIDO',operation:'11111111-1111-4111-8111-111111111111',document_type:11,can_send:false,runtime_enabled:false})};}});
 const first=c.prepare({saleRef:'SALE-A'}),second=c.prepare({saleRef:'SALE-A'});await new Promise(r=>setImmediate(r));resolve();
 assert.deepEqual(await first,await second);assert.equal(calls,1);
 const rejected=client({db,apiOrigin:'https://fiscal.invalid',fetchImpl:async()=>({ok:false,json:async()=>({status:'PREPARADO_NO_EMITIDO',can_send:false,runtime_enabled:false})})});
 await assert.rejects(rejected.prepare({saleRef:'SALE-A'}));
});
test('timeout does not retry or invoke sale persistence; malformed and foreign-issuer client fields rejected',async()=>{
 let calls=0;const db={auth:{getSession:async()=>({data:{session:{access_token:'SYNTHETIC'}}})}};
 const c=client({db,apiOrigin:'https://fiscal.invalid',fetchImpl:async()=>{calls++;const e=new Error();e.name='AbortError';throw e;}});
 await assert.rejects(c.prepare({saleRef:'SALE-A'}),/no se reenvió/i);assert.equal(calls,1);
 await assert.rejects(c.prepare({saleRef:'SALE-A',issuer:'UNTRUSTED'}));assert.equal(calls,1);
});

test('receipt colors override the global important theme and use a fresh asset version',()=>{
 const source=fs.readFileSync(require.resolve('../ventas.js'),'utf8'), page=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const version=JSON.parse(fs.readFileSync(require.resolve('./fiscal-assets.json'),'utf8')).version;
 assert.ok(page.includes('ventas.js?v='+version));
 assert.ok(page.includes('arca.js?v='+version));
 for(const [id,color] of [['venElegirComun','#0f766e'],['venElegirArca','#2563eb'],['venElegirMasTarde','#e9eef3'],['venImprimir','#0f766e'],['venAnular','#b91c1c']]){
  const rules=[...source.matchAll(/([^{}\n]+)\{([^{}]+)\}/g)];
  assert(rules.some(m=>m[1].split(',').includes('#venModal #'+id)&&m[2].includes('background:'+color+'!important')),id);
 }
});


test('detalle: una entrada fiscal, consulta primero y conserva las acciones comerciales',()=>{const source=fs.readFileSync(require.resolve('../ventas.js'),'utf8');const detail=source.slice(source.indexOf('<div class="ven-modal-foot ven-detalle-actions">'));const footer=detail.slice(0,detail.indexOf('</div>'));assert.match(footer,/id="venEmitirFiscal">Factura electrónica/);assert.doesNotMatch(footer,/venEmitirImprimirFiscal|venEstadoFiscal/);for(const id of ['venImprimir','venDevolucionParcial','venAnular','venCerrarDetalle'])assert.ok(footer.includes('id="'+id+'"'));assert.ok(detail.includes("vicoraArcaConsultarEstado({saleRef:v.id_venta},v.estado==='CONFIRMADA'?{onIssue:token=>venEmitirFiscalDesdeVenta(v.id_venta,true,token)}:{})"));assert.match(footer,/Consultar factura \/ nota de crédito/);});

// Quantity arrows use an integer grid; manually entered fractions retain the existing validation.
test('sales quantity step is one; manual fractional entry and stock checks are unchanged',()=>{
 const {ctx,elements}=screen(false);const input={dataset:{venQty:'P1'},value:'2'};
 elements.venCarrito={querySelectorAll:s=>s==='[data-ven-qty]'?[input]:[]};
 vm.runInContext("ventasUI.carrito=[{id:'P1',nombre:'Producto',stock:5,cantidad:1,precio:3000}]",ctx);
 ctx.venCarritoPintar();assert.match(elements.venCarrito.innerHTML,/min="0" max="5" step="1" value="1" data-ven-qty/);
 input.onchange();assert.equal(ctx.venSubtotal(),6000);
 input.value='0.375';input.onchange();assert.equal(ctx.venSubtotal(),1125);
 for(const invalid of ['0','-1','6']){input.value=invalid;input.onchange();assert.equal(ctx.venSubtotal(),1125);}
});


// Presupuesto convertido: la transacción comercial es única; la misma UI de
// Ventas decide el comprobante y solo la elección explícita inicia ARCA.
function pantallaPresupuesto({respuesta={data:{ok:true,id_venta:'VEN-PRE-001',total:8000},error:null},confirmar=async()=>true}={}){
 const s=screen(true),{ctx,elements,events}=s;
 const boton={disabled:false,textContent:'Confirmar venta',isConnected:true};
 Object.assign(elements,{
  preModal:{innerHTML:'conversion',querySelectorAll:()=>[]},
  preConvConfirmar:boton,
  preConvCerrar:{isConnected:true},preConvCancelar:{isConnected:true},
  preConvModalidad:{value:'CONTADO'},preConvMedio:{value:'EFECTIVO'},
  preConvAnticipo:{value:'0'}
 });
 const nav={};
 ctx.document.getElementById=id=>elements[id]||null;
 ctx.document.querySelector=selector=>selector.includes("mostrarModulo('ventas', this)")?nav:null;
 ctx.seleccionar=b=>{assert.equal(b,nav);events.push(['ventas']);};
 ctx.confirmarVicora=confirmar;
 ctx.db={rpc:async(name,args)=>{events.push(['rpc',name,JSON.parse(JSON.stringify(args))]);return respuesta;}};
 ctx.venCss=()=>{};
 ctx.venCargar=async()=>{events.push(['cargar ventas']);};
 Object.defineProperty(elements.contenidoPrincipal={},'innerHTML',{
  set(){boton.isConnected=false;delete elements.preModal;elements.venModal={};}
 });
 vm.runInContext(fs.readFileSync(require.resolve('../presupuestos.js'),'utf8'),ctx);
 ctx.preCargar=async()=>{};
 ctx.preVer=async()=>{};
 const presupuesto={id_presupuesto:'PRE-A',numero:7,id_cliente:'CLIENTE-A',total:8000};
 return {...s,boton,presupuesto,convertir:()=>ctx.preConfirmarConversion(presupuesto)};
}
test('convertir presupuesto confirma una sola venta y ofrece los tres comprobantes de Ventas',async()=>{
 const s=pantallaPresupuesto();await s.convertir();
 const {events,elements}=s;
 const rpc=events.filter(e=>e[0]==='rpc');
 assert.equal(rpc.length,1);
 assert.equal(rpc[0][1],'vicora_convertir_presupuesto_venta');
 assert.deepEqual(rpc[0][2],{p_id_negocio:'COMMERCE-A',p_id_presupuesto:'PRE-A',p_modalidad_cobro:'CONTADO',p_medio_pago:'EFECTIVO',p_cobrado_inicial:0});
 assert.match(elements.venModal.innerHTML,/Ticket común \(no fiscal\)/);
 assert.match(elements.venModal.innerHTML,/Factura electrónica ARCA/);
 assert.match(elements.venModal.innerHTML,/Más tarde/);
 assert.equal(events.filter(e=>e[0]==='fiscal').length,0);
 await elements.venElegirArca.onclick();
 assert.deepEqual(events.filter(e=>e[0]==='fiscal').map(e=>e[1].saleRef),['VEN-PRE-001']);
 assert.equal(events.find(e=>e[0]==='fiscal')[2].print,true);
 assert.equal(events.filter(e=>e[0]==='rpc').length,1);
});
test('ticket común y más tarde de un presupuesto convertido no llaman a ARCA',async()=>{
 for(const elegir of ['venElegirComun','venElegirMasTarde']){
  const s=pantallaPresupuesto();await s.convertir();await s.elements[elegir].onclick();
  assert.equal(s.events.filter(e=>e[0]==='rpc').length,1);
  assert.equal(s.events.filter(e=>e[0]==='fiscal').length,0);
  assert.deepEqual(s.events.filter(e=>e[0]==='ticket').map(e=>e[1]),elegir==='venElegirComun'?['VEN-PRE-001']:[]);
 }
});
test('cancelación, suscripción vencida y rechazo de conversión no abren selector fiscal',async()=>{
 const cancelada=pantallaPresupuesto({confirmar:async()=>false});await cancelada.convertir();
 assert.equal(cancelada.events.filter(e=>e[0]==='rpc').length,0);
 assert.equal(cancelada.boton.disabled,false);
 const vencida=pantallaPresupuesto();vencida.ctx.vicoraExigirSuscripcionVigente=async()=>{throw Error('Vencida');};
 await vencida.convertir();assert.equal(vencida.events.filter(e=>e[0]==='rpc').length,0);
 const fallida=pantallaPresupuesto({respuesta:{data:null,error:Error('Stock insuficiente')}});await fallida.convertir();
 assert.equal(fallida.events.filter(e=>e[0]==='rpc').length,1);
 for(const s of [cancelada,vencida,fallida]){
  assert.equal(s.events.filter(e=>e[0]==='ventas'||e[0]==='fiscal').length,0);
  assert.equal(s.boton.disabled,false);
 }
});
test('doble clic durante el diálogo de confirmación no duplica la conversión',async()=>{
 let confirmar;
 const s=pantallaPresupuesto({confirmar:()=>new Promise(r=>confirmar=r)});
 const primera=s.convertir();await s.convertir();confirmar(true);await primera;
 assert.equal(s.events.filter(e=>e[0]==='rpc').length,1);
});
test('si falla la vista luego del éxito, la venta queda confirmada y no se ofrece reintentar',async()=>{
 const s=pantallaPresupuesto();s.ctx.mostrarVentas=async()=>{throw Error('Fallo de vista');};
 await s.convertir();
 assert.equal(s.events.filter(e=>e[0]==='rpc').length,1);
 assert.equal(s.events.filter(e=>e[0]==='fiscal').length,0);
 assert.equal(s.boton.disabled,true);
 assert.ok(s.events.some(e=>e[0]==='message'&&e[1]==='Venta registrada'));
 assert.ok(!s.events.some(e=>e[0]==='message'&&e[1]==='No se pudo verificar la conversión'));
});
test('presupuesto convertido anterior abre la venta existente, sin mutaciones ni envío fiscal',async()=>{
 const s=pantallaPresupuesto();await s.ctx.preAbrirVentaVinculada('VEN-ANTERIOR',false);
 assert.deepEqual(s.events.filter(e=>e[0]==='ticket').map(e=>e[1]),['VEN-ANTERIOR']);
 assert.equal(s.events.filter(e=>e[0]==='rpc'||e[0]==='fiscal').length,0);
 const source=fs.readFileSync(require.resolve('../presupuestos.js'),'utf8');
 assert.match(source,/id="preVerVenta">Ver venta y comprobantes/);
 assert.match(source,/preAbrirVentaVinculada\(d\.id_venta,false\)/);
});
test('presupuesto confirmado sin referencia de venta no inventa identificador ni reintenta',async()=>{
 const s=pantallaPresupuesto({respuesta:{data:{ok:true,total:8000},error:null}});
 await s.convertir();
 assert.equal(s.events.filter(e=>e[0]==='rpc').length,1);
 assert.equal(s.events.filter(e=>e[0]==='ventas'||e[0]==='fiscal').length,0);
 assert.equal(s.boton.disabled,true);
 assert.ok(s.events.some(e=>e[0]==='message'&&e[1]==='Venta registrada'));
});

test('cambiar de presupuesto mientras se confirma no registra la operación anterior',async()=>{
 let confirmar;
 const s=pantallaPresupuesto({confirmar:()=>new Promise(r=>confirmar=r)});
 const anterior=s.convertir();s.boton.isConnected=false;confirmar(true);await anterior;
 assert.equal(s.events.filter(e=>e[0]==='rpc'||e[0]==='fiscal').length,0);
});
