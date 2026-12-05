//  API tests: draft-run missing lines, income without attendance, locked-period backfill for
// roster/OT/shift changes, holiday decisions, shifts and production. Runs on the in-memory mock;
// with HRP_REAL_DB=1 (07_csdl_postgresql_that) it runs on a disposable PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
const T = {}; for (const u of ['hr1', 'acc1', 'ceo1', 'cfo1', 'head1', 'head2', 'head3', 'head4', 'fm1', 'fm2', 'nv010', 'sx010']) T[u] = await login(u);
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const employees = await db.all('employees');
const emp = code => employees.find(e => e.code === code);
const shifts = await db.all('shifts'); const S = code => shifts.find(s => s.code === code);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const nextDow = (from, dow) => { let d = from; while (new Date(d + 'T00:00:00Z').getUTCDay() !== dow) d = addDays(d, 1); return d; };
test.after(() => h.cleanup());

const periods = (await call('/attendance/periods', { token: T.hr1 })).data.sort((a, b) => a.start.localeCompare(b.start));
const prev = periods[0];
// Leaver with only back pay and a leaver with nothing: created before the period is calculated.
const office = employees.find(e => e.code === 'NV020');
const leaver = await db.insert('employees', { code: 'NV900', full_name: 'Nghỉ việc Truy lĩnh', department_id: office.department_id, department: office.department, block: 'office', status: 'resigned', hired_on: '2024-01-01', resigned_on: addDays(prev.start, -10), work_type: 'full_time', minimum_wage_region: 1, base_salary: 10000000, dependents: 0 });
await db.insert('employees', { code: 'NV901', full_name: 'Nghỉ việc Không phát sinh', department_id: office.department_id, department: office.department, block: 'office', status: 'resigned', hired_on: '2024-01-01', resigned_on: addDays(prev.start, -10), work_type: 'full_time', minimum_wage_region: 1, base_salary: 10000000, dependents: 0 });
for (const code of ['NV900', 'NV901']) await db.insert('contracts', { employee_id: (await db.all('employees')).find(e => e.code === code).id, contract_no: 'QA-' + code, kind: 'indefinite', start_date: '2024-01-01', status: 'terminated', terminated_on: addDays(prev.start, -10), pay_unit: 'month', salary: 10000000, minimum_wage_region: 1 });

test('#04 back pay for a leaver without attendance is paid on a settlement line; no line without basis', async () => {
  assert.equal((await post('/payroll/adjustments', T.acc1, { employee_code: 'NV900', year: prev.year, month: prev.month, kind: 'back_pay', amount: 1500000, note: 'Truy lĩnh phụ cấp' })).status, 200);
  for (const m of ['head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) assert.equal((await post(`/attendance/periods/${prev.id}/confirm`, T[m])).status, 200, m);
  assert.equal((await post(`/attendance/periods/${prev.id}/lock`, T.hr1)).status, 200);
  const run = await post('/payroll/runs', T.acc1, { year: prev.year, month: prev.month });
  assert.equal(run.status, 200);
  const lines = (await db.all('payroll_items')).filter(i => i.run_id === run.data.id);
  const l900 = lines.find(i => i.code === 'NV900');
  assert.ok(l900, 'leaver with back pay has a line'); assert.equal(l900.gross, 1500000); assert.equal(l900.work_pay, 0); assert.equal(l900.snapshot.row_kind, 'settlement_only');
  assert.ok(!lines.some(i => i.code === 'NV901'), 'no line without a basis');
});
test('#03 missing lines: draft accepts additions, submitted/approved refuse, published is never changed (no supplement)', async () => {
  const run = (await call('/payroll/runs', { token: T.acc1 })).data.find(r => r.year === prev.year && r.month === prev.month && (r.run_kind ?? 'regular') === 'regular');
  const victim = (await db.all('payroll_items')).find(i => i.run_id === run.id && i.code === 'NV030');
  await db.remove('payroll_items', victim.id); // simulate a line lost while the run is still a draft
  assert.equal((await post(`/payroll/runs/${run.id}/add-missing`, T.hr1)).status, 403);
  const add = await post(`/payroll/runs/${run.id}/add-missing`, T.acc1);
  assert.equal(add.status, 200); assert.deepEqual(add.data.employees, ['NV030']);
  assert.equal((await post(`/payroll/runs/${run.id}/add-missing`, T.acc1)).data.added, 0, 'idempotent');
  const pols = (await call('/policies', { token: T.acc1 })).data;
  for (const p of [...pols.tax, ...pols.insurance]) if (!p.is_verified) assert.equal((await post(`/policies/${p.kind}/${p.id}/verify`, T.acc1, { legal_basis: 'TEST FIXTURE', evidence_ref: 'TEST', confirm: true })).status, 200);
  assert.equal((await post(`/payroll/runs/${run.id}/submit`, T.acc1)).status, 200);
  const pend = await post(`/payroll/runs/${run.id}/add-missing`, T.acc1);
  assert.equal(pend.status, 409, 'pending approval'); assert.match(pend.data.detail, /chờ duyệt\/đã duyệt/, 'explains that the run must be rejected back to draft');
  const approvedRun = await db.insert('payroll_runs', { year: 2030, month: 1, status: 'approved', run_kind: 'regular', created_by: 1 });
  const appr = await post(`/payroll/runs/${approvedRun.id}/add-missing`, T.acc1);
  assert.equal(appr.status, 409, 'approved'); assert.match(appr.data.detail, /chờ duyệt\/đã duyệt/);
  assert.equal((await post(`/payroll/runs/${run.id}/decision`, T.ceo1, { approve: true })).status, 200);
  assert.equal((await post(`/payroll/runs/${run.id}/publish`, T.acc1)).status, 200);
  const before = JSON.stringify((await db.all('payroll_items')).filter(i => i.run_id === run.id).map(i => [i.id, i.gross, i.net]));
  const pub = await post(`/payroll/runs/${run.id}/add-missing`, T.acc1);
  assert.equal(pub.status, 409); assert.match(pub.data.detail, /không được sửa/);
  const nRuns = (await db.all('payroll_runs')).length;
  assert.equal((await post(`/payroll/runs/${run.id}/supplement`, T.acc1)).status, 404, 'supplementary payroll removed');
  assert.equal((await db.all('payroll_runs')).length, nRuns, 'old API creates nothing');
  assert.equal(JSON.stringify((await db.all('payroll_items')).filter(i => i.run_id === run.id).map(i => [i.id, i.gross, i.net])), before, 'published lines unchanged');
});
test('#02 locked period: approved backfill of roster, OT and shift changes, once, with audit', async () => {
  const sx = emp('SX010'); const day = addDays(prev.start, 3);
  const url = `/attendance/periods/${prev.id}/adjustments`;
  assert.equal((await post(url, T.hr1, { kind: 'bogus', reason: 'x', evidence_ref: 'y', rows: [{}] })).status, 422);
  const reqA = await post(url, T.hr1, { kind: 'assignment_backfill', reason: 'Khôi phục lịch ca', evidence_ref: 'BB-CA-1', rows: [{ employee_code: 'SX010', work_date: day, shift: 'CA1' }] });
  assert.equal(reqA.status, 200, JSON.stringify(reqA.data));
  assert.equal((await post(url, T.hr1, { kind: 'overtime_backfill', reason: 'x', evidence_ref: 'y', rows: [{ employee_code: 'SX010', work_date: day, minutes: 60, day_type: 'weekday' }] })).status, 422, 'approval_ref required');
  const reqO = await post(url, T.hr1, { kind: 'overtime_backfill', reason: 'Khôi phục OT', evidence_ref: 'BB-OT-1', rows: [{ employee_code: 'SX010', work_date: day, minutes: 90, night_minutes: 0, day_type: 'weekday', approval_ref: 'OT-0001' }] });
  assert.equal(reqO.status, 200);
  const reqS = await post(url, T.hr1, { kind: 'shift_change_backfill', reason: 'Khôi phục đơn đổi ca', evidence_ref: 'BB-DC-1', rows: [{ employee_code: 'SX010', work_date: day, current: 'CA1', requested: 'CA2', status: 'approved' }] });
  assert.equal(reqS.status, 200);
  for (const r of [reqA, reqO, reqS]) {
    assert.equal((await post(`/attendance/adjustments/${r.data.id}/decision`, T.acc1, { approve: true })).status, 403);
    const d = await post(`/attendance/adjustments/${r.data.id}/decision`, T.ceo1, { approve: true });
    assert.equal(d.status, 200); assert.equal(d.data.inserted, 1);
    assert.equal((await post(`/attendance/adjustments/${r.data.id}/decision`, T.cfo1, { approve: true })).status, 409);
  }
  assert.equal((await db.all('assignments')).filter(a => a.employee_id === sx.id && a.work_date === day).length, 1);
  assert.equal((await db.all('overtime')).filter(o => o.employee_id === sx.id && o.work_date === day && o.status === 'approved').length, 1);
  assert.equal((await db.all('shift_changes')).filter(c => c.employee_id === sx.id && c.work_date === day).length, 1);
  assert.equal((await post(url, T.hr1, { kind: 'assignment_backfill', reason: 'again', evidence_ref: 'x', rows: [{ employee_code: 'SX010', work_date: day, shift: 'CA1' }] })).status, 409, 'no overwrite / no duplicate');
  assert.ok((await db.all('audit')).filter(a => a.action === 'period.adjustment.apply').length >= 3);
});
test('#06 holidays only from official decisions; compensatory days; group scope', async () => {
  const d1 = addDays(nextDow(addDays(today, 5), 3), 0);
  assert.equal((await post('/shifts/holidays', T.acc1, { day: d1, name: 'x' })).status, 403);
  assert.equal((await post('/shifts/holidays', T.hr1, { day: 'not-a-date', name: 'x' })).status, 422);
  assert.equal((await post('/shifts/holidays', T.hr1, { day: d1, name: 'Nghỉ bù', kind: 'compensatory' })).status, 422, 'decision ref required');
  assert.equal((await post('/shifts/holidays', T.hr1, { day: d1, name: 'Nghỉ bù', kind: 'compensatory', decision_ref: 'TB-QA/2026' })).status, 422, 'compensates_for required');
  const ok = await post('/shifts/holidays', T.hr1, { day: d1, name: 'Nghỉ bù', kind: 'compensatory', decision_ref: 'TB-QA/2026', compensates_for: addDays(d1, -3), applies_to: 'office' });
  assert.equal(ok.status, 200); assert.equal(ok.data.kind, 'compensatory');
  assert.equal((await post('/shifts/holidays', T.hr1, { day: d1, name: 'dup', kind: 'company' })).status, 409);
  assert.equal((await post('/shifts/holidays', T.hr1, { day: addDays(d1, 1), name: 'x', kind: 'company', applies_to: 'everyone' })).status, 422);
  assert.equal((await post('/shifts/holidays', T.hr1, { day: addDays(prev.start, 2), name: 'x', kind: 'company' })).status, 409, 'locked period');
  const sched = await call(`/shifts/schedule?start=${d1}&days=1`, { token: T.nv010 });
  assert.equal(sched.status, 200);
});
test('#20 office calendar Mon-Sat in schedules; rest between shifts; change requests; decisions', async () => {
  const sat = nextDow(addDays(today, 3), 6);
  const s = await call(`/shifts/schedule?start=${sat}&days=3`, { token: T.nv010 });
  assert.deepEqual(s.data[0].days.map(x => x.shift), ['HC', 'OFF', 'HC']);
  const sx = emp('SX010'), base = nextDow(addDays(today, 7), 1);
  const a1 = await post('/shifts/assign-bulk', T.fm2, { employee_ids: [sx.id], shift_id: S('CA2').id, start: base, end: base });
  assert.equal(a1.data.assigned, 1);
  const a2 = await post('/shifts/assign-bulk', T.fm2, { employee_ids: [sx.id], shift_id: S('CA1').id, start: addDays(base, 1), end: addDays(base, 1) });
  assert.equal(a2.data.assigned, 0); assert.match(a2.data.skipped.join(' '), /12 giờ/);
  const a3 = await post('/shifts/assign-bulk', T.fm2, { employee_ids: [sx.id], shift_id: S('HC').id, start: addDays(base, 2), end: addDays(base, 2) });
  assert.equal(a3.data.assigned, 0, 'office shift not assignable to production');
  assert.equal((await post('/shifts/assign-bulk', T.fm1, { employee_ids: [sx.id], shift_id: S('CA1').id, start: addDays(base, 3), end: addDays(base, 3) })).data.assigned, 0, 'other workshop');
  assert.equal((await post('/shifts/assign-bulk', T.fm2, { employee_ids: [sx.id], shift_id: S('CA1').id, start: 'x', end: 'y' })).status, 422);
  // Overnight: CA3 then CA1 next morning has 0 hours rest.
  await post('/shifts/assign-bulk', T.fm2, { employee_ids: [sx.id], shift_id: S('CA3').id, start: addDays(base, 4), end: addDays(base, 4) });
  const req0 = await post('/shifts/change-requests', T.sx010, { work_date: addDays(base, 5), requested_shift_id: S('CA1').id, reason: 'Việc gia đình' });
  assert.equal(req0.status, 409); assert.match(req0.data.detail, /12 giờ/);
  const req = await post('/shifts/change-requests', T.sx010, { work_date: base, requested_shift_id: S('CA1').id, reason: 'Việc gia đình' });
  assert.equal(req.status, 200, JSON.stringify(req.data));
  assert.equal((await post('/shifts/change-requests', T.sx010, { work_date: base, requested_shift_id: S('CA3').id, reason: 'x' })).status, 409, 'one pending request per day');
  assert.equal((await post(`/shifts/change-requests/${req.data.id}/decision`, T.fm1, { approve: true })).status, 403, 'other workshop');
  assert.equal((await post(`/shifts/change-requests/${req.data.id}/decision`, T.fm2, { approve: 'yes' })).status, 422);
  const decisions = await Promise.all([1, 2, 3].map(() => post(`/shifts/change-requests/${req.data.id}/decision`, T.fm2, { approve: true })));
  assert.equal(decisions.filter(d => d.status === 200).length, 1); assert.ok(decisions.every(d => [200, 409].includes(d.status)));
  const asg = (await db.all('assignments')).filter(a => a.employee_id === sx.id && a.work_date === base);
  assert.equal(asg.length, 1); assert.equal(asg[0].shift_id, S('CA1').id);
  assert.equal((await post('/shifts/change-requests', T.sx010, { work_date: today, requested_shift_id: S('CA1').id, reason: 'x' })).status, 409, '12 hours notice');
  assert.equal((await post('/shifts/change-requests', T.nv010, { work_date: base, requested_shift_id: S('CA1').id, reason: 'x' })).status, 403);
});
test('#20 production orders and OT plans: validation, scope, no mass assignment, cancel once', async () => {
  const sx = emp('SX010');
  const orderDay = nextDow(addDays(today, 8), 3);
  const order = await post('/production-orders', T.fm2, { code: 'QA-PO-1', work_date: orderDay, title: 'Lô hàng', status: 'closed', id: 99999, department_id: sx.department_id });
  assert.equal(order.status, 200); assert.equal(order.data.status, 'active'); assert.notEqual(order.data.id, 99999);
  assert.equal((await post('/production-orders', T.fm2, { code: 'QA-PO-1', work_date: orderDay })).status, 409);
  assert.equal((await post('/production-orders', T.fm1, { code: 'QA-PO-2', work_date: orderDay, department_id: sx.department_id })).status, 403);
  assert.equal((await post('/production-orders', T.fm2, { code: 'QA-PO-3', work_date: 'bad' })).status, 422);
  assert.equal((await post('/overtime-assignments', T.fm2, { employee_codes: ['SX010'], work_date: orderDay, hours: 0 })).status, 422);
  assert.equal((await post('/overtime-assignments', T.fm2, { employee_codes: ['SX010'], work_date: addDays(prev.start, 2), hours: 2 })).status, 409, 'locked period');
  const request = { employee_codes: ['SX010'], work_date: orderDay, start_time: '22:00', end_time: '02:00', production_order_code: order.data.code, status: 'approved' };
  assert.equal((await post('/overtime-assignments', T.fm2, { ...request, end_time: '22:00' })).status, 422);
  assert.equal((await post('/overtime-assignments', T.fm2, { ...request, work_date: addDays(orderDay, 1) })).status, 422);
  assert.equal((await post('/overtime-assignments', T.fm2, {...request, employee_codes:['SX010','NV010']})).status,403,'mixed scope rejected atomically');
  const plans = await Promise.all([post('/overtime-assignments', T.fm2, request),post('/overtime-assignments', T.fm2, request)]);
  assert.deepEqual(plans.map(p=>p.status), [200,200]);
  const plan=plans.find(p=>p.data.created===1);
  assert.ok(plan, 'one record for SX010; NV010 is out of scope');
  assert.equal(plans.find(p=>p.data.created===0).data.skipped.length, 1);
  const [created]=plan.data.assigned;
  assert.equal(created.status, 'planned');
  assert.equal(created.hours, 4);
  assert.equal(plan.data.warnings.length, 0);
  const listed=(await call('/overtime-assignments', { token: T.fm2 })).data.find(a=>a.id===created.id);
  assert.deepEqual([listed.code,listed.start_time,listed.end_time,listed.production_order_code],['SX010','22:00','02:00',order.data.code]);
  const id = created.id;
  assert.equal((await post(`/overtime-assignments/${id}/cancel`, T.fm1)).status, 403);
  assert.equal((await post(`/overtime-assignments/${id}/cancel`, T.fm2)).status, 200);
  assert.equal((await post(`/overtime-assignments/${id}/cancel`, T.fm2)).status, 409);
  assert.equal((await call('/overtime-assignments', { token: T.sx010 })).status, 403);
});
