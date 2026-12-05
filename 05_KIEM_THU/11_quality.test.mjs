import test from 'node:test';
import assert from 'node:assert/strict';
import {progressiveTax,calculateEmployeePayroll,selectEffectivePolicy} from '../03_BACKEND_API/lib/payroll.mjs';
const brackets=[[10000000,5],[30000000,10],[60000000,20],[100000000,30],[null,35]];
test('Independent arithmetic at tax boundaries',()=>{for(const [income,tax] of [[0,0],[10000000,500000],[30000000,2500000],[60000000,8500000],[100000000,20500000],[110000000,24000000]])assert.equal(progressiveTax(income,brackets),tax)});
test('Policy date boundary and no silent expiry fallback',()=>{const p=[{kind:'tax',version:1,effective_from:'2026-01-01',effective_to:'2026-06-30'},{kind:'tax',version:2,effective_from:'2026-07-01',effective_to:'2026-12-31'}];assert.equal(selectEffectivePolicy(p,'tax','2026-06-30').version,1);assert.equal(selectEffectivePolicy(p,'tax','2026-07-01').version,2);assert.equal(selectEffectivePolicy(p,'tax','2027-01-01'),undefined)});
const employee={id:1,base_salary:20800000,ot_regime:'daily'};const period={year:2026,month:10,start:'2026-09-26',end:'2026-10-25'};
const run=(overtime)=>calculateEmployeePayroll({employee,period,config:{standard_days:26},taxPolicy:{brackets},overtime});
test('Independent OT: hourly 100000, approved only',()=>{for(const [day_type,expected] of [['weekday',150000],['weekly_off',200000],['holiday',300000]])assert.equal(run([{status:'approved',minutes:60,day_type}]).ot_pay,expected);assert.equal(run([{status:'pending',minutes:60,day_type:'holiday'}]).ot_pay,0);assert.equal(run([{status:'approved',minutes:60,night_minutes:60,day_type:'weekday'}]).ot_pay,200000)});
test('Verified regular night wages: statutory 130% exempt, excess taxable',()=>{
 const r=calculateEmployeePayroll({employee,period,config:{standard_days:26,night_allowance_rate:40},taxPolicy:{brackets,ot_exemption_2026:true,full_night_exemption:true},attendance:[{work_day:1,check_in:'22:00',check_out:'06:00',regular_minutes:480,standard_minutes:480,night_minutes:480,tax_exemption_verified:true}]});
 assert.equal(r.work_pay,800000);assert.equal(r.allowance,320000);assert.equal(r.snapshot.ot_tax_exempt,1040000);
});
test('Flat withholding threshold uses taxable payment after verified exempt OT',()=>{
 // quyết định phải lưu danh sách cảnh báo đã xét (lấy từ lần tính chưa có quyết định).
 const reviewed=calculateEmployeePayroll({employee:{...employee,base_salary:100000},period,config:{standard_days:26},contracts:[{employee_id:1,kind:'probation',start_date:'2026-09-26',end_date:'2026-10-25',pay_unit:'hour',salary:100000}],taxPolicy:{brackets,flat_rate:10,flat_threshold:5000000,ot_exemption_2026:true},attendance:[{work_date:'2026-10-01',work_day:1,regular_minutes:480,standard_minutes:480}],overtime:[{work_date:'2026-10-01',status:'approved',minutes:1800,day_type:'weekday',tax_exemption_verified:true}]}).snapshot.tax_exemption.ot.lines[0].reasons;
 const r=calculateEmployeePayroll({employee:{...employee,base_salary:100000},period,config:{standard_days:26},contracts:[{employee_id:1,kind:'probation',start_date:'2026-09-26',end_date:'2026-10-25',pay_unit:'hour',salary:100000}],taxPolicy:{brackets,flat_rate:10,flat_threshold:5000000,ot_exemption_2026:true},attendance:[{work_date:'2026-10-01',work_day:1,regular_minutes:480,standard_minutes:480}],overtime:[{work_date:'2026-10-01',status:'approved',minutes:1800,day_type:'weekday',tax_exemption_verified:true,tax_exemption_review:{decision:'exempt',basis:'vượt giới hạn ngày đã được Kế toán rà soát',reasons:reviewed}}]});
 assert.equal(r.gross,5300000);assert.equal(r.tax,0);
});
