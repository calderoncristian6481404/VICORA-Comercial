/* VICORA Comercial · Ventas · Supabase · v1.0
   Requiere globales del index: db, perfil, negocio, seleccionar, esc,
   clienteVerificarAcceso, notificarVicora, confirmarVicora, $.
*/
'use strict';
let venVisibles=15;
function venVerMas(){venVisibles+=15;venPintar();}
const ventasUI={lista:[],productos:[],clientes:[],carrito:[],modalidad:'CONTADO',cliente:'',descuento:0,anticipo:0,medio:'EFECTIVO',busqueda:'',cargando:false,guardando:false};
const venDinero=n=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'}).format(Number(n)||0);
const venNumero=n=>Number(n||0).toLocaleString('es-AR',{maximumFractionDigits:3});
const venFecha=v=>v?new Date(v).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'}):'—';
const venError=e=>String(e?.message||e||'Error desconocido');
const venN=(n)=>Math.round((Number(n)||0)*100)/100;
function venToast(t,m,tipo='info'){notificarVicora(t,m,tipo);}
async function venAcceso(){await clienteVerificarAcceso();if(!db||!perfil?.id_negocio)throw new Error('Sesión no disponible.');}
function venEstado(v){return `<span class="badge ${v==='CONFIRMADA'?'badge-active':v==='ANULADA'?'badge-inactive':''}">${esc(v||'—')}</span>`;}
function venCss(){if(document.getElementById('ventasCss'))return;const s=document.createElement('style');s.id='ventasCss';s.textContent=`
.ven-grid{display:grid;grid-template-columns:1.5fr 1fr;gap:18px}.ven-card{background:#fff;border:1px solid #e2e8f0;border-radius:15px;padding:19px;margin-bottom:16px}.ven-card h3{margin:0 0 15px;color:#172554}.ven-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.ven-row>*{min-width:0}.ven-input,.ven-select{padding:11px;border:1px solid #cbd5e1;border-radius:9px;font:inherit;width:100%;background:#fff}.ven-label{display:block;font-size:12px;color:#475569;font-weight:700;margin-bottom:6px}.ven-field{flex:1;min-width:145px}.ven-items{width:100%;border-collapse:collapse;font-size:13px;min-width:600px}.ven-items th,.ven-items td{padding:11px;border-bottom:1px solid #e2e8f0;text-align:left}.ven-items th{background:#f1f5f9}.ven-table{overflow:auto}.ven-muted{color:#64748b;font-size:12px}.ven-total{font-size:25px;font-weight:800;color:#172554}.ven-totals{display:grid;gap:9px}.ven-totals>div{display:flex;justify-content:space-between;gap:12px}.ven-list{width:100%;border-collapse:collapse;min-width:750px;font-size:13px}.ven-list th,.ven-list td{padding:12px;border-bottom:1px solid #e2e8f0;text-align:left}.ven-list th{background:#f1f5f9}.ven-qty{width:88px}.ven-product{display:flex;justify-content:space-between;gap:10px;padding:11px;border-bottom:1px solid #e2e8f0;align-items:center}.ven-product:last-child{border:0}.ven-busy{opacity:.6;pointer-events:none}.ven-info{padding:12px;border-radius:9px;background:#eff6ff;color:#1e40af;font-size:12px;margin:10px 0}.ven-empty{padding:24px;text-align:center;color:#64748b}.ven-modal{position:fixed;inset:0;z-index:3500;background:#0f172a99;display:grid;place-items:center;padding:18px}.ven-dialog{width:min(750px,100%);max-height:92vh;overflow:auto;background:#fff;border-radius:16px;padding:24px}.ven-dialog h2{color:#172554;margin-bottom:15px}.ven-modal-foot{display:flex;justify-content:flex-end;gap:10px;margin-top:20px}@media(max-width:1000px){.ven-grid{grid-template-columns:1fr}}`;
s.textContent+=`
/* Botones del pie del detalle de venta: colores propios, sin depender del tema global. */
#venCerrarDetalle{background:#475569!important;color:#fff!important;border:1px solid #475569!important;font-weight:700}
#venCerrarDetalle:hover{background:#334155!important;border-color:#334155!important}
#venDevolucionParcial{background:#0d9488!important;color:#fff!important;border:1px solid #0d9488!important;font-weight:700}
#venDevolucionParcial:hover{background:#0f766e!important;border-color:#0f766e!important}
#venCerrarDetalle:focus-visible,#venDevolucionParcial:focus-visible{outline:3px solid #93c5fd;outline-offset:2px}
`;
s.textContent+=`
/* Botones de detalle de venta: estilos con prioridad sobre el tema global */
#venCerrarDetalle,#venCerrar {background:#dc2626!important;color:#fff!important;border:1px solid #dc2626!important;}
#venCerrarDetalle:hover,#venCerrar:hover{background:#b91c1c!important;}
#venAnular {background:#fff1f2!important;color:#be123c!important;border:1px solid #fda4af!important;}
#venAnular:hover{background:#ffe4e6!important;}
#venDevolucionParcial {background:#e6f6f4!important;color:#0f766e!important;border:1px solid #99d9d1!important;}
#venDevolucionParcial:hover{background:#d2efeb!important;}

/* En pantallas pequeñas, todos los botones del detalle deben quedar visibles. */
.ven-modal-foot{display:flex!important;flex-wrap:wrap!important;justify-content:flex-start!important;gap:9px!important;width:100%!important;min-width:0!important}
.ven-modal-foot .vi-client-btn{min-width:0!important;white-space:normal!important;overflow-wrap:break-word!important;flex:1 1 150px!important;padding:12px 10px!important;line-height:1.3!important}
@media(max-width:600px){.ven-modal{padding:8px!important}.ven-dialog{padding:16px!important;max-height:calc(100dvh - 16px)!important;width:100%!important}.ven-modal-foot{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important}.ven-modal-foot .vi-client-btn{width:100%!important;min-height:48px!important}.ven-modal-foot #venCerrarDetalle{order:4}.ven-modal-foot #venImprimir{order:1}.ven-modal-foot #venDevolucionParcial{order:2}.ven-modal-foot #venAnular{order:3}}

/* VICORA: acciones del detalle de ventas, sin desplazamiento horizontal en celular */
#venModal .ven-dialog{max-width:100%;min-width:0;box-sizing:border-box}
#venModal .ven-modal-foot{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;
  width:100%!important;min-width:0!important;gap:10px!important;justify-content:stretch!important}
#venModal .ven-modal-foot > button{display:flex!important;align-items:center!important;justify-content:center!important;
  width:100%!important;max-width:100%!important;min-width:0!important;box-sizing:border-box!important;
  margin:0!important;padding:12px 7px!important;white-space:normal!important;
  overflow-wrap:anywhere!important;word-break:normal!important;line-height:1.25!important;
  font-size:13px!important;text-align:center!important}
#venModal #venCerrarDetalle,#venModal #venCerrar{background:#dc2626!important;color:#fff!important;border-color:#dc2626!important}
#venModal #venConfirmar{background:#15803d!important;color:#fff!important;border-color:#15803d!important}
/* Detalle: un solo acceso fiscal; cerrar neutro en toda la fila. */
#venModal .ven-detalle-actions #venImprimir{order:1}
#venModal .ven-detalle-actions #venEmitirFiscal{order:2}
#venModal .ven-detalle-actions #venDevolucionParcial{order:3}
#venModal .ven-detalle-actions #venAnular{order:4}
#venModal .ven-detalle-actions #venCerrarDetalle{order:5;grid-column:1/-1;background:#e9eef3!important;color:#334155!important;border-color:#dce4ec!important}
#venModal .ven-detalle-actions #venCerrarDetalle:hover:not(:disabled){background:#dce4ec!important;border-color:#cbd5e1!important}
@media(max-width:420px){
 #venModal .ven-dialog{padding:12px!important}
 #venModal .ven-modal-foot > button{font-size:12px!important;padding:12px 5px!important}
}

/* VICORA · Nueva venta: jerarquia visual POS. Solo estilos, sin alterar operaciones. */
#venOverlay{background:rgba(9,19,46,.73);backdrop-filter:blur(3px)}
#venOverlay>.ven-dialog{background:#f3f6fc!important;border:1px solid #d6e1f5;box-shadow:0 25px 85px rgba(7,22,60,.32);padding:22px!important;width:min(1120px,100%)!important}
#venOverlay>.ven-dialog>.ven-row:first-child{background:linear-gradient(105deg,#142b68,#2558c8);padding:15px 19px;border-radius:13px;margin-bottom:18px!important}
#venOverlay>.ven-dialog>.ven-row:first-child h2{color:#fff!important;margin:0;font-size:23px;letter-spacing:.1px}
#venOverlay #venCerrar{background:#fff!important;color:#a51e2b!important;border-color:#fff!important;font-weight:700}
#venOverlay .ven-grid{grid-template-columns:minmax(0,1.35fr) minmax(310px,1fr);gap:17px}
#venOverlay .ven-grid>section{min-width:0}
#venOverlay .ven-card{box-shadow:0 3px 14px rgba(23,37,84,.05);padding:17px!important;border-width:1px 1px 1px 5px!important;margin-bottom:16px}
#venOverlay .ven-grid>section:first-child>.ven-card:first-child{border-color:#d9e5ff!important;border-left-color:#2563eb!important;background:#f9fbff!important}
#venOverlay .ven-grid>section:first-child>.ven-card:nth-child(2){border-color:#e8ddff!important;border-left-color:#7c3aed!important;background:#fcfaff!important}
#venOverlay .ven-grid>section:nth-child(2)>.ven-card{border-color:#cfefdf!important;border-left-color:#16a34a!important;background:#f9fffb!important}
#venOverlay .ven-card h3{display:flex;align-items:center;gap:9px;font-size:17px;margin-bottom:15px!important}
#venOverlay .ven-grid>section:first-child>.ven-card:first-child h3{color:#1d4ed8}
#venOverlay .ven-grid>section:first-child>.ven-card:first-child h3:before{content:'▦';display:grid;place-items:center;width:31px;height:31px;background:#dbeafe;border-radius:9px;font-size:19px}
#venOverlay .ven-grid>section:first-child>.ven-card:nth-child(2) h3{color:#6d28d9}
#venOverlay .ven-grid>section:first-child>.ven-card:nth-child(2) h3:before{content:'▤';display:grid;place-items:center;width:31px;height:31px;background:#ede9fe;border-radius:9px;font-size:19px}
#venOverlay .ven-grid>section:nth-child(2)>.ven-card h3{color:#15803d}
#venOverlay .ven-grid>section:nth-child(2)>.ven-card h3:before{content:'◈';display:grid;place-items:center;width:31px;height:31px;background:#dcfce7;border-radius:9px;font-size:19px}
#venOverlay #venProductoBuscar{border:2px solid #93b7ff;background:#fff;padding:13px 14px;font-size:14px;box-shadow:0 0 0 3px rgba(37,99,235,.045)}
#venOverlay #venProductoBuscar:focus{outline:2px solid #2563eb;outline-offset:1px}
#venOverlay .ven-product{background:#fff;margin:5px 0;padding:11px 10px;border:1px solid #e2e8f0;border-radius:9px}
#venOverlay .ven-product strong{color:#172554}
#venOverlay #venCarrito .ven-items{min-width:490px}
#venOverlay #venCarrito .ven-items th{background:#f0eaff;color:#5b21b6}
#venOverlay #venCarrito .ven-empty{border:1px dashed #c4b5fd;border-radius:10px;background:#f8f5ff}
#venOverlay #venTotales{background:#fff;border:1px solid #bbf7d0;border-radius:13px;padding:14px!important;margin-top:16px!important}
#venOverlay #venTotales .ven-total{font-size:30px;color:#166534}
#venOverlay #venTotales .ven-totals>div:nth-last-child(2){color:#15803d}
#venOverlay #venTotales .ven-totals>div:last-child{padding-top:9px;border-top:1px dashed #cbd5e1}
#venOverlay #venConfirmar{background:#15803d!important;color:#fff!important;border:1px solid #15803d!important;padding:15px!important;border-radius:11px!important;font-size:15px!important;font-weight:800!important;box-shadow:0 5px 13px rgba(21,128,61,.15)}
#venOverlay #venConfirmar:hover{background:#166534!important}
#venOverlay .ven-info{border:1px solid #bfdbfe}
@media(max-width:1000px){#venOverlay .ven-grid{grid-template-columns:1fr}}
@media(max-width:600px){#venOverlay>.ven-dialog{padding:10px!important}#venOverlay>.ven-dialog>.ven-row:first-child{padding:12px!important}#venOverlay>.ven-dialog>.ven-row:first-child h2{font-size:19px}#venOverlay .ven-card{padding:13px!important}#venOverlay #venTotales .ven-total{font-size:25px}}

/* Colores de comprobantes: los ID del modal prevalecen sobre el tema global !important. */
#venModal #venElegirComun,#venModal #venImprimir{background:#0f766e!important;color:#fff!important;border:1px solid #0f766e!important}
#venModal #venElegirComun:hover:not(:disabled),#venModal #venImprimir:hover:not(:disabled){background:#115e59!important;border-color:#115e59!important}
#venModal #venElegirArca,#venModal #venEmitirFiscal{background:#2563eb!important;color:#fff!important;border:1px solid #2563eb!important}
#venModal #venElegirArca:hover:not(:disabled),#venModal #venEmitirFiscal:hover:not(:disabled){background:#1d4ed8!important;border-color:#1d4ed8!important}
#venModal #venElegirMasTarde,#venModal #venCerrarDetalle,#venModal #venEstadoFiscal{background:#e9eef3!important;color:#334155!important;border:1px solid #dce4ec!important}
#venModal #venElegirMasTarde:hover:not(:disabled),#venModal #venCerrarDetalle:hover:not(:disabled),#venModal #venEstadoFiscal:hover:not(:disabled){background:#dce4ec!important;border-color:#cbd5e1!important}
#venModal #venAnular{background:#b91c1c!important;color:#fff!important;border:1px solid #b91c1c!important}
#venModal #venAnular:hover:not(:disabled){background:#991b1b!important;border-color:#991b1b!important}
#venModal #venElegirComun:focus-visible,#venModal #venElegirArca:focus-visible,#venModal #venElegirMasTarde:focus-visible{outline:3px solid #93c5fd;outline-offset:2px}
.ven-fiscal-month{margin:0 0 18px;padding:18px;border:1px solid #ecd7c2;border-radius:16px;background:#fffaf3;color:#442b1d}
.ven-fiscal-month__head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px}
.ven-fiscal-month__head h2{margin:0;font-size:19px;color:#6c361b}
.ven-fiscal-month__head input{max-width:100%;background:#fffdf8;color:#55301a}
.ven-fiscal-month__cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,165px),1fr));gap:10px;margin-top:14px}
.ven-fiscal-month__card{display:grid;gap:6px;padding:12px;border:1px solid #efcfae;border-radius:11px;background:#ffedd9;color:#713619;min-width:0}
.ven-fiscal-month__card--credit{background:#fce8e4;color:#802d26;border-color:#efc4bb}
.ven-fiscal-month__card--net{background:#ffe2a5;color:#593004;border-color:#eac578}
.ven-fiscal-month__card strong{font-size:clamp(17px,2vw,23px);overflow-wrap:anywhere}
.ven-fiscal-month__card small{font-size:12px}
.ven-fiscal-month__notice{margin:12px 0 0;font-size:13px;color:#694731}
`;document.head.appendChild(s);}
const venEstadosFacturacion = {
  FACTURADA: 'Facturada',
  SIN_FACTURAR: 'Sin facturar',
  PENDIENTE: 'Pendiente de verificación',
};
let venCargaActual = 0;

async function mostrarVentas(boton){venVisibles=15;seleccionar(boton);venCss();$('contenidoPrincipal').innerHTML=`<div class="module-header"><div><h1 class="page-title">Ventas</h1><p class="page-subtitle">Registro y seguimiento de ventas · ${esc(negocio.nombre)}</p></div><div class="ven-row"><button class="vi-client-btn alt" id="venConfigPrint">⚙ Impresión</button><button class="vi-client-btn" id="venNueva">+ Nueva venta</button></div></div><section class="ven-fiscal-month" aria-labelledby="venResumenFiscalTitulo">
 <div class="ven-fiscal-month__head">
  <h2 id="venResumenFiscalTitulo">Facturación del mes</h2>
  <div><label class="ven-label" for="venMesFiscal">Mes de emisión</label><input id="venMesFiscal" class="ven-input" type="month" min="2000-01" max="2099-12" placeholder="AAAA-MM"></div>
 </div>
 <div id="venResumenFiscal" aria-live="polite"></div>
</section><div class="ven-card"><div class="ven-row"><div class="ven-field"><label class="ven-label" for="venBuscar">Buscar por número o cliente</label><input id="venBuscar" class="ven-input" placeholder="Ej.: VEN-000001"></div><div><label class="ven-label" for="venFiltro">Estado</label><select id="venFiltro" class="ven-select"><option value="">Todos</option><option>BORRADOR</option><option>CONFIRMADA</option><option>ANULADA</option></select></div><div><label class="ven-label" for="venFiltroFiscal">Facturación</label><select id="venFiltroFiscal" class="ven-select"><option value="">Todas</option>${Object.entries(venEstadosFacturacion).map(([valor, texto])=>`<option value="${valor}">${texto}</option>`).join('')}</select></div><button class="vi-client-btn alt" id="venRecargar">Actualizar</button></div><div class="ven-muted" id="venContador" style="margin:14px 0">Cargando ventas...</div><div class="ven-table" id="venTabla"></div></div><div id="venModal"></div>`;
const mesFiscal=$('venMesFiscal');
const fechaFiscal=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit'});
const partesFiscal=Object.fromEntries(fechaFiscal.formatToParts().map(({type,value})=>[type,value]));
mesFiscal.value=partesFiscal.year+'-'+partesFiscal.month;
mesFiscal.onchange=()=>venCargarResumenFiscal();
$('venConfigPrint').onclick=venConfigImpresion;$('venNueva').onclick=venNueva;$('venRecargar').onclick=venCargar;$('venBuscar').oninput=()=>{venVisibles=15;venPintar();};$('venFiltro').onchange=()=>{venVisibles=15;venPintar();};$('venFiltroFiscal').onchange=()=>{venVisibles=15;venPintar();};await venCargar();}
let venResumenFiscalSolicitud = 0;

async function venCargarResumenFiscal() {
  const panel = $('venResumenFiscal');
  const selector = $('venMesFiscal');
  if (!panel || !selector) return;
  const solicitud = ++venResumenFiscalSolicitud;
  const mes = selector.value;
  const negocioId = perfil?.id_negocio;
  const vigente = () => solicitud === venResumenFiscalSolicitud
    && $('venResumenFiscal') === panel && perfil?.id_negocio === negocioId;
  const aviso = mensaje => {
    panel.innerHTML = '<p class="ven-fiscal-month__notice"></p>';
    panel.firstElementChild.textContent = mensaje;
  };
  if (!/^(?:20[0-9]{2})-(?:0[1-9]|1[0-2])$/.test(mes)) {
    aviso('Seleccioná un mes válido.');
    return;
  }
  aviso('Consultando facturación…');
  try {
    const {data, error} = await db.rpc('vicora_resumen_facturacion_mes', {
      p_negocio: negocioId, p_mes: mes + '-01',
    });
    if (!vigente()) return;
    const total = Array.isArray(data) && data.length === 1 ? data[0] : null;
    const campos = ['facturas', 'notas_credito', 'facturado_centavos', 'creditos_centavos', 'neto_centavos'];
    if (error || !total || campos.some(k => total[k] == null || !Number.isSafeInteger(Number(total[k])))) {
      aviso('No se pudo consultar la facturación. Usá Actualizar para reintentar.');
      return;
    }
    panel.innerHTML = `<div class="ven-fiscal-month__cards">
      <div class="ven-fiscal-month__card"><span>Facturas autorizadas</span><strong>${venDinero(Number(total.facturado_centavos) / 100)}</strong><small>${Number(total.facturas)} comprobantes</small></div>
      <div class="ven-fiscal-month__card ven-fiscal-month__card--credit"><span>Notas de crédito</span><strong>${venDinero(Number(total.creditos_centavos) / 100)}</strong><small>${Number(total.notas_credito)} comprobantes</small></div>
      <div class="ven-fiscal-month__card ven-fiscal-month__card--net"><span>Total neto facturado</span><strong>${venDinero(Number(total.neto_centavos) / 100)}</strong><small>Facturas menos notas de crédito</small></div>
    </div><p class="ven-fiscal-month__notice">Comprobantes autorizados por ARCA, según su fecha de emisión.</p>`;
  } catch (_) {
    if (vigente()) aviso('No se pudo consultar la facturación. Usá Actualizar para reintentar.');
  }
}

async function venCargar() {
  const tabla = $('venTabla');
  if (!tabla) return;
  const carga = ++venCargaActual;
  const vigente = () => carga === venCargaActual && $('venTabla') === tabla;
  tabla.innerHTML = '<div class="ven-empty">Cargando...</div>';
  try {
    await venAcceso();
    if (!vigente()) return;
    void venCargarResumenFiscal();
    const negocioId = perfil.id_negocio;
    const {data, error} = await db.from('ventas')
      .select('id_venta,fecha_venta,cliente,total,modalidad_cobro,estado,cobrado_inicial')
      .eq('id_negocio', negocioId).order('fecha_venta', {ascending: false}).limit(500);
    if (error) throw error;
    if (!vigente() || perfil?.id_negocio !== negocioId) return;
    const ventas = data || [];
    const estados = new Map();
    if (ventas.length) {
      try {
        const respuesta = await db.rpc('vicora_estado_facturacion_ventas', {
          p_negocio: negocioId, p_ventas: ventas.map(venta => venta.id_venta),
        });
        if (!respuesta.error && Array.isArray(respuesta.data)) {
          for (const fila of respuesta.data) estados.set(fila.id_venta, fila.estado_fiscal);
        }
      } catch (_) { /* Las ventas siguen visibles con facturación pendiente de verificación. */ }
    }
    if (!vigente() || perfil?.id_negocio !== negocioId) return;
    ventasUI.lista = ventas.map(venta => {
      const estado = estados.get(venta.id_venta);
      return {...venta, estadoFiscal: Object.hasOwn(venEstadosFacturacion, estado) ? estado : 'PENDIENTE'};
    });
    venPintar();
  } catch (error) {
    if (!vigente()) return;
    tabla.innerHTML = `<div class="ven-empty">${esc(venError(error))}</div>`;
    venToast('No se pudieron cargar las ventas', venError(error), 'error');
  }
}
function venPintar(){const t=$('venTabla');if(!t)return;const q=($('venBuscar')?.value||'').toLocaleLowerCase(),estado=$('venFiltro')?.value||'';const fiscal=$('venFiltroFiscal')?.value||'';const lista=ventasUI.lista.filter(v=>(!fiscal||(v.estadoFiscal||'PENDIENTE')===fiscal)&&(!estado||v.estado===estado)&&(!q||`${v.id_venta} ${v.cliente}`.toLocaleLowerCase().includes(q)));$('venContador').textContent=`Mostrando ${Math.min(venVisibles,lista.length)} de ${lista.length} ventas (últimas 500)`;t.innerHTML=lista.length?`<table class="ven-list"><thead><tr><th>Número</th><th>Fecha</th><th>Cliente</th><th>Total</th><th>Modalidad</th><th>Estado</th><th>Facturación</th><th>Acción</th></tr></thead><tbody>${lista.slice(0,venVisibles).map(v=>`<tr><td><strong>${esc(v.id_venta)}</strong></td><td>${esc(venFecha(v.fecha_venta))}</td><td>${esc(v.cliente)}</td><td>${venDinero(v.total)}</td><td>${esc(v.modalidad_cobro)}</td><td>${venEstado(v.estado)}</td><td>${venEstadosFacturacion[v.estadoFiscal] || venEstadosFacturacion.PENDIENTE}</td><td><button class="vi-client-btn alt" data-ven-ver="${esc(v.id_venta)}">Ver</button></td></tr>`).join('')}</tbody></table>`:'<div class="ven-empty">No hay ventas para mostrar.</div>';if(lista.length>venVisibles)t.insertAdjacentHTML('beforeend',`<div class="vicora-ver-mas"><button class="vi-client-btn alt" onclick="venVerMas()">Ver más</button></div>`);t.querySelectorAll('[data-ven-ver]').forEach(b=>b.onclick=()=>venDetalle(b.dataset.venVer));}
async function venCatalogos(){await venAcceso();const [a,b]=await Promise.all([db.from('productos').select('id_producto,codigo,nombre,precio_venta,stock,unidad_medida,estado').eq('id_negocio',perfil.id_negocio).eq('estado','ACTIVO').order('nombre'),db.from('clientes').select('id_cliente,nombre,apellido,estado').eq('id_negocio',perfil.id_negocio).eq('estado','ACTIVO').order('nombre')]);if(a.error)throw a.error;if(b.error)throw b.error;ventasUI.productos=a.data||[];ventasUI.clientes=b.data||[];}
async function venNueva(){if(vicoraBloquearEdicion())return;try{await vicoraExigirSuscripcionVigente();await venCatalogos();ventasUI.carrito=[];ventasUI.modalidad='CONTADO';ventasUI.cliente='';ventasUI.descuento=0;ventasUI.anticipo=0;ventasUI.medio='EFECTIVO';venFormulario();}catch(e){venToast('No se pudo abrir Nueva venta',venError(e),'error');}}
function venSubtotal(){return venN(ventasUI.carrito.reduce((s,p)=>s+venN(p.cantidad*p.precio),0));}
function venTotal(){return Math.max(0,venN(venSubtotal()-ventasUI.descuento));}
function venFormulario(){const m=$('venModal');if(!m)return;m.innerHTML=`<div class="ven-modal" id="venOverlay"><div class="ven-dialog" style="width:min(1050px,100%)"><div class="ven-row" style="justify-content:space-between;margin-bottom:17px"><h2>Nueva venta</h2><button class="vi-client-btn alt" id="venCerrar">Cerrar</button></div><div class="ven-grid"><section><div class="ven-card"><h3>Productos</h3><div class="ven-row"><div class="ven-field"><input class="ven-input" id="venProductoBuscar" placeholder="Buscar por nombre, código o lector de barras" autocomplete="off"></div></div><div id="venCatalogo" style="max-height:220px;overflow:auto"></div></div><div class="ven-card"><h3>Detalle</h3><div class="ven-table" id="venCarrito"></div></div></section><section><div class="ven-card"><h3>Cliente y cobro</h3><label class="ven-label">Cliente</label><select class="ven-select" id="venCliente"><option value="">Consumidor final</option>${ventasUI.clientes.map(c=>`<option value="${esc(c.id_cliente)}">${esc(`${c.nombre||''} ${c.apellido||''}`.trim())}</option>`).join('')}</select><label class="ven-label" style="margin-top:14px">Modalidad</label><select class="ven-select" id="venModalidad"><option value="CONTADO">Contado</option><option value="CUENTA_CORRIENTE">Cuenta corriente</option><option value="PARCIAL">Pago parcial</option></select><div id="venCobroCampos"></div><label class="ven-label" style="margin-top:14px">Descuento ($)</label><input class="ven-input" type="number" id="venDescuento" min="0" step="0.01" value="0"><div id="venTotales" style="margin-top:20px"></div></div><div class="ven-info">El stock se descuenta únicamente al confirmar. La confirmación registra también el cobro y su movimiento de Caja cuando corresponda.</div><button class="vi-client-btn ok" style="width:100%" id="venConfirmar">Confirmar venta</button><div class="ven-muted" style="margin-top:10px">Si ocurre un error antes de confirmar, la venta puede quedar como borrador.</div></section></div></div></div>`;
$('venCerrar').onclick=venCerrar;$('venProductoBuscar').oninput=venCatalogoPintar;$('venProductoBuscar').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();const q=e.currentTarget.value.trim().toLowerCase();const p=ventasUI.productos.find(p=>String(p.codigo||'').toLowerCase()===q);if(p){venAgregar(p.id_producto);e.currentTarget.value='';venCatalogoPintar();}}};$('venCliente').onchange=e=>{ventasUI.cliente=e.target.value;venResumen();};$('venModalidad').onchange=e=>{ventasUI.modalidad=e.target.value;venCobroPintar();venResumen();};$('venDescuento').oninput=e=>{ventasUI.descuento=venN(e.target.value);venResumen();};$('venConfirmar').onclick=venGuardar;venCatalogoPintar();venCarritoPintar();venCobroPintar();venResumen();}
// Atajo de teclado: Enter confirma la venta solo cuando el foco NO está
// en el lector/buscador ni en campos editables. Conserva la confirmación visual.
// Se registra una sola vez y únicamente actúa si Nueva venta está abierta.
document.addEventListener('keydown', function venAtajoConfirmarVenta(e) {
  if (e.key !== 'Enter' || e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const overlay = document.getElementById('venOverlay');
  const boton = document.getElementById('venConfirmar');
  if (!overlay || !boton || boton.disabled || ventasUI.guardando || !ventasUI.carrito.length) return;
  const activo = document.activeElement;
  if (!activo || !overlay.contains(activo)) return;
  // El lector de barras suele enviar Enter al terminar el código:
  // nunca debe interpretarse como confirmación de la venta.
  if (activo.closest('input, select, textarea, button, [contenteditable="true"], [role="button"]')) return;
  e.preventDefault();
  e.stopPropagation();
  boton.click();
}, true);

function venCerrar(){$('venModal').innerHTML='';}
function venCatalogoPintar(){const el=$('venCatalogo');if(!el)return;const q=($('venProductoBuscar').value||'').trim().toLowerCase();const ps=ventasUI.productos.filter(p=>!q||`${p.codigo||''} ${p.nombre}`.toLowerCase().includes(q)).slice(0,30);el.innerHTML=ps.length?ps.map(p=>`<div class="ven-product"><div><strong>${esc(p.nombre)}</strong> <span class="ven-muted">${esc(p.codigo||'')}</span><div class="ven-muted">${venDinero(p.precio_venta)} · Stock: ${venNumero(p.stock)} ${esc(p.unidad_medida||'')}</div></div><button class="vi-client-btn alt" data-ven-add="${esc(p.id_producto)}" ${Number(p.stock)<=0?'disabled':''}>Agregar</button></div>`).join(''):'<div class="ven-empty">No se encontraron productos.</div>';el.querySelectorAll('[data-ven-add]').forEach(b=>b.onclick=()=>venAgregar(b.dataset.venAdd));}
function venAgregar(id){const p=ventasUI.productos.find(x=>x.id_producto===id);if(!p)return;const actual=ventasUI.carrito.find(x=>x.id===id);if(actual){if(actual.cantidad+1>Number(p.stock)){venToast('Stock insuficiente',p.nombre,'advertencia');return;}actual.cantidad+=1;}else{if(Number(p.stock)<=0)return;ventasUI.carrito.push({id,nombre:p.nombre,codigo:p.codigo,unidad:p.unidad_medida,stock:Number(p.stock),cantidad:1,precio:venN(p.precio_venta)});}venCarritoPintar();venResumen();}
function venCarritoPintar(){const el=$('venCarrito');if(!el)return;el.innerHTML=ventasUI.carrito.length?`<table class="ven-items"><thead><tr><th>Producto</th><th>Cant.</th><th>Precio</th><th>Subtotal</th><th></th></tr></thead><tbody>${ventasUI.carrito.map(p=>`<tr><td>${esc(p.nombre)}</td><td><input class="ven-input ven-qty" type="number" min="0" max="${p.stock}" step="1" value="${p.cantidad}" data-ven-qty="${esc(p.id)}"></td><td>${venDinero(p.precio)}</td><td>${venDinero(venN(p.cantidad*p.precio))}</td><td><button class="vi-client-btn alt" data-ven-del="${esc(p.id)}">Quitar</button></td></tr>`).join('')}</tbody></table>`:'<div class="ven-empty">Agregá productos para comenzar.</div>';el.querySelectorAll('[data-ven-qty]').forEach(inp=>inp.onchange=()=>{const p=ventasUI.carrito.find(x=>x.id===inp.dataset.venQty);if(!p)return;const n=Number(inp.value);if(!Number.isFinite(n)||n<=0||n>p.stock){venToast('Cantidad inválida',`Stock disponible: ${venNumero(p.stock)}`,'advertencia');venCarritoPintar();return;}p.cantidad=Math.round(n*1000)/1000;venCarritoPintar();venResumen();});el.querySelectorAll('[data-ven-del]').forEach(b=>b.onclick=()=>{ventasUI.carrito=ventasUI.carrito.filter(p=>p.id!==b.dataset.venDel);venCarritoPintar();venResumen();});}
function venCobroPintar(){const el=$('venCobroCampos');if(!el)return;const m=ventasUI.modalidad;el.innerHTML=m==='CUENTA_CORRIENTE'?'<p class="ven-info">La venta quedará pendiente de cobro.</p>':`<label class="ven-label" style="margin-top:14px">Medio de pago</label><select class="ven-select" id="venMedio"><option value="EFECTIVO">Efectivo</option><option value="TRANSFERENCIA">Transferencia</option><option value="DEBITO">Débito</option><option value="CREDITO">Crédito</option><option value="OTRO">Otro</option></select>${m==='PARCIAL'?'<label class="ven-label" style="margin-top:14px">Importe cobrado inicialmente ($)</label><input class="ven-input" type="number" id="venAnticipo" min="0.01" step="0.01" value="'+ventasUI.anticipo+'">':''}`;if($('venMedio')){$('venMedio').value=ventasUI.medio;$('venMedio').onchange=e=>ventasUI.medio=e.target.value;}if($('venAnticipo'))$('venAnticipo').oninput=e=>{ventasUI.anticipo=venN(e.target.value);venResumen();};}
function venResumen(){const el=$('venTotales');if(!el)return;const total=venTotal(),cobrado=ventasUI.modalidad==='CONTADO'?total:ventasUI.modalidad==='PARCIAL'?ventasUI.anticipo:0;el.innerHTML=`<div class="ven-totals"><div><span>Subtotal</span><strong>${venDinero(venSubtotal())}</strong></div><div><span>Descuento</span><strong>− ${venDinero(ventasUI.descuento)}</strong></div><hr><div><strong>Total</strong><strong class="ven-total">${venDinero(total)}</strong></div><div><span>Cobro inicial</span><strong>${venDinero(cobrado)}</strong></div><div><span>Saldo pendiente</span><strong>${venDinero(Math.max(0,total-cobrado))}</strong></div></div>`;}
// Integración ARCA opcional: la elección por venta no depende de disponibilidad fiscal.
// El servidor fiscal debe resolver negocio, perfil, representación y emisor desde
// la sesión autenticada; no confiar en IDs ni datos fiscales del navegador.
function venArcaDisponible(){
  return window.VICORA_ARCA_UI_HABILITADA===true
    && typeof window.vicoraArcaIniciarEmision==='function';
}
async function venEmitirFiscalDesdeVenta(idVenta,print=false,expectedToken=null){
  if(typeof window.vicoraArcaIniciarEmision!=='function')return venToast('Facturación fiscal no disponible','El comercio todavía no tiene habilitada la conexión ARCA.','advertencia');
  if(vicoraBloquearEdicion())return;
  try{
    // Idempotencia, verificación de rol, venta confirmada, CAE y tipo fiscal
    // corresponden EXCLUSIVAMENTE al adaptador de servidor, nunca a esta UI.
    await window.vicoraArcaIniciarEmision({saleRef:idVenta},{print,expectedToken,beforeStart:async()=>{await venAcceso();await vicoraExigirSuscripcionVigente();}});
  }catch(e){
    venToast('Facturación pendiente',venError(e),'advertencia');
  }
}
function venElegirComprobante(idVenta){
  const modal=$('venModal');if(!modal)return;
  modal.innerHTML=`<div class="ven-modal"><div class="ven-dialog" role="dialog" aria-modal="true" aria-labelledby="venElegirTitulo" style="width:min(500px,100%)">
    <h2 id="venElegirTitulo">Venta confirmada</h2>
    <p class="ven-info">La venta, el stock y el cobro ya quedaron registrados una sola vez.</p>
    <p class="ven-muted" style="margin:14px 0">¿Qué comprobante querés entregar?</p>
    <div style="display:grid;gap:10px">
      <button type="button" class="vi-client-btn" id="venElegirComun">🧾 Ticket común (no fiscal)</button>
      <button type="button" class="vi-client-btn" id="venElegirArca">📄 Factura electrónica ARCA</button>
      <button type="button" class="vi-client-btn alt" id="venElegirMasTarde">Más tarde</button>
    </div>
    <p class="ven-muted" style="margin-top:15px">El tipo A, B o C se determina según la situación fiscal del emisor y del receptor. También podrás emitir desde el historial.</p>
  </div></div>`;
  $('venElegirComun').onclick=async()=>{const btn=$('venElegirComun');if(btn.disabled)return;btn.disabled=true;const popup=window.open('','_blank');if(popup?.document?.body)popup.document.body.textContent='Preparando ticket VICORA no fiscal…';await venDetalle(idVenta,true,popup);};
  $('venElegirArca').onclick=()=>{venCerrar();return venEmitirFiscalDesdeVenta(idVenta,true);};
  $('venElegirMasTarde').onclick=venCerrar;
}
// Per-business device preference only; never an authorization or accounting rule.
function venAvisoCajaKey(){return 'vicora.aviso-caja.'+perfil.id_negocio;}
function venAvisoCajaActivo(){try{return localStorage.getItem(venAvisoCajaKey())!=='false';}catch(_){return true;}}
async function venAdvertirCaja(modalidad){
 if(modalidad==='CUENTA_CORRIENTE'||!venAvisoCajaActivo())return true;
 await venAcceso();const business=perfil.id_negocio;
 const {data,error}=await db.from('cajas').select('id_caja').eq('id_negocio',business).eq('estado','ABIERTA').limit(1);
 if(error){venToast('No se pudo consultar Caja','La venta todavía no se registró. Intentá consultar nuevamente.','advertencia');return false;}
 if(data?.length)return true;
 return new Promise(resolve=>{
  const d=document.createElement('dialog');d.className='vf-dialog';d.style.cssText='width:min(520px,calc(100vw - 24px));box-sizing:border-box;border:1px solid #dbe5ef;border-radius:20px;padding:24px';
  d.innerHTML='<h2>Caja cerrada</h2><p>Actualmente no tenés una caja abierta.</p><p>Podés continuar con la venta, pero el cobro no quedará asociado a un turno de caja.</p><label>Saldo inicial para abrir caja<input type="number" min="0" step="0.01" value="0" aria-label="Saldo inicial"></label><p role="status"></p>';
  const result=d.querySelector('[role=status]'),balance=d.querySelector('input');let done=false,busy=false;
  const finish=value=>{if(done)return;done=true;d.close();resolve(value);};
  function button(text,color,fn){const b=document.createElement('button');b.type='button';b.textContent=text;b.style.cssText='min-height:46px;padding:12px 16px;margin:8px 8px 0 0;border:0;border-radius:10px;background:'+color+';color:white';b.onclick=fn;d.append(b);return b;}
  const open=button('Abrir caja','#1958ad',async()=>{
   if(busy)return;const amount=Number(balance.value);if(!Number.isFinite(amount)||amount<0){result.textContent='Revisá el saldo inicial.';return;}
   busy=true;open.disabled=cont.disabled=cancel.disabled=true;
   try{await venAcceso();await vicoraExigirSuscripcionVigente();if(perfil.id_negocio!==business)throw Error();const {data,error}=await db.rpc('vicora_abrir_caja',{p_id_negocio:business,p_saldo_inicial:amount});if(error||data?.ok===false)throw Error();finish(true);}
   catch(_){result.textContent='No se pudo confirmar la apertura. Consultá Caja antes de reintentar; la venta sigue sin registrar.';open.disabled=true;}
   finally{busy=false;cont.disabled=cancel.disabled=false;}
  });const cont=button('Continuar sin caja','#0f766e',()=>{if(!busy)finish(true);});const cancel=button('Cancelar','#64748b',()=>{if(!busy)finish(false);});
  d.addEventListener('cancel',e=>{e.preventDefault();if(!busy)finish(false);});d.addEventListener('close',()=>{d.remove();if(!done){done=true;resolve(false);}});document.body.append(d);d.showModal();
 });
}

async function venGuardar(){
 if(vicoraBloquearEdicion())return;
 if(ventasUI.confirmando||ventasUI.guardando)return;
 ventasUI.confirmando=true;
 try{return await venGuardarInterno();}finally{ventasUI.confirmando=false;}
}
async function venGuardarInterno(){if(vicoraBloquearEdicion())return;const cart=ventasUI.carrito.map(p=>({...p})),modalidad=ventasUI.modalidad,idCliente=ventasUI.cliente,descuento=ventasUI.descuento,anticipo=ventasUI.anticipo,medio=ventasUI.medio,total=venTotal();if(!cart.length)return venToast('Faltan productos','Agregá al menos un producto.','advertencia');if(total<=0||descuento<0||descuento>venSubtotal())return venToast('Importe inválido','Revisá el descuento y el total.','advertencia');if(modalidad!=='CONTADO'&&!idCliente)return venToast('Seleccioná un cliente','Cuenta corriente y pago parcial requieren cliente registrado.','advertencia');if(modalidad==='PARCIAL'&&!(anticipo>0&&anticipo<total))return venToast('Cobro parcial inválido','El anticipo debe ser mayor que cero y menor al total.','advertencia');if(cart.some(p=>p.cantidad<=0||p.cantidad>p.stock||!Number.isFinite(p.cantidad)))return venToast('Cantidad inválida','Revisá las cantidades y el stock.','advertencia');if(!await venAdvertirCaja(modalidad))return;const ok=await confirmarVicora('Confirmar venta',`¿Registrar la venta por ${venDinero(total)}? Se descontará stock y se registrará el cobro correspondiente.`);if(!ok)return;ventasUI.guardando=true;const btn=$('venConfirmar');if(btn){btn.disabled=true;btn.textContent='Registrando venta...';}let idVenta=null;try{await venAcceso();await vicoraExigirSuscripcionVigente();const cliente=ventasUI.clientes.find(c=>c.id_cliente===idCliente);const nombreCliente=cliente?`${cliente.nombre||''} ${cliente.apellido||''}`.trim():'Consumidor final';const subtotalBorrador=venN(cart.reduce((s,p)=>s+venN(p.cantidad*p.precio),0));const payload={id_negocio:perfil.id_negocio,id_cliente:idCliente||null,cliente:nombreCliente,subtotal:subtotalBorrador,total:venN(subtotalBorrador-descuento),descuento,modalidad_cobro:modalidad,medio_pago:modalidad==='CUENTA_CORRIENTE'?null:medio,cobrado_inicial:modalidad==='PARCIAL'?anticipo:0,estado:'BORRADOR'};const {data:venta,error:ev}=await db.from('ventas').insert(payload).select('id_venta').single();if(ev)throw ev;idVenta=venta.id_venta;const detalles=cart.map((p,i)=>({id_negocio:perfil.id_negocio,id_venta:idVenta,numero_linea:i+1,id_producto:p.id,cantidad:p.cantidad,precio_unitario:p.precio,subtotal:venN(p.cantidad*p.precio)}));const {error:ed}=await db.from('ventas_detalle').insert(detalles);if(ed)throw ed;const {data:conf,error:ec}=await db.rpc('confirmar_venta',{p_id_negocio:perfil.id_negocio,p_id_venta:idVenta});if(ec)throw ec;if(!conf?.ok)throw new Error('Supabase no confirmó la operación.');venCerrar();venToast('Venta confirmada',`${idVenta} · Total: ${venDinero(conf.total)} · Saldo: ${venDinero(conf.saldo_pendiente)}`,'exito');try{await venCargar();venElegirComprobante(idVenta);}catch(_){venToast('Venta registrada','No se pudo actualizar la vista. Consultá el historial; no vuelvas a registrar la venta.','advertencia');}}catch(e){venToast('No se pudo confirmar',`${venError(e)}${idVenta?' · Borrador: '+idVenta:''}`,'error');if(idVenta){venCerrar();await venCargar();}}finally{ventasUI.guardando=false;if(btn?.isConnected){btn.disabled=false;btn.textContent='Confirmar venta';}}}
async function venDetalle(id,imprimirDirecto=false,ticketWindow=undefined){try{await venAcceso();const [a,b,c,d]=await Promise.all([db.from('ventas').select('*').eq('id_negocio',perfil.id_negocio).eq('id_venta',id).single(),db.from('ventas_detalle').select('numero_linea,id_producto,cantidad,precio_unitario,subtotal').eq('id_negocio',perfil.id_negocio).eq('id_venta',id).order('numero_linea'),db.from('cobros_clientes').select('fecha_cobro,importe,medio_pago,origen,estado').eq('id_negocio',perfil.id_negocio).eq('id_venta',id).order('fecha_cobro'),db.from('cuentas_cobrar').select('saldo_pendiente,estado,total_cobrado').eq('id_negocio',perfil.id_negocio).eq('id_venta',id).maybeSingle()]);for(const r of [a,b,c,d])if(r.error)throw r.error;const v=a.data,det=b.data||[],cob=c.data||[],deuda=d.data;
const idsProductos=[...new Set(det.map(p=>p.id_producto).filter(Boolean))];
const consultaProductos=idsProductos.length
  ? await db.from('productos').select('id_producto,nombre')
      .eq('id_negocio',perfil.id_negocio).in('id_producto',idsProductos)
  : {data:[],error:null};
if(consultaProductos.error)throw consultaProductos.error;
const nombresProductos=new Map((consultaProductos.data||[]).map(p=>[String(p.id_producto),p.nombre]));
det.forEach(p=>{p.nombre_producto=nombresProductos.get(String(p.id_producto))||p.id_producto;});
const modal=$('venModal');modal.innerHTML=`<div class="ven-modal"><div class="ven-dialog"><h2>Venta ${esc(v.id_venta)}</h2><div class="ven-row" style="justify-content:space-between"><span>${esc(venFecha(v.fecha_venta))} · ${esc(v.cliente)}</span>${venEstado(v.estado)}</div><div class="ven-card" style="margin-top:16px"><h3>Productos</h3><div class="ven-table"><table class="ven-items"><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio</th><th>Subtotal</th></tr></thead><tbody>${det.map(p=>{return `<tr><td>${esc(p.nombre_producto||p.id_producto)}</td><td>${venNumero(p.cantidad)}</td><td>${venDinero(p.precio_unitario)}</td><td>${venDinero(p.subtotal)}</td></tr>`;}).join('')}</tbody></table></div><div class="ven-totals" style="margin-top:12px"><div><span>Descuento</span><strong>${venDinero(v.descuento)}</strong></div><div><strong>Total</strong><strong class="ven-total">${venDinero(v.total)}</strong></div><div><span>Saldo pendiente</span><strong>${venDinero(deuda?.saldo_pendiente||0)}</strong></div></div></div><div class="ven-card"><h3>Cobros registrados</h3>${cob.length?cob.map(p=>`<div class="ven-product"><span>${esc(venFecha(p.fecha_cobro))} · ${esc(p.medio_pago)} · ${esc(p.origen)}</span><strong>${venDinero(p.importe)}</strong></div>`).join(''):'<div class="ven-muted">Sin cobros registrados.</div>'}</div><div class="ven-modal-foot ven-detalle-actions"><button class="vi-client-btn" id="venImprimir">Ticket común</button>${v.estado==='CONFIRMADA'?'<button class="vi-client-btn" id="venEmitirFiscal">Factura electrónica</button><button class="vi-client-btn alt" id="venDevolucionParcial">↩ Devolver productos</button><button class="vi-client-btn alt" id="venAnular">Anular venta</button>':v.estado==='ANULADA'?'<button class="vi-client-btn" id="venEmitirFiscal">Consultar factura / nota de crédito</button>':''}<button class="vi-client-btn alt" id="venCerrarDetalle">Cerrar</button></div></div></div>`;$('venCerrarDetalle').onclick=venCerrar;$('venImprimir').onclick=()=>venImprimir80(v,det,cob);if($('venEmitirFiscal'))$('venEmitirFiscal').onclick=async()=>{const btn=$('venEmitirFiscal');if(btn.disabled)return;if(typeof window.vicoraArcaConsultarEstado!=='function')return venToast('Consulta fiscal no disponible','El ticket común sigue disponible. No vuelvas a registrar la venta.','advertencia');btn.disabled=true;try{await window.vicoraArcaConsultarEstado({saleRef:v.id_venta},v.estado==='CONFIRMADA'?{onIssue:token=>venEmitirFiscalDesdeVenta(v.id_venta,true,token)}:{});}catch(_){venToast('Consulta fiscal no disponible','La venta y el ticket común no cambian.','advertencia');}finally{btn.disabled=false;}};if($('venAnular'))$('venAnular').onclick=()=>venAbrirAnulacion(v);if($('venDevolucionParcial'))$('venDevolucionParcial').onclick=()=>venAbrirDevolucionParcial(v.id_venta);;if(imprimirDirecto)venImprimir80(v,det,cob,ticketWindow);}catch(e){if(ticketWindow&&!ticketWindow.closed)ticketWindow.close();venToast('No se pudo abrir la venta',venError(e),'error');}}


// ============================================================
// VICORA · Ticket térmico 80 mm y anulación de ventas
// ============================================================
// Preferencias por negocio y navegador. No son configuración remota ni selección de dispositivo.
function venClaveImpresion(){return 'vicora_impresion_v2_'+String(perfil?.id_negocio||'sin_negocio');}
function venNormalizarPapel(papel){return papel==='A4'?'A4':'80';}
function venPreferenciasImpresion(){
  const base={papel:'80'};
  try{
    const clave=venClaveImpresion();const dato=JSON.parse(localStorage.getItem(clave)||'{}');
    const papel=venNormalizarPapel(dato?.papel);
    if(dato?.papel==='58'){try{localStorage.setItem(clave,JSON.stringify({papel}));}catch(_){}}
    return {papel};
  }
  catch(e){return base;}
}
function venConfigImpresion(){
  const m=$('venModal');if(!m)return;
  const conf=venPreferenciasImpresion();
  m.innerHTML=`<div class="ven-modal"><div class="ven-dialog" style="width:min(520px,100%)">
    <h2>Configuración de impresión</h2>
    <p class="ven-info">Elegí el papel para este negocio en este navegador. La impresora USB o Bluetooth debe estar instalada en el sistema operativo. La selección de impresora se realiza al imprimir.</p>
    <label class="ven-label" for="venPapel">Tamaño del comprobante</label>
    <select id="venPapel" class="ven-select"><option value="80">Ticket térmico 80 mm</option><option value="A4">Hoja A4</option></select>
    <label class="ven-label" style="margin-top:15px"><input type="checkbox" id="venAvisoCaja"> Avisar cuando la caja esté cerrada (este comercio en este navegador)</label><p class="ven-muted" style="margin-top:15px">La reimpresión está disponible desde el detalle de cualquier venta. En el diálogo del navegador, seleccioná el papel y la impresora correcta; el navegador no permite fijarlos automáticamente.</p>
    <div class="ven-modal-foot"><button class="vi-client-btn alt" id="venConfigCancelar">Cancelar</button><button class="vi-client-btn" id="venConfigGuardar">Guardar preferencias</button></div>
  </div></div>`;
  $('venPapel').value=conf.papel;$('venAvisoCaja').checked=venAvisoCajaActivo();
  $('venConfigCancelar').onclick=venCerrar;
  $('venConfigGuardar').onclick=()=>{
    try{localStorage.setItem(venAvisoCajaKey(),String($('venAvisoCaja').checked));localStorage.setItem(venClaveImpresion(),JSON.stringify({papel:venNormalizarPapel($('venPapel').value)}));venCerrar();venToast('Impresión configurada','Preferencias guardadas en este navegador.','exito');}
    catch(e){venToast('No se pudo guardar',venError(e),'error');}
  };
}
function venImprimir80(v,det,cob,reservedWindow=undefined){
  const conf=venPreferenciasImpresion();
  const w=reservedWindow===undefined?window.open('','_blank'):reservedWindow;
  if(!w){venToast('Impresión bloqueada','Permití ventanas emergentes para imprimir.','advertencia');return;}
  const papel=conf.papel;
  const ancho=papel==='A4'?210:80;
  const area=papel==='A4'?190:72;
  const pagina=papel==='A4'?'A4':'80mm 200mm';
  const detalle=(det||[]).map(p=>{
    return `<tr><td colspan="2" class="nombre">${esc(p.nombre_producto||p.id_producto)}</td></tr><tr><td>${esc(venNumero(p.cantidad))} x ${esc(venDinero(p.precio_unitario))}</td><td class="derecha">${esc(venDinero(p.subtotal))}</td></tr>`;
  }).join('');
  const cobrado=(cob||[]).filter(c=>c.estado==='REGISTRADO').reduce((s,c)=>s+Number(c.importe||0),0);
  const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ticket ${esc(v.id_venta)}</title><style>
  @page{size:${pagina};margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#000}
  body{font:12px/1.35 Arial,sans-serif;width:${ancho}mm;padding:3mm 4mm;overflow-wrap:anywhere}
  .ticket{width:100%;max-width:${area}mm;margin:0 auto}
  h1{font-size:17px;text-align:center;margin:0 0 6px}.centro{text-align:center}.derecha{text-align:right}
  .linea{border-top:1px dashed #000;margin:8px 0}.nombre{padding-top:5px}table{width:100%;border-collapse:collapse;table-layout:fixed}td{vertical-align:top;padding:2px 0}td:last-child{width:42%}
  .total{font-size:16px;font-weight:bold}.estado{font-size:16px;font-weight:bold;text-align:center;margin:8px 0}
  @media screen{body{margin:12px auto;border:1px solid #ddd}.ayuda{font:12px Arial;margin:8px auto;text-align:center}}
  @media print{html,body{width:${ancho}mm!important;min-height:0!important}.ayuda{display:none!important}}
  </style></head><body><div class="ticket"><h1>${esc(negocio?.nombre||'VICORA')}</h1><div class="centro">Ticket VICORA · NO FISCAL</div><div class="centro">No válido como factura fiscal</div>
  <div class="linea"></div><div>Venta: ${esc(v.id_venta)}</div><div>Fecha: ${esc(venFecha(v.fecha_venta))}</div>
  <div>Cliente: ${esc(v.cliente||'Consumidor final')}</div><div class="linea"></div>
  <table><tbody>${detalle}</tbody></table><div class="linea"></div>
  <table><tbody><tr><td>Subtotal</td><td class="derecha">${esc(venDinero(v.subtotal))}</td></tr>
  <tr><td>Descuento</td><td class="derecha">${esc(venDinero(v.descuento))}</td></tr>
  <tr class="total"><td>TOTAL</td><td class="derecha">${esc(venDinero(v.total))}</td></tr>
  <tr><td>Cobrado registrado</td><td class="derecha">${esc(venDinero(cobrado))}</td></tr>
  <tr><td>Modalidad</td><td class="derecha">${esc(v.modalidad_cobro||'—')}</td></tr>
  <tr><td>Medio inicial</td><td class="derecha">${esc(v.medio_pago||'—')}</td></tr></tbody></table>
  ${v.estado==='ANULADA'?'<div class="estado">VENTA ANULADA</div>':''}
  <div class="linea"></div><div class="centro">Gracias por su compra</div></div>
  <div class="ayuda">Seleccioná en el diálogo la impresora instalada y el papel ${esc(papel==='A4'?'A4':papel+' mm')}; escala 100 %, márgenes ninguno y encabezados desactivados.</div></body></html>`;
  w.document.open();w.document.write(html);w.document.close();
  w.addEventListener('load',()=>{w.focus();w.print();},{once:true});
}

async function venAbrirAnulacion(v){if(vicoraBloquearEdicion())return;
  if(v.estado!=='CONFIRMADA')return venToast('No disponible','Solo se anulan ventas confirmadas.','advertencia');
  const modal=$('venModal');if(!modal)return;
  try{
    await venAcceso();
    const [c,cc]=await Promise.all([
      db.from('cobros_clientes').select('importe').eq('id_negocio',perfil.id_negocio).eq('id_venta',v.id_venta).eq('estado','REGISTRADO'),
      db.from('cuentas_cobrar').select('saldo_pendiente').eq('id_negocio',perfil.id_negocio).eq('id_venta',v.id_venta).maybeSingle()
    ]);
    if(c.error)throw c.error;
    if(cc.error)throw cc.error;
    const cobrado=venN((c.data||[]).reduce((sum,x)=>sum+Number(x.importe||0),0));
    const deuda=venN(cc.data?.saldo_pendiente||0);
    modal.innerHTML=`<div class="ven-modal"><div class="ven-dialog" style="width:min(540px,100%)">
      <h2>Anular venta ${esc(v.id_venta)}</h2>
      <p class="ven-info">Se restituirá el stock y se cancelará el saldo pendiente. La venta permanecerá en el historial.</p>
      <p class="ven-info">Si esta venta tiene una factura electrónica, consultá su estado y autorizá o conciliá la nota de crédito total antes de confirmar la anulación comercial. No vuelvas a emitir un comprobante cuyo resultado esté pendiente.</p>
      <button type="button" class="vi-client-btn alt" id="venAnulacionFiscal">Consultar factura / nota de crédito</button>
      <div class="ven-card" style="margin-top:12px;padding:14px">
        <div class="ven-totals"><div><span>Total de venta</span><strong>${venDinero(v.total)}</strong></div>
        <div><span>Deuda que se cancelará</span><strong>${venDinero(deuda)}</strong></div>
        <div><span>Dinero cobrado</span><strong>${venDinero(cobrado)}</strong></div></div>
        <div style="margin-top:12px;border-top:1px solid #cbd5e1;padding-top:10px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><strong>DINERO A REINTEGRAR</strong><strong style="font-size:23px;color:#172554">${venDinero(cobrado)}</strong></div>
        <p class="ven-muted" style="margin:7px 0 0">Se reintegra solo si elegís «Sí, se devolvió». El importe definitivo se valida en Supabase.</p>
      </div>
      <label class="ven-label" for="venMotivo">Motivo de anulación (obligatorio)</label>
      <textarea id="venMotivo" class="ven-input" rows="3" maxlength="500" placeholder="Escribí el motivo"></textarea>
      <label class="ven-label" for="venDevolver" style="margin-top:15px">Dinero recibido del cliente</label>
      <select id="venDevolver" class="ven-select"><option value="NO">No se devolvió: dejar pendiente</option><option value="SI">Sí, se devolvió todo lo cobrado</option></select>
      <div id="venMedioWrap" style="display:none;margin-top:12px"><label class="ven-label" for="venMedioDevolucion">Medio de devolución</label>
      <select id="venMedioDevolucion" class="ven-select"><option value="EFECTIVO">Efectivo</option><option value="TRANSFERENCIA">Transferencia</option><option value="DEBITO">Débito</option><option value="CREDITO">Crédito</option><option value="OTRO">Otro</option></select>
      <div id="venOrigenAnulacionWrap" style="margin-top:12px"><label class="ven-label" for="venOrigenAnulacion">¿De dónde saldrá el efectivo?</label>
      <select id="venOrigenAnulacion" class="ven-select"><option value="">Seleccioná el origen del efectivo</option><option value="CAJA_DIARIA">Caja diaria</option><option value="FONDOS_EXTERNOS">Fondos externos</option></select>
      <p class="ven-muted" style="margin-top:6px">Caja diaria exige caja abierta y efectivo suficiente. Fondos externos no modifica Caja diaria.</p></div></div>
      <div class="ven-modal-foot"><button class="vi-client-btn alt" id="venCancelarAnulacion">Cancelar</button>
      <button class="vi-client-btn" id="venConfirmarAnulacion">Confirmar anulación</button></div></div></div>`;
    const actualizar=()=>{
      const mostrar=$('venDevolver').value==='SI'&&cobrado>0;
      $('venMedioWrap').style.display=mostrar?'block':'none';
      $('venOrigenAnulacionWrap').style.display=mostrar&&$('venMedioDevolucion').value==='EFECTIVO'?'block':'none';
    };
    $('venCancelarAnulacion').onclick=()=>venDetalle(v.id_venta);
    $('venAnulacionFiscal').onclick=async()=>{const b=$('venAnulacionFiscal'),business=perfil?.id_negocio;if(!b||b.disabled)return;if(typeof window.vicoraArcaConsultarEstado!=='function')return venToast('Consulta fiscal no disponible','No confirmes una anulación fiscal sin comprobar su nota de crédito.','advertencia');b.disabled=true;try{await window.vicoraArcaConsultarEstado({saleRef:v.id_venta},{annulment:{reason:($('venMotivo')?.value||'').trim(),onVerified:async()=>{if(!b.isConnected||$('venAnulacionFiscal')!==b||perfil?.id_negocio!==business){venToast('Nota de crédito verificada','Volvé a abrir la venta para completar sólo la anulación comercial.','info');return;}await venEjecutarAnulacion(v.id_venta,cobrado);}}});}catch(_){venToast('Consulta fiscal no disponible','No reenvíes comprobantes. Consultá nuevamente o contactá a soporte.','advertencia');}finally{if(b.isConnected)b.disabled=false;}};
    $('venDevolver').onchange=actualizar;
    $('venMedioDevolucion').onchange=actualizar;
    $('venConfirmarAnulacion').onclick=()=>venEjecutarAnulacion(v.id_venta,cobrado);
    actualizar();
  }catch(e){venToast('No se pudo preparar la anulación',venError(e),'error');}
}

async function venEjecutarAnulacion(id,cobrado){if(vicoraBloquearEdicion())return;
  const motivo=($('venMotivo')?.value||'').trim();
  const devolver=$('venDevolver')?.value==='SI';
  const medio=devolver&&cobrado>0?$('venMedioDevolucion')?.value:null;
  const origen=medio==='EFECTIVO'?($('venOrigenAnulacion')?.value||''):'NO_APLICA';
  if(!motivo)return venToast('Motivo obligatorio','Escribí por qué se anula la venta.','advertencia');
  if(medio==='EFECTIVO'&&!['CAJA_DIARIA','FONDOS_EXTERNOS'].includes(origen))
    return venToast('Origen obligatorio','Seleccioná Caja diaria o Fondos externos.','advertencia');
  const detalle=devolver?(cobrado>0?`Se registrará un reintegro de ${venDinero(cobrado)} (${medio==='EFECTIVO'?(origen==='CAJA_DIARIA'?'Caja diaria':'Fondos externos'):medio}).`:'No hay cobros para reintegrar.'):`Quedará pendiente de reintegro ${venDinero(cobrado)}.`;
  const ok=await confirmarVicora('Confirmar anulación',`¿Anular definitivamente la venta ${id}? ${detalle} Se cancelará la deuda pendiente y se repondrá el stock.`);
  if(!ok)return;
  const boton=$('venConfirmarAnulacion');if(boton){boton.disabled=true;boton.textContent='Anulando...';}
  try{
    await venAcceso();
    const {data,error}=await db.rpc('anular_venta',{
      p_id_negocio:perfil.id_negocio,p_id_venta:id,p_motivo:motivo,
      p_devolver_dinero:devolver,p_medio_devolucion:medio,p_origen_fondos:origen
    });
    if(error)throw error;
    if(!data?.ok)throw new Error('La base de datos no confirmó la anulación.');
    venCerrar();await venCargar();
    venToast('Venta anulada',`${id} · Reintegrado: ${venDinero(data.importe_devuelto)} · Pendiente: ${venDinero(data.devolucion_pendiente)}`,'exito');
  }catch(e){if(venError(e).includes('VICORA_FISCAL_CREDIT_REQUIRED')){venToast('Anulación fiscal pendiente','Consultá la factura y su nota de crédito total. La venta, el stock y los reintegros no se modificaron.','advertencia');$('venAnulacionFiscal')?.click();}else venToast('No se pudo anular',venError(e),'error');}
  finally{if(boton?.isConnected){boton.disabled=false;boton.textContent='Confirmar anulación';}}
}

// ============================================================
// VICORA · Devoluciones parciales
// Requiere RPC seguras en Supabase:
// obtener_contexto_devolucion(p_id_venta)
// registrar_devolucion_parcial(p_id_venta,p_productos,p_medio,p_motivo,p_reponer_stock,p_origen_fondos)
// No habilitar en producción hasta instalar/verificar las RPC.
// ============================================================
let venDevolucionEnProceso=false;
let venContextoDevolucion=null;
let venDevDatosFinancieros=null;

async function venAbrirDevolucionParcial(idVenta){if(vicoraBloquearEdicion())return;
  try{
    await venAcceso();
    const {data,error}=await db.rpc('obtener_contexto_devolucion',{p_id_venta:idVenta});
    if(error)throw error;
    if(!data?.ok)throw new Error(data?.mensaje||'No se pudo consultar la devolución.');
    venContextoDevolucion=data;
    venDevDatosFinancieros=null;
    // Datos solo para la vista previa; Supabase sigue validando el importe definitivo.
    try{
      const [v,d,c,r]=await Promise.all([
        db.from('ventas').select('total').eq('id_negocio',perfil.id_negocio).eq('id_venta',idVenta).single(),
        db.from('ventas_detalle').select('id_producto,cantidad,subtotal').eq('id_negocio',perfil.id_negocio).eq('id_venta',idVenta),
        db.from('cuentas_cobrar').select('saldo_pendiente').eq('id_negocio',perfil.id_negocio).eq('id_venta',idVenta).maybeSingle(),
        db.from('devoluciones_detalle').select('id_producto,cantidad,credito').eq('id_negocio',perfil.id_negocio).eq('id_venta',idVenta)
      ]);
      if([v,d,c,r].some(x=>x.error))throw new Error('No se pudo consultar la vista previa');
      venDevDatosFinancieros={total:Number(v.data?.total||0),detalles:d.data||[],devoluciones:r.data||[],deuda:Number(c.data?.saldo_pendiente||0),creditoPrevio:(r.data||[]).reduce((a,x)=>a+Number(x.credito||0),0)};
    }catch(e){console.warn('Vista previa de reintegro no disponible:',e);}
    const productos=(data.productos||[]).filter(p=>Number(p.disponible)>0);
    if(!productos.length){venToast('Sin productos disponibles','Todos los artículos de esta venta ya fueron devueltos.','advertencia');return;}
    const m=$('venModal');if(!m)return;
    m.innerHTML=`<div class="ven-modal"><div class="ven-dialog" style="width:min(850px,100%)">
      <h2>↩ Devolver productos · ${esc(idVenta)}</h2>
      <p class="ven-info">Seleccioná las cantidades a devolver. El importe se calculará respetando los descuentos de la venta y se aplicará primero a la deuda pendiente.</p>
      <div class="ven-table"><table class="ven-items"><thead><tr><th>Producto</th><th>Vendido</th><th>Disponible para devolver</th><th>Devolver</th></tr></thead><tbody>
      ${productos.map(p=>`<tr><td>${esc(p.producto||p.nombre||p.id_producto)}</td><td>${venNumero(p.cantidad_original)}</td><td>${venNumero(p.disponible)}</td><td><input class="ven-input ven-qty" type="number" min="0" max="${Number(p.disponible)}" step="0.001" value="0" data-ven-dev-id="${esc(p.id_producto)}"></td></tr>`).join('')}
      </tbody></table></div>
      <div class="ven-card" style="margin-top:16px">
      <label class="ven-label" for="venDevMotivo">Motivo de devolución (obligatorio)</label>
      <textarea id="venDevMotivo" class="ven-input" maxlength="300" rows="3" placeholder="Explicá por qué se devuelve"></textarea>
      <label style="display:flex;align-items:center;gap:10px;margin-top:14px;font-size:13px"><input type="checkbox" id="venDevReponer" checked> Reincorporar los productos al stock disponible</label>
      <p class="ven-muted" style="margin-top:6px">Desmarcá esta opción si los productos están dañados o no pueden volver a venderse.</p>
      <div id="venDevReintegroInfo" class="ven-info" style="margin-top:14px">Calculando si corresponde un reintegro...</div>
      <div id="venDevMedioWrap" style="display:none"><label class="ven-label" for="venDevMedio">¿Cómo vas a devolver el dinero al cliente?</label>
      <select class="ven-select" id="venDevMedio"><option value="EFECTIVO">Efectivo</option><option value="TRANSFERENCIA">Transferencia</option><option value="DEBITO">Débito</option><option value="CREDITO">Crédito</option><option value="OTRO">Otro</option></select><div id="venDevOrigenWrap" style="margin-top:12px"><label class="ven-label" for="venDevOrigen">¿De dónde saldrá el efectivo?</label><select class="ven-select" id="venDevOrigen"><option value="">Seleccioná el origen del efectivo</option><option value="CAJA_DIARIA">Caja diaria</option><option value="FONDOS_EXTERNOS">Fondos externos</option></select><p class="ven-muted" style="margin-top:6px">Caja diaria exige caja abierta y saldo suficiente. Fondos externos no modifica Caja diaria.</p></div></div>
      <div class="ven-info" id="venDevResumen">Seleccioná al menos un producto.</div></div>
      <div class="ven-modal-foot"><button class="vi-client-btn alt" id="venDevCancelar">Cancelar</button><button class="vi-client-btn ok" id="venDevConfirmar">Confirmar devolución</button></div>
      </div></div>`;
    $('venDevCancelar').onclick=()=>venDetalle(idVenta);
    m.querySelectorAll('[data-ven-dev-id]').forEach(x=>x.addEventListener('input',venActualizarResumenDevolucion));
    $('venDevMedio').onchange=venActualizarOrigenDevolucion;
    $('venDevConfirmar').onclick=()=>venConfirmarDevolucionParcial(idVenta);
    venActualizarOrigenDevolucion();
    venActualizarResumenDevolucion();
  }catch(e){venToast('No se pudo abrir la devolución',venError(e),'error');}
}
function venActualizarOrigenDevolucion(){
  const origenWrap=$('venDevOrigenWrap');
  if(origenWrap)origenWrap.style.display=$('venDevMedio')?.value==='EFECTIVO'?'block':'none';
}

function venSeleccionDevolucion(){
  const inputs=$('venModal')?.querySelectorAll('[data-ven-dev-id]')||[];
  const items=[];
  for(const input of inputs){
    const cantidad=Number(input.value);
    const p=(venContextoDevolucion?.productos||[]).find(x=>String(x.id_producto)===input.dataset.venDevId);
    if(!p||!Number.isFinite(cantidad)||cantidad<0||cantidad>Number(p.disponible)+0.000001||Math.abs(cantidad*1000-Math.round(cantidad*1000))>0.00001)
      throw new Error('Revisá las cantidades. No pueden superar lo disponible ni tener más de tres decimales.');
    if(cantidad>0)items.push({id_producto:p.id_producto,cantidad});
  }
  return items;
}
function venEstimarDevolucion(items){
  const f=venDevDatosFinancieros;
  if(!f)return null;
  const detalles=f.detalles||[], anteriores=f.devoluciones||[];
  const brutoOriginal=detalles.reduce((s,p)=>s+Number(p.subtotal||0),0);
  if(!Number.isFinite(brutoOriginal)||brutoOriginal<=0||!Number.isFinite(f.total)||f.total<=0)return null;
  const productos=new Map();
  for(const p of detalles){
    const id=String(p.id_producto), previo=productos.get(id)||{cantidad:0,bruto:0};
    previo.cantidad+=Number(p.cantidad||0);
    previo.bruto+=Number(p.subtotal||0);
    productos.set(id,previo);
  }
  let brutoAnterior=0;
  for(const d of anteriores){
    const p=productos.get(String(d.id_producto));
    if(!p||p.cantidad<=0)return null;
    brutoAnterior+=Number(d.cantidad||0)*p.bruto/p.cantidad;
  }
  let brutoSeleccionado=0;
  for(const item of items){
    const p=productos.get(String(item.id_producto));
    if(!p||p.cantidad<=0)return null;
    brutoSeleccionado+=p.bruto*Number(item.cantidad)/p.cantidad;
  }
  const brutoNuevo=brutoAnterior+brutoSeleccionado;
  if(brutoNuevo>brutoOriginal+0.00001||!Number.isFinite(brutoNuevo))return null;
  // Mismo criterio de acumulación y redondeo que registrar_devolucion_parcial en Supabase.
  const creditoTotal=Math.abs(brutoNuevo-brutoOriginal)<0.00001
    ? f.total : venN(f.total*brutoNuevo/brutoOriginal);
  const credito=venN(creditoTotal-f.creditoPrevio);
  if(!Number.isFinite(credito)||credito<0||f.creditoPrevio+credito>f.total+0.00001)return null;
  const deudaReducida=Math.min(credito,f.deuda);
  const reintegro=Math.max(0,venN(credito-deudaReducida));
  return {credito,deudaReducida,reintegro,deudaRestante:Math.max(0,venN(f.deuda-deudaReducida))};
}
function venActualizarResumenDevolucion(){
  const el=$('venDevResumen'),info=$('venDevReintegroInfo'),wrap=$('venDevMedioWrap');
  if(!el)return;
  if(wrap)wrap.style.display='none';
  try{
    const items=venSeleccionDevolucion();
    if(!items.length){el.textContent='Seleccioná al menos un producto.';if(info)info.textContent='Elegí los productos para saber si corresponde devolver dinero.';return;}
    const calculo=venEstimarDevolucion(items);
    if(!calculo){
      el.textContent='Importe a reintegrar: no disponible en la vista previa. Supabase calculará el monto definitivo al confirmar.';
      if(info)info.textContent='No se pudo calcular la vista previa. Elegí el medio solo si Supabase determina que corresponde un reintegro.';
      if(wrap)wrap.style.display='block';
      return;
    }
    el.innerHTML=`<div style="display:grid;gap:7px">
      <div style="display:flex;justify-content:space-between;gap:12px"><span>Crédito por productos devueltos (estimado)</span><strong>${venDinero(calculo.credito)}</strong></div>
      <div style="display:flex;justify-content:space-between;gap:12px"><span>Descuento de deuda pendiente</span><strong>${venDinero(calculo.deudaReducida)}</strong></div>
      <div style="display:flex;justify-content:space-between;gap:12px"><span>Deuda restante estimada</span><strong>${venDinero(calculo.deudaRestante)}</strong></div>
      <div style="border-top:1px solid currentColor;opacity:.18"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><strong>DINERO A REINTEGRAR AL CLIENTE</strong><strong style="font-size:23px">${venDinero(calculo.reintegro)}</strong></div>
      <small>Importe estimado. Supabase calcula el monto definitivo al confirmar.</small>
    </div>`;
    if(calculo.reintegro>0){
      if(info)info.textContent='Seleccioná cómo entregarás el dinero indicado abajo.';
      if(wrap)wrap.style.display='block';
    }else{
      if(info)info.textContent='No corresponde reintegrar dinero en esta devolución.';
    }
  }catch(e){el.textContent=venError(e);if(info)info.textContent='Revisá las cantidades seleccionadas.';}
}
async function venConfirmarDevolucionParcial(idVenta){if(vicoraBloquearEdicion())return;
  if(venDevolucionEnProceso)return;
  let items;
  try{items=venSeleccionDevolucion();}catch(e){return venToast('Cantidades inválidas',venError(e),'advertencia');}
  if(!items.length)return venToast('Sin productos','Seleccioná alguna cantidad para devolver.','advertencia');
  const motivo=($('venDevMotivo')?.value||'').trim();
  if(!motivo)return venToast('Motivo obligatorio','Ingresá el motivo de la devolución.','advertencia');
  const medio=$('venDevMedioWrap')?.style.display==='none'?null:$('venDevMedio')?.value;
  const origen=medio==='EFECTIVO'?($('venDevOrigen')?.value||''): 'NO_APLICA';
  if(medio==='EFECTIVO' && !['CAJA_DIARIA','FONDOS_EXTERNOS'].includes(origen))
    return venToast('Origen obligatorio','Seleccioná Caja diaria o Fondos externos.','advertencia');
  const reponer=$('venDevReponer')?.checked===true;
  const ok=await confirmarVicora('Confirmar devolución',`¿Registrar la devolución de ${items.length} producto(s)? ${reponer?'Se reincorporarán al stock.':'No se reincorporarán al stock.'} Supabase calculará el ajuste económico.`);
  if(!ok)return;
  venDevolucionEnProceso=true;
  const boton=$('venDevConfirmar');if(boton){boton.disabled=true;boton.textContent='Registrando...';}
  try{
    await venAcceso();
    const {data,error}=await db.rpc('registrar_devolucion_parcial',{p_id_venta:idVenta,p_productos:items,p_medio:medio,p_motivo:motivo,p_reponer_stock:reponer,p_origen_fondos:origen});
    if(error)throw error;
    if(!data?.ok)throw new Error(data?.mensaje||'La base de datos no confirmó la devolución.');
    venContextoDevolucion=null;venCerrar();await venCargar();
    venToast('Devolución registrada',`Crédito: ${venDinero(data.credito)} · Deuda reducida: ${venDinero(data.deuda_reducida)} · Reintegro: ${venDinero(data.reintegro)}`,'exito');
  }catch(e){if(venError(e).includes('VICORA_FISCAL_PARTIAL_UNSUPPORTED'))venToast('Devolución fiscal parcial no disponible','No se registró la devolución. Contactá a soporte para resolver el comprobante fiscal; no emitas una nota de crédito total para una devolución parcial.','advertencia');else venToast('No se pudo registrar la devolución',venError(e),'error');}
  finally{venDevolucionEnProceso=false;if(boton?.isConnected){boton.disabled=false;boton.textContent='Confirmar devolución';}}
}
