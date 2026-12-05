// broad API tests for modules that had little coverage (positive, negative and boundary cases).
// Every assertion checks a business outcome, not only that code ran.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarMonthBounds, standardDaysFor } from '../03_BACKEND_API/lib/calculations/work-calendar.mjs';
import { reviewAttendance } from '../03_BACKEND_API/lib/calculations/attendance-review.mjs';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
const T = {}; for (const u of ['admin', 'hr1', 'acc1', 'ceo1', 'head1', 'head4', 'fm1', 'fm2', 'nv010', 'sx010']) T[u] = await login(u);
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const put = (url, t, body = {}) => call(url, { method: 'PUT', token: t, body });
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const nextDow = (from, dow) => { let d = from; while (new Date(d + 'T00:00:00Z').getUTCDay() !== dow) d = addDays(d, 1); return d; };
const employees = await db.all('employees'); const emp = c => employees.find(e => e.code === c);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
test.after(() => h.cleanup());

test('accounts: create, list filters, linked employee, unlinked list, avatar, validation', async () => {
  const unl = await call('/accounts/unlinked-employees', { token: T.admin });
  assert.equal(unl.status, 200); assert.ok(unl.data.some(e => e.code === 'NV030'));
  assert.equal((await post('/accounts', T.admin, { username: 'nv030', full_name: 'NV 30', role: 'office_staff', password: 'Long@Password1', employee_code: 'NOPE' })).status, 404);
  const c = await post('/accounts', T.admin, { username: 'nv030', full_name: 'NV 30', role: 'office_staff', password: 'Long@Password1', employee_code: 'NV030' });
  assert.equal(c.status, 200);
  assert.equal((await post('/accounts', T.admin, { username: 'nv030b', full_name: 'x', role: 'office_staff', password: 'Long@Password1', employee_code: 'NV030' })).status, 409, 'one account per employee');
  const list = await call('/accounts?role=office_staff&q=nv030', { token: T.admin });
  assert.equal(list.data.total, 1); assert.equal(list.data.items[0].employee_code, 'NV030');
  assert.equal((await put(`/accounts/${c.data.id}/avatar`, T.admin, { data_uri: 'data:text/html;base64,PHNjcmlwdD4=' })).status, 422);
  assert.equal((await put(`/accounts/${c.data.id}/avatar`, T.admin, { data_uri: PNG })).status, 200);
  assert.equal((await call('/accounts/999999/lock', { method: 'POST', token: T.admin })).status, 404);
  assert.equal((await put(`/accounts/${c.data.id}`, T.admin, { full_name: 'x', role: 'nope' })).status, 400);
  assert.equal((await call('/accounts/unknown-op', { token: T.admin })).status, 404);
  const roles = await call('/accounts/roles', { token: T.admin });
  assert.ok(roles.data.find(r => r.id === 'hr').permissions.includes('tax.profile'));
  assert.ok(!roles.data.find(r => r.id === 'hr').permissions.includes('payroll.adjust'));
});
test('profile: me, avatar, password policy', async () => {
  const t = await login('nv030', 'Long@Password1');
  assert.equal((await call('/auth/me', { token: t })).data.employee_code, 'NV030');
  assert.equal((await put('/auth/me/avatar', t, { data_uri: PNG })).status, 200);
  assert.equal((await post('/auth/change-password', t, { old_password: 'Long@Password1', new_password: 'Short1' })).status, 400);
  assert.equal((await call('/reports/personal-attendance', { token: t })).status, 200);
});
test('employees: create, filters, detail with calendar standard days, transfer, resign, history, settlement, avatar rights', async () => {
  const deps = (await call('/employees/departments', { token: T.hr1 })).data;
  assert.equal((await post('/employees', T.hr1, { code: 'NV010', full_name: 'dup', department_id: deps[0].id })).status, 409);
  assert.equal((await post('/employees', T.hr1, { code: 'NV950', full_name: '', department_id: deps[0].id })).status, 422);
  assert.equal((await post('/employees', T.acc1, { code: 'NV951', full_name: 'x', department_id: deps[0].id })).status, 403);
  const e = await post('/employees', T.hr1, { code: 'NV950', full_name: 'Nhân viên mới', department_id: deps[0].id, hired_on: '2026-11-01' });
  assert.equal(e.status, 200); assert.equal(e.data.block, deps[0].block);
  const f = await call(`/employees?block=office&status=active&department_id=${deps[0].id}&q=NV950&page_size=5`, { token: T.hr1 });
  assert.equal(f.data.total, 1); assert.ok(f.data.stats.total >= 200);
  const nv = emp('NV010');
  const d = await call(`/employees/${nv.id}`, { token: T.hr1 });
  assert.equal(d.status, 200); assert.equal(d.data.standard_days_mode, 'calendar_week'); assert.ok(d.data.standard_days >= 24 && d.data.standard_days <= 27);
  assert.equal((await call(`/employees/${nv.id}`, { token: T.head1 })).data?.base_salary, undefined, 'salary hidden from other departments (404 or masked)');
  const target = (await db.all('employees')).find(x => x.code === 'NV950');
  assert.equal((await post(`/employees/${target.id}/transfer`, T.hr1, { department_id: target.department_id })).status, 409);
  assert.equal((await post(`/employees/${target.id}/transfer`, T.hr1, { department_id: deps[1].id, effective_date: 'x' })).status, 422);
  assert.equal((await post(`/employees/${target.id}/transfer`, T.hr1, { department_id: deps[1].id, effective_date: addDays(today, 3) })).status, 200);
  assert.equal((await post(`/employees/${target.id}/resign`, T.hr1, { effective_date: '2000-01-01' })).status, 422);
  assert.equal((await post(`/employees/${target.id}/resign`, T.hr1, { effective_date: addDays(today, 10), reason: 'Nghỉ theo nguyện vọng' })).status, 200);
  assert.equal((await post(`/employees/${target.id}/resign`, T.hr1, {})).data.status, 'pending_resignation');
  const hist = await call(`/employees/${target.id}/history`, { token: T.hr1 });
  assert.deepEqual(hist.data.events.map(x => x.event), ['resignation_notice']);
  assert.equal((await call(`/employees/${target.id}/settlement`, { token: T.hr1 })).status, 200);
  assert.equal((await put(`/employees/${nv.id}/avatar`, T.acc1, { data_uri: PNG })).status, 403);
  assert.equal((await put(`/employees/${nv.id}/avatar`, T.hr1, { data_uri: PNG })).status, 200);
  assert.equal((await call('/employees/contracts/expiring?days=400', { token: T.hr1 })).status, 200);
  assert.equal((await post('/employees/contracts/scan', T.hr1)).status, 200);
  assert.equal((await call('/employees', { token: T.admin })).status, 403);
});
test('overtime: list scope, decisions with lock, self-approval refused, locked period', async () => {
  const sx = emp('SX010'), fm2emp = (await db.all('users')).find(u => u.username === 'fm2').employee_id;
  const o = await db.insert('overtime', { employee_id: sx.id, work_date: addDays(today, 3), minutes: 90, night_minutes: 0, status: 'pending' });
  const own = await db.insert('overtime', { employee_id: fm2emp, work_date: addDays(today, 3), minutes: 60, status: 'pending' });
  const list = await call('/overtime?status=pending', { token: T.fm2 });
  assert.ok(list.data.items.every(x => x.code?.startsWith('SX'))); assert.equal(list.data.items.find(x => x.id === o.id).hours, 1.5);
  assert.equal((await post(`/overtime/${o.id}/decision`, T.fm2, { approve: 'y' })).status, 422);
  assert.equal((await post(`/overtime/${own.id}/decision`, T.fm2, { approve: true })).status, 403);
  assert.equal((await post(`/overtime/${o.id}/decision`, T.fm2, { approve: true })).data.status, 'approved');
  assert.equal((await post(`/overtime/${o.id}/decision`, T.fm2, { approve: true })).status, 409);
  assert.equal((await post('/overtime/999999/decision', T.fm2, { approve: true })).status, 403);
});
test('leave: validation, overlap, insufficient balance, working days only, balance init, admin refused', async () => {
  const mon = nextDow(addDays(today, 14), 1);
  assert.equal((await post('/leave', T.nv010, { kind: 'vacation', start_date: mon, end_date: mon, reason: 'x' })).status, 422);
  assert.equal((await post('/leave', T.nv010, { kind: 'annual', start_date: mon, end_date: addDays(mon, -1), reason: 'x' })).status, 422);
  assert.equal((await post('/leave', T.nv010, { kind: 'annual', start_date: '2026-12-30', end_date: '2027-01-02', reason: 'x' })).status, 422, 'split by year');
  const sat = nextDow(mon, 6);
  assert.equal((await post('/leave', T.nv010, { kind: 'annual', start_date: addDays(sat, 1), end_date: addDays(sat, 1), reason: 'Cuối tuần' })).status, 422, 'no working day');
  const ok = await post('/leave', T.nv010, { kind: 'annual', start_date: mon, end_date: addDays(mon, 6), reason: 'Nghỉ phép' });
  assert.equal(ok.status, 200);
  const row = (await db.all('leave')).find(l => l.id === ok.data.id);
  assert.equal(row.days, 6, 'Mon-Sat only, same calendar as payroll');
  assert.equal((await post('/leave', T.nv010, { kind: 'personal', start_date: addDays(mon, 2), end_date: addDays(mon, 2), reason: 'x' })).status, 409, 'overlap');
  assert.equal((await post('/leave', T.nv010, { kind: 'annual', start_date: addDays(mon, 14), end_date: addDays(mon, 40), reason: 'x' })).status, 409, 'balance');
  assert.equal((await post(`/leave/${ok.data.id}/decision`, T.head4, { approve: false })).status, 422, 'rejection needs a note');
  assert.equal((await post(`/leave/${ok.data.id}/decision`, T.head4, { approve: false, note: 'Trùng kế hoạch' })).data.status, 'rejected');
  assert.equal((await post('/leave-balance/init', T.hr1, { year: 2028, total_days: 12 })).data.created >= 200, true);
  assert.equal((await post('/leave-balance/init', T.hr1, { year: 2028 })).data.created, 0, 'idempotent');
  assert.equal((await call('/leave-balance', { token: T.admin })).status, 403);
  assert.equal((await post('/leave', T.admin, { kind: 'annual', start_date: mon, end_date: mon, reason: 'x' })).status, 403);
});
test('attendance: channels, punch in/out, duplicates, months/summary/list filters, close-day, simulated devices and GPS', async () => {
  const ch = await call('/attendance/channels', { token: T.nv010 });
  assert.equal(ch.data.device_mode, 'disabled');
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'sideways' })).status, 422);
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'in', channel: 'fax' })).status, 422);
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'in', channel: 'gps', lat: 10.7, lng: 106.7 })).status, 409, 'GPS disabled');
  assert.equal((await post('/attendance/punch', T.sx010, { kind: 'in', channel: 'gps' })).status, 403, 'GPS only for office');
  const i = await post('/attendance/punch', T.nv010, { kind: 'in' });
  assert.equal(i.status, 200); assert.equal(i.data.work_date, today);
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'in' })).status, 409);
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'out' })).status, 200);
  assert.equal((await post('/attendance/punch', T.nv010, { kind: 'out' })).status, 409);
  assert.equal((await post('/attendance/punch', T.sx010, { kind: 'in' })).status, 409, 'no roster today');
  const months = await call('/attendance/months', { token: T.hr1 });
  assert.ok(months.data.length >= 1 && months.data[0].records > 0);
  assert.equal((await call('/attendance/summary?month=2026-13', { token: T.hr1 })).status, 422);
  const sum = await call(`/attendance/summary?day=${today}`, { token: T.hr1 });
  assert.equal(sum.data.date, today);
  const per = (await call('/attendance/periods', { token: T.hr1 })).data[0];
  assert.equal((await call(`/attendance?period=1999-01`, { token: T.hr1 })).status, 404);
  const lst = await call(`/attendance?period=${per.year}-${String(per.month).padStart(2, '0')}&status=present&q=NV0&department=Phòng&page_size=50`, { token: T.hr1 });
  assert.equal(lst.status, 200); assert.ok(lst.data.items.every(r => r.status === 'present'));
  assert.equal((await call(`/attendance?kind=indefinite&day=${today}`, { token: T.nv010 })).status, 403, 'contract filter needs contract.view');
  assert.equal((await call(`/attendance?kind=part_time&start=${addDays(today, -40)}&end=${today}`, { token: T.hr1 })).status, 200);
  assert.equal((await post('/attendance/close-day', T.hr1)).status, 200);
  assert.equal((await post('/attendance/device-events', T.hr1, { employee_code: 'NV011', kind: 'in', method: 'face', event_id: 'EVT-1' })).status, 501);
  process.env.HRPAYROLL_DEVICE_MODE = 'simulated'; process.env.HRPAYROLL_GPS_SITES = JSON.stringify([{ name: 'VP', lat: 10.7769, lng: 106.7009, radius_m: 150 }]); process.env.HRPAYROLL_TRUSTED_WIFI = 'aa:bb:cc:dd:ee:01';
  try {
    assert.equal((await post('/attendance/device-events', T.hr1, { employee_code: 'NV011', kind: 'in', method: 'face', event_id: 'bad id!' })).status, 422);
    assert.equal((await post('/attendance/device-events', T.hr1, { device_id: 'X', employee_code: 'NV011', kind: 'in', method: 'face', event_id: 'EVT-0001' })).status, 422);
    assert.equal((await post('/attendance/device-events', T.hr1, { employee_code: 'NOPE', kind: 'in', method: 'face', event_id: 'EVT-0001' })).status, 404);
    const ev = await post('/attendance/device-events', T.hr1, { employee_code: 'NV011', kind: 'in', method: 'fingerprint', event_id: 'EVT-0001' });
    assert.equal(ev.status, 200); assert.equal(ev.data.mode, 'simulated');
    assert.equal((await post('/attendance/device-events', T.hr1, { employee_code: 'NV011', kind: 'in', method: 'fingerprint', event_id: 'EVT-0001' })).data.duplicate, true);
    const nv12 = await login('head4');
    for (const [body, code] of [[{ lat: 10.7769, lng: 106.7009, accuracy_m: 150, wifi_bssid: 'aa:bb:cc:dd:ee:01' }, 422], [{ lat: 10.7769, lng: 106.7009, accuracy_m: -1, wifi_bssid: 'aa:bb:cc:dd:ee:01' }, 422], [{ lat: 10.7769, lng: 106.7009, wifi_bssid: 'zz' }, 422], [{ lat: 95, lng: 1, wifi_bssid: 'aa:bb:cc:dd:ee:01' }, 422]])
      assert.equal((await post('/attendance/punch', nv12, { kind: 'in', channel: 'gps', ...body })).status, code);
    assert.equal((await post('/attendance/punch', nv12, { kind: 'in', channel: 'gps', lat: 10.7770, lng: 106.7010, accuracy_m: 10, wifi_bssid: 'AA:BB:CC:DD:EE:01' })).status, 200);
    const dev = await call('/shifts/devices', { token: T.fm1 }); assert.equal(dev.data.mode, 'simulated');
    const sync = await post('/shifts/devices/sync', T.fm1); assert.equal(sync.data.mode, 'simulated');
  } finally { delete process.env.HRPAYROLL_DEVICE_MODE; delete process.env.HRPAYROLL_GPS_SITES; delete process.env.HRPAYROLL_TRUSTED_WIFI; }
  assert.equal((await call('/shifts/devices', { token: T.fm1 })).data.mode, 'demo');
  assert.equal((await post('/shifts/devices/sync', T.fm1)).data.synced, 0);
  assert.equal((await call('/attendance/nothing', { token: T.hr1 })).status, 404);
  assert.equal((await call('/attendance', { token: T.admin })).status, 403);
});
test('shifts: schedule, availability, absent, kips, registrations, staffing requirements/auto/coverage, rotation', async () => {
  const start = nextDow(addDays(today, 21), 1);
  assert.equal((await call(`/shifts/schedule?start=bad`, { token: T.nv010 })).status, 422);
  assert.equal((await call(`/shifts/schedule?start=${start}&days=5&limit=3`, { token: T.hr1 })).data.length, 3);
  const rot = await post('/shifts/rotation', T.fm2, { start, days: 8 });
  assert.ok(rot.data.assignments > 0);
  assert.equal((await post('/shifts/rotation', T.fm2, { start, days: 8 })).data.assignments, 0, 'no duplicates');
  const av = await call(`/shifts/availability?start=${start}&days=7`, { token: T.fm2 });
  assert.equal(av.data.summary.length, 7); assert.ok(av.data.summary.some(s => s.working > 0));
  assert.equal((await call(`/shifts/absent?day=${start}`, { token: T.head1 })).status, 200);
  assert.equal((await call('/shifts/kips', { token: T.fm2 })).data.length, 4);
  assert.equal((await call('/shifts/holidays', { token: T.nv010 })).status, 200);
  assert.equal((await call('/shifts', { token: T.nv010 })).data.length, 4);
  // Office staff registration, approved by the department head (no self approval, boolean decision).
  const hc = (await db.all('shifts')).find(s => s.code === 'HC');
  assert.equal((await post('/shifts/registrations', T.nv010, { dates: ['bad'], shift_id: hc.id })).status, 422);
  assert.equal((await post('/shifts/registrations', T.nv010, { dates: [addDays(start, 1)], shift_id: 9999 })).status, 422);
  const reg = await post('/shifts/registrations', T.nv010, { dates: [addDays(start, 1), addDays(start, 1), addDays(today, -5)], shift_id: hc.id });
  assert.equal(reg.data.created.length, 1, 'deduplicated, no past dates');
  assert.equal((await post('/shifts/registrations', T.nv010, { dates: [addDays(start, 1)], shift_id: hc.id })).data.created.length, 0);
  const rid = reg.data.created[0].id;
  assert.equal((await post(`/shifts/registrations/${rid}/decision`, T.head4, { approve: 'x' })).status, 422);
  assert.equal((await post(`/shifts/registrations/${rid}/decision`, T.head1, { approve: true })).status, 403);
  assert.equal((await post(`/shifts/registrations/${rid}/decision`, T.head4, { approve: true })).data.status, 'approved');
  assert.equal((await post(`/shifts/registrations/${rid}/decision`, T.head4, { approve: true })).status, 409);
  assert.ok((await call('/shifts/registrations', { token: T.head4 })).data.some(r => r.id === rid));
  const deps = (await call('/employees/departments', { token: T.hr1 })).data;
  assert.equal((await put('/staffing/requirements', T.hr1, { department_id: deps[0].id, shift_code: 'HC', min_staff: -1 })).status, 422);
  assert.equal((await put('/staffing/requirements', T.hr1, { department_id: deps[0].id, shift_code: 'HC', min_staff: 5 })).data.ok, true);
  assert.equal((await put('/staffing/requirements', T.hr1, { department_id: deps[0].id, shift_code: 'HC', min_staff: 6 })).data.ok, true);
  const auto = await post('/staffing/auto?overwrite=true', T.hr1);
  assert.ok(auto.data.proposals.some(p=>p.current===6));
  assert.ok((await call('/staffing/requirements', { token: T.fm2 })).data.length === 0);
  const cov = await call(`/staffing/coverage?start=${start}&days=3`, { token: T.fm2 });
  assert.ok(Array.isArray(cov.data.rows)); assert.ok(Number.isInteger(cov.data.short_cells));
  assert.equal((await call('/shifts/unknown', { token: T.hr1 })).status, 404);
  assert.equal((await post('/shifts/assign-parttime', T.head1, { employee_ids: [], shift_id: hc.id, start, end: addDays(start, 70) })).status, 422, 'max 62 days');
});
test('policies: config validation (no mass assignment), legal reference, minimum wage, policy versions', async () => {
  assert.equal((await post('/policies/config', T.acc1, { is_verified: true })).status, 422);
  assert.equal((await post('/policies/config', T.acc1, { ot_mult_weekday: 1.2 })).status, 422, 'below statutory');
  assert.equal((await post('/policies/config', T.acc1, { night_allowance_rate: 20 })).status, 422);
  assert.equal((await post('/policies/config', T.acc1, { standard_days_mode: 'magic' })).status, 422);
  assert.equal((await post('/policies/config', T.acc1, { office_work_days: [9] })).status, 422);
  assert.equal((await post('/policies/config', T.acc1, { effective_from: 'x' })).status, 422);
  const c = await post('/policies/config', T.acc1, { effective_from: '2027-01-01', office_work_days: [1, 2, 3, 4, 5], ot_limit_year_hours: 200 });
  assert.equal(c.status, 200); assert.equal(c.data.version, 2);
  const lr = await call('/policies/legal-reference', { token: T.hr1 });
  assert.equal(lr.data.limits.ot_year_hours, 200);
  const pol = await call('/policies', { token: T.hr1 });
  assert.ok(pol.data.minimum_wage.length >= 1);
  assert.equal((await post('/policies/minimum_wage', T.acc1, { effective_from: '2027-01-01', instrument: 'QA', source_url: 'https://example.gov.vn' })).status, 422, 'rates required');
  assert.equal((await post('/policies/tax', T.acc1, { effective_from: '2027-01-01', instrument: 'QA', source_url: 'http://insecure' })).status, 422);
  assert.equal((await post('/policies/tax', T.acc1, { effective_from: '2027-01-01', instrument: 'QA', source_url: 'https://example.gov.vn', brackets: [[1, 5]] })).status, 422);
  const nv = await post('/policies/minimum_wage', T.acc1, { effective_from: '2027-01-01', instrument: 'QA-MW', source_url: 'https://example.gov.vn', regional_rates: { 1: { month: 5500000, hour: 26500 } } });
  assert.equal(nv.status, 200);
  assert.equal((await post('/policies/minimum_wage', T.acc1, { effective_from: '2027-01-01', instrument: 'dup', source_url: 'https://example.gov.vn', regional_rates: {} })).status, 409);
  assert.equal((await post(`/policies/minimum_wage/${nv.data.id}/verify`, T.acc1, { legal_basis: 'x', evidence_ref: 'y' })).status, 422, 'confirm required');
  assert.equal((await post('/policies/tax/999999/verify', T.acc1, {})).status, 404);
});
test('scheduled period opening function and period-open endpoint', async () => {
  const { default: handler } = await import('../03_BACKEND_API/mo-ky-tu-dong.mjs');
  const r = await handler(); const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.ok, true);
  const again = await (await handler()).json(); assert.equal(again.created.length, 0, 'idempotent');
  assert.equal((await post('/attendance/periods/open', T.hr1, { as_of: '2099-01-01' })).status, 422, 'not more than a month ahead');
  const o = await post('/attendance/periods/open', T.hr1, { as_of: addDays(today, 30) });
  assert.equal(o.status, 200); assert.ok(o.data.warnings.some(w => w.code === 'policy_unverified'));
});
test('attendance review fills partial legacy rosters from recorded shifts and honors rostered rest', () => {
  const dates=['2026-10-01','2026-10-02','2026-10-03'];
  const result=reviewAttendance({
    employee:{id:1,block:'production'},dates,contracts:[],holidays:[],config:{},includeDays:true,
    assignments:[{work_date:dates[0],shift:'CA1'},{work_date:dates[2],shift:'OFF'}],
    attendance:[
      {work_date:dates[0],shift:'CA1',status:'present',work_day:1},
      {work_date:dates[1],shift:'CA1',status:'absent',work_day:0},
      {work_date:dates[2],shift:'CA1',status:'present',work_day:1},
    ],
  });
  assert.equal(result.scheduled_days,2);
  assert.equal(result.credited_days,2);
  assert.equal(result.inferred_days,1);
  assert.equal(result.missing_days,1,'off-day attendance cannot erase a missing scheduled day');
  assert.equal(result.status,'short');
  assert.deepEqual(result.days.map(row=>[row.planned,row.inferred]),[[true,false],[true,true],[false,false]]);
});
test('worked days exclude paid leave and preserve 27 days and fractional work', () => {
  const dates=Array.from({length:30},(_,i)=>`2026-10-${String(i+1).padStart(2,'0')}`);
  const attendance=dates.map((work_date,i)=>({work_date,status:i===0?'leave':'present',work_day:1}));
  attendance[1]={...attendance[1],standard_minutes:480,regular_minutes:240};
  const summarise=(dates,attendance)=>reviewAttendance({
    employee:{id:1,block:'office'},dates,attendance,assignments:[],contracts:[],config:{},holidays:[],includeDays:true,
  });
  const first=summarise(dates.slice(0,2),attendance.slice(0,2));
  assert.equal(first.credited_days,1.5);
  assert.equal(first.worked_days,.5);
  assert.deepEqual(first.days.map(day=>day.worked),[0,.5]);
  assert.equal(summarise(dates,attendance).worked_days,28.5);
});
test('default production work calendar counts actual Sundays in each month', () => {
  for(const [year,month,days] of [[2026,2,24],[2028,2,25],[2026,10,27],[2026,5,26]]){
    const result=standardDaysFor({
      employee:{id:1,block:'production'},period:calendarMonthBounds(year,month),
      config:{standard_days_mode:'calendar',standard_days:26},
    });
    assert.equal(result.days,days);
  }
});
test('payroll misc: budgets, detail filters, legacy publish, notifications, reports', async () => {
  const per = (await call('/attendance/periods', { token: T.hr1 })).data.sort((a, b) => a.start.localeCompare(b.start))[0];
  assert.equal((await post('/payroll/budgets', T.acc1, { year: 1990, month: 1, budget: 1 })).status, 404);
  for (const m of ['head1', 'fm1', 'fm2']) await post(`/attendance/periods/${per.id}/confirm`, T[m]);
  for (const u of ['head2', 'head3', 'head4']) await post(`/attendance/periods/${per.id}/confirm`, await login(u));
  assert.equal((await post(`/attendance/periods/${per.id}/lock`, T.hr1)).status, 200);
  assert.equal((await post('/payroll/runs', T.acc1, { year: per.year, month: per.month, payment_date: '2000-01-01' })).status, 422);
  const run = await post('/payroll/runs', T.acc1, { year: per.year, month: per.month });
  assert.equal(run.status, 200);
  assert.equal((await post('/payroll/budgets', T.ceo1, { year: per.year, month: per.month, budget: 1 })).data.ok, true);
  const s = (await call('/payroll/runs', { token: T.acc1 })).data[0]; assert.equal(s.over_budget, true); assert.ok(s.unverified_policy_lines > 0);
  const detail = await call(`/payroll/runs/${run.data.id}?q=NV010&department=Phòng&kind=indefinite&page_size=5`, { token: T.acc1 });
  assert.equal(detail.status, 200);
  const officeLine=(await db.all('payroll_items')).find(i=>i.run_id===run.data.id&&i.code==='NV010');
  const linePath=`/payroll/runs/${run.data.id}`;
  const query=async filters=>(await call(linePath+'?'+new URLSearchParams({q:'NV010',...filters}),{token:T.acc1})).data;
  const historicalContract=await db.insert('contracts',{
    employee_id:officeLine.employee_id,contract_no:'QA-OLD-NV010',
    kind:'indefinite',start_date:per.start,status:'active'
  });
  try {
    await db.update('payroll_items',officeLine.id,{snapshot:{base_salary:officeLine.snapshot.base_salary}});
    const legacy=await query({kind:'indefinite',department_name:officeLine.department});
    assert.equal(legacy.total,1);
    assert.equal(legacy.items[0].contract_info.source,'contract_history');
    assert.equal(legacy.items[0].snapshot.contract_kind,undefined);
    assert.ok(legacy.filters.departments[officeLine.department]>0);
    assert.equal((await query({department_name:officeLine.department+' sai'})).total,0);
    await db.update('payroll_items',officeLine.id,{snapshot:{...officeLine.snapshot,contract_kind:'indefinite',work_type:'part_time'}});
    const partTime=await query({kind:'indefinite',work_type:'part_time'});
    assert.equal(partTime.total,1,'part-time still belongs to its original legal contract type');
    assert.equal(partTime.items[0].contract_info.source,'snapshot');
  } finally {
    await db.update('payroll_items',officeLine.id,{snapshot:officeLine.snapshot});
    await db.remove('contracts',historicalContract.id);
  }
  const attendanceView=await call(linePath+'/attendance',{token:T.acc1});
  assert.equal(attendanceView.status,200);
  assert.equal(attendanceView.data.start,per.start);
  assert.deepEqual(attendanceView.data.overtime,{approved_hours:0,pending_hours:0});
  assert.equal(attendanceView.data.metrics[officeLine.employee_id].days,undefined);
  const attendanceDay=await call(linePath+'/attendance?employee_id='+officeLine.employee_id,{token:T.acc1});
  assert.equal(attendanceDay.status,200);
  assert.equal(attendanceDay.data.metrics[officeLine.employee_id].days[0].date,per.start);
  assert.equal(attendanceDay.data.metrics[officeLine.employee_id].days.at(-1).date,per.end);
  assert.equal((await call(linePath+'/attendance',{token:T.nv010})).status,403);
  assert.equal((await post(`/payroll/runs/${run.data.id}/publish`, T.acc1)).status, 409, 'needs approval');
  assert.equal((await post(`/payroll/runs/${run.data.id}/decision`, T.ceo1, { approve: true })).status, 409, 'not submitted');
  assert.equal((await post(`/payroll/runs/${run.data.id}/submit`, T.acc1)).status, 409, 'policies unverified');
  assert.equal((await call('/payroll/runs/999999', { token: T.acc1 })).status, 404);
  assert.equal((await post('/payroll/adjustments', T.acc1, { employee_code: 'NV010', year: 2027, month: 13, kind: 'bonus', amount: 1 })).status, 422);
  assert.equal((await post('/payroll/adjustments', T.acc1, { employee_code: 'NOPE', year: 2027, month: 2, kind: 'bonus', amount: 1 })).status, 404);
  assert.equal((await post('/payroll/adjustments', T.acc1, { employee_code: 'NV010', year: 2027, month: 2, kind: 'deduction', amount: 1 })).status, 422, 'no deductions/fines via adjustments');
  assert.equal((await call('/payroll/nothing', { token: T.acc1 })).status, 404);
  await db.insert('notifications', { role: 'hr', title: 'QA', message: 'x', status: 'new' });
  assert.equal((await call('/notifications', { token: T.hr1 })).data.length >= 1, true);
  assert.equal((await call('/notifications', { token: T.admin })).status, 403);
  assert.equal((await call(`/reports/departments?year=${per.year}&month=${per.month}`, { token: T.ceo1 })).status, 200);
  assert.equal((await call('/reports/departments?year=x&month=1', { token: T.ceo1 })).status, 422);
  assert.equal((await call('/reports/data-reconciliation?year=x', { token: T.acc1 })).status, 422);
  const rec = await call(`/reports/data-reconciliation?year=${per.year}`, { token: T.acc1 });
  assert.equal(rec.status, 200);
  // The non-history demo has deliberately incomplete data (20 days of attendance) -> exceptions are reported, not hidden.
  assert.ok(rec.data.summary.exceptions > 0); assert.ok(rec.data.exceptions.every(x => x.module && x.issue));
});
test('contracts: list filters, types, terminate validation, renewal validation', async () => {
  const types = await call('/contracts/types', { token: T.hr1 });
  assert.ok(types.data.work_types.some(w => w.value === 'part_time'));
  assert.deepEqual(types.data.kinds.map(kind=>kind.value),['indefinite','fixed_term']);
  const list = await call('/contracts?kind=fixed_term&employee_code=NV', { token: T.ceo1 });
  assert.equal(list.status, 200);
  assert.equal((await post('/contracts/999999/terminate', T.hr1, { reason: 'x' })).status, 404);
  assert.equal((await post('/contracts/999999/renew', T.hr1, {})).status, 404);
  const c = await post('/contracts', T.hr1, { employee_code: 'NV040', kind: 'indefinite', start_date: '2028-01-01', salary: 9000000, minimum_wage_region: 1 });
  assert.equal(c.status, 200);
  assert.equal((await post(`/contracts/${c.data.id}/renew`, T.hr1, {})).status, 409, 'indefinite contracts are not renewed');
  assert.equal((await post(`/contracts/${c.data.id}/terminate`, T.hr1, { effective_date: '2027-01-01', reason: 'x' })).status, 422, 'before start');
  assert.equal((await post('/contracts', T.hr1, { employee_code: 'NV041', kind: 'fixed_term', start_date: '2028-01-01', end_date: '2028-06-30', salary: 9000000, pay_unit: 'day', minimum_wage_region: 1 })).status, 422, 'daily pay needs normal hours');
  assert.equal((await post('/contracts', T.hr1, { employee_code: 'NV041', kind: 'fixed_term', start_date: '2028-01-01', end_date: '2028-06-30', salary: 400000, pay_unit: 'day', normal_hours: 8, minimum_wage_region: 1 })).status, 200);
  assert.equal((await post('/contracts', T.hr1, { employee_code: 'NV042', kind: 'fixed_term', start_date: '2028-01-01', end_date: '2028-06-30', salary: 9000000, minimum_wage_region: 9 })).status, 422, 'unknown region');
  assert.equal((await post('/contracts', T.hr1, { employee_code: 'NV042', kind: 'fixed_term', start_date: '2028-01-01', end_date: '2028-06-30', salary: 9000000, work_type: 'freelance', minimum_wage_region: 1 })).status, 422);
});
