// Local acceptance runner. Never changes a real database or deploys the application.
import {spawnSync} from 'node:child_process';
import {readdirSync,writeFileSync,mkdirSync,mkdtempSync,cpSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const reports=[];
const logs=[];
function run(name,cmd,args,timeout=180000){
  const result=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout,shell:process.platform==='win32'&&cmd==='npm.cmd'});
  const output=(result.stdout||'')+(result.stderr||'')+(result.error?.message||'');
  logs.push(`\n===== ${name} =====\n${output}`);
  process.stdout.write(output);
  const missingResult=name.startsWith('Real PostgreSQL')&&!/REAL_DB \{/.test(output);
  const status=result.status===0&&!missingResult?'PASS':'FAIL';
  reports.push({name,status,exitCode:result.status}); console.log(`${status} | ${name}`);
}
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);}
const sources=walk(path.join(root,'03_BACKEND_API')).filter(x=>x.endsWith('.mjs'));
let syntaxFailures=0;
for(const source of sources){const r=spawnSync(process.execPath,['--check',source],{encoding:'utf8'});if(r.status!==0){syntaxFailures++;logs.push(`${source}\n${r.stderr}`);}}
reports.push({name:`Backend syntax (${sources.length} files)`,status:syntaxFailures?'FAIL':'PASS'});
console.log(`${syntaxFailures?'FAIL':'PASS'} | Backend syntax (${sources.length} files)`);
mkdirSync(path.join(root,'qa-results'),{recursive:true});
const npm=process.platform==='win32'?'npm.cmd':'npm';
run('Offline unit + mock integration + role regression',npm,['run','test:offline']);
run('Payroll boundaries',npm,['run','test:regression-business']);
run('Independent payroll regression',process.execPath,['05_KIEM_THU/05_hoi_quy_tinh_luong.test.mjs']);
run('SRS acceptance regression (revised scope 45 original IDs + 10 negative cases)',process.execPath,['05_KIEM_THU/06_nghiem_thu_srs_55_ca.test.mjs']);
// Reference only: original 45-case file (superseded). It expects the old layout
// (tests/ + netlify/functions), so it runs in a temporary copy of that layout.
{const tmp=mkdtempSync(path.join(os.tmpdir(),'hrp-srs-orig-'));
 try{cpSync(path.join(root,'03_BACKEND_API'),path.join(tmp,'netlify','functions'),{recursive:true});mkdirSync(path.join(tmp,'tests'));
  cpSync(path.join(root,'05_KIEM_THU','tham_chieu','srs_45_ca_goc.mjs'),path.join(tmp,'tests','test_srs_audit.mjs'));
  const r=spawnSync(process.execPath,[path.join(tmp,'tests','test_srs_audit.mjs')],{cwd:tmp,encoding:'utf8',timeout:180000,env:{...process.env,HRP_AUDIT_JSON:path.join(root,'qa-results','srs-45-ca-goc-tham-chieu.json')}});
  const out=(r.stdout||'')+(r.stderr||'');logs.push(`\n===== Original 45-case file (reference, superseded by approved scope change) =====\n${out}`);
  const m=out.match(/SRS_AUDIT (\{.*\})/);const c=m?JSON.parse(m[1]):null;
  reports.push({name:'Original 45-case file (reference only, superseded)',status:'INFO',detail:c?`${c.passed}/${c.total}; expected FAIL: S01-S03 real hardware, S41 empty fixture`:'not run'});
 }finally{rmSync(tmp,{recursive:true,force:true});}}
run('TypeScript and Vite frontend build',npm,['run','build']);
run('Real PostgreSQL 17 (disposable): schema, business lifecycle, SRS 55, DB guards, concurrency',process.execPath,['05_KIEM_THU/07_csdl_postgresql_that.test.mjs'],900000);
for(const name of ['Full 2026 legal-policy and payroll boundary validation','Supabase production database and historical data migration','Browser end-to-end UI checks','Netlify deployment smoke tests with test credentials','Official assignment requirement traceability','5,000 simultaneous punches benchmark and recovery checks','Complete audit snapshot and encryption verification'])reports.push({name,status:'NOT_VERIFIED'});
reports.push({name:'Physical FaceID/fingerprint/GPS hardware',status:'NOT_VERIFIED',detail:'Simulated channels only. Physical devices not tested.'});
const ready=reports.every(x=>x.status==='PASS'||x.status==='INFO');
const summary={generatedAt:new Date().toISOString(),readyForFinal:ready,checks:reports};
mkdirSync(path.join(root,'qa-results'),{recursive:true});
writeFileSync(path.join(root,'qa-results','summary.json'),JSON.stringify(summary,null,2));
writeFileSync(path.join(root,'qa-results','run.log'),logs.join('\n'));
console.table(reports);console.log(ready?'FINAL GATE PASS':'FINAL GATE BLOCKED - inspect FAIL and NOT_VERIFIED');
process.exitCode=ready?0:1;
