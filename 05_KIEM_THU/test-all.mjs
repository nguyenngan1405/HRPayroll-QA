import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const out=path.join(root,'qa-results');fs.mkdirSync(out,{recursive:true});
fs.rmSync(path.join(out,"browser"),{recursive:true,force:true});
for(const f of ["real-db-results.json","mutation.json"])fs.rmSync(path.join(out,f),{force:true});
const results=[];const npm=process.platform==='win32'?'npm.cmd':'npm';
const env={...process.env,HRP_QA_BROWSER:'1'};for(const k of ['SUPABASE_DATABASE_URL','HRP_TEST_DATABASE_URL','HRPAYROLL_JWT_SECRET','HRPAYROLL_SETUP_KEY','HRP_REAL_DB','VITE_API_BASE_URL'])delete env[k];
env.VITE_API_BASE_URL='';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function report(){const summary={generatedAt:new Date().toISOString(),checks:results,ready:results.length>0&&results.every(r=>r.status==='PASS')};fs.writeFileSync(path.join(out,'all-summary.json'),JSON.stringify(summary,null,2));fs.writeFileSync(path.join(out,'index.html'),`<!doctype html><html lang="vi"><meta charset="utf-8"><title>HRPayroll QA</title><style>body{font:16px system-ui;margin:40px;color:#18243a}table{border-collapse:collapse;width:100%}td,th{padding:12px;border-bottom:1px solid #ddd;text-align:left} .PASS{color:green}.FAIL{color:#b91c1c}.BLOCKED,.NOT_VERIFIED{color:#925500}</style><h1>HRPayroll – Auto Test</h1><p>${esc(summary.generatedAt)} | ${summary.ready?'PASS':'NOT READY'}</p><table><tr><th>Nhóm kiểm thử</th><th>Kết quả</th><th>Chi tiết</th></tr>${results.map(r=>`<tr><td>${esc(r.name)}</td><td class="${r.status}">${r.status}</td><td>${esc(r.detail)} ${r.log?`<a href="${esc(r.log)}">Chi tiết / ảnh</a>`:''}</td></tr>`).join('')}</table><p>Ảnh lỗi trình duyệt (nếu có): thư mục browser/.</p></html>`);}
function add(name,status,detail='',log=''){results.push({name,status,detail,log});console.log(`${status} | ${name} | ${detail}`);report();}
function run(id,name,cmd,args,timeout=180000){const r=spawnSync(cmd,args,{cwd:root,env,encoding:'utf8',timeout,maxBuffer:32*1024*1024,shell:process.platform==='win32'&&cmd===npm});const log=id+'.log';fs.writeFileSync(path.join(out,log),(r.stdout||'')+'\n'+(r.stderr||'')+'\n'+(r.error?.message||''));const status=r.status===0?'PASS':'FAIL';add(name,status,r.status===0?'exit 0':`exit ${r.status??'none'} ${r.error?.message||''}`,log);return status==='PASS';}
const node=process.execPath;
const rootDeps=fs.existsSync(path.join(root,'node_modules/postgres/package.json'))&&fs.existsSync(path.join(root,'node_modules/embedded-postgres/package.json'));
const frontendDeps=fs.existsSync(path.join(root,'04_FRONTEND_WEB/node_modules/vite/package.json'));
const browserDeps=fs.existsSync(path.join(root,'05_KIEM_THU/browser/node_modules/@playwright/test/package.json'));
// Optional: HRP_CHROME_PATH=<path to Chrome> when the Playwright browser download is blocked.
for(const [id,file] of [['schema','01_cau_truc_csdl.test.mjs'],['payroll','02_tinh_luong.test.mjs'],['regression','05_hoi_quy_tinh_luong.test.mjs'],['business-regression','08_hoi_quy_nghiep_vu.test.mjs'],['repair','10_sua_du_lieu_lich_su.test.mjs']])run(id,file,node,[path.join('05_KIEM_THU',file)]);
run("quality","Independent arithmetic",node,["--test","05_KIEM_THU/11_quality.test.mjs"]);
run("scale","200 employee calculation (function only; HTTP load: real-DB suite DB08)",node,["--test","05_KIEM_THU/12_payroll_scale.test.mjs"]);
run("mutation","Targeted mutation testing (111 mutants, disposable copy)",node,["05_KIEM_THU/mutation.mjs"],1800000);
run("payroll-period","Calculation rules",node,["--test","05_KIEM_THU/13_tinh_luong_ky_cong.test.mjs"]);
run("security","Security / RBAC negative tests",node,["--test","05_KIEM_THU/14_bao_mat_rbac.test.mjs"]);
run("insurance","Insurance per type, completeness, leavers, several runs, mid-period changes",node,["--test","05_KIEM_THU/16_bao_hiem_luong.test.mjs"]);
run("tax","PIT finalization, multi-source income, residency, legal basis",node,["--test","05_KIEM_THU/17_thue_tncn.test.mjs"]);
run("business","Draft/published runs, leaver back pay, locked backfill, holidays, shifts, production",node,["--test","05_KIEM_THU/18_nghiep_vu_mo_rong.test.mjs"]);
run("deep-security","Deep security: role x endpoint matrix, tokens, secrets, audit, limits",node,["--test","05_KIEM_THU/20_bao_mat_sau.test.mjs"]);
run("api","Broad API tests",node,["--test","05_KIEM_THU/21_api_mo_rong.test.mjs"]);
run("repair","Demo repair of every module on the mock",node,["--test","05_KIEM_THU/22_sua_lich_su_mock.test.mjs"]);
run("unit-branches","Unit branches: work time, wage, contract validation, PIT",node,["--test","05_KIEM_THU/23_nhanh_don_vi.test.mjs"]);
run("api-negative","Negative/boundary API paths",node,["--test","05_KIEM_THU/24_nhanh_api_am.test.mjs"]);
run("reconcile-unit","Reconciliation exceptions, insurance edge cases, payroll guards",node,["--test","05_KIEM_THU/25_nhanh_doi_soat.test.mjs"]);
run("shift-workflow","Shift change/registration/staffing/punch workflows",node,["--test","05_KIEM_THU/26_ca_kip_cham_cong.test.mjs"]);
run("payroll-workflow","Payroll run state machine, reopen rejected run for reconciliation, supplementary payroll removed, historical data readable, PIT working paper",node,["--test","05_KIEM_THU/27_quy_trinh_bang_luong.test.mjs"]);
run("contract-account","Contract renewal chain, accounts, leave approval conflicts",node,["--test","05_KIEM_THU/28_hop_dong_tai_khoan.test.mjs"]);
run("period-browse","Period confirm/lock preconditions, attendance filters, pay basis",node,["--test","05_KIEM_THU/30_ky_cong_cham_cong.test.mjs"]);
run("punch-clock","Punch engine with controlled clock: late, office OT, overnight production OT, simulated device/GPS",node,["--test","05_KIEM_THU/31_cham_cong_dong_ho_gia.test.mjs"]);
run("minwage-availability","Regional minimum wage, seasonal contracts, availability/absent window, holidays",node,["--test","05_KIEM_THU/32_hop_dong_vung_luong.test.mjs"]);
run("consecutive-reports","Prior provisional month waits for data, rejected run additions, reports, leave over holidays",node,["--test","05_KIEM_THU/33_bao_cao_phep_luong.test.mjs"]);
run("legal-review","Legal review 03/12/2026: OT/night exemption, 10% withholding, 15M authorisation, 14-day rule per type, 24/11, project start 01/07/2026",node,["--test","05_KIEM_THU/34_doi_chieu_phap_ly.test.mjs"]);
run("profile-fields","Employee profile field permissions verified on API JSON (head, foreman, HR, accountant, director, self, PIN payslip)",node,["--test","05_KIEM_THU/35_phan_quyen_ho_so.test.mjs"]);
run("ot-tax-review","OT/night tax exemption: payable vs exempt vs taxable vs pending review; 6h OT after 8h shift (900.000 d); accountant review API",node,["--test","05_KIEM_THU/36_ot_mien_thue.test.mjs"]);
run("ot-limits-review","OT month/year by calendar date of OT (26-25 periods, Dec/Jan), day limit by work regime (daily 50%, weekly/part-time 12h total, rest day/holiday 12h), warnings override verified flag, night review, reopen rejected run, dashboard data date",node,["--test","05_KIEM_THU/37_gioi_han_lam_them.test.mjs"]);
run("recalc-dashboard","Stale payroll lines after input changes (approved OT backfill) block submit/approval until recalculated; reopen lists lines to recalculate; one data-date cutoff for dashboard label, chart and stats",node,["--test","05_KIEM_THU/38_doi_soat_tinh_lai.test.mjs"]);
run("company-insurance-policy","Company-paid insurance (TNLD-BNN 0.5% -> 0.3%) and effective policy version compared; stale lines and unverified new version block submit/approval; policy reference shows day limits by work regime (no fixed 4h)",node,["--test","05_KIEM_THU/39_bao_hiem_dn_chinh_sach.test.mjs"]);
run("approval-contracts","Leave/OT approval chain (department head, foreman, Board), no self-approval, HR/Admin cannot approve, delegation, audit, sync to attendance/balance/schedule; contract alerts 30 days before/after expiry; notice period; accountant contract overview and standard days",node,["--test","05_KIEM_THU/40_duyet_don_hop_dong.test.mjs"]);
run("insurance-special-contracts","Foreign employee BHXH 12-month rule, hourly/daily insurance base, contract ending mid-period, standard-days warning",node,["--test","05_KIEM_THU/41_bao_hiem_hop_dong_dac_biet.test.mjs"]);
run("contract-shift-branches","Contracts (filters, consecutive fixed terms, expiry, notice), production order window, leave over punched days, delegation listing, work calendar, attendance review",node,["--test","05_KIEM_THU/42_nhanh_hop_dong_ca_phep.test.mjs"]);
run("payroll-run-filters","Payroll run detail filters (contract kind, work type, overtime, department), legacy lines classified from contract history, attendance view per employee",node,["--test","05_KIEM_THU/43_bang_luong_bo_loc.test.mjs"]);
run("leave-settlement-meal","Annual leave pro rata (Điều 113-114 BLLĐ, Điều 66 NĐ 145), leave balance recalculation, sole director leave recorded, meal allowance PIT exemption, termination settlement estimate",node,["--test","05_KIEM_THU/44_phep_nam_quyet_toan_thue_an_ca.test.mjs"]);
// Coverage: measured at the end with c8 over ALL suites incl. real PostgreSQL (see below).
if(rootDeps){run('offline','Mock API / RBAC',npm,['run','test:offline']);run('srs','SRS 55',npm,['run','test:srs']);}else add('Mock API / RBAC / SRS','BLOCKED','Run npm ci');
if(frontendDeps){run('build','Frontend build',npm,['run','build']);run('netlify-local','Netlify config + function bundles (local check, NOT a deployment)',node,['06_CONG_CU/kiem_tra_netlify.mjs']);}else add('Frontend build','BLOCKED','Run npm ci --prefix 04_FRONTEND_WEB');
if(rootDeps){if(!browserDeps)delete env.HRP_QA_BROWSER;run('realdb','Real PostgreSQL 17: schema / SRS / RBAC / security / history repair / guards / performance'+(browserDeps?' / Playwright':''),node,['05_KIEM_THU/07_csdl_postgresql_that.test.mjs'],3600000);
 const rdb=path.join(out,'real-db-results.json');if(fs.existsSync(rdb))for(const r of JSON.parse(fs.readFileSync(rdb,'utf8')).results)add('  ↳ '+r.id+' '+r.title,r.result,String(r.detail??'').slice(0,300),fs.existsSync(path.join(out,r.id+'.log'))?r.id+'.log':'');}else add('PostgreSQL / history / API / RBAC','BLOCKED','Missing postgres / embedded-postgres');
if(!rootDeps||!browserDeps||!frontendDeps)add('Playwright 15 accounts','BLOCKED','Install dependencies and Chromium; requires PostgreSQL and frontend build');
else if(!fs.existsSync(path.join(out,'browser/results.json')))add('Playwright 15 accounts','BLOCKED','No browser result generated');
else {const dv=path.join(out,'devices/results.json');if(fs.existsSync(dv)){const d=JSON.parse(fs.readFileSync(dv));add('Device matrix (emulated, Chromium): '+d.length+' sessions',d.length===35&&d.every(r=>r.status==='PASS')?'PASS':'FAIL',d.filter(r=>r.status!=='PASS').map(r=>r.device+' '+r.username+': '+r.detail).join(' | ').slice(0,400)||'5 devices x 7 accounts');}
 const rows=JSON.parse(fs.readFileSync(path.join(out,'browser/results.json')));if(rows.length!==15||new Set(rows.map(r=>r.username)).size!==15)add('Playwright account completeness','FAIL','Expected 15 distinct account results');for(const r of rows)add('UI '+r.username,r.status,r.detail,fs.existsSync(path.join(out,'browser',r.username+'.png'))?'browser/'+r.username+'.png':'');}
// Whole-project coverage with c8 (all suites above + real PostgreSQL in place). Target 95% per metric (not lowered).
if(rootDeps&&fs.existsSync(path.join(root,'node_modules/c8/package.json'))){
 const ok=run('coverage','Coverage run: all suites incl. real PostgreSQL, measured by c8 (03_BACKEND_API/**, nothing excluded)',npm,['run','test:coverage'],3600000);
 const f=path.join(out,'coverage','coverage-summary.json');
 if(fs.existsSync(f)){const t=JSON.parse(fs.readFileSync(f)).total;const m=['lines','branches','functions','statements'].map(k=>[k,t[k].pct]);
  add('Coverage target >= 95% per metric',m.every(([,v])=>v>=95)?'PASS':'FAIL',m.map(([k,v])=>`${k} ${v}%`).join(' / ')+' (target 95% each; coverage is not the only evidence)','coverage.log');}
 else if(ok)add('Coverage target >= 95% per metric','FAIL','No coverage summary produced');
}else add('Coverage','BLOCKED','Run npm ci (c8)');
for(const name of ['Live Supabase staging/copy','Netlify deployment and post-deploy smoke test','Load test on the deployed website - local measurements only: qa-results/performance.json','Physical phones/tablets and non-Chromium browsers - Chromium emulation only','Legal sign-off of tax/insurance/minimum-wage policies - reviewed by the customer 03/12/2026, awaiting in-app verification by the accountant'])add(name,'NOT_VERIFIED','Requires access/credentials or an authorised reviewer not available in this environment');
console.log('Report: '+path.join(out,'index.html'));process.exitCode=results.every(r=>r.status==='PASS')?0:1;
