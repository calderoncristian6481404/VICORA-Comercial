'use strict';
/* Verifies candidate bytes; optional public GET verifies an eventual publication.
   No publish, credentials, client data, private origin or fiscal traffic. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
(async()=>{
 const root=path.join(__dirname,'..'),manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'fiscal-assets.json'),'utf8'));
 const published=process.argv.includes('--published'),origin='https://calderoncristian6481404.github.io/VICORA-Comercial/';
 async function read(name){
  if(!published)return fs.readFileSync(path.join(root,name));
  const response=await fetch(new URL(name,origin),{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200);return Buffer.from(await response.arrayBuffer());
 }
 const index=(await read('index.html')).toString('utf8'),files=[];
 for(const [name,sha] of Object.entries(manifest.files)){
  const expected=name+'?v='+manifest.version;
  if(!index.includes('src="'+expected+'"')&&!index.includes("src='"+expected+"'"))throw Error(published?'PUBLISHED_VERSION_DIFFERENT':'CANDIDATE_VERSION_MISMATCH');
  const actual=crypto.createHash('sha256').update(await read(published?expected:name)).digest('hex');
  assert.equal(actual,sha,published?'PUBLISHED_BYTES_DIFFER':'CANDIDATE_BYTES_DIFFER');files.push({name,sha256:actual});
 }
 console.log(JSON.stringify({status:published?'PUBLICATION_EXACT_BYTES_VERIFIED':'CANDIDATE_EXACT_BYTES_VERIFIED',version:manifest.version,files,published_modified:false}));
})().catch(e=>{console.error(JSON.stringify({status:'NOT_VERIFIED',reason:/^(PUBLISHED_VERSION_DIFFERENT|CANDIDATE_VERSION_MISMATCH)$/.test(e.message)?e.message:'ASSET_VERIFICATION_FAILED'}));process.exitCode=2});
