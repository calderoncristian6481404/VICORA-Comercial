/* Real Chromium, isolated services with explicit replayed service delay.
 * No fiscal/hosted calls. Seconds below are representative MODEL inputs,
 * not measurements of Contabo or assertions of a production SLA. */
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.VICORA_LAB_CHROMIUM?{executablePath:process.env.VICORA_LAB_CHROMIUM}:{})});
 try{
  const page=await browser.newPage({viewport:process.env.VICORA_DESKTOP?{width:1366,height:900}:{width:390,height:844}});await page.route('https://app.invalid/**',r=>r.fulfill({body:'<!doctype html><body></body>'}));await page.goto('https://app.invalid/');
  await page.evaluate(()=>{
   window.MODEL_SECONDS=14.499933;window.VICORA_ARCA_CONFIG={enabled:true,apiOrigin:'https://fiscal.invalid'};window.calls=[];window.times={};window.addEventListener('vicora:fiscal-progress',e=>{if(e.detail.stage==='document_ready')times.pdfReady=performance.now()});
   window.db={auth:{getUser:async()=>({data:{user:{id:'SYNTHETIC'}}}),getSession:async()=>({data:{session:{access_token:'SYNTHETIC'}}})},from:()=>({select(){return this},eq(){return this},limit:async()=>({data:[{id_negocio:'LAB',rol:'VENDEDOR',estado:'ACTIVO'}]})})};
   const state={status:'AUTORIZADO_PROD_VERIFICADO',environment:'PRODUCCION',operation:'00000000-0000-4000-8000-000000000001',receipt:{point:4,kind:11,number:1,cae:'12345678901234',expiry:'20261231',date:'2026-12-04'},authorization_verified:true,document_available:true,can_send:false,runtime_enabled:false};
   window.fetch=async(url,opts)=>{
    const route=url.split('/').at(-1);calls.push(route);let ms=route==='complete'?Number(window.MODEL_SECONDS)*1000:25;
    await new Promise((resolve,reject)=>{const t=setTimeout(resolve,ms);opts.signal?.addEventListener('abort',()=>{clearTimeout(t);reject(new DOMException('Aborted','AbortError'))},{once:true})});
    if(route==='document')return {ok:true,headers:{get:()=> 'application/pdf'},blob:async()=>new Blob(['%PDF-SYNTHETIC'])};
    let value=route==='capabilities'?{preparation_enabled:true,configuration_enabled:false,completion_enabled:true,completion_mode:'PRODUCCION',coordinated_completion_enabled:true,credit_c_enabled:false,document_types:[11]}:route==='complete'?{state,consultation_performed:true,document_status:'READY',document:{operation:state.operation,format:JSON.parse(opts.body).format,content_type:'application/pdf',base64:btoa('%PDF-SYNTHETIC-ONLY')}}:state;
    if(route==='complete')times.authorized=performance.now();return {ok:true,json:async()=>({...value,can_send:false,runtime_enabled:false})};
   };
  });
  await page.addScriptTag({content:fs.readFileSync(path.join(__dirname,'../arca.js'),'utf8')});await page.evaluate(()=>vicoraArcaInstalar({db,role:'VENDEDOR'}));
  const immediate=await page.evaluate(()=>{localStorage.setItem('vicora.fiscal.print.LAB','A4');window.open=()=>null;times.click=performance.now();window.flow=vicoraArcaIniciarEmision({saleRef:'LATENCY_SYNTHETIC'},{print:true});return {visible:!!document.querySelector('dialog[open] .vf-spinner'),ms:performance.now()-times.click}});assert.ok(immediate.visible&&immediate.ms<100);
  await page.evaluate(()=>window.flow);
  const result=await page.evaluate(()=>({click_to_print_options_seconds:(performance.now()-times.click)/1000,authorization_to_print_options_seconds:(performance.now()-times.authorized)/1000,calls,print_options:[...document.querySelectorAll('dialog[open] button')].filter(b=>/^Imprimir (A4|80mm)$/.test(b.textContent)).length}));
  assert.equal(result.print_options,2);assert.equal(result.calls.filter(x=>x==='complete').length,1);assert.equal(result.calls.filter(x=>x==='reconcile').length,0);assert.equal(result.calls.filter(x=>x==='document').length,0);
  await page.waitForFunction(()=>Number.isFinite(times.pdfReady),{},{timeout:10000});const pdfReady=await page.evaluate(()=>(times.pdfReady-times.click)/1000);assert.ok(result.authorization_to_print_options_seconds<.5);assert.ok(pdfReady<result.click_to_print_options_seconds+1);result.pdf_ready_seconds=pdfReady;
  assert.ok(result.click_to_print_options_seconds<65);console.log(JSON.stringify({status:'PASS',synthetic_only:true,hosted_performance_verified:false,model_delay_seconds:14.499933,immediate,...result}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
