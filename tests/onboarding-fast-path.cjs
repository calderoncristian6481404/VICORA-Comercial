// Exact source comparison outside onboarding, no performance claim or fiscal call.
const cp=require('node:child_process'),fs=require('node:fs'),assert=require('node:assert/strict');
function strip(s){let a=s.indexOf('function grossIncomeEditor('),b=s.indexOf('function delegatedRepresentation(',a);s=s.slice(0,a)+s.slice(b);a=s.indexOf('  function offlineSetup(');b=s.indexOf('  if(config?.showSetup',a);return s.slice(0,a)+s.slice(b);}
const baseline=cp.execFileSync('git',['show','0f3a07840e98718afeb5808f6b3ff7d6f0b8602f:arca.js'],{encoding:'utf8'});const previous=cp.execFileSync('git',['show','cd509a06f67d8c2843ed255fc908ca4dcf071131:arca.js'],{encoding:'utf8'});
const candidate=fs.readFileSync('arca.js','utf8');
// Only the explicitly reviewed state presentation is exempt; keep exact checks on all fiscal logic.
const css='.vf-dialog [data-state=info]{padding:14px;border-radius:12px;background:#eff6ff;color:#1e40af}';
assert.equal(candidate.split(css).length,2);
const start='          const labels={SIN_CONFIGURAR:',end='\n          if(Number.isSafeInteger(capability.operational_expires))';
function presentation(s){const a=s.indexOf(start),b=s.indexOf(end,a);assert.ok(a>=0&&b>a);assert.equal(s.indexOf(start,a+1),-1);return s.slice(a,b);}
const current=presentation(candidate);
assert.match(current,/Renovación automática de permisos/);
assert.match(current,/state\.dataset\.state=automatic\?'info':active\?'success':'pending'/);
const normalized=candidate.replace(css,'').replace(current,presentation(previous));
assert.equal(normalized,previous,'Only setup status copy and color may change');
assert.equal(strip(baseline),strip(normalized));console.log('FISCAL_EMISSION_CLIENT_BYTE_IDENTICAL_OUTSIDE_ONBOARDING');
