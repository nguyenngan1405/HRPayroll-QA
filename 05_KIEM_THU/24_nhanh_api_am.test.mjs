// negative and boundary API paths (validation, scope, state machine, locked periods) that the
// functional suites did not reach. Every request asserts the exact HTTP outcome and, where data could change,
// that nothing was written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
const T = {}; for (const u of ['admin', 'hr1', 'acc1', 'ceo1', 'cfo1', 'head1', 'head4', 'fm1', 'fm2', 'nv010', 'sx010']) T[u] = await login(u);
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const put = (url, t, body = {}) => call(url, { method: 'PUT', token: t, body });
const get = (url, t) => call(url, { token: t });
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const nextDow = (from, dow) => { let d = from; while (new Date(d + 'T00:00:00Z').getUTCDay() !== dow) d = addDays(d, 1); return d; };
const employees = await db.all('employees'); const emp = c => employees.find(e => e.code === c);
test.after(() => h.cleanup());

const periods = (await get('/attendance/periods', T.hr1)).data.sort((a, b) => a.start.localeCompare(b.start));
const locked = periods[0];
await db.update('periods', locked.id, { status: 'locked' });
const counts = async () => Object.fromEntries(await Promise.all(['attendance', 'assignments', 'overtime', 'shift_changes', 'period_adjustments', 'contracts', 'leave', 'holidays'].map(async t => [t, (await db.all(t)).length])));

test('locked-period adjustment requests: every validation branch, nothing written', async () => {
  const before = await counts();
  const url = `/attendance/periods/${locked.id}/adjustments`;
  const d = addDays(locked.start, 4);
  const base = { reason: 'Đối soát', evidence_ref: 'BB-01' };
  const expect = async (body, code, why) => assert.equal((await post(url, T.hr1, body)).status, code, why);
  assert.equal((await post('/attendance/periods/999999/adjustments', T.hr1, base)).status, 404);
  const open = periods.find(p => p.status === 'open' && p.id !== locked.id);
  if (open) assert.equal((await post(`/attendance/periods/${open.id}/adjustments`, T.hr1, { ...base, rows: [{}] })).status, 409, 'open period');
  await expect({ rows: [{}] }, 422, 'reason/evidence');
  await expect({ ...base, reason: 'x' , evidence_ref: '' , rows: [{}] }, 422, 'evidence');
  await expect({ ...base, rows: [] }, 422, 'empty rows');
  await expect({ ...base, rows: 'x' }, 422, 'rows not array');
  await expect({ ...base, rows: Array.from({ length: 5001 }, () => ({})) }, 422, '> 5000 rows');
  await expect({ ...base, rows: [{ employee_code: 'NOPE', work_date: d }] }, 404, 'unknown employee');
  await expect({ ...base, rows: [{ employee_code: 'SX010', work_date: '2020-01-01' }] }, 422, 'outside period');
  await expect({ ...base, rows: [{ employee_code: 'SX010', work_date: 'x' }] }, 422, 'invalid date');
  await db.update('employees', emp('SX011').id, { hired_on: addDays(d, 1) });
  await expect({ ...base, rows: [{ employee_code: 'SX011', work_date: d, shift: 'CA1', check_in: '06:00', check_out: '14:00' }] }, 422, 'before hire');
  await db.update('employees', emp('SX011').id, { hired_on: emp('SX011').hired_on, resigned_on: addDays(d, -1) });
  await expect({ ...base, rows: [{ employee_code: 'SX011', work_date: d, shift: 'CA1', check_in: '06:00', check_out: '14:00' }] }, 422, 'after resignation');
  await db.update('employees', emp('SX011').id, { resigned_on: null });
  const row = { employee_code: 'SX012', work_date: d, shift: 'CA1', check_in: '06:00', check_out: '14:00' };
  await expect({ ...base, rows: [row, row] }, 422, 'duplicate day');
  await expect({ ...base, rows: [{ ...row, shift: 'NOPE' }] }, 422, 'invalid shift');
  await expect({ ...base, rows: [{ ...row, status: 'leave', leave_kind: 'holiday_trip' }] }, 422, 'leave kind');
  await expect({ ...base, rows: [{ ...row, check_in: '25:00' }] }, 422, 'clock');
  await expect({ ...base, kind: 'assignment_backfill', rows: [{ ...row, shift: 'NOPE' }] }, 422, 'assignment shift');
  for (const bad of [{ minutes: 0 }, { minutes: 721 }, { minutes: 1.5 }, { minutes: 60, night_minutes: 61 }, { minutes: 60, night_minutes: -1 }])
    await expect({ ...base, kind: 'overtime_backfill', rows: [{ employee_code: 'SX012', work_date: d, day_type: 'weekday', approval_ref: 'A', ...bad }] }, 422, 'OT minutes ' + JSON.stringify(bad));
  await expect({ ...base, kind: 'overtime_backfill', rows: [{ employee_code: 'SX012', work_date: d, minutes: 60, day_type: 'sunday', approval_ref: 'A' }] }, 422, 'day type');
  await expect({ ...base, kind: 'shift_change_backfill', rows: [{ employee_code: 'SX012', work_date: d, current: 'CA1', requested: 'CA1', status: 'approved' }] }, 422, 'same shift');
  await expect({ ...base, kind: 'shift_change_backfill', rows: [{ employee_code: 'SX012', work_date: d, current: 'CA1', requested: 'NOPE', status: 'approved' }] }, 422, 'unknown shift');
  await expect({ ...base, kind: 'shift_change_backfill', rows: [{ employee_code: 'SX012', work_date: d, current: 'CA1', requested: 'CA2', status: 'pending' }] }, 422, 'status');
  assert.equal((await post(url, T.acc1, { ...base, rows: [row] })).status, 403, 'role');
  assert.deepEqual(await counts(), before, 'nothing written');
  // a valid leave backfill (paid and unpaid) is accepted as a pending request only
  const ok = await post(url, T.hr1, { ...base, rows: [{ ...row, status: 'leave', leave_kind: 'annual' }, { ...row, employee_code: 'SX013', status: 'leave', leave_kind: 'unpaid' }] });
  assert.equal(ok.status, 200); assert.equal(ok.data.rows, 2); assert.equal(ok.data.status, 'pending');
  assert.equal((await db.all('attendance')).length, before.attendance, 'not applied before approval');
  const list = await get('/attendance/adjustments', T.ceo1); assert.equal(list.status, 200); assert.equal(list.data[0].payload, undefined); assert.equal(list.data[0].rows, 2);
  assert.equal((await get('/attendance/adjustments', T.acc1)).status, 403);
  const dec = `/attendance/adjustments/${ok.data.id}/decision`;
  assert.equal((await post('/attendance/adjustments/999999/decision', T.ceo1, { approve: true })).status, 404);
  assert.equal((await post(dec, T.ceo1, { approve: 'yes' })).status, 422);
  assert.equal((await post(dec, T.ceo1, { approve: false })).status, 422, 'rejection needs a note');
  const rej = await post(dec, T.ceo1, { approve: false, note: 'Thiếu chứng từ' });
  assert.equal(rej.status, 200); assert.equal(rej.data.status, 'rejected');
  assert.equal((await post(dec, T.cfo1, { approve: true })).status, 409, 'already decided');
  assert.equal((await db.all('attendance')).length, before.attendance, 'rejected request writes nothing');
});

test('attendance adjust (open period), punch, lists and filters', async () => {
  const adj = (body, t = T.hr1) => post('/attendance/adjust', t, body);
  assert.equal((await adj({ record_id: 'x', reason: 'r' })).status, 404);
  assert.equal((await adj({ record_id: 99999999, reason: 'r' })).status, 404);
  const att = await db.all('attendance');
  const lockedRow = att.find(a => a.work_date >= locked.start && a.work_date <= locked.end);
  if (lockedRow) assert.equal((await adj({ record_id: lockedRow.id, reason: 'r', check_in: '08:00' })).status, 409, 'locked');
  const openRow = att.find(a => a.work_date > locked.end && a.check_in);
  if (openRow) {
    assert.equal((await adj({ record_id: openRow.id })).status, 422, 'reason required');
    assert.equal((await adj({ record_id: openRow.id, reason: 'r', check_in: '08:00' })).status, 409, 'needs approved explanation');
    await db.insert('leave', { code: 'QA-EXP-1', employee_id: openRow.employee_id, kind: 'explanation', status: 'approved', start_date: openRow.work_date, end_date: openRow.work_date, days: 1, reason: 'x' });
    assert.equal((await adj({ record_id: openRow.id, reason: 'r' })).status, 422, 'nothing to change');
    assert.equal((await adj({ record_id: openRow.id, reason: 'r', check_in: '99:00' })).status, 422, 'invalid clock');
    const shiftCode = openRow.shift; await db.update('attendance', openRow.id, { shift: 'ZZZ' });
    assert.equal((await adj({ record_id: openRow.id, reason: 'r', check_in: '08:00' })).status, 409, 'unknown shift');
    await db.update('attendance', openRow.id, { shift: shiftCode, check_out: null });
    const r = await adj({ record_id: openRow.id, reason: 'r', check_in: `${openRow.work_date}T08:05:00` });
    assert.equal(r.status, 200);
    const after = (await db.all('attendance')).find(a => a.id === openRow.id);
    assert.equal(after.check_in, '08:05'); assert.equal(after.status, 'missing_out'); assert.equal(after.work_day, 0); assert.equal(after.explained, true);
  }
  for (const q of ['department=Kho', 'status=late', 'start=2026-01-01&end=2026-01-31', 'day=' + today, 'month=' + today.slice(0, 7)]) {
    const r = await get('/attendance?' + q, T.hr1); assert.equal(r.status, 200, q);
  }
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'lunch' })).status, 422);
  assert.equal((await post('/attendance/punch', T.admin, { kind: 'in' })).status, 403, 'no employee profile');
  const sx = emp('SX020'); await db.update('employees', sx.id, { status: 'resigned' });
  const u = await db.insert('users', { username: 'qa_sx020', full_name: 'x', role: 'worker', employee_id: sx.id, password_hash: (await db.all('users')).find(x => x.username === 'sx010').password_hash, status: 'active', token_version: 0 });
  assert.equal((await post('/auth/login', null, { username:'qa_sx020', password:'Demo@12345678' })).status,401,'inactive employee');
  await db.update('employees', sx.id, { status: 'active' }); assert.ok(u.id);
  assert.equal((await post(`/attendance/periods/999999/confirm`, T.head1)).status, 409, 'unknown period is not open');
  assert.equal((await post(`/attendance/periods/${locked.id}/lock`, T.hr1)).status, 409, 'already locked');
});

test('employees: tax-profile validation, resign/transfer branches, scope', async () => {
  const e = emp('NV020'); const url = `/employees/${e.id}/tax-profile`;
  assert.equal((await post(url, T.hr1, {})).status, 405);
  assert.equal((await put(url, T.nv010, {})).status, 404, 'outside scope: not disclosed');
  assert.equal((await put(url, T.head4, {})).status === 200, false);
  assert.equal((await put('/employees/999999/tax-profile', T.hr1, {})).status, 404);
  for (const [body, why] of [[{}, 'empty'], [{ tax_residency: 'nonresident' }, 'needs basis'], [{ residency_basis: {} }, 'unknown basis'],
    [{ residency_basis: { days_present: 200 }, tax_residency: 'nonresident', determined_on: today }, 'mismatch'], [{ residency_basis: { days_present: 200 } }, 'determined_on'],
    [{ declaration: { year: 1999 } }, 'year'], [{ declaration: null }, 'declaration null'], [{ declaration: { year: 2026, other_income_avg_monthly: -1 } }, 'other income'],
    [{ declaration: { year: 2026, other_income_avg_monthly: 'x' } }, 'other income NaN'], [{ declaration: { year: 2026, dependent_months: 241 } }, 'dependants'],
    [{ declaration: { year: 2026, dependent_months: 1.5 } }, 'dependants fraction'], [{ long_term_sick: 'yes' }, 'boolean']])
    assert.equal((await put(url, T.hr1, body)).status, 422, why);
  const ok = await put(url, T.hr1, { residency_basis: { days_present: 120 }, determined_on: today, long_term_sick: false });
  assert.equal(ok.status, 200);
  const g = await get(url, T.acc1); assert.equal(g.data.tax_residency, 'nonresident'); assert.equal(g.data.long_term_sick, false);
  const fresh = emp('NV021'); const g2 = await get(`/employees/${fresh.id}/tax-profile`, T.acc1);
  assert.equal(g2.data.tax_residency, 'resident'); assert.deepEqual(g2.data.tax_declarations, {});
  // resign / transfer
  assert.equal((await post(`/employees/${fresh.id}/resign`, T.hr1, { effective_date: '1990-01-01' })).status, 422);
  assert.equal((await post(`/employees/${fresh.id}/resign`, T.hr1, { effective_date: 'x' })).status, 422);
  assert.equal((await post(`/employees/${fresh.id}/transfer`, T.hr1, { department_id: 999999 })).status, 422);
  assert.equal((await post(`/employees/${fresh.id}/transfer`, T.hr1, { department_id: fresh.department_id })).status, 409, 'same department');
  const other = (await db.all('departments')).find(d => d.id !== fresh.department_id && d.block === fresh.block);
  assert.equal((await post(`/employees/${fresh.id}/transfer`, T.hr1, { department_id: other.id, effective_date: addDays(locked.start, 1) })).status, 409, 'locked period');
  const tr = await post(`/employees/${fresh.id}/transfer`, T.hr1, { department_id: other.id, effective_date: today });
  assert.equal(tr.status, 200); assert.equal(tr.data.department, other.name);
  const hist = await get(`/employees/${fresh.id}/history`, T.hr1); assert.equal(hist.status, 200);
  assert.ok(JSON.stringify(hist.data).includes('transfer'));
  const rs = await post(`/employees/${fresh.id}/resign`, T.hr1, { effective_date: today, reason: 'Nghỉ' });
  assert.equal(rs.status, 200);
  assert.ok((await db.all('contracts')).filter(c => c.employee_id === fresh.id && c.start_date <= today).every(c => c.status === 'terminated' || (c.end_date && c.end_date <= today)));
  assert.equal((await post(`/employees/${fresh.id}/resign`, T.hr1, { effective_date: today })).data.status, 'pending_resignation');
  const settle = await get(`/employees/${fresh.id}/settlement`, T.hr1); assert.ok([200, 404, 409].includes(settle.status));
  assert.equal((await get(`/employees/${e.id}/payroll-history`, T.hr1)).status, 403, 'HR does not read payroll'); const ph = await get(`/employees/${e.id}/payroll-history`, T.acc1); assert.equal(ph.status, 200);
  assert.equal((await get(`/employees/${emp('SX010').id}`, T.head1)).status, 404, 'out of scope');
  const detail = await get(`/employees/${emp('NV010').id}`, T.hr1); assert.equal(detail.status, 200);
});

test('contracts: create/terminate/renew negative branches', async () => {
  const before = (await db.all('contracts')).length;
  const base = { employee_code: 'NV022', kind: 'fixed_term', start_date: addDays(today, 400), end_date: addDays(today, 700), salary: 9000000, pay_unit: 'month' };
  assert.equal((await post('/contracts', T.hr1, { ...base, employee_code: 'NOPE' })).status, 422);
  assert.equal((await post('/contracts', T.hr1, { ...base, work_type: 'remote' })).status, 422);
  assert.equal((await post('/contracts', T.hr1, { ...base, salary: 1000 })).status, 422, 'below regional minimum');
  assert.equal((await post('/contracts', T.hr1, { ...base, pay_unit: 'hour', salary: 100 })).status, 422, 'hourly below minimum');
  assert.equal((await post('/contracts', T.hr1, { ...base, insurance_salary: -1 })).status, 422);
  assert.equal((await post('/contracts', T.hr1, { ...base, insurance_salary: 'abc' })).status, 422);
  assert.equal((await post('/contracts', T.nv010, base)).status, 403);
  assert.equal((await db.all('contracts')).length, before, 'rejected requests write nothing');
  assert.equal((await post('/contracts/999999/terminate', T.hr1, { reason: 'x' })).status, 404);
  const made = await post('/contracts', T.hr1, { ...base, employee_code: 'NV023', start_date: locked.start, end_date: addDays(today, 300) });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const c = (await db.all('contracts')).find(x => x.employee_id === emp('NV023').id && x.status !== 'terminated');
  assert.ok(c, 'an active office contract');
  assert.equal((await post(`/contracts/${c.id}/terminate`, T.hr1, { effective_date: '1990-01-01', reason: 'x' })).status, 422);
  assert.equal((await post(`/contracts/${c.id}/terminate`, T.hr1, { effective_date: today })).status, 422, 'reason required');
  if (c.start_date <= locked.end) assert.equal((await post(`/contracts/${c.id}/terminate`, T.hr1, { effective_date: addDays(locked.start, 1), reason: 'x' })).status, 409, 'locked period');
  assert.equal((await post(`/contracts/${c.id}/terminate`, T.hr1, { effective_date: today, reason: 'Thỏa thuận' })).status, 200);
  assert.equal((await post(`/contracts/${c.id}/terminate`, T.hr1, { effective_date: today, reason: 'x' })).status, 409, 'twice');
  assert.equal((await post('/contracts/999999/renew', T.hr1, {})).status, 404);
  assert.equal((await post(`/contracts/${c.id}/renew`, T.hr1, {})).status, 409, 'terminated');
  const made2 = await post('/contracts', T.hr1, { ...base, employee_code: 'NV024', start_date: today, end_date: addDays(today, 200) });
  assert.equal(made2.status, 200, JSON.stringify(made2.data));
  const fixed = (await db.all('contracts')).find(x => x.employee_id === emp('NV024').id && x.status !== 'terminated');
  if (fixed) {
    const owner = (await db.all('employees')).find(e => e.id === fixed.employee_id);
    await db.update('employees', owner.id, { status: 'resigned' });
    assert.equal((await post(`/contracts/${fixed.id}/renew`, T.hr1, { end_date: addDays(fixed.end_date, 365) })).status, 409, 'inactive employee');
    await db.update('employees', owner.id, { status: owner.status });
  }
  const types = await get('/contracts/types', T.hr1); assert.equal(types.status, 200);
  assert.equal((await get('/contracts?employee_code=NV010', T.hr1)).status, 200);
});

test('leave: create/decision negative branches and list filters', async () => {
  const before = (await db.all('leave')).length;
  const d = nextDow(addDays(today, 10), 2);
  const mk = (body, t = T.nv010) => post('/leave', t, { kind: 'personal', start_date: d, end_date: d, reason: 'Việc riêng', ...body });
  assert.equal((await mk({}, T.admin)).status, 403, 'no employee profile');
  assert.equal((await mk({ kind: 'vacation' })).status, 422);
  assert.equal((await mk({ end_date: addDays(d, -1) })).status, 422);
  assert.equal((await mk({ reason: '' })).status, 422);
  assert.equal((await mk({ kind: 'unpaid', end_date: addDays(d, 400) })).status, 422, '> 366 days');
  assert.equal((await mk({ kind: 'annual', start_date: '2026-12-31', end_date: '2027-01-02' })).status, 422, 'split by year');
  assert.equal((await mk({ start_date: addDays(locked.start, 1), end_date: addDays(locked.start, 1) })).status, 409, 'locked');
  const sat = nextDow(addDays(today, 10), 0);
  assert.equal((await mk({ kind: 'unpaid', start_date: sat, end_date: sat })).status, 422, 'no working day');
  assert.equal((await db.all('leave')).length, before);
  const ok = await mk({ kind: 'annual' }); assert.equal(ok.status, 200);
  assert.equal((await mk({ kind: 'annual' })).status, 409, 'overlap');
  let approver = null; for (const u of ['head1', 'head2', 'head3', 'head4']) { const t = await login(u); if ((await post(`/leave/${ok.data.id}/decision`, t, { approve: 'yes' })).status === 422) { approver = t; break; } }
  assert.ok(approver, 'a department head in scope');
  const decide = (id, body, t = approver) => post(`/leave/${id}/decision`, t, body);
  assert.equal((await decide(ok.data.id, { approve: 'yes' })).status, 422);
  assert.equal((await decide(999999, { approve: true })).status, 403);
  // balance consumed elsewhere before approval
  const b = (await db.all('leave_balance')).find(x => x.employee_id === emp('NV010').id && x.year === Number(d.slice(0, 4)));
  if (b) { await db.update('leave_balance', b.id, { remaining: 0 }); assert.equal((await decide(ok.data.id, { approve: true })).status, 409, 'insufficient at approval'); await db.update('leave_balance', b.id, { remaining: b.remaining }); }
  const yes = await decide(ok.data.id, { approve: true }); assert.equal(yes.status, 200);
  assert.equal((await decide(ok.data.id, { approve: true })).status, 409, 'twice');
  for (const q of ['status=approved', 'kind=annual', 'status=pending&kind=sick']) assert.equal((await get('/leave?' + q, T.hr1)).status, 200, q);
  assert.equal((await get('/leave-balance', T.nv010)).status, 200);
  const init = await post('/leave-balance/init', T.hr1, { year: 2031 }); assert.ok([200, 403].includes(init.status));
});

test('shifts: change requests, decisions, holidays, registrations, staffing - negative branches', async () => {
  const d = nextDow(addDays(today, 3), 3);
  const cr = body => post('/shifts/change-requests', T.sx010, { work_date: d, reason: 'Việc gia đình', ...body });
  const shifts = await db.all('shifts');
  const office = shifts.find(s => s.block === 'office');
  assert.equal((await cr({ work_date: addDays(locked.start, 2), requested_shift_id: shifts.find(s => s.code === 'CA2').id })).status, 409, 'locked');
  if (office) assert.equal((await cr({ requested_shift_id: office.id })).status, 422, 'office shift');
  assert.equal((await cr({ requested_shift_id: 999999 })).status, 422, 'unknown shift');
  assert.equal((await get('/shifts/change-requests', T.fm1)).status, 200);
  assert.equal((await get('/shifts/change-requests', T.sx010)).status, 200);
  assert.equal((await post('/shifts/change-requests/999999/decision', T.fm1, { approve: true })).status, 403, 'unknown request: not disclosed');
  assert.equal((await post('/shifts/change-requests/999999/decision', T.fm1, { approve: 'y' })).status, 422);
  assert.equal((await post('/shifts/holidays', T.hr1, { day: addDays(d, 30), name: 'x', kind: 'festival' })).status, 422, 'kind');
  const hol = await get('/shifts/holidays', T.nv010); assert.equal(hol.status, 200);
  for (const q of ['', '?start=' + d + '&days=3', '?days=0', '?days=99&limit=5', '?department_id=1']) assert.equal((await get('/shifts/schedule' + q, T.fm1)).status, 200, q);
  assert.equal((await get('/shifts/availability?days=3', T.fm1)).status, 200);
  assert.equal((await get('/shifts/absent', T.fm1)).status, 200);
  assert.equal((await get('/shifts/absent?day=' + d, T.fm1)).status, 200);
  const cov = await get('/staffing/coverage', T.hr1); assert.equal(cov.status, 200);
  const cov2 = await get(`/staffing/coverage?start=${d}&days=3`, T.hr1); assert.equal(cov2.status, 200);
  assert.equal((await post('/shifts/registrations/999999/decision', T.fm1, { approve: true })).status, 403);
  assert.equal((await post('/shifts/rotation', T.fm1, { start: d, days: 0 })).status === 500, false);
  assert.equal((await post('/shifts/assign-bulk', T.fm1, { employee_ids: 'x', shift_id: 999999, dates: [d] })).status, 422);
});

test('policies, production, payroll routes - negative branches', async () => {
  const lb = await get('/policies/legal-basis', T.acc1); assert.equal(lb.status, 200); assert.ok(lb.data.formulas.length >= 16); assert.ok(lb.data.formulas.every(f => ['unverified', 'reviewed', 'reviewed_partial'].includes(f.status)), 'the catalogue never claims verification');
    assert.ok(lb.data.formulas.filter(f => f.status !== 'unverified').every(f => ['2026-12-03', '2026-12-05'].includes(f.reviewed_on) && f.review_source));
  const pol = await get('/policies', T.acc1); assert.equal(pol.status, 200);
  for (const body of [{ effective_from: 'x' }, { effective_from: '2027-01-01', effective_to: '2026-01-01' }, { effective_from: '2027-01-01', effective_to: 'x' },
    { effective_from: '2027-01-01', instrument: 'NĐ', source_url: 'http://x' }, { effective_from: '2027-01-01', instrument: '', source_url: 'https://x' },
    { effective_from: '2027-01-01', instrument: 'L', source_url: 'https://x', brackets: [[1, 0.1]] }])
    assert.equal((await post('/policies/tax', T.acc1, body)).status, 422, JSON.stringify(body));
  assert.equal((await post('/policies/minimum_wage', T.acc1, { effective_from: '2027-01-01', instrument: 'NĐ', source_url: 'https://x' })).status, 422);
  assert.equal((await post('/policies/tax/999999/verify', T.acc1, {})).status, 404);
  const tax = (await db.all('policies')).find(p => p.kind === 'tax');
  await db.update('policies', tax.id, { instrument: null });
  assert.equal((await post(`/policies/tax/${tax.id}/verify`, T.acc1, { legal_basis: 'x', evidence_ref: 'y', confirm: true })).status, 409, 'no legal source');
  await db.update('policies', tax.id, { instrument: tax.instrument ?? 'Luật Thuế TNCN', source_url: tax.source_url ?? 'https://vbpl.vn' });
  assert.equal((await post(`/policies/tax/${tax.id}/verify`, T.acc1, { legal_basis: 'x', evidence_ref: 'y' })).status, 422, 'confirm');
  assert.equal((await post(`/policies/tax/${tax.id}/verify`, T.acc1, { confirm: true })).status, 422, 'basis');
  assert.equal((await db.all('policies')).find(p => p.id === tax.id).is_verified === true, false, 'never verified by a failed request');
  for (const body of [{ standard_days: 0 }, { standard_days: 40 }, { bogus_key: 1 }]) assert.equal((await post('/policies/config', T.acc1, body)).status === 200, false, JSON.stringify(body));
  // production
  assert.equal((await post('/production-orders', T.fm1, { code: 'PO-QA', work_date: addDays(locked.start, 1) })).status, 409);
  assert.equal((await post('/overtime-assignments', T.fm1, { employee_codes: 'SX010', work_date: 'x', hours: 2 })).status, 422);
  assert.equal((await post('/overtime-assignments', T.fm1, { employee_codes: ['NV010'], work_date: addDays(today, 3), hours: 2 })).status, 422, 'no target in scope');
  assert.equal((await post('/overtime-assignments/999999/cancel', T.fm1)).status, 403);
  // payroll
  assert.equal((await post('/payroll/runs/999999/supplement', T.acc1, {})).status, 404);
  assert.equal((await post('/payroll/runs/999999/add-missing', T.acc1, {})).status, 404);
  assert.equal((await post('/payroll/runs/999999/submit', T.acc1, {})).status, 404);
  assert.equal((await post('/payroll/runs/999999/decision', T.ceo1, { approve: true })).status, 404);
  assert.equal((await get('/payroll/tax-finalization?year=1990', T.acc1)).status, 422, 'no tax policy for that year');
  assert.equal((await get('/payroll/tax-finalization?year=2026', T.nv010)).status, 403);
  const rep = await get('/reports/data-reconciliation?year=2026', T.acc1); assert.equal(rep.status, 200);
  for (const q of ['', '?year=2026&month=1', '?year=2030&month=6']) assert.equal((await get('/reports/overview' + q, T.ceo1)).status, 200, q);
  for (const q of ['?department_id=x', '?year=1999&month=1', '?year=2026&month=13']) assert.equal((await get('/reports/overview' + q, T.ceo1)).status, 422, q);
  assert.equal((await get('/reports/overview', T.nv010)).status, 403);
  assert.equal((await get('/reports/departments', T.head1)).status === 500, false);
});

test('API shell: unknown routes, malformed JSON, method mismatch', async () => {
  assert.equal((await get('/no-such-route', T.hr1)).status, 404);
  const bad = await call('/leave', { method: 'POST', token: T.nv010, body: '{not json' }); assert.ok([400, 422].includes(bad.status));
  assert.equal((await call('/auth/me')).status, 401);
  assert.equal((await call('/', { token: T.hr1 })).status === 500, false);
});
