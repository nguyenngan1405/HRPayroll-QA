// unit tests for the reconciliation report, per-type insurance edge cases and payroll
// guard rails. Fixtures are built so that each exception type occurs once and is asserted by name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReconciliation } from '../03_BACKEND_API/lib/reconciliation.mjs';
import { insuranceTypes, insuranceMonthStatus, reconcileMonth, monthsToReconcile, chargedForMonth, previousMonth } from '../03_BACKEND_API/lib/calculations/insurance-month.mjs';
import { progressiveTax, selectEffectivePolicy, calculateEmployeePayroll } from '../03_BACKEND_API/lib/payroll.mjs';
import { eachDate } from '../03_BACKEND_API/lib/calculations/work-calendar.mjs';
import { periodBounds } from '../03_BACKEND_API/lib/auth.mjs';

const dow = d => new Date(d + 'T00:00:00Z').getUTCDay();
const JAN = periodBounds(2026, 7); // first period after the project start: 2026-07-01 .. 2026-07-25 (clamped)
const workdays = eachDate(JAN.start, JAN.end).filter(d => ![0, 6].includes(dow(d)));

test('#01 reconciliation: every exception type is detected and attributed to employee/module', () => {
  const e1 = { id: 1, code: 'NV1', block: 'office', hired_on: '2020-01-01' };
  const e2 = { id: 2, code: 'SX2', block: 'production', hired_on: '2020-01-01' };
  const e3 = { id: 3, code: 'NV3', block: 'office', hired_on: '2020-01-01' };
  const e4 = { id: 4, code: 'NV4', block: 'office', hired_on: '2027-01-01' }; // not yet employed
  const contracts = [{ id: 1, employee_id: 1, start_date: '2020-01-01', status: 'active' },
    { id: 3, employee_id: 3, start_date: '2020-01-01', end_date: '2026-07-10', status: 'active' }];
  const missingDay = workdays[3], leaveDay = workdays[5];
  const attendance = [
    ...workdays.filter(d => d !== missingDay && d !== leaveDay).map(d => ({ employee_id: 1, work_date: d, work_day: 1, status: 'present' })),
    { employee_id: 1, work_date: '2026-07-05', work_day: 1, status: 'present' }, // Sunday work: unscheduled, explained
    { employee_id: 2, work_date: workdays[0], work_day: 1, status: 'present' },
    { employee_id: 2, work_date: workdays[1], work_day: 1, status: 'leave' },
    ...workdays.filter(d => d <= '2026-07-10').map(d => ({ employee_id: 3, work_date: d, work_day: 0, status: 'absent' })),
  ];
  const leaves = [{ employee_id: 1, kind: 'annual', status: 'approved', start_date: leaveDay, end_date: leaveDay, code: 'DN1' },
    { employee_id: 1, kind: 'explanation', status: 'approved', start_date: workdays[2], end_date: workdays[2] },
    { employee_id: 1, kind: 'annual', status: 'pending', start_date: workdays[7], end_date: workdays[7] }];
  const overtime = [{ employee_id: 1, work_date: workdays[1], minutes: 120, status: 'approved' }, { employee_id: 1, work_date: workdays[2], minutes: 60, status: 'pending' }];
  const adjustments = [{ employee_id: 1, year: 2026, month: 7, amount: 500000 }];
  const runs = [{ id: 10, year: 2026, month: 7, status: 'published' }, { id: 11, year: 2026, month: 7, status: 'rejected' }];
  const items = [{ id: 100, run_id: 10, employee_id: 1, gross: 9000000, ot_hours: 1, snapshot: { income: { bonus: 0 } } },
    { id: 101, run_id: 10, employee_id: 3, gross: 100000, snapshot: {} },
    { id: 102, run_id: 11, employee_id: 2, gross: 1, snapshot: {} }];
  const shiftChanges = [{ employee_id: 2, work_date: workdays[0], status: 'approved', requested_shift_id: 2, code: 'DC1' },
    { employee_id: 2, work_date: workdays[0], status: 'rejected', requested_shift_id: 3 }];
  const r = buildReconciliation({ year: 2026, lastDay: '2026-08-10', employees: [e1, e2, e3, e4], contracts, attendance, assignments: [], leaves, overtime,
    shiftChanges, adjustments, runs, items, payslips: [], periods: [{ year: 2026, month: 7, status: 'locked' }], holidays: [{ day: workdays[4] }], policies: [] });
  const by = r.summary.by_issue;
  for (const issue of ['missing_attendance', 'no_active_contract', 'attendance_without_roster', 'approved_leave_not_in_timesheet', 'ot_hours_mismatch',
    'adjustment_mismatch', 'missing_payslip', 'missing_payroll_line', 'line_without_basis', 'approved_change_not_in_roster', 'period_missing'])
    assert.ok(by[issue] >= 1, issue);
  const ex = (issue, code) => r.exceptions.filter(x => x.issue === issue && x.employee_code === code);
  assert.deepEqual(ex('missing_attendance', 'NV1').filter(x => x.month === '2026-07').map(x => x.date), [missingDay, leaveDay], 'approved leave not recorded is also a missing timesheet day');
  assert.ok(ex('missing_attendance', 'NV1').some(x => x.month === '2026-08'), 'open month up to lastDay');
  assert.equal(ex('approved_leave_not_in_timesheet', 'NV1')[0].leave_code, 'DN1');
  assert.deepEqual(ex('ot_hours_mismatch', 'NV1')[0], { month: '2026-07', employee_code: 'NV1', employee_id: 1, module: 'overtime', issue: 'ot_hours_mismatch', approved: 2, paid: 1 });
  assert.equal(ex('adjustment_mismatch', 'NV1')[0].recorded, 500000);
  assert.equal(ex('missing_payslip', 'NV1')[0].payroll_item_id, 100);
  assert.equal(ex('missing_payroll_line', 'SX2').length, 1, 'rejected run line does not count');
  assert.equal(ex('line_without_basis', 'NV3').length, 1);
  assert.ok(ex('no_active_contract', 'NV3').every(x => x.date > '2026-07-10'));
  assert.equal(r.exceptions.filter(x => x.employee_code === 'NV4').length, 0, 'not employed');
  const jan = r.months[0];
  assert.equal(jan.attendance.unscheduled, 3, 'NV1 Sunday + two SX2 days without roster'); assert.equal(jan.explanations, 1);
  assert.equal(jan.overtime.approved_hours, 2); assert.equal(jan.payroll.runs.length, 1);
  assert.equal(r.months[1].period.status, 'missing'); assert.equal(r.months.length, 2, 'starts at the project start (no Jan-Jun months) and stops after lastDay');
  assert.equal(jan.period.start, '2026-07-01', 'first period clamped to the project start');
});

test('#11-#14 insurance edge cases: declared exemption, other employer, alias cutoff, string holidays', () => {
  const t = insuranceTypes({ employee: { insurance_excluded: true }, nonWorking: 0, reasons: {} });
  assert.deepEqual(Object.values(t).map(x => x.reason), ['declared_exempt', 'declared_exempt', 'declared_exempt']);
  const t2 = insuranceTypes({ employee: { insurance_elsewhere: { bhyt: true, bhtn: true }, insurance_exemptions: { bhxh: true } }, nonWorking: 0, reasons: {} });
  assert.deepEqual([t2.bhxh.reason, t2.bhyt.reason, t2.bhyt.payer, t2.bhtn.reason], ['declared_exempt', 'paid_at_other_employer', 'other_employer', 'paid_at_other_employer']);
  const t3 = insuranceTypes({ employee: { long_term_sick: true }, nonWorking: 20, reasons: { sick: 20 } });
  assert.equal(t3.bhyt.payer, 'bhxh_fund');
  const e = { id: 1, block: 'office', hired_on: '2020-01-01' };
  const days = eachDate('2026-11-01', '2026-11-30').filter(d => ![0, 6].includes(dow(d)));
  const att = days.map(d => ({ employee_id: 1, work_date: d, work_day: 1, status: 'present' }));
  const viaAlias = insuranceMonthStatus({ employee: e, year: 2026, month: 11, attendance: att, dataCutoff: '2026-12-25' });
  assert.equal(viaAlias.complete, true);
  const none = insuranceMonthStatus({ employee: e, year: 2026, month: 11, attendance: att });
  assert.equal(none.complete, false, 'no locked period -> not complete');
  const holidayGap = insuranceMonthStatus({ employee: e, year: 2026, month: 11, attendance: att.slice(1), holidays: [days[0]], lockedThrough: '2026-12-25' });
  assert.deepEqual(holidayGap.missing_days, [], 'a holiday given as a plain date string covers the day');
  const rowUnpaid = insuranceMonthStatus({ employee: e, year: 2026, month: 11, attendance: [...att.slice(15), ...days.slice(0, 15).map(d => ({ employee_id: 1, work_date: d, work_day: 0, unpaid: true, status: 'leave' }))], lockedThrough: '2026-12-25' });
  assert.equal(rowUnpaid.reasons.unpaid, 15); assert.equal(rowUnpaid.types.bhxh.due, false);
  assert.deepEqual(previousMonth(2026, 1), { year: 2025, month: 12 });
});

test('#14 reconcileMonth: no prior line, wait, refund, collect, manual review', () => {
  const finalOk = { month: '2026-11', complete: true, types: { bhxh: { due: true }, bhyt: { due: true }, bhtn: { due: false, reason: 'foreign_national' } }, non_working_days: 0, reasons: {} };
  assert.equal(reconcileMonth({ priorItems: [], finalStatus: finalOk }), null);
  const line = (extra = {}) => ({ bhxh: 0, bhyt: 0, bhtn: 100, snapshot: { insurance_month: { month: '2026-11', complete: false, ...extra }, company_insurance: { bhtn: 100 } } });
  const wait = reconcileMonth({ priorItems: [line()], finalStatus: { ...finalOk, complete: false, missing_days: ['2026-11-30'] } });
  assert.equal(wait.action, 'wait'); assert.equal(wait.final_complete, false);
  const r = reconcileMonth({ priorItems: [line()], finalStatus: finalOk });
  assert.equal(r.by_type.bhtn.action, 'refund'); assert.equal(r.employee_delta, -100); assert.equal(r.company_delta, -100);
  assert.equal(r.by_type.bhxh.action, 'manual_review'); assert.match(r.warning, /BHXH/);
  const c = reconcileMonth({ priorItems: [line({ candidate: { by_type: { bhxh: { employee: 8, company: 17.5 }, bhyt: { employee: 1.5, company: 3 } } } })], finalStatus: finalOk });
  assert.equal(c.by_type.bhxh.action, 'collect'); assert.equal(c.employee_delta, 8 + 1.5 - 100);
  const ch = chargedForMonth([{ snapshot: { insurance_month: { month: '2026-11', complete: true } } }, { snapshot: {} }], '2026-11');
  assert.equal(ch.lines, 1); assert.equal(ch.provisional, false); assert.equal(ch.candidate, null);
  assert.deepEqual(monthsToReconcile([line(), { snapshot: { insurance_month: { month: '2026-12', complete: false } } }, { snapshot: {} }], '2026-12'), ['2026-11']);
});

test('payroll guard rails: tax brackets, policy selection, missing contract days, nonresident, allowances', () => {
  assert.throws(() => progressiveTax(100, [[50, 5], [40, 10], [null, 20]]), /tăng dần/);
  assert.throws(() => progressiveTax(100, [[50, 5]]), /cao nhất/);
  assert.equal(progressiveTax(-5, [[null, 10]]), 0);
  const pols = [{ kind: 'tax', version: 1 }, { kind: 'tax', effective_from: '2026-01-01', version: 2 }, { kind: 'tax', effective_from: '2026-01-01', version: 3 }, { kind: 'tax', effective_from: '2026-01-01' }];
  assert.equal(selectEffectivePolicy(pols, 'tax', '2026-06-01').version, 3);
  assert.equal(selectEffectivePolicy([{ kind: 'tax' }, { kind: 'tax', version: 2 }], 'tax', '2026-06-01').version, 2);
  const period = { year: 2026, month: 1, ...JAN };
  const tax = { brackets: [[null, 10]], personal_deduction: 0, is_verified: true };
  const employee = { id: 1, code: 'NV1', block: 'office' };
  const att = workdays.map(d => ({ employee_id: 1, work_date: d, work_day: 1, status: 'present', standard_minutes: 480, regular_minutes: 480 }));
  assert.throws(() => calculateEmployeePayroll({ employee, period, taxPolicy: {}, standardDays: 22 }), /biểu thuế/);
  assert.throws(() => calculateEmployeePayroll({ employee, period, taxPolicy: tax }), /công chuẩn/);
  const gap = calculateEmployeePayroll({ employee, period, taxPolicy: tax, insurancePolicy: { is_verified: true }, standardDays: workdays.length, attendance: att,
    contracts: [{ id: 1, employee_id: 1, start_date: '2026-07-06', status: 'active', salary: 22000000, allowances: [{ name: 'zero', amount: 0 }, { name: 'Xăng', amount: 1000000, insurable: true }] }] });
  assert.ok(gap.errors.some(x => x.startsWith('Thiếu hợp đồng hiệu lực')), 'days before the contract are flagged');
  const nr = calculateEmployeePayroll({ employee: { ...employee, tax_residency: 'nonresident' }, period, taxPolicy: tax, insurancePolicy: { is_verified: true }, standardDays: workdays.length, attendance: att,
    contracts: [{ id: 1, employee_id: 1, start_date: '2020-01-01', status: 'active', salary: 22000000 }], adjustments: [{ employee_id: 1, type: 'BONUS', amount: 1000000 }] });
  assert.equal(nr.bonus, 1000000, 'kind read from legacy "type"');
  assert.equal(nr.tax, Math.round(nr.gross * 0.2), 'nonresident default 20% on gross');
  const ot = calculateEmployeePayroll({ employee, period, taxPolicy: tax, insurancePolicy: {}, standardDays: workdays.length, attendance: att, otYearToDateHours: 199,
    contracts: [{ id: 1, employee_id: 1, start_date: '2020-01-01', status: 'active', salary: 22000000 }],
    overtime: [{ employee_id: 1, work_date: workdays[0], minutes: 120, status: 'approved', day_type: 'weekday' }] });
  assert.ok(ot.snapshot.warnings.some(w => w.includes('lũy kế năm')), 'year OT limit warning');
  assert.ok(ot.snapshot.warnings.some(w => w.includes('chưa được xác minh')), 'unverified policy warning');
});
