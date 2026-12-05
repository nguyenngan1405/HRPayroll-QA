// Approval chain for leave/OT, delegation, audit and sync after approval; contract expiry alerts (30 days before / after),
// notice period on termination; accountant policy overview (contract types, salary/insurance/PIT, standard days).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';
import { contractAlerts, requiredNotice, noticeGiven } from '../03_BACKEND_API/lib/validation/contract.mjs';
import { canDecide, delegationProblem, approverRoleFor } from '../03_BACKEND_API/lib/approval.mjs';
import { contractRules, standardDaysGuide } from '../03_BACKEND_API/lib/calculations/contract-rules.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
test.after(() => h.cleanup());
const U = ['admin', 'hr1', 'hr2', 'acc1', 'ceo1', 'cfo1', 'head1', 'head2', 'head3', 'head4', 'fm1', 'fm2', 'nv010', 'sx010'];
const T = {}; for (const u of U) T[u] = await login(u);
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const nextDow = (from, dow) => { let d = from; while (new Date(d + 'T00:00:00Z').getUTCDay() !== dow) d = addDays(d, 1); return d; };
const users = await db.all('users'); const uid = n => users.find(u => u.username === n);
const shifts = await db.all('shifts');
let day = nextDow(addDays(today, 14), 2); // a Tuesday well ahead, a new one per request
const nextDay = () => (day = nextDow(addDays(day, 1), 2));
async function request(username, kind = 'unpaid') {
  const me = uid(username); const emp = (await db.all('employees')).find(e => e.id === me.employee_id); const d = nextDay();
  if (emp.block === 'production') await db.insert('assignments', { employee_id: emp.id, shift_id: shifts.find(s => s.code === 'CA1').id, work_date: d });
  const r = await post('/leave', T[username], { kind, start_date: d, end_date: d, reason: 'Kiểm thử luồng duyệt' });
  assert.equal(r.status, 200, JSON.stringify(r.data)); return { ...r.data, date: d, employee_id: emp.id };
}
const decide = (u, id, approve = true, note) => post(`/leave/${id}/decision`, T[u], { approve, note: note ?? (approve ? '' : 'Không đủ người') });

test('office staff leave: only the department head of that department approves; HR, Admin, Accountant, Board, foreman refused', async () => {
  const r = await request('nv010', 'annual'); // Phòng Nhân sự -> head4
  for (const u of ['hr1', 'hr2', 'acc1', 'ceo1', 'fm1', 'head1']) assert.equal((await decide(u, r.id)).status, 403, u);
  assert.equal((await call(`/leave/${r.id}/decision`, { method: 'POST', token: T.admin, body: { approve: true } })).status, 403);
  const list = (await call('/leave?status=pending&page_size=500', { token: T.head4 })).data.items.find(x => x.id === r.id);
  assert.equal(list.can_decide, true); assert.equal(list.approver_role, 'dept_head');
  assert.equal((await call('/leave?status=pending&page_size=500', { token: T.hr1 })).data.items.find(x => x.id === r.id).can_decide, false, 'HR tracks but cannot decide');
  const balBefore = (await db.all('leave_balance')).find(b => b.employee_id === r.employee_id);
  const ok = await decide('head4', r.id); assert.equal(ok.status, 200); assert.equal(ok.data.status, 'approved');
  // sync: attendance row, leave balance, personal schedule
  const att = (await db.all('attendance')).find(a => a.employee_id === r.employee_id && a.work_date === r.date);
  assert.equal(att.status, 'leave'); assert.equal(Number(att.work_day), 1, 'paid annual leave is a paid day for payroll');
  const balAfter = (await db.all('leave_balance')).find(b => b.employee_id === r.employee_id);
  assert.equal(Number(balAfter.used), Number(balBefore?.used ?? 0) + 1);
  const sched = (await call(`/shifts/schedule?start=${r.date}&days=1`, { token: T.nv010 })).data[0].days[0];
  assert.deepEqual([sched.leave?.status, sched.leave?.code], ['approved', r.code]);
  const audit = (await db.all('audit')).filter(a => a.action === 'leave.decision' && a.target === r.code);
  assert.equal(audit.length, 1); assert.equal(String(audit[0].user_id), String(uid('head4').id));
});

test('worker leave goes to the foreman of the workshop; rejection needs a reason and is audited', async () => {
  const r = await request('sx010'); // Phân xưởng 1 -> fm2
  for (const u of ['fm1', 'head1', 'hr1', 'ceo1']) assert.equal((await decide(u, r.id)).status, 403, u);
  assert.equal((await post(`/leave/${r.id}/decision`, T.fm2, { approve: false })).status, 422, 'reason required');
  assert.equal((await decide('fm2', r.id, false, 'Thiếu người ca 1')).data.status, 'rejected');
  assert.equal((await db.all('audit')).filter(a => a.action === 'leave.decision' && a.target === r.code).length, 1);
});

test('manager and foreman requests go to the Board; no self-approval; a peer manager cannot approve', async () => {
  const head = await request('head4');
  assert.equal((await decide('head4', head.id)).status, 403, 'self');
  assert.match((await decide('head4', head.id)).data.detail, /chính mình/);
  assert.equal((await decide('hr2', head.id)).status, 403);
  const peer = await request('head1');
  assert.equal((await decide('head2', peer.id)).status, 403, 'deputy/peer head of the same department cannot approve the head');
  assert.equal((await decide('ceo1', head.id)).data.status, 'approved');
  const fm = await request('fm2');
  assert.equal((await decide('fm1', fm.id)).status, 403, 'another foreman');
  assert.equal((await decide('cfo1', fm.id)).data.status, 'approved');
  const dir = await request('ceo1');
  assert.equal((await decide('ceo1', dir.id)).status, 403, 'director cannot self-approve');
  assert.equal((await decide('cfo1', dir.id)).data.status, 'approved', 'another Board member approves');
  const acc = await request('acc1'); // accountant works in Phòng Kế toán -> head3
  assert.equal((await decide('head2', acc.id)).status, 403);
  assert.equal((await decide('head3', acc.id)).data.status, 'approved');
});

test('delegation: only a valid, active, recorded delegation lets another person decide; revocation and expiry end it', async () => {
  assert.equal((await post('/leave/delegations', T.hr1, { to_username: 'head1', start_date: today, end_date: today, reason: 'x' })).status, 403, 'HR cannot delegate');
  for (const [to, msg] of [['hr2', /cùng cấp/], ['acc1', /cùng cấp/], ['head4', /chính mình/]])
    assert.match((await post('/leave/delegations', T.head4, { to_username: to, start_date: today, end_date: addDays(today, 60), reason: 'Công tác' })).data.detail, msg);
  assert.equal((await post('/leave/delegations', T.head4, { to_username: 'head1', start_date: today, end_date: addDays(today, 60) })).status, 422, 'reason required');
  const r = await request('nv010');
  assert.equal((await decide('head1', r.id)).status, 403, 'no delegation yet');
  const d = await post('/leave/delegations', T.head4, { to_username: 'head1', start_date: today, end_date: addDays(today, 365), reason: 'Đi công tác' });
  assert.equal(d.status, 200, JSON.stringify(d.data));
  assert.equal((await post('/leave/delegations', T.head4, { to_username: 'head3', start_date: today, end_date: today, reason: 'Trùng' })).status, 409);
  assert.ok((await call('/leave?status=pending&page_size=500', { token: T.head1 })).data.items.some(x => x.id === r.id && x.can_decide), 'delegate sees the request');
  const ok = await decide('head1', r.id); assert.equal(ok.data.status, 'approved');
  const saved = (await db.all('leave')).find(x => x.id === r.id);
  assert.equal(saved.decision_via, 'delegation'); assert.equal(String(saved.delegated_by), String(uid('head4').id));
  assert.ok((await db.all('audit')).some(a => a.action === 'approval.delegate'));
  assert.ok((await call('/leave/delegations', { token: T.hr1 })).data.some(x => x.id === d.data.id), 'HR can follow delegations');
  assert.equal((await post(`/leave/delegations/${d.data.id}/revoke`, T.head4)).status, 200);
  assert.equal((await post(`/leave/delegations/${d.data.id}/revoke`, T.head4)).status, 409);
  const r2 = await request('nv010');
  assert.equal((await decide('head1', r2.id)).status, 403, 'revoked delegation');
  // delegation outside the request date does not apply
  const later = await post('/leave/delegations', T.head4, { to_username: 'head1', start_date: addDays(r2.date, 1), end_date: addDays(r2.date, 5), reason: 'Nghỉ phép' });
  assert.equal(later.status, 200);
  assert.equal((await decide('head1', r2.id)).status, 403, 'not active on the request date');
  assert.equal((await post('/leave/delegations/UQ0/revoke', T.head4)).status, 404);
});

test('OT of a foreman is approved by the Board, not by the foreman himself or HR', async () => {
  const fmEmp = uid('fm2').employee_id; const d = nextDay();
  const o = await db.insert('overtime', { employee_id: fmEmp, work_date: d, minutes: 60, day_type: 'weekday', status: 'pending' });
  assert.equal((await post(`/overtime/${o.id}/decision`, T.fm2, { approve: true })).status, 403);
  assert.equal((await post(`/overtime/${o.id}/decision`, T.hr1, { approve: true })).status, 403);
  assert.equal((await post(`/overtime/${o.id}/decision`, T.fm1, { approve: true })).status, 403);
  const list = (await call('/overtime?status=pending&page_size=500', { token: T.ceo1 })).data.items.find(x => x.id === o.id);
  assert.equal(list.can_decide, true);
  assert.equal((await post(`/overtime/${o.id}/decision`, T.ceo1, { approve: true })).data.status, 'approved');
  assert.equal((await call('/overtime', { token: T.admin })).status, 403, 'Admin has no business access to OT');
  assert.equal((await post(`/overtime/${o.id}/decision`, T.admin, { approve: false, note: 'x' })).status, 403);
});

test('approval rules (pure)', () => {
  assert.equal(approverRoleFor({ role: 'worker' }, { block: 'production' }), 'foreman');
  assert.equal(approverRoleFor(null, { block: 'office' }), 'dept_head');
  assert.equal(approverRoleFor({ role: 'foreman' }, { block: 'production' }), 'director');
  const emps = [{ id: 1, department_id: 9, block: 'office' }, { id: 2, department_id: 9, block: 'office' }];
  const us = [{ id: 10, employee_id: 1, role: 'office_staff' }, { id: 11, employee_id: 2, role: 'dept_head', is_active: false }];
  assert.equal(canDecide({ approver: us[1], employee: emps[0], users: us, emps, date: '2026-12-10' }).ok, false, 'inactive approver');
  // defense in depth: even a delegation stored outside the API (imported/legacy data) never lets HR/Admin/Accountant decide
  const head = { id: 12, employee_id: 3, role: 'dept_head', approval_delegations: [{ id: 'X', to_user_id: 13, start_date: '2026-12-01', end_date: '2026-12-31' }] };
  const emps2 = [...emps, { id: 3, department_id: 9, block: 'office' }, { id: 4, department_id: 9, block: 'office' }];
  for (const role of ['hr', 'admin', 'accountant']) {
    const r = canDecide({ approver: { id: 13, employee_id: 4, role }, employee: emps2[0], users: [...us, head, { id: 13, employee_id: 4, role }], emps: emps2, date: '2026-12-10' });
    assert.equal(r.ok, false, role); assert.match(r.reason, /không có quyền phê duyệt/);
  }
  assert.equal(canDecide({ approver: { id: 14, employee_id: 5, role: 'dept_head' }, employee: emps2[0], users: [...us, head, { id: 14, employee_id: 5, role: 'dept_head' }], emps: emps2, date: '2026-12-10' }).ok, false, 'delegation to someone else');
  assert.equal(delegationProblem({ delegator: { id: 1, role: 'hr' }, delegate: { id: 2, role: 'dept_head' }, start_date: '2026-12-01', end_date: '2026-12-02', reason: 'x' }), 'Chỉ người có thẩm quyền phê duyệt mới được ủy quyền');
  assert.match(delegationProblem({ delegator: { id: 1, role: 'dept_head' }, delegate: null, start_date: '2026-12-01', end_date: '2026-12-02', reason: 'x' }), /không tồn tại/);
  assert.match(delegationProblem({ delegator: { id: 1, role: 'dept_head' }, delegate: { id: 2, role: 'director' }, start_date: '2026-12-03', end_date: '2026-12-02', reason: 'x' }), /Thời gian/);
  assert.match(delegationProblem({ delegator: { id: 1, role: 'director' }, delegate: { id: 2, role: 'dept_head' }, start_date: '2026-12-01', end_date: '2026-12-02', reason: 'x' }), /cùng cấp/);
  assert.equal(delegationProblem({ delegator: { id: 1, role: 'foreman' }, delegate: { id: 2, role: 'director' }, start_date: '2026-12-01', end_date: '2026-12-02', reason: 'x' }), null);
});

test('contract alerts: 30 days before expiry with the 15-day notice date; after expiry 30-day deadline then conversion', () => {
  const employees = [{ id: 1, code: 'A', status: 'active' }, { id: 2, code: 'B', status: 'active' }, { id: 3, code: 'C', status: 'active' }, { id: 4, code: 'D', status: 'resigned' }, { id: 5, code: 'E', status: 'active' }, { id: 6, code: 'F', status: 'active' }];
  const contracts = [
    { id: 11, employee_id: 1, kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-12-31', status: 'active' },
    { id: 12, employee_id: 2, kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-11-20', status: 'active' },
    { id: 13, employee_id: 3, kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-10-01', status: 'active' },
    { id: 14, employee_id: 4, kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-11-01', status: 'active' },
    { id: 15, employee_id: 5, kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-11-30', status: 'active' },
    { id: 16, employee_id: 5, kind: 'indefinite', start_date: '2026-12-01', end_date: null, status: 'active' },
    { id: 17, employee_id: 6, kind: 'probation', start_date: '2026-11-01', end_date: '2026-12-20', status: 'active' },
    { id: 18, employee_id: 1, kind: 'fixed_term', start_date: '2025-01-01', end_date: '2025-12-31', status: 'terminated', terminated_on: '2025-12-31' },
  ];
  const a = contractAlerts({ contracts, employees, today: '2026-12-04' });
  const by = Object.fromEntries(a.map(x => [x.contract_id, x]));
  assert.deepEqual(Object.keys(by).map(Number).sort(), [11, 12, 13, 17], 'resigned, renewed and terminated are not alerted');
  assert.deepEqual([by[11].category, by[11].days_left, by[11].notice_deadline, by[11].notice_overdue], ['expiring', 27, '2026-12-16', false]);
  assert.deepEqual([by[12].category, by[12].days_since, by[12].deadline, by[12].converted_to_indefinite], ['expired_working', 14, '2026-12-20', false]);
  assert.equal(by[13].converted_to_indefinite, true); assert.match(by[13].action, /không xác định thời hạn/);
  assert.equal(by[17].notice_deadline, null); assert.match(by[17].action, /thử việc/);
  assert.equal(a[0].category, 'expired_working', 'overdue first');
  assert.equal(contractAlerts({ contracts, employees, today: '2026-12-04', days: 10 }).some(x => x.contract_id === 11), false);
  assert.equal(contractAlerts({ contracts: [{ id: 1, employee_id: 1, kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-12-10', status: 'active' }], employees, today: '2026-12-04' })[0].notice_overdue, true);
  assert.deepEqual(contractAlerts({ contracts: [{ id: 1, employee_id: 9, kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-12-10', status: 'active' }], employees, today: '2026-12-04' }), []);
  assert.deepEqual(contractAlerts({ contracts: [{ id: 1, employee_id: 6, kind: 'probation', start_date: '2026-10-01', end_date: '2026-11-01', status: 'active' }], employees, today: '2026-12-04' })[0].converted_to_indefinite, false);
});

test('notice periods (Điều 35, 36)', () => {
  assert.deepEqual(requiredNotice({ kind: 'indefinite', end_date: null }), { days: 45, unit: 'calendar' });
  assert.deepEqual(requiredNotice({ kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-12-31' }), { days: 30, unit: 'calendar' });
  assert.deepEqual(requiredNotice({ kind: 'fixed_term', start_date: '2026-01-01', end_date: '2026-06-30' }), { days: 3, unit: 'working' });
  assert.deepEqual(requiredNotice({ kind: 'probation' }), { days: 0, unit: 'calendar' });
  assert.equal(noticeGiven('2026-12-04', '2026-12-09', 'working'), 3, 'Fri -> Wed: Mon, Tue, Wed');
  assert.equal(noticeGiven('2026-12-04', '2026-12-09', 'calendar'), 5);
  assert.equal(noticeGiven(null, '2026-12-09', 'calendar'), 0);
  assert.equal(noticeGiven('2026-12-10', '2026-12-09', 'calendar'), 0);
});

test('termination API: unilateral termination needs enough notice or a stated basis; expiry must match the end date', async () => {
  const emp = (await db.all('employees')).find(e => e.code === 'NV020');
  const c = await post('/contracts', T.hr1, { employee_code: 'NV020', kind: 'indefinite', start_date: '2027-01-01', salary: 12000000, minimum_wage_region: 1, pay_unit: 'month' });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const t = (body) => post(`/contracts/${c.data.id}/terminate`, T.hr1, body);
  assert.match((await t({ reason: 'Nghỉ', initiated_by: 'employee', effective_date: '2027-02-10', notice_date: '2027-01-20' })).data.detail, /45 ngày/);
  assert.equal((await t({ reason: 'Nghỉ', initiated_by: 'other' })).status, 422);
  assert.equal((await t({ reason: 'Nghỉ', initiated_by: 'expiry', effective_date: '2027-02-10' })).status, 422);
  assert.equal((await t({ reason: 'Nghỉ', initiated_by: 'employee', effective_date: '2027-02-10', notice_date: '2027-03-01' })).status, 422);
  const ok = await t({ reason: 'Nghỉ', initiated_by: 'employee', effective_date: '2027-03-10', notice_date: '2027-01-20' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.deepEqual([ok.data.notice.required_days, ok.data.notice.given_days], [45, 49]);
  assert.ok(emp);
  const c2 = await post('/contracts', T.hr1, { employee_code: 'NV021', kind: 'indefinite', start_date: '2027-01-01', salary: 12000000, minimum_wage_region: 1, pay_unit: 'month' });
  const basis = await post(`/contracts/${c2.data.id}/terminate`, T.hr1, { reason: 'Không được trả lương đúng hạn', initiated_by: 'employee', effective_date: '2027-01-05', no_notice_basis: 'điểm b khoản 2 Điều 35 BLLĐ' });
  assert.equal(basis.status, 200); assert.equal(basis.data.notice.basis, 'điểm b khoản 2 Điều 35 BLLĐ');
  assert.equal((await call('/employees/contracts/expiring', { token: T.hr1 })).status, 200);
  assert.equal((await call('/employees/contracts/expiring', { token: T.acc1 })).status, 403);
  assert.equal(typeof (await post('/employees/contracts/scan', T.hr1)).data.expired_working, 'number');
  assert.equal(typeof (await call('/reports/overview', { token: T.hr1 })).data.contracts_expired_working, 'number');
});

test('accountant policy overview: contract types with salary, insurance and PIT rule of each, and standard days', async () => {
  const r = await call('/policies/legal-reference', { token: T.acc1 });
  assert.equal(r.status, 200);
  const rows = r.data.contract_overview.rows;
  assert.equal(rows.length, 7);
  assert.ok(rows.every(x => x.kind && x.salary && x.insurance && x.tax && x.basis));
  assert.match(r.data.contract_overview.minimum_wage, /Vùng I: 5\.310\.000 đ/);
  assert.match(rows[0].insurance, /BHXH 8%/); assert.match(rows[0].insurance, /50\.600\.000 đ|46\.800\.000 đ/);
  assert.match(rows[2].tax, /10%/); assert.match(rows[3].insurance, /Không thuộc diện/);
  assert.match(rows[6].insurance, /12 tháng/);
  const sd = r.data.standard_days; assert.ok(sd.office_days >= 24 && sd.office_days <= 27, String(sd.office_days));
  assert.equal(sd.explanation.length, 3);
  assert.equal((await call('/policies/legal-reference', { token: T.nv010 })).status, 403);
  const g = standardDaysGuide({ period: { year: 2026, month: 12, start: '2026-11-26', end: '2026-12-25' }, config: { standard_days_mode: 'fixed', standard_days: 26 }, holidays: [{ day: '2026-12-01' }, { day: '2027-01-01' }] });
  assert.deepEqual([g.mode, g.fixed, g.office_days, g.production_week_days, g.holidays_in_period], ['fixed', 26, 22, 26, ['2026-12-01']]);
  assert.equal(standardDaysGuide({ period: { start: '2026-11-26', end: '2026-12-25' } }).office_days, 22);
  assert.deepEqual(contractRules({}).rows.length, 7);
});
