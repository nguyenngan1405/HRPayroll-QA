// Payroll run detail filters and attendance view on the demo history (published runs from 07/2026):
// contract kind / work type / overtime / department filters, legacy lines without a stored contract kind,
// per-employee attendance review, not-found cases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: true });
const { call, login, db } = h;
test.after(() => h.cleanup());
const acc = await login('acc1'), ceo = await login('ceo1');
const runs = (await call('/payroll/runs', { token: acc })).data;
const list = Array.isArray(runs) ? runs : runs.items;
const run = list.find(r => r.status === 'published');

test('run detail filters return only matching lines and consistent counters', async () => {
  const all = (await call(`/payroll/runs/${run.id}?page_size=200`, { token: acc })).data;
  assert.ok(all.total > 100);
  const f = all.filters;
  assert.equal(Object.values(f.work_types).reduce((a, b) => a + b, 0), all.total);
  const part = (await call(`/payroll/runs/${run.id}?kind=part_time&page_size=200`, { token: acc })).data;
  assert.equal(part.total, f.work_types.part_time ?? 0); assert.ok(part.items.every(i => i.contract_info.work_type === 'part_time'));
  const st = (await call(`/payroll/runs/${run.id}?kind=short_term&page_size=200`, { token: acc })).data;
  assert.equal(st.total, f.contract_kinds.short_term ?? 0); assert.ok(st.items.every(i => i.contract_info.short_term));
  const ind = (await call(`/payroll/runs/${run.id}?kind=indefinite&work_type=full_time&page_size=200`, { token: acc })).data;
  assert.ok(ind.items.every(i => i.contract_info.kind === 'indefinite' && i.contract_info.work_type === 'full_time'));
  const ot = (await call(`/payroll/runs/${run.id}?with_overtime=1&page_size=200`, { token: acc })).data;
  assert.ok(ot.items.every(i => Number(i.ot_hours) > 0)); assert.ok(ot.total < all.total);
  const dep = Object.keys(f.departments)[0];
  const byDep = (await call(`/payroll/runs/${run.id}?department_name=${encodeURIComponent(dep)}&page_size=200`, { token: acc })).data;
  assert.equal(byDep.total, f.departments[dep]);
  const q = (await call(`/payroll/runs/${run.id}?q=NV001`, { token: ceo })).data;
  assert.ok(q.items.every(i => i.code.includes('NV001')));
  assert.equal((await call('/payroll/runs/999999', { token: acc })).status, 404);
});

test('legacy lines without a stored contract kind are classified from contract history', { skip: !!process.env.HRP_REAL_DB && 'PostgreSQL refuses edits of published lines (trigger); covered on the mock database' }, async () => {
  const items = (await db.all('payroll_items')).filter(i => i.run_id === run.id).slice(0, 3);
  for (const i of items) { const { contract_kind, work_type, ...rest } = i.snapshot; await db.update('payroll_items', i.id, { snapshot: rest }); }
  const r = (await call(`/payroll/runs/${run.id}?page_size=200`, { token: acc })).data;
  assert.ok(r.filters.history_count >= 1, JSON.stringify(r.filters));
  const line = r.items.find(i => i.id === items[0].id);
  assert.ok(['contract_history', 'unknown'].includes(line.contract_info.source));
});

test('attendance view: per employee with days, unknown employee and run are refused', async () => {
  const items = (await db.all('payroll_items')).filter(i => i.run_id === run.id);
  const one = items[0];
  const v = (await call(`/payroll/runs/${run.id}/attendance?employee_id=${one.employee_id}`, { token: acc })).data;
  const m = v.metrics[one.employee_id];
  assert.ok(Array.isArray(m.days) && m.days.length > 20); assert.ok(m.credited_days > 0);
  assert.ok(v.overtime.approved_hours >= 0);
  const whole = (await call(`/payroll/runs/${run.id}/attendance`, { token: acc })).data;
  assert.equal(Object.keys(whole.metrics).length, new Set(items.map(i => i.employee_id)).size);
  assert.equal(whole.metrics[one.employee_id].days, undefined, 'days only for a single employee');
  assert.equal((await call(`/payroll/runs/${run.id}/attendance?employee_id=999999`, { token: acc })).status, 404);
  assert.equal((await call('/payroll/runs/999999/attendance', { token: acc })).status, 404);
});
