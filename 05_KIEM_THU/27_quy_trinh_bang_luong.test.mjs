// payroll run state machine end to end on the mock - verification gate, rejection with note,
// resubmission, approval -> payslips, idempotent publish, removal of the supplementary payroll,
// empty runs, unlocked periods and the PIT finalization working paper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
const T = {}; for (const u of ['hr1', 'acc1', 'ceo1', 'head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) T[u] = await login(u);
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
test.after(() => h.cleanup());
const periods = (await call('/attendance/periods', { token: T.hr1 })).data.sort((a, b) => a.start.localeCompare(b.start));
const prev = periods[0], open = periods.at(-1);

test('payroll run: unlocked period refused; verification gate; reject/resubmit/approve; publish idempotent', async () => {
  const r0 = await post('/payroll/runs', T.acc1, { year: open.year, month: open.month });
  assert.equal(r0.status, 409, 'period not locked');
  for (const m of ['head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) assert.equal((await post(`/attendance/periods/${prev.id}/confirm`, T[m])).status, 200, m);
  assert.equal((await post(`/attendance/periods/${prev.id}/lock`, T.hr1)).status, 200);
  const run = await post('/payroll/runs', T.acc1, { year: prev.year, month: prev.month }); assert.equal(run.status, 200);
  const id = run.data.id ?? (await db.all('payroll_runs')).find(r => r.year === prev.year && r.month === prev.month).id;
  const sub = () => post(`/payroll/runs/${id}/submit`, T.acc1);
  const s1 = await sub(); assert.equal(s1.status, 409); assert.match(s1.data.detail, /xác minh/, 'unverified policies block submission');
  const pols = (await call('/policies', { token: T.acc1 })).data;
  for (const p of [...pols.tax, ...pols.insurance]) if (!p.is_verified) assert.equal((await post(`/policies/${p.kind}/${p.id}/verify`, T.acc1, { legal_basis: 'TEST FIXTURE', evidence_ref: 'TEST', confirm: true })).status, 200);
  assert.equal((await post(`/payroll/runs/${id}/decision`, T.ceo1, { approve: true })).status, 409, 'not submitted');
  assert.equal((await sub()).status, 200);
  assert.equal((await sub()).status, 409, 'already pending');
  const dec = body => post(`/payroll/runs/${id}/decision`, T.ceo1, body);
  assert.equal((await dec({ approve: 'yes' })).status, 422);
  assert.equal((await dec({ approve: false })).status, 422, 'rejection needs a note');
  const rej = await dec({ approve: false, note: 'Sai phụ cấp' }); assert.equal(rej.data.status, 'rejected');
  assert.equal((await db.all('payroll_runs')).find(r => r.id === id).decision_note, 'Sai phụ cấp');
  // bảng bị từ chối không trình lại trực tiếp; Kế toán mở lại để đối soát (giữ lý do, ghi lịch sử) rồi trình lại.
  const direct = await sub(); assert.equal(direct.status, 409, 'rejected run cannot be resubmitted directly'); assert.match(direct.data.detail, /mở lại/);
  assert.equal((await post(`/payroll/runs/${id}/reopen`, T.hr1)).status, 403, 'HR cannot reopen');
  assert.equal((await post(`/payroll/runs/${id}/reopen`, T.ceo1)).status, 403, 'director cannot reopen');
  const reo = await post(`/payroll/runs/${id}/reopen`, T.acc1, { note: 'Đối soát phụ cấp' });
  assert.equal(reo.status, 200, JSON.stringify(reo.data)); assert.equal(reo.data.status, 'calculated'); assert.equal(reo.data.decision_note, 'Sai phụ cấp');
  assert.equal((await post(`/payroll/runs/${id}/reopen`, T.acc1)).status, 409, 'only rejected runs reopen');
  const reopened = (await db.all('payroll_runs')).find(r => r.id === id);
  assert.equal(reopened.decision_note, 'Sai phụ cấp', 'rejection reason kept');
  assert.deepEqual(reopened.edit_history.map(h => [h.action, h.rejection_note, h.note]), [['reopen', 'Sai phụ cấp', 'Đối soát phụ cấp']]);
  assert.ok((await db.all('audit')).some(a => a.action === 'payroll.reopen'));
  assert.equal((await post(`/payroll/runs/${id}/add-missing`, T.acc1)).status, 200, 'reconciliation allowed after reopening');
  assert.equal((await sub()).status, 200, 'reopened run passes the checks again and is resubmitted');
  const ok = await dec({ approve: true }); assert.equal(ok.data.status, 'approved');
  assert.equal((await db.all('payslips')).filter(s=>s.run_id===id).length,0,'approval creates no slip');
  assert.equal((await post(`/payroll/runs/${id}/publish`,T.ceo1)).status,403,'director cannot publish');
  const results=await Promise.all([post(`/payroll/runs/${id}/publish`,T.acc1),post(`/payroll/runs/${id}/publish`,T.acc1)]);
  assert.equal(results.filter(r=>r.status===200&&r.data.already_published===true).length,1);
  assert.equal(results.filter(r=>r.status===200&&r.data.payslips>0).length,1);
  const lines = (await db.all('payroll_items')).filter(i => i.run_id === id);
  const slips = (await db.all('payslips')).filter(s => s.run_id === id);
  assert.equal(slips.length, lines.length, 'one payslip per line');
  assert.equal((await dec({ approve: true })).status, 409, 'decided');
  const pub = await post(`/payroll/runs/${id}/publish`, T.acc1); assert.equal(pub.data.already_published, true);
  const det = await call(`/payroll/runs/${id}?kind=part_time`, { token: T.acc1 }); assert.equal(det.status, 200);
  const fin = await call(`/payroll/tax-finalization?year=${prev.year}`, { token: T.acc1 });
  assert.equal(fin.status, 200); assert.equal(fin.data.policy.is_verified, true); assert.equal(fin.data.warning, null);
  for (const q of ['year=x', 'year=1999']) assert.equal((await call('/payroll/tax-finalization?' + q, { token: T.acc1 })).status, 422, q);
});

test('supplementary payroll removed; published run untouched; historical supplementary data still readable', async () => {
  const parent = (await db.all('payroll_runs')).find(r => r.year === prev.year && r.month === prev.month && r.status === 'published');
  // an employee whose timesheet was found after publication
  const ref = (await db.all('employees')).find(e => e.code === 'NV020');
  const late = await db.insert('employees', { code: 'NV950', full_name: 'Phát hiện sau phát hành', department_id: ref.department_id, department: ref.department, block: 'office', status: 'active', hired_on: '2024-01-01', base_salary: 9000000 });
  await db.insert('contracts', { employee_id: late.id, contract_no: 'QA-950', kind: 'indefinite', start_date: '2024-01-01', status: 'active', pay_unit: 'month', salary: 9000000, minimum_wage_region: 1 });
  const d = addDays(prev.start, 3);
  // the period is locked: the missing timesheet day enters only through an approved adjustment (DB trigger enforces it)
  const req = await post(`/attendance/periods/${prev.id}/adjustments`, T.hr1, { reason: 'Chấm công giấy bị sót', evidence_ref: 'BB-950',
    rows: [{ employee_code: 'NV950', work_date: d, shift: 'HC', check_in: '08:00', check_out: '17:30' }] });
  assert.equal(req.status, 200, JSON.stringify(req.data));
  const dec = await post(`/attendance/adjustments/${req.data.id}/decision`, T.ceo1, { approve: true });
  assert.equal(dec.status, 200); assert.doesNotMatch(JSON.stringify(dec.data), /supplement/, 'no hint to the removed feature');
  const runsBefore = (await db.all('payroll_runs')).length, itemsBefore = JSON.stringify((await db.all('payroll_items')).filter(i => i.run_id === parent.id).map(i => [i.id, i.gross, i.net]));
  for (const id of [parent.id, 999999]) assert.equal((await post(`/payroll/runs/${id}/supplement`, T.acc1, { note: 'x' })).status, 404, 'route removed');
  const pub = await post(`/payroll/runs/${parent.id}/add-missing`, T.acc1); assert.equal(pub.status, 409); assert.match(pub.data.detail, /không được sửa/);
  assert.equal((await db.all('payroll_runs')).length, runsBefore, 'no run created');
  assert.equal(JSON.stringify((await db.all('payroll_items')).filter(i => i.run_id === parent.id).map(i => [i.id, i.gross, i.net])), itemsBefore, 'published run untouched');
  // A HISTORICAL supplementary run from an older version (already published) stays readable and is summed.
  const nv = (await db.all('employees')).find(e => e.code === 'NV010');
  const hist = await db.insert('payroll_runs', { year: prev.year, month: prev.month, status: 'calculated', run_kind: 'supplement', parent_run_id: parent.id, created_by: 1, payment_date: prev.end });
  const item = await db.insert('payroll_items', { run_id: hist.id, employee_id: nv.id, code: 'NV010', name: nv.full_name, department: nv.department, gross: 777000, net: 777000, total_deduction: 0, bhxh: 0, bhyt: 0, bhtn: 0, tax: 0, snapshot: { company_insurance: { total: 0 } } });
  await db.insert('payslips', { payroll_item_id: item.id, employee_id: nv.id, run_id: hist.id, year: prev.year, month: prev.month });
  await db.update('payroll_runs', hist.id, { status: 'published' });
  const list = await call('/payroll/runs', { token: T.acc1 });
  assert.ok(list.data.some(r => r.id === hist.id && r.run_kind === 'supplement'), 'historical supplementary run listed');
  const nvTok = await login('nv010');
  assert.equal((await post('/payroll/pin', nvTok, { pin: '456786', password: 'Demo@12345678' })).status, 200);
  const slips = await call('/payroll/my-payslips', { token: nvTok, headers: { 'x-payslip-pin': '456786' } });
  assert.equal(slips.status, 200); assert.ok(slips.data.some(x => x.gross === 777000), 'employee still sees the historical supplementary payslip');
  const ov = await call(`/reports/overview?year=${prev.year}&month=${prev.month}`, { token: T.ceo1 });
  assert.ok(ov.data.payroll_period.runs.some(r => r.run_kind === 'supplement'));
  const regularGross = (await db.all('payroll_items')).filter(i => i.run_id === parent.id).reduce((a, i) => a + Number(i.gross || 0), 0);
  assert.equal(ov.data.payroll_period.gross, regularGross + 777000, 'report sums historical supplementary lines');
  assert.equal((await post(`/payroll/runs/${hist.id}/payment`, T.acc1, {paid_on:prev.end,reference:'TEST-HIST'})).status,200);
  const fin = await call(`/payroll/tax-finalization?year=${prev.end.slice(0, 4)}`, { token: T.acc1 });
  const row = fin.data.rows.find(r => r.employee_id === nv.id || r.code === 'NV010');
  assert.ok(row && row.gross >= 777000, 'PIT working paper includes historical supplementary income');
  const lockedDraft = await db.insert('payroll_runs', { year: open.year, month: open.month, status: 'calculated', run_kind: 'regular', created_by: 1 });
  assert.equal((await post(`/payroll/runs/${lockedDraft.id}/add-missing`, T.acc1)).status, 409, 'period not locked');
  assert.equal((await post(`/payroll/runs/${lockedDraft.id}/submit`, T.acc1)).status, 409, 'empty run cannot be submitted');
});
