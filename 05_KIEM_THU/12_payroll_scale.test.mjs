import test from 'node:test';import assert from 'node:assert/strict';import {performance} from 'node:perf_hooks';import {calculatePeriodPayroll} from '../03_BACKEND_API/lib/calculations/period-payroll.mjs';
test('200 employees / 5200 attendance records, independent arithmetic',()=>{
 const employees=Array.from({length:200},(_,i)=>({id:i+1,status:'active',base_salary:20800000}));
 const attendance=employees.flatMap(e=>Array.from({length:26},(_,i)=>({employee_id:e.id,work_date:`2026-01-${String(i+1).padStart(2,'0')}`,work_day:1,regular_minutes:480,standard_minutes:480})));
 const policies=[{kind:'config',standard_days:26},{kind:'tax',brackets:[[null,5]],personal_deduction:15500000},{kind:'insurance',emp_bhxh:8,emp_bhyt:1.5,emp_bhtn:1}];
 const start=performance.now();const rows=calculatePeriodPayroll({employees,attendance,overtime:[],adjustments:[],contracts:[],policies,period:{year:2026,month:1,start:'2026-01-01',end:'2026-01-26'}});console.log('Calculation ms:',performance.now()-start);
 assert.equal(rows.length,200);for(const r of rows){assert.equal(r.gross,20800000);assert.equal(r.net,r.gross-r.total_deduction);assert.equal(r.errors.length,0);}
});
