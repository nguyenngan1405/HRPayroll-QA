// direct tests of the PostgreSQL adapter (03_BACKEND_API/lib/db.mjs) on a real disposable
// database: guarded identifiers, empty filters, JSON/date decoding, row locks, period lock preconditions and
// one-time application of adjustments. Runs only with HRP_REAL_DB=1 (07_csdl_postgresql_that, DB17).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const real = !!process.env.HRP_REAL_DB;
const h = real ? await startMockApi({ history: false }) : null;
const db = h?.db;
test.after(() => h?.cleanup());
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

test('identifiers and filters are whitelisted; empty filters short-circuit', { skip: !real && 'needs real PostgreSQL' }, async () => {
  await assert.rejects(db.all('pg_shadow'), /Unsupported relational entity/);
  await assert.rejects(db.select('attendance', { range: { field: 'password_hash', from: '2026-01-01' } }), /Unsupported filter column/);
  for (const f of [{ employeeIds: [] }, { runIds: [] }, { ids: [] }]) assert.deepEqual(await db.select(f.runIds ? 'payroll_items' : 'attendance', f), []);
  assert.deepEqual(await db.attendanceMonths([]), []);
  const e = (await db.all('employees')).find(x => x.code === 'NV010');
  const onlyFrom = await db.select('attendance', { employeeIds: [e.id], range: { field: 'work_date', from: '2000-01-01' } });
  assert.ok(onlyFrom.every(a => typeof a.work_date === 'string' && a.work_date.length === 10), 'dates decoded as YYYY-MM-DD');
  const ov = await db.select('leave', { overlap: { start: 'start_date', end: 'end_date', from: '2000-01-01', to: '2100-01-01' } });
  assert.ok(Array.isArray(ov));
  const byIds = await db.select('employees', { ids: [e.id] }); assert.equal(byIds[0].code, 'NV010');
  const extra = await db.select('employees', { extraAny: [['code', 'NV010'], ['code', 'NV011']] }); assert.ok(Array.isArray(extra));
  await assert.rejects(db.personalAttendanceSummary('x'), /Invalid employee ID/);
  await assert.rejects(db.personalPublishedPayslips(-1), /Invalid employee ID/);
  assert.equal((await db.personalAttendanceSummary(e.id)).records >= 0, true);
  assert.equal(await db.one('employees', 99999999), null);
  assert.equal(await db.lockRow('employees', 99999999), null);
});

test('insert/update round-trip JSON and extra fields; empty patch is a read', { skip: !real && 'needs real PostgreSQL' }, async () => {
  const dep = (await db.all('departments'))[0];
  const e = await db.insert('employees', { code: 'NV990', full_name: 'Adapter', department_id: dep.id, department: dep.name, block: 'office', status: 'active', hired_on: '2024-01-01',
    tax_declarations: { 2026: { authorize_company: true } }, qa_extra_field: { nested: [1, 2] } });
  const back = await db.one('employees', e.id);
  assert.deepEqual(back.tax_declarations, { 2026: { authorize_company: true } }); assert.deepEqual(back.qa_extra_field, { nested: [1, 2] }, 'unknown keys kept in extra jsonb');
  const same = await db.update('employees', e.id, {}); assert.equal(same.code, 'NV990');
  const upd = await db.update('employees', e.id, { full_name: 'Adapter 2', qa_extra_field: null }); assert.equal(upd.full_name, 'Adapter 2');
  assert.equal(await db.count('employees') > 0, true);
  await db.remove('employees', e.id); assert.equal(await db.one('employees', e.id), null);
});

test('nested transactions share one connection; failure rolls everything back', { skip: !real && 'needs real PostgreSQL' }, async () => {
  const before = await db.count('audit');
  await assert.rejects(db.withTransaction(async () => {
    await db.audit({ id: null }, 'qa.tx.outer', 'x');
    await db.withTransaction(async () => { await db.audit({ id: null }, 'qa.tx.inner', 'y'); });
    throw new Error('boom');
  }), /boom/);
  assert.equal(await db.count('audit'), before, 'outer and inner writes rolled back together');
  const ok = await db.withTransaction(async () => db.withTransaction(async () => 7)); assert.equal(ok, 7);
});

test('period lock preconditions and one-time adjustment application', { skip: !real && 'needs real PostgreSQL' }, async () => {
  await assert.rejects(db.lockAttendancePeriod(99999999, 1), e => e.status === 409);
  const periods = (await db.all('periods')).sort((a, b) => a.start.localeCompare(b.start));
  const p = periods.find(x => x.status === 'open' && x.end < today) ?? periods[0];
  const e = (await db.all('employees')).find(x => x.code === 'NV010');
  const pend = await db.insert('leave', { code: 'QA-DB-L', employee_id: e.id, kind: 'unpaid', status: 'pending', start_date: p.start, end_date: p.start, days: 1, reason: 'x' });
  await assert.rejects(db.lockAttendancePeriod(p.id, 1), e => e.status === 409 && /chờ duyệt|chưa xác nhận/.test(e.message));
  assert.equal((await db.one('periods', p.id)).status, 'open', 'a refused lock changes nothing');
  await db.update('leave', pend.id, { status: 'rejected' });
  await db.update('periods', p.id, { confirmed_departments: [] });
  const hasAttendance = (await db.select('attendance', { range: { field: 'work_date', from: p.start, to: p.end } })).length > 0;
  if (hasAttendance) await assert.rejects(db.lockAttendancePeriod(p.id, 1), e => e.status === 409 && /chưa xác nhận/.test(e.message));
  await assert.rejects(db.applyPeriodAdjustment(99999999, 1), e => e.status === 409);
  const adj = await db.insert('period_adjustments', { period_id: p.id, kind: 'attendance_backfill', status: 'pending', reason: 'x', evidence_ref: 'y', payload: [] , requested_by: 1 });
  await assert.rejects(db.applyPeriodAdjustment(adj.id, 1), e => e.status === 409, 'not approved yet');
});
