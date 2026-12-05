// demo repair on the in-memory mock (own process: needs a fresh history database).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
test('demo repair on the mock: locked gaps in every module and a missing payroll line are restored once', async () => {
  const hh = await startMockApi({ history: true });
  try {
    const { db: d } = hh;
    const run1 = (await d.all('payroll_runs')).find(r => r.year === 2026 && r.month === 8);
    const att = await d.all('attendance'), asg = await d.all('assignments'), emps = await d.all('employees');
    const idOf = c => emps.find(e => e.code === c).id;
    const lostAtt = new Set(['NV020', 'NV021', 'SX020'].map(idOf)), lostAsg = new Set(['SX030', 'SX031'].map(idOf));
    const jan = r => r.work_date >= '2026-07-26' && r.work_date <= '2026-08-25'; // kỳ 8/2026 (dữ liệu dự án từ 01/07/2026)
    for (const r of att.filter(r => jan(r) && lostAtt.has(r.employee_id))) await d.remove('attendance', r.id);
    for (const r of asg.filter(r => jan(r) && lostAsg.has(r.employee_id))) await d.remove('assignments', r.id);
    for (const r of (await d.all('overtime')).filter(jan)) await d.remove('overtime', r.id);
    for (const r of (await d.all('shift_changes')).filter(jan)) await d.remove('shift_changes', r.id);
    const lost = (await d.all('payroll_items')).find(i => i.run_id === run1.id && i.employee_id === idOf('SX050'));
    for (const s of (await d.all('payslips')).filter(s => s.payroll_item_id === lost.id)) await d.remove('payslips', s.id);
    await d.remove('payroll_items', lost.id);
    process.env.HRPAYROLL_ALLOW_DEMO_BACKFILL = 'YES';
    const { extendDemoHistory } = await import('../03_BACKEND_API/lib/seed.mjs');
    const r = await extendDemoHistory({ asOf: today });
    const kinds = new Set(r.lockedGaps.filter(g => g.month === 8).map(g => g.kind));
    for (const k of ['attendance_backfill', 'assignment_backfill', 'overtime_backfill', 'shift_change_backfill']) assert.ok(kinds.has(k), k);
    // no supplementary run; the published run is untouched and the missing employee is reported for review.
    assert.ok(!(await d.all('payroll_runs')).some(x => x.run_kind === 'supplement'), 'no supplementary run created');
    assert.ok(r.needsReview.some(x => x.month === 8 && x.employees.includes('SX050')), 'missing line reported for manual review');
    assert.ok(!(await d.all('payroll_items')).some(i => i.run_id === run1.id && i.employee_id === idOf('SX050')), 'published run not modified');
    const counts = async () => JSON.stringify(await Promise.all(['attendance', 'assignments', 'overtime', 'shift_changes', 'payroll_items', 'payslips'].map(async k => (await d.all(k)).length)));
    const before = await counts(); await extendDemoHistory({ asOf: today }); assert.equal(await counts(), before, 'idempotent');
    delete process.env.HRPAYROLL_ALLOW_DEMO_BACKFILL;
    await assert.rejects(extendDemoHistory({ asOf: today }), { status: 403 });
  } finally { hh.cleanup(); }
});
