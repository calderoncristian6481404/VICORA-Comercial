/* Isolated browser only. Synthetic responses are NOT fiscal authorization. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.VICORA_LAB_CHROMIUM?{executablePath:process.env.VICORA_LAB_CHROMIUM}:{})});const results=[];
 try{
  for(const width of [390,1280]){
   const page=await browser.newPage({viewport:{width,height:844}});
   await page.route('https://app.invalid/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}));await page.goto('https://app.invalid/');
   await page.evaluate(()=>{
    window.VICORA_ARCA_CONFIG={enabled:true,apiOrigin:'https://fiscal.invalid'};
    window.calls=[];window.delay=0;window.token='SYNTHETIC';window.capCalls=0;window.enableCredit=false;window.creditCalls=[];
    window.db={auth:{getUser:async()=>({data:{user:{id:'SYNTHETIC'}}}),getSession:async()=>{await new Promise(r=>setTimeout(r,window.delay));return {data:{session:{access_token:window.token}}}}},from:()=>({select(){return this},eq(){return this},limit:async()=>({data:[{id_negocio:'LAB',rol:'VENDEDOR',estado:'ACTIVO'}]})})};
    window.fetch=async(url,opts)=>{const route=url.split('/').at(-1);window.calls.push(route);if(url.includes('/credit/'))window.creditCalls.push(route);await new Promise(r=>setTimeout(r,50));let value;
     if(url.includes('/credit/')&&route==='status')return {ok:true,json:async()=>({...window.savedState,receipt:{...window.savedState.receipt,kind:13}})};
     if(route==='document'){window.lastFormat=JSON.parse(opts.body).format;await new Promise(r=>setTimeout(r,300));return {ok:true,headers:{get:()=> 'application/pdf'},blob:async()=>new Blob(['%PDF-SYNTHETIC'])};}
     if(route==='capabilities'&&++window.capCalls>1)await new Promise(r=>setTimeout(r,500));
     if(route==='capabilities')value={completion_enabled:true,completion_mode:'PRODUCCION',coordinated_completion_enabled:true,preparation_enabled:true,configuration_enabled:false,document_types:[11],credit_c_enabled:window.enableCredit,credit_document_types:[13]};
     else if(route==='complete')value={state:{status:'AUTORIZADO_PROD_VERIFICADO',environment:'PRODUCCION',operation:'00000000-0000-4000-8000-000000000001',receipt:{point:4,kind:11,number:1,cae:'12345678901234',expiry:'20261231',date:'2026-12-04'},authorization_verified:true,document_available:true,can_send:false,runtime_enabled:false},document_status:'NOT_REQUESTED'};
     else throw Error('UNEXPECTED_ROUTE');
     if(route==='complete'&&JSON.parse(opts.body).format&&JSON.parse(opts.body).saleRef!=='REVOKED_PDF_SYNTHETIC'){const format=JSON.parse(opts.body).format;value.document_status='READY';value.document={operation:value.state.operation,format,content_type:'application/pdf',base64:btoa('%PDF-SYNTHETIC-ONLY')};window.lastFormat=format;}
     if(route==='complete'&&JSON.parse(opts.body).saleRef==='REVOKED_PDF_SYNTHETIC')value.document_status='DEFERRED';
     if(route==='complete'){window.savedState=value.state;window.authorizedAt=performance.now();window.delay=0;}
     return {ok:true,json:async()=>({...value,can_send:false,runtime_enabled:false})};
    };
   });
   await page.addScriptTag({content:fs.readFileSync(path.join(__dirname,'../arca.js'),'utf8')});await page.evaluate(()=>vicoraArcaInstalar({db:window.db,role:'VENDEDOR'}));
   const sales=fs.readFileSync(path.join(__dirname,'../ventas.js'),'utf8');
   await page.addScriptTag({content:`window.vicoraBloquearEdicion=()=>false;window.venAcceso=async()=>{await new Promise(r=>setTimeout(r,200))};window.vicoraExigirSuscripcionVigente=async()=>{};window.venToast=()=>{};window.venError=()=>'';${sales.slice(sales.indexOf('async function venEmitirFiscalDesdeVenta('),sales.indexOf('function venElegirComprobante('))}`});
   const measured=await page.evaluate(()=>{window.delay=120;const before=performance.now();window.flow=vicoraArcaIniciarEmision({saleRef:'SYNTHETIC'});window.same=vicoraArcaIniciarEmision({saleRef:'SYNTHETIC'});return {visible:!!document.querySelector('dialog[open] .vf-spinner'),elapsed_ms:performance.now()-before,same:window.flow===window.same};});
   assert.equal(measured.visible,true);assert.equal(measured.same,true);assert.ok(measured.elapsed_ms<100);
   await page.evaluate(()=>window.flow);const printDelay=await page.evaluate(()=>({ms:performance.now()-window.authorizedAt,buttons:[...document.querySelectorAll('dialog[open] button')].filter(b=>/^Imprimir (A4|80mm)$/.test(b.textContent)).length}));assert.equal(printDelay.buttons,2);assert.ok(printDelay.ms<400,JSON.stringify(printDelay));assert.equal(await page.evaluate(()=>calls.filter(x=>x==='complete').length),1);
   assert.ok(await page.getByRole('heading',{name:'Estado del comprobante'}).count());await page.getByRole('button',{name:'Cerrar',exact:true}).click();
   await page.evaluate(()=>{window.delay=0;window.calls=[];window.printFlow=vicoraArcaIniciarEmision({saleRef:'PRINT_SYNTHETIC'},{print:true});});
   await page.getByRole('heading',{name:'Generar e imprimir factura'}).waitFor();assert.equal(await page.evaluate(()=>calls.length),0);
   await page.getByRole('button',{name:'Cerrar',exact:true}).click();await page.evaluate(()=>window.printFlow);assert.equal(await page.evaluate(()=>calls.length),0);
   await page.evaluate(()=>{window.calls=[];window.open=()=>null;window.printFlow=vicoraArcaIniciarEmision({saleRef:'PRINT_SYNTHETIC'},{print:true});});
   await page.getByRole('button',{name:'80mm',exact:true}).click();await page.evaluate(()=>window.printFlow);
   await page.getByRole('heading',{name:'Impresión no disponible'}).waitFor();assert.equal(await page.evaluate(()=>calls.filter(x=>x==='complete').length),1);assert.equal(await page.evaluate(()=>window.lastFormat),'80mm');
   assert.equal(await page.getByRole('heading',{name:'Impresión no disponible'}).count(),1);
   await page.evaluate(()=>{for(const d of document.querySelectorAll('dialog[open]'))d.close();window.calls=[];});
   await page.evaluate(async()=>{try{await vicoraArcaIniciarEmision({saleRef:'EXPIRED'},{beforeStart:async()=>{throw Error('EXPIRED_SUBSCRIPTION')}});throw Error('EXPECTED_DENIAL')}catch(e){if(e.message!=='EXPIRED_SUBSCRIPTION')throw e;}});
   assert.equal(await page.evaluate(()=>calls.length),0);assert.equal(await page.locator('dialog[open]').count(),0);
   await page.evaluate(()=>{for(const d of document.querySelectorAll('dialog[open]'))d.close();window.calls=[];});
   const salesClick=await page.evaluate(()=>{const button=document.createElement('button');button.textContent='Hacer factura';button.onclick=()=>{window.salesFlow=venEmitirFiscalDesdeVenta('SALES_SYNTHETIC')};document.body.append(button);const start=performance.now();button.click();button.click();return {elapsed_ms:performance.now()-start,visible:!!document.querySelector('dialog[open] .vf-spinner')};});assert.equal(salesClick.visible,true);assert.ok(salesClick.elapsed_ms<100);await page.evaluate(()=>window.salesFlow);assert.equal(await page.evaluate(()=>calls.filter(x=>x==='complete').length),1);
   await page.evaluate(()=>{for(const d of document.querySelectorAll('dialog[open]'))d.close();window.enableCredit=true;window.ncFlow=vicoraArcaIniciarEmision({saleRef:'NC_SYNTHETIC'});});await page.evaluate(()=>window.ncFlow);
   await page.getByRole('button',{name:'Ver / preparar Nota de Crédito C total',exact:true}).click();await page.getByRole('heading',{name:'Nota de Crédito C total',exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Imprimir Nota de Crédito C A4',exact:true}).count(),1);assert.equal(await page.getByRole('button',{name:'Imprimir Nota de Crédito C 80mm',exact:true}).count(),1);
   await page.getByRole('button',{name:'Descargar PDF Nota de Crédito C A4',exact:true}).click();await page.waitForFunction(()=>creditCalls.includes('document'));assert.deepEqual(await page.evaluate(()=>creditCalls),['status','document']);
   await page.evaluate(()=>{for(const d of document.querySelectorAll('dialog[open]'))d.close();window.documentReady=0;window.addEventListener('vicora:fiscal-progress',()=>window.documentReady++);localStorage.setItem('vicora.fiscal.print.LAB','A4');window.revokedFlow=vicoraArcaIniciarEmision({saleRef:'REVOKED_PDF_SYNTHETIC'},{print:true});});
   await page.evaluate(()=>window.revokedFlow);await page.evaluate(()=>{window.token='REVOKED_AFTER_AUTHORIZATION';});await page.waitForTimeout(400);assert.equal(await page.evaluate(()=>documentReady),0);assert.equal(await page.getByRole('heading',{name:'Impresión no disponible'}).count(),0);
   results.push({sales_click_to_processing_ms:salesClick.elapsed_ms,authorization_to_print_options_ms:printDelay.ms,viewport:width,immediate_ms:measured.elapsed_ms,double_click_posts:1,format_cancel_posts:0});await page.close();
  }
  console.log(JSON.stringify({status:'PASS',scenarios:16,synthetic_only:true,results}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
