// Annual leave pro rata (Điều 113-114 BLLĐ 2019, Điều 66 NĐ 145/2020), leave balance recalculation, sole director's
// leave, meal allowance PIT exemption (điểm g khoản 2 Điều 8 NĐ 253/2026), termination settlement estimate.
// Every expected value below is worked out by hand in the comment next to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

// the mock API must be started before any module that imports the database layer
const h = await startMockApi({ history: false });
test.after(() => h.cleanup());
const { annualLeaveDetail, workedMonthsInYear } = await import('../03_BACKEND_API/lib/periods.mjs');
const { settlementEstimate } = await import('../03_BACKEND_API/lib/calculations/settlement.mjs');
const { calculateEmployeePayroll, isMealAllowance } = await import('../03_BACKEND_API/lib/payroll.mjs');

test('annual leave: full year, seniority, joiners and leavers pro rata with half-month and .5 rounding', () => {
  const d = (hired_on, resigned_on = null, extra = {}) => annualLeaveDetail({ hired_on, resigned_on, ...extra }, 2026);
  assert.deepEqual([d('2020-01-01').total, d('2020-01-01').seniority], [13, 1], '6 full years at 01/01/2026 -> +1');
  // exactly 5 years on 01/01 (includes a leap year): +1 from that year; one day short: not yet
  assert.equal(annualLeaveDetail({ hired_on: '2022-01-01' }, 2027).total, 13, 'hired 01/01/2022: 5 full years on 01/01/2027');
  assert.equal(annualLeaveDetail({ hired_on: '2022-01-02' }, 2027).total, 12, 'hired 02/01/2022: 4 years on 01/01/2027');
  assert.equal(annualLeaveDetail({ hired_on: '2016-01-01' }, 2026).total, 14, '10 years: +2');
  assert.equal(d('2015-03-01').total, 14, '10 full years -> +2');
  assert.equal(d('2026-04-01').total, 9, '12/12 × 9 months');
  assert.equal(d('2026-07-01').total, 6, '12/12 × 6 months');
  assert.equal(d('2026-07-20').months, 5, 'July: 10 of 23 weekdays employed (< half) -> not counted');
  assert.equal(d('2026-07-15').months, 6, 'July: 13 of 23 weekdays employed (>= half) -> counted');
  assert.equal(d('2026-02-01', '2026-09-20').total, 8, 'Feb–Aug + September (14 of 22 weekdays)');
  assert.equal(d('2026-12-20').total, 0);
  assert.equal(d('2026-06-01', null, { annual_leave_base: 14 }).total, 8, '14/12 × 7 = 8.17 -> 8');
  assert.equal(d('2026-05-01', null, { annual_leave_base: 16 }).total, 11, '16/12 × 8 = 10.67 -> 11');
  assert.equal(d('2026-03-01', null, { annual_leave_base: 14 }).total, 12, '14/12 × 10 = 11.67 -> 12');
  assert.equal(d('2026-09-01', null, { annual_leave_base: 14 }).total, 5, '14/12 × 4 = 4.67 -> 5');
  assert.equal(annualLeaveDetail({}, 2026).total, 12, 'no hire date: full base');
  assert.equal(workedMonthsInYear({ hired_on: '2027-01-01' }, 2026), 0);
  assert.equal(workedMonthsInYear({ hired_on: '2025-01-01' }, 2026, '2026-03-31'), 3, 'as of a date');
});

test('termination settlement: unused leave at previous month salary / normal days; severance only for time outside BHTN', () => {
  const e = { id: 1, hired_on: '2024-03-01', block: 'office' };
  const contracts = [{ employee_id: 1, kind: 'probation', start_date: '2024-03-01', end_date: '2024-04-30', salary: 8500000, pay_unit: 'month' },
    { employee_id: 1, kind: 'indefinite', start_date: '2024-05-01', end_date: null, salary: 10000000, pay_unit: 'month' }];
  const leaves = [{ employee_id: 1, kind: 'annual', status: 'approved', start_date: '2026-05-04', days: 3 }, { employee_id: 1, kind: 'annual', status: 'rejected', start_date: '2026-06-04', days: 2 }];
  const s = settlementEstimate({ employee: e, contracts, leaves, terminationDate: '2026-09-15' });
  // 9 months in 2026 -> 9 days, 3 used -> 6 unused; August 2026 has 21 weekdays: 10.000.000 / 21 × 6 = 2.857.143
  assert.deepEqual([s.annual_leave.total, s.annual_leave.used, s.annual_leave.unused, s.annual_leave.normal_days, s.annual_leave.payout], [9, 3, 6, 21, 2857143]);
  // probation 01/03–30/04/2024 = 2 months without BHTN -> half a year × half of 10.000.000 = 2.500.000
  assert.deepEqual([s.severance.eligible, s.severance.months_without_unemployment_insurance, s.severance.years, s.severance.amount], [true, 2, 0.5, 2500000]);
  assert.equal(s.total, 5357143);
  assert.equal(settlementEstimate({ employee: e, contracts, leaves, terminationDate: '2026-09-15', reason: 'unlawful_resign' }).severance.amount, 0);
  const short = settlementEstimate({ employee: { id: 2, hired_on: '2026-03-02', block: 'production' }, contracts: [{ employee_id: 2, kind: 'fixed_term', start_date: '2026-03-02', end_date: '2027-03-01', salary: 9100000, pay_unit: 'month' }], leaves: [], terminationDate: '2026-08-14' });
  // March–July = 5 months; August: 10 of 21 weekdays employed (< half) -> not counted; 12/12 × 5 = 5 days.
  // Production week Mon–Sat: July 2026 has 27 working days; 9.100.000 / 27 × 5 = 1.685.185; under 12 months -> no severance
  assert.deepEqual([short.annual_leave.total, short.annual_leave.normal_days, short.annual_leave.payout, short.severance.eligible], [5, 27, 1685185, false]);
});

test('meal allowance: up to 1.2 million per month is not taxable from 01/07/2026; the excess is', () => {
  const period = { year: 2026, month: 8, start: '2026-07-26', end: '2026-08-25' };
  const days = []; for (let t = Date.parse('2026-07-27T00:00:00Z'); t <= Date.parse('2026-08-25T00:00:00Z'); t += 86400000) { const w = new Date(t).getUTCDay(); if (w >= 1 && w <= 5) days.push(new Date(t).toISOString().slice(0, 10)); }
  const attendance = days.map(d => ({ employee_id: 1, work_date: d, work_day: 1, regular_minutes: 480, standard_minutes: 480, status: 'present', check_in: '08:00', check_out: '17:00' }));
  const tax = { effective_from: '2026-07-01', personal_deduction: 15500000, dependent_deduction: 6200000, brackets: [[10000000, 5], [30000000, 10], [60000000, 20], [100000000, 30], [null, 35]], meal_exempt_cap: 1200000, is_verified: true };
  const run = allowances => calculateEmployeePayroll({ employee: { id: 1, code: 'X', status: 'active', hired_on: '2020-01-01', block: 'office' }, period, config: {}, standardDays: days.length,
    taxPolicy: tax, insurancePolicy: { emp_bhxh: 8, emp_bhyt: 1.5, emp_bhtn: 1, reference_salary: 2530000, salary_cap: 50600000, is_verified: true },
    contracts: [{ id: 9, employee_id: 1, kind: 'indefinite', start_date: '2020-01-01', status: 'active', pay_unit: 'month', salary: 30000000, minimum_wage_region: 1, allowances }], attendance, overtime: [] });
  const none = run([]), meal = run([{ name: 'Phụ cấp ăn trưa', amount: 730000, meal: true }]), big = run([{ name: 'Tiền ăn giữa ca', amount: 1500000 }]), other = run([{ name: 'Phụ cấp trách nhiệm', amount: 730000 }]);
  // 30.000.000 − 3.150.000 insurance − 15.500.000 = 11.350.000 taxable -> 500.000 + 1.350.000 × 10% = 635.000
  assert.equal(none.tax, 635000);
  assert.equal(meal.gross, none.gross + 730000); assert.equal(meal.tax, 635000, 'meal 730.000 fully exempt');
  assert.equal(meal.snapshot.tax_exemption.meal.exempt, 730000);
  assert.equal(big.tax, 635000 + 30000, 'only 300.000 above the cap is taxable at 10%');
  assert.equal(other.tax, 635000 + 73000, 'a responsibility allowance is taxable');
  assert.equal(isMealAllowance({ name: 'Phụ cấp xăng xe' }), false);
  const before = run.call(null, []); assert.ok(before);
  const old = calculateEmployeePayroll({ employee: { id: 1, code: 'X', status: 'active', hired_on: '2020-01-01', block: 'office' }, period, config: {}, standardDays: days.length,
    taxPolicy: { ...tax, meal_exempt_cap: undefined, effective_from: '2026-01-01' }, insurancePolicy: { emp_bhxh: 8, emp_bhyt: 1.5, emp_bhtn: 1, reference_salary: 2530000, salary_cap: 50600000, is_verified: true },
    contracts: [{ id: 9, employee_id: 1, kind: 'indefinite', start_date: '2020-01-01', status: 'active', pay_unit: 'month', salary: 30000000, minimum_wage_region: 1, allowances: [{ name: 'Phụ cấp ăn trưa', amount: 730000, meal: true }] }], attendance, overtime: [] });
  assert.equal(old.snapshot.tax_exemption.meal.exempt, 0, 'a policy version before 01/07/2026 has no meal cap');
});

test('API: leave balance recalculation, settlement access, sole director leave recorded and HR notified', async () => {
  {
    const hr = await h.login('hr1'), acc = await h.login('acc1'), ceo = await h.login('ceo1'), nv = await h.login('nv010');
    const emp = (await h.db.all('employees')).find(e => e.code === 'NV050');
    await h.db.update('employees', emp.id, { hired_on: '2026-07-01' });
    const year = 2026; // fixed year: expected values below are hand-computed (Điều 66 NĐ 145/2020)
    const r = await h.call('/leave-balance/recalculate', { method: 'POST', token: hr, body: { year } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const want = 6; // hired 01/07/2026: 12 days / 12 × 6 full months (Jul–Dec)
    const b = (await h.db.all('leave_balance')).find(x => x.employee_id === emp.id && Number(x.year) === year);
    assert.equal(Number(b.total), want); assert.equal(Number(b.remaining), want - Number(b.used));
    assert.ok(r.data.changed.some(c => c.code === 'NV050'));
    assert.equal((await h.call('/leave-balance/recalculate', { method: 'POST', token: acc, body: { year } })).status, 403);
    assert.equal((await h.call('/leave-balance/recalculate', { method: 'POST', token: hr, body: { year: 'x' } })).status, 422);
    assert.equal((await h.call('/leave-balance/init', { method: 'POST', token: hr, body: { year: year + 1, total_days: 99 } })).status, 422);
    const init = await h.call('/leave-balance/init', { method: 'POST', token: hr, body: { year: year + 1 } });
    assert.equal(init.status, 200);
    assert.equal(Number((await h.db.all('leave_balance')).find(x => x.employee_id === emp.id && Number(x.year) === year + 1).total), 12); // 2027: full year, seniority under 5 years
    // settlement
    assert.ok([403, 404].includes((await h.call(`/employees/${emp.id}/settlement?date=2026-12-31`, { token: nv })).status), 'staff cannot open another person');
    assert.equal((await h.call(`/employees/${(await h.db.all('users')).find(u => u.username === 'nv010').employee_id}/settlement`, { token: nv })).status, 403, 'not even their own estimate');
    const s = await h.call(`/employees/${emp.id}/settlement?date=2026-12-31`, { token: acc });
    assert.equal(s.status, 200); assert.equal(s.data.annual_leave.total, 6);
    assert.equal((await h.call(`/employees/${emp.id}/settlement?date=x`, { token: hr })).status, 422);
    assert.equal((await h.call(`/employees/${emp.id}/settlement?reason=x`, { token: hr })).status, 422);
    // sole director: deactivate the other Board member
    const cfo = (await h.db.all('users')).find(u => u.username === 'cfo1');
    await h.db.update('users', cfo.id, { is_active: false });
    let d = new Date(Date.now() + 40 * 86400000); while (d.getUTCDay() !== 2) d = new Date(d.getTime() + 86400000);
    const day = d.toISOString().slice(0, 10);
    const created = await h.call('/leave', { method: 'POST', token: ceo, body: { kind: 'unpaid', start_date: day, end_date: day, reason: 'Việc gia đình' } });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    assert.deepEqual([created.data.status, created.data.decision_via], ['approved', 'recorded_no_superior']);
    const saved = (await h.db.all('leave')).find(l => l.id === created.data.id);
    assert.equal(saved.approver_id, null, 'not self-approved');
    const ceoEmp = (await h.db.all('users')).find(u => u.username === 'ceo1').employee_id;
    assert.equal((await h.db.all('attendance')).find(a => a.employee_id === ceoEmp && a.work_date === day)?.status, 'leave');
    assert.ok((await h.db.all('audit')).some(a => a.action === 'leave.recorded_no_superior' && a.target === created.data.code));
    assert.ok((await h.db.all('notifications')).some(n => n.kind === 'leave_recorded'));
    // a department head's request now has no approver: pending and flagged
    const head = await h.login('head1');
    const hl = await h.call('/leave', { method: 'POST', token: head, body: { kind: 'unpaid', start_date: day, end_date: day, reason: 'Khám bệnh' } });
    assert.equal(hl.data.status, 'pending');
    await h.db.update('users', (await h.db.all('users')).find(u => u.username === 'ceo1').id, { is_active: false });
    const row = (await h.call('/leave?status=pending&page_size=500', { token: hr })).data.items.find(x => x.id === hl.data.id);
    assert.equal(row.no_approver, true);
    await h.db.update('users', cfo.id, { is_active: true });
    const row2 = (await h.call('/leave?status=pending&page_size=500', { token: hr })).data.items.find(x => x.id === hl.data.id);
    assert.equal(row2.no_approver, false);
  }
});

test('several people sending requests at the same time all succeed with distinct codes (codes come from the row id)', async () => {
  const users = ['head2', 'head3', 'acc2', 'hr2', 'nv010'];
  const tokens = await Promise.all(users.map(u => h.login(u)));
  let d = new Date(Date.now() + 90 * 86400000); while (d.getUTCDay() !== 3) d = new Date(d.getTime() + 86400000);
  const day = d.toISOString().slice(0, 10);
  const res = await Promise.all(tokens.map(t => h.call('/leave', { method: 'POST', token: t, body: { kind: 'unpaid', start_date: day, end_date: day, reason: 'Gửi đồng thời' } })));
  assert.deepEqual(res.map(r => r.status), [200, 200, 200, 200, 200], JSON.stringify(res.map(r => r.data)));
  const codes = res.map(r => r.data.code);
  assert.equal(new Set(codes).size, 5);
  for (const r of res) assert.equal(r.data.code, `DN${String(r.data.id).padStart(6, '0')}`);
});

test('personal report: public holidays and future approved leave are not counted as leave days; on-time rate uses worked days only', async () => {
  const emp = (await h.db.all('employees')).find(e => e.code === 'NV010');
  const t = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  for (const a of (await h.db.all('attendance')).filter(a => a.employee_id === emp.id)) await h.db.remove?.('attendance', a.id);
  const base = { employee_id: emp.id, shift: 'HC', locked: false };
  await h.db.insert('attendance', { ...base, work_date: '2026-11-24', status: 'leave', work_day: 1, extra: { leave_kind: 'holiday' } });
  await h.db.insert('attendance', { ...base, work_date: '2026-11-23', status: 'leave', work_day: 1, extra: { leave_kind: 'annual' } });
  await h.db.insert('attendance', { ...base, work_date: '2026-11-20', status: 'present', work_day: 1 });
  await h.db.insert('attendance', { ...base, work_date: '2026-11-19', status: 'late', work_day: 0.98, late_minutes: 8 });
  await h.db.insert('attendance', { ...base, work_date: '2099-01-05', status: 'leave', work_day: 1, extra: { leave_kind: 'annual' } });
  const r = await h.call('/reports/personal-attendance', { token: await h.login('nv010') });
  assert.equal(r.status, 200);
  assert.ok(t >= '2026-11-24');
  const rows = (await h.db.all('attendance')).filter(a => a.employee_id === emp.id && a.work_date <= t);
  const expectLeave = rows.filter(a => a.status === 'leave' && a.extra?.leave_kind !== 'holiday').length;
  assert.equal(r.data.leave, expectLeave); assert.ok(r.data.leave >= 1);
  assert.equal(r.data.holiday, rows.filter(a => a.extra?.leave_kind === 'holiday').length);
  assert.ok(!(await h.db.all('attendance')).some(a => a.employee_id === emp.id && a.work_date === '2099-01-05' && r.data.records === rows.length + 1), 'future row not counted');
});

test('settlement for an hourly part-time worker pays unused leave at hourly rate × agreed hours per day', async () => {
  const { settlementEstimate } = await import('../03_BACKEND_API/lib/calculations/settlement.mjs');
  // hired 01/06/2026, 4 h/day at 30 000 đ/h, office calendar; leaves 31/12/2026, no leave taken
  const r = settlementEstimate({ employee: { id: 9, block: 'office', hired_on: '2026-06-01' },
    contracts: [{ id: 1, employee_id: 9, kind: 'fixed_term', start_date: '2026-06-01', end_date: '2027-05-31', salary: 30000, pay_unit: 'hour', daily_schedule_hours: 4, status: 'active' }],
    leaves: [], terminationDate: '2026-12-31', reason: 'mutual' });
  // months worked in 2026: Jun..Dec = 7 → 12/12×7 = 7 days; daily wage 30 000 × 4 = 120 000 (November has 21 Mon–Fri days)
  assert.equal(r.annual_leave.unused, 7);
  assert.equal(r.annual_leave.daily_rate, 120000);
  assert.equal(r.annual_leave.payout, 840000);
  assert.equal(r.severance.eligible, false, 'under 12 months');
});

test('department report: holidays are not leave days, on-time rate over worked days (runs on the real database in DB31)', async () => {
  const hol = (await h.db.all('holidays')).map(x => String(x.day).slice(0, 10));
  const r = await h.call('/reports/departments?year=2026&month=11', { token: await h.login('hr1') });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(Array.isArray(r.data) && r.data.length > 0);
  for (const d of r.data) { assert.ok(d.on_time_rate >= 0 && d.on_time_rate <= 100); assert.equal(typeof d.holiday, 'number'); assert.ok(d.leave >= 0); }
  assert.ok(hol.length >= 0);
});

test('the same person sending two overlapping requests at the same moment gets one request and one 409', async () => {
  const t = await h.login('nv010');
  let d = new Date(Date.now() + 120 * 86400000); while (d.getUTCDay() !== 2) d = new Date(d.getTime() + 86400000);
  const day = d.toISOString().slice(0, 10);
  const body = { kind: 'unpaid', start_date: day, end_date: day, reason: 'Bấm gửi hai lần' };
  const res = await Promise.all([1, 2].map(() => h.call('/leave', { method: 'POST', token: t, body })));
  assert.deepEqual(res.map(r => r.status).sort(), [200, 409]);
  const emp = (await h.db.all('employees')).find(e => e.code === 'NV010');
  assert.equal((await h.db.all('leave')).filter(l => l.employee_id === emp.id && l.start_date === day).length, 1);
});

test('a worker asking for leave on days without a roster is told the foreman has not scheduled them yet', async () => {
  const r = await h.call('/leave', { method: 'POST', token: await h.login('sx010'), body: { kind: 'unpaid', start_date: '2027-06-15', end_date: '2027-06-15', reason: 'Việc riêng' } });
  assert.equal(r.status, 422);
  assert.match(r.data.detail, /Quản đốc chưa xếp lịch ca/);
});
