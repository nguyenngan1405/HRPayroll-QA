//  security & RBAC negative tests on the in-memory API. Not a substitute for a pen-test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
const ACCOUNTS = { admin: 'admin', ceo1: 'director', cfo1: 'director', hr1: 'hr', hr2: 'hr', acc1: 'accountant', acc2: 'accountant', head1: 'dept_head', head2: 'dept_head', head3: 'dept_head', head4: 'dept_head', fm1: 'foreman', fm2: 'foreman', nv010: 'office_staff', sx010: 'worker' };
const T = {};
for (const u of Object.keys(ACCOUNTS)) T[u] = await login(u);
const employees = await db.all('employees');
const emp = code => employees.find(e => e.code === code);
const users = await db.all('users');
const deptOf = username => emp(employees.find(e => e.id === users.find(u => u.username === username).employee_id)?.code)?.department_id;
test.after(() => h.cleanup());

test('#17 all 15 demo accounts log in with the expected role', async () => {
  assert.equal(Object.keys(ACCOUNTS).length, 15);
  for (const [u, role] of Object.entries(ACCOUNTS)) { const me = await call('/auth/me', { token: T[u] }); assert.equal(me.status, 200, u); assert.equal(me.data.role, role, u); }
});
test('#19 unauthenticated, tampered, expired and revoked tokens are refused', async () => {
  for (const p of ['/auth/me', '/employees', '/attendance', '/payroll/runs', '/reports/overview', '/accounts', '/policies', '/contracts', '/payroll/my-payslips'])
    assert.equal((await call(p)).status, 401, p);
  const [a, b, c] = T.acc1.split('.');
  const forged = a + '.' + Buffer.from(JSON.stringify({ sub: '1', ver: 0, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.' + c;
  assert.equal((await call('/auth/me', { token: forged })).status, 401);
  assert.equal((await call('/auth/me', { token: `${a}.${b}.xxxx` })).status, 401);
  assert.equal((await call('/auth/me', { token: 'not-a-jwt' })).status, 401);
  const realNow = Date.now; Date.now = () => realNow() + 13 * 3600 * 1000;
  try { assert.equal((await call('/auth/me', { token: T.nv010 })).status, 401); } finally { Date.now = realNow; }
  const t = await login('acc2');
  assert.equal((await call('/auth/change-password', { method: 'POST', token: t, body: { old_password: 'wrong', new_password: 'Another@123456' } })).status, 400);
  assert.equal((await call('/auth/change-password', { method: 'POST', token: t, body: { old_password: 'Demo@12345678', new_password: 'short' } })).status, 400);
  assert.equal((await call('/auth/change-password', { method: 'POST', token: t, body: { old_password: 'Demo@12345678', new_password: 'Another@123456' } })).status, 200);
  assert.equal((await call('/auth/me', { token: t })).status, 401, 'old token must be revoked after password change');
  T.acc2 = await login('acc2', 'Another@123456');
});
test('#19 login and PIN brute-force limits', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await call('/auth/login', { method: 'POST', body: { username: 'hr2', password: 'bad-' + i } })).status, 401);
  assert.equal((await call('/auth/login', { method: 'POST', body: { username: 'hr2', password: 'Demo@12345678' } })).status, 429, 'locked after 5 failures');
  assert.equal((await call('/auth/login', { method: 'POST', body: { username: 'nobody', password: 'x' } })).status, 401);
  assert.equal((await call('/payroll/pin', { method: 'POST', token: T.sx010, body: { pin: '12a456', password: 'Demo@12345678' } })).status, 422);
  assert.equal((await call('/payroll/pin', { method: 'POST', token: T.sx010, body: { pin: '123456', password: 'wrong' } })).status, 403);
  assert.equal((await call('/payroll/pin', { method: 'POST', token: T.sx010, body: { pin: '246810', password: 'Demo@12345678' } })).status, 200);
  for (let i = 0; i < 5; i++) assert.equal((await call('/payroll/my-payslips', { token: T.sx010, pin: '000000' })).status, 403);
  assert.equal((await call('/payroll/my-payslips', { token: T.sx010, pin: '246810' })).status, 429, 'PIN locked after 5 failures');
});
test('#14 employees only see their own records', async () => {
  const other = emp('NV011'), mine = emp('NV010');
  assert.equal((await call('/employees', { token: T.nv010 })).status, 403);
  assert.equal((await call(`/employees/${other.id}`, { token: T.nv010 })).status, 404);
  assert.equal((await call(`/employees/${mine.id}`, { token: T.nv010 })).status, 200);
  assert.equal((await call(`/employees/${mine.id}/payroll-history`, { token: T.nv010 })).status, 403);
  const att = await call('/attendance?q=NV011&page_size=200', { token: T.nv010 });
  assert.equal(att.status, 200); assert.equal(att.data.total, 0);
  const own = await call('/attendance?page_size=200', { token: T.nv010 });
  assert.ok(own.data.items.every(r => r.code === 'NV010'));
  const lv = await call('/leave', { token: T.sx010 });
  assert.ok(lv.data.items.every(l => l.employee_code === 'SX010'));
  assert.equal((await call('/payroll/runs', { token: T.nv010 })).status, 403);
  assert.equal((await call('/reports/overview', { token: T.sx010 })).status, 403);
});
test('#15/#16 HR cannot do accountant work; accountant cannot do HR work; admin sees no business data', async () => {
  assert.equal((await call('/payroll/adjustments', { method: 'POST', token: T.hr1, body: { employee_code: 'NV010', year: 2027, month: 1, kind: 'bonus', amount: 1 } })).status, 403);
  assert.equal((await call('/payroll/runs', { token: T.hr1 })).status, 403);
  assert.equal((await call('/payroll/runs', { method: 'POST', token: T.hr1, body: { year: 2026, month: 11 } })).status, 403);
  assert.equal((await call('/contracts', { method: 'POST', token: T.acc1, body: { employee_code: 'NV010', kind: 'indefinite', start_date: '2027-01-01', salary: 9000000 } })).status, 403);
  const periods = await call('/attendance/periods', { token: T.hr1 });
  assert.equal((await call(`/attendance/periods/${periods.data[0].id}/lock`, { method: 'POST', token: T.acc1, body: {} })).status, 403);
  assert.equal((await call('/attendance/periods/open', { method: 'POST', token: T.acc1, body: {} })).status, 403);
  for (const p of ['/employees', '/attendance', '/payroll/runs', '/reports/overview', '/contracts', '/leave-balance'])
    assert.ok([403].includes((await call(p, { token: T.admin })).status), 'admin ' + p);
  assert.equal((await call('/accounts', { token: T.hr1 })).status, 403);
  assert.equal((await call('/accounts', { token: T.admin })).status, 200);
});
test('#17 managers act only inside their department; foreman only on production', async () => {
  const head1Dep = deptOf('head1');
  const outsider = employees.find(e => e.department_id !== head1Dep && e.status === 'active' && e.block === 'office');
  const leave = await db.insert('leave', { code: 'SEC-LV-1', employee_id: outsider.id, kind: 'personal', start_date: '2027-01-04', end_date: '2027-01-04', days: 1, reason: 'sec', status: 'pending' });
  assert.equal((await call(`/leave/${leave.id}/decision`, { method: 'POST', token: T.head1, body: { approve: true } })).status, 403);
  const ot = await db.insert('overtime', { employee_id: outsider.id, work_date: '2027-01-04', minutes: 60, status: 'pending' });
  assert.equal((await call(`/overtime/${ot.id}/decision`, { method: 'POST', token: T.fm1, body: { approve: true } })).status, 403);
  const list = await call('/employees?page_size=200', { token: T.head1 });
  assert.ok(list.data.items.every(e => e.department_id === head1Dep));
  assert.equal((await call(`/employees/${outsider.id}`, { token: T.head1 })).status, 404);
  const self = users.find(u => u.username === 'head1').employee_id;
  const ownLeave = await db.insert('leave', { code: 'SEC-LV-2', employee_id: self, kind: 'personal', start_date: '2027-01-05', end_date: '2027-01-05', days: 1, reason: 'sec', status: 'pending' });
  assert.equal((await call(`/leave/${ownLeave.id}/decision`, { method: 'POST', token: T.head1, body: { approve: true } })).status, 403, 'no self-approval');
  assert.equal((await call('/shifts/rotation', { method: 'POST', token: T.head1, body: { start: '2027-01-04', days: 7 } })).status, 403);
  assert.equal((await call('/payroll/runs/1/decision', { method: 'POST', token: T.head1, body: { approve: true } })).status, 403);
});
test('#19 injection, XSS and error disclosure', async () => {
  for (const q of ["' OR 1=1 --", '"; DROP TABLE hrp_users; --', '%27%20OR%201=1', '${7*7}']) {
    const r = await call('/employees?q=' + encodeURIComponent(q), { token: T.hr1 });
    assert.equal(r.status, 200); assert.equal(r.data.total, 0, q);
  }
  assert.equal((await call('/employees/1;DROP', { token: T.hr1 })).status, 404);
  assert.equal((await call('/auth/login', { method: 'POST', body: '{"username":' })).status, 400);
  assert.equal((await call('/auth/login', { method: 'POST', body: '[1,2]' })).status, 400);
  const xss = '<img src=x onerror=alert(1)><script>alert(1)</script>';
  const created = await call('/leave', { method: 'POST', token: T.nv010, body: { kind: 'personal', start_date: '2027-02-01', end_date: '2027-02-01', reason: xss } });
  assert.equal(created.status, 200);
  const back = await call('/leave?page_size=50', { token: T.nv010 });
  assert.equal(back.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(back.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(back.data.items.some(l => l.reason === xss), 'stored as inert data');
  const src = path.resolve('04_FRONTEND_WEB/src');
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(src)) assert.ok(!/dangerouslySetInnerHTML|\.innerHTML\s*=/.test(fs.readFileSync(f, 'utf8')), f);
  // Secrets never reach responses or the frontend bundle.
  const saved = process.env.HRPAYROLL_JWT_SECRET; delete process.env.HRPAYROLL_JWT_SECRET;
  try { const r = await call('/auth/me', { token: T.hr1 }); assert.equal(r.status, 503); assert.ok(!/test-only/.test(r.text)); } finally { process.env.HRPAYROLL_JWT_SECRET = saved; }
  const health = await call('/health'); assert.ok(!/SUPABASE|postgres:\/\/|JWT|SECRET/i.test(health.text));
  const dist = path.resolve('04_FRONTEND_WEB/dist');
  if (fs.existsSync(dist)) for (const f of walk(dist).filter(f => /\.(js|html|css)$/.test(f))) assert.ok(!/SUPABASE_DATABASE_URL|HRPAYROLL_JWT_SECRET|HRPAYROLL_SETUP_KEY|postgres(ql)?:\/\/[^"'\s]*@/.test(fs.readFileSync(f, 'utf8')), f);
  assert.equal((await call('/setup/bootstrap', { method: 'POST', body: {}, setup: process.env.HRPAYROLL_SETUP_KEY })).status, 409, 'bootstrap never reruns');
});
test('#19 demo data generation is refused outside the demo environment', async () => {
  const saved = process.env.HRPAYROLL_ENVIRONMENT; delete process.env.HRPAYROLL_ENVIRONMENT;
  try {
    const { seedDemoHistory } = await import(new URL('../03_BACKEND_API/lib/demo-history.mjs', import.meta.url));
    await assert.rejects(seedDemoHistory({ employees: [], accounts: [], departments: [], shifts: [], policies: [] }), { status: 403 });
  } finally { process.env.HRPAYROLL_ENVIRONMENT = saved; }
});
test('#15/#16/#17 full period lifecycle with locked-period protection, approval scope and audit', async () => {
  const periods = (await call('/attendance/periods', { token: T.hr1 })).data.sort((a, b) => a.start.localeCompare(b.start));
  const prev = periods[0];
  for (const m of ['head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) assert.equal((await call(`/attendance/periods/${prev.id}/confirm`, { method: 'POST', token: T[m], body: {} })).status, 200, m);
  assert.equal((await call(`/attendance/periods/${prev.id}/lock`, { method: 'POST', token: T.hr1, body: {} })).status, 200);
  const rec = (await db.all('attendance')).find(a => a.work_date >= prev.start && a.work_date <= prev.end);
  assert.equal((await call('/attendance/adjust', { method: 'POST', token: T.hr1, body: { record_id: rec.id, check_in: rec.work_date + 'T08:00', reason: 'x' } })).status, 409, 'locked record cannot be edited');
  // Locked-period correction: request -> director approval -> applied once.
  const dayOff = '2026-11-21';
  const bad = await call(`/attendance/periods/${prev.id}/adjustments`, { method: 'POST', token: T.hr1, body: { reason: 'x', evidence_ref: 'E', rows: [{ employee_code: 'NV010', work_date: '2027-03-01', shift: 'HC', check_in: '08:00', check_out: '17:30' }] } });
  assert.equal(bad.status, 422);
  const req = await call(`/attendance/periods/${prev.id}/adjustments`, { method: 'POST', token: T.hr1, body: { reason: 'Biên bản làm thứ Bảy', evidence_ref: 'BB-01', rows: [{ employee_code: 'NV010', work_date: dayOff, shift: 'HC', check_in: '08:00', check_out: '17:30' }] } });
  assert.equal(req.status, 200, JSON.stringify(req.data));
  assert.equal((await call(`/attendance/adjustments/${req.data.id}/decision`, { method: 'POST', token: T.hr1, body: { approve: true } })).status, 403);
  assert.equal((await call(`/attendance/adjustments/${req.data.id}/decision`, { method: 'POST', token: T.ceo1, body: { approve: false } })).status, 422, 'rejection needs a reason');
  const ok = await call(`/attendance/adjustments/${req.data.id}/decision`, { method: 'POST', token: T.ceo1, body: { approve: true } });
  assert.equal(ok.status, 200); assert.equal(ok.data.inserted, 1);
  assert.equal((await call(`/attendance/adjustments/${req.data.id}/decision`, { method: 'POST', token: T.cfo1, body: { approve: true } })).status, 409);
  const open = (await call('/attendance/periods', { token: T.hr1 })).data.find(p => p.status === 'open');
  assert.equal((await call(`/attendance/periods/${open.id}/adjustments`, { method: 'POST', token: T.hr1, body: { reason: 'x', evidence_ref: 'y', rows: [{}] } })).status, 409);
  // Payroll: accountant calculates; HR cannot; director approves; published run cannot be re-budgeted.
  const run = await call('/payroll/runs', { method: 'POST', token: T.acc1, body: { year: prev.year, month: prev.month } });
  assert.equal(run.status, 200);
  assert.equal((await call('/payroll/runs', { method: 'POST', token: T.acc1, body: { year: prev.year, month: prev.month } })).status, 409, 'one regular run per period');
  assert.equal((await call(`/payroll/runs/${run.data.id}/supplement`, { method: 'POST', token: T.acc1, body: {} })).status, 404, 'supplementary payroll removed');
  const pols = (await call('/policies', { token: T.acc1 })).data;
  for (const p of [...pols.tax, ...pols.insurance]) assert.equal((await call(`/policies/${p.kind}/${p.id}/verify`, { method: 'POST', token: T.acc1, body: { legal_basis: 'TEST FIXTURE', evidence_ref: 'TEST', confirm: true } })).status, 200);
  assert.equal((await call(`/payroll/runs/${run.data.id}/submit`, { method: 'POST', token: T.acc1, body: {} })).status, 200);
  // an unapproved run is never counted in the dashboard payroll totals.
  const pending = await call(`/reports/overview?year=${prev.year}&month=${prev.month}`, { token: T.acc1 });
  assert.equal(pending.data.payroll_period.final, false); assert.equal(pending.data.payroll_period.gross, 0);
  assert.equal((await call(`/payroll/runs/${run.data.id}/decision`, { method: 'POST', token: T.acc1, body: { approve: true } })).status, 403);
  assert.equal((await call(`/payroll/runs/${run.data.id}/decision`, { method: 'POST', token: T.ceo1, body: { approve: true } })).status, 200);
  assert.equal((await call(`/payroll/runs/${run.data.id}/publish`, { method: 'POST', token: T.acc1, body: {} })).status, 200);
  assert.equal((await call('/payroll/budgets', { method: 'POST', token: T.acc1, body: { year: prev.year, month: prev.month, budget: 1 } })).status, 409);
  const approved = await call(`/reports/overview?year=${prev.year}&month=${prev.month}`, { token: T.acc1 });
  const items = (await db.all('payroll_items')).filter(i => i.run_id === run.data.id);
  assert.equal(approved.data.payroll_period.final, true);
  assert.equal(approved.data.payroll_period.gross, items.reduce((a, i) => a + Number(i.gross), 0));
  assert.equal(approved.data.payroll_period.tax, items.reduce((a, i) => a + Number(i.tax), 0));
  assert.equal((await call('/payroll/adjustments', { method: 'POST', token: T.acc1, body: { employee_code: 'NV010', year: prev.year, month: prev.month, kind: 'bonus', amount: 1 } })).status, 409, 'no edits to a paid period; use back_pay later');
  // Policy versioning cannot rewrite dates already used by this payroll.
  assert.equal((await call('/policies/tax', { method: 'POST', token: T.acc1, body: { effective_from: prev.start, instrument: 'QA', source_url: 'https://example.gov.vn/x', brackets: [[null, 5]] } })).status, 409);
  const fut = await call('/policies/tax', { method: 'POST', token: T.acc1, body: { effective_from: '2027-07-01', instrument: 'QA future', source_url: 'https://example.gov.vn/y', brackets: [[null, 5]] } });
  assert.equal(fut.status, 200); assert.equal(fut.data.is_verified, false);
  // Employee sees only the published own payslip, never others'.
  assert.equal((await call('/payroll/pin', { method: 'POST', token: T.nv010, body: { pin: '135790', password: 'Demo@12345678' } })).status, 200);
  const slips = await call('/payroll/my-payslips', { token: T.nv010, pin: '135790' });
  assert.equal(slips.status, 200); assert.ok(slips.data.length >= 1); assert.ok(slips.data.every(s => s.code === 'NV010'));
  // Audit trail for the sensitive actions.
  const audit = await call('/accounts/audit-logs?limit=200', { token: T.admin });
  const actions = new Set(audit.data.map(a => a.action));
  for (const a of ['login', 'period.lock', 'period.adjustment.request', 'period.adjustment.decision', 'period.adjustment.apply', 'payroll.calculate', 'policy.verify', 'payroll.submit', 'payroll.decision', 'policy.version'])
    assert.ok(actions.has(a) || (await db.all('audit')).some(x => x.action === a), 'missing audit action: ' + a);
});
test('#18 dashboard is scoped and validated', async () => {
  assert.equal((await call('/reports/overview?year=2026&month=13', { token: T.hr1 })).status, 422);
  assert.equal((await call('/reports/overview?department_id=abc', { token: T.hr1 })).status, 422);
  const head = await call('/reports/overview', { token: T.head1 });
  const hr = await call('/reports/overview', { token: T.hr1 });
  assert.equal(head.status, 200); assert.equal(hr.status, 200);
  assert.ok(head.data.total_employees < hr.data.total_employees);
  assert.equal(head.data.payroll_period, undefined, 'department head sees no payroll totals');
  const before = head.data.contracts_expiring, beforeHr = hr.data.contracts_expiring;
  const head1Dep = deptOf('head1');
  const outsider = employees.find(e => e.department_id !== head1Dep);
  const soon = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  await db.insert('contracts', { employee_id: outsider.id, kind: 'fixed_term', start_date: '2026-01-01', end_date: soon, status: 'active', contract_no: 'SEC-EXP', salary: 9000000, pay_unit: 'month' });
  assert.equal((await call('/reports/overview', { token: T.head1 })).data.contracts_expiring, before, 'other departments\' contracts are not counted');
  assert.equal((await call('/reports/overview', { token: T.hr1 })).data.contracts_expiring, beforeHr + 1);
  const dep = await call(`/reports/overview?department_id=${head1Dep}`, { token: T.hr1 });
  assert.equal(dep.data.total_employees, head.data.total_employees);
});
test('#13 contract lifecycle: renewal history, fixed-term limit, termination audit', async () => {
  const e = emp('NV030');
  const first = await call('/contracts', { method: 'POST', token: T.hr1, body: { employee_code: 'NV030', kind: 'fixed_term', start_date: '2027-01-01', end_date: '2027-12-31', salary: 9000000, minimum_wage_region: 1 } });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const renewed = await call(`/contracts/${first.data.id}/renew`, { method: 'POST', token: T.hr1, body: { kind: 'fixed_term', end_date: '2028-12-31', salary: 9500000 } });
  assert.equal(renewed.status, 200, JSON.stringify(renewed.data)); assert.equal(renewed.data.start_date, '2028-01-01'); assert.equal(renewed.data.renewal_of, first.data.id);
  const third = await call(`/contracts/${renewed.data.id}/renew`, { method: 'POST', token: T.hr1, body: { kind: 'fixed_term', end_date: '2029-12-31', salary: 9500000 } });
  assert.equal(third.status, 422, 'third consecutive fixed-term must be indefinite');
  const indefinite = await call(`/contracts/${renewed.data.id}/renew`, { method: 'POST', token: T.hr1, body: { kind: 'indefinite', salary: 10000000 } });
  assert.equal(indefinite.status, 200); assert.equal(indefinite.data.end_date, null);
  const overlap = await call('/contracts', { method: 'POST', token: T.hr1, body: { employee_code: 'NV030', kind: 'indefinite', start_date: '2028-06-01', salary: 9000000, minimum_wage_region: 1 } });
  assert.equal(overlap.status, 409);
  const prob = await call('/contracts', { method: 'POST', token: T.hr1, body: { employee_code: 'NV031', kind: 'probation', probation_grade: 'degree', start_date: '2027-01-01', end_date: '2027-02-15', salary: 4000000, official_salary: 4700000, minimum_wage_region: 1 } });
  assert.equal(prob.status, 422, 'official wage below regional minimum');
  assert.equal((await call(`/contracts/${indefinite.data.id}/terminate`, { method: 'POST', token: T.hr1, body: { effective_date: '2030-01-31' } })).status, 422, 'reason required');
  assert.equal((await call(`/contracts/${indefinite.data.id}/terminate`, { method: 'POST', token: T.hr1, body: { effective_date: '2030-01-31', reason: 'Thỏa thuận' } })).status, 200);
  const hist = await call(`/employees/${e.id}/history`, { token: T.hr1 });
  assert.equal(hist.status, 200); assert.ok(hist.data.contracts.length >= 3);
  assert.equal((await call(`/employees/${e.id}/history`, { token: T.acc1 })).data.contracts, undefined, 'accountant does not see contract details');
});
test('#19 defense in depth: if the role matrix changes, the requester still cannot approve their own adjustment', { skip: !!process.env.HRP_REAL_DB && 'role matrix is patched in-process (offline only)' }, async () => {
  const { PERMISSIONS } = await import('../03_BACKEND_API/lib/auth.mjs');
  const periods = (await call('/attendance/periods', { token: T.hr1 })).data;
  const locked = periods.find(p => p.status === 'locked');
  assert.ok(locked, 'needs a locked period from the lifecycle test');
  PERMISSIONS['attendance.adjust_approve'].push('hr');
  try {
    const req = await call(`/attendance/periods/${locked.id}/adjustments`, { method: 'POST', token: T.hr1, body: { reason: 'Biên bản', evidence_ref: 'BB-SELF', rows: [{ employee_code: 'NV012', work_date: '2026-11-21', shift: 'HC', check_in: '08:00', check_out: '17:30' }] } });
    assert.equal(req.status, 200, JSON.stringify(req.data));
    const self = await call(`/attendance/adjustments/${req.data.id}/decision`, { method: 'POST', token: T.hr1, body: { approve: true } });
    assert.equal(self.status, 403); assert.match(self.data.detail, /tự duyệt/);
    // hr2 was locked by the brute-force test; another approver (director) can still decide.
    assert.equal((await call(`/attendance/adjustments/${req.data.id}/decision`, { method: 'POST', token: T.ceo1, body: { approve: true } })).status, 200);
  } finally { PERMISSIONS['attendance.adjust_approve'].splice(PERMISSIONS['attendance.adjust_approve'].indexOf('hr'), 1); }
  assert.ok(!PERMISSIONS['attendance.adjust_approve'].includes('hr'));
});
