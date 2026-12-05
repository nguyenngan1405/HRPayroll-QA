// corrections from the customer's legal review of 03/12/2026 (Bảng đối chiếu pháp luật Việt Nam đến 03/12/2026)
// and the project start date 01/07/2026. Expected values are computed by hand from the review text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
test.after(() => h.cleanup());
// imported after the DB hook so periods.mjs uses the mock
const { calculateEmployeePayroll: calc, selectEffectivePolicy } = await import('../03_BACKEND_API/lib/payroll.mjs');
const { insuranceTypes, insuranceMonthStatus } = await import('../03_BACKEND_API/lib/calculations/insurance-month.mjs');
const { payrollPolicies2026 } = await import('../03_BACKEND_API/lib/calculations/policies-2026.mjs');
const { periodBounds, beforeProjectStart, PROJECT_START } = await import('../03_BACKEND_API/lib/auth.mjs');
const { ensurePeriods, requiredHolidayCount, periodKeyOf } = await import('../03_BACKEND_API/lib/periods.mjs');
const { eachDate } = await import('../03_BACKEND_API/lib/calculations/work-calendar.mjs');

const period = { year: 2026, month: 10, start: '2026-09-26', end: '2026-10-25' };
const tax = { brackets: [[10000000, 5], [30000000, 10], [60000000, 20], [100000000, 30], [null, 35]], ot_exemption_2026: true, full_night_exemption: true };
const hourly = (extra = {}) => ({ employee: { id: 1, code: 'NV1', ot_regime: 'daily' }, period, config: { standard_days: 22 }, taxPolicy: tax, insurancePolicy: {},
  contracts: [{ id: 1, employee_id: 1, kind: 'indefinite', start_date: '2020-01-01', status: 'active', pay_unit: 'hour', salary: 100000, normal_hours: 8 }], ...extra });

test('mục 4: miễn TOÀN BỘ tiền làm thêm trong mức luật định (150.000 đ, không phải 50.000 đ); phần trả vượt chịu thuế', () => {
  const ot = day_type => [{ status: 'approved', minutes: 60, day_type, work_date: '2026-10-07', approved_by: 7 }];
  const r = calc(hourly({ overtime: ot('weekday') }));
  assert.equal(r.ot_pay, 150000); assert.equal(r.snapshot.ot_tax_exempt, 150000, 'ví dụ trong bảng đối chiếu');
  const over = calc(hourly({ overtime: ot('weekday'), config: { standard_days: 22, ot_mult_weekday: 2 } }));
  assert.equal(over.ot_pay, 200000); assert.equal(over.snapshot.ot_tax_exempt, 150000, 'trả vượt 50.000 đ tính vào thu nhập chịu thuế');
  assert.equal(calc(hourly({ overtime: ot('holiday') })).snapshot.ot_tax_exempt, 300000);
  assert.equal(calc(hourly({ overtime: [{ ...ot('weekday')[0], tax_exemption_verified: false }] })).snapshot.ot_tax_exempt, 0, 'kế toán loại OT không đủ điều kiện');
  assert.equal(calc(hourly({ overtime: ot('weekday'), taxPolicy: { ...tax, ot_exemption_2026: false } })).snapshot.ot_tax_exempt, 0, 'chính sách không có miễn thuế');
});

test('mục 3: khấu trừ 10% theo ngày thực trả (2 triệu trước 01/07, 5 triệu từ 01/07); yêu cầu khấu trừ; cam kết tạm chưa khấu trừ', () => {
  const before = selectEffectivePolicy(payrollPolicies2026, 'tax', '2026-06-30'), after = selectEffectivePolicy(payrollPolicies2026, 'tax', '2026-07-01');
  assert.equal(before.flat_threshold, 2000000); assert.equal(after.flat_threshold, 5000000);
  const shortC = [{ id: 1, employee_id: 1, kind: 'fixed_term', start_date: '2026-10-01', end_date: '2026-10-31', status: 'active', pay_unit: 'day', salary: 400000, normal_hours: 8 }];
  const att = eachDate('2026-10-01', '2026-10-10').map(d => ({ employee_id: 1, work_date: d, work_day: 1, status: 'present', standard_minutes: 480, regular_minutes: 480 }));
  const run = (taxPolicy, employee = {}) => calc({ employee: { id: 1, code: 'NV1', ...employee }, period, config: { standard_days: 22 }, taxPolicy, insurancePolicy: {}, contracts: shortC, attendance: att });
  const gross = 4000000;
  assert.equal(run({ ...after, brackets: tax.brackets }).gross, gross);
  assert.equal(run({ ...before }).tax, gross * 0.1, '4 triệu >= 2 triệu: khấu trừ');
  assert.equal(run({ ...after }).tax, 0, '4 triệu < 5 triệu: không khấu trừ');
  assert.equal(run({ ...after }, { request_flat_withholding: true }).tax, gross * 0.1, 'cá nhân yêu cầu khấu trừ');
  assert.equal(run({ ...before }, { flat_withholding_commitment: true }).tax, 0, 'cam kết hợp lệ: tạm chưa khấu trừ');
});

test('mục 9: 14 ngày tách theo BHXH / BHYT / BHTN', () => {
  const T = (reasons, employee = {}, firstMonth = false) => insuranceTypes({ employee, nonWorking: Object.values(reasons).reduce((a, b) => a + b, 0), reasons, firstMonth });
  const unpaid = T({ unpaid: 14 });
  assert.deepEqual([unpaid.bhxh.due, unpaid.bhyt.due, unpaid.bhyt.payer, unpaid.bhtn.due, unpaid.bhtn.reason], [false, false, 'none', false, 'unpaid_14_days_employment_law_33_4']);
  const sick = T({ sick: 14 });
  assert.deepEqual([sick.bhxh.due, sick.bhyt.payer, sick.bhtn.due], [false, 'bhxh_fund', false], 'ốm >= 14 ngày: cơ quan BHXH đóng BHYT');
  const mixed = T({ sick: 7, unpaid: 7 });
  assert.equal(mixed.bhyt.payer, 'none', 'chỉ ngày hưởng chế độ ốm đau/thai sản mới tính cho BHYT do quỹ đóng');
  const first = T({ sick: 14 }, {}, true);
  assert.deepEqual([first.bhxh.due, first.bhxh.reason], [true, 'first_month_sick_still_due'], 'tháng đầu làm việc/trở lại, ốm >= 14 ngày vẫn đóng BHXH');
  assert.equal(T({ unpaid: 14 }, {}, true).bhxh.due, false, 'ngoại lệ chỉ cho ốm đau');
  const agreed = T({ unpaid: 20 }, { insurance_continue_agreement: true });
  assert.deepEqual([agreed.bhxh.due, agreed.bhxh.reason, agreed.bhtn.due], [true, 'agreed_continue_last_base', false]);
  // first month detected from hire date / return date inside the calendar month
  const nov = eachDate('2026-11-01', '2026-11-30').filter(d => ![0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay()));
  const att = nov.map((d, i) => i < 15 ? { employee_id: 1, work_date: d, work_day: 0, status: 'leave', leave_kind: 'sick' } : { employee_id: 1, work_date: d, work_day: 1, status: 'present' });
  const back = insuranceMonthStatus({ employee: { id: 1, block: 'office', hired_on: '2020-01-01', returned_to_work_on: '2026-11-02' }, year: 2026, month: 11, attendance: att, lockedThrough: '2026-12-25' });
  assert.equal(back.types.bhxh.due, true); assert.equal(back.types.bhyt.payer, 'bhxh_fund');
  const normal = insuranceMonthStatus({ employee: { id: 1, block: 'office', hired_on: '2020-01-01' }, year: 2026, month: 11, attendance: att, lockedThrough: '2026-12-25' });
  assert.equal(normal.types.bhxh.due, false);
});

test('mục 11 và ngày bắt đầu dự án: 24/11 nghỉ hưởng nguyên lương; kỳ đầu 01/07–25/07/2026', async () => {
  assert.equal(PROJECT_START, '2026-07-01');
  assert.deepEqual(periodBounds(2026, 7), { start: '2026-07-01', end: '2026-07-25' });
  assert.deepEqual(periodBounds(2026, 8), { start: '2026-07-26', end: '2026-08-25' });
  assert.equal(beforeProjectStart(2026, 6), true); assert.equal(beforeProjectStart(2026, 7), false);
  assert.deepEqual(periodKeyOf(PROJECT_START), { year: 2026, month: 7 });
  assert.equal(requiredHolidayCount(2025), 11); assert.equal(requiredHolidayCount(2026), 12);
  await ensurePeriods('2026-11-30');
  const hol = (await h.db.all('holidays')).find(x => x.day === '2026-11-24');
  assert.ok(hol, '24/11/2026 được tạo'); assert.equal(hol.kind, 'national'); assert.match(hol.decision_ref, /28\/2026\/QH16/);
  assert.ok(!(await h.db.all('periods')).some(p => p.start < PROJECT_START), 'không mở kỳ trước 01/07/2026');
});

test('API: hồ sơ nhân viên mới chỉ nhận trường hợp lệ, phép năm 12/14/16; khai báo BHXH/thuế mới cần chứng từ', async () => {
  const hr = await h.login('hr1');
  const dep = (await h.db.all('departments'))[0];
  const mk = body => h.call('/employees', { method: 'POST', token: hr, body: { code: 'NV' + Math.floor(Math.random() * 1e6), full_name: 'Nhân viên QA', department_id: dep.id, ...body } });
  assert.equal((await mk({ annual_leave_base: 13 })).status, 422);
  assert.equal((await mk({ hired_on: '2026-02-30' })).status, 422);
  const ok = await mk({ annual_leave_base: 14, hired_on: PROJECT_START, status: 'resigned', tax_residency: 'nonresident', insurance_excluded: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const e = (await h.db.all('employees')).find(x => x.id === ok.data.id);
  assert.equal(e.status, 'active', 'status cannot be injected'); assert.equal(e.tax_residency, undefined, 'tax data only via /tax-profile'); assert.equal(e.insurance_excluded, undefined);
  // hired 01/07/2026, job group 14 days: 14 / 12 × 6 months = 7 (Điều 66 NĐ 145/2020)
  assert.equal((await h.db.all('leave_balance')).find(b => b.employee_id === e.id).total, 7);
  const put = body => h.call(`/employees/${e.id}/tax-profile`, { method: 'PUT', token: hr, body });
  for (const k of ['insurance_continue_agreement', 'request_flat_withholding', 'flat_withholding_commitment']) {
    assert.equal((await put({ [k]: 'yes' })).status, 422, k);
    assert.equal((await put({ [k]: true })).status, 422, k + ' cần chứng từ');
    assert.equal((await put({ [k]: true, evidence_ref: 'VB-' + k })).status, 200, k);
    assert.equal((await put({ [k]: false })).status, 200, k + ' tắt không cần chứng từ');
  }
  assert.equal((await put({ returned_to_work_on: 'x' })).status, 422);
  assert.equal((await put({ returned_to_work_on: '2026-11-02' })).status, 200);
  const prof = (await h.call(`/employees/${e.id}/tax-profile`, { token: hr })).data;
  assert.equal(prof.returned_to_work_on, '2026-11-02'); assert.equal(prof.insurance_continue_agreement, false);
  assert.equal((await put({ returned_to_work_on: null })).status, 200);
});
