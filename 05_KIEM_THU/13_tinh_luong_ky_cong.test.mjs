//  unit tests: calendar standard days, employee groups, OT/night, income classification, insurance month,
// contracts, policies and period opening. Expected values are computed independently in the test (no engine reuse).
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateEmployeePayroll, selectEffectivePolicy, OT_LIMITS } from '../03_BACKEND_API/lib/payroll.mjs';
import { calculatePeriodPayroll } from '../03_BACKEND_API/lib/calculations/period-payroll.mjs';
import { standardDaysFor, scheduledDates, eachDate } from '../03_BACKEND_API/lib/calculations/work-calendar.mjs';
import { insuranceMonthStatus, reconcileMonth } from '../03_BACKEND_API/lib/calculations/insurance-month.mjs';
import { validateContract, consecutiveFixedTerms } from '../03_BACKEND_API/lib/validation/contract.mjs';
import { payrollPolicies2026 } from '../03_BACKEND_API/lib/calculations/policies-2026.mjs';
import { periodKeyOf, periodsBetween, annualLeaveEntitlement } from '../03_BACKEND_API/lib/periods.mjs';
import { periodBounds } from '../03_BACKEND_API/lib/auth.mjs';

const zeroTax = { brackets: [[null, 0]], personal_deduction: 0, dependent_deduction: 0 };
const zeroIns = { emp_bhxh: 0, emp_bhyt: 0, emp_bhtn: 0 };
const nov = { year: 2026, month: 11, ...periodBounds(2026, 11) }; // 2026-10-26 .. 2026-11-25 (23 weekdays)
const per = { year: 2026, month: 12, ...periodBounds(2026, 12) }; // 2026-11-26 .. 2026-12-25 (22 weekdays)
const weekdays = (s, e) => eachDate(s, e).filter(d => ![0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay()));
const fullDay = d => ({ work_date: d, work_day: 1, regular_minutes: 480, standard_minutes: 480, status: 'present' });
const office = { id: 1, code: 'NV001', block: 'office', status: 'active', base_salary: 12000000, hired_on: '2020-01-01' };
const monthly = (extra = {}) => ({ id: 11, employee_id: 1, kind: 'indefinite', start_date: '2020-01-01', end_date: null, status: 'active', pay_unit: 'month', salary: 12000000, minimum_wage_region: 1, ...extra });
const policies = [{ kind: 'config', effective_from: '2026-01-01', standard_days_mode: 'calendar' }, { kind: 'tax', effective_from: '2026-01-01', ...zeroTax }, { kind: 'insurance', effective_from: '2026-01-01', ...zeroIns }];

test('#05 full calendar month is paid the agreed monthly salary (22 vs 26 days)', () => {
  const days = weekdays(per.start, per.end);
  assert.equal(days.length, 22);
  const [row] = calculatePeriodPayroll({ employees: [office], attendance: days.map(d => ({ ...fullDay(d), employee_id: 1 })), overtime: [], adjustments: [], contracts: [monthly()], policies, period: per });
  assert.equal(row.snapshot.standard_days, 22);
  assert.equal(row.snapshot.standard_days_source, 'calendar_week');
  assert.equal(row.work_pay, 12000000); //  bug: 12,000,000 / 26 * 22 = 10,153,846
  assert.notEqual(row.work_pay, Math.round(12000000 / 26 * 22));
  // Half of the scheduled days -> half the salary.
  const [half] = calculatePeriodPayroll({ employees: [office], attendance: days.slice(0, 11).map(d => ({ ...fullDay(d), employee_id: 1 })), overtime: [], adjustments: [], contracts: [monthly()], policies, period: per });
  assert.equal(half.work_pay, 6000000);
});
test('#05 agreed 26-day calendar on the contract and fixed mode are explicit, never implicit', () => {
  const days = weekdays(per.start, per.end);
  const [r] = calculatePeriodPayroll({ employees: [office], attendance: days.map(d => ({ ...fullDay(d), employee_id: 1 })), overtime: [], adjustments: [], contracts: [monthly({ standard_days: 26 })], policies, period: per });
  assert.equal(r.snapshot.standard_days_source, 'contract');
  assert.equal(r.work_pay, Math.round(12000000 / 26 * 22));
  // Six-day week calendar (Mon-Sat) agreed on the contract.
  const sixDay = standardDaysFor({ employee: office, contract: monthly({ work_days: [1, 2, 3, 4, 5, 6] }), period: per });
  assert.equal(sixDay.days, eachDate(per.start, per.end).filter(d => new Date(d + 'T00:00:00Z').getUTCDay() !== 0).length);
  assert.throws(() => calculateEmployeePayroll({ employee: office, period: per, taxPolicy: zeroTax, config: {} }), { status: 422 });
});
test('#05 extra days beyond the calendar are not silently paid as salary', () => {
  const all = eachDate(per.start, per.end).map(d => ({ ...fullDay(d), employee_id: 1 }));
  const [r] = calculatePeriodPayroll({ employees: [office], attendance: all, overtime: [], adjustments: [], contracts: [monthly()], policies, period: per });
  assert.equal(r.work_pay, 12000000);
  assert.ok(r.snapshot.warnings.some(w => /vượt công chuẩn/.test(w)));
});
test('#06 production roster, mid-period joiner and mid-period raise', () => {
  const worker = { id: 2, code: 'SX001', block: 'production', status: 'active', base_salary: 9000000, hired_on: '2020-01-01' };
  const roster = eachDate(per.start, per.end).filter((d, i) => i % 4 !== 3);
  const assignments = roster.map(d => ({ employee_id: 2, work_date: d, shift_id: 1 }));
  const s = standardDaysFor({ employee: worker, contract: null, period: per, assignments });
  assert.deepEqual(s, { days: roster.length, source: 'roster' });
  // Joined on 12-11: roster inside the window is extrapolated to the whole period.
  const joiner = { ...worker, hired_on: '2026-12-11' };
  const late = assignments.filter(a => a.work_date >= '2026-12-11');
  const sj = standardDaysFor({ employee: joiner, contract: null, period: per, assignments: late });
  const windowDays = eachDate('2026-12-11', per.end).length, periodDays = eachDate(per.start, per.end).length;
  assert.equal(sj.days, Math.round(late.length * periodDays / windowDays * 100) / 100);
  assert.equal(sj.source, 'roster_extrapolated');
  // Raise effective 2026-12-09: each day is paid at the contract in force on that day.
  const days = weekdays(per.start, per.end);
  const contracts = [monthly({ id: 21, end_date: '2026-12-08' }), monthly({ id: 22, start_date: '2026-12-09', salary: 14200000 })];
  const [r] = calculatePeriodPayroll({ employees: [office], attendance: days.map(d => ({ ...fullDay(d), employee_id: 1 })), overtime: [], adjustments: [], contracts, policies, period: per });
  const before = days.filter(d => d <= '2026-12-08').length, after = days.length - before;
  assert.equal(r.work_pay, Math.round(12000000 / 22 * before + 14200000 / 22 * after));
});
test('#06 part-time hourly and probation are calculated from actual hours and probation wage', () => {
  const pt = { id: 3, code: 'PT1', block: 'office', status: 'active', work_type: 'part_time' };
  const c = { id: 31, employee_id: 3, kind: 'fixed_term', start_date: '2026-01-01', end_date: '2027-01-01', pay_unit: 'hour', salary: 30000, work_type: 'part_time' };
  const att = weekdays('2026-11-30', '2026-12-04').map(d => ({ employee_id: 3, work_date: d, work_day: .5, regular_minutes: 240, standard_minutes: 480 }));
  const [r] = calculatePeriodPayroll({ employees: [pt], attendance: att, overtime: [], adjustments: [], contracts: [c], policies, period: per });
  assert.equal(r.work_pay, 5 * 4 * 30000);
  const prob = { id: 41, employee_id: 1, kind: 'probation', start_date: '2026-12-01', end_date: '2026-12-25', pay_unit: 'month', salary: 10200000 };
  const pdays = weekdays('2026-12-01', per.end);
  const [p] = calculatePeriodPayroll({ employees: [{ ...office, hired_on: '2026-12-01' }], attendance: pdays.map(d => ({ ...fullDay(d), employee_id: 1 })), overtime: [], adjustments: [], contracts: [prob], policies, period: per });
  assert.equal(p.work_pay, Math.round(10200000 / 22 * pdays.length));
});
test('#07 OT day/night x weekday/weekly-off/holiday, approval, duplicates and limit warnings', () => {
  const emp = { id: 1, base_salary: 20800000 };
  const run = overtime => calculateEmployeePayroll({ employee: emp, period: nov, config: { standard_days: 26 }, taxPolicy: zeroTax, insurancePolicy: zeroIns, overtime });
  const h = 100000; // 20.8M / 26 / 8
  const cases = [
    ['weekday', 0, 1.5 * h], ['weekly_off', 0, 2 * h], ['holiday', 0, 3 * h],
    // Night OT = OT rate + 30% night + 20% of the daytime wage of that day (Decree 145/2020 Art. 57)
    ['weekday', 60, (1.5 + .3 + .2 * 1) * h], ['weekly_off', 60, (2 + .3 + .2 * 2) * h], ['holiday', 60, (3 + .3 + .2 * 3) * h]
  ];
  for (const [day_type, night, expected] of cases) assert.equal(run([{ status: 'approved', minutes: 60, night_minutes: night, day_type }]).ot_pay, Math.round(expected), `${day_type}/${night}`);
  // Daytime OT earlier the same day -> 20% x 150% for the night part.
  assert.equal(run([{ status: 'approved', minutes: 60, night_minutes: 60, day_type: 'weekday', prior_day_overtime: true }]).ot_pay, Math.round((1.5 + .3 + .2 * 1.5) * h));
  assert.equal(run([{ status: 'pending', minutes: 60, day_type: 'weekday' }]).ot_pay, 0);
  const dup = { id: 5, status: 'approved', minutes: 60, day_type: 'weekday', work_date: '2026-11-02' };
  const d = run([dup, dup]);
  assert.equal(d.ot_pay, Math.round(1.5 * h));
  assert.ok(d.snapshot.warnings.some(w => /OT trùng/.test(w)));
  const long = run([{ status: 'approved', minutes: 300, day_type: 'weekday', work_date: '2026-11-03' }]);
  assert.equal(long.ot_pay, Math.round(5 * 1.5 * h)); // still paid in full
  assert.ok(long.snapshot.warnings.some(w => /giới hạn ngày/.test(w)));
  const month = run(Array.from({ length: 11 }, (_, i) => ({ id: i + 1, status: 'approved', minutes: 240, day_type: 'weekday', work_date: `2026-11-${String(i + 1).padStart(2, '0')}` })));
  assert.ok(month.snapshot.warnings.some(w => /giờ\/tháng/.test(w)));
  assert.equal(OT_LIMITS.month_hours, 40);
  assert.throws(() => run([{ status: 'approved', minutes: 60, day_type: 'sunday' }]), { status: 422 });
});
test('#08 income classification adds up to gross; no disciplinary fines', () => {
  const r = calculateEmployeePayroll({ employee: { id: 1, base_salary: 22000000 }, period: nov, config: { standard_days: 22, night_allowance_rate: 30 }, taxPolicy: zeroTax, insurancePolicy: zeroIns,
    attendance: [{ ...fullDay('2026-11-02'), night_minutes: 120 }, { work_date: '2026-11-03', work_day: 1, status: 'leave', paid_minutes: 480 }],
    overtime: [{ status: 'approved', minutes: 60, day_type: 'weekday' }],
    contracts: [{ id: 1, employee_id: 1, kind: 'indefinite', start_date: '2020-01-01', pay_unit: 'month', salary: 22000000, allowances: [{ name: 'Ăn trưa', amount: 730000, insurable: false }] }],
    adjustments: [{ employee_id: 1, kind: 'bonus', amount: 500000 }, { employee_id: 1, kind: 'back_pay', amount: 300000 }, { employee_id: 1, kind: 'allowance', amount: 200000 },
      { employee_id: 1, kind: 'deduction', amount: 999999, legal_basis_verified: true }, { employee_id: 1, kind: 'late_fine', amount: 50000 }] });
  const i = r.snapshot.income;
  assert.equal(i.regular_work, 1000000);
  assert.equal(i.paid_leave_holiday, 1000000);
  assert.equal(i.back_pay, 300000);
  assert.equal(i.bonus, 500000);
  assert.equal(i.contract_allowance, Math.round(730000 * 2 / 22));
  assert.equal(Object.values(i).reduce((a, b) => a + b, 0), r.gross);
  assert.equal(r.other_deduction, 0); // untyped "deduction" and late fines are never deducted
  assert.equal(r.net, r.gross - r.total_deduction);
});
test('#11 insurance month counts unpaid days 26 -> month end and is reconciled next period', () => {
  const emp = { id: 1, block: 'office', status: 'active', hired_on: '2020-01-01' };
  // 13 unpaid days 01-18/11 in the payroll period + 3 unpaid days 26-30/11 after the period end = 16 >= 14.
  const inPeriod = weekdays('2026-11-01', '2026-11-18').map(d => ({ employee_id: 1, work_date: d, status: 'leave', unpaid: true, work_day: 0 }));
  const tail = weekdays('2026-11-26', '2026-11-30').map(d => ({ employee_id: 1, work_date: d, status: 'leave', unpaid: true, work_day: 0 }));
  assert.equal(inPeriod.length + tail.length, 16);
  const atClose = insuranceMonthStatus({ employee: emp, year: 2026, month: 11, attendance: inPeriod, dataCutoff: nov.end });
  assert.equal(atClose.non_working_days, 13); assert.equal(atClose.insured, true); assert.equal(atClose.complete, false);
  // Approved future leave is already known at closing time.
  const known = insuranceMonthStatus({ employee: emp, year: 2026, month: 11, attendance: inPeriod, leaves: [{ employee_id: 1, kind: 'unpaid', status: 'approved', start_date: '2026-11-26', end_date: '2026-11-30' }], dataCutoff: nov.end });
  assert.equal(known.non_working_days, 16); assert.equal(known.insured, false);
  const worked = weekdays('2026-11-19', '2026-11-25').map(d => ({ ...fullDay(d), employee_id: 1 }));
  // days with no record keep the month incomplete.
  const gap = insuranceMonthStatus({ employee: emp, year: 2026, month: 11, attendance: [...inPeriod, ...tail], dataCutoff: '2026-12-25' });
  assert.equal(gap.complete, false); assert.deepEqual(gap.missing_days, worked.map(w => w.work_date));
  const final = insuranceMonthStatus({ employee: emp, year: 2026, month: 11, attendance: [...inPeriod, ...worked, ...tail], dataCutoff: '2026-12-25' });
  assert.equal(final.complete, true); assert.equal(final.insured, false);
  const line = (bhxh, bhyt, bhtn, im, company = {}) => ({ employee_id: 1, bhxh, bhyt, bhtn, snapshot: { insurance_month: im, company_insurance: company } });
  const refund = reconcileMonth({ priorItems: [line(960000, 180000, 120000, { ...atClose }, { bhxh: 2040000, tnld: 60000, bhyt: 360000, bhtn: 120000 })], finalStatus: final });
  assert.deepEqual([refund.by_type.bhxh.action, refund.employee_delta, refund.company_delta], ['refund', -1260000, -2580000]);
  const collect = reconcileMonth({ priorItems: [line(0, 0, 0, { month: '2026-11', insured: false, complete: false, candidate: { by_type: { bhxh: { employee: 960000, company: 2100000 }, bhyt: { employee: 180000, company: 360000 }, bhtn: { employee: 120000, company: 120000 } } } })],
    finalStatus: insuranceMonthStatus({ employee: emp, year: 2026, month: 11, attendance: weekdays('2026-11-01', '2026-11-30').map(d => ({ ...fullDay(d), employee_id: 1 })), dataCutoff: '2026-12-25' }) });
  assert.deepEqual([collect.by_type.bhyt.action, collect.employee_delta], ['collect', 1260000]);
  // Exact threshold: 14 non-working scheduled days -> not insured; 13 -> insured.
  const fourteen = weekdays('2026-11-01', '2026-11-19').map(d => ({ employee_id: 1, work_date: d, status: 'leave', unpaid: true, work_day: 0 }));
  assert.equal(fourteen.length, 14);
  assert.equal(insuranceMonthStatus({ employee: emp, year: 2026, month: 11, attendance: fourteen, dataCutoff: '2026-12-25' }).insured, false);
  assert.equal(insuranceMonthStatus({ employee: emp, year: 2026, month: 11, attendance: fourteen.slice(1), dataCutoff: '2026-12-25' }).insured, true);
  // Joiner on 2026-11-20: scheduled days before hire count as non-working for the month.
  const joiner = insuranceMonthStatus({ employee: { ...emp, hired_on: '2026-11-20' }, year: 2026, month: 11, attendance: [], dataCutoff: '2026-12-25' });
  assert.equal(joiner.non_working_days, weekdays('2026-11-01', '2026-11-19').length); assert.equal(joiner.insured, false);
});
test('#11 period payroll applies the reconciliation as a separate deduction line', () => {
  const ins = { kind: 'insurance', effective_from: '2026-01-01', emp_bhxh: 8, emp_bhyt: 1.5, emp_bhtn: 1, co_bhxh: 17, co_bhyt: 3, co_bhtn: 1, co_tnld: .5, reference_salary: 2530000, salary_cap: 50600000 };
  const pol = [policies[0], policies[1], ins];
  const dec = { year: 2026, month: 12, ...periodBounds(2026, 12) };
  const tail = weekdays('2026-11-01', '2026-11-30').filter(d => d >= '2026-11-10').map(d => ({ employee_id: 1, work_date: d, status: 'leave', unpaid: true, work_day: 0 }));
  const work = weekdays('2026-12-01', dec.end).map(d => ({ ...fullDay(d), employee_id: 1 }));
  const prev = { employee_id: 1, bhxh: 960000, bhyt: 180000, bhtn: 120000, snapshot: { insurance_month: { month: '2026-11', insured: true, complete: false }, company_insurance: { bhxh: 2040000, tnld: 60000, bhyt: 360000, bhtn: 120000, total: 2580000 } } };
  const early = weekdays('2026-11-01', '2026-11-09').map(d => ({ ...fullDay(d), employee_id: 1 }));
  const [r] = calculatePeriodPayroll({ employees: [office], attendance: [...early, ...tail, ...work], overtime: [], adjustments: [], contracts: [monthly()], policies: pol, period: dec, previousItems: [prev] });
  assert.equal(r.snapshot.insurance_reconciliation[0].by_type.bhxh.action, 'refund');
  assert.equal(r.snapshot.deductions.insurance_reconciliation, -1260000);
  assert.equal(r.total_deduction, r.bhxh + r.bhyt + r.bhtn + r.tax - 1260000);
  assert.equal(r.net, r.gross - r.total_deduction);
});
test('#12 policies are open-ended, unverified and never silently expire on 31/12', () => {
  for (const kind of ['tax', 'insurance', 'minimum_wage']) {
    const p = selectEffectivePolicy(payrollPolicies2026, kind, '2027-03-01');
    assert.ok(p, kind); assert.equal(p.effective_to, null); assert.equal(p.is_verified, false);
  }
  assert.equal(selectEffectivePolicy(payrollPolicies2026, 'tax', '2026-06-30').version, 1);
  assert.equal(selectEffectivePolicy(payrollPolicies2026, 'tax', '2026-07-01').version, 2);
});
test('#13 contract validation: allowances, calendar, part-time as work type, fixed-term limit', () => {
  const ok = { kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-12-31', salary: 6000000 };
  validateContract({ ...ok, allowances: [{ name: 'Trách nhiệm', amount: 500000, insurable: true }], work_days: [1, 2, 3, 4, 5, 6], work_type: 'part_time' });
  assert.throws(() => validateContract({ ...ok, allowances: [{ name: '', amount: 1 }] }), { status: 422 });
  assert.throws(() => validateContract({ ...ok, work_days: [7] }), { status: 422 });
  assert.throws(() => validateContract({ ...ok, kind: 'part_time' }), { status: 422 });
  assert.throws(() => validateContract({ ...ok, kind: 'short_term', end_date: '2026-02-15' }), { status: 422 });
  const list = [{ employee_id: 1, kind: 'fixed_term', start_date: '2024-01-01' }, { employee_id: 1, kind: 'fixed_term', start_date: '2025-01-01' }, { employee_id: 1, kind: 'fixed_term', start_date: '2025-06-01', is_seasonal: true }];
  assert.equal(consecutiveFixedTerms(list, 1), 3);
});
test('#04 period keys and year rollover', () => {
  assert.deepEqual(periodKeyOf('2026-12-25'), { year: 2026, month: 12 });
  assert.deepEqual(periodKeyOf('2026-12-26'), { year: 2027, month: 1 });
  const p = periodsBetween({ year: 2026, month: 11 }, { year: 2027, month: 2 });
  assert.deepEqual(p.map(x => `${x.year}-${x.month}:${x.start}..${x.end}`), ['2026-11:2026-10-26..2026-11-25', '2026-12:2026-11-26..2026-12-25', '2027-1:2026-12-26..2027-01-25', '2027-2:2027-01-26..2027-02-25']);
  for (let i = 1; i < p.length; i++) assert.equal(new Date(Date.parse(p[i - 1].end) + 86400000).toISOString().slice(0, 10), p[i].start);
  assert.equal(annualLeaveEntitlement({ hired_on: '2016-06-01' }, 2027), 14);
  assert.equal(annualLeaveEntitlement({ hired_on: '2026-06-01' }, 2027), 12);
});
test('calendar helper: production holidays count only when the worker would have worked', () => {
  const worker = { id: 9, block: 'production' };
  const d = scheduledDates({ employee: worker, start: '2026-04-28', end: '2026-05-02', assignments: [{ employee_id: 9, work_date: '2026-04-28' }], holidays: [{ day: '2026-04-30' }, { day: '2026-05-01' }], paidHolidayKeys: new Set(['9:2026-04-30']) });
  assert.deepEqual(d, ['2026-04-28', '2026-04-30']);
});
test('#09 progressive tax uses personal and dependant deductions after compulsory insurance', () => {
  const tax = { brackets: [[10000000, 5], [30000000, 10], [60000000, 20], [100000000, 30], [null, 35]], personal_deduction: 15500000, dependent_deduction: 6200000 };
  const ins = { emp_bhxh: 8, emp_bhyt: 1.5, emp_bhtn: 1, reference_salary: 2530000, salary_cap: 50600000 };
  const r = calculateEmployeePayroll({ employee: { id: 1, base_salary: 40000000, dependents: 1 }, period: per, config: { standard_days: 22 }, taxPolicy: tax, insurancePolicy: ins,
    attendance: Array.from({ length: 22 }, (_, i) => ({ work_day: 1, work_date: `2026-12-${String(i + 1).padStart(2, '0')}` })) });
  // Independent: insurance 10.5% x 40M = 4.2M; taxable 40M - 4.2M - 15.5M - 6.2M = 14.1M; tax 10M x 5% + 4.1M x 10% = 910,000
  assert.equal(r.bhxh + r.bhyt + r.bhtn, 4200000);
  assert.equal(r.snapshot.taxable_income, 14100000);
  assert.equal(r.tax, 910000);
});
