'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const source=fs.readFileSync(path.join(__dirname,'../productos-importar.js'),'utf8');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vicora-productos-'));
try{
 const testScript=String.raw`
 (async()=>{
  const units=['Unidad','Kg'];
  const tpl=viImportTemplateBytes();
  const get=viImportZip(tpl.buffer);
  const parts={};
  for(const name of ['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/styles.xml','xl/worksheets/sheet1.xml'])parts[name]=await get(name);
  parts['xl/worksheets/sheet1.xml']=parts['xl/worksheets/sheet1.xml'].replace('</sheetData>','<row r="2"><c r="A2" s="1" t="inlineStr"><is><t>0001234</t></is></c><c r="B2" t="inlineStr"><is><t>Café</t></is></c><c r="F2" t="inlineStr"><is><t>Kg</t></is></c><c r="H2"><v>120.50</v></c><c r="I2"><v>200.75</v></c><c r="J2"><v>3.125</v></c></row></sheetData>');
  const rows=await viImportXLSX(viImportZipStore(parts).buffer);
  const data=viImportValidate(rows,[],units);
  if(data.length!==1||data[0].error||data[0].data.codigo!=='0001234'||data[0].data.nombre!=='Café'||data[0].data.stock!==3.125||data[0].data.precio_venta!==200.75)throw Error(JSON.stringify(data));
  document.querySelector('#result').textContent='XLSX_REAL_BROWSER_PASS';
 })().catch(e=>document.querySelector('#result').textContent='FAIL '+String(e.message||e));
 `;
 const file=path.join(dir,'test.html');
 fs.writeFileSync(file,'<!doctype html><meta charset="utf-8"><pre id="result">pending</pre><script>'+source+'</script><script>'+testScript+'</script>');
 const out=execFileSync('google-chrome',['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--virtual-time-budget=7000','--user-data-dir='+path.join(dir,'profile'),'--dump-dom','file://'+file],{encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','ignore']});
 assert(out.includes('<pre id="result">XLSX_REAL_BROWSER_PASS</pre>'),out.match(/<pre id="result">[^<]*/)?.[0]||'No browser result');
 console.log('XLSX_REAL_BROWSER_PASS');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
