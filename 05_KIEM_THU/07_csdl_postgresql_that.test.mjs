// REAL PostgreSQL integration (disposable). Never touches Supabase/Netlify or any real data.
// Database source, in order: HRP_TEST_DATABASE_URL (e.g. a Docker container you started) or an embedded
// PostgreSQL 17 downloaded from npm (package embedded-postgres; no admin rights, no Docker needed).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import postgres from 'postgres';
import { verifyPostgresRestore } from './lib/verify-postgres-restore.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const R=[];const put=(id,title,ok,detail='')=>{R.push({id,title,result:ok?'PASS':'FAIL',detail});console.log(`${ok?'PASS':'FAIL'} | ${id} | ${title}${detail?' | '+detail:''}`);};
let embedded=null,baseUrl=''; // Always isolated; never use an external DB.
// initdb must create the directory itself (it may run as an unprivileged user).
// HRP_PG_DIR lets Windows use an ASCII-only folder (PostgreSQL dislikes non-ASCII user-profile paths).
const dataDir=path.join(process.env.HRP_PG_DIR||os.tmpdir(),`hrp-pg-${process.pid}-${Date.now()}`);
async function startDatabase(){
  if(baseUrl)return console.log('Using HRP_TEST_DATABASE_URL (external disposable server)');
  let EmbeddedPostgres;
  try{({default:EmbeddedPostgres}=await import('embedded-postgres'));}
  catch{throw new Error('Thiếu gói embedded-postgres. Chạy: npm install (thư mục gốc dự án) rồi chạy lại.');}
  const port=56000+Math.floor(Math.random()*2000);
  embedded=new EmbeddedPostgres({databaseDir:dataDir,user:'postgres',password:'qa-only',port,persistent:false,postgresFlags:["-c","listen_addresses=127.0.0.1","-c","unix_socket_directories="],onLog:msg=>{if(/FATAL/.test(msg))console.error(msg)},onError:()=>{}});
  await embedded.initialise();await embedded.start();
  baseUrl=`postgres://postgres:qa-only@127.0.0.1:${port}/postgres`;
  console.log(`Embedded PostgreSQL started on 127.0.0.1:${port}`);
}
const urlFor=db=>{const u=new URL(baseUrl);u.pathname='/'+db;return u.toString();};
async function freshDatabase(name){
  const admin=postgres(baseUrl,{max:1,onnotice:()=>{}});
  try{await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);await admin.unsafe(`CREATE DATABASE ${name}`);
    // Supabase roles referenced by the schema's REVOKE statements.
    await admin.unsafe(`DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; END$$`);
  }finally{await admin.end();}
  const sql=postgres(urlFor(name),{max:1,onnotice:()=>{}});
  const db=f=>fs.readFileSync(path.join(root,'02_CO_SO_DU_LIEU',f),'utf8');
  try{await sql.unsafe(db('install.sql'));
    if(name==='hrp_qa_schema'){await sql.unsafe(db('install.sql'));await sql.unsafe(db('install.sql'));/* install.sql twice on a new database (the old per-period migration is retired) */} // chay lai an toan + migration
    const check=await sql.unsafe(db('checks/check_schema.sql'));
    return {url:urlFor(name),check};
  }finally{await sql.end();}
}
const envFor=url=>({...process.env,HRP_REAL_DB:'1',SUPABASE_DATABASE_URL:url,HRPAYROLL_DB_SSL:'disable'});
function runSuite(id,title,file,url){
  const r=spawnSync(process.execPath,[file],{cwd:root,encoding:'utf8',timeout:600000,env:{...envFor(url),HRP_AUDIT_JSON:path.join(root,'qa-results',`${id}.json`)}});
  const out=(r.stdout||'')+(r.stderr||'');fs.writeFileSync(path.join(root,'qa-results',`${id}.log`),out);
  const fails=out.split('\n').filter(l=>l.startsWith('FAIL')||/Error|assert/i.test(l)).slice(0,8).join(' / ');
  put(id,title,r.status===0,r.status===0?(out.match(/SRS_AUDIT (\{.*\})/)?.[1]||out.match(/PERF_SUMMARY (\{.*\})/)?.[1]||out.match(/DEVICES (\{.*\})/)?.[1]||out.match(/HISTORY_CHECKS (\{.*\})/)?.[1]||out.match(/DEMO_HISTORY (\{.*\})/)?.[1]||out.match(/# pass \d+/)?.[0]||'ok'):fails.slice(0,600));
}
fs.mkdirSync(path.join(root,'qa-results'),{recursive:true});
try{
  await startDatabase();
  let db=await freshDatabase('hrp_qa_schema');put('DB01','install.sql applies twice (rerun-safe) on PostgreSQL 17, migration + check_schema run',true,JSON.stringify(db.check).slice(0,200));
  db=await freshDatabase('hrp_qa_business');runSuite('DB02','Business lifecycle + 88 role regression on real PostgreSQL','05_KIEM_THU/04_nghiep_vu_va_phan_quyen.test.mjs',db.url);
  db=await freshDatabase('hrp_qa_srs');runSuite('DB03','Revised SRS acceptance (55 cases) on real PostgreSQL','05_KIEM_THU/06_nghiem_thu_srs_55_ca.test.mjs',db.url);
  db=await freshDatabase('hrp_qa_security');runSuite('DB07','Security/RBAC negative tests (15 accounts, tokens, PIN, scope, locked periods, audit) on real PostgreSQL','05_KIEM_THU/14_bao_mat_rbac.test.mjs',db.url);
  db=await freshDatabase('hrp_qa_business_api');runSuite('DB09','Business API: draft/published runs, leaver back pay, locked backfill (roster/OT/shift change), holidays, shifts, production','05_KIEM_THU/18_nghiep_vu_mo_rong.test.mjs',db.url);
  db=await freshDatabase('hrp_qa_tax');runSuite('DB10','Tax profile, PIT finalization API, legal basis on real PostgreSQL','05_KIEM_THU/17_thue_tncn.test.mjs',db.url);
  // the negative-path and workflow suites also run on real PostgreSQL (triggers, RLS, row locks).
  for(const [id,name,file] of [['DB13','hrp_qa_negative','24_nhanh_api_am'],['DB14','hrp_qa_shift','26_ca_kip_cham_cong'],['DB15','hrp_qa_payflow','27_quy_trinh_bang_luong'],['DB16','hrp_qa_contract','28_hop_dong_tai_khoan'],['DB17','hrp_qa_adapter','29_db_adapter_postgresql'],['DB18','hrp_qa_periods','30_ky_cong_cham_cong'],['DB19','hrp_qa_punch','31_cham_cong_dong_ho_gia'],['DB20','hrp_qa_minwage','32_hop_dong_vung_luong'],['DB21','hrp_qa_reports','33_bao_cao_phep_luong'],['DB22','hrp_qa_legal','34_doi_chieu_phap_ly'],['DB23','hrp_qa_profile_fields','35_phan_quyen_ho_so'],['DB24','hrp_qa_ot_tax','36_ot_mien_thue'],['DB25','hrp_qa_ot_limits','37_gioi_han_lam_them'],['DB26','hrp_qa_recalc','38_doi_soat_tinh_lai'],['DB27','hrp_qa_policy_insurance','39_bao_hiem_dn_chinh_sach'],['DB28','hrp_qa_approval_contract','40_duyet_don_hop_dong'],['DB29','hrp_qa_branch_contract_shift','42_nhanh_hop_dong_ca_phep'],['DB30','hrp_qa_payroll_filters','43_bang_luong_bo_loc'],['DB31','hrp_qa_leave_settlement','44_phep_nam_quyet_toan_thue_an_ca']]){
    db=await freshDatabase(name);runSuite(id,`${file} on real PostgreSQL`,`05_KIEM_THU/${file}.test.mjs`,db.url);
  }
  db=await freshDatabase('hrp_qa_round4');
  runSuite('DB32','Round 4 API regressions','05_KIEM_THU/46_hoi_quy_dot_4.test.mjs',db.url);
  db=await freshDatabase('hrp_qa_history');
  runSuite('DB05','Historical periods generated by payroll engine and history RBAC','05_KIEM_THU/09_du_lieu_lich_su_postgresql.mjs',db.url);
  if(process.env.HRP_QA_PG_BIN){
    const restore=postgres(baseUrl,{max:1,onnotice:()=>{}});
    try{
      await restore.unsafe('CREATE DATABASE hrp_qa_restored');
      const restored=await verifyPostgresRestore(db.url,urlFor('hrp_qa_restored'),process.env.HRP_QA_PG_BIN);
      put('DB33','Backup and restore with matching row counts and content for all HRPayroll tables',true,JSON.stringify(restored));
    }finally{await restore.end();}
  }
  runSuite('DB08','Performance: HTTP API/Dashboard/website latency, 50 concurrent punches, SQL timings (200 employees, full history)','05_KIEM_THU/15_hieu_nang.mjs',db.url);
  if(process.env.HRP_QA_BROWSER==='1') runSuite('DB06','Playwright browser: 15 demo accounts','05_KIEM_THU/browser/ui.mjs',db.url);
  if(process.env.HRP_QA_BROWSER==='1') runSuite('DB12','Device matrix (Playwright emulation: 2 phones, tablet, 2 desktops x 7 accounts)','05_KIEM_THU/browser/devices.mjs',db.url);
  { // migration rehearsal starts from an EMPTY database (the old schema is applied by the script).
    const a=postgres(baseUrl,{max:1,onnotice:()=>{}});try{await a.unsafe('DROP DATABASE IF EXISTS hrp_qa_migration WITH (FORCE)');await a.unsafe('CREATE DATABASE hrp_qa_migration');}finally{await a.end();}
    const r=spawnSync(process.execPath,['05_KIEM_THU/19_nang_cap_csdl_cu.mjs'],{cwd:root,encoding:'utf8',timeout:600000,env:{...envFor(urlFor('hrp_qa_migration')),HRP_ADMIN_DATABASE_URL:baseUrl}});
    const out=(r.stdout||'')+(r.stderr||'');fs.writeFileSync(path.join(root,'qa-results','DB11.log'),out);
    for(const line of out.split('\n')){const m=line.match(/^(PASS|FAIL) \| (M\d+) \| (.*)$/);if(m)R.push({id:m[2],title:'Upgrade from old schema: '+m[3],result:m[1]});}
    if(r.status!==0&&!R.some(x=>x.id.startsWith('M')&&x.result==='FAIL'))put('DB11','Migration rehearsal',false,out.slice(-600));
  }
  db=await freshDatabase('hrp_qa_guards');
  const r=spawnSync(process.execPath,['05_KIEM_THU/07a_rang_buoc_va_dong_thoi.mjs'],{cwd:root,encoding:'utf8',timeout:600000,env:envFor(db.url)});
  const out=(r.stdout||'')+(r.stderr||'');fs.writeFileSync(path.join(root,'qa-results','DB04.log'),out);process.stdout.write(out);
  for(const line of out.split('\n')){const m=line.match(/^(PASS|FAIL) \| (G\d+) \| (.*)$/);if(m)R.push({id:m[2],title:m[3],result:m[1]});}
  if(r.status!==0&&!R.some(x=>x.id.startsWith('G')&&x.result==='FAIL'))put('DB04','Database guards script',false,out.slice(-600));
}catch(e){put('DB00','Start disposable PostgreSQL',false,e?.message??'Không khởi động được PostgreSQL');}
finally{
  if(embedded)try{await embedded.stop();}catch{}
  fs.rmSync(dataDir,{recursive:true,force:true});
  for(const d of fs.readdirSync(root))if(d.startsWith('.hrp-qa-'))fs.rmSync(path.join(root,d),{recursive:true,force:true});
}
const summary={total:R.length,passed:R.filter(x=>x.result==='PASS').length,failed:R.filter(x=>x.result!=='PASS').length};
fs.writeFileSync(path.join(root,'qa-results','real-db-results.json'),JSON.stringify({summary,results:R},null,2));
console.log('REAL_DB '+JSON.stringify(summary));
if(summary.failed||!summary.total)process.exitCode=1;
