// timesheet period confirm/lock preconditions and attendance browse/filter branches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
const T = {}; for (const u of ['hr1', 'acc1', 'ceo1', 'head1', 'head2', 'head3', 'head4', 'fm1', 'fm2', 'nv010', 'sx010', 'admin']) T[u] = await login(u);
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const get = (url, t) => call(url, { token: t });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
test.after(() => h.cleanup());
const periods = (await get('/attendance/periods', T.hr1)).data.sort((a, b) => a.start.localeCompare(b.start));
const ended = periods.filter(p => p.end < today && p.status === 'open');
const current = periods.find(p => p.start <= today && p.end >= today);

test('confirm/lock: not ended, pending leave/OT, unconfirmed departments, no attendance; role first', async () => {
  if (current) assert.equal((await post(`/attendance/periods/${current.id}/lock`, T.hr1)).status, 409, 'not ended yet');
  assert.equal((await post(`/attendance/periods/${ended[0].id}/lock`, T.nv010)).status, 403, 'role checked before state');
  const p = ended[0];
  const e = (await db.all('employees')).find(x => x.code === 'NV010');
  const l = await db.insert('leave', { code: 'QA-P1', employee_id: e.id, kind: 'unpaid', status: 'pending', start_date: p.start, end_date: p.start, days: 1, reason: 'x' });
  assert.equal((await post(`/attendance/periods/${p.id}/confirm`, T.hr1)).status, 403, 'HR does not confirm for departments');
  const c = await post(`/attendance/periods/${p.id}/lock`, T.hr1); assert.equal(c.status, 409); assert.match(c.data.detail, /chờ duyệt/);
  await db.update('leave', l.id, { status: 'rejected' });
  const o = await db.insert('overtime', { employee_id: e.id, work_date: p.start, minutes: 60, status: 'pending', day_type: 'weekday' });
  assert.equal((await post(`/attendance/periods/${p.id}/lock`, T.hr1)).status, 409, 'pending OT');
  await db.update('overtime', o.id, { status: 'rejected' });
  const un = await post(`/attendance/periods/${p.id}/lock`, T.hr1);
  assert.equal(un.status, 409); assert.match(un.data.detail, /Chưa xác nhận công các bộ phận/);
  const conf = await post(`/attendance/periods/${p.id}/confirm`, T.head1); assert.equal(conf.status, 200); assert.ok(conf.data.confirmed_departments >= 1);
  assert.equal((await post(`/attendance/periods/${p.id}/confirm`, T.head1)).status, 200, 'confirming twice is idempotent');
  assert.equal((await db.all('periods')).find(x => x.id === p.id).status, 'open');
  // a period without any attendance cannot be locked
  const empty = await db.insert('periods', { year: 2019, month: 6, start: '2019-05-26', end: '2019-06-25', status: 'open', confirmed_departments: [] });
  assert.equal((await post(`/attendance/periods/${empty.id}/lock`, T.hr1)).status, 409);
  const opened = await post('/attendance/periods/open', T.hr1, { as_of: addDays(today, 60) }); assert.equal(opened.status, 422, 'not more than one month ahead');
  assert.equal((await post('/attendance/periods/open', T.hr1, { as_of: 'x' })).status, 422);
  const ok = await post('/attendance/periods/open', T.hr1, {}); assert.equal(ok.status, 200); assert.ok(Array.isArray(ok.data.created));
});

test('attendance browse: period/month/day/range/kind filters, summary variants, scope', async () => {
  const p = periods[0]; const key = `${p.year}-${String(p.month).padStart(2, '0')}`;
  assert.equal((await get('/attendance?period=1999-01', T.hr1)).status, 404);
  assert.equal((await get('/attendance?month=2026-13', T.hr1)).status, 422);
  assert.equal((await get('/attendance', T.admin)).status, 403, 'admin does not read attendance');
  const byPeriod = await get(`/attendance?period=${key}&page_size=5`, T.hr1); assert.equal(byPeriod.status, 200);
  const rows = byPeriod.data.items ?? byPeriod.data.rows ?? byPeriod.data;
  assert.ok(rows.every(r => r.work_date >= p.start && r.work_date <= p.end));
  for (const q of [`month=${p.end.slice(0, 7)}`, `day=${p.start}`, `start=${p.start}&end=${p.end}`, `start=${p.start}`, 'kind=indefinite', 'kind=part_time', 'status=leave&department=Phòng'])
    assert.equal((await get('/attendance?' + q, T.hr1)).status, 200, q);
  assert.equal((await get('/attendance?kind=indefinite', T.sx010)).status, 403, 'contract filter needs contract.view');
  const mine = await get('/attendance', T.sx010); assert.equal(mine.status, 200);
  const sxId = (await db.all('employees')).find(e => e.code === 'SX010').id;
  assert.ok((mine.data.items ?? mine.data.rows ?? mine.data).every(r => r.code === 'SX010'), 'worker sees only own rows');
  for (const q of ['', `?period=${key}`, `?month=${p.end.slice(0, 7)}`, `?day=${p.start}`]) {
    const s = await get('/attendance/summary' + q, T.hr1); assert.equal(s.status, 200, q); assert.ok(s.data.total > 0);
  }
  const months = await get('/attendance/months', T.sx010); assert.equal(months.status, 200);
  assert.ok(sxId > 0);
});

test('employee pay basis by pay unit; salary hidden from other roles', async () => {
  const emps = await db.all('employees'); const id = c => emps.find(e => e.code === c).id;
  const start = addDays(today, -10), end = addDays(today, 200);
  assert.equal((await post('/contracts', T.hr1, { employee_code: 'NV034', kind: 'fixed_term', start_date: start, end_date: end, salary: 400000, pay_unit: 'day', normal_hours: 8 })).status, 200);
  assert.equal((await post('/contracts', T.hr1, { employee_code: 'NV035', kind: 'fixed_term', start_date: start, end_date: end, salary: 50000, pay_unit: 'hour', normal_hours: 8 })).status, 200);
  assert.equal((await post('/contracts', T.hr1, { employee_code: 'NV036', kind: 'fixed_term', start_date: start, end_date: end, salary: 10400000, pay_unit: 'month' })).status, 200);
  const pb = async (code, t = T.acc1) => (await get(`/employees/${id(code)}`, t)).data;
  const d = await pb('NV034'); assert.equal(d.pay_basis?.daily_rate ?? d.daily_rate, 400000);
  const hr = await pb('NV035'); assert.equal(hr.pay_basis?.hourly_rate ?? hr.hourly_rate, 50000);
  const m = await pb('NV036'); const basis = m.pay_basis ?? m;
  assert.ok(basis.standard_days > 0, 'standard days from the calendar'); assert.equal(basis.daily_rate, Math.round(10400000 / basis.standard_days));
  const none = await pb('NV037'); assert.equal((none.pay_basis ?? none).contract ?? null, null, 'no contract -> no rates');
  const head = await pb('NV034', T.head1);
  if (head && !head.detail) assert.equal((head.pay_basis ?? head).contract ?? null, null, 'department head does not see salary');
});

test('legacy attendance rows without measured fields list as zeros; adjust check-out only', async () => {
  const e = (await db.all('employees')).find(x => x.code === 'NV015');
  const d = addDays(today, -1);
  for (const a of (await db.all('attendance')).filter(a => a.employee_id === e.id && a.work_date === d)) await db.remove('attendance', a.id);
  const row = await db.insert('attendance', { employee_id: e.id, work_date: d, shift: 'HC', check_in: '08:00', check_out: null, status: 'missing_out', locked: false });
  const r = await get(`/attendance?day=${d}&page_size=200`, T.hr1);
  const item = (r.data.items ?? r.data.rows ?? r.data).find(x => x.id === row.id);
  assert.deepEqual([item.worked_hours, item.late_minutes, item.late_level, item.work_day, item.deduction_day, item.night_minutes, item.early_minutes], [0, 0, 0, 0, 0, 0, 0]);
  await db.insert('leave', { code: 'QA-EXP-15', employee_id: e.id, kind: 'explanation', status: 'approved', start_date: d, end_date: d, days: 1, reason: 'Quên chấm ra' });
  const adj = await post('/attendance/adjust', T.hr1, { record_id: row.id, reason: 'Giải trình quên chấm ra', check_out: '17:30' });
  assert.equal(adj.status, 200, JSON.stringify(adj.data));
  const after = (await db.all('attendance')).find(a => a.id === row.id);
  assert.equal(after.check_in, '08:00', 'check-in kept'); assert.equal(after.check_out, '17:30'); assert.equal(after.work_day, 1);
});
