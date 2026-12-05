// Offline smoke tests of API behavior with mock database. Does not test real Netlify or Postgres.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {runRegression} from './04a_phan_quyen_88_ca.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=fs.mkdtempSync(path.join(process.env.HRP_REAL_DB?root:os.tmpdir(),'.hrp-qa-'));
// HRP_REAL_DB=1: keep the real PostgreSQL adapter (05_KIEM_THU/07_csdl_postgresql_that.test.mjs starts a disposable database).
// offline mode runs the REAL backend files in place (coverage is attributed to them); only lib/db.mjs is
// swapped for the in-memory mock by a resolve hook. `dir` stays a separate empty temp folder for cleanup.
// HRP_IN_PLACE=1 also runs the real-PostgreSQL mode in place (used by the coverage runner).
const inPlace=!process.env.HRP_REAL_DB||process.env.HRP_IN_PLACE==='1',codeDir=inPlace?path.join(root,'03_BACKEND_API'):dir;
if(!process.env.HRP_REAL_DB){const {hookDb}=await import('./lib/mock-api.mjs');hookDb();}else if(!inPlace)fs.cpSync(path.join(root,'03_BACKEND_API'),dir,{recursive:true});
// In-memory mock database: 05_KIEM_THU/lib/mock-api.mjs (MOCK_DB).
const {default:api}=await import(pathToFileURL(path.join(codeDir,'api.mjs')));
process.env.HRPAYROLL_JWT_SECRET='test-only-extremely-long-secret-of-32-characters';
process.env.HRPAYROLL_ENVIRONMENT='demo'; // disposable mock database only
process.env.HRPAYROLL_SETUP_KEY='test-only-setup-long-enough-secret-of-32-characters';
const call=async (url,{method='GET',body,token,setup,pin}={})=>{
  const headers={};if(token)headers.authorization='Bearer '+token;if(setup)headers['x-setup-key']=setup;if(pin)headers['x-payslip-pin']=pin;
  const request=new Request('https://test.netlify.app/api'+url,{method,headers,body:body==null?undefined:JSON.stringify(body)});
  const response=await api(request);let result;try{result=await response.json()}catch{result={}};return Array.isArray(result)?Object.assign(result,{statusCode:response.status}):{...result,statusCode:response.status};
};
assert.equal((await call('/health')).statusCode,200);
assert.equal((await call('/auth/me')).statusCode,401);
assert.equal((await call('/setup/bootstrap',{method:'POST',body:{},setup:'bad'})).statusCode,403);
const boot=await call('/setup/bootstrap',{method:'POST',body:{history:false},setup:process.env.HRPAYROLL_SETUP_KEY});
assert.equal(boot.statusCode,200);assert.equal(boot.employees,200);assert.equal(boot.accounts,15);
assert.equal((await call('/setup/bootstrap',{method:'POST',body:{},setup:process.env.HRPAYROLL_SETUP_KEY})).statusCode,409); // existing DB is protected
const login=async(username)=>{const result=await call('/auth/login',{method:'POST',body:{username,password:'Demo@12345678'}});assert.equal(result.statusCode,200,username);return result.access_token;};
const admin=await login('admin'),hr=await login('hr1'),staff=await login('nv010'),acc=await login('acc1'),ceo=await login('ceo1');
assert.equal((await call('/accounts',{token:admin})).statusCode,200);
assert.equal((await call('/employees',{token:admin})).statusCode,403);
assert.equal((await call('/payroll/runs',{token:admin})).statusCode,403);
assert.equal((await call('/attendance',{token:admin})).statusCode,403);
assert.equal((await call('/accounts',{token:hr})).statusCode,403);
assert.equal((await call('/employees',{token:staff})).statusCode,403);
const myProfile=await call('/auth/me',{token:staff});
assert.equal(myProfile.statusCode,200);
assert.ok(myProfile.employee_code, 'Profile must use employee code');
assert.equal((await call('/employees/'+myProfile.employee_id,{token:staff})).statusCode,200);
assert.equal((await call('/employees/'+myProfile.employee_id+'/payroll-history',{token:staff})).statusCode,403); // no PIN bypass
assert.equal((await call('/employees/'+(Number(myProfile.employee_id)+1),{token:staff})).statusCode,404);
assert.equal((await call('/reports/personal-attendance',{token:staff})).statusCode,200);
// A monthly attendance view must return rows across multiple days, and enforce employee scope.
const hrMonths=await call('/attendance/months',{token:hr});
assert.equal(hrMonths.statusCode,200);
assert.ok(hrMonths.some(m=>m.records >= 200));
const monthly=hrMonths.find(m=>m.records >= 200);
const monthlySum=await call(`/attendance/summary?month=${monthly.month}`,{token:hr});
assert.equal(monthlySum.records,monthly.records);
const monthlyList=await call(`/attendance?month=${monthly.month}&page_size=25`,{token:hr});
assert.equal(monthlyList.statusCode,200);
assert.equal(monthlyList.total,monthly.records);
assert.ok(monthlyList.items.length >= 1 && monthlyList.items[0].work_date.startsWith(monthly.month));
assert.equal((await call('/attendance?month=2026-99',{token:hr})).statusCode,422);
const staffMonths=await call('/attendance/months',{token:staff});
assert.equal(staffMonths.statusCode,200);
const staffMonthly=await call(`/attendance?month=${monthly.month}`,{token:staff});
assert.ok(staffMonthly.items.every(x=>x.code==='NV010'));
assert.equal((await call('/payroll/pin/status',{token:staff})).has_pin,false);
assert.equal((await call('/payroll/pin/status',{token:admin})).statusCode,403);
assert.equal((await call('/reports/personal-attendance',{token:hr})).statusCode,403);
assert.equal((await call('/reports/departments',{token:staff})).statusCode,403);
assert.equal((await call('/employees',{token:hr})).total,200);
assert.equal((await call('/payroll/runs',{token:acc})).statusCode,200);
assert.equal((await call('/payroll/runs',{token:ceo})).statusCode,200);
assert.equal((await call('/payroll/runs',{token:staff})).statusCode,403);
assert.equal((await call('/payroll/runs',{token:acc,method:'POST',body:{year:2026,month:11}})).statusCode,409);
assert.equal((await call('/shifts',{token:staff})).statusCode,200);
assert.equal((await call('/reports/overview',{token:staff})).statusCode,403);
assert.equal((await call('/reports/overview',{token:hr})).statusCode,200);
assert.equal((await call('/shifts/schedule?days=7',{token:staff})).statusCode,200);
assert.equal((await call('/shifts/holidays',{token:staff})).statusCode,200);
assert.equal((await call('/shifts/change-requests',{token:staff})).statusCode,200);
// End-to-end DEMO business lifecycle (with in-memory database). This is not a production integration test.
const prev = (await call('/attendance/periods',{token:hr})).sort((a,b)=>a.start.localeCompare(b.start))[0];
assert.ok(prev, 'previous period seeded');
for(const manager of ['head1','head2','head3','head4','fm1','fm2']) {
  const t=await login(manager);
  assert.equal((await call(`/attendance/periods/${prev.id}/confirm`,{method:'POST',body:{},token:t})).statusCode,200,manager);
}
assert.equal((await call(`/attendance/periods/${prev.id}/lock`,{method:'POST',body:{},token:hr})).statusCode,200);
const run = await call('/payroll/runs',{method:'POST',body:{year:prev.year,month:prev.month},token:acc});
assert.equal(run.statusCode,200);assert.equal(run.employees,200);
const runs=await call('/payroll/runs',{token:acc});assert.equal(runs.length,1);
const id=runs[0].id;
// Demo policy validation is explicit: intentionally blocks approval until checked.
assert.equal((await call(`/payroll/runs/${id}/submit`,{method:'POST',body:{},token:acc})).statusCode,409);
const policies=await call('/policies',{token:acc});
// verification needs a recorded legal basis, evidence and explicit confirmation (test fixture values).
assert.equal((await call(`/policies/${policies.tax[0].kind}/${policies.tax[0].id}/verify`,{method:'POST',body:{},token:acc})).statusCode,422);
for(const p of [...policies.tax,...policies.insurance])
  assert.equal((await call(`/policies/${p.kind}/${p.id}/verify`,{method:'POST',body:{legal_basis:'TEST FIXTURE - không phải xác minh pháp lý',evidence_ref:'TEST-ONLY',confirm:true},token:acc})).statusCode,200);
assert.equal((await call(`/policies/${policies.tax[0].kind}/${policies.tax[0].id}/verify`,{method:'POST',body:{legal_basis:'x',evidence_ref:'y',confirm:true},token:acc})).statusCode,409);
const submitted=await call(`/payroll/runs/${id}/submit`,{method:'POST',body:{},token:acc});
assert.equal(submitted.statusCode,200,submitted.detail);
assert.equal((await call(`/payroll/runs/${id}/decision`,{method:'POST',body:{approve:true},token:ceo})).statusCode,200);
assert.equal((await call(`/payroll/runs/${id}/publish`,{method:'POST',body:{},token:acc})).statusCode,200);
// Acceptance assertion: a populated, approved run must publish without a second action.
assert.equal((await call('/payroll/runs',{token:acc})).find(r=>r.id===id).status,'published');
console.log('PASS director approval auto-publishes a populated payroll run');
assert.equal((await call(`/payroll/runs/${id}/publish`,{method:'POST',body:{},token:acc})).statusCode,200);
assert.equal((await call(`/payroll/runs/${id}/publish`,{method:'POST',body:{},token:acc})).already_published,true);
console.log('PASS legacy publication is idempotent');
assert.equal((await call('/payroll/my-payslips',{token:staff})).statusCode,428);
assert.equal((await call('/payroll/pin',{method:'POST',token:staff,body:{pin:'123456',password:'Demo@12345678'}})).statusCode,200);
assert.equal((await call('/payroll/pin/status',{token:staff})).has_pin,true);
const salary=await call('/payroll/my-payslips',{token:staff});
assert.equal(salary.statusCode,403); // PIN required in request header
const mySlips=await call('/payroll/my-payslips',{token:staff,pin:'123456'});
assert.equal(mySlips.statusCode,200);
assert.equal(mySlips.length,1);
assert.equal(mySlips[0].employee_id,myProfile.employee_id);
const history=await call('/employees/'+myProfile.employee_id+'/payroll-history',{token:acc});
assert.equal(history.statusCode,200);
assert.ok(Array.isArray(history.entries));
assert.equal(history.entries.length,1);
console.log('PASS (mock DB): health, seed, RBAC, HR lock, accountant payroll, director approval, e-payslip, PIN (mock DB)');

try { await runRegression({call,login,admin,hr,staff,acc,ceo}); } finally { fs.rmSync(dir,{recursive:true,force:true}); }
