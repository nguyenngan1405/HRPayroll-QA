// phân quyền trường hồ sơ nhân viên, kiểm tra trên PHẢN HỒI JSON của API (không dựa vào giao diện).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
test.after(() => h.cleanup());
const T = {}; for (const u of ['hr1', 'acc1', 'ceo1', 'head1', 'fm1', 'nv010', 'sx010']) T[u] = await login(u);
const users = await db.all('users'), employees = await db.all('employees');
const empOf = u => employees.find(e => e.id === users.find(x => x.username === u).employee_id);
const TAX_KEYS = ['tax_residency', 'residency_basis', 'residency_determined', 'tax_declarations', 'insurance_elsewhere', 'insurance_exemptions',
  'insurance_excluded', 'long_term_sick', 'insurance_continue_agreement', 'request_flat_withholding', 'flat_withholding_commitment', 'other_income_avg_monthly'];
const BASE = ['id', 'code', 'full_name', 'department_id', 'department', 'block', 'gender', 'position', 'hired_on', 'resigned_on', 'status', 'work_type', 'avatar_url', 'phone', 'email', 'production_team'];
const PAY = ['base_salary', 'insurance_salary', 'dependents', 'minimum_wage_region'];
const noTaxKeys = (json, who) => { const txt = JSON.stringify(json); for (const k of TAX_KEYS) assert.ok(!txt.includes(`"${k}"`), `${who}: phản hồi chứa ${k}`); };
const keysOnly = (obj, allowed, who) => { for (const k of Object.keys(obj)) assert.ok(allowed.includes(k), `${who}: trường ngoài quyền ${k}`); };

// Đặt khai báo thuế/bảo hiểm cho nhân viên của phòng head1 và tổ fm1 qua chức năng có quyền (HR).
const officeEmp = employees.find(e => e.department_id === empOf('head1').department_id && e.id !== empOf('head1').id && e.status === 'active');
const prodEmp = employees.find(e => e.department_id === empOf('fm1').department_id && e.id !== empOf('fm1').id && e.status === 'active');
for (const e of [officeEmp, prodEmp, empOf('nv010')]) {
  const r = await call(`/employees/${e.id}/tax-profile`, { method: 'PUT', token: T.hr1, body: {
    residency_basis: { days_present: 120 }, determined_on: '2026-11-01', insurance_elsewhere: { bhxh: true, bhyt: true, bhtn: true }, insurance_continue_agreement: true,
    declaration: { year: 2026, has_other_income: true, other_income_avg_monthly: 9000000, other_income_withheld_10: true, evidence_ref: 'MAU-08' }, evidence_ref: 'CT-QA' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
}

test('Trưởng phòng và quản đốc: chỉ trường quản lý trong phạm vi, không lương, không ngày sinh, không thuế/bảo hiểm', async () => {
  for (const [u, target] of [['head1', officeEmp], ['fm1', prodEmp]]) {
    const list = await call('/employees?page_size=200', { token: T[u] });
    assert.equal(list.status, 200);
    assert.ok(list.data.items.length > 0 && list.data.items.every(e => e.department_id === target.department_id), `${u}: chỉ bộ phận mình`);
    for (const e of list.data.items) keysOnly(e, e.id === empOf(u).id ? [...BASE, 'dob', ...PAY] : BASE, `${u} list`); // own row: personal fields allowed
    noTaxKeys(list.data, `${u} list`);
    const det = await call(`/employees/${target.id}`, { token: T[u] });
    assert.equal(det.status, 200);
    keysOnly(det.data, [...BASE, 'standard_days', 'standard_days_mode', 'period', 'contract', 'daily_rate', 'hourly_rate'], `${u} detail`);
    assert.equal(det.data.contract, null); assert.equal(det.data.daily_rate, null); assert.equal(det.data.dob, undefined); assert.equal(det.data.base_salary, undefined);
    noTaxKeys(det.data, `${u} detail`);
    assert.equal((await call(`/employees/${target.id}/tax-profile`, { token: T[u] })).status, 403, `${u}: không có quyền khai báo thuế`);
    assert.equal((await call(`/employees/${target.id}/payroll-history`, { token: T[u] })).status, 403);
  }
  const other = employees.find(e => e.department_id !== empOf('head1').department_id);
  assert.equal((await call(`/employees/${other.id}`, { token: T.head1 })).status, 404, 'ngoài phạm vi');
});

test('HR, Kế toán, Giám đốc: đúng phần nghiệp vụ được cấp; khai báo thuế chỉ qua /tax-profile', async () => {
  const det = async u => (await call(`/employees/${officeEmp.id}`, { token: T[u] })).data;
  const hr = await det('hr1');
  for (const k of [...PAY, 'dob']) assert.ok(k in hr || officeEmp[k] == null, 'HR thấy ' + k);
  noTaxKeys(hr, 'hr detail');
  const acc = await det('acc1');
  assert.ok('base_salary' in acc); assert.equal(acc.dob, undefined, 'Kế toán không cần ngày sinh'); assert.equal(acc.employment_history, undefined); noTaxKeys(acc, 'acc detail');
  const ceo = await det('ceo1');
  assert.ok('base_salary' in ceo); noTaxKeys(ceo, 'ceo detail');
  for (const u of ['hr1', 'acc1']) {
    const tp = await call(`/employees/${officeEmp.id}/tax-profile`, { token: T[u] });
    assert.equal(tp.status, 200); assert.equal(tp.data.tax_residency, 'nonresident'); assert.equal(tp.data.insurance_elsewhere.bhyt, true);
  }
  assert.equal((await call(`/employees/${officeEmp.id}/tax-profile`, { token: T.ceo1 })).status, 403);
  const listHr = await call('/employees?page_size=500', { token: T.hr1 }); noTaxKeys(listHr.data, 'hr list');
  const listAcc = await call('/employees?page_size=500', { token: T.acc1 }); noTaxKeys(listAcc.data, 'acc list');
  assert.equal((await call(`/employees/${officeEmp.id}/payroll-history`, { token: T.acc1 })).status, 200);
  assert.equal((await call(`/employees/${officeEmp.id}/payroll-history`, { token: T.hr1 })).status, 403, 'HR không đọc lương');
  // tạo hồ sơ: phản hồi cũng theo danh sách trường của vai trò
  const dep = (await db.all('departments'))[0];
  const created = await call('/employees', { method: 'POST', token: T.hr1, body: { code: 'NV970', full_name: 'QA hồ sơ', department_id: dep.id, tax_residency: 'nonresident' } });
  assert.equal(created.status, 200); noTaxKeys(created.data, 'create');
});

test('Nhân viên: xem hồ sơ của mình (không có thuế/bảo hiểm), không xem người khác; phiếu lương chỉ qua PIN', async () => {
  const me = empOf('nv010');
  const own = await call(`/employees/${me.id}`, { token: T.nv010 });
  assert.equal(own.status, 200); assert.ok('base_salary' in own.data); noTaxKeys(own.data, 'self');
  assert.equal((await call(`/employees/${officeEmp.id}`, { token: T.nv010 })).status, 404);
  assert.equal((await call('/employees', { token: T.nv010 })).status, 403);
  assert.equal((await call(`/employees/${me.id}/tax-profile`, { token: T.nv010 })).status, 403);
  assert.equal((await call(`/employees/${me.id}/payroll-history`, { token: T.nv010 })).status, 403, 'phiếu lương cá nhân chỉ qua PIN');
  const me1 = await call('/auth/me', { token: T.nv010 }); noTaxKeys(me1.data, '/auth/me');
  assert.equal((await call('/payroll/my-payslips', { token: T.nv010 })).status === 200, false, 'không có PIN thì không xem phiếu');
  assert.equal((await call('/payroll/pin', { method: 'POST', token: T.nv010, body: { pin: '456786', password: 'Demo@12345678' } })).status, 200);
  assert.equal((await call('/payroll/my-payslips', { token: T.nv010, headers: { 'x-payslip-pin': '000000' } })).status === 200, false, 'sai PIN');
  const slips = await call('/payroll/my-payslips', { token: T.nv010, headers: { 'x-payslip-pin': '456786' } });
  assert.equal(slips.status, 200); assert.ok(slips.data.every(x => x.employee_id === me.id));
  noTaxKeys(slips.data, 'payslips');
});
