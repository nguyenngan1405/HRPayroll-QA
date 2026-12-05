// unit tests for pure calculation/validation branches that the API suites did not reach.
// Each case asserts the business result (value, status code or reason), not only that a line ran.
import test from 'node:test';
import assert from 'node:assert/strict';
import { minutes, lateLevel, measureWork, nightMinutes } from '../03_BACKEND_API/lib/calculations/work-time.mjs';
import { wageRates, attendanceWage, paidWorkFraction } from '../03_BACKEND_API/lib/calculations/wage.mjs';
import { validateContract, consecutiveFixedTerms, hasContractMonths, contractLastDate } from '../03_BACKEND_API/lib/validation/contract.mjs';
import { determineResidency, finalizePIT } from '../03_BACKEND_API/lib/calculations/pit-finalization.mjs';
import { annualLeaveEntitlement, periodsBetween, periodKeyOf } from '../03_BACKEND_API/lib/periods.mjs';

const status = fn => { try { fn(); return 200; } catch (e) { return e.status ?? 500; } };

test('work-time: invalid clock values, late levels, overnight shift, default office break', () => {
  for (const v of ['24:00', '12:60', '', undefined, '7:00']) assert.equal(status(() => minutes(v)), 422, String(v));
  assert.equal(minutes('23:59'), 1439);
  assert.equal(lateLevel(0, 0), 0); assert.equal(lateLevel(4, 2), 0, 'grace'); assert.equal(lateLevel(4, 3), 1, 'grace used up');
  assert.equal(lateLevel(30, 9), 1); assert.equal(lateLevel(31, 9), 2); assert.equal(lateLevel(90, 9), 2); assert.equal(lateLevel(91, 9), 3);
  const night = { start: '22:00', end: '06:00', block: 'production' };
  const m = measureWork(night, '22:00', '06:00');
  assert.equal(m.regular_minutes, 480); assert.equal(m.night_minutes, 480); assert.equal(m.work_day, 1); assert.equal(m.status, 'present');
  const lateNight = measureWork(night, '23:00', '05:00');
  assert.equal(lateNight.late_minutes, 60); assert.equal(lateNight.early_minutes, 60); assert.equal(lateNight.status, 'late');
  const office = { start: '08:00', end: '17:30', block: 'office' };
  const o = measureWork(office, '08:00', '17:30');
  assert.equal(o.standard_minutes, 480, 'default 90-minute break 12:00-13:30'); assert.equal(o.regular_minutes, 480);
  const custom = measureWork({ ...office, break_minutes: 60, break_start: '12:30' }, '08:00', '17:30');
  assert.equal(custom.standard_minutes, 510);
  const early = measureWork(office, '08:00', '16:30'); assert.equal(early.status, 'early'); assert.equal(early.early_minutes, 60);
  assert.equal(status(() => measureWork(office, '10:00', '09:00')), 422, 'out before in');
  assert.equal(nightMinutes(0, 360), 360); assert.equal(nightMinutes(600, 900), 0);
});

test('wage: rates per pay unit and hourly attendance branches', () => {
  assert.deepEqual(wageRates(30000, 'hour', 26, 8), { daily: 240000, hourly: 30000 });
  assert.deepEqual(wageRates(400000, 'day', 26), { daily: 400000, hourly: 50000 });
  assert.deepEqual(wageRates(400000, 'day', 26, 4), { daily: 400000, hourly: 100000 });
  assert.deepEqual(wageRates(10400000, 'month', 26, 208), { daily: 400000, hourly: 50000 });
  assert.deepEqual(wageRates(10400000, 'month', 26), { daily: 400000, hourly: 50000 });
  assert.equal(paidWorkFraction({ status: 'present', standard_minutes: 480, regular_minutes: 600 }), 1);
  assert.equal(paidWorkFraction({ status: 'leave', work_day: 1, deduction_day: 0 }), 1);
  assert.equal(paidWorkFraction({ status: 'absent', work_day: 0, deduction_day: 1 }), 0);
  const rates = { daily: 240000, hourly: 30000 };
  const rows = [
    { status: 'leave', work_day: 1 },                          // paid leave, no paid_minutes -> 8h
    { status: 'leave', work_day: 0 },                          // unpaid leave -> 0h
    { status: 'leave', work_day: 1, paid_minutes: 240 },       // 4h
    { status: 'present', work_day: 1, regular_minutes: 300 },  // 5h
    { status: 'present', work_day: 1 },                        // legacy: no hours -> 8h
    { status: 'present', work_day: 1, worked_hours: 11 },      // legacy with OT -> capped 8h
  ];
  assert.equal(attendanceWage(rows, rates, 'hour'), 30000 * (8 + 0 + 4 + 5 + 8 + 8));
  assert.equal(attendanceWage([{ status: 'present', work_day: 1 }], rates, 'day'), 240000);
  assert.equal(status(() => attendanceWage([{ status: 'present', work_day: 1, worked_hours: 'x' }], rates, 'hour')), 422);
});

test('contract validation: every rejection reason and the accepted variants', () => {
  const ok = { kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-12-31', salary: 6000000 };
  assert.equal(status(() => validateContract(ok)), 200);
  const cases = [
    [{ kind: 'x' }, 'kind'], [{ start_date: '2026-02-30' }, 'start'], [{ end_date: '2026-13-01' }, 'end invalid'],
    [{ kind: 'indefinite' }, 'indefinite with end'], [{ end_date: null }, 'end required'], [{ end_date: '2025-12-31' }, 'end before start'],
    [{ end_date: '2029-02-01' }, '> 36 months'], [{ kind: 'short_term', end_date: '2026-02-01' }, 'short term >= 1 month'],
    [{ salary: 0 }, 'salary'], [{ salary: 'abc' }, 'salary NaN'], [{ pay_unit: 'week' }, 'pay unit'],
    [{ kind: 'probation', end_date: '2026-01-20' }, 'probation grade missing'],
    [{ kind: 'probation', probation_grade: 'vocational', end_date: '2026-02-15', official_salary: 6000000 }, 'probation too long'],
    [{ kind: 'probation', probation_grade: 'other', end_date: '2026-01-10', official_salary: 6000000 }, 'other > 6 calendar days'],
    [{ kind: 'probation', probation_grade: 'degree', end_date: '2026-01-31', official_salary: 8000000 }, 'probation < 85%'],
    [{ kind: 'probation', probation_grade: 'degree', end_date: '2026-01-31' }, 'official salary missing'],
    [{ work_type: 'seasonal' }, 'work type'], [{ allowances: 'x' }, 'allowances not array'],
    [{ allowances: Array.from({ length: 21 }, () => ({ name: 'a', amount: 1 })) }, '> 20 allowances'],
    [{ allowances: [{ name: ' ', amount: 1 }] }, 'allowance name'], [{ allowances: [{ name: 'a', amount: -1 }] }, 'allowance amount'],
    [{ allowances: [{ name: 'a', amount: 1, insurable: 'yes' }] }, 'insurable flag'], [{ allowances: [null] }, 'null allowance'],
    [{ standard_days: 0 }, 'std 0'], [{ standard_days: 32 }, 'std 32'], [{ standard_days: 'x' }, 'std NaN'],
    [{ work_days: [] }, 'empty week'], [{ work_days: [7] }, 'day 7'], [{ work_days: 'mon' }, 'week not array'], [{ work_days: [1.5] }, 'fraction'],
  ];
  for (const [patch, why] of cases) assert.equal(status(() => validateContract({ ...ok, ...patch })), 422, why);
  for (const patch of [{ kind: 'indefinite', end_date: null }, { kind: 'short_term', end_date: '2026-01-20' }, { pay_unit: 'hour' },
    { kind: 'probation', probation_grade: 'degree', end_date: '2026-02-28', salary: 5100000, official_salary: 6000000 },
    { kind: 'probation', probation_grade: 'other', end_date: '2026-01-06', salary: 6000000, official_salary: 6000000 },
    { work_type: 'part_time', allowances: [{ name: 'Ăn trưa', amount: 730000, insurable: false }], standard_days: 22, work_days: [1, 2, 3, 4, 5] }])
    assert.equal(status(() => validateContract({ ...ok, ...patch })), 200, JSON.stringify(patch));
  assert.equal(contractLastDate({ end_date: '2026-06-30', status: 'terminated', terminated_on: '2026-03-31' }), '2026-03-31');
  assert.equal(hasContractMonths({ start_date: '2026-01-01', end_date: '2026-01-31' }, 1), true);
  assert.equal(hasContractMonths({ start_date: '2026-01-01', end_date: '2026-01-30' }, 1), false);
  const fixed = [{ id: 1, employee_id: 5, kind: 'fixed_term', start_date: '2024-01-01', end_date: '2024-12-31' },
    { id: 2, employee_id: 5, kind: 'fixed_term', start_date: '2025-01-01', end_date: '2025-12-31' },
    { id: 3, employee_id: 5, kind: 'fixed_term', is_seasonal: true, start_date: '2026-01-01', end_date: '2026-03-31' }];
  assert.equal(consecutiveFixedTerms(fixed, 5), 3, 'seasonal fixed-term contracts count');
  assert.equal(consecutiveFixedTerms(fixed, 6), 0);
});

test('PIT finalization: residency basis and every eligibility/outcome branch', () => {
  assert.deepEqual(determineResidency(), { status: 'unknown', reasons: ['missing_basis'] });
  assert.equal(determineResidency({ days_present: 183 }).status, 'resident');
  assert.deepEqual(determineResidency({ permanent_residence: true }).reasons, ['permanent_residence']);
  assert.deepEqual(determineResidency({ lease_days: 200 }).reasons, ['lease_183_days']);
  assert.equal(determineResidency({ days_present: 100, lease_days: 0 }).status, 'nonresident');
  assert.equal(determineResidency({ permanent_residence: false }).status, 'nonresident');
  const taxPolicy = { personal_deduction: 15500000, dependent_deduction: 6200000, brackets: [[10000000, 0.05], [30000000, 0.1], [60000000, 0.2], [100000000, 0.3], [null, 0.35]] };
  assert.equal(status(() => finalizePIT({ year: 2026, employee: { id: 1 }, taxPolicy: { brackets: [[1, 0.1]] } })), 422);
  assert.equal(status(() => finalizePIT({ year: 2026, employee: { id: 1 } })), 422);
  const employee = { id: 1, code: 'NV1', status: 'active', dependents: 1 };
  const contracts = [{ employee_id: 1, kind: 'indefinite', start_date: '2025-01-01', end_date: null }];
  const line = (month, extra = {}) => ({ employee_id: 1, year: 2026, month, gross: 40000000, bhxh: 0, bhyt: 0, bhtn: 0, tax: 1000000, snapshot: {}, ...extra });
  const lines = Array.from({ length: 12 }, (_, i) => line(i + 1));
  // payment date decides the year: December 2025 paid in January 2026 counts for 2026; December 2026 paid in 2027 does not.
  lines.push({ ...line(12), run: { year: 2025, month: 12, payment_date: '2026-01-10' } });
  lines.push({ ...line(12), run: { year: 2026, month: 12, payment_date: '2027-01-10' } });
  const r = finalizePIT({ year: 2026, employee, contracts, lines, taxPolicy, declaration: { authorize_company: true } });
  assert.equal(r.gross, 13 * 40000000); assert.equal(r.months, 13); assert.equal(r.eligible_company_finalization, true);
  assert.equal(r.dependant_months, 13, 'dependants x months when not declared');
  assert.ok(['pay_more', 'refund', 'nil'].includes(r.outcome));
  const nil = finalizePIT({ year: 2026, employee, contracts, lines: [], taxPolicy, declaration: { authorize_company: true, dependent_months: 0 } });
  assert.equal(nil.outcome, 'nil'); assert.equal(nil.annual_tax, 0);
  const refund = finalizePIT({ year: 2026, employee, contracts, lines: [line(1, { gross: 1000000, tax: 50000 })], taxPolicy, declaration: { authorize_company: true } });
  assert.equal(refund.outcome, 'refund'); assert.equal(refund.difference, -50000);
  const more = finalizePIT({ year: 2026, employee, contracts, lines: [line(1, { gross: 900000000, tax: 0, bhxh: 1, snapshot: { ot_tax_exempt: 1, deductions: { insurance_reconciliation: 1 } } })], taxPolicy, declaration: { authorize_company: true } });
  assert.equal(more.outcome, 'pay_more'); assert.equal(more.exempt, 1); assert.equal(more.insurance, 2);
  const blocked = finalizePIT({ year: 2026, employee: { ...employee, status: 'resigned', resigned_on: '2026-10-31' },
    contracts: [{ employee_id: 1, kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-02-15' }],
    lines: [line(1, { snapshot: { tax_mode: 'flat' } })], taxPolicy,
    declaration: { has_other_income: true, other_income_avg_monthly: 20000000, joined_from_other_employer: true } });
  assert.equal(blocked.outcome, 'self_finalize_or_review');
  assert.deepEqual(blocked.reasons, ['no_contract_3_months', 'not_working_at_finalization', 'no_authorization', 'other_income_not_qualifying', 'income_from_previous_employer', 'flat_withholding_only']);
  const qualifying = finalizePIT({ year: 2026, employee, contracts, lines: [], taxPolicy,
    declaration: { authorize_company: true, has_other_income: true, other_income_avg_monthly: 9000000, other_income_withheld_10: true, joined_from_other_employer: true, transfer_by_reorganization: true } });
  assert.deepEqual(qualifying.reasons, []);
  const probationOnly = finalizePIT({ year: 2026, employee, contracts: [{ employee_id: 1, kind: 'probation', start_date: '2026-01-01', end_date: '2026-06-30' }], lines: [], taxPolicy: { brackets: taxPolicy.brackets }, declaration: { authorize_company: true } });
  assert.ok(probationOnly.reasons.includes('no_contract_3_months')); assert.equal(probationOnly.personal_deduction, 0);
  const nr = finalizePIT({ year: 2026, employee: { ...employee, tax_residency: 'nonresident' }, lines, taxPolicy });
  assert.equal(nr.outcome, 'not_applicable'); assert.equal(nr.eligible_company_finalization, false);
});

test('periods helpers: entitlement by service, period keys across the 26th', () => {
  assert.equal(annualLeaveEntitlement({}, 2026), 12);
  assert.equal(annualLeaveEntitlement({ hired_on: '2015-06-01' }, 2026), 14);
  assert.equal(annualLeaveEntitlement({ hired_on: '2027-01-01' }, 2026), 0, 'not employed in 2026 (Điều 66 NĐ 145/2020)');
  assert.deepEqual(periodKeyOf('2026-01-26'), { year: 2026, month: 2 });
  assert.deepEqual(periodKeyOf('2026-12-26'), { year: 2027, month: 1 });
  assert.equal(periodsBetween({ year: 2026, month: 11 }, { year: 2027, month: 2 }).length, 4);
});

test('annual leave base 12/14/16 by job group (BLLĐ Điều 113), invalid base falls back to 12', () => {
  assert.equal(annualLeaveEntitlement({ annual_leave_base: 14 }, 2026), 14);
  assert.equal(annualLeaveEntitlement({ annual_leave_base: 16, hired_on: '2016-01-01' }, 2026), 18);
  assert.equal(annualLeaveEntitlement({ annual_leave_base: 13 }, 2026), 12);
});
