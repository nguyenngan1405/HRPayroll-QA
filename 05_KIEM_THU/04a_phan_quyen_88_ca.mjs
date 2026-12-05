// Additional API regression checks, executed against the same isolated mock DB.
import assert from 'node:assert/strict';
export async function runRegression({call,login,admin,hr,staff,acc,ceo}) {
 const roles={admin:'admin',director:'ceo1',hr:'hr1',accountant:'acc1',dept_head:'head1',foreman:'fm1',office_staff:'nv010',worker:'sx010'};
 const allowed={
 '/accounts':['admin'], '/employees':['director','hr','accountant','dept_head','foreman'],
 '/contracts':['director','hr'], '/payroll/runs':['director','accountant'], '/policies':['director','hr','accountant'],
 '/attendance':['director','hr','accountant','dept_head','foreman','office_staff','worker'],
 '/shifts':['director','hr','accountant','dept_head','foreman','office_staff','worker'],
 '/reports/overview':['director','hr','accountant','dept_head','foreman'],
 '/payroll/pin/status':['director','hr','accountant','dept_head','foreman','office_staff','worker']};
 const failures=[];let passed=0;
 function check(name,actual,expected){const ok=actual===expected; console.log(`${ok?'PASS':'FAIL'} | ${name} | actual=${actual} expected=${expected}`);if(ok)passed++;else failures.push(name);}
 for(const [role,username] of Object.entries(roles)){
  const token=await login(username); const me=await call('/auth/me',{token});check(`${role} login role`,me.role,role);
  for(const [endpoint,access] of Object.entries(allowed))check(`${role} GET ${endpoint}`,(await call(endpoint,{token})).statusCode,access.includes(role)?200:403);
 }
 check('PIN incorrect',(await call('/payroll/my-payslips',{token:staff,pin:'654321'})).statusCode,403);
 check('Staff cannot create payroll',(await call('/payroll/runs',{method:'POST',token:staff,body:{year:2026,month:11}})).statusCode,403);
 const run=(await call('/payroll/runs',{token:acc}))[0];
 check('Accountant cannot approve payroll',(await call(`/payroll/runs/${run.id}/decision`,{method:'POST',token:acc,body:{approve:true}})).statusCode,403);
 const body={employee_code:'NV020',salary:10000000,pay_unit:'month',kind:'fixed_term',start_date:'2026-12-01',end_date:'2027-11-30'};
 for(const [name,patch] of [
 ['Fixed term over 36 months blocked',{end_date:'2030-12-01'}],
 ['Fixed term missing end date blocked',{end_date:null}],
 ['Invalid contract kind blocked',{kind:'invalid'}],
 ['Invalid calendar date blocked',{start_date:'2026-02-30'}],
 ])check(name,(await call('/contracts',{method:'POST',token:hr,body:{...body,...patch}})).statusCode,422);
 check('Case-insensitive username duplicate blocked',(await call('/accounts',{method:'POST',token:admin,body:{username:' ADMIN ',password:'Test@123456789',role:'admin',full_name:'QA'}})).statusCode,409);
 console.log(`REGRESSION 88: ${passed} PASS / ${failures.length} FAIL`);
 assert.equal(failures.length,0,failures.join('; '));
 // Positive and additional negative controls outside the comparable 88.
 const post=patch=>call('/contracts',{method:'POST',token:hr,body:{...body,...patch}});
 assert.equal((await post({})).statusCode,200,'Valid fixed term contract');
 assert.equal((await post({})).statusCode,409,'Overlapping contract');
 assert.equal((await post({employee_code:'NV021',kind:'indefinite',end_date:null})).statusCode,200,'Valid indefinite contract');
 assert.equal((await post({employee_code:'NV022',salary:'NaN'})).statusCode,422,'Invalid salary');
 assert.equal((await post({employee_code:'NV022',pay_unit:'week'})).statusCode,422,'Invalid pay unit');
 assert.equal((await post({employee_code:'NV022',kind:'probation',probation_grade:'degree',end_date:'2026-12-20',salary:8400000,official_salary:10000000})).statusCode,422,'Below 85%');
 console.log('PASS six additional contract controls');
}
