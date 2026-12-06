// Exact source comparison outside onboarding, no performance claim or fiscal call.
const cp=require('node:child_process'),fs=require('node:fs'),assert=require('node:assert/strict');
function strip(s){let a=s.indexOf('function grossIncomeEditor('),b=s.indexOf('function delegatedRepresentation(',a);s=s.slice(0,a)+s.slice(b);a=s.indexOf('  function offlineSetup(');b=s.indexOf('  if(config?.showSetup',a);return s.slice(0,a)+s.slice(b);}
const baseline=cp.execFileSync('git',['show','0f3a07840e98718afeb5808f6b3ff7d6f0b8602f:arca.js'],{encoding:'utf8'});assert.equal(strip(baseline),strip(fs.readFileSync('arca.js','utf8')));console.log('FISCAL_EMISSION_CLIENT_BYTE_IDENTICAL_OUTSIDE_ONBOARDING');
