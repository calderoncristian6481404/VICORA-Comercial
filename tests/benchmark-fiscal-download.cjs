/* Equivalent HTTP doubles, not production/PDF renderer measurements. */
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const baseline=process.argv[2];if(!baseline)throw Error('PINNED_PR24_BASELINE_REQUIRED');
const bytes=fs.readFileSync(baseline),sha=crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes])).digest('hex');assert.equal(sha,'2123cb4e84fdb56906dd1b57da08cb87968763e1');
const clients={baseline:require(baseline).client,candidate:require('../arca.js').client},results={synthetic_only:true,hosted_measured:false,delay_ms_per_HTTP:2,baseline_git_blob:sha,measurements:{}};
const body={saleRef:'SYNTHETIC'},token='SYNTHETIC_SESSION',op='00000000-0000-4000-8000-000000000001';
function stats(values){values.sort((a,b)=>a-b);return {p50_ms:+values[Math.floor(values.length/2)].toFixed(3),p95_ms:+values[Math.min(values.length-1,Math.floor(values.length*.95))].toFixed(3),samples:values.length,errors:0};}
(async()=>{
 for(const [label,client] of Object.entries(clients)){
  results.measurements[label]={};
  for(const credit of [false,true])for(const format of ['A4','80mm']){
   let calls=0;const state={status:'AUTORIZADO_PROD_VERIFICADO',operation:op,environment:'PRODUCCION',authorization_verified:true,document_available:true,can_send:false,runtime_enabled:false,receipt:{point:4,kind:credit?13:11,number:1,cae:'12345678901234',expiry:'20261231',date:'2026-12-04'}};
   const c=client({db:{auth:{getSession:async()=>({data:{session:{access_token:token}}})}},apiOrigin:'https://fiscal.invalid',fetchImpl:async u=>{calls++;await new Promise(r=>setTimeout(r,2));return u.endsWith('/status')?{ok:true,json:async()=>({...state})}:{ok:true,headers:{get:()=> 'application/pdf'},blob:async()=>new Blob(['%PDF-SYNTHETIC-ONLY'])};}});
   const method=credit?'creditDocument':'document';let start=performance.now();await c[method](body,format,token);const cold=performance.now()-start,coldTimes=[cold];for(let n=1;n<20;n++){start=performance.now();await c[method](body,format,token);coldTimes.push(performance.now()-start);}const coldCalls=calls/20;
   const view=await c[credit?'creditStatus':'status'](body,token);calls=0;const times=[];
   for(let n=0;n<20;n++){start=performance.now();await c[method](body,format,token,view);times.push(performance.now()-start);}
   results.measurements[label][(credit?'credit_':'invoice_')+format]={cold_ms:+cold.toFixed(3),cold_without_view:stats(coldTimes),cold_HTTP:coldCalls,warm:stats(times),warm_HTTP_per_download:calls/20};
  }
 }
 console.log(JSON.stringify(results,null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
