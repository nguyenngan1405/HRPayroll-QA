// Boundary and negative cases for contracts, production OT assignment, leave decisions/delegations, work calendar and
// attendance review. Each assertion checks a business outcome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';
import { reviewAttendance } from '../03_BACKEND_API/lib/calculations/attendance-review.mjs';
import { standardDaysFor, isWeeklyRestDay, officeWorkDays, scheduledDates } from '../03_BACKEND_API/lib/calculations/work-calendar.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
test.after(() => h.cleanup());
const T = {}; for (const u of ['hr1', 'acc1', 'ceo1', 'cfo1', 'head1', 'head4', 'fm1', 'fm2', 'nv010', 'sx010']) T[u] = await login(u);
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const nextDow = (from, dow) => { let d = from; while (new Date(d + 'T00:00:00Z').getUTCDay() !== dow) d = addDays(d, 1); return d; };
const base = { minimum_wage_region: 1, pay_unit: 'month', salary: 12000000 };

test('contracts: list filters, invalid work type, statutory exception, expiry termination, renewal of a short-term contract', async () => {
  assert.ok((await call('/contracts?kind=fixed_term&employee_code=NV0', { token: T.hr1 })).data.items.every(c => ['fixed_term', 'short_term'].includes(c.kind)));
  assert.equal((await post('/contracts', T.hr1, { ...base, employee_code: 'NV030', kind: 'indefinite', start_date: '2027-03-01', work_type: 'seasonal' })).status, 422);
  // two consecutive fixed terms then a third only with a statutory exception
  const a = await post('/contracts', T.hr1, { ...base, employee_code: 'NV031', kind: 'fixed_term', start_date: '2027-01-01', end_date: '2027-06-30' });
  const b = await post(`/contracts/${a.data.id}/renew`, T.hr1, { kind: 'fixed_term', end_date: '2027-12-31' }); assert.equal(b.status, 200, JSON.stringify(b.data));
  assert.equal((await post(`/contracts/${b.data.id}/renew`, T.hr1, { kind: 'fixed_term', end_date: '2028-06-30' })).status, 422);
  const c = await post(`/contracts/${b.data.id}/renew`, T.hr1, { kind: 'short_term', end_date: '2028-01-20', statutory_exception: true });
  assert.equal(c.status, 200, JSON.stringify(c.data)); assert.equal(c.data.kind, 'fixed_term');
  assert.equal((await post('/contracts', T.hr1, { ...base, employee_code: 'NV031', kind: 'fixed_term', start_date: '2028-02-01', end_date: '2028-05-01' })).status, 422, 'third consecutive');
  // expiry on the end date is accepted without notice; a later date is not
  const exp = await post(`/contracts/${c.data.id}/terminate`, T.hr1, { reason: 'Hết hạn', initiated_by: 'expiry', effective_date: '2028-01-20' });
  assert.equal(exp.status, 200); assert.equal(exp.data.notice, null);
  // fixed term under 12 months: 3 working days
  const s = await post('/contracts', T.hr1, { ...base, employee_code: 'NV032', kind: 'fixed_term', start_date: '2027-01-04', end_date: '2027-06-30' });
  const short = await post(`/contracts/${s.data.id}/terminate`, T.hr1, { reason: 'Nghỉ', initiated_by: 'employer', effective_date: '2027-02-03', notice_date: '2027-02-01' });
  assert.match(short.data.detail, /3 ngày làm việc.*Điều 36/);
  assert.equal((await post(`/contracts/${s.data.id}/terminate`, T.hr1, { reason: 'Nghỉ', initiated_by: 'employer', effective_date: '2027-02-04', notice_date: '2027-02-01' })).status, 200);
  assert.equal((await post(`/contracts/${s.data.id}/terminate`, T.hr1, { reason: 'Nghỉ' })).status, 409, 'already terminated');
  assert.equal((await post('/contracts/999999/terminate', T.hr1, { reason: 'x' })).status, 404);
});

test('production: order dates, order of another workshop, OT outside the order window', async () => {
  const d = nextDow(addDays(today, 10), 3);
  const o = await post('/production-orders', T.fm1, { code: 'LSX-B1', work_date: d, start_date: d, end_date: addDays(d, 2), title: 'Đơn hàng A' });
  assert.equal(o.status, 200); assert.equal(o.data.end_date, addDays(d, 2));
  const other = await post('/production-orders', T.fm2, { code: 'LSX-B2', work_date: d });
  const emps = (await call('/employees?page_size=200', { token: T.fm1 })).data.items.filter(e => e.block === 'production' && e.code !== 'SX001');
  const codes = [emps[0].code];
  assert.equal((await post('/overtime-assignments', T.fm1, { work_date: d, start_time: '15:00', end_time: '16:00', employee_codes: codes, production_order_code: 'LSX-B2' })).status, 422, 'order of another workshop');
  assert.equal((await post('/overtime-assignments', T.fm1, { work_date: addDays(d, 5), start_time: '15:00', end_time: '16:00', employee_codes: codes, production_order_code: 'LSX-B1' })).status, 422, 'outside order window');
  const ok = await post('/overtime-assignments', T.fm1, { work_date: addDays(d, 1), start_time: '15:00', end_time: '16:00', employee_codes: codes, production_order_id: o.data.id });
  assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.created, 1);
  assert.ok(other.status === 200);
});

test('leave: decision on a day with real punches is refused; existing row is replaced; delegation listing per role', async () => {
  const nv = (await db.all('users')).find(u => u.username === 'nv010');
  const d1 = nextDow(addDays(today, 30), 1), d2 = addDays(d1, 1);
  await db.insert('attendance', { employee_id: nv.employee_id, work_date: d1, check_in: '08:00', status: 'present', work_day: 0 });
  await db.insert('attendance', { employee_id: nv.employee_id, work_date: d2, status: 'absent', work_day: 0 });
  const r1 = await post('/leave', T.nv010, { kind: 'unpaid', start_date: d1, end_date: d1, reason: 'x' });
  assert.equal((await post(`/leave/${r1.data.id}/decision`, T.head4, { approve: true })).status, 409);
  const r2 = await post('/leave', T.nv010, { kind: 'unpaid', start_date: d2, end_date: d2, reason: 'x' });
  assert.equal((await post(`/leave/${r2.data.id}/decision`, T.head4, { approve: true })).data.status, 'approved');
  const rows = (await db.all('attendance')).filter(a => a.employee_id === nv.employee_id && a.work_date === d2);
  assert.equal(rows.length, 1); assert.equal(rows[0].status, 'leave'); assert.equal(rows[0].unpaid, true);
  assert.equal((await post('/leave/delegations/UQ1/revoke', T.head1)).status, 404, 'nothing delegated yet');
  const dl = await post('/leave/delegations', T.fm1, { to_username: 'cfo1', start_date: today, end_date: addDays(today, 3), reason: 'Công tác' });
  assert.equal(dl.status, 200);
  assert.ok((await call('/leave/delegations', { token: T.cfo1 })).data.some(x => x.id === dl.data.id && x.active), 'receiver sees it');
  assert.ok((await call('/leave/delegations', { token: T.ceo1 })).data.some(x => x.id === dl.data.id), 'Board sees all');
  assert.equal((await call('/leave/delegations', { token: T.head4 })).data.some(x => x.id === dl.data.id), false, 'unrelated manager does not');
  assert.equal((await call('/leave/delegations', { token: T.nv010 })).data.length, 0);
});

test('work calendar: weekly rest by contract week, part-time, fixed standard days, invalid week, holiday on roster', () => {
  assert.throws(() => officeWorkDays({ office_work_days: [1, 9] }), /không hợp lệ/);
  assert.throws(() => officeWorkDays({ office_work_days: [] }), /không hợp lệ/);
  const worker = { id: 1, block: 'production' };
  assert.equal(isWeeklyRestDay({ date: '2026-12-06', employee: worker, contract: { work_days: [1, 2, 3, 4, 5] }, config: {} }), true, 'Sunday off by contract week');
  assert.equal(isWeeklyRestDay({ date: '2026-12-05', employee: { ...worker, work_type: 'part_time' }, contract: null, config: {} }), true, 'part-time follows office week');
  assert.equal(isWeeklyRestDay({ date: '2026-12-05', employee: worker, contract: null, config: {} }), false, 'production works Saturday');
  assert.equal(isWeeklyRestDay({ date: '2026-12-05', employee: worker, assignedShift: 'OFF' }), true);
  assert.deepEqual(standardDaysFor({ employee: worker, contract: null, config: { standard_days_mode: 'fixed', standard_days: 26 }, period: { start: '2026-11-26', end: '2026-12-25' } }), { days: 26, source: 'config_fixed' });
  assert.equal(standardDaysFor({ employee: worker, contract: { standard_days: 24 }, period: { start: '2026-11-26', end: '2026-12-25' } }).source, 'contract');
  const holiday = scheduledDates({ employee: worker, start: '2026-09-01', end: '2026-09-03', assignments: [{ employee_id: 1, work_date: '2026-09-03' }], holidays: [{ day: '2026-09-02' }, '2026-09-01'], paidHolidayKeys: new Set(['1:2026-09-02']) });
  assert.deepEqual(holiday, ['2026-09-02', '2026-09-03']);
  // resigned before the period: empty window -> roster only
  const gone = standardDaysFor({ employee: { ...worker, resigned_on: '2026-11-20' }, period: { start: '2026-11-26', end: '2026-12-25' }, assignments: [{ employee_id: 1, work_date: '2026-11-27' }] });
  assert.equal(gone.source, 'roster');
});

test('attendance review: holidays by block, inferred shifts, unknown schedule, short and full months', () => {
  const dates = ['2026-12-07', '2026-12-08', '2026-12-09'];
  const office = { id: 1, block: 'office', hired_on: '2020-01-01' };
  const row = (d, extra = {}) => ({ employee_id: 1, work_date: d, status: 'present', work_day: 1, regular_minutes: 480, standard_minutes: 480, check_in: '08:00', check_out: '17:00', ...extra });
  const full = reviewAttendance({ employee: office, dates, attendance: dates.map(d => row(d)), assignments: [], contracts: [], config: {}, holidays: [], includeDays: true });
  assert.equal(full.status, 'full'); assert.equal(full.days.length, 3);
  const prodOnly = reviewAttendance({ employee: office, dates, attendance: [row(dates[0]), row(dates[1])], assignments: [], contracts: [], config: {}, holidays: [{ day: dates[2], applies_to: 'production' }] });
  assert.equal(prodOnly.status, 'review', 'a production-only holiday does not excuse office staff');
  const allHol = reviewAttendance({ employee: office, dates, attendance: [row(dates[0]), row(dates[1])], assignments: [], contracts: [], config: {}, holidays: [{ day: dates[2], applies_to: 'all' }] });
  assert.equal(allHol.status, 'full');
  const half = reviewAttendance({ employee: office, dates, attendance: dates.map(d => row(d, { work_day: 0.5, regular_minutes: 240 })), assignments: [], contracts: [], config: {}, holidays: [] });
  assert.equal(half.status, 'short'); assert.equal(half.missing_days, 1.5);
  const worker = { id: 1, block: 'production', hired_on: '2020-01-01' };
  const unknown = reviewAttendance({ employee: worker, dates, attendance: [], assignments: [], contracts: [], config: {}, holidays: [] });
  assert.deepEqual([unknown.status, unknown.scheduled_days, unknown.missing_days], ['unknown_schedule', null, null]);
  const inferred = reviewAttendance({ employee: worker, dates, attendance: [row(dates[0], { shift: 'CA1' })], assignments: [], contracts: [], config: {}, holidays: [] });
  assert.equal(inferred.inferred_days, 1);
  const off = reviewAttendance({ employee: worker, dates, attendance: [], assignments: dates.map(d => ({ work_date: d, shift: 'OFF' })), contracts: [], config: {}, holidays: [] });
  assert.equal(off.status, 'no_scheduled_days');
  const ended = reviewAttendance({ employee: office, dates, attendance: [], assignments: [], contracts: [{ start_date: '2020-01-01', end_date: '2026-12-07', status: 'terminated', terminated_on: '2026-12-07' }], config: {}, holidays: [], includeDays: true });
  assert.deepEqual(ended.days.map(d => d.status), ['unrecorded', 'outside_employment', 'outside_employment']);
});

test('more boundaries: guide with Sunday week and string holidays, resigned employee, OT rejection, shift reads, two delegations', async () => {
  const { standardDaysGuide } = await import('../03_BACKEND_API/lib/calculations/contract-rules.mjs');
  const { contractAlerts } = await import('../03_BACKEND_API/lib/validation/contract.mjs');
  const g = standardDaysGuide({ period: { year: 2026, month: 12, start: '2026-11-26', end: '2026-12-25' }, config: { office_work_days: [0, 1, 2, 3, 4, 5] }, holidays: ['2026-12-01', '2027-01-01'] });
  assert.deepEqual(g.holidays_in_period, ['2026-12-01']); assert.match(g.explanation[0], /CN, T2/); assert.equal(g.office_days, 26);
  assert.deepEqual(contractAlerts({ contracts: [{ id: 1, employee_id: 1, kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-12-20', status: 'active' }],
    employees: [{ id: 1, status: 'active', resigned_on: '2026-12-10' }], today: '2026-12-04' }), [], 'leaving before the end date: no renewal alert');
  // OT rejected by the Board for a department head's own OT
  const head = (await db.all('users')).find(u => u.username === 'head1');
  const o = await db.insert('overtime', { employee_id: head.employee_id, work_date: nextDow(addDays(today, 20), 2), minutes: 90, day_type: 'weekday', status: 'pending' });
  assert.equal((await post(`/overtime/${o.id}/decision`, T.head1, { approve: true })).status, 403, 'self');
  assert.equal((await post(`/overtime/${o.id}/decision`, T.ceo1, { approve: false, note: 'Không cần thiết' })).data.status, 'rejected');
  assert.ok((await call('/overtime?status=rejected', { token: T.ceo1 })).data.items.some(x => x.id === o.id && x.hours === 1.5));
  // shift reads
  assert.ok(Array.isArray((await call('/shifts/holidays', { token: T.nv010 })).data));
  const mine = (await call('/shifts/schedule?days=3', { token: T.sx010 })).data[0];
  assert.equal(mine.days.length, 3); assert.equal(mine.days[0].date, today);
  assert.equal((await call('/shifts/change-requests', { token: T.sx010 })).status, 200);
  assert.equal((await post('/shifts/rotation', T.fm2, { days: 1 })).status, 200, 'rotation from today when no start is given');
  // two delegations: revoking one keeps the other
  const s1 = addDays(today, 40), s2 = addDays(today, 50);
  const d1 = await post('/leave/delegations', T.head1, { to_username: 'ceo1', start_date: s1, end_date: addDays(s1, 2), reason: 'Công tác 1' });
  const d2 = await post('/leave/delegations', T.head1, { to_username: 'cfo1', start_date: s2, end_date: addDays(s2, 2), reason: 'Công tác 2' });
  assert.equal((await post(`/leave/delegations/${d1.data.id}/revoke`, T.head1)).status, 200);
  const mineD = (await call('/leave/delegations', { token: T.head1 })).data;
  assert.ok(mineD.find(x => x.id === d1.data.id).revoked_at); assert.ok(!mineD.find(x => x.id === d2.data.id).revoked_at);
});

test('production OT assignment on a public holiday and for a part-time worker', async () => {
  const d = nextDow(addDays(today, 60), 2);
  await db.insert('holidays', { day: d, name: 'Ngày lễ kiểm thử', kind: 'national' });
  const emps = (await call('/employees?page_size=200', { token: T.fm2 })).data.items.filter(e => e.block === 'production' && !['SX002'].includes(e.code));
  const r = await post('/overtime-assignments', T.fm2, { work_date: d, start_time: '07:00', end_time: '09:00', employee_codes: [emps[1].code], reason: 'Đơn gấp' });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.created, 1);
  const pt = (await db.all('employees')).find(e => e.code === emps[2].code);
  await db.update('employees', pt.id, { work_type: 'part_time' });
  const r2 = await post('/overtime-assignments', T.fm2, { work_date: addDays(d, 1), start_time: '18:00', end_time: '19:00', employee_codes: [pt.code], reason: 'Ca bổ sung' });
  assert.equal(r2.status, 200, JSON.stringify(r2.data));
});

test('precise refusals: termination type, new policy without instrument/source, contract list without a code filter', async () => {
  const c = await post('/contracts', T.hr1, { ...base, employee_code: 'NV034', kind: 'indefinite', start_date: '2026-01-02' });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const bad = await post(`/contracts/${c.data.id}/terminate`, T.hr1, { reason: 'x', initiated_by: 'other', effective_date: today });
  assert.match(bad.data.detail, /Hình thức chấm dứt/);
  const mutual = await post(`/contracts/${c.data.id}/terminate`, T.hr1, { reason: 'Thỏa thuận', effective_date: today });
  assert.equal(mutual.status, 200); assert.deepEqual([mutual.data.initiated_by, mutual.data.notice], ['mutual', null]);
  const np = (b) => post('/policies/insurance', T.acc1, { effective_from: '2027-07-01', ...b });
  assert.match((await np({})).data.detail, /instrument/);
  assert.match((await np({ instrument: 'NĐ x', source_url: 'http://example.org' })).data.detail, /https/);
  assert.equal((await call('/contracts?kind=fixed_term', { token: T.ceo1 })).status, 200);
  // an OT row recorded without minutes (imported) is listed as 0 hours instead of NaN
  const w = (await db.all('users')).find(u => u.username === 'sx010');
  const o = await db.insert('overtime', { employee_id: w.employee_id, work_date: nextDow(addDays(today, 70), 2), day_type: 'weekday', status: 'pending' });
  const row = (await call('/overtime?status=pending&page_size=200', { token: T.fm2 })).data.items.find(x => x.id === o.id);
  assert.deepEqual([row.hours, row.night_hours, row.can_decide], [0, 0, true]);
});
