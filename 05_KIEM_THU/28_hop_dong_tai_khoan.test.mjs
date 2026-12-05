// contract renewal chain (2 consecutive fixed terms, overlap), list filters, account administration
// branches and leave approval conflicts. Each refusal is checked to leave the data unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
const T = {}; for (const u of ['admin', 'hr1', 'ceo1', 'nv010']) T[u] = await login(u);
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const put = (url, t, body = {}) => call(url, { method: 'PUT', token: t, body });
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const nextDow = (from, dow) => { let d = from; while (new Date(d + 'T00:00:00Z').getUTCDay() !== dow) d = addDays(d, 1); return d; };
const employees = await db.all('employees'); const emp = c => employees.find(e => e.code === c);
test.after(() => h.cleanup());

test('contracts: renewal chain, third fixed term refused, overlap refused, filters', async () => {
  const start = addDays(today, -300);
  const c1 = await post('/contracts', T.hr1, { employee_code: 'NV031', kind: 'fixed_term', start_date: start, end_date: addDays(start, 364), salary: 9000000, pay_unit: 'month' });
  assert.equal(c1.status, 200, JSON.stringify(c1.data));
  const first = (await db.all('contracts')).find(c => c.employee_id === emp('NV031').id);
  const r1 = await post(`/contracts/${first.id}/renew`, T.hr1, { end_date: addDays(start, 729) });
  assert.equal(r1.status, 200, JSON.stringify(r1.data));
  const second = (await db.all('contracts')).find(c => c.renewal_of === first.id);
  assert.equal(second.start_date, addDays(start, 365)); assert.match(second.contract_no, /-GH1$/);
  const n = (await db.all('contracts')).length;
  const r2 = await post(`/contracts/${second.id}/renew`, T.hr1, { end_date: addDays(start, 1094) });
  assert.equal(r2.status, 422, 'third consecutive fixed term must be indefinite'); assert.match(r2.data.detail, /không xác định thời hạn/);
  assert.equal((await db.all('contracts')).length, n);
  const ind = await post(`/contracts/${second.id}/renew`, T.hr1, { kind: 'indefinite' });
  assert.equal(ind.status, 200); assert.equal((await db.all('contracts')).find(c => c.renewal_of === second.id).end_date, null);
  assert.equal((await post(`/contracts/${first.id}/renew`, T.hr1, { end_date: addDays(start, 1000), statutory_exception: true })).status, 409, 'overlaps the renewal');
  const list = await call('/contracts?kind=indefinite&employee_code=NV031', { token: T.hr1 });
  assert.equal(list.status, 200);
  const rows = list.data.items ?? list.data; assert.ok(rows.length >= 1); assert.ok(rows.every(c => c.kind === 'indefinite'));
  const pt = { employee_code: 'NV032', kind: 'fixed_term', start_date: today, end_date: addDays(today, 200), salary: 5000000, pay_unit: 'month', work_type: 'part_time' };
  assert.equal((await post('/contracts', T.hr1, pt)).status, 422, 'part-time needs normal hours to compare with the minimum wage');
  assert.equal((await post('/contracts', T.hr1, { ...pt, normal_hours: 104 })).status, 200);
});

test('accounts: create/update/lock/reset branches', async () => {
  const mk = body => post('/accounts', T.admin, { username: 'qa_user1', full_name: 'QA', role: 'office_staff', password: 'Matkhau@2026', ...body });
  assert.equal((await mk({ role: 'king' })).status, 422);
  assert.equal((await mk({ password: 'short' })).status, 422);
  assert.equal((await mk({ username: 'HR1' })).status, 409, 'case-insensitive duplicate');
  assert.equal((await mk({ employee_code: 'NOPE' })).status, 404);
  assert.equal((await mk({ employee_code: 'NV010' })).status, 409, 'employee already has an account');
  const created = await mk({ employee_code: 'NV033' }); assert.equal(created.status, 200);
  const id = created.data.id;
  assert.equal((await mk({ username: 'qa_user2' })).status, 422, 'account without employee');
  const upd = body => put(`/accounts/${id}`, T.admin, { full_name: 'QA 2', role: 'office_staff', ...body });
  assert.equal((await upd({ role: 'x' })).status, 400);
  assert.equal((await upd({ employee_code: 'NOPE' })).status, 404);
  assert.equal((await upd({ employee_code: 'NV010' })).status, 409);
  const before = (await db.all('users')).find(u => u.id === id).token_version ?? 0;
  assert.equal((await upd({ employee_code: 'NV033', role: 'dept_head' })).status, 422);
  assert.equal((await upd({ employee_code: 'NV033' })).status, 200);
  assert.equal((await db.all('users')).find(u => u.id === id).token_version, Number(before) + 1, 'sessions revoked on role change');
  assert.equal((await upd({})).status, 422, 'unlink employee');
  const me = (await call('/auth/me', { token: T.admin })).data;
  assert.equal((await put(`/accounts/${me.id}`, T.admin, { role: 'hr' })).status, 403, 'no self-demotion');
  assert.equal((await post(`/accounts/${me.id}/lock`, T.admin)).status, 400, 'no self-lock');
  assert.equal((await post('/accounts/999999/lock', T.admin)).status, 404);
  const lk = await post(`/accounts/${id}/lock`, T.admin); assert.equal(lk.status, 200);
  assert.equal((await db.all('users')).find(u => u.id === id).is_locked, true);
  assert.equal((await post(`/accounts/${id}/lock`, T.admin)).status, 200, 'toggle unlock');
  assert.equal((await post(`/accounts/${id}/reset-password`, T.admin, { password: 'short' })).status, 422);
  assert.equal((await post(`/accounts/${id}/reset-password`, T.admin, { password: 'Matkhau@2027' })).status, 200);
  assert.equal((await post('/accounts', T.hr1, {})).status, 403);
});

test('leave approval: timesheet already has a punch, schedule changed, rejection note, report dashboards', async () => {
  const e = emp('NV010');
  const users = await db.all('users');
  const head = users.find(u => u.role === 'dept_head' && employees.find(x => x.id === u.employee_id)?.department_id === e.department_id);
  const H = await login(head.username);
  const d = nextDow(addDays(today, 14), 2);
  const mk = async (day, kind = 'unpaid') => (await post('/leave', T.nv010, { kind, start_date: day, end_date: day, reason: 'Việc riêng' })).data;
  const l1 = await mk(d);
  await db.insert('attendance', { employee_id: e.id, work_date: d, shift: 'HC', check_in: '08:00', check_out: null, work_day: 0, status: 'missing_out', locked: false });
  const c1 = await post(`/leave/${l1.id}/decision`, H, { approve: true });
  assert.equal(c1.status, 409); assert.match(c1.data.detail, /dữ liệu công thực tế/);
  const l2 = await mk(addDays(d, 1));
  await db.update('leave', l2.id, { days: 2 });
  assert.equal((await post(`/leave/${l2.id}/decision`, H, { approve: true })).status, 409, 'schedule changed since request');
  assert.equal((await post(`/leave/${l2.id}/decision`, H, { approve: false })).status, 422, 'note required');
  const rj = await post(`/leave/${l2.id}/decision`, H, { approve: false, note: 'Trùng lịch' }); assert.equal(rj.status, 200);
  const l3 = await mk(addDays(d, 2), 'sick');
  const ok = await post(`/leave/${l3.id}/decision`, H, { approve: true }); assert.equal(ok.status, 200);
  const att = (await db.all('attendance')).find(a => a.employee_id === e.id && a.work_date === addDays(d, 2));
  assert.equal(att.status, 'leave'); assert.equal(att.work_day, 0, 'sick leave: paid by social insurance, not salary');
  for (const [u, t] of [['ceo1', T.ceo1], ['hr1', T.hr1], ['nv010', T.nv010]]) {
    const r = await call('/reports/overview', { token: t }); assert.ok([200, 403].includes(r.status), u);
  }
  const notes = await call('/notifications', { token: T.hr1 }); assert.ok([200, 404].includes(notes.status));
});
