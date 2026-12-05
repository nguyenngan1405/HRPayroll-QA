// contract creation against the regional minimum wage (with and without a known region), probation,
// seasonal labels, termination dates and list search by name. Legal minimums remain UNVERIFIED (legal-basis.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
const hr = await login('hr1');
const post = (url, body = {}) => call(url, { method: 'POST', token: hr, body });
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
test.after(() => h.cleanup());
const emps = await db.all('employees'); const emp = c => emps.find(e => e.code === c);

test('minimum wage: unknown region is refused (below-all check first); probation official salary', async () => {
  const e = emp('NV040'); await db.update('employees', e.id, { minimum_wage_region: null, work_type: null });
  const base = { employee_code: 'NV040', kind: 'fixed_term', start_date: today, end_date: addDays(today, 200), pay_unit: 'month' };
  assert.equal((await post('/contracts', { ...base, salary: 1000000 })).status, 422, 'below every regional minimum');
  const n = (await db.all('contracts')).length;
  const nr = await post('/contracts', { ...base, salary: 9000000 }); assert.equal(nr.status, 422); assert.match(nr.data.detail, /vùng lương tối thiểu/);
  assert.equal((await post('/contracts', { ...base, salary: 9000000, minimum_wage_region: 1 })).status, 200);
  assert.equal((await db.all('contracts')).length, n + 1);
  const pb = { employee_code: 'NV041', kind: 'probation', probation_grade: 'degree', start_date: today, end_date: addDays(today, 50), pay_unit: 'month' };
  assert.equal((await post('/contracts', { ...pb, salary: 3000000, official_salary: 3500000 })).status, 422, 'official salary below the regional minimum');
  await db.update('employees', emp('NV042').id, { minimum_wage_region: null });
  assert.equal((await post('/contracts', { ...pb, employee_code: 'NV042', salary: 8500000, official_salary: 10000000 })).status, 422, 'probation needs the region');
  assert.equal((await post('/contracts', { ...pb, salary: 8500000, official_salary: 10000000 })).status, 200);
  const st = await post('/contracts', { employee_code: 'NV043', kind: 'short_term', start_date: today, end_date: addDays(today, 20), salary: 9000000, pay_unit: 'month' });
  assert.equal(st.status, 200);
  const created = (await db.all('contracts')).find(c => c.employee_id === emp('NV043').id);
  assert.equal(created.kind, 'fixed_term'); assert.equal(created.is_seasonal, true, 'legacy short term (< 1 month) stored as a seasonal fixed term');
  const list = await call(`/contracts?employee_code=${encodeURIComponent(emp('NV043').full_name)}`, { token: hr });
  const rows = list.data.items ?? list.data; assert.ok(rows.some(r => r.id === created.id && r.kind_label === 'Xác định thời hạn' && r.is_seasonal));
  assert.ok(rows.every(r => r.tax_mode === 'progressive' || r.tax_mode === 'flat'));
  // termination before the start date or inside a locked period
  assert.equal((await post(`/contracts/${created.id}/terminate`, { effective_date: addDays(today, -1), reason: 'x' })).status, 422, 'before start');
  assert.equal((await post(`/contracts/${created.id}/terminate`, { reason: 'Hết việc' })).status, 200, 'defaults to today');
});

test('availability shows leave, pending leave and holidays; personal schedule edge cases; holiday creation', async () => {
  const head = await login('head1');
  const users = await db.all('users'); const headEmp = emps.find(e => e.id === users.find(u => u.username === 'head1').employee_id);
  const member = emps.find(e => e.department_id === headEmp.department_id && e.id !== headEmp.id && e.status === 'active');
  const d0 = addDays(today, 30);
  await db.insert('leave', { code: 'QA-AV1', employee_id: member.id, kind: 'annual', status: 'approved', start_date: d0, end_date: d0, days: 1, reason: 'x' });
  await db.insert('leave', { code: 'QA-AV2', employee_id: member.id, kind: 'annual', status: 'pending', start_date: addDays(d0, 1), end_date: addDays(d0, 1), days: 1, reason: 'x' });
  const hol = await post('/shifts/holidays', { day: addDays(d0, 2), name: 'Nghỉ bù QA', kind: 'compensatory', decision_ref: 'QĐ-01/2026', compensates_for: addDays(d0, -5) });
  assert.equal(hol.status, 200, JSON.stringify(hol.data));
  assert.equal((await post('/shifts/holidays', { day: addDays(d0, 3), name: 'Lễ' })).status, 422, 'kind defaults to national, which needs a decision reference');
  assert.equal((await post('/shifts/holidays', { day: addDays(d0, 3), name: 'Lễ', decision_ref: 'NĐ-QA' })).status, 200);
  const av = await call(`/shifts/availability?start=${d0}&days=3`, { token: head });
  assert.equal(av.status, 200);
  const days = av.data.employees.find(e => e.employee_id === member.id).days;
  assert.deepEqual(days.map(x => x.state), ['leave', 'leave_pending', 'holiday']);
  assert.equal(av.data.summary[0].leave >= 1, true); assert.equal(av.data.summary[1].leave_pending >= 1, true);
  const absent = await call(`/shifts/absent?day=${d0}`, { token: head }); assert.ok(absent.data.some(a => a.leave_code === 'QA-AV1'));
  const kips = await call('/shifts/kips', { token: await login('fm1') }); assert.equal(kips.data.length, 4);
  // personal schedule
  const nv = await login('nv010');
  assert.equal((await call('/shifts/schedule?start=2026-02-30x', { token: nv })).status, 422);
  const sch = await call(`/shifts/schedule?start=${d0}&days=0`, { token: nv }); assert.equal(sch.data[0].days.length, 1, 'at least one day');
  const nvEmp = emp('NV010'); await db.update('employees', nvEmp.id, { status: 'resigned' });
  assert.equal((await call('/shifts/schedule', { token: nv })).status, 401, 'inactive employee cannot access schedule');
  await db.update('employees', nvEmp.id, { status: 'active' });
  const adminChanges = await call('/shifts/change-requests', { token: nv }); assert.equal(adminChanges.status, 200);
});
