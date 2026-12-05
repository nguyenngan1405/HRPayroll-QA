import assert from 'node:assert/strict';
import {calculateEmployeePayroll as calc} from '../03_BACKEND_API/lib/payroll.mjs';
const base={employee:{id:1,base_salary:26000000,insurance_salary:26000000,ot_regime:'daily'},period:{year:2026,month:10,start:'2026-09-26',end:'2026-10-25'},attendance:[{work_day:1,late_level:1}],config:{late_fine_enabled:true,standard_days:26},taxPolicy:{brackets:[[null,5]],flat_rate:10,flat_threshold:2000000,ot_exemption_2026:true}};
assert.equal(calc(base).other_deduction,0);
// no silent 26-day default any more.
assert.throws(()=>calc({...base,config:{}}),{status:422});
for(const [day_type,m] of [['weekday',1.5],['weekly_off',2],['holiday',3]]){
 const r=calc({...base,overtime:[{status:'approved',minutes:60,day_type,tax_exemption_verified:true}]});assert.equal(r.snapshot.ot_tax_exempt,Math.round(125000*m));
}
// OT đã duyệt được miễn
// TOÀN BỘ tiền lương làm thêm trong phạm vi mức luật lao động (150/200/300%), không chỉ phần chênh lệch; mặc định áp dụng
// cho OT đã duyệt trong hệ thống, chỉ loại khi kế toán đánh dấu không đủ điều kiện (tax_exemption_verified=false).
assert.equal(calc({...base,overtime:[{status:'approved',minutes:60,approved_by:9}]}).snapshot.ot_tax_exempt,187500);
// không có căn cứ phê duyệt (người duyệt/số văn bản) -> vẫn trả đủ, phần miễn thuế chờ rà soát.
{const r=calc({...base,overtime:[{status:'approved',minutes:60}]});assert.equal(r.ot_pay,187500);assert.equal(r.snapshot.ot_tax_exempt,0);assert.equal(r.snapshot.tax_exemption.ot.pending_review,187500);}
assert.equal(calc({...base,overtime:[{status:'approved',minutes:60,approved_by:9,tax_exemption_verified:false}]}).snapshot.ot_tax_exempt,0);
assert.equal(calc({...base,contracts:[{employee_id:1,kind:'probation',start_date:'2026-10-01',end_date:'2026-10-25',salary:26000000}],attendance:[{work_day:3}]}).tax,300000);
console.log('PASS 6 business regression checks');

import { selectEffectivePolicy } from '../03_BACKEND_API/lib/payroll.mjs';
import { payrollPolicies2026 } from '../03_BACKEND_API/lib/calculations/policies-2026.mjs';
import { measureWork } from '../03_BACKEND_API/lib/calculations/work-time.mjs';
const june = '2026-06-30', july = '2026-07-01';
const policy = (kind,date) => selectEffectivePolicy(payrollPolicies2026,kind,date);
const hourly = {employee_id:1,kind:'fixed_term',start_date:'2026-09-01',end_date:'2026-10-31',
  pay_unit:'hour',salary:100000,insurance_salary:5000000};
const payment = { ...base, contracts:[hourly],attendance:[{regular_minutes:1800,work_day:1}] };
assert.equal(calc({...payment,taxPolicy:policy('tax',june)}).tax,300000);
assert.equal(calc({...payment,taxPolicy:policy('tax',july)}).tax,0);
assert.equal(calc({...payment,employee:{...payment.employee,tax_residency:'nonresident'},taxPolicy:policy('tax',july)}).tax,600000);
const permanent={...hourly,kind:'indefinite',end_date:null,pay_unit:'month',salary:120000000,insurance_salary:120000000,minimum_wage_region:4};
const insured = date=>calc({...payment,contracts:[permanent],taxPolicy:policy('tax',date),insurancePolicy:policy('insurance',date)});
assert.equal(insured(june).bhxh,3744000);
assert.equal(insured(july).bhxh,4048000);
assert.equal(insured(july).bhtn,740000);
assert.deepEqual(insured(july).snapshot.company_insurance,{bhxh:8602000,bhyt:1518000,bhtn:740000,tnld:253000,total:11113000});
const partTime={...hourly,work_type:'part_time',insurance_salary:2400000};
assert.equal(calc({...payment,contracts:[partTime],insurancePolicy:policy('insurance',june)}).bhxh,192000);
assert.equal(calc({...payment,contracts:[partTime],insurancePolicy:policy('insurance',july)}).bhxh,0);
assert.equal(calc({...payment,contracts:[{...hourly,end_date:'2026-09-29'}]}).bhxh,0);
assert.equal(calc({...payment,employee:{...payment.employee,unpaid_workdays_by_month:{'2026-10':14}},insurancePolicy:policy('insurance',july)}).bhxh,0);
const night=calc({...base,overtime:[{status:'approved',minutes:60,night_minutes:60,day_type:'holiday',multiplier:4,tax_exemption_verified:true}]});
assert.equal(night.ot_pay,637500);
assert.equal(night.snapshot.ot_tax_exempt,487500);
const shift={start:'08:00',end:'17:30',block:'office',break_minutes:90};
const late=measureWork(shift,'08:45','17:30',2);
assert.equal(late.deduction_day,0);
assert.equal(calc({...base,attendance:[late]}).work_pay,906250);
// latest policy is open-ended (no automatic 31/12 expiry) and stays unverified until verified.
assert.equal(policy('insurance','2027-01-01').version,2);assert.equal(policy('insurance','2027-01-01').is_verified,false);assert.equal(policy('tax','2027-01-01').review_due,'2026-12-31');
console.log('PASS 15 checks for policy dates, contract duration, contributions, night OT and worked minutes');
