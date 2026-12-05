// Insurance/payroll cases found in the full QA pass. Expected amounts are computed by hand in this file.
//  1. Foreign employee: compulsory BHXH only with a contract of at least 12 months (khoản 2 Điều 2 Luật BHXH 2024),
//     excluded for intra-company transferees / retirement age; never BHTN; BHYT with a contract from 1 month.
//  2. Hourly/daily contract without a monthly insurance salary: monthly equivalent rate × hours/day × standard days, flagged.
//  3. Production worker whose contract ended mid-period (no roster afterwards): not paid a whole month for a few days,
//     and the following calendar month is not charged for insurance.
//  4. Paid days equal to the standard days must not raise the "exceeds standard days" warning (floating point).
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePeriodPayroll } from '../03_BACKEND_API/lib/calculations/period-payroll.mjs';
import { calculateEmployeePayroll } from '../03_BACKEND_API/lib/payroll.mjs';
import { insuranceMonthStatus } from '../03_BACKEND_API/lib/calculations/insurance-month.mjs';
import { eachDate } from '../03_BACKEND_API/lib/calculations/work-calendar.mjs';
import { periodBounds } from '../03_BACKEND_API/lib/auth.mjs';

const dow = d => new Date(d + 'T00:00:00Z').getUTCDay();
const weekdays = (s, e) => eachDate(s, e).filter(d => ![0, 6].includes(dow(d)));
const worked = (id, days) => days.map(d => ({ employee_id: id, work_date: d, work_day: 1, regular_minutes: 480, standard_minutes: 480, status: 'present', check_in: '08:00', check_out: '17:00' }));
const ins = { kind: 'insurance', effective_from: '2026-01-01', emp_bhxh: 8, emp_bhyt: 1.5, emp_bhtn: 1, co_bhxh: 17, co_bhyt: 3, co_bhtn: 1, co_tnld: .5, reference_salary: 2530000, salary_cap: 50600000 };
const pol = [{ kind: 'config', effective_from: '2026-01-01' }, { kind: 'tax', effective_from: '2026-01-01', brackets: [[null, 0]] }, ins];
const nov = { year: 2026, month: 11, ...periodBounds(2026, 11) };
const office = (extra = {}) => ({ id: 1, code: 'NV001', block: 'office', status: 'active', hired_on: '2020-01-01', ...extra });
const contract = (extra = {}) => ({ id: 11, employee_id: 1, kind: 'fixed_term', start_date: '2026-06-01', end_date: '2027-05-31', status: 'active', pay_unit: 'month', salary: 20000000, minimum_wage_region: 1, ...extra });
const NOVDAYS = weekdays(nov.start, nov.end);
const run = (e, c, att = worked(1, NOVDAYS)) => calculatePeriodPayroll({ employees: [e], attendance: att, overtime: [], adjustments: [], contracts: [c], policies: pol, period: nov, lockedThrough: '2026-12-25' })[0];

test('foreign employee: BHXH and BHYT need an eligible contract of at least 12 months; no BHTN', () => {
  const twelve = run(office({ nationality: 'foreign' }), contract()); // 01/06/2026–31/05/2027 = 12 months
  assert.deepEqual([twelve.bhxh, twelve.bhyt, twelve.bhtn], [1600000, 300000, 0]);
  const eleven = run(office({ nationality: 'foreign' }), contract({ end_date: '2027-04-30' }));
  assert.deepEqual([eleven.bhxh, eleven.bhyt, eleven.bhtn], [0, 0, 0]);
  assert.equal(eleven.snapshot.insurance_types.bhxh.reason, 'foreign_not_eligible');
  assert.ok(eleven.snapshot.warnings.some(w => w.includes('dưới 12 tháng')));
  assert.equal(eleven.snapshot.company_insurance.bhxh + eleven.snapshot.company_insurance.tnld, 0, 'company BHXH and TNLĐ follow BHXH');
  const transfer = run(office({ nationality: 'foreign', intra_company_transferee: true }), contract({ end_date: null, kind: 'indefinite' }));
  assert.equal(transfer.bhxh, 0); assert.ok(transfer.snapshot.warnings.some(w => w.includes('di chuyển nội bộ')));
  const retired = run(office({ nationality: 'foreign', retirement_age_reached: true }), contract({ end_date: null, kind: 'indefinite' }));
  assert.equal(retired.bhxh, 0);
  const vn = run(office(), contract({ end_date: '2027-04-30' }));
  assert.deepEqual([vn.bhxh, vn.bhyt, vn.bhtn], [1600000, 300000, 200000], 'Vietnamese: 1-month rule');
  const noContract = calculateEmployeePayroll({ employee: { id: 1, code: 'X', nationality: 'foreign' }, period: nov, config: { standard_days: 20 }, taxPolicy: { brackets: [[null, 0]] }, insurancePolicy: ins, contracts: [], attendance: worked(1, NOVDAYS.slice(0, 20)), overtime: [] });
  assert.ok(noContract.bhxh >= 0);
});

test('hourly contract without a monthly insurance salary: monthly equivalent rate × hours × standard days, flagged', () => {
  const hourly = contract({ kind: 'indefinite', end_date: null, pay_unit: 'hour', salary: 30000, daily_schedule_hours: 4, work_type: 'part_time', work_days: [1,2,3,4,5] });
  const r = run(office({ work_type: 'part_time' }), hourly);
  const std = NOVDAYS.length; // 23 weekdays 26/10–25/11/2026
  assert.equal(std, 23);
  const base = 30000 * 4 * std; // 2.760.000 ≥ reference 2.530.000 -> compulsory
  assert.equal(r.snapshot.insurance_types.bhxh.base, base);
  assert.equal(r.bhxh, Math.round(base * 0.08));
  assert.ok(r.snapshot.warnings.some(w => w.includes('chưa ghi tiền lương tháng đóng bảo hiểm')));
  const recorded = run(office({ work_type: 'part_time' }), { ...hourly, insurance_salary: 3000000 });
  assert.equal(recorded.snapshot.insurance_types.bhxh.base, 3000000);
  assert.ok(!recorded.snapshot.warnings.some(w => w.includes('chưa ghi tiền lương tháng đóng bảo hiểm')));
  const below = run(office({ work_type: 'part_time' }), { ...hourly, daily_schedule_hours: 3 }); // 30.000×3×23 = 2.070.000 < 2.530.000
  assert.equal(below.bhxh, 0, 'part-time below the lowest insurance salary is not compulsory');
  const daily = run(office(), contract({ kind: 'indefinite', end_date: null, pay_unit: 'day', salary: 400000, normal_hours: 8 }));
  assert.equal(daily.snapshot.insurance_types.bhxh.base, 400000 * 23);
});

test('production worker whose contract ended in the period is paid for the days worked, not a whole month', () => {
  const p = { year: 2026, month: 11, ...periodBounds(2026, 11) }; // 26/10 – 25/11
  const worker = { id: 2, code: 'SX131', block: 'production', status: 'active', hired_on: '2026-09-01' };
  const c = { id: 21, employee_id: 2, kind: 'fixed_term', start_date: '2026-09-01', end_date: '2026-10-31', status: 'active', pay_unit: 'month', salary: 9500000, minimum_wage_region: 1 };
  const roster = eachDate('2026-10-26', '2026-10-31').map(d => ({ employee_id: 2, work_date: d, shift_id: 1 }));
  const att = worked(2, eachDate('2026-10-26', '2026-10-31'));
  const [r] = calculatePeriodPayroll({ employees: [worker], attendance: att, overtime: [], adjustments: [], contracts: [c], policies: pol, period: p, assignments: roster, lockedThrough: '2026-11-25' });
  // window 26/10–31/10 (6 days) has 6 rostered days -> extrapolated 6×31/6 = 31, capped at Mon–Sat days of the period (27)
  const monSat = eachDate(p.start, p.end).filter(d => dow(d) !== 0).length;
  assert.equal(monSat, 27);
  assert.equal(r.snapshot.standard_days, 27);
  assert.equal(r.work_pay, Math.round(9500000 * 6 / 27));
  assert.ok(r.work_pay < 9500000 / 2, 'never a whole month for 6 days');
  // insurance month November: no contract on any day -> not charged
  assert.deepEqual([r.bhxh, r.bhyt, r.bhtn], [0, 0, 0]);
  assert.ok(r.snapshot.warnings.some(w => w.includes('đã hết hạn ngày 2026-10-31')));
  const s = insuranceMonthStatus({ employee: worker, contracts: [c], year: 2026, month: 11, attendance: [], assignments: [], lockedThrough: '2026-11-30' });
  assert.equal(s.insured, false); assert.equal(s.reasons.no_contract, 25);
  // with a roster in the month the existing rule is unchanged
  const s2 = insuranceMonthStatus({ employee: worker, contracts: [{ ...c, end_date: null, kind: 'indefinite' }], year: 2026, month: 11, attendance: worked(2, ['2026-11-02']), assignments: [{ employee_id: 2, work_date: '2026-11-02' }], lockedThrough: '2026-11-30' });
  assert.equal(s2.insured, true);
});

test('paid days equal to standard days: no "exceeds" warning and the full base salary', () => {
  const p = { year: 2026, month: 7, start: '2026-07-01', end: '2026-07-25' };
  const days = weekdays(p.start, p.end); assert.equal(days.length, 18);
  const [r] = calculatePeriodPayroll({ employees: [office()], attendance: worked(1, days), overtime: [], adjustments: [], contracts: [contract({ salary: 35000000, kind: 'indefinite', end_date: null, start_date: '2020-01-01' })], policies: pol, period: p, lockedThrough: '2026-07-25' });
  assert.equal(r.work_pay, 35000000);
  assert.ok(!r.snapshot.warnings.some(w => w.includes('vượt công chuẩn')), r.snapshot.warnings.join(' | '));
  const extra = [...worked(1, days), ...worked(1, ['2026-07-04'])]; // a Saturday worked as a regular day
  const [x] = calculatePeriodPayroll({ employees: [office()], attendance: extra, overtime: [], adjustments: [], contracts: [contract({ salary: 35000000, kind: 'indefinite', end_date: null, start_date: '2020-01-01' })], policies: pol, period: p, lockedThrough: '2026-07-25' });
  assert.equal(x.work_pay, 35000000, 'capped');
  assert.ok(x.snapshot.warnings.some(w => w.includes('vượt công chuẩn')));
});
