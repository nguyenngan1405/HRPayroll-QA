// shift-change, registration, staffing and punch workflows including the refusal branches
// (rest time, approved leave, self-approval, locked day, vanished shift) on the in-memory mock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
const { restViolation } = await import('../03_BACKEND_API/lib/routes/shifts.mjs'); // after the DB hook is installed
const T = {}; for (const u of ['hr1', 'ceo1', 'fm1', 'fm2', 'nv010', 'sx010']) T[u] = await login(u);
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const put = (url, t, body = {}) => call(url, { method: 'PUT', token: t, body });
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const employees = await db.all('employees'); const emp = c => employees.find(e => e.code === c);
const shifts = await db.all('shifts'); const S = c => shifts.find(s => s.code === c);
test.after(() => h.cleanup());
const sx = emp('SX010');
const fmFor = async id => { for (const u of ['fm1', 'fm2']) { const me = (await db.all('users')).find(x => x.username === u); const e = employees.find(x => x.id === me.employee_id); const target = employees.find(x => x.id === id); if (e.department_id === target.department_id) return T[u]; } return T.fm1; };
const setRoster = async (empId, plan) => {
  for (const [d, code] of Object.entries(plan)) {
    for (const a of (await db.all('assignments')).filter(a => a.employee_id === empId && a.work_date === d)) await db.remove('assignments', a.id);
    if (code) await db.insert('assignments', { employee_id: empId, work_date: d, shift_id: S(code).id });
  }
};

test('restViolation: 12-hour rest across midnight in both orders', () => {
  assert.equal(restViolation(S('CA3'), '2026-12-10', S('CA1'), '2026-12-11'), true, 'CA3 ends 06:00, CA1 starts 06:00');
  assert.equal(restViolation(S('CA1'), '2026-12-11', S('CA3'), '2026-12-10'), true, 'argument order does not matter');
  assert.equal(restViolation(S('CA1'), '2026-12-10', S('CA1'), '2026-12-11'), false);
});

test('shift change requests: same shift, approved leave, rest time, duplicate pending', async () => {
  const d = addDays(today, 5);
  await setRoster(sx.id, { [addDays(d, -1)]: 'CA1', [d]: 'CA1', [addDays(d, 1)]: 'CA1' });
  const req = body => post('/shifts/change-requests', T.sx010, { work_date: d, reason: 'Việc gia đình', ...body });
  assert.equal((await req({ requested_shift_id: S('CA1').id })).status, 409, 'same shift');
  assert.equal((await req({ requested_shift_id: S('CA2').id })).status, 409, 'CA2 ends 22:00, next CA1 06:00: 8h rest');
  await setRoster(sx.id, { [addDays(d, 1)]: null });
  const ok = await req({ requested_shift_id: S('CA2').id }); assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await req({ requested_shift_id: S('CA2').id })).status, 409, 'pending already');
  const lv = await db.insert('leave', { code: 'QA-L1', employee_id: sx.id, kind: 'annual', status: 'approved', start_date: addDays(d, 2), end_date: addDays(d, 2), days: 1, reason: 'x' });
  assert.equal((await req({ work_date: addDays(d, 2), requested_shift_id: S('CA2').id })).status, 409, 'approved leave');
  await db.remove('leave', lv.id);
  assert.equal((await req({ work_date: today, requested_shift_id: S('CA1').id })).status, 409, 'CA1 today starts in less than 12 hours (or is the same shift)');
  assert.equal((await post('/shifts/change-requests', T.sx010, { work_date: d })).status, 422);
});

test('shift change decisions: self, rejected, vanished shift, rest, leave, update vs insert', async () => {
  const fm = await fmFor(sx.id);
  const me = (await call('/auth/me', { token: fm })).data;
  const mk = async (d, code, empId = sx.id) => db.insert('shift_changes', { code: 'QA-' + d + code + empId, employee_id: empId, work_date: d, current: 'CA1', requested: code, requested_shift_id: S(code)?.id ?? 999999, status: 'pending', reason: 'x' });
  const dec = (c, approve = true) => post(`/shifts/change-requests/${c.id}/decision`, fm, { approve });
  const base = addDays(today, 20);
  const own = await mk(base, 'CA2', me.employee_id ?? (await db.all('users')).find(u => u.username === 'fm1').employee_id);
  assert.equal((await dec(own)).status, 403, 'self-approval');
  const rej = await mk(addDays(base, 1), 'CA2'); const r = await dec(rej, false);
  assert.equal(r.status, 200); assert.equal(r.data.status, 'rejected');
  assert.equal((await dec(rej)).status, 409, 'already decided');
  const goneRow = { code: 'QA-GONE', employee_id: sx.id, work_date: addDays(base, 2), requested_shift_id: 999999, status: 'pending' };
  if (process.env.HRP_REAL_DB) await assert.rejects(db.insert('shift_changes', goneRow), /foreign key/, 'PostgreSQL FK forbids a request for a non-existent shift');
  else assert.equal((await dec(await db.insert('shift_changes', goneRow))).status, 409, 'requested shift no longer exists (API guard; FK on PostgreSQL)');
  await setRoster(sx.id, { [addDays(base, 3)]: 'CA3' });
  const rest = await mk(addDays(base, 4), 'CA1');
  assert.equal((await dec(rest)).status, 409, 'rest violation at decision time');
  await db.insert('leave', { code: 'QA-L2', employee_id: sx.id, kind: 'sick', status: 'approved', start_date: addDays(base, 6), end_date: addDays(base, 6), days: 1, reason: 'x' });
  const withLeave = await mk(addDays(base, 6), 'CA2');
  assert.equal((await dec(withLeave)).status, 409, 'approved leave');
  await setRoster(sx.id, { [addDays(base, 8)]: 'CA1' });
  const upd = await mk(addDays(base, 8), 'CA2'); await db.update('shift_changes',upd.id,{current:'CA1'}); assert.equal((await dec(upd)).status, 200);
  const ins = await mk(addDays(base, 10), 'CA2'); await db.update('shift_changes',ins.id,{current:'OFF'}); assert.equal((await dec(ins)).status, 200);
  const rows = (await db.all('assignments')).filter(a => a.employee_id === sx.id && [addDays(base, 8), addDays(base, 10)].includes(a.work_date));
  assert.equal(rows.length, 2); assert.ok(rows.every(a => a.shift_id === S('CA2').id));
  const periods = await db.all('periods'); const lockedP = periods.sort((a, b) => a.start.localeCompare(b.start))[0];
  await db.update('periods', lockedP.id, { status: 'locked' });
  if (process.env.HRP_REAL_DB) await assert.rejects(mk(addDays(lockedP.start, 3), 'CA2'), /khoa/, 'PostgreSQL trigger blocks writes into a locked period');
  else { const inLocked = await mk(addDays(lockedP.start, 3), 'CA2'); assert.equal((await dec(inLocked)).status, 409, 'locked period (API guard; trigger on PostgreSQL)'); }
  if (!process.env.HRP_REAL_DB) await db.update('periods', lockedP.id, { status: lockedP.status }); // PostgreSQL never reopens a locked period
});

test('registrations, rotation, bulk assignment, staffing requirements and coverage', async () => {
  const fm = await fmFor(sx.id);
  const d = addDays(today, 40);
  const HC = shifts.find(x => x.block === 'office') ?? S('CA1');
  const R = (dates, shift_id = HC.id) => post('/shifts/registrations', T.nv010, { dates, shift_id });
  assert.equal((await post('/shifts/registrations', T.sx010, { dates: [d], shift_id: HC.id })).status, 403, 'workers do not self-register');
  assert.equal((await R([])).status, 422);
  assert.equal((await R([d], 999999)).status, 422);
  const reg = await R([d, d, '2020-01-01']);
  assert.equal(reg.status, 200); assert.equal(reg.data.created.length, 1, 'deduplicated, past date ignored');
  assert.equal((await R([d])).data.created.length, 0, 'no duplicate');
  const id = reg.data.created[0].id;
  const users = await db.all('users');
  const headUser = users.find(u => u.role === 'dept_head' && employees.find(e => e.id === u.employee_id)?.department_id === emp('NV010').department_id);
  assert.ok(headUser, 'department head of NV010');
  const head = await login(headUser.username);
  assert.equal((await post(`/shifts/registrations/${id}/decision`, head, { approve: 'x' })).status, 422);
  const outsider = users.find(u => u.role === 'dept_head' && u.id !== headUser.id);
  if (outsider) assert.equal((await post(`/shifts/registrations/${id}/decision`, await login(outsider.username), { approve: true })).status, 403, 'other department');
  await setRoster(emp('NV010').id, { [d]: null });
  const ok = await post(`/shifts/registrations/${id}/decision`, head, { approve: true }); assert.equal(ok.status, 200);
  assert.ok((await db.all('assignments')).some(a => a.employee_id === emp('NV010').id && a.work_date === d && a.shift_id === HC.id));
  assert.equal((await post(`/shifts/registrations/${id}/decision`, head, { approve: false })).status, 409);
  const reg2 = await R([addDays(d, 1)]);
  const no = await post(`/shifts/registrations/${reg2.data.created[0].id}/decision`, head, { approve: false }); assert.equal(no.data.status, 'rejected');
  assert.equal((await call('/shifts/registrations', { token: fm })).status, 200);
  const rot = await post('/shifts/rotation', fm, { start: addDays(today, 60), days: 3 }); assert.equal(rot.status, 200); assert.ok(rot.data.assignments > 0);
  const again = await post('/shifts/rotation', fm, { start: addDays(today, 60), days: 3 }); assert.equal(again.data.assignments, 0, 'idempotent');
  const bulkBody = { employee_ids: [sx.id, emp('NV010').id, 999999], shift_id: S('CA1').id, start: addDays(today, 70), end: addDays(today, 72) };
  const b = await post('/shifts/assign-bulk', fm, bulkBody); assert.equal(b.status, 200);
  assert.equal(b.data.assigned, 3); assert.ok(b.data.skipped.some(s => s.includes('ngoài phạm vi')));
  assert.ok((await post('/shifts/assign-bulk', fm, bulkBody)).data.skipped.some(s => s.includes('đã có ca')), 'already assigned');
  assert.equal((await post('/shifts/assign-bulk', fm, { ...bulkBody, end: addDays(today, 140) })).status, 422, '> 62 days');
  assert.equal((await post('/shifts/assign-bulk', fm, { ...bulkBody, end: addDays(today, 60) })).status, 422, 'end before start');
  // staffing
  const dep = sx.department_id;
  assert.equal((await put('/staffing/requirements', T.hr1, { department_id: 999999, shift_code: 'CA1', min_staff: 1 })).status, 422);
  assert.equal((await put('/staffing/requirements', T.hr1, { department_id: dep, shift_code: 'CA1', min_staff: 501 })).status, 422);
  assert.equal((await put('/staffing/requirements', T.hr1, { department_id: dep, shift_code: 'CA1', min_staff: 2 })).status, 200);
  assert.equal((await put('/staffing/requirements', T.hr1, { department_id: dep, shift_code: 'CA1', min_staff: 3 })).status, 200);
  assert.equal((await db.all('staffing')).filter(r => r.department_id === dep && r.shift_code === 'CA1').length, 1, 'updated, not duplicated');
  const auto = await call('/staffing/auto?overwrite=true', { method: 'POST', token: T.hr1 }); assert.equal(auto.status, 200); assert.ok(auto.data.proposals.length >= 1);
  assert.equal((await db.all('staffing')).find(r=>r.department_id===dep&&r.shift_code==='CA1').min_staff,3);
  const reqs = await call('/staffing/requirements', { token: T.hr1 }); assert.equal(reqs.status, 200); assert.ok(reqs.data.length > 0);
  const cd = addDays(today, 70);
  await db.insert('leave', { code: 'QA-L3', employee_id: sx.id, kind: 'annual', status: 'approved', start_date: cd, end_date: cd, days: 1, reason: 'x' });
  const other = employees.find(e => e.department_id === dep && e.id !== sx.id && e.status === 'active');
  await setRoster(other.id, { [cd]: 'CA1' });
  await db.insert('leave', { code: 'QA-L4', employee_id: other.id, kind: 'annual', status: 'pending', start_date: cd, end_date: cd, days: 1, reason: 'x' });
  const cov = await call(`/staffing/coverage?start=${cd}&days=1`, { token: T.hr1 });
  const cell = cov.data.rows.find(r => r.department_id === dep && r.shift === 'CA1').days[0];
  assert.equal(cell.on_leave, 1); assert.equal(cell.pending_leave, 1);
  const sched = await call(`/shifts/schedule?start=${cd}&days=1`, { token: T.sx010 }); assert.equal(sched.status, 200);
  assert.ok(JSON.stringify(sched.data).includes(cd), 'requested day returned');
});

test('punch: in, duplicate in, out, duplicate out, out without in, channels', async () => {
  const e = emp('NV010');
  for (const a of (await db.all('attendance')).filter(a => a.employee_id === e.id && a.work_date >= addDays(today, -1))) await db.remove('attendance', a.id);
  const ch = await call('/attendance/channels', { token: T.nv010 }); assert.equal(ch.status, 200); assert.ok('device_mode' in ch.data);
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'out' })).status, 409, 'out without in');
  const pin = await post('/attendance/punch', T.nv010, { kind: 'in' });
  if (pin.status === 409 && /lịch ca|khóa/.test(JSON.stringify(pin.data))) return; // no office shift today (weekend/holiday) or locked: nothing else to test
  assert.equal(pin.status, 200, JSON.stringify(pin.data));
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'in' })).status, 409, 'duplicate in');
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'out' })).status, 200);
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'out' })).status, 409, 'duplicate out');
  const row = (await db.all('attendance')).find(a => a.employee_id === e.id && a.work_date === today);
  assert.ok(row.check_in && row.check_out);
});
