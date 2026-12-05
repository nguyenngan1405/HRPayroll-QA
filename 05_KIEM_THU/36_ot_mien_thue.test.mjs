// tiền OT/làm đêm phải trả, phần miễn thuế, phần chịu thuế và phần chờ rà soát được tách riêng;
// dòng OT vượt giới hạn hoặc thiếu căn cứ không mất tiền, chỉ đưa phần miễn thuế vào diện rà soát của Kế toán.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
test.after(() => h.cleanup());
const { calculateEmployeePayroll: calc } = await import('../03_BACKEND_API/lib/payroll.mjs');

const period = { year: 2026, month: 10, start: '2026-09-26', end: '2026-10-25' };
const tax = { brackets: [[10000000, 5], [30000000, 10], [60000000, 20], [100000000, 30], [null, 35]], ot_exemption_2026: true, full_night_exemption: true, personal_deduction: 0 };
const contracts = [{ id: 1, employee_id: 1, kind: 'indefinite', start_date: '2020-01-01', status: 'active', pay_unit: 'hour', salary: 100000, normal_hours: 8, insurance_salary: 0 }]; // BH không thuộc phạm vi ca kiểm thử thuế OT này
const day = d => ({ employee_id: 1, work_date: d, work_day: 1, status: 'present', regular_minutes: 480, standard_minutes: 480 });
const run = (overtime, extra = {}) => calc({ employee: { id: 1, code: 'NV1', ot_regime: 'daily' }, period, config: { standard_days: 22 }, taxPolicy: tax, insurancePolicy: {}, contracts, attendance: [day('2026-10-07')], overtime, ...extra });
const ot = (o = {}) => ({ id: 1, employee_id: 1, status: 'approved', approved_by: 5, work_date: '2026-10-07', day_type: 'weekday', minutes: 60, ...o });

test('ca đã phát hiện: 6 giờ OT sau ca 8 giờ, 900.000 đ — vẫn trả đủ, phần miễn thuế chờ rà soát', () => {
  const r = run([ot({ minutes: 360 })]);
  assert.equal(r.ot_pay, 900000, 'tiền OT phải trả giữ nguyên');
  const t = r.snapshot.tax_exemption.ot;
  assert.deepEqual([t.pay, t.exempt, t.pending_review, t.taxable], [900000, 600000, 0, 300000]);
  const line = t.lines[0];
  assert.equal(line.status, 'exempt'); assert.equal(line.hours, 6); assert.equal(line.statutory_amount, 600000);
  // chế độ theo ngày -> OT tối đa 50% giờ làm bình thường (8 giờ -> 4 giờ); không còn mức cố định 4 giờ chung.
  assert.ok(line.reasons.some(x => x.includes('vượt 50% giờ làm bình thường (4 giờ)')), line.reasons.join());
  const weekly = run([ot({ minutes: 360 })], { employee: { id: 1, code: 'NV1', ot_regime: 'weekly' } }).snapshot.tax_exemption.ot.lines[0];
  assert.equal(weekly.status, 'exempt'); assert.ok(weekly.reasons.some(x => x.includes('14 giờ, vượt 12 giờ/ngày')), weekly.reasons.join());
  assert.ok(r.snapshot.warnings.some(w => w.includes('vượt 50%')));
  // quyết định cũ không lưu danh sách cảnh báo đã xét -> không chứng minh đã xử lý cảnh báo hiện tại -> chờ rà soát.
  const legacy = run([ot({ minutes: 360, approved_by: null, tax_exemption_review: { decision: 'exempt', basis: 'QĐ làm thêm khẩn cấp số 12' } })]);
  assert.equal(legacy.ot_pay, 900000); assert.deepEqual([legacy.snapshot.tax_exemption.ot.exempt, legacy.snapshot.tax_exemption.ot.pending_review], [0, 600000]);
  assert.equal(legacy.snapshot.tax_exemption.ot.lines[0].status, 'pending_review'); assert.equal(legacy.snapshot.tax_exemption.ot.lines[0].review.stale, true);
  const exempt = run([ot({ minutes: 360, tax_exemption_review: { decision: 'exempt', basis: 'QĐ làm thêm khẩn cấp số 12', reasons: line.reasons } })]);
  assert.equal(exempt.ot_pay, 900000); assert.equal(exempt.snapshot.tax_exemption.ot.exempt, 600000); assert.equal(exempt.snapshot.tax_exemption.ot.pending_review, 0);
  assert.equal(exempt.tax, r.tax, 'quyết định không miễn vượt trần');
  const taxable = run([ot({ minutes: 360, tax_exemption_review: { decision: 'taxable', basis: 'Không có văn bản' } })]);
  assert.deepEqual([taxable.ot_pay, taxable.snapshot.tax_exemption.ot.exempt, taxable.snapshot.tax_exemption.ot.taxable, taxable.tax], [900000, 0, 900000, legacy.tax]);
});

test('ngày thường, nghỉ hằng tuần, ngày lễ, OT ban đêm, trả cao hơn mức luật định, vượt giới hạn tháng/năm, thiếu căn cứ', () => {
  const one = (o, extra) => run([ot(o)], extra).snapshot.tax_exemption.ot;
  assert.deepEqual([one({}).exempt, one({ day_type: 'weekly_off', work_date: '2026-10-11' }).exempt, one({ day_type: 'holiday', work_date: '2026-09-02' }).exempt], [150000, 200000, 300000]);
  // OT ban đêm 1 giờ ngày thường (không làm thêm ban ngày trước đó): 150% + 30% + 20% x 100% = 200%
  const night = run([ot({ night_minutes: 60 })]);
  assert.equal(night.ot_pay, 200000); assert.equal(night.snapshot.tax_exemption.ot.exempt, 200000);
  // trả 200% cho OT ngày thường: miễn 150.000 (mức luật định), 50.000 chịu thuế
  const over = run([ot()], { config: { standard_days: 22, ot_mult_weekday: 2 } }).snapshot.tax_exemption.ot;
  assert.deepEqual([over.pay, over.exempt, over.taxable, over.lines[0].above_statutory], [200000, 150000, 50000, 50000]);
  // vượt 40 giờ/tháng: dòng làm lũy kế vượt mới chờ rà soát
  const many = Array.from({ length: 11 }, (_, i) => ot({ id: 100 + i, work_date: `2026-10-${String(1 + i).padStart(2, '0')}`, minutes: 240 }));
  const m = run(many).snapshot.tax_exemption.ot;
  assert.equal(m.lines.at(-1).status, 'taxable'); assert.match(m.lines.at(-1).reasons.join(), /tháng 10\/2026 là 44 giờ/);
  assert.equal(m.pay, 11 * 4 * 150000, 'tiền phải trả đủ 44 giờ');
  const y = run([ot({ minutes: 120 })], { otYearToDateHours: 199 }).snapshot.tax_exemption.ot;
  assert.equal(y.lines[0].status, 'exempt'); assert.match(y.lines[0].reasons.join(), /năm 2026 là 201 giờ/);
  const noBasis = run([ot({ approved_by: undefined })]).snapshot.tax_exemption.ot;
  assert.equal(noBasis.lines[0].status, 'pending_review'); assert.match(noBasis.lines[0].reasons.join(), /căn cứ phê duyệt/);
  assert.equal(run([ot({ approved_by: undefined, approval_ref: 'BB-01' })]).snapshot.tax_exemption.ot.lines[0].status, 'exempt', 'số văn bản phê duyệt là căn cứ');
  // làm đêm trong ca (không phải OT): tách phụ cấp đêm, phần miễn và phần chịu thuế
  const nightShift = calc({ employee: { id: 1, code: 'NV1', ot_regime: 'daily' }, period, config: { standard_days: 22, night_allowance_rate: 40 }, taxPolicy: tax, insurancePolicy: {}, contracts,
    attendance: [{ ...day('2026-10-07'), check_in: '22:00', check_out: '06:00', night_minutes: 480 }] }).snapshot.tax_exemption.night;
  assert.deepEqual([nightShift.allowance_pay, nightShift.taxable], [320000, 80000], 'phụ cấp đêm 40%: 30% luật định miễn, 10% vượt chịu thuế');
});

test('API: Kế toán xem dòng cần rà, quyết định có căn cứ, dòng lương tính lại; chưa rà xong thì không trình duyệt', async () => {
  const T = {}; for (const u of ['hr1', 'acc1', 'ceo1', 'head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) T[u] = await login(u);
  const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
  const periods = (await call('/attendance/periods', { token: T.hr1 })).data.sort((a, b) => a.start.localeCompare(b.start));
  const p = periods[0];
  const nv = (await db.all('employees')).find(e => e.code === 'NV010');
  let d = p.start; while ([0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay())) d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
  await db.insert('attendance', { employee_id: nv.id, work_date: d, shift: 'HC', check_in: '08:00', check_out: '23:30', work_day: 1, regular_minutes: 480, standard_minutes: 480, status: 'present', locked: false });
  const otRow = await db.insert('overtime', { employee_id: nv.id, work_date: d, minutes: 360, night_minutes: 0, day_type: 'weekday', status: 'approved', approved_by: null });
  for (const m of ['head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) assert.equal((await post(`/attendance/periods/${p.id}/confirm`, T[m])).status, 200);
  assert.equal((await post(`/attendance/periods/${p.id}/lock`, T.hr1)).status, 200);
  const created = await post('/payroll/runs', T.acc1, { year: p.year, month: p.month }); assert.equal(created.status, 200);
  const runId = created.data.id;
  assert.equal(created.data.ot_review_pending, 1);
  const list = await call(`/payroll/runs/${runId}/ot-review?status=pending_review`, { token: T.acc1 });
  assert.equal(list.status, 200); assert.equal(list.data.length, 1);
  const l = list.data[0];
  assert.deepEqual([l.code, l.work_date, l.hours, l.status], ['NV010', d, 6, 'pending_review']); assert.ok(l.reasons.some(x => x.includes('50% giờ làm bình thường')) && l.pay > 0, l.reasons.join());
  const before = (await db.all('payroll_items')).find(i => i.run_id === runId && i.code === 'NV010');
  const pols = (await call('/policies', { token: T.acc1 })).data;
  for (const x of [...pols.tax, ...pols.insurance]) if (!x.is_verified) await post(`/policies/${x.kind}/${x.id}/verify`, T.acc1, { legal_basis: 'TEST FIXTURE', evidence_ref: 'TEST', confirm: true });
  const blocked = await post(`/payroll/runs/${runId}/submit`, T.acc1); assert.equal(blocked.status, 409); assert.match(blocked.data.detail, /chờ rà soát miễn thuế/);
  const url = `/payroll/runs/${runId}/ot-review`;
  assert.equal((await post(url, T.hr1, { overtime_id: otRow.id, decision: 'exempt', basis: 'abcdef' })).status, 403);
  assert.equal((await post(url, T.acc1, { overtime_id: otRow.id, decision: 'maybe', basis: 'abcdef' })).status, 422);
  assert.equal((await post(url, T.acc1, { overtime_id: otRow.id, decision: 'exempt', basis: '' })).status, 422, 'cần căn cứ');
  assert.equal((await post(url, T.acc1, { overtime_id: 999999, decision: 'exempt', basis: 'abcdef' })).status, 404);
  const dec = await post(url, T.acc1, { overtime_id: otRow.id, decision: 'exempt', basis: 'QĐ 05/QĐ-SX làm thêm khẩn cấp, NLĐ đồng ý' });
  assert.equal(dec.status, 200, JSON.stringify(dec.data));
  assert.equal(dec.data.ot_pay, before.ot_pay, 'tiền OT phải trả không đổi');
  assert.equal(dec.data.tax_exemption.ot.pending_review, 0); assert.equal(dec.data.tax_exemption.ot.exempt, before.snapshot.tax_exemption.ot.pending_review);
  assert.ok(dec.data.tax <= before.tax);
  const run = (await db.all('payroll_runs')).find(r => r.id === runId);
  assert.equal(run.ot_reviews[String(otRow.id)].decision, 'exempt'); assert.match(run.ot_reviews[String(otRow.id)].basis, /QĐ 05/);
  const after = await call(`/payroll/runs/${runId}/ot-review`, { token: T.ceo1 });
  assert.equal(after.data.find(x => x.overtime_id === otRow.id).status, 'exempt'); assert.ok(after.data.find(x => x.overtime_id === otRow.id).review.basis);
  assert.ok((await db.all('audit')).some(a => a.action === 'payroll.ot_review'));
  assert.equal((await post(`/payroll/runs/${runId}/submit`, T.acc1)).status, 200, 'đã rà xong thì trình duyệt được');
  assert.equal((await post(url, T.acc1, { overtime_id: otRow.id, decision: 'taxable', basis: 'đổi ý sau khi trình' })).status, 409, 'chỉ rà trên bảng nháp');
});
