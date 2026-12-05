import assert from 'node:assert/strict';
import {progressiveTax,calculateEmployeePayroll,selectEffectivePolicy} from '../03_BACKEND_API/lib/payroll.mjs';
const brackets=[[5000000,5],[10000000,10],[18000000,15],[null,20]];
assert.equal(progressiveTax(0,brackets),0);
assert.equal(progressiveTax(5000000,brackets),250000);
assert.equal(progressiveTax(10000000,brackets),750000);
assert.equal(progressiveTax(12000000,brackets),1050000);
assert.equal(selectEffectivePolicy([{kind:'tax',effective_from:'2025-01-01',version:1},{kind:'tax',effective_from:'2026-01-01',version:2}], 'tax','2026-11-01').version,2);
const e={id:1,code:'NV001',full_name:'Demo',department:'Văn phòng',base_salary:26000000,insurance_salary:10000000,dependents:0};
const row=calculateEmployeePayroll({employee:e,period:{year:2026,month:11,end:'2026-11-25'},
  attendance:Array.from({length:26},()=>({work_day:1,late_level:0})),
  overtime:[{status:'approved',minutes:60,multiplier:1.5}],adjustments:[{employee_id:1,year:2026,month:11,kind:'bonus',amount:1000000}],contracts:[],
  config:{standard_days:26,night_allowance_rate:30,late_fine_amount:30000},
  insurancePolicy:{emp_bhxh:8,emp_bhyt:1.5,emp_bhtn:1,salary_cap:10000000,salary_cap_bhtn:10000000},
  taxPolicy:{personal_deduction:11000000,dependent_deduction:4400000,brackets}});
assert.equal(row.work_pay,26000000);
assert.equal(row.ot_pay,187500);
assert.equal(row.bonus,1000000);
assert.equal(row.bhxh,800000);assert.equal(row.bhyt,150000);assert.equal(row.bhtn,100000);
assert.ok(row.tax>0);assert.ok(row.net>0);assert.ok(row.snapshot.demo_estimate);
assert.ok(row.gross-row.total_deduction===row.net);
console.log('PASS payroll tests (config, progressive tax, OT, deductions; DEMO math)');
