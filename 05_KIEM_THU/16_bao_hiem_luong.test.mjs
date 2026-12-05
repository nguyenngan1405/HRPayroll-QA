//  unit tests: per-type insurance, completeness, leavers, several runs,
// mid-period changes, income without attendance, paid holidays. Expected values are computed
// independently here. Legal rules remain UNVERIFIED (see legal-basis.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePeriodPayroll, employeesNeedingLine } from '../03_BACKEND_API/lib/calculations/period-payroll.mjs';
import { insuranceMonthStatus, reconcileMonth, monthsToReconcile, chargedForMonth } from '../03_BACKEND_API/lib/calculations/insurance-month.mjs';
import { eachDate } from '../03_BACKEND_API/lib/calculations/work-calendar.mjs';
import { periodBounds } from '../03_BACKEND_API/lib/auth.mjs';

const dow = d => new Date(d + 'T00:00:00Z').getUTCDay();
const weekdays = (s, e) => eachDate(s, e).filter(d => ![0, 6].includes(dow(d)));
const monSat = (s, e) => eachDate(s, e).filter(d => dow(d) !== 0);
const worked = (id, days) => days.map(d => ({ employee_id: id, work_date: d, work_day: 1, regular_minutes: 480, standard_minutes: 480, status: 'present' }));
const off = (id, days, kind) => days.map(d => ({ employee_id: id, work_date: d, work_day: 0, status: 'leave', leave_kind: kind, unpaid: kind === 'unpaid' }));
const emp = (extra = {}) => ({ id: 1, code: 'NV001', block: 'office', status: 'active', hired_on: '2020-01-01', ...extra });
const contract = (extra = {}) => ({ id: 11, employee_id: 1, kind: 'indefinite', start_date: '2020-01-01', end_date: null, status: 'active', pay_unit: 'month', salary: 20000000, minimum_wage_region: 1, ...extra });
const ins = { kind: 'insurance', effective_from: '2026-01-01', emp_bhxh: 8, emp_bhyt: 1.5, emp_bhtn: 1, co_bhxh: 17, co_bhyt: 3, co_bhtn: 1, co_tnld: .5, reference_salary: 2530000, salary_cap: 50600000 };
const pol = [{ kind: 'config', effective_from: '2026-01-01' }, { kind: 'tax', effective_from: '2026-01-01', brackets: [[null, 0]] }, ins];
const nov = { year: 2026, month: 11, ...periodBounds(2026, 11) };
const dec = { year: 2026, month: 12, ...periodBounds(2026, 12) };
const NOV = weekdays('2026-11-01', '2026-11-30');
const status = (e, att, leaves = []) => insuranceMonthStatus({ employee: e, year: 2026, month: 11, attendance: att, leaves, lockedThrough: '2026-12-25' });

test('#12 sick leave thresholds 13/14/15 days, whole month, return to work', () => {
  for (const [n, due] of [[13, true], [14, false], [15, false]]) {
    const s = status(emp(), [...off(1, NOV.slice(0, n), 'sick'), ...worked(1, NOV.slice(n))]);
    assert.equal(s.complete, true); assert.equal(s.non_working_days, n);
    for (const k of ['bhxh', 'bhyt', 'bhtn']) assert.equal(s.types[k].due, due, `${n} days ${k}`);
  }
  const whole = status(emp(), off(1, NOV, 'unpaid'));
  assert.equal(whole.types.bhyt.reason, 'non_working_14_days'); assert.equal(whole.types.bhyt.payer, 'none');
  const back = status(emp(), [...off(1, NOV.slice(0, 10), 'sick'), ...worked(1, NOV.slice(10))]);
  assert.equal(back.types.bhxh.due, true);
});
test('#12/#13 maternity: no BHXH/BHTN, BHYT paid by the fund; three types can differ', () => {
  const s = status(emp(), off(1, NOV, 'maternity'));
  assert.deepEqual([s.types.bhxh.due, s.types.bhtn.due, s.types.bhyt.due, s.types.bhyt.payer], [false, false, false, 'bhxh_fund']);
  const foreign = status(emp({ nationality: 'foreign' }), worked(1, NOV));
  assert.deepEqual([foreign.types.bhxh.due, foreign.types.bhyt.due, foreign.types.bhtn.due, foreign.types.bhtn.reason], [true, true, false, 'foreign_national']);
});
test('#11/#13 several contracts at different employers (declared, first contract elsewhere): no BHXH/BHYT/BHTN here, company still pays TNLĐ-BNN', () => {
  const e = emp({ insurance_elsewhere: { bhxh: true, bhyt: true, bhtn: true } });
  const decWork = worked(1, weekdays('2026-11-26', dec.end));
  const prior = worked(1, NOV);
  const [r] = calculatePeriodPayroll({ employees: [e], attendance: [...prior, ...decWork], overtime: [], adjustments: [], contracts: [contract()], policies: pol, period: dec });
  const base = 20000000;
  assert.deepEqual([r.bhxh, r.bhyt, r.bhtn], [0, 0, 0]);
  assert.deepEqual([r.snapshot.company_insurance.bhxh, r.snapshot.company_insurance.bhyt, r.snapshot.company_insurance.bhtn], [0, 0, 0]);
  assert.equal(r.snapshot.company_insurance.tnld, Math.round(base * .005), 'TNLĐ-BNN per contract (Luật ATVSLĐ)');
  assert.equal(r.snapshot.insurance_types.bhxh.reason, 'paid_at_other_employer');
  assert.equal(r.snapshot.insurance_types.bhyt.reason, 'paid_at_other_employer');
  const [n] = calculatePeriodPayroll({ employees: [emp()], attendance: [...prior, ...decWork], overtime: [], adjustments: [], contracts: [contract()], policies: pol, period: dec });
  assert.deepEqual([n.bhxh, n.bhyt, n.bhtn], [base * .08, base * .015, base * .01]);
  assert.equal(n.snapshot.company_insurance.total, Math.round(base * .17) + Math.round(base * .005) + Math.round(base * .03) + Math.round(base * .01));
});
test('#14 completeness: data up to month end but a missing day is NOT complete; locking matters', () => {
  const gap = status(emp(), worked(1, NOV.slice(1)));
  assert.equal(gap.complete, false); assert.deepEqual(gap.missing_days, [NOV[0]]);
  assert.equal(status(emp(), worked(1, NOV)).complete, true);
  const notLocked = insuranceMonthStatus({ employee: emp(), year: 2026, month: 11, attendance: worked(1, NOV), lockedThrough: '2026-11-25' });
  assert.equal(notLocked.complete, false);
  // Approved leave and paid holidays count as records.
  const withLeave = insuranceMonthStatus({ employee: emp(), year: 2026, month: 11, attendance: worked(1, NOV.slice(1)), leaves: [{ employee_id: 1, kind: 'annual', status: 'approved', start_date: NOV[0], end_date: NOV[0] }], lockedThrough: '2026-12-25' });
  assert.equal(withLeave.complete, true);
  // Reconciliation waits while incomplete.
  const line = { employee_id: 1, bhxh: 1, bhyt: 0, bhtn: 0, snapshot: { insurance_month: { month: '2026-11', complete: false } } };
  assert.equal(reconcileMonth({ priorItems: [line], finalStatus: gap }).action, 'wait');
});
const provisional = (amounts, extra = {}) => ({ employee_id: 1, run_id: extra.run_id ?? 1, bhxh: amounts[0], bhyt: amounts[1], bhtn: amounts[2],
  snapshot: { insurance_month: { month: '2026-11', complete: false, candidate: extra.candidate }, company_insurance: extra.company ?? {}, insurance_reconciliation: extra.rec } });
test('#15 leaver: settlement-only line refunds a provisional month; no regular salary', () => {
  const e = emp({ status: 'resigned', resigned_on: '2026-11-06' });
  const c = contract({ status: 'terminated', terminated_on: '2026-11-06' });
  const att = [...worked(1, NOV.filter(d => d <= '2026-11-06'))];
  const prior = provisional([1600000, 300000, 200000], { company: { bhxh: 3400000, tnld: 100000, bhyt: 600000, bhtn: 200000 } });
  const rows = calculatePeriodPayroll({ employees: [e], attendance: att, overtime: [], adjustments: [], contracts: [c], policies: pol, period: dec, priorItems: [prior] });
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.equal(r.snapshot.row_kind, 'settlement_only');
  assert.equal(r.work_pay, 0); assert.equal(r.gross, 0); assert.equal(r.bhxh + r.bhyt + r.bhtn, 0);
  assert.equal(r.snapshot.insurance_reconciliation[0].employee_delta, -2100000); // 5 days worked, 16 scheduled days after leaving -> >= 14 non-working
  assert.equal(r.net, 2100000); // refund
  // Nothing pending and no adjustment -> no line at all.
  assert.equal(calculatePeriodPayroll({ employees: [e], attendance: att, overtime: [], adjustments: [], contracts: [c], policies: pol, period: dec }).length, 0);
  // Back pay after leaving -> line with that income only.
  const [bp] = calculatePeriodPayroll({ employees: [e], attendance: att, overtime: [], adjustments: [{ employee_id: 1, year: 2026, month: 12, kind: 'back_pay', amount: 700000 }], contracts: [c], policies: pol, period: dec });
  assert.equal(bp.gross, 700000); assert.equal(bp.snapshot.income.back_pay, 700000); assert.equal(bp.work_pay, 0);
});
test('#16 several prior lines (main + supplementary): summed, order-independent, reconciled once', () => {
  const main = provisional([800000, 150000, 100000], { run_id: 1, company: { bhxh: 1700000, tnld: 50000, bhyt: 300000, bhtn: 100000 } });
  const supp = provisional([800000, 150000, 100000], { run_id: 2, company: { bhxh: 1700000, tnld: 50000, bhyt: 300000, bhtn: 100000 } });
  const charged = chargedForMonth([supp, main], '2026-11');
  assert.deepEqual(charged.employee, { bhxh: 1600000, bhyt: 300000, bhtn: 200000 });
  const final = status(emp(), [...off(1, NOV.slice(0, 15), 'unpaid'), ...worked(1, NOV.slice(15))]);
  const a = reconcileMonth({ priorItems: [main, supp], finalStatus: final }), b = reconcileMonth({ priorItems: [supp, main], finalStatus: final });
  assert.deepEqual(a, b);
  assert.equal(a.employee_delta, -2100000); assert.equal(a.company_delta, -4300000);
  assert.deepEqual(monthsToReconcile([main, supp], '2026-12'), ['2026-11']);
  const done = { employee_id: 1, bhxh: 0, bhyt: 0, bhtn: 0, snapshot: { insurance_month: { month: '2026-12', complete: false }, insurance_reconciliation: [a] } };
  assert.deepEqual(monthsToReconcile([main, supp, done], '2027-01'), ['2026-12'], 'November is not reconciled twice');
  // A waiting result does not mark the month as reconciled.
  const waiting = { ...done, snapshot: { ...done.snapshot, insurance_reconciliation: [{ month: '2026-11', final_complete: false }] } };
  assert.deepEqual(monthsToReconcile([main, supp, waiting], '2027-01'), ['2026-11', '2026-12']);
});
test('#17 mid-period changes: 5-day -> 6-day calendar, raise, probation -> official, joiner (independent arithmetic)', () => {
  const p = dec; // 2026-11-26 .. 2026-12-25
  const c1 = contract({ id: 21, end_date: '2026-12-10', salary: 20000000 });
  const c2 = contract({ id: 22, start_date: '2026-12-11', salary: 26000000, work_days: [1, 2, 3, 4, 5, 6] });
  const days1 = weekdays(p.start, '2026-12-10'), days2 = monSat('2026-12-11', p.end);
  const std1 = weekdays(p.start, p.end).length, std2 = monSat(p.start, p.end).length;
  const [r] = calculatePeriodPayroll({ employees: [emp()], attendance: worked(1, [...days1, ...days2]), overtime: [], adjustments: [], contracts: [c1, c2], policies: pol, period: p });
  assert.equal(r.snapshot.standard_days_by_contract[21], std1); assert.equal(r.snapshot.standard_days_by_contract[22], std2);
  assert.equal(r.work_pay, Math.round(20000000 * days1.length / std1 + 26000000 * days2.length / std2));
  // Probation (85%) -> official from 2026-12-07, same 5-day week.
  const pr = contract({ id: 31, kind: 'probation', start_date: '2026-11-26', end_date: '2026-12-06', salary: 17000000 });
  const of = contract({ id: 32, start_date: '2026-12-07', salary: 20000000 });
  const all = weekdays(p.start, p.end);
  const [q] = calculatePeriodPayroll({ employees: [emp({ hired_on: '2026-11-26' })], attendance: worked(1, all), overtime: [], adjustments: [], contracts: [pr, of], policies: pol, period: p });
  const a1 = all.filter(d => d <= '2026-12-06').length, a2 = all.length - a1;
  assert.equal(q.work_pay, Math.round(17000000 * a1 / all.length + 20000000 * a2 / all.length));
  // Joiner on 2026-12-14 working every scheduled day afterwards.
  const join = all.filter(d => d >= '2026-12-14');
  const [j] = calculatePeriodPayroll({ employees: [emp({ hired_on: '2026-12-14' })], attendance: worked(1, join), overtime: [], adjustments: [], contracts: [contract({ start_date: '2026-12-14' })], policies: pol, period: p });
  assert.equal(j.work_pay, Math.round(20000000 * join.length / all.length));
});
test('#04 employees with income but no attendance get a line only with a valid basis', () => {
  const runs = [{ id: 1, year: 2026, month: 12, status: 'published' }];
  const items = [{ run_id: 1, employee_id: 9 }];
  const need = employeesNeedingLine({ runs, items, period: dec, attendance: [], overtime: [{ employee_id: 3, work_date: '2026-12-01', status: 'approved' }, { employee_id: 4, work_date: '2026-12-01', status: 'pending' }],
    adjustments: [{ employee_id: 5, year: 2026, month: 12, kind: 'back_pay', amount: 1 }, { employee_id: 9, year: 2026, month: 12, kind: 'bonus', amount: 1 }, { employee_id: 6, year: 2026, month: 11, kind: 'bonus', amount: 1 }] });
  assert.deepEqual([...need].sort(), [3, 5]);
});
test('#06 paid public and compensatory holidays without attendance rows; group-specific and company days', () => {
  const p = dec; const all = weekdays(p.start, p.end);
  const h1 = all[3], h2 = all[8], h3 = all[12], h4 = all[15];
  const holidays = [{ day: h1, kind: 'national' }, { day: h2, kind: 'compensatory', decision_ref: 'QĐ-QA' }, { day: h3, kind: 'national', applies_to: 'production' }, { day: h4, kind: 'company' }];
  const att = worked(1, all.filter(d => ![h1, h2, h3, h4].includes(d)));
  const [r] = calculatePeriodPayroll({ employees: [emp()], attendance: att, overtime: [], adjustments: [], contracts: [contract()], policies: pol, period: p, holidays });
  const paidDays = all.length - 2; // h3 (production only) and h4 (company day, not a statutory paid holiday) unpaid
  assert.equal(r.work_pay, Math.round(20000000 * paidDays / all.length));
  assert.equal(r.snapshot.income.paid_leave_holiday, Math.round(20000000 * 2 / all.length));
});
test('#15 leaver who still worked enough days: nothing to correct, no line', () => {
  const e = emp({ status: 'resigned', resigned_on: '2026-11-13' });
  const c = contract({ status: 'terminated', terminated_on: '2026-11-13' });
  const prior = provisional([1600000, 300000, 200000], { company: { bhxh: 3400000, tnld: 100000, bhyt: 600000, bhtn: 200000 } });
  assert.equal(calculatePeriodPayroll({ employees: [e], attendance: worked(1, NOV.filter(d => d <= '2026-11-13')), overtime: [], adjustments: [], contracts: [c], policies: pol, period: dec, priorItems: [prior] }).length, 0);
});
