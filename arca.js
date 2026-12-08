/* Optional per-sale fiscal client. No sale RPC or fiscal credentials in the browser. */
(function(root){
'use strict';
let installation=0;
function client({db,apiOrigin,fetchImpl=root.fetch,timeoutMs=60000,businessContext=null,recoveryDelayMs=3000,recoveryAttempts=1,sleep=ms=>new Promise(r=>setTimeout(r,ms)),onDiagnostic=()=>{}}){
  const u=new URL(apiOrigin);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw new Error('Configuración fiscal no disponible.');
  const origin=u.origin,inflight=new Map(),workflows=new Map(),verifiedViews=new WeakMap();
  let negotiated=null; // protocol support only; NEVER a permission cache
  const budget=path=>['capabilities','settings','config'].includes(path)?Math.min(timeoutMs,15000):timeoutMs;
  const pendingStates=['RESULTADO_INCIERTO','PENDIENTE_CONCILIACION','CONSULTA_REGISTRADA'];
  function diagnostic(stage,start,category){try{onDiagnostic({stage,duration_ms:Math.max(0,Date.now()-start),category});}catch(_){} }
  // This local presentation state is not an ARCA response or authorization.
  const waiting=()=>({status:'CONFIRMACION_PENDIENTE',authorization_verified:false,document_available:false,can_send:false,runtime_enabled:false});
  const recovering=value=>pendingStates.includes(value?.status)||value?.status==='CONFIRMACION_PENDIENTE';
  const finalState=value=>['AUTORIZADO_PROD_VERIFICADO','AUTORIZADO_HOMO_VERIFICADO','RECHAZADO','CONFLICTO_BLOQUEADO'].includes(value?.status);
  async function recover(body,expectedToken,credit,value){
    let known=pendingStates.includes(value.status),consultNow=known;
    for(let n=0;n<Math.min(1,Math.max(0,recoveryAttempts))&&recovering(value);n++){
      await sleep(n===0&&consultNow?0:Math.max(0,recoveryDelayMs));
      await boundSession(expectedToken);
      try{
        // An authentic pending response already identifies a committed attempt:
        // no redundant status round-trip or artificial delay before consultation.
        if(!consultNow){
          const observed=await (credit?api.creditStatus(body,expectedToken):api.status(body,expectedToken));
          if(finalState(observed))return observed;
          if(pendingStates.includes(observed.status)){known=true;value=observed;}
          else continue; // a temporary blocked/missing state is not proof of no send
        }
        consultNow=false;
        if(known){
          const result=await (credit?api.creditReconcile(body,expectedToken):api.reconcile(body,expectedToken));
          if(finalState(result)||pendingStates.includes(result.status))value=result;
        }
      }catch(error){consultNow=false;await boundSession(expectedToken);/* consult only; never retry issuance */}
    }
    return value;
  }
  const states=['NO_DISPONIBLE','PREPARADO_NO_EMITIDO','RESULTADO_INCIERTO','BLOQUEADO','EMISION_BLOQUEADA','RECHAZADO','CONFLICTO_BLOQUEADO','DEMO_CONCILIADO_NO_FISCAL','AUTORIZADO_HOMO_VERIFICADO','PENDIENTE_CONCILIACION','CONSULTA_REGISTRADA','AUTORIZADO_PROD_VERIFICADO'];
  function checkedStatus(value){
    if(!states.includes(value.status))throw new Error('Estado fiscal no verificable.');
    const verified=(value.status==='AUTORIZADO_HOMO_VERIFICADO'&&value.environment==='HOMOLOGACION')||
      (value.status==='AUTORIZADO_PROD_VERIFICADO'&&value.environment==='PRODUCCION');
    if(verified){
      if(value.authorization_verified!==true||value.document_available!==true)
        throw new Error('La autorización fiscal no fue comprobada.');
    }else if(value.document_available===true||value.authorization_verified===true)
      throw new Error('Un comprobante pendiente no autoriza documentos fiscales.');
    if(['PENDIENTE_CONCILIACION','CONSULTA_REGISTRADA'].includes(value.status)&&value.environment!=='PRODUCCION')
      throw new Error('Estado de producción no verificable.');
    if(value.receipt!==undefined&&value.receipt!==null){
      const r=value.receipt;
      if(!verified||typeof r!=='object'||!Number.isInteger(r.number)||r.number<1||r.number>99999999||!Number.isInteger(r.point)||r.point<1||r.point>99998||![1,3,6,8,11,13].includes(r.kind)||typeof r.cae!=='string'||!/^\d{14}$/.test(r.cae)||typeof r.expiry!=='string'||!/^\d{8}$/.test(r.expiry)||r.cae==='00000000000000'||Object.keys(r).sort().join(',')!=='cae,date,expiry,kind,number,point'||typeof r.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.date))throw new Error('Datos del comprobante no verificables.');
    }
    return value;
  }
  function checkedCredit(value){checkedStatus(value);if(value.status==='AUTORIZADO_PROD_VERIFICADO'&&![3,8,13].includes(value.receipt?.kind))throw new Error('La respuesta no pertenece a una Nota C.');if(['AUTORIZADO_HOMO_VERIFICADO','DEMO_CONCILIADO_NO_FISCAL'].includes(value.status))throw new Error('Una Nota C requiere evidencia auténtica de producción.');return value;}
  async function complete(body,expectedToken,credit){
    const token=(await boundSession(expectedToken)).access_token,key=(credit?'credit-flow|':'invoice-flow|')+token+'|'+body?.saleRef;
    if(workflows.has(key))return workflows.get(key);
    const work=(async()=>{let value;try{value=await (credit?api.creditRequest(body,token):api.requestAuthorization(body,token));}
      catch(error){
        await boundSession(token);
        try{value=await (credit?api.creditStatus(body,token):api.status(body,token));}
        catch(_){await boundSession(token);if(!error.fiscalUncertain)throw error;value=waiting();}
        if(!pendingStates.includes(value.status)&&!finalState(value)){
          if(!error.fiscalUncertain)throw error;
          value=waiting();
        }
      }
      const result=await recover(body,token,credit,value);await boundSession(token);return result;
    })().finally(()=>workflows.delete(key));workflows.set(key,work);return work;
  }
  async function session(){const {data,error}=await db.auth.getSession();if(error||!data?.session?.access_token)throw new Error('Iniciá sesión nuevamente.');return data.session;}
  async function boundSession(expected){const current=await session();if(expected&&current.access_token!==expected)throw new Error('La sesión cambió. Volvé a consultar la venta.');return current;}
  async function request(path,method,body,token,reauth){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),budget(path)),started=Date.now();
    try{
      const response=await fetchImpl(origin+'/v1/fiscal/'+path,{method,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,
        headers:{Authorization:'Bearer '+token,...(businessContext?{'X-Vicora-Context':businessContext}:{}),...(body?{'Content-Type':'application/json'}:{}),...(reauth?{'X-Vicora-Reauth':reauth}:{})},...(body?{body:JSON.stringify(body)}:{})});
      if(!response.ok){
        const e=new Error(response.status>=500?'La respuesta fiscal aún no pudo confirmarse. No reenvíes.':'La operación fiscal está bloqueada. Revisá permisos y configuración; la venta no se vuelve a registrar.');
        e.fiscalUncertain=response.status>=500;throw e;
      }
      const value=await response.json();
      if(value.can_send!==false||value.runtime_enabled!==false)throw new Error('Respuesta fiscal no válida.');
      diagnostic(path,started,'OK');return value;
    }catch(error){
      diagnostic(path,started,error.name==='AbortError'?'TIMEOUT':'UNAVAILABLE');
      if(error?.name==='AbortError'||error instanceof TypeError||error instanceof SyntaxError){
        const e=new Error('El resultado todavía está siendo verificado. Tu venta ya está registrada; no se reenvió la solicitud.');
        e.fiscalUncertain=true;throw e;
      }
      throw error;
    }finally{clearTimeout(timer);}
  }
  const api={
    async prepare(body,expectedToken){
      if(!body||Object.keys(body).length!==1||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128)throw new Error('Referencia de venta inválida.');
      const s=await boundSession(expectedToken),key=s.access_token+'|'+body.saleRef;
      if(inflight.has(key))return inflight.get(key);
      const promise=request('prepare','POST',{saleRef:body.saleRef},s.access_token).then(value=>{
        if(value.status!=='PREPARADO_NO_EMITIDO'||![1,6,11].includes(value.document_type)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.test(value.operation)||/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(value.operation))throw new Error('Respuesta de preparación no válida.');
        return value;
      }).finally(()=>inflight.delete(key));
      inflight.set(key,promise);return promise;
    },
    async capabilities(expectedToken){
      const token=(await boundSession(expectedToken)).access_token;
      const value=await request('capabilities','GET',null,token);
      if(typeof value.preparation_enabled!=='boolean'||typeof value.configuration_enabled!=='boolean'||!Array.isArray(value.document_types)||value.document_types.some(k=>![1,3,6,8,11,13].includes(k)))throw new Error('Habilitación fiscal no verificable.');
      await boundSession(token);negotiated={token,complete:value.coordinated_completion_enabled===true};
      return value;
    },
    supportsCoordinated(token){return negotiated?.token===token&&negotiated.complete===true;},
    async status(body,expectedToken){
      if(!body||Object.keys(body).length!==1||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128)throw new Error('Referencia de venta inválida.');
      const token=(await boundSession(expectedToken)).access_token;
      const value=checkedStatus(await request('status','POST',{saleRef:body.saleRef},token));
      if(value.status==='AUTORIZADO_PROD_VERIFICADO')verifiedViews.set(value,{token,saleRef:body.saleRef,operation:value.operation});
      return value;
    },
    async requestAuthorization(body,expectedToken){
      if(!body||Object.keys(body).length!==1||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128)throw new Error('Referencia de venta inválida.');
      const capability=await this.capabilities(expectedToken);
      if(capability.completion_enabled!==true||!['LAB_TLS','HOMOLOGACION','PRODUCCION'].includes(capability.completion_mode))throw new Error('La autorización fiscal sigue deshabilitada. La venta no cambia.');
      const token=(await boundSession(expectedToken)).access_token,key='completion|'+token+'|'+body.saleRef;
      if(inflight.has(key))return inflight.get(key);
      const promise=request('request','POST',body,token).then(checkedStatus).finally(()=>inflight.delete(key));inflight.set(key,promise);return promise;
    },
    async reconcile(body,expectedToken){
      if(!body||Object.keys(body).length!==1||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128)throw new Error('Referencia de venta inválida.');
      const capability=await this.capabilities(expectedToken);if(capability.completion_enabled!==true&&capability.reconciliation_enabled!==true)throw new Error('Conciliación fiscal deshabilitada.');
      return checkedStatus(await request('reconcile','POST',body,(await boundSession(expectedToken)).access_token));
    },
    async document(body,format,expectedToken,viewedStatus=null){
      if(!['A4','80mm'].includes(format))throw new Error('Formato no disponible.');
      if(!body||Object.keys(body).length!==1||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128)throw new Error('Referencia de venta inválida.');
      const sessionToken=(await boundSession(expectedToken)).access_token;
      // A verified view from THIS client/session/sale can avoid a separate
      // status HTTP request. It is only a UI hint: /document independently
      // authenticates the session, sale, CAE and current contradiction state.
      const seen=viewedStatus&&verifiedViews.get(viewedStatus);
      const value=seen&&seen.token===sessionToken&&seen.saleRef===body.saleRef&&seen.operation===viewedStatus.operation&&viewedStatus.status==='AUTORIZADO_PROD_VERIFICADO'?checkedStatus(viewedStatus):await this.status(body,sessionToken);
      if(!['AUTORIZADO_HOMO_VERIFICADO','AUTORIZADO_PROD_VERIFICADO'].includes(value.status)||value.authorization_verified!==true||value.document_available!==true)throw new Error('No hay CAE verificado para descargar.');
      const token=(await boundSession(sessionToken)).access_token,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
      try{
        const response=await fetchImpl(origin+'/v1/fiscal/document',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,headers:{Authorization:'Bearer '+token,...(businessContext?{'X-Vicora-Context':businessContext}:{}),'Content-Type':'application/json'},body:JSON.stringify({saleRef:body.saleRef,format})});
        if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='application/pdf')throw new Error('Documento fiscal no disponible.');
        const blob=await response.blob();if(blob.size>8*1024*1024||await blob.slice(0,5).text()!=='%PDF-')throw new Error('Documento fiscal no verificable.');await boundSession(token);return blob;
      }catch(_){throw new Error('Documento fiscal no disponible. La venta no cambia.');}finally{clearTimeout(timer);}
    },
    async creditPrepare(body,expectedToken){
      if(!body||Object.keys(body).sort().join(',')!=='reason,saleRef'||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128||typeof body.reason!=='string'||body.reason.trim().length<5||body.reason.length>512)throw new Error('Venta y motivo legítimo requeridos.');
      const capability=await this.capabilities(expectedToken);if(capability.credit_c_enabled!==true)throw new Error('Notas de crédito deshabilitadas.');
      const value=await request('credit/prepare','POST',body,(await boundSession(expectedToken)).access_token);
      if(![3,8,13].includes(value.document_type)||value.status!=='PREPARADO_NO_EMITIDO'||typeof value.operation!=='string'||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.test(value.operation))throw new Error('Preparación de Nota C no verificable.');return value;
    },
    async creditStatus(body,expectedToken){if(!body||Object.keys(body).length!==1||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128)throw new Error('Venta requerida.');const token=(await boundSession(expectedToken)).access_token,value=checkedCredit(await request('credit/status','POST',body,token));if(value.status==='AUTORIZADO_PROD_VERIFICADO')verifiedViews.set(value,{token,saleRef:body.saleRef,operation:value.operation,credit:true});return value;},
    async creditRequest(body,expectedToken){
      if(!body||Object.keys(body).length!==1||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128)throw new Error('Venta requerida.');
      const capability=await this.capabilities(expectedToken);if(capability.credit_c_enabled!==true||capability.completion_enabled!==true||capability.completion_mode!=='PRODUCCION')throw new Error('Autorización de nota de crédito deshabilitada.');
      const token=(await boundSession(expectedToken)).access_token,key='credit|'+token+'|'+body.saleRef;if(inflight.has(key))return inflight.get(key);
      const work=request('credit/request','POST',body,token).then(checkedCredit).finally(()=>inflight.delete(key));inflight.set(key,work);return work;
    },
    async creditReconcile(body,expectedToken){if(!body||Object.keys(body).length!==1||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128)throw new Error('Venta requerida.');return checkedCredit(await request('credit/reconcile','POST',body,(await boundSession(expectedToken)).access_token));},
    async creditAuthorizeAndConfirm(body,expectedToken){return complete(body,expectedToken,true);},
    async confirmPending(body,expectedToken,credit=false){
      const token=(await boundSession(expectedToken)).access_token;
      const value=await recover(body,token,credit,waiting());await boundSession(token);return value;
    },
    async creditDocument(body,format,expectedToken,viewedStatus=null){
      if(!['A4','80mm'].includes(format))throw new Error('Formato no disponible.');const sessionToken=(await boundSession(expectedToken)).access_token,seen=viewedStatus&&verifiedViews.get(viewedStatus);
      const status=seen?.credit===true&&seen.token===sessionToken&&seen.saleRef===body.saleRef&&seen.operation===viewedStatus.operation?checkedCredit(viewedStatus):await this.creditStatus(body,sessionToken);
      if(status.status!=='AUTORIZADO_PROD_VERIFICADO'||![3,8,13].includes(status.receipt?.kind)||status.authorization_verified!==true||status.document_available!==true)throw new Error('Nota de crédito sin CAE verificado.');
      const token=(await boundSession(expectedToken)).access_token,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
      try{const response=await fetchImpl(origin+'/v1/fiscal/credit/document',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,headers:{Authorization:'Bearer '+token,...(businessContext?{'X-Vicora-Context':businessContext}:{}),'Content-Type':'application/json'},body:JSON.stringify({...body,format})});if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='application/pdf')throw new Error();const blob=await response.blob();if(blob.size>8*1024*1024||await blob.slice(0,5).text()!=='%PDF-')throw new Error();await boundSession(token);return blob;}catch(_){throw new Error('Documento de Nota C no disponible; no se reenvió.');}finally{clearTimeout(timer);}
    },
    async taxSettings(expectedToken){return request('settings','GET',null,(await boundSession(expectedToken)).access_token);},
    async saveTaxSettings(version,data,expectedToken){
      if(!Number.isSafeInteger(version)||version<0||!data||typeof data!=='object')throw new Error('Datos fiscales inválidos.');
      return request('settings','PUT',{version,data},(await boundSession(expectedToken)).access_token);
    },
    async coordinated(body,expectedToken,format=null,inlineOnly=false){
      if(!body||Object.keys(body).join(',')!=='saleRef'||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128||format!==null&&!['A4','80mm'].includes(format))throw new Error('Referencia o formato inválido.');
      const token=(await boundSession(expectedToken)).access_token,key='coordinated|'+token+'|'+body.saleRef;
      if(workflows.has(key))return workflows.get(key);
      const work=(async()=>{
        const result=await request('complete','POST',{...body,...(format?{format}:{})},token);let value=checkedStatus(result.state);
        const operation=value.operation;
        if(result.consultation_performed!==undefined&&typeof result.consultation_performed!=='boolean')throw new Error('Continuación no verificable.');
        if(result.consultation_performed===false&&pendingStates.includes(value.status)){
          value=checkedStatus(await request('reconcile','POST',body,token));await boundSession(token);
          if(value.operation!==operation)throw new Error('La operación cambió.');
        }
        await boundSession(token);let pdf=null;
        if(value.status==='AUTORIZADO_PROD_VERIFICADO'&&(![1,6,11].includes(value.receipt?.kind)||typeof value.operation!=='string'||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.test(value.operation)||/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(value.operation)))throw new Error('Comprobante no verificable.');
        if(result.document_status==='READY'){
          const d=result.document;
          if(value.status!=='AUTORIZADO_PROD_VERIFICADO'||!format||d?.format!==format||d.operation!==value.operation||d.content_type!=='application/pdf'||typeof d.base64!=='string'||d.base64.length>11184812||!/^[A-Za-z0-9+/]*={0,2}$/.test(d.base64))throw new Error('Documento no verificable.');
          const bytes=Uint8Array.from(atob(d.base64),c=>c.charCodeAt(0));pdf=new Blob([bytes],{type:'application/pdf'});
          if(pdf.size>8*1024*1024||await pdf.slice(0,5).text()!=='%PDF-')throw new Error('Documento no verificable.');
        }else if(!['NOT_REQUESTED','UNAVAILABLE','DEFERRED'].includes(result.document_status))throw new Error('Documento no verificable.');
        if(!inlineOnly&&format&&value.status==='AUTORIZADO_PROD_VERIFICADO'&&(result.document_status==='DEFERRED'||result.consultation_performed===false&&result.state.status!=='AUTORIZADO_PROD_VERIFICADO')){
          verifiedViews.set(value,{token,saleRef:body.saleRef,operation:value.operation});
          try{pdf=await api.document(body,format,token,value);}
          catch(_){value=await api.status(body,token);if(value.operation!==operation)throw new Error('La operación cambió.');}
        }
        if(value.status==='AUTORIZADO_PROD_VERIFICADO')verifiedViews.set(value,{token,saleRef:body.saleRef,operation:value.operation});
        await boundSession(token);return {value,pdf};
      })().finally(()=>workflows.delete(key));workflows.set(key,work);return work;
    },
    async authorizeAndConfirm(body,expectedToken){return complete(body,expectedToken,false);},
    async profile(expectedToken){return request('config','GET',null,(await boundSession(expectedToken)).access_token);},
    async saveProfile(profile,reauthenticate,expectedToken){
      const s=await boundSession(expectedToken),fresh=await reauthenticate();
      if(!fresh||fresh===s.access_token)throw new Error('Es necesaria una reautenticación reciente.');
      return request('config','PUT',profile,s.access_token,fresh);
    },
    async enrollmentStatus(expectedToken){
      const value=await request('enrollment','GET',null,(await boundSession(expectedToken)).access_token);
      if(value.environment!=='PRODUCCION'||!['SIN_CONFIGURAR','PENDIENTE_VERIFICACION','HABILITADO','REQUIERE_REVALIDACION'].includes(value.state))throw new Error('Verificación fiscal no disponible.');
      return value;
    },
    async verifyEnrollment(version,reauthenticate,expectedToken){
      if(!Number.isSafeInteger(version)||version<1||typeof reauthenticate!=='function')throw new Error('Configuración fiscal incompleta.');
      const s=await boundSession(expectedToken),fresh=await reauthenticate();
      if(!fresh||fresh===s.access_token)throw new Error('Es necesaria una reautenticación reciente.');
      const value=await request('enrollment','POST',{version},s.access_token,fresh);
      if(value.environment!=='PRODUCCION'||value.state!=='HABILITADO')throw new Error('ARCA no verificó la habilitación fiscal.');
      return value;
    }
  };return api;
}
// Commercial branding is separate from issuer identity and historical fiscal PDFs.
async function commercialNameSetup(api,token,guard){
  const v=dialog('Nombre comercial del local'),msg=node('p');v.d.className+=' vf-setup';msg.setAttribute('role','status');
  v.d.append(node('p','Nombre que aparecerá en los nuevos comprobantes. No modifica la razón social ni las facturas ya autorizadas.'),msg);
  let busy=false,uncertain=false;
  v.close.onclick=()=>{if(!busy)v.d.close();};
  v.d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  v.d.append(v.close);v.d.showModal();
  try{
    await guard();const result=await api.taxSettings(token);await guard();if(!v.d.open)return;
    const {version,data}=result;
    if(!Number.isSafeInteger(version)||version<0||!data||typeof data.receivers!=='object'||typeof data.products!=='object')throw new Error();
    const label=node('label');label.className='vf-setup-field';const input=node('input');input.name='commercialName';input.maxLength=160;input.value=data.branding?.commercial_name||'';
    label.append(node('span','Nombre comercial'),input);v.d.insertBefore(label,msg);
    const save=node('button','Guardar nombre comercial');v.d.insertBefore(save,v.close);
    save.onclick=async()=>{
      if(busy||uncertain||!v.d.open)return;
      const name=input.value.trim();if(!name||name.length>160){msg.textContent='Ingresá el nombre comercial del local.';return;}
      busy=true;save.disabled=input.disabled=v.close.disabled=true;
      try{
        await guard();const next=structuredClone(data);next.branding={...(next.branding||{}),commercial_name:name};
        await api.saveTaxSettings(version,next,token);await guard();
        uncertain=true;msg.textContent='Nombre guardado para nuevos comprobantes. No se emitió ninguna factura.';
      }catch(_){uncertain=true;msg.textContent='No se pudo confirmar el cambio. Cerrá y consultá nuevamente antes de reintentar.';}
      finally{busy=false;v.close.disabled=false;}
    };
  }catch(_){msg.textContent='No se pudo consultar el nombre comercial. No se modificaron datos.';}
}
// Fiscal metadata is requested only for the actual sale, never during enrollment.
async function taxSetup(api,db,business,saleRef,issuerCondition,token,guard){
  const v=dialog('Revisar datos fiscales de esta venta'),msg=node('p');v.d.className+=' vf-setup';msg.setAttribute('role','status');
  v.d.append(node('p','Revisá sólo los datos que faltan para preparar esta factura. La venta ya está registrada; guardar estos datos no emite ni vuelve a registrar la venta.'),msg);
  let busy=false,uncertain=false;
  v.close.onclick=()=>{if(!busy)v.d.close();};
  v.d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  v.d.append(v.close);v.d.showModal();
  try{
    await guard();
    const {data:sale,error:saleError}=await db.from('ventas').select('id_cliente').eq('id_negocio',business).eq('id_venta',saleRef).single();
    if(saleError||!sale)throw new Error();
    const result=await api.taxSettings(token);let version=result.version,data=result.data;
    if(!data||typeof data.receivers!=='object'||typeof data.products!=='object')throw new Error();
    let customer=null,products=[];
    if(sale.id_cliente){
      const r=await db.from('clientes').select('id_cliente,nombre,apellido,documento,condicion_iva_receptor').eq('id_negocio',business).eq('id_cliente',sale.id_cliente).single();
      if(r.error||!r.data)throw new Error();customer=r.data;
    }
    let defaultVat=null;
    if(issuerCondition==='RI'){
      const config=await db.from('vicora_arca_solicitudes_comercio').select('iva_predeterminado,condicion_iva').eq('id_negocio',business).maybeSingle();if(config.error)throw new Error();if(config.data?.condicion_iva==='RI'&&config.data.iva_predeterminado===5)defaultVat=5;
      const r=await db.from('ventas_detalle').select('id_producto').eq('id_negocio',business).eq('id_venta',saleRef);
      if(r.error||!Array.isArray(r.data))throw new Error();
      const ids=[...new Set(r.data.map(x=>x.id_producto).filter(Boolean))];
      if(ids.length){
        const p=await db.from('productos').select('id_producto,nombre,iva_fiscal').eq('id_negocio',business).in('id_producto',ids);
        if(p.error||!Array.isArray(p.data)||p.data.length!==ids.length)throw new Error();products=p.data;
      }
    }else if(!['MONOTRIBUTO','EXENTO'].includes(issuerCondition))throw new Error();
    await guard();if(!v.d.open)return;
    const edits=[],inputs=[];
    function section(title,help){const s=node('section');s.className='vf-setup-section';s.append(node('h3',title),node('p',help));v.d.insertBefore(s,msg);return s;}
    function select(container,title,options){
      const label=node('label');label.className='vf-setup-field';label.append(node('span',title));const input=node('select');
      for(const [key,text] of options){const o=node('option',text);o.value=key;input.append(o);}
      input.value='';label.append(input);container.append(label);inputs.push(input);return input;
    }
    const validRates=['3','9','8','4','5','6','EXENTO','NO_GRAVADO'];
    if(customer){
      const existing=data.receivers[customer.id_cliente];
      const hasCustomerCondition=[1,4,5,6,7,10,13,15,16].includes(customer.condicion_iva_receptor);
      if(hasCustomerCondition&&!customer.documento){msg.textContent='Revisá el documento del cliente desde Clientes. No se modificaron datos fiscales.';return;}
      if(!hasCustomerCondition&&(!customer.documento||!existing||existing.source_document!==customer.documento||![80,96].includes(existing.document_type)||![1,4,5,6,7,10,13,15,16].includes(existing.tax_condition))){
        const s=section('Cliente de la venta',[customer.nombre,customer.apellido].filter(Boolean).join(' ')||'Cliente registrado');
        if(!customer.documento){s.append(node('p','El cliente no tiene documento registrado. Completalo desde Clientes y volvé a consultar esta venta.'));msg.textContent='Falta el documento del cliente. No se modificaron datos fiscales.';return;}
        s.append(node('p','Documento registrado: '+customer.documento));
        const doc=select(s,'Tipo de documento',[['','Seleccionar…'],['80','CUIT'],['96','DNI']]);
        const condition=select(s,'Condición fiscal del cliente',[['','Seleccionar…'],['1','Responsable inscripto'],['4','Exento'],['5','Consumidor final'],['6','Monotributo'],['7','No categorizado'],['13','Monotributista social'],['16','Trabajador independiente promovido']]);
        edits.push({valid:()=>Boolean(doc.value&&condition.value),apply:next=>{next.receivers[customer.id_cliente]={source_document:customer.documento,document_type:Number(doc.value),tax_condition:Number(condition.value)};}});
      }
    }
    const missing=products.filter(p=>p.iva_fiscal==='GENERAL'?defaultVat!==5:!validRates.includes(String(p.iva_fiscal??data.products[p.id_producto]??defaultVat)));
    if(missing.length){
      const s=section('IVA de los productos de esta venta','Indicá la alícuota real de los productos que todavía no tienen un tratamiento fiscal guardado.');
      for(const p of missing){
        const vat=select(s,p.nombre,[['','Seleccionar…'],['3','0%'],['9','2,5%'],['8','5%'],['4','10,5%'],['5','21%'],['6','27%'],['EXENTO','Exento'],['NO_GRAVADO','No gravado']]);
        edits.push({valid:()=>Boolean(vat.value),apply:next=>{next.products[p.id_producto]=['EXENTO','NO_GRAVADO'].includes(vat.value)?vat.value:Number(vat.value);}});
      }
    }
    if(!edits.length){msg.textContent='No se detectaron datos fiscales faltantes en esta venta. La preparación pudo bloquearse por otro motivo; consultá el estado o contactá a soporte VICORA. No se solicitó emitir.';return;}
    const save=node('button','Guardar datos faltantes');save.dataset.action='save';v.d.insertBefore(save,v.close);
    save.onclick=async()=>{
      if(busy||uncertain||!v.d.open)return;
      if(edits.some(e=>!e.valid())){msg.textContent='Completá los datos indicados.';return;}
      const next=structuredClone(data);for(const e of edits)e.apply(next);
      busy=true;save.disabled=true;v.close.disabled=true;for(const input of inputs)input.disabled=true;
      try{
        await guard();const saved=await api.saveTaxSettings(version,next,token);await guard();version=saved.version;data=saved.data;
        uncertain=true;msg.textContent='Datos guardados. Cerrá y volvé a consultar la misma venta antes de emitir; no vuelvas a registrarla.';
      }catch(_){uncertain=true;msg.textContent='No se pudo confirmar el cambio. Cerrá y consultá nuevamente antes de reintentar.';}
      finally{busy=false;v.close.disabled=false;save.disabled=true;}
    };
  }catch(_){msg.textContent='No se pudo consultar la información fiscal de esta venta. El ticket común sigue disponible.';}
}
function node(tag,text){const e=document.createElement(tag);if(text)e.textContent=text;if(tag==='button'){e.type='button';e.dataset.action=/Nota|crédito/i.test(text||'')?'credit':/Descargar/i.test(text||'')?'download':/Imprimir/i.test(text||'')?'print':/Cerrar|Cancelar|Más tarde/.test(text||'')?'close':'fiscal';if(document.createElementNS){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS('http://www.w3.org/2000/svg','path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');path.setAttribute('d',({print:'M6 9V3h12v6M6 18H4V9h16v9h-2M6 14h12v7H6Z',download:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',close:'M6 6l12 12M6 18L18 6',credit:'M5 7h14v14H5ZM8 3h8v4M8 12h8M8 16h6',fiscal:'M6 3h9l3 3v15H6ZM14 3v5h4M9 12h6M9 16h6'})[e.dataset.action]);svg.append(path);e.insertBefore(svg,e.firstChild);}}return e;}
function fiscalStyle(){
 if(document.getElementById('vicoraFiscalStyle'))return;
 const style=node('style');style.id='vicoraFiscalStyle';style.textContent=`
 .vf-dialog{font-family:inherit;color:#19334f!important;background:#fff!important;border:1px solid #dbe5ef!important;border-radius:22px!important;padding:clamp(18px,3vw,30px)!important;box-shadow:0 24px 80px #102a4350;max-width:calc(100vw - 24px)!important;max-height:calc(100dvh - 32px)!important;overflow:auto!important;overflow-wrap:anywhere}
 .vf-dialog::backdrop{background:#0c203a99;backdrop-filter:blur(3px)}.vf-dialog h2{font-size:clamp(21px,4vw,27px);line-height:1.25;margin:0 0 18px}.vf-dialog h3{font-size:17px;margin:20px 0 10px}.vf-dialog p{line-height:1.6}.vf-dialog label{font-weight:600;font-size:14px}.vf-dialog input:not([type=checkbox]):not([type=hidden]),.vf-dialog select,.vf-dialog textarea{box-sizing:border-box;width:100%;min-height:46px;padding:11px 13px;border:1px solid #b9cada;border-radius:11px;background:#f9fbfd;color:#19334f;font:inherit;margin:8px 0 15px}.vf-dialog textarea{min-height:100px;resize:vertical}.vf-dialog button{min-height:46px;max-width:100%;padding:12px 17px;margin:6px 8px 6px 0;border:1px solid transparent;border-radius:12px;background:#1958ad;color:#fff;font:inherit;font-weight:700;cursor:pointer;white-space:normal}.vf-dialog button{display:inline-flex;align-items:center;justify-content:center;gap:8px}.vf-dialog button svg{flex:none;width:18px;height:18px}.vf-dialog button:disabled{opacity:.55;cursor:wait}.vf-dialog button[data-action=close]{background:#e9eef3;color:#334155}.vf-dialog button[data-action=credit]{background:#9a4c05;color:#fff}.vf-dialog button[data-action=download]{background:#e8eef5;color:#24415d}.vf-dialog button[data-action=print]{background:#036eaa}.vf-dialog [data-state=success]{padding:14px;border-radius:12px;background:#e8f7ef;color:#166534}.vf-dialog [data-state=info]{padding:14px;border-radius:12px;background:#eff6ff;color:#1e40af}.vf-dialog [data-state=pending]{padding:14px;border-radius:12px;background:#fff4d8;color:#784800}.vf-dialog [data-state=error]{padding:14px;border-radius:12px;background:#fff0f0;color:#991b1b}.vf-spinner{width:28px;height:28px;border:3px solid #dce8f5;border-top-color:#1958ad;border-radius:50%;animation:vfspin 1s linear infinite}@keyframes vfspin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.vf-spinner{animation:none}}@media(max-width:550px){.vf-dialog button{width:100%;margin:6px 0}.vf-dialog{width:calc(100vw - 24px)!important}}
 .vf-dialog.vf-setup h2{margin-bottom:8px}.vf-dialog.vf-setup>p{margin:0 0 14px;font-size:14px}.vf-setup-section{border:1px solid #dce5ee;border-radius:14px;background:#fff;padding:15px;margin:12px 0}.vf-dialog.vf-setup .vf-setup-section h3{margin:0 0 7px;color:#19334f}.vf-setup-section>p{font-size:13px;margin:0 0 12px;color:#475569}.vf-setup-field{display:block;margin:12px 0}.vf-setup-field>span{display:block}.vf-dialog.vf-setup .vf-setup-field input,.vf-dialog.vf-setup .vf-setup-field select{margin:6px 0 3px}.vf-dialog.vf-setup small{display:block;font-size:12px;line-height:1.5;font-weight:400;color:#526579}.vf-setup-representation{padding:12px;border:1px solid #dce5ee;background:#f7fafc;border-radius:10px;margin:14px 0}.vf-setup-representation p{font-size:13px;margin:5px 0}.vf-dialog.vf-setup .vf-setup-consent{display:flex;align-items:flex-start;gap:10px;padding:12px;border:1px solid #cbdbea;border-radius:10px;background:#f7fafc}.vf-dialog.vf-setup .vf-setup-consent input[type=checkbox]{width:19px!important;height:19px!important;min-width:19px!important;margin:2px 0 0!important;accent-color:#1958ad}.vf-setup-consent strong{display:block;margin-bottom:4px}.vf-setup-links{display:grid;gap:8px}.vf-setup-link{display:flex;align-items:center;justify-content:space-between;gap:10px;border:1px solid #dce5ee;border-radius:10px;padding:10px 12px}.vf-setup-link>div{min-width:0}.vf-setup-link strong{font-size:14px;display:block;margin-bottom:3px}.vf-dialog.vf-setup button[data-action=section],.vf-dialog.vf-setup button[data-action=verify]{background:#fff!important;color:#1958ad!important;border:1px solid #9bb8da!important}.vf-dialog.vf-setup button[data-action=save]{background:#1958ad!important;color:white!important}.vf-dialog.vf-setup button[data-action=close]{background:#e9eef3!important;color:#334155!important}.vf-dialog.vf-setup button:disabled{opacity:.5;cursor:not-allowed}.vf-dialog.vf-setup button[data-action=section]{margin:0;width:auto;min-height:38px;padding:8px 10px;font-size:13px;flex:none}.vf-setup-actions{display:flex;flex-wrap:wrap;gap:8px}.vf-dialog.vf-setup .vf-setup-actions button{margin:0;flex:1 1 auto}.vf-setup-hint{font-size:13px;color:#475569;margin:0 0 10px}.vf-setup-message:empty{display:none}.vf-dialog.vf-password-confirm{width:min(480px,calc(100vw - 24px))!important}.vf-dialog.vf-password-confirm label{display:block}@media(max-width:550px){.vf-dialog.vf-setup .vf-setup-actions button{flex:1 1 100%;width:100%}.vf-setup-section{padding:12px}.vf-setup-link{align-items:flex-start}.vf-dialog.vf-setup button[data-action=section] svg{display:none}}

 `;document.head.append(style);
}
function dialog(title){
 fiscalStyle();const d=node('dialog');d.className='vf-dialog';d.style.cssText='box-sizing:border-box;width:min(680px,calc(100vw - 24px));max-height:90vh;overflow:auto';
 d.append(node('h2',title));const close=node('button','Cerrar');close.type='button';close.dataset.action='close';close.onclick=()=>d.close();d.addEventListener('close',()=>d.remove());document.body.append(d);return {d,close};
}
async function fiscalConfirm(title,text){return new Promise(resolve=>{const v=dialog(title),yes=node('button','Confirmar autorización'),no=node('button','Cancelar');yes.dataset.action='credit';no.dataset.action='close';v.d.append(node('p',text),yes,no);let result=false;yes.onclick=()=>{result=true;v.d.close();};no.onclick=()=>v.d.close();v.d.addEventListener('close',()=>resolve(result),{once:true});v.d.showModal();});}
function confirmSetupPassword(action){
  return new Promise(resolve=>{
    const v=dialog('Confirmar acción');v.d.className+=' vf-setup vf-password-confirm';
    v.d.append(node('p',action+'. Para proteger tu cuenta, ingresá la contraseña que usás para iniciar sesión en VICORA. No es tu clave fiscal de ARCA ni la del correo.'));
    const f=node('form'),label=node('label','Contraseña de VICORA'),password=node('input');password.type='password';password.name='password';password.autocomplete='current-password';password.required=true;label.append(password);
    const yes=node('button','Confirmar'),no=node('button','Cancelar');yes.type='submit';yes.dataset.action='save';no.dataset.action='close';let answer=null;
    f.append(label,yes,no);v.d.append(f);
    f.onsubmit=e=>{e.preventDefault();if(!password.value)return;answer=password.value;password.value='';v.d.close();};
    no.onclick=()=>v.d.close();v.d.addEventListener('close',()=>{password.value='';resolve(answer);answer=null;},{once:true});
    v.d.showModal();password.focus();
  });
}
async function processing(title,work){const v=dialog(title),spin=node('div'),message=node('p','Estamos verificando tu comprobante con ARCA. No vuelvas a emitirlo.');spin.className='vf-spinner';message.setAttribute('role','status');v.d.append(spin,message);v.d.addEventListener('cancel',e=>e.preventDefault());v.d.showModal();try{return await work(text=>{message.textContent=text;});}finally{v.d.close();}}
function deliverPdf(blob,{print=false,format='A4',name='comprobante.pdf',popup=null}={}){
 const url=URL.createObjectURL(blob);let released=false;const release=()=>{if(!released){released=true;URL.revokeObjectURL(url);}};
 if(!print){const a=node('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(release,60000);return;}
 const w=popup;if(!w){const v=dialog('Impresión no disponible');const a=node('a','Descargar PDF '+format);a.href=url;a.download=name;v.d.append(node('p','El navegador bloqueó la vista. Descargá el PDF o permití las ventanas emergentes.'),a,v.close);v.d.addEventListener('close',release,{once:true});v.d.showModal();return;}
 const doc=w.document;doc.title='Comprobante fiscal · '+format;doc.body.textContent='';const hint=doc.createElement('p');hint.textContent='Si no aparece el diálogo, utilizá Imprimir. En algunos celulares corresponde descargar el PDF.';
 const btn=doc.createElement('button');btn.textContent='Imprimir';const link=doc.createElement('a');link.href=url;link.download=name;link.textContent='Descargar PDF';const frame=doc.createElement('iframe');frame.title='Comprobante fiscal '+format;frame.style.cssText='width:100%;height:85vh;border:0';frame.src=url;
 btn.onclick=()=>{try{frame.contentWindow.focus();frame.contentWindow.print();}catch(_){hint.textContent='Utilizá la opción Descargar PDF para imprimir desde tu dispositivo.';}};frame.onload=()=>{try{frame.contentWindow.focus();frame.contentWindow.print();}catch(_){}};doc.body.append(hint,btn,link,frame);
 const monitor=setInterval(()=>{if(w.closed){clearInterval(monitor);release();}},1000);
}
// Guided values remain text-compatible with the existing commercial contract.
// Unknown historical text is preserved; it is never classified automatically.
function grossIncomeEditor(container,field){
  const mode=field(container,'grossIncomeCondition','Ingresos Brutos',null,[['INSCRIPTO','Inscripto'],['EXENTO','Exento'],['ASESORAMIENTO','Necesito asesoramiento']]);
  const number=field(container,'grossIncomeNumber','Número de inscripción','text',null,'Inscripción del comercio');number.maxLength=120;
  const reason=field(container,'grossIncomeExemption','Condición o motivo de exención (opcional)','text',null,'Según constancia o asesoramiento');reason.maxLength=120;
  const stored=field(container,'grossIncome','Valor existente de Ingresos Brutos','hidden');stored.type='hidden';(stored.parentElement||stored).hidden=true;(stored.parentElement||stored).style.display='none';
  const note=node('p');note.style.cssText='font-size:13px;line-height:1.5';container.append(note);let original='',dirty=false;
  function update(){const n=number.parentElement||number,r=reason.parentElement||reason;n.hidden=mode.value!=='INSCRIPTO';r.hidden=mode.value!=='EXENTO';n.style.display=n.hidden?'none':'block';r.style.display=r.hidden?'none':'block';note.textContent=mode.value==='ASESORAMIENTO'?'Configuración pendiente de asesoramiento. Podés guardar un borrador; no enviar la solicitud fiscal.':(!mode.value&&original?'El valor existente se conserva sin reinterpretarlo. Elegí una opción sólo si corresponde modificarlo.':'No determina automáticamente tu condición tributaria.');}
  mode.onchange=()=>{dirty=true;update();};number.oninput=reason.oninput=()=>{dirty=true;};
  function load(value){original=String(value||'');dirty=false;stored.value=original;mode.value='';number.value='';reason.value='';let m;
    if((m=/^Inscripto: (.+)$/i.exec(original))){mode.value='INSCRIPTO';number.value=m[1];}
    else if((m=/^Exento(?:[: ]+(.+))?$/i.exec(original))){mode.value='EXENTO';reason.value=m[1]||'';}
    else if(original==='Pendiente de asesoramiento'){mode.value='ASESORAMIENTO';}
    update();}
  function value(){if(!dirty&&original)return original;if(mode.value==='ASESORAMIENTO')return 'Pendiente de asesoramiento';if(mode.value==='INSCRIPTO')return number.value.trim()?'Inscripto: '+number.value.trim():null;if(mode.value==='EXENTO')return reason.value.trim()?'Exento: '+reason.value.trim():'Exento';return stored.value.trim()?stored.value:null;}
  load('');return {load,value,pending:()=>mode.value==='ASESORAMIENTO'};
}
function delegatedRepresentation(container){
  const value=node('input');value.type='hidden';value.name='representation';value.value='DELEGADA';
  container.append(node('p','Emisión mediante representante autorizado'),node('p','Para utilizar la facturación electrónica de VICORA, deberás autorizar al representante correspondiente desde ARCA.'),value);return value;
}
root.vicoraArcaInstalar=async function({db,createAuthClient,role}){
  const generation=++installation;
  for(const name of ['vicoraArcaIniciarEmision','vicoraArcaConsultarEstado','vicoraArcaRefrescarDisponibilidad'])delete root[name];
  root.VICORA_ARCA_UI_HABILITADA=false;
  const button=document.getElementById('vicoraArcaConfiguracion');if(button){button.hidden=true;button.onclick=null;}
  const config=root.VICORA_ARCA_CONFIG;
  // Merchant onboarding is separate from invoice emission. Admin may explicitly
  // store a draft/request under its Supabase RLS business; never private keys.
  // No ARCA issuance, WSAA call, invoice number or CAE from this UI.
  function offlineSetup(loadExisting=false,alreadyEnabled=false,unverified=false){
    let fallbackLoaded=!unverified,fallbackProtected=false;
    const view=dialog(unverified?'Facturación electrónica · Solicitud y datos guardados':'Facturación electrónica · Alta de comercio');
    view.d.style.cssText='box-sizing:border-box;width:min(680px,calc(100vw - 20px));max-width:680px;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);overflow:auto;border:1px solid #dfe5ef;border-radius:16px;padding:clamp(14px,3vw,26px);color:#243247;background:#fff;box-shadow:0 22px 70px #11182733';
    const heading=view.d.firstElementChild;
    if(heading)heading.style.cssText='font-size:clamp(19px,4vw,23px);line-height:1.25;margin:0 0 12px';
    const note=node('div');
    note.style.cssText='padding:11px 13px;background:#fef3c7;color:#713f12;border:1px solid #fde68a;border-radius:10px;margin:12px 0 18px;font-size:13px;line-height:1.5';
    note.textContent='ALTA DE COMERCIO · Podés guardar un borrador o enviar la solicitud de configuración para tu negocio. Esto NO habilita la emisión. ARCA y la numeración se verificarán después con el titular.';
    if(unverified)note.textContent='No se pudo confirmar la configuración del servicio fiscal. Los datos de la solicitud no acreditan ni descartan una habilitación vigente. Se recuperarán los datos guardados; no se emitirá ningún comprobante.';
    view.d.append(note);
    function section(title,help){
      const wrap=node('section');wrap.style.cssText='margin:18px 0;padding:15px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px';
      const h=node('h3',title);h.style.cssText='font-size:16px;margin:0 0 6px;color:#1e3a8a';
      const p=node('p',help);p.style.cssText='font-size:12px;color:#475569;line-height:1.5;margin:0 0 13px';
      wrap.append(h,p);view.d.append(wrap);return wrap;
    }
    function field(container,key,title,type,options,placeholder,help){
      const row=node('label');row.style.cssText='display:block;margin:13px 0';
      const label=node('span',title);label.style.cssText='display:block;font-weight:600;font-size:13px;margin-bottom:5px';
      const input=node(options?'select':'input');input.name=key;
      if(options){
        const placeholderOption=node('option','Seleccionar…');placeholderOption.value='';input.append(placeholderOption);
        for(const [value,title] of options){const option=node('option',title);option.value=value;input.append(option)}
        input.value='';
      }else{
        input.type=type;input.value='';if(placeholder)input.placeholder=placeholder;
        if(key==='issuer'){input.inputMode='numeric';input.maxLength=11;input.autocomplete='off'}
        if(key==='point'){input.min='1';input.max='99998';input.step='1';input.inputMode='numeric'}
        if(key==='businessName'||key==='taxAddress')input.maxLength=160;
      }
      input.style.cssText='box-sizing:border-box;display:block;width:100%;min-height:42px;padding:9px 10px;font-size:14px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f172a';
      row.append(label,input);
      if(help){const caption=node('small',help);caption.style.cssText='display:block;font-size:12px;color:#64748b;margin-top:5px;line-height:1.5';row.append(caption)}
      container.append(row);return input;
    }
    const primary=section('1. Datos fiscales del comercio','Son los cuatro datos que identifica y controla el perfil fiscal de VICORA.');
    const issuer=field(primary,'issuer','CUIT emisor · 11 números','text',null,'Ej.: 20XXXXXXXXX','Debe ser del propio comercio, sin guiones.');
    const condition=field(primary,'condition','Condición frente al IVA',null,[['MONOTRIBUTO','Monotributista'],['RI','Responsable inscripto'],['EXENTO','Exento']],null,'Los tipos A/B/C dependen de la condición fiscal revisada y los permisos comprobados.');
    const point=field(primary,'point','Punto de venta habilitado para Web Services','number',null,'Ej.: 4','No inventes ni reutilices un punto de Comprobantes en línea; debe estar habilitado para WSFE.');
    const representation=delegatedRepresentation(primary);
    const vatDefault=field(primary,'ivaPredeterminado','IVA incluido en el precio final',null,[['5','Confirmo: IVA general 21% incluido en mis precios']],null,'Sólo para responsable inscripto. Confirmalo si corresponde a tu comercio; las excepciones se indican en Productos. Si no lo confirmás, el sistema no presume una tasa.');
    function showDefaultVat(){const row=vatDefault.parentElement;if(row){row.hidden=condition.value!=='RI';row.style.display=row.hidden?'none':'block';}if(condition.value!=='RI')vatDefault.value='';}
    condition.onchange=showDefaultVat;showDefaultVat();
    const invoice=section('2. Datos para el comprobante','Se necesitan para completar y revisar la presentación de las facturas; algunos requisitos varían según el contribuyente.');
    const businessName=field(invoice,'businessName','Nombre o razón social','text',null,'Nombre registrado del emisor');
    const taxAddress=field(invoice,'taxAddress','Domicilio fiscal','text',null,'Calle, número, ciudad y provincia');
    const grossIncome=grossIncomeEditor(invoice,field);
    const activityStart=field(invoice,'activityStart','Inicio de actividades','date',null,null,'Según constancia fiscal del comercio.');
    const requirements=section('3. Autorizaciones que tiene que gestionar el titular','VICORA no puede autorizarse automáticamente en nombre de un tercero.');
    const checklist=[
      'CUIT y condición fiscal reales del comercio',
      'Punto de venta habilitado para Factura Electrónica por Web Services (WSFE)',
      'Certificado digital técnico de VICORA y relación autorizada con wsfe; el comercio no carga certificados ni claves privadas',
      'Delegación a la identidad técnica que corresponda, si es representación de terceros',
      'Número fiscal vigente de cada punto/tipo, a conciliar con ARCA antes de emitir'
    ];
    const list=node('ul');list.style.cssText='margin:8px 0 10px;padding-left:21px;line-height:1.6;font-size:13px';
    for(const item of checklist)list.append(node('li',item));
    requirements.append(list);
    const arcaLink=node('a','Ver instrucciones oficiales de certificados ARCA');
    arcaLink.href='https://www.arca.gob.ar/ws/documentacion/certificados.asp';arcaLink.target='_blank';arcaLink.rel='noopener noreferrer';
    arcaLink.style.cssText='display:inline-block;color:#1d4ed8;font-weight:600;font-size:13px';
    requirements.append(arcaLink);
    const warning=node('p','Seguridad: nunca ingreses claves fiscales, certificados privados, Token ni Sign en este formulario. Los datos ingresados se guardan únicamente cuando elegís Guardar borrador o Enviar solicitud. Solo un administrador de este comercio puede consultarlos.');
    warning.style.cssText='font-size:12px;line-height:1.5;color:#475569;margin:15px 0';
    view.d.append(warning);
    const consentRow=node('label');consentRow.style.cssText='display:flex;align-items:flex-start;gap:9px;font-size:13px;line-height:1.5;padding:12px;background:#eef2ff;border-radius:10px';
    const consent=node('input');consent.type='checkbox';consent.name='declaraResponsabilidad';consent.checked=false;consent.style.cssText='width:18px;height:18px;flex-shrink:0;margin-top:2px';
    consentRow.append(consent,node('span','Declaro que soy titular o tengo autorización del comercio para solicitar la configuración fiscal. Esto no sustituye la representación formal ante ARCA.'));
    view.d.append(consentRow);
    const message=node('p');message.setAttribute('role','status');
    message.style.cssText='font-size:13px;line-height:1.5;color:#334155;min-height:18px;margin:7px 0';
    const actions=node('div');actions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-top:14px';
    function action(title,kind){
      const b=node('button',title);b.type='button';
      b.style.cssText='min-height:42px;padding:10px 13px;border-radius:9px;font-weight:600;cursor:pointer;border:1px solid #cbd5e1;'+(kind==='primary'?'background:#1d4ed8;color:white;border-color:#1d4ed8':'background:white;color:#1e293b');
      actions.append(b);return b;
    }
    const check=action('Revisar datos ingresados','primary');
    check.onclick=()=>{
      const errors=[];
      if(!/^[0-9]{11}$/.test(issuer.value.trim()))errors.push('CUIT: ingresá 11 números sin guiones.');
      if(!['MONOTRIBUTO','RI','EXENTO'].includes(condition.value))errors.push('Seleccioná la condición frente al IVA.');
      const n=Number(point.value);
      if(!/^[0-9]{1,5}$/.test(String(point.value))||!Number.isInteger(n)||n<1||n>99998)errors.push('Punto de venta: número válido entre 1 y 99998.');
      if(representation.value!=='DELEGADA')errors.push('La representación histórica requiere revisión; no fue modificada.');
      if(!businessName.value.trim())errors.push('Indicá el nombre o razón social.');
      message.textContent=errors.length
        ? 'Faltan datos: '+errors.join(' ')
        : 'Formato revisado. No verifica autorización ARCA ni guarda datos por sí solo.';
      message.style.color=errors.length?'#991b1b':'#166534';
    };
    // The business is taken ONLY from a server-verified Supabase Auth user and
    // its tenant-scoped users row, never from form fields or browser storage.
    async function member(){
      if(generation!==installation || role!=='ADMINISTRADOR')throw new Error('La sesión cambió.');
      const {data:auth,error:authError}=await db.auth.getUser();
      if(authError||!auth?.user?.id)throw new Error('Iniciá sesión nuevamente.');
      const {data:users,error:userError}=await db.from('usuarios')
        .select('id_negocio,rol,estado').eq('auth_user_id',auth.user.id).limit(2);
      if(userError||!Array.isArray(users)||users.length!==1||
         users[0].rol!=='ADMINISTRADOR'||users[0].estado!=='ACTIVO'||
         !users[0].id_negocio||generation!==installation)
        throw new Error('No se pudo verificar el administrador del comercio.');
      return users[0].id_negocio;
    }
    function values(){
      const clean=x=>String(x.value||'').trim()||null;
      return {
        cuit_emisor:clean(issuer),condicion_iva:clean(condition),
        punto_venta:clean(point)?Number(point.value):null,
        representacion:clean(representation),iva_predeterminado:condition.value==='RI'&&vatDefault.value==='5'?5:null,razon_social:clean(businessName),
        domicilio_fiscal:clean(taxAddress),ingresos_brutos:grossIncome.value(),
        inicio_actividades:clean(activityStart),declara_responsabilidad:consent.checked===true
      };
    }
    function renderStatus(record){
      if(unverified){
        fallbackLoaded=true;fallbackProtected=!!record&&record.estado!=='BORRADOR';
        message.style.color='#334155';
        message.textContent=fallbackProtected?'Solicitud existente: '+record.estado+'. El estado de emisión no pudo verificarse. Por seguridad no se permite reemplazar esta solicitud desde la pantalla de respaldo. Volvé a abrir la configuración para consultar el servicio fiscal.':record?'Borrador recuperado. La autorización de emisión no está verificada.':'No hay solicitud guardada. Podés preparar una nueva solicitud; esto no habilita la emisión.';
        return;
      }
      if(!record){message.textContent='No hay una solicitud guardada para este comercio.';return;}
      message.style.color='#334155';
      message.textContent=alreadyEnabled?'Datos del comercio guardados. El servidor informó facturación habilitada; un cambio fiscal puede requerir una nueva verificación.':record.estado==='SOLICITADA'
        ? 'Solicitud registrada y pendiente de revisión. Todavía NO estás autorizado a emitir facturas ARCA.'
        : 'Borrador guardado para este comercio. Podés completarlo y enviarlo cuando quieras.';
    }
    const savedStatus=node('p','Podés guardar la solicitud por comercio, sin activar ARCA. Consultá el estado con Cargar solicitud.');
    savedStatus.style.cssText='font-size:13px;color:#475569;margin:10px 0';
    view.d.append(savedStatus);
    const load=action('Cargar solicitud');
    function syncFallback(){if(unverified){save.disabled=submit.disabled=!fallbackLoaded||fallbackProtected;}}
    load.onclick=async()=>{
      if(unverified){fallbackLoaded=false;syncFallback();}
      load.disabled=true;
      try{
        const id=await member();
        const {data,error}=await db.from('vicora_arca_solicitudes_comercio')
          .select('cuit_emisor,condicion_iva,punto_venta,representacion,razon_social,domicilio_fiscal,ingresos_brutos,inicio_actividades,declara_responsabilidad,estado,solicitada_en,iva_predeterminado')
          .eq('id_negocio',id).maybeSingle();
        if(error||generation!==installation)throw new Error('No se pudo recuperar la solicitud.');
        if(data){
          issuer.value=data.cuit_emisor||'';
          condition.value=data.condicion_iva||'';vatDefault.value=data.iva_predeterminado===5?'5':'';showDefaultVat();
          point.value=data.punto_venta==null?'':String(data.punto_venta);
          representation.value=data.representacion||'DELEGADA';
          businessName.value=data.razon_social||'';
          taxAddress.value=data.domicilio_fiscal||'';
          grossIncome.load(data.ingresos_brutos);
          activityStart.value=data.inicio_actividades||'';
          consent.checked=data.declara_responsabilidad===true;
        }
        renderStatus(data);
      }catch(_){message.textContent='No se pudieron cargar los datos. Comprobá tu sesión y conexión.';message.style.color='#991b1b';}
      finally{load.disabled=false;syncFallback();}
    };
    async function persist(submit,button){
      if(generation!==installation||(unverified&&(!fallbackLoaded||fallbackProtected)))return;
      const v=values(),errors=[];
      if(submit){
        if(!/^[0-9]{11}$/.test(v.cuit_emisor||'')||(root.vicoraFiscalOnboarding&&!root.vicoraFiscalOnboarding.validCuit(v.cuit_emisor)))errors.push('CUIT de 11 dígitos con dígito verificador válido');
        if(!['MONOTRIBUTO','RI','EXENTO'].includes(v.condicion_iva))errors.push('condición IVA');
        if(!Number.isInteger(v.punto_venta)||v.punto_venta<1||v.punto_venta>99998)errors.push('punto WSFE');
        if(v.representacion!=='DELEGADA')errors.push('revisión de representación autorizada');
        if(grossIncome.pending())errors.push('asesoramiento de Ingresos Brutos pendiente');
        if(!v.razon_social||!v.domicilio_fiscal||!v.ingresos_brutos||!v.inicio_actividades)
          errors.push('datos para el comprobante');
        if(v.declara_responsabilidad!==true)errors.push('declaración del responsable');
      }
      if(errors.length){
        message.textContent='Para enviar la solicitud completá: '+errors.join(', ')+'.';
        message.style.color='#991b1b';return;
      }
      button.disabled=true;
      try{
        const id=await member();
        const payload={...v,id_negocio:id,estado:submit?'SOLICITADA':'BORRADOR'};
        const {data,error}=root.vicoraFiscalOnboarding
          ? await root.vicoraFiscalOnboarding.persistRequest({db,business:id,values:v,submit})
          : await db.from('vicora_arca_solicitudes_comercio').upsert(payload,{onConflict:'id_negocio'}).select('estado,solicitada_en,actualizada_en').single();
        if(error||!data||generation!==installation)throw new Error('REQUEST_NOT_SAVED');
        renderStatus(data);
      }catch(e){
        message.textContent=e?.message==='SUBMITTED_REQUEST_CANNOT_BECOME_DRAFT'?'La solicitud ya fue enviada. Para corregirla, revisá los datos y enviá la solicitud actualizada; guardar borrador no cambia su estado.':'No se pudo confirmar el guardado. Cargá la solicitud antes de reintentar y revisá tu sesión o suscripción.';
        message.style.color='#991b1b';
      }finally{button.disabled=false;syncFallback();}
    }
    const save=action('Guardar borrador');
    save.onclick=()=>persist(false,save);
    const submit=action('Enviar solicitud de habilitación','primary');
    submit.onclick=()=>persist(true,submit);
    const copy=action('Copiar requisitos para el cliente');
    copy.onclick=async()=>{
      const text=['VICORA · Requisitos para facturación electrónica',...checklist,
        'Datos que debe informar: CUIT, condición IVA, punto WSFE, representación, nombre o razón social, domicilio fiscal, Ingresos Brutos/exención, inicio de actividades.',
        'Nunca enviar clave fiscal, contraseña ni certificados privados por WhatsApp.'].join('\n- ');
      try{
        if(!root.navigator?.clipboard?.writeText)throw new Error('NO_CLIPBOARD');
        await root.navigator.clipboard.writeText(text);
        message.textContent='Lista de requisitos copiada. No se copiaron los datos ingresados.';
      }catch(_){message.textContent='No se pudo copiar automáticamente. Podés copiar el listado del apartado 3.';}
    };
    view.close.style.cssText='min-height:42px;padding:10px 13px;border-radius:9px;border:1px solid #cbd5e1;background:#fff;color:#1e293b;cursor:pointer';
    actions.append(view.close);view.d.append(message,actions);
    root.vicoraFiscalOnboarding?.attach({view,primary,invoice,requirements,fields:{issuer,condition,point,vatDefault},values,save,submit,load,actions,message,consentRow,db,member,loadExisting,canEdit:()=>!unverified||(fallbackLoaded&&!fallbackProtected)});
    syncFallback();view.d.showModal();if(loadExisting)return load.onclick();
  }
  if(config?.showSetup===true && button && role==='ADMINISTRADOR'){
    button.hidden=false;
    button.onclick=()=>{
      if(generation!==installation)return;
      offlineSetup();
    };
  }
  if(config?.enabled!==true)return;
  // Derive the local UI scope from the authenticated account; never an API grant.
  let business;
  try{
    const {data:auth,error:authError}=await db.auth.getUser();
    if(authError||!auth?.user?.id||generation!==installation)return;
    const {data:members,error:memberError}=await db.from('usuarios').select('id_negocio,rol,estado').eq('auth_user_id',auth.user.id).limit(2);
    if(memberError||!Array.isArray(members)||members.length!==1||members[0].estado!=='ACTIVO'||!['ADMINISTRADOR','VENDEDOR'].includes(members[0].rol)||generation!==installation)return;
    business=members[0].id_negocio;role=members[0].rol;
    if(role!=='ADMINISTRADOR'&&button){button.hidden=true;button.onclick=null;}
  }catch(_){return;}
  let api;try{api=client({db,apiOrigin:config.apiOrigin,businessContext:business});}catch(_){return;}
  async function refresh(expectedToken){
    root.VICORA_ARCA_UI_HABILITADA=false;
    const capability=await api.capabilities(expectedToken);
    if(generation!==installation)throw new Error('La sesión cambió. Volvé a consultar desde la venta.');
    root.VICORA_ARCA_UI_HABILITADA=capability.preparation_enabled===true;
    return capability;
  }
  root.vicoraArcaRefrescarDisponibilidad=refresh;
  async function showStatus(body,value,credit=false,expectedToken=null,onIssue=null,annulment=null){
    const viewed=await db.auth.getSession(),viewToken=expectedToken||viewed.data?.session?.access_token;
    async function guardView(){const now=await db.auth.getSession();if(!viewToken||now.error||now.data?.session?.access_token!==viewToken||generation!==installation)throw new Error('La sesión cambió. Cerrá esta ventana.');}
    await guardView();
    const creditLetter=({3:'A',8:'B',13:'C'})[value.receipt?.kind||value.document_type]||'C';const view=dialog(credit?'Nota de Crédito '+creditLetter+' total':'Estado del comprobante');
    if([1,6,11].includes(value.document_type))view.d.append(node('p','Tipo '+({1:'A',6:'B',11:'C'})[value.document_type]+' determinado por el servidor fiscal.'));
    const labels={CONFIRMACION_PENDIENTE:'La autorización está en verificación. No vuelvas a emitir el comprobante.',NO_DISPONIBLE:'No hay una preparación disponible.',PREPARADO_NO_EMITIDO:'Preparada: no emitida, sin CAE.',EMISION_BLOQUEADA:'Preparada; autorización fiscal deshabilitada.',RESULTADO_INCIERTO:'Resultado incierto. No reenviar; requiere conciliación.',BLOQUEADO:'Operación bloqueada. Requiere revisión.',CONFLICTO_BLOQUEADO:'Respuestas contradictorias. Operación bloqueada sin reenvío.',RECHAZADO:'Solicitud rechazada. No se reenvía automáticamente.',DEMO_CONCILIADO_NO_FISCAL:'Ensayo conciliado. NO FISCAL: no tiene CAE auténtico ni documento fiscal.',AUTORIZADO_HOMO_VERIFICADO:'Autorización de homologación verificada; no es emisión de producción.',PENDIENTE_CONCILIACION:'Solicitud fiscal registrada; falta verificar el resultado con ARCA. No reenviar.',CONSULTA_REGISTRADA:'Consulta registrada; se está verificando el comprobante.',AUTORIZADO_PROD_VERIFICADO:'Comprobante ARCA verificado en producción; CAE validado mediante consulta independiente.'};
    const statusMessage=node('p',labels[value.status]||'Preparada, sin emisión.');statusMessage.dataset.state=value.authorization_verified===true?'success':['RESULTADO_INCIERTO','PENDIENTE_CONCILIACION','CONSULTA_REGISTRADA'].includes(value.status)?'pending':['RECHAZADO','BLOQUEADO','CONFLICTO_BLOQUEADO'].includes(value.status)?'error':'pending';view.d.append(statusMessage,node('p','La venta ya fue registrada una sola vez. El ticket VICORA es NO FISCAL.'));
    if(['AUTORIZADO_HOMO_VERIFICADO','AUTORIZADO_PROD_VERIFICADO'].includes(value.status)&&value.authorization_verified===true&&value.document_available===true){
      if(value.receipt){const r=value.receipt;view.d.append(node('p','Comprobante '+String(r.point).padStart(5,'0')+'-'+String(r.number).padStart(8,'0')),node('p','CAE: '+r.cae),node('p','Vencimiento: '+r.expiry.slice(6,8)+'/'+r.expiry.slice(4,6)+'/'+r.expiry.slice(0,4)));}
      const preference=node('select'),preferenceLabel=node('label','Formato fiscal preferido (este comercio en este navegador)');
      for(const [key,text] of [['ASK','Preguntar siempre'],['A4','A4'],['80mm','80 mm']]){const o=node('option',text);o.value=key;preference.append(o);}
      const preferenceKey='vicora.fiscal.print.'+business;let preferred='ASK';try{const saved=root.localStorage.getItem(preferenceKey);if(['A4','80mm'].includes(saved))preferred=saved;}catch(_){}preference.value=preferred;
      preference.onchange=()=>{try{root.localStorage.setItem(preferenceKey,preference.value);}catch(_){}};preferenceLabel.append(preference);view.d.append(preferenceLabel);
      for(const format of (preferred==='80mm'?['80mm','A4']:['A4','80mm']))for(const print of [true,false]){
        const download=node('button',(print?'Imprimir ':'Descargar PDF ')+(credit?'Nota de Crédito '+creditLetter+' ':'')+format);download.type='button';
        download.onclick=async()=>{if(download.disabled)return;download.disabled=true;const popup=print?root.open('','_blank'):null;
          try{if(popup)popup.document.body.textContent='Verificando documento fiscal…';await guardView();const blob=await (credit?api.creditDocument(body,format,viewToken,value):api.document(body,format,viewToken,value));await guardView();deliverPdf(blob,{print,format,popup,name:'vicora-'+(credit?'nota-credito-c':'factura-arca')+'-'+format+'.pdf'});}
          catch(_){if(popup)popup.close();view.d.append(node('p','No se pudo verificar el documento. Podés consultarlo nuevamente sin emitir.'));}finally{download.disabled=false;}};view.d.append(download);
      }
    }else view.d.append(node('p','No hay CAE verificado: no se habilitan PDF, QR ni impresión fiscal.'));
    if(['CONFIRMACION_PENDIENTE','RESULTADO_INCIERTO','PENDIENTE_CONCILIACION','CONSULTA_REGISTRADA'].includes(value.status)){
      const reconcile=node('button','Consultar y conciliar (sin reenviar)');reconcile.type='button';reconcile.onclick=async()=>{if(reconcile.disabled)return;reconcile.disabled=true;try{const result=await processing('Verificando comprobante con ARCA',()=>api.confirmPending(body,viewToken,credit));await guardView();view.d.close();await showStatus(body,result,credit,viewToken,null,annulment);}catch(_){view.d.append(node('p','La verificación sigue pendiente. No reenvíes el comprobante.'));}finally{reconcile.disabled=false;}};view.d.append(node('p','La venta ya está registrada. Si la consulta no confirma el comprobante, cerrá esta ventana y contactá a soporte VICORA. No vuelvas a emitirlo.'),reconcile);
    }
    if(credit&&['PREPARADO_NO_EMITIDO','EMISION_BLOQUEADA'].includes(value.status)){
      const send=node('button','Solicitar autorización de esta Nota de Crédito '+creditLetter);send.type='button';send.onclick=async()=>{if(send.disabled)return;send.disabled=true;try{if(!await fiscalConfirm('Autorizar Nota de Crédito '+creditLetter+' total','La nota fiscal no devuelve productos al stock, no registra reintegros y no modifica caja, cobros ni la venta. ¿Confirmás la autorización del total del original?'))return;const result=await processing('Generando Nota de Crédito '+creditLetter,()=>api.creditAuthorizeAndConfirm(body,viewToken));view.d.close();await showStatus(body,result,true,viewToken,null,annulment);}catch(_){send.hidden=true;const check=node('button','Consultar estado de esta nota (sin emitir)');check.type='button';check.onclick=async()=>{if(check.disabled)return;check.disabled=true;try{const result=await processing('Verificando Nota de Crédito '+creditLetter,()=>api.confirmPending(body,viewToken,true));await guardView();view.d.close();await showStatus(body,result,true,viewToken,null,annulment);}catch(_){view.d.append(node('p','La verificación sigue pendiente. No reenvíes.'));}finally{check.disabled=false;}};view.d.append(node('p','No se confirmó el resultado. Consultá la misma nota sin emitir nuevamente.'),check);}finally{if(!send.hidden)send.disabled=false;}};view.d.append(send);
    }
    if(!credit&&typeof onIssue==='function'&&['NO_DISPONIBLE','PREPARADO_NO_EMITIDO'].includes(value.status)){
      const issue=node('button','Generar e imprimir factura');issue.type='button';issue.onclick=async()=>{if(issue.disabled)return;issue.disabled=true;try{await guardView();view.d.close();await onIssue(viewToken);}catch(_){view.d.append(node('p','La sesión cambió o la facturación no está disponible. Volvé a consultar la venta.'));if(!view.d.open)view.d.showModal();}finally{issue.disabled=false;}};view.d.append(issue);
    }
    if(credit&&value.status==='AUTORIZADO_PROD_VERIFICADO'&&value.authorization_verified===true&&[3,8,13].includes(value.receipt?.kind)&&typeof annulment?.onVerified==='function'){
      const next=node('button','Continuar anulación comercial');next.type='button';next.onclick=async()=>{if(next.disabled)return;next.disabled=true;try{await guardView();view.d.close();await annulment.onVerified();}catch(_){if(view.d.open)view.d.append(node('p','La nota ya está autorizada. Volvé al historial para completar sólo la anulación comercial.'));}finally{next.disabled=false;}};view.d.append(node('p','Nota de crédito verificada. Falta confirmar la anulación comercial y el reintegro, si corresponde.'),next);
    }
    const loadCredit=async()=>{if(!credit&&value.status==='AUTORIZADO_PROD_VERIFICADO'&&[1,6,11].includes(value.receipt?.kind)){
      const cap=await refresh(viewToken);await guardView();if(!view.d.open)return;if(cap.credit_c_enabled===true&&(cap.credit_document_types||[13]).includes(({1:3,6:8,11:13})[value.receipt.kind])){const note=node('button','Ver / preparar Nota de Crédito '+({1:'A',6:'B',11:'C'})[value.receipt.kind]+' total');note.type='button';note.onclick=async()=>{note.disabled=true;try{const state=await api.creditStatus(body,viewToken);if(state.status!=='NO_DISPONIBLE'){const result=['RESULTADO_INCIERTO','PENDIENTE_CONCILIACION','CONSULTA_REGISTRADA'].includes(state.status)?await processing('Verificando Nota de Crédito',()=>api.confirmPending(body,viewToken,true)):state;view.d.close();return showStatus(body,result,true,viewToken,null,annulment);}const form=dialog('Preparar Nota de Crédito '+({1:'A',6:'B',11:'C'})[value.receipt.kind]+' total');view.d.close();form.d.append(node('p','Original: '+String(value.receipt.point).padStart(5,'0')+'-'+String(value.receipt.number).padStart(8,'0')+' · '+value.receipt.date),node('p','Sólo por una anulación fiscal legítima. El servidor toma el total y los datos del original verificado. Esto no registra una devolución comercial ni un reintegro.'));
      const reason=node('textarea');reason.maxLength=512;if(typeof annulment?.reason==='string')reason.value=annulment.reason.slice(0,512);reason.placeholder='Motivo legítimo';reason.setAttribute('aria-label','Motivo legítimo de la Nota C');const prepare=node('button','Preparar nota de crédito (sin emitir)');prepare.type='button';prepare.onclick=async()=>{if(reason.value.trim().length<5)return;prepare.disabled=true;try{const result=await api.creditPrepare({...body,reason:reason.value.trim()},viewToken);form.d.close();view.d.close();await showStatus(body,result,true,viewToken,null,annulment);}catch(_){form.d.append(node('p','Preparación bloqueada. No se emitió ni se reservó numeración.'));}finally{prepare.disabled=false;}};form.d.append(reason,prepare,form.close);form.d.showModal();}catch(_){view.d.append(node('p','No se pudo consultar la Nota C. La factura original permanece conservada.'));}finally{note.disabled=false;}};view.d.append(note);}
    }
    };
    view.d.append(view.close);view.d.showModal();void loadCredit().catch(()=>{});return value;
  }
  const choosing=new Map();
  const launchEmission=async (body,options={})=>{
    if(!body||Object.keys(body).length!==1||typeof body.saleRef!=='string'||!body.saleRef||body.saleRef.length>128)throw new Error('Referencia de venta inválida.');
    const {data,error}=await db.auth.getSession(),token=data?.session?.access_token;
    if(error||!token||generation!==installation)throw new Error('Iniciá sesión nuevamente.');
    if(options.expectedToken&&options.expectedToken!==token)throw new Error('La sesión cambió. Consultá el estado antes de continuar.');
    async function sameSession(){const current=await db.auth.getSession();if(generation!==installation||current.error||current.data?.session?.access_token!==token)throw new Error('La sesión cambió. Consultá el estado antes de continuar.');}
    async function present(value,inlinePdf=null){
      const shown=await showStatus(body,value,false,token);
      if(options.format&&value.status==='AUTORIZADO_PROD_VERIFICADO'&&value.authorization_verified===true&&value.document_available===true){
        // Only PDF/printing is asynchronous here. Authorization, persistence and
        // independent reconciliation have already completed; never emit again.
        options.delivery=Promise.resolve().then(async()=>{
          await sameSession();const pdf=inlinePdf||await api.document(body,options.format,token,value);await sameSession();
          deliverPdf(pdf,{print:true,format:options.format,popup:options.popup,name:'vicora-factura-'+options.format+'.pdf'});options.delivered=true;
          if(typeof root.dispatchEvent==='function'&&typeof root.CustomEvent==='function')root.dispatchEvent(new root.CustomEvent('vicora:fiscal-progress',{detail:{stage:'document_ready'}}));
        }).catch(()=>{if(options.popup&&!options.popup.closed)options.popup.close();const visible=document.querySelector('dialog.vf-dialog[open]');if(visible)visible.append(node('p','La factura permanece registrada. No se pudo verificar el PDF; podés descargarlo desde estas opciones sin volver a emitir.'));});
      }
      return shown;
    }
    const choiceKey=token+'|'+body.saleRef;
    if(choosing.has(choiceKey))return choosing.get(choiceKey);
    const pending=(async()=>{
      if(typeof options.beforeStart==='function')await options.beforeStart();
      const capability=api.supportsCoordinated(token)?{coordinated_completion_enabled:true}:await refresh(token);await sameSession();
      if(capability.coordinated_completion_enabled===true){
        try{
          const result=await api.coordinated(body,token,options.format||null,true);await sameSession();
          return present(result.value,result.pdf);
        }catch(error){
          // Delivery uncertainty permits only a read/consultation, never POST fallback.
          await sameSession();const observed=await api.status(body,token);await sameSession();
          return showStatus(body,observed,false,token);
        }
      }
      // Existing uncertain/rejected/authorized work is consulted, never prepared
      // or sent again just because the seller returns from sales history.
      let value=await api.status(body,token);await sameSession();
      if(value.status==='NO_DISPONIBLE'){
        if(capability.preparation_enabled!==true)throw new Error('El comercio no tiene preparación fiscal habilitada. El ticket común sigue disponible.');
        try{value=await api.prepare(body,token);}
        catch(error){
          // An explicit, failed preparation is not a reason to retry or emit.
          // Only an administrator may review the missing metadata of this sale.
          if(role==='ADMINISTRADOR'&&capability.daily_enabled===true&&capability.configuration_enabled===true){
            try{
              await sameSession();const observed=await api.status(body,token);await sameSession();
              if(observed.status==='NO_DISPONIBLE'){
                const {profile}=await api.profile(token);await sameSession();
                if(['RI','MONOTRIBUTO','EXENTO'].includes(profile?.condition)){
                  const v=dialog('No se pudo preparar la factura');
                  v.d.append(node('p','La venta ya está registrada. Si faltan datos fiscales del cliente o de los productos de esta venta, podés revisarlos. El bloqueo también puede tener otra causa. No se solicitó emitir.'));
                  const review=node('button','Revisar datos de esta venta');review.dataset.action='download';
                  review.onclick=async()=>{if(review.disabled)return;review.disabled=true;try{await sameSession();const now=await api.status(body,token);await sameSession();if(now.status!=='NO_DISPONIBLE'){v.d.close();return showStatus(body,now,false,token);}v.d.close();await taxSetup(api,db,business,body.saleRef,profile.condition,token,sameSession);}catch(_){v.d.append(node('p','No se pudo confirmar el estado. Cerrá y consultá la venta nuevamente.'));}finally{review.disabled=false;}};
                  v.d.append(review,v.close);v.d.showModal();return;
                }
              }
            }catch(_){/* keep the original failure; never retry preparation */}
          }
          throw error;
        }
      }
      await sameSession();
      if(['PREPARADO_NO_EMITIDO','EMISION_BLOQUEADA'].includes(value.status)&&capability.completion_enabled===true)value=await api.authorizeAndConfirm(body,token);
      await sameSession();
      return present(value);
    })().finally(()=>choosing.delete(choiceKey));
    choosing.set(choiceKey,pending);return pending;
  };
  const immediate=new Map();
  root.vicoraArcaIniciarEmision=(body,options={})=>{
    const key=body?.saleRef;if(immediate.has(key))return immediate.get(key);
    const run=format=>{
      const ctx={...options,format,popup:format?root.open('','_blank'):null};
      if(ctx.popup)ctx.popup.document.body.textContent='Preparando comprobante fiscal…';
      return processing('Procesando factura electrónica',()=>launchEmission(body,ctx)).finally(()=>{if(ctx.popup&&!ctx.delivery&&!ctx.delivered&&!ctx.popup.closed)ctx.popup.close();});
    };
    let task;
    if(options.print){
      let format='ASK';try{const saved=root.localStorage.getItem('vicora.fiscal.print.'+business);if(['A4','80mm'].includes(saved))format=saved;}catch(_){}
      if(format==='ASK')task=new Promise((resolve,reject)=>{
        const v=dialog('Generar e imprimir factura');v.d.append(node('p','Elegí el formato. La venta no se registra nuevamente.'));
        let started=false;for(const size of ['A4','80mm']){const b=node('button',size);b.onclick=()=>{if(started)return;started=true;const work=run(size);v.d.close();work.then(resolve,reject);};v.d.append(b);}
        v.d.append(v.close);v.d.addEventListener('close',()=>{if(!started)resolve();},{once:true});v.d.showModal();
      });else task=run(format);
    }else task=run(null);
    const work=task.finally(()=>immediate.delete(key));immediate.set(key,work);return work;
  };
  root.vicoraArcaConsultarEstado=async (body,options={})=>{
    const before=await db.auth.getSession(),token=before.data?.session?.access_token;
    if(before.error||!token||generation!==installation)throw new Error('Iniciá sesión nuevamente.');
    const value=await api.status(body,token),after=await db.auth.getSession();
    if(after.error||after.data?.session?.access_token!==token||generation!==installation)throw new Error('La sesión cambió. Consultá el estado nuevamente.');
    // History always starts with a read. Only explicitly eligible states offer generation.
    let onIssue=null;
    if(typeof options.onIssue==='function'&&['NO_DISPONIBLE','PREPARADO_NO_EMITIDO'].includes(value.status)){
      try{const cap=await refresh(token);if(cap.preparation_enabled===true&&cap.completion_enabled===true)onIssue=options.onIssue;}catch(_){/* status stays readable */}
    }
    return showStatus(body,value,false,token,onIssue,options.annulment||null);
  };
  let capability;try{capability=await refresh();}catch(_){capability=null;}
  if(button&&role==='ADMINISTRADOR'){
    let setupOpen=false;
    button.hidden=false;button.onclick=async()=>{
      if(setupOpen||generation!==installation)return;
      setupOpen=true;
      // A failed login-time probe must not permanently select the onboarding screen.
      // Retry read-only capabilities on opening, never granting fiscal rights locally.
      try{capability=await refresh();}catch(_){capability=null;}
      if(generation!==installation){setupOpen=false;return;}
      if(capability?.configuration_enabled!==true){try{await offlineSetup(true,false,true);}finally{setupOpen=false;}return;}
      const view=dialog('Configuración · Facturación electrónica');view.d.className+=' vf-setup';
      view.d.addEventListener('close',()=>{setupOpen=false;},{once:true});
      view.d.append(node('p','Completá los datos fiscales del comercio y los datos para el comprobante. Después verificá tus permisos con ARCA. Guardar datos no habilita ni emite facturas.'));
      const state=node('p','Consultando estado fiscal…');state.dataset.state='pending';state.setAttribute('role','status');view.d.append(state);
      const message=node('p');message.className='vf-setup-message';message.setAttribute('role','status');
      let busy=false,uncertain=false,profile=null,initial=null,token=null;
      const controls=[],links=[];
      function section(title,help){
        const s=node('section');s.className='vf-setup-section';s.append(node('h3',title),node('p',help));view.d.append(s);return s;
      }
      const form=node('form');form.className='vf-setup-form';
      const data=section('1. Datos fiscales del comercio','Usá los datos de tu propio comercio. El punto de venta debe estar habilitado para Facturación Electrónica por Web Services en ARCA.');
      data.append(form);
      const extra=section('2. Datos para el comprobante','Completá los datos que aparecerán en tus facturas. Se guardan por separado.');
      const extraNav=node('div');extraNav.className='vf-setup-links';extra.append(extraNav);
      const actions=section('Guardar y verificar','Primero guardá los cambios. Después verificá la autorización otorgada en ARCA. Se te pedirá tu contraseña de VICORA sólo al confirmar cada acción.');
      const hint=node('p');hint.className='vf-setup-hint';hint.setAttribute('role','status');actions.append(hint,message);
      const footer=node('div');footer.className='vf-setup-actions';actions.append(footer);
      const save=node('button','Guardar datos');save.type='submit';save.dataset.action='save';save.setAttribute('form','vicoraFiscalSetupForm');form.id='vicoraFiscalSetupForm';save.disabled=true;
      const verifyButton=node('button','Verificar permisos con ARCA');verifyButton.dataset.action='verify';verifyButton.disabled=true;
      footer.append(save,verifyButton,view.close);
      const fields={};
      function body(){return {version:profile.version,issuer:fields.issuer.value.trim(),condition:fields.condition.value,point:Number(fields.point.value),representation:fields.representation.value,enabled:fields.enabled.checked};}
      function values(){const {version,...v}=body();return JSON.stringify(v);}
      function dirty(){return profile!==null&&initial!==null&&values()!==initial;}
      function say(text,kind='pending'){message.textContent=text;message.dataset.state=kind;}
      function sync(){
        const changed=dirty(),ready=profile!==null&&!uncertain&&fields.representation?.value==='DELEGADA';
        for(const c of controls)c.disabled=busy;
        for(const l of links)l.disabled=busy||changed;
        save.disabled=busy||!ready;
        verifyButton.disabled=busy||!ready||changed||!Number.isSafeInteger(profile?.version)||profile.version<1||profile.enabled!==true;
        view.close.disabled=busy;
        hint.textContent=busy?'Procesando…':uncertain?'Cerrá y volvé a abrir la configuración para consultar el resultado antes de reintentar.':changed?'Tenés cambios sin guardar. Guardalos antes de verificar permisos o abrir otro apartado.':!profile?'No se pudieron cargar los datos del comercio.':fields.representation.value!=='DELEGADA'?'La modalidad histórica requiere revisión de soporte. No se modificará automáticamente.':profile.version<1||profile.enabled!==true?'Guardá la solicitud con la casilla de habilitación marcada para poder verificar los permisos.':'Podés verificar los permisos de ARCA con los datos guardados.';
      }
      function mayClose(){return !busy&&(!dirty()||root.confirm('Tenés cambios sin guardar. ¿Querés cerrar sin guardarlos?'));}
      view.close.onclick=()=>{if(mayClose())view.d.close();};
      view.d.addEventListener('cancel',event=>{if(!mayClose())event.preventDefault();});
      async function sameSession(){
        const current=await db.auth.getSession();
        if(generation!==installation||current.error||!token||current.data?.session?.access_token!==token)throw new Error('La sesión cambió. Volvé a abrir la configuración.');
      }
      async function updateState(){
        try{
          capability=await refresh(token);const registration=await api.enrollmentStatus(token);await sameSession();
          const labels={SIN_CONFIGURAR:'Sin configurar',PENDIENTE_VERIFICACION:'Pendiente de verificar ante ARCA',REQUIERE_REVALIDACION:'Emisión temporalmente no disponible'};
          const active=registration.state==='HABILITADO'&&capability.completion_enabled===true;
          const expired=Number.isSafeInteger(capability.operational_expires)&&capability.operational_expires*1000<=Date.now();
          const automatic=registration.state==='REQUIERE_REVALIDACION'&&capability.completion_enabled===true&&capability.completion_mode==='PRODUCCION'&&!expired;
          const label=active?'Facturación electrónica habilitada':automatic?'Renovación automática de permisos':registration.state==='HABILITADO'?'Emisor verificado · emisión temporalmente no disponible':labels[registration.state]||'No disponible';
          const help=active?'Podés emitir según los permisos fiscales de tu comercio.':automatic?'VICORA verificará automáticamente los permisos con ARCA al generar la próxima factura. No necesitás revalidarlos manualmente. Si ARCA no confirma los permisos, la emisión se bloqueará.':registration.state==='REQUIERE_REVALIDACION'?'La emisión no está disponible en este momento. Si el estado persiste, consultá con soporte.':registration.state==='HABILITADO'?'El permiso del comercio está verificado, pero la emisión todavía no está disponible.':'Completá la configuración y verificá los permisos. El ticket común sigue disponible.';
          state.textContent='Estado fiscal: '+label+'. '+help;state.dataset.state=automatic?'info':active?'success':'pending';
          if(Number.isSafeInteger(capability.operational_expires)){const days=Math.ceil((capability.operational_expires*1000-Date.now())/86400000);if(days<=15)state.textContent+=' '+(days>0?'La autorización operativa requiere renovación en '+days+' días.':'Autorización operativa vencida: requiere revisión privada.');}
        }catch(_){state.textContent='Estado fiscal no disponible. No se pudo consultar la verificación; esto no habilita emisión.';state.dataset.state='pending';}
      }
      function nav(title,description,open){
        const row=node('div');row.className='vf-setup-link';
        const copy=node('div');copy.append(node('strong',title),node('small',description));
        const b=node('button','Abrir');b.dataset.action='section';b.setAttribute('aria-label','Abrir '+title);
        b.onclick=async()=>{if(busy||dirty()||b.disabled)return;try{await sameSession();view.d.close();open();}catch(_){say('La sesión cambió. Volvé a abrir la configuración.','error');}};
        row.append(copy,b);extraNav.append(row);links.push(b);
      }
      view.d.showModal();
      try{
        const before=await db.auth.getSession();token=before.data?.session?.access_token;if(before.error||!token)throw new Error();
        await sameSession();await updateState();
        const response=await api.profile(token);await sameSession();if(!view.d.open)return;profile=response.profile;
        function field(name,label,type,value,help,options){
          const wrap=node('label');wrap.className='vf-setup-field';wrap.append(node('span',label));
          const input=node(options?'select':'input');input.name=name;
          if(options){const blank=node('option','Seleccionar condición fiscal…');blank.value='';input.append(blank);for(const [v,t] of options){const o=node('option',t);o.value=v;input.append(o);}input.value=value||'';}
          else{input.type=type;input.value=value??'';}
          input.required=true;wrap.append(input,node('small',help));form.append(wrap);fields[name]=input;controls.push(input);input.oninput=input.onchange=sync;return input;
        }
        const issuer=field('issuer','CUIT del comercio','text',profile.issuer,'11 números, sin guiones. No ingreses el CUIT del representante.');issuer.inputMode='numeric';issuer.maxLength=11;issuer.pattern='[0-9]{11}';issuer.autocomplete='off';
        field('condition','Condición fiscal',null,profile.condition,'Elegí la condición que figura en tu constancia de inscripción.',[['RI','Responsable inscripto'],['MONOTRIBUTO','Monotributo'],['EXENTO','Exento']]);
        const point=field('point','Punto de venta','number',profile.point,'Número del punto de venta de Web Services habilitado en ARCA, no el de Comprobantes en línea.');point.min='1';point.max='99998';point.step='1';
        const rep=node('div');rep.className='vf-setup-representation';
        fields.representation=node('input');fields.representation.type='hidden';fields.representation.name='representation';fields.representation.value=profile.representation||'DELEGADA';
        rep.append(node('strong','Emisión mediante representante autorizado'),node('p','Autorizá el servicio Facturación Electrónica (wsfe) en ARCA. VICORA debe aceptar la representación; la factura siempre utiliza los datos de tu comercio.'));
        if(typeof capability.technical_representative==='string'&&/^[0-9]{11}$/.test(capability.technical_representative))rep.append(node('p','CUIT del representante técnico: '+capability.technical_representative));
        rep.append(node('small','Nunca compartas tu clave fiscal de ARCA.'),fields.representation);form.append(rep);
        const consent=node('label');consent.className='vf-setup-consent';const enabled=node('input');enabled.name='enabled';enabled.type='checkbox';enabled.checked=profile.enabled===true;enabled.onchange=sync;
        const consentCopy=node('span');consentCopy.append(node('strong','Solicitar habilitación de facturación electrónica'),node('small','Permite solicitar la preparación fiscal. No activa la emisión por sí sola ni emite ninguna factura.'));
        consent.append(enabled,consentCopy);form.append(consent);fields.enabled=enabled;controls.push(enabled);
        initial=values();
        nav('Datos del comprobante e Ingresos Brutos','Razón social, domicilio fiscal, Ingresos Brutos e inicio de actividades.',()=>offlineSetup(true,capability.completion_enabled===true));
        nav('Nombre comercial','Nombre del local para nuevos comprobantes, sin modificar la razón social.',()=>commercialNameSetup(api,token,sameSession));
        async function execute(kind){
          if(busy||uncertain||generation!==installation||!profile||fields.representation.value!=='DELEGADA'||!view.d.open)return;
          if(kind==='verify'&&verifyButton.disabled)return;
          const payload=kind==='save'?body():null;
          busy=true;sync();
          let secret=null,reauthRejected=false;
          try{
            await sameSession();
            secret=await confirmSetupPassword(kind==='save'?'Guardar datos fiscales':'Verificar permisos con ARCA');
            if(secret===null)return;
            await sameSession();
            const reauth=async()=>{
              try{
                await sameSession();const {data,error}=await db.auth.getUser();
                if(error||!data?.user?.email)throw new Error();
                const isolated=createAuthClient();const response=await isolated.auth.signInWithPassword({email:data.user.email,password:secret});
                if(response.error||response.data?.user?.id!==data.user.id||!response.data?.session?.access_token)throw new Error();
                await sameSession();
                return response.data.session.access_token;
              }catch(_){reauthRejected=true;throw new Error('Reautenticación rechazada.');}
              finally{secret=null;}
            };
            if(kind==='save'){
              const result=await api.saveProfile(payload,reauth,token);
              profile.version=result.profile.version;profile.enabled=result.profile.enabled;initial=JSON.stringify({issuer:payload.issuer,condition:payload.condition,point:payload.point,representation:payload.representation,enabled:payload.enabled});fields.enabled.checked=profile.enabled===true;
              say('Datos guardados. Verificá los permisos con ARCA para continuar. No se emitió ninguna factura.','success');
            }else{
              await api.verifyEnrollment(profile.version,reauth,token);
              const current=await api.profile(token);profile.version=current.profile.version;profile.enabled=current.profile.enabled;
              say('ARCA verificó el perfil del comercio. La emisión estará disponible cuando el servidor fiscal esté habilitado.','success');
            }
            await updateState();
          }catch(_){
            if(reauthRejected)say('No se pudo confirmar tu identidad. Revisá la contraseña con la que ingresás a VICORA o iniciá sesión nuevamente.','error');
            else{uncertain=true;say('No se pudo confirmar el resultado. Cerrá y volvé a abrir la configuración antes de reintentar. No se solicitó emitir ninguna factura.','error');}
          }finally{secret=null;busy=false;sync();}
        }
        form.onsubmit=event=>{event.preventDefault();if(save.disabled)return;return execute('save');};
        verifyButton.onclick=()=>execute('verify');
        sync();
      }catch(_){profile=null;uncertain=true;sync();say('No se pudo cargar la configuración. Cerrá y volvé a abrir la pantalla. La venta y el ticket común siguen funcionando.','error');}
    };
  }
};
if(typeof module==='object'&&module.exports)module.exports={client,deliverPdf};
})(typeof window==='object'?window:globalThis);
