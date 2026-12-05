// consecutive payroll periods (prior lines feed reconciliation), rejected-run additions, PIT paper
// without a year-end policy, dashboard reports with and without a period, notifications, leave over holidays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
const T = {}; for (const u of ['hr1', 'acc1', 'ceo1', 'head1', 'head2', 'head3', 'head4', 'fm1', 'fm2', 'nv010', 'admin']) T[u] = await login(u);
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const get = (url, t) => call(url, { token: t });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
test.after(() => h.cleanup());
const periods = (await get('/attendance/periods', T.hr1)).data.sort((a, b) => a.start.localeCompare(b.start));
const ended = periods.filter(p => p.end < today);

const closeAndPublish = async p => {
  for (const m of ['head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) assert.equal((await post(`/attendance/periods/${p.id}/confirm`, T[m])).status, 200, m);
  assert.equal((await post(`/attendance/periods/${p.id}/lock`, T.hr1)).status, 200);
  const run = await post('/payroll/runs', T.acc1, { year: p.year, month: p.month }); assert.equal(run.status, 200, JSON.stringify(run.data));
  return (await db.all('payroll_runs')).find(r => r.year === p.year && r.month === p.month && (r.run_kind ?? 'regular') === 'regular');
};

test('prior published line feeds reconciliation of the next run; rejected run refuses additions', async () => {
  const p = ended[0];
  const pols = (await get('/policies', T.acc1)).data;
  for (const x of [...pols.tax, ...pols.insurance]) if (!x.is_verified) await post(`/policies/${x.kind}/${x.id}/verify`, T.acc1, { legal_basis: 'TEST FIXTURE', evidence_ref: 'TEST', confirm: true });
  // previous month already published with a PROVISIONAL insurance month for NV010
  const prevKey = p.month === 1 ? { year: p.year - 1, month: 12 } : { year: p.year, month: p.month - 1 };
  const nv = (await db.all('employees')).find(e => e.code === 'NV010');
  const insMonth = `${prevKey.year}-${String(prevKey.month).padStart(2, '0')}`;
  const prior = await db.insert('payroll_runs', { ...prevKey, status: 'calculated', run_kind: 'regular', created_by: 1, payment_date: null });
  await db.insert('payroll_items', { run_id: prior.id, employee_id: nv.id, code: 'NV010', gross: 10000000, bhxh: 800000, bhyt: 150000, bhtn: 100000, tax: 0, total_deduction: 1050000, net: 8950000,
    snapshot: { insurance_month: { month: insMonth, complete: false, insured: true }, company_insurance: { bhxh: 1750000, bhyt: 300000, bhtn: 100000 } } });
  await db.update('payroll_runs', prior.id, { status: 'published' }); // lines are frozen from here on (trigger on PostgreSQL)
  const r1 = await closeAndPublish(p);
  const line = (await db.all('payroll_items')).find(i => i.run_id === r1.id && i.code === 'NV010');
  assert.ok(line, 'NV010 has a line');
  const recs = line.snapshot.insurance_reconciliation ?? [];
  assert.ok(Array.isArray(recs)); // reconciled or waiting, but the prior month was considered:
  const rec = recs.find(r => r.month === insMonth);
  assert.ok(rec, 'the provisional prior month is picked up for reconciliation');
  assert.equal(rec.action, 'wait', 'October has no timesheet in this fixture: never guessed, waits');
  assert.equal(rec.employee_delta, 0); assert.ok(rec.missing_days.length > 0);
  assert.ok(line.snapshot.warnings.some(w => w.includes(insMonth)), 'warning names the month');
  assert.equal((await post(`/payroll/runs/${r1.id}/submit`, T.acc1)).status, 200);
  assert.equal((await post(`/payroll/runs/${r1.id}/decision`, T.ceo1, { approve: false, note: 'Kiểm tra lại' })).status, 200);
  assert.equal((await post(`/payroll/runs/${r1.id}/add-missing`, T.acc1)).status, 409, 'rejected run: recalculate instead');
  const fin = await get(`/payroll/tax-finalization?year=${prevKey.year}`, T.acc1); assert.equal(fin.status, 200, 'payment date missing -> payroll year used');
  assert.ok(fin.data.unconfirmed_run_ids.includes(prior.id));
  assert.ok(!fin.data.rows.some(r => r.employee_code === 'NV010' || r.code === 'NV010')); 
  assert.equal((await get('/payroll/tax-finalization?year=2000', T.acc1)).status, 422, 'no tax policy in force at 2000-12-31');
});

test('reports and notifications', async () => {
  assert.equal((await get('/reports/overview', T.ceo1)).status, 200, 'defaults to the latest started period');
  const fut = await get('/reports/overview?year=2030&month=6', T.ceo1); assert.equal(fut.data.period?.status ?? 'not_opened', 'not_opened');
  const p = ended[0]; const r = await get(`/reports/overview?year=${p.year}&month=${p.month}`, T.ceo1); assert.equal(r.status, 200);
  assert.equal((await get('/notifications', T.admin)).status, 403);
  await db.insert('notifications', { role: 'hr', title: 'QA', body: 'x', created_at: new Date().toISOString() });
  const n = await get('/notifications', T.hr1); assert.equal(n.status, 200); assert.ok(n.data.some(x => x.title === 'QA'));
});

test('leave over a holiday counts only working days; balance init defaults', async () => {
  const d = (() => { let x = addDays(today, 21); while (new Date(x + 'T00:00:00Z').getUTCDay() !== 2) x = addDays(x, 1); return x; })(); // a Tuesday: holiday + Wednesday
  await db.insert('holidays', { day: d, name: 'Lễ QA', kind: 'national', decision_ref: 'QĐ' });
  const end = addDays(d, 1);
  const l = await post('/leave', T.nv010, { kind: 'unpaid', start_date: d, end_date: end, reason: 'Việc riêng' });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  const nvId = (await db.all('employees')).find(e => e.code === 'NV010').id;
  const rec = (await db.all('leave')).find(x => x.employee_id === nvId && x.start_date === d);
  assert.equal(Number(rec.days), 1, 'the holiday is not counted as a leave day');
  const init = await post('/leave-balance/init', T.hr1, {}); assert.equal(init.status, 200);
  const init2 = await post('/leave-balance/init', T.hr1, {}); assert.equal(init2.status, 200);
  assert.equal(init2.data.created ?? 0, 0, 'idempotent');
});

test('policy versions: new version closes the previous one, starts unverified; config defaults; insurance declarations', async () => {
  const lb = await get('/policies/legal-basis', T.acc1); assert.ok(lb.data.policies.every(p => 'instrument' in p && 'is_verified' in p));
  const ins = (await get('/policies', T.acc1)).data.insurance;
  const cur = ins.sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
  const nv = await post('/policies/insurance', T.acc1, { effective_from: '2031-01-01', instrument: 'Luật BHXH (QA)', source_url: 'https://vbpl.vn/qa', emp_bhxh: 8, emp_bhyt: 1.5, emp_bhtn: 1, co_bhxh: 17, co_bhyt: 3, co_bhtn: 1, co_tnld: 0.5, is_verified: true });
  assert.equal(nv.status, 200, JSON.stringify(nv.data));
  const all = await db.all('policies');
  const created = all.find(p => p.kind === 'insurance' && p.effective_from === '2031-01-01');
  assert.equal(created.is_verified, false, 'a client cannot submit is_verified=true');
  assert.equal(created.version, Math.max(...ins.map(p => Number(p.version || 0))) + 1);
  assert.equal(all.find(p => p.id === cur.id).effective_to, '2030-12-31', 'previous version closed the day before');
  assert.equal((await post('/policies/insurance', T.acc1, { effective_from: '2031-01-01', instrument: 'x', source_url: 'https://x' })).status, 409, 'same effective date');
  const verifyRes = await post(`/policies/insurance/${created.id}/verify`, T.acc1, { legal_basis: 'Đối chiếu QA', evidence_ref: 'QA-1', confirm: true });
  assert.equal(verifyRes.status, 200);
  assert.equal((await db.all('policies')).find(p => p.id === created.id).verification_history.length, 1);
  const cfg = await post('/policies/config', T.acc1, { standard_days: 26 }); assert.equal(cfg.status, 200); assert.ok(cfg.data.effective_from, 'effective_from defaults to today');
  // insurance declarations on the tax profile
  const e = (await db.all('employees')).find(x => x.code === 'NV012');
  const url = `/employees/${e.id}/tax-profile`;
  const put = body => call(url, { method: 'PUT', token: T.hr1, body });
  assert.equal((await put({ insurance_elsewhere: { bhyt: 'yes' } })).status, 422);
  assert.equal((await put({ insurance_elsewhere: { pension: true } })).status, 422);
  assert.equal((await put({ insurance_elsewhere: { bhyt: true } })).status, 422, 'evidence required');
  assert.equal((await put({ insurance_elsewhere: { bhyt: true }, evidence_ref: 'Thẻ BHYT nơi khác' })).status, 422, 'BHYT alone elsewhere contradicts the first-contract rule'); assert.equal((await put({ insurance_elsewhere: { bhxh: true, bhyt: true, bhtn: true }, evidence_ref: 'HĐ đầu tiên nơi khác' })).status, 200);
  assert.equal((await put({ insurance_exemptions: null })).status, 200, 'null clears to {}');
  assert.equal((await put({ declaration: { year: 2026, authorize_company: 'y', evidence_ref: 'M' } })).status, 422);
  assert.equal((await put({ declaration: { year: 2026, authorize_company: true } })).status, 422, 'evidence_ref');
  assert.equal((await put({ declaration: { year: 2026, authorize_company: true, evidence_ref: '08/UQ-QTT-TNCN' } })).status, 200);
  const prof = (await get(url, T.acc1)).data; assert.equal(prof.insurance_elsewhere.bhyt, true); assert.equal(prof.tax_declarations[2026].authorize_company, true);
  // resign without a reason, with an open-ended contract
  const r = await post(`/employees/${e.id}/resign`, T.hr1, {}); assert.equal(r.status, 200); assert.equal(r.data.resigned_on, today);
  const hist = await get(`/employees/${e.id}/history`, T.hr1); assert.ok(JSON.stringify(hist.data).includes('resign'));
});

test('overview counts absent/leave days, approved OT/leave with missing values, published payroll by department', async () => {
  const p = periods.find(x => x.start <= today && x.end >= today) ?? periods.at(-1);
  const e = (await db.all('employees')).find(x => x.code === 'NV016');
  const d = p.start;
  await db.insert('attendance', { employee_id: e.id, work_date: d, shift: 'HC', status: 'absent', work_day: 0, deduction_day: 1, locked: false });
  await db.insert('overtime', { employee_id: e.id, work_date: d, status: 'approved', day_type: 'weekday' });          // minutes missing -> 0h
  await db.insert('leave', { code: 'QA-OV1', employee_id: e.id, kind: 'annual', status: 'approved', start_date: d, end_date: d, days: process.env.HRP_REAL_DB ? 1 : 0, reason: 'x' }); // legacy zero days (PostgreSQL CHECK requires > 0)
  const run = await db.insert('payroll_runs', { year: p.year, month: p.month, status: 'calculated', run_kind: 'regular', created_by: 1 });
  await db.insert('payroll_items', { run_id: run.id, employee_id: e.id, code: e.code, department: e.department, gross: 5000000, net: 4500000, snapshot: {} });
  const mate = (await db.all('employees')).find(x => x.department === e.department && x.id !== e.id); // one line per employee per run (unique on PostgreSQL)
  await db.insert('payroll_items', { run_id: run.id, employee_id: mate.id, code: mate.code, department: e.department, snapshot: { company_insurance: { total: 100 } } });
  await db.update('payroll_runs', run.id, { status: 'approved' });
  await db.insert('notifications', { user_id: (await db.all('users')).find(u => u.username === 'ceo1').id, role: 'nobody', title: 'QA-USER', body: 'x' });
  const r = await get(`/reports/overview?year=${p.year}&month=${p.month}`, T.ceo1);
  assert.equal(r.status, 200);
  assert.ok(r.data.daily.find(x => x.date === d).absent >= 1);
  assert.equal(r.data.payroll_period.final, true);
  const dep = r.data.payroll_period.by_department.find(x => x.department === e.department);
  assert.equal(dep.gross, 5000000); assert.equal(dep.company_insurance, 100); assert.equal(dep.cost, 5000100);
  assert.ok((await get('/notifications', T.ceo1)).data.some(n => n.title === 'QA-USER'), 'personal notification');
});
