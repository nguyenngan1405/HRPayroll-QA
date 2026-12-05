import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateEmployeePayroll} from '../03_BACKEND_API/lib/payroll.mjs';
import {startMockApi} from './lib/mock-api.mjs';

test('one payment after contract termination uses resident flat withholding',()=>{
 const employee={id:1,tax_residency:'resident',resigned_on:'2026-10-10'};
 const period={year:2026,month:10,start:'2026-09-26',end:'2026-10-25',payment_date:'2026-10-30'};
 const taxPolicy={brackets:[[null,5]],personal_deduction:15500000,flat_rate:10,flat_threshold:5000000};
 const adjustment={employee_id:1,kind:'bonus',amount:6000000};
 const longContract={id:1,employee_id:1,kind:'indefinite',start_date:'2025-01-01',status:'terminated',terminated_on:'2026-10-10'};
 for(const contracts of [[],[longContract]]){
  const row=calculateEmployeePayroll({employee,period,contracts,taxPolicy,standardDays:22,adjustments:[adjustment]});
  assert.equal(row.gross,6000000);
  assert.equal(row.tax,600000);
 }
 const stillEmployed=calculateEmployeePayroll({employee:{...employee,resigned_on:null},period,
  contracts:[{...longContract,status:'active',terminated_on:null}],taxPolicy,standardDays:22,adjustments:[adjustment]});
 assert.equal(stillEmployed.tax,0);
});

test('offline SQL projection validates requested and filtered columns',async t=>{
 const harness=await startMockApi();
 t.after(harness.cleanup);
 await assert.rejects(harness.db.select('payslips',{columns:['employee_id','published_at']}),/Unsupported filter column payslips.published_at/);
 await assert.rejects(harness.db.select('payslips',{range:{field:'work_date',from:'2026-01-01'}}),/Unsupported filter column payslips.work_date/);
 const rows=await harness.db.select('employees',{columns:['code']});
 assert.ok(rows.length>0);
 assert.deepEqual(Object.keys(rows[0]).sort(),['code','id']);
});
