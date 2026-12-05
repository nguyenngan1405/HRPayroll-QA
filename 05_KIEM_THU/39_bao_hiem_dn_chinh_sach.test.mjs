// Bảo hiểm doanh nghiệp đóng và phiên bản chính sách:
// 1 đổi phiên bản chính sách bảo hiểm (TNLĐ-BNN 0,5% -> 0,3%) sau khi lập/mở lại bảng lương: phần DOANH NGHIỆP đóng và phiên bản
//   chính sách có hiệu lực phải được so sánh; dòng lệch bị chặn trình/duyệt cho tới khi tính lại, và phiên bản mới phải được xác minh.
// 2 màn hình/API tra cứu chính sách hiển thị giới hạn ngày theo chế độ giờ làm (dùng chung quy tắc với bảng lương), không ghi cứng 4 giờ/ngày.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
test.after(() => h.cleanup());
const { lineDifferences } = await import('../03_BACKEND_API/lib/routes/payroll.mjs');
const { otDayLimitReasons, OT_LIMIT_RULES } = await import('../03_BACKEND_API/lib/payroll.mjs');

const T = {};
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const addDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

test('so sánh dòng: bảo hiểm doanh nghiệp đóng và phiên bản chính sách', () => {
  const line = (tnld, ins = 5) => ({ gross: 1, net: 1, snapshot: { company_insurance: { bhxh: 100, bhyt: 30, bhtn: 10, tnld, total: 140 + tnld }, policy_ids: { config: 1, tax: 2, insurance: ins } } });
  assert.deepEqual(lineDifferences(line(60000), line(60000)), []);
  assert.deepEqual(lineDifferences(line(60000), line(36000)).map(x => [x.field, x.before, x.after]),
    [['company_tnld', 60000, 36000], ['company_insurance', 60140, 36140]], 'TNLĐ-BNN 0,5% -> 0,3% (lương 12 triệu)');
  assert.deepEqual(lineDifferences(line(60000), line(60000, 9)), [{ field: 'policy_insurance', before: 5, after: 9 }], 'đổi phiên bản dù số tiền không đổi');
  const old = line(60000); delete old.snapshot.policy_ids.config;
  assert.deepEqual(lineDifferences(old, line(60000)), [], 'dòng cũ chưa lưu id cấu hình không bị coi là lệch');
});

test('mục 1: phiên bản bảo hiểm mới (TNLĐ-BNN 0,3%) sau khi mở lại -> cần tính lại, cần xác minh, rồi mới trình/duyệt', async () => {
  for (const u of ['hr1', 'acc1', 'ceo1', 'head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) T[u] = await login(u);
  const p = (await call('/attendance/periods', { token: T.hr1 })).data.sort((a, b) => a.start.localeCompare(b.start))[0];
  for (const m of ['head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) assert.equal((await post(`/attendance/periods/${p.id}/confirm`, T[m])).status, 200);
  assert.equal((await post(`/attendance/periods/${p.id}/lock`, T.hr1)).status, 200);
  const created = await post('/payroll/runs', T.acc1, { year: p.year, month: p.month }); assert.equal(created.status, 200);
  const id = created.data.id;
  const pols = (await call('/policies', { token: T.acc1 })).data;
  for (const x of [...pols.tax, ...pols.insurance]) if (!x.is_verified) await post(`/policies/${x.kind}/${x.id}/verify`, T.acc1, { legal_basis: 'TEST FIXTURE', evidence_ref: 'TEST', confirm: true });
  assert.equal((await post(`/payroll/runs/${id}/submit`, T.acc1)).status, 200);
  assert.equal((await post(`/payroll/runs/${id}/decision`, T.ceo1, { approve: false, note: 'Đối soát lại bảo hiểm' })).status, 200);
  assert.equal((await post(`/payroll/runs/${id}/reopen`, T.acc1)).status, 200);
  const items0 = (await db.all('payroll_items')).filter(i => i.run_id === id);
  const sample = items0.find(i => Number(i.snapshot?.company_insurance?.tnld) > 0);
  assert.ok(sample, 'có dòng đóng TNLĐ-BNN');
  const oldIns = (await db.all('policies')).find(x => x.id === sample.snapshot.policy_ids.insurance);
  assert.equal(Number(oldIns.co_tnld), 0.5);
  // Phiên bản mới: TNLĐ-BNN 0,3%, hiệu lực trong kỳ, CHƯA xác minh.
  const { id: _i, version: _v, is_verified: _x, verified_by: _b, verification: _y, verification_history: _h, effective_to: _t, created_at: _c, updated_at: _u, created_by: _cb, ...rest } = oldIns;
  const nv = await post('/policies/insurance', T.acc1, { ...rest, effective_from: addDay(p.start, 1), co_tnld: 0.3, instrument: 'QĐ công ty áp dụng TNLĐ-BNN 0,3% (QA)', source_url: 'https://vbpl.vn/qa-tnld' });
  assert.equal(nv.status, 200, JSON.stringify(nv.data)); assert.equal(nv.data.is_verified, false);
  // Kiểm tra: dòng lệch phần doanh nghiệp đóng và phiên bản chính sách.
  const chk = await call(`/payroll/runs/${id}/check`, { token: T.acc1 });
  const row = chk.data.stale.find(x => x.code === sample.code);
  assert.ok(row, 'dòng có TNLĐ-BNN bị đánh dấu cần tính lại');
  const ch = Object.fromEntries(row.changes.map(c => [c.field, c]));
  const base = Number(sample.snapshot.company_insurance.tnld) / 0.005;
  assert.equal(ch.company_tnld.before, Number(sample.snapshot.company_insurance.tnld)); assert.equal(ch.company_tnld.after, Math.round(base * 0.003));
  assert.deepEqual([ch.policy_insurance.before, ch.policy_insurance.after], [oldIns.id, nv.data.id]);
  assert.ok(chk.data.stale.length >= items0.filter(i => i.snapshot?.policy_ids?.insurance === oldIns.id).length, 'mọi dòng dùng phiên bản cũ');
  const s1 = await post(`/payroll/runs/${id}/submit`, T.acc1); assert.equal(s1.status, 409); assert.match(s1.data.detail, /lệch với dữ liệu hiện tại/);
  // Tính lại: dòng dùng phiên bản mới, khoản doanh nghiệp đóng giảm; phiên bản mới chưa xác minh -> vẫn chặn trình.
  const rc = await post(`/payroll/runs/${id}/recalculate`, T.acc1); assert.equal(rc.status, 200);
  const after = (await db.all('payroll_items')).find(i => i.run_id === id && i.employee_id === sample.employee_id);
  assert.equal(after.snapshot.policy_ids.insurance, nv.data.id); assert.equal(Number(after.snapshot.company_insurance.tnld), Math.round(base * 0.003));
  assert.equal(Number(after.net), Number(sample.net), 'TNLĐ-BNN do doanh nghiệp đóng: thực nhận không đổi');
  const s2 = await post(`/payroll/runs/${id}/submit`, T.acc1); assert.equal(s2.status, 409); assert.match(s2.data.detail, /chưa được xác minh/);
  assert.equal((await post(`/policies/insurance/${nv.data.id}/verify`, T.acc1, { legal_basis: 'QĐ TNLĐ-BNN 0,3% đã đối chiếu', evidence_ref: 'QA-TNLD', confirm: true })).status, 200);
  assert.equal((await post(`/payroll/runs/${id}/submit`, T.acc1)).status, 200);
  // Chính sách đổi SAU khi trình: BGĐ không duyệt được số liệu cũ, kể cả phiên bản chưa xác minh.
  const nv2 = await post('/policies/insurance', T.acc1, { ...rest, effective_from: addDay(p.start, 2), co_tnld: 0.3, co_bhtn: 1, instrument: 'Bản sửa (QA)', source_url: 'https://vbpl.vn/qa-tnld-2' });
  assert.equal(nv2.status, 200, 'bảng đang chờ duyệt (chưa duyệt) không chặn tạo phiên bản');
  const ap = await post(`/payroll/runs/${id}/decision`, T.ceo1, { approve: true }); assert.equal(ap.status, 409); assert.match(ap.data.detail, /đã thay đổi sau khi trình/);
  assert.equal((await db.all('payslips')).filter(s => s.run_id === id).length, 0, 'không phát hành');
  // Bỏ phiên bản thử thứ hai để hoàn tất luồng: từ chối -> mở lại -> tính lại -> xác minh -> trình -> duyệt.
  assert.equal((await post(`/payroll/runs/${id}/decision`, T.ceo1, { approve: false, note: 'Có phiên bản BH mới' })).status, 200);
  assert.equal((await post(`/payroll/runs/${id}/reopen`, T.acc1)).status, 200);
  assert.ok((await post(`/payroll/runs/${id}/recalculate`, T.acc1)).data.recalculated > 0);
  assert.equal((await post(`/policies/insurance/${nv2.data.id}/verify`, T.acc1, { legal_basis: 'Đã đối chiếu', evidence_ref: 'QA-2', confirm: true })).status, 200);
  assert.equal((await post(`/payroll/runs/${id}/submit`, T.acc1)).status, 200);
  // Phòng thủ nhiều lớp: chính sách dùng trong bảng bị bỏ xác minh trực tiếp trong CSDL -> không duyệt được.
  await db.update('policies', nv2.data.id, { is_verified: false });
  const ap2 = await post(`/payroll/runs/${id}/decision`, T.ceo1, { approve: true }); assert.equal(ap2.status, 409); assert.match(ap2.data.detail, /chưa được xác minh/);
  await db.update('policies', nv2.data.id, { is_verified: true });
  const ok = await post(`/payroll/runs/${id}/decision`, T.ceo1, { approve: true }); assert.equal(ok.status, 200); assert.equal(ok.data.status, 'approved');
  assert.equal((await post(`/payroll/runs/${id}/publish`, T.acc1)).status, 200);
  // Bảng đã phát hành dùng phiên bản cũ sau ngày hiệu lực mới: không cho đổi lịch sử.
  assert.equal((await post('/policies/insurance', T.acc1, { ...rest, effective_from: addDay(p.start, 3), instrument: 'x', source_url: 'https://vbpl.vn/x' })).status, 409);
});

test('mục 2: tra cứu chính sách không còn 4 giờ cố định; giới hạn ngày theo chế độ; phân công OT dùng cùng quy tắc', async () => {
  const lr = await call('/policies/legal-reference', { token: T.acc1 });
  assert.equal(lr.status, 200);
  assert.equal(lr.data.limits.ot_day_hours, undefined, 'không còn giới hạn chung 4 giờ/ngày');
  assert.deepEqual([lr.data.limits.ot_month_hours, lr.data.limits.ot_year_hours], [40, 200]);
  assert.deepEqual(lr.data.limits.day_rules.map(r => r.regime), ['daily', 'weekly', 'part_time', 'rest_day', 'pending']);
  assert.deepEqual(lr.data.limits.day_rules, OT_LIMIT_RULES);
  assert.match(lr.data.limits.day_rules[0].rule, /8 giờ làm bình thường.*50%.*tối đa 4 giờ/); assert.match(lr.data.limits.day_rules[0].basis, /Điều 105/);
  assert.match(lr.data.limits.day_rules[1].rule, /12 giờ\/ngày.*10 giờ bình thường còn tối đa 2 giờ/);
  // Không nhận tham số cấu hình 4 giờ/ngày đã bỏ.
  const cfg = await post('/policies/config', T.acc1, { ot_limit_day_hours: 4 }); assert.ok([403, 422].includes(cfg.status));
  // Quy tắc dùng chung.
  assert.deepEqual(otDayLimitReasons({ regime: 'daily', otHours: 4 }), []);
  assert.equal(otDayLimitReasons({ regime: 'weekly', normalHours: 10, otHours: 2 }).length, 0);
  assert.equal(otDayLimitReasons({ regime: 'weekly', normalHours: 10, otHours: 3 }).length, 1);
  assert.deepEqual(otDayLimitReasons({ partTime: true, normalHours: 4, otHours: 3 }), []);
  assert.equal(otDayLimitReasons({ restDay: true, otHours: 12 }).length, 0);
  assert.match(otDayLimitReasons({}).join(), /Chưa xác nhận chế độ/);
  // Phân công OT: cảnh báo theo chế độ của từng người (không còn "vượt 4 giờ/ngày" chung).
  const fm = await login('fm1');
  const emps = (await call('/employees?page=1&q=SX', { token: fm })).data.items;
  const [a, b] = emps;
  await db.update('employees', a.id, { ot_regime: 'daily' }); await db.update('employees', b.id, { ot_regime: 'weekly' });
  let d = addDay(new Date().toISOString().slice(0, 10), 7); while ([0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay())) d = addDay(d, 1);
  const r = await post('/overtime-assignments', fm, { work_date: d, hours: 4, employee_codes: [a.code, b.code], reason: 'Đơn hàng gấp' });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.deepEqual(r.data.warnings, [], '4 giờ: theo ngày đạt, theo tuần 8 + 4 = 12 đạt');
  const d2 = addDay(d, 1 + ([5].includes(new Date(d + 'T00:00:00Z').getUTCDay()) ? 2 : 0));
  const r2 = await post('/overtime-assignments', fm, { work_date: d2, hours: 5, employee_codes: [a.code, b.code], reason: 'Đơn hàng gấp' });
  assert.equal(r2.status, 200);
  assert.equal(r2.data.created,0);
  assert.equal(r2.data.skipped.length, 2, JSON.stringify(r2.data.skipped));
  assert.match(r2.data.skipped.find(w => w.startsWith(a.code)), /Chế độ theo ngày: làm thêm 5 giờ, vượt 50%/);
  assert.match(r2.data.skipped.find(w => w.startsWith(b.code)), /Chế độ theo tuần: giờ bình thường \+ làm thêm 13 giờ/);
  assert.ok(r2.data.skipped.every(w => !/vượt 4 giờ\/ngày/.test(w)));
});
