// Giới hạn làm thêm và rà soát miễn thuế:
// 01 lũy kế OT theo THÁNG DƯƠNG LỊCH của ngày làm thêm (gồm giờ trước ngày 26 cùng tháng), kỳ công vẫn 26–25;
// 02 lũy kế theo NĂM DƯƠNG LỊCH của ngày làm thêm (kỳ có cả ngày tháng 12 và tháng 1);
// 03 giới hạn ngày theo chế độ giờ làm (Điều 105, 107 BLLĐ 2019, Điều 60 NĐ 145/2020), không dùng mức cố định 4 giờ/ngày;
// 04 dòng có cảnh báo chuyển "Chờ rà soát" kể cả khi đã đánh dấu xác minh; quyết định lưu người, thời điểm, căn cứ;
// 05 mở lại bảng lương bị từ chối (xem thêm 27_quy_trinh_bang_luong); 06 rà soát dòng làm đêm; 07 nhãn kỳ công / ngày dữ liệu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
test.after(() => h.cleanup());
const { calculateEmployeePayroll: calc, OT_LIMITS } = await import('../03_BACKEND_API/lib/payroll.mjs');
const { calculatePeriodPayroll } = await import('../03_BACKEND_API/lib/calculations/period-payroll.mjs');
const { periodBounds, today } = await import('../03_BACKEND_API/lib/auth.mjs');
const { periodKeyOf } = await import('../03_BACKEND_API/lib/periods.mjs');

const tax = { brackets: [[null, 5]], ot_exemption_2026: true, full_night_exemption: true, personal_deduction: 0 };
const hourlyC = (extra = {}) => ({ id: 1, employee_id: 1, kind: 'indefinite', start_date: '2020-01-01', status: 'active', pay_unit: 'hour', salary: 100000, normal_hours: 8, ...extra });
const day = (d, min = 480) => ({ employee_id: 1, work_date: d, work_day: 1, status: 'present', regular_minutes: min, standard_minutes: min, check_in: '08:00', check_out: '17:00' });
const ot = (o = {}) => ({ id: 1, employee_id: 1, status: 'approved', approved_by: 5, day_type: 'weekday', minutes: 60, ...o });
const P = (y, m) => ({ year: y, month: m, ...periodBounds(y, m) });
const run = ({ employee = {}, period = P(2026, 10), attendance = [], overtime = [], contracts = [hourlyC()], ...extra }) =>
  calc({ employee: { id: 1, code: 'NV1', ot_regime: 'daily', ...employee }, period, config: { standard_days: 22 }, taxPolicy: tax, insurancePolicy: {}, contracts, attendance, overtime, ...extra });
const lines = r => r.snapshot.tax_exemption.ot.lines;

test('01: lũy kế tháng theo tháng dương lịch của ngày OT, gồm giờ trước ngày 26 cùng tháng', () => {
  const per = P(2026, 8); // 26/07/2026 – 25/08/2026
  assert.deepEqual([per.start, per.end], ['2026-07-26', '2026-08-25']);
  // 38 giờ OT đã duyệt từ 01/07 đến 25/07 (kỳ 07/2026) + 3 giờ ngày 27/07 (kỳ 08/2026) = 41 giờ trong tháng 07 -> vượt 40.
  const history = Array.from({ length: 19 }, (_, i) => ot({ id: 500 + i, work_date: `2026-07-${String(1 + i).padStart(2, '0')}`, minutes: 120 }));
  const overtime = [ot({ id: 1, work_date: '2026-07-27', minutes: 180 }), ot({ id: 2, work_date: '2026-08-03', minutes: 240 })];
  const attendance = [day('2026-07-27'), day('2026-08-03')];
  const r = run({ period: per, attendance, overtime, otHistory: history });
  const [jul, aug] = lines(r);
  assert.equal(jul.status, 'exempt'); assert.match(jul.reasons.join(), /tháng 07\/2026 là 41 giờ, vượt 40 giờ/);
  assert.equal(aug.status, 'exempt', 'tháng 08 chỉ có 4 giờ'); assert.deepEqual(aug.reasons, []);
  assert.ok(r.snapshot.warnings.some(w => w.includes('tháng 07/2026 là 41 giờ')));
  assert.equal(r.ot_pay, (3 + 4) * 150000, 'tiền OT vẫn trả đủ');
  // Không có lịch sử trước kỳ: cùng dữ liệu không bị cảnh báo -> chứng minh phải cộng giờ trước ngày 26.
  assert.equal(lines(run({ period: per, attendance, overtime, otHistory: [] }))[0].status, 'exempt');
  // Lịch sử của nhân viên khác, OT chưa duyệt, OT trùng id hoặc OT trong kỳ không được cộng vào phần "trước kỳ".
  const noise = [ot({ id: 900, employee_id: 2, work_date: '2026-07-02', minutes: 6000 }), ot({ id: 901, status: 'pending', work_date: '2026-07-02', minutes: 6000 }),
    ot({ id: 500, work_date: '2026-07-01', minutes: 120 }), ot({ id: 902, work_date: '2026-07-28', minutes: 6000 })];
  assert.equal(lines(run({ period: per, attendance, overtime, otHistory: [...history, ...noise] }))[0].reasons.join(), jul.reasons.join());
});

test('02: lũy kế năm theo năm dương lịch của ngày OT — kỳ 01/2027 gồm 26–31/12/2026', () => {
  const per = P(2027, 1);
  assert.deepEqual([per.start, per.end], ['2026-12-26', '2027-01-25']);
  // 200 giờ năm 2026 (trước kỳ), rải đều 40 giờ/tháng từ 01 đến 05 để không vượt giới hạn tháng.
  const history = Array.from({ length: 5 }, (_, i) => ot({ id: 700 + i, work_date: `2026-0${i + 1}-10`, minutes: 2400 }));
  const overtime = [ot({ id: 1, work_date: '2026-12-28', minutes: 240 }), ot({ id: 2, work_date: '2027-01-05', minutes: 240 })];
  const r = run({ period: per, attendance: [day('2026-12-28'), day('2027-01-05')], overtime, otHistory: history });
  const [dec, jan] = lines(r);
  assert.equal(dec.status, 'taxable'); assert.match(dec.reasons.join(), /năm 2026 là 204 giờ, vượt 200 giờ/);
  assert.equal(jan.status, 'exempt', 'năm 2027 bắt đầu lũy kế mới');
  assert.ok(r.snapshot.warnings.some(w => w.includes('lũy kế năm 2026')));
  // Qua tầng tính bảng lương theo kỳ: lịch sử phải lấy từ 01/01 của NĂM NGÀY BẮT ĐẦU KỲ (2026), không phải năm của kỳ (2027).
  const employee = { id: 1, code: 'NV1', block: 'office', status: 'active', hired_on: '2020-01-01', base_salary: 0, ot_regime: 'daily' };
  const policies = [{ kind: 'config', effective_from: '2026-01-01', standard_days_mode: 'calendar' }, { kind: 'tax', effective_from: '2026-01-01', ...tax }, { kind: 'insurance', effective_from: '2026-01-01', emp_bhxh: 0, emp_bhyt: 0, emp_bhtn: 0 }];
  const [row] = calculatePeriodPayroll({ employees: [employee], attendance: [day('2026-12-28'), day('2027-01-05')], overtime: [...history, ...overtime], adjustments: [], contracts: [hourlyC()], policies, period: per });
  const pl = row.snapshot.tax_exemption.ot.lines;
  assert.equal(pl.find(l => l.work_date === '2026-12-28').status, 'taxable'); assert.equal(pl.find(l => l.work_date === '2027-01-05').status, 'exempt');
});

test('03: giới hạn ngày theo chế độ giờ làm (Điều 105, 107 BLLĐ; Điều 60 NĐ 145/2020), part-time, ngày nghỉ hằng tuần, lễ/Tết; không dùng mức cố định 4 giờ', () => {
  assert.equal(OT_LIMITS.day_hours, undefined, 'không còn mức cố định 4 giờ/ngày');
  const d = '2026-10-07';
  const one = (minutes, opt = {}) => lines(run({ attendance: [day(d, opt.normal ?? 480)], overtime: [ot({ work_date: d, minutes, ...(opt.o ?? {}) })], ...opt }))[0];
  // Theo ngày: OT ≤ 50% giờ làm bình thường của ngày.
  assert.equal(one(240).status, 'exempt', '8 giờ bình thường -> 4 giờ OT hợp lệ');
  assert.match(one(270).reasons.join(), /Chế độ theo ngày: làm thêm 4.5 giờ, vượt 50% giờ làm bình thường \(4 giờ\)/);
  assert.match(one(200, { normal: 360 }).reasons.join(), /vượt 50% giờ làm bình thường \(3 giờ\)/, 'ngày 6 giờ -> tối đa 3 giờ');
  // chế độ theo ngày tối đa 8 giờ bình thường -> OT tối đa 4 giờ; ngày khai 10 giờ bình thường bị cảnh báo.
  const ten = one(300, { normal: 600 });
  assert.equal(ten.status, 'pending_review');
  assert.match(ten.reasons.join(), /giờ làm bình thường 10 giờ, vượt 8 giờ\/ngày/); assert.match(ten.reasons.join(), /làm thêm 5 giờ, vượt 50% giờ làm bình thường \(4 giờ\)/);
  assert.deepEqual(one(240, { normal: 600 }).reasons, ['Chế độ theo ngày: giờ làm bình thường 10 giờ, vượt 8 giờ/ngày'], 'OT 4 giờ trong giới hạn, chỉ cảnh báo giờ bình thường');
  // Theo tuần: ngày 10 giờ bình thường còn tối đa 2 giờ OT (tổng 12 giờ).
  const w10 = (minutes) => one(minutes, { normal: 600, employee: { ot_regime: 'weekly' } });
  assert.equal(w10(120).status, 'exempt'); assert.deepEqual(w10(120).reasons, []);
  assert.match(w10(180).reasons.join(), /giờ bình thường \+ làm thêm 13 giờ, vượt 12 giờ\/ngày/);
  // Theo tuần: giờ bình thường + OT ≤ 12 giờ/ngày.
  const weekly = { employee: { ot_regime: 'weekly' } };
  assert.equal(one(240, weekly).status, 'exempt'); assert.match(one(270, weekly).reasons.join(), /Chế độ theo tuần: giờ bình thường \+ làm thêm 12.5 giờ, vượt 12 giờ\/ngày/);
  // Part-time: trần tổng 12 giờ/ngày (4 giờ bình thường + 3 giờ OT KHÔNG vượt), không phụ thuộc chế độ theo ngày/tuần.
  const pt = { contracts: [hourlyC({ work_type: 'part_time', normal_hours: 4, daily_schedule_hours: 4 })], employee: { ot_regime: null } };
  const pt43 = one(180, { ...pt, normal: 240 });
  assert.equal(pt43.status, 'exempt', pt43.reasons.join()); assert.deepEqual(pt43.reasons, []);
  assert.match(one(540, { ...pt, normal: 240 }).reasons.join(), /Không trọn thời gian: tổng giờ làm trong ngày 13 giờ, vượt 12 giờ/);
  // Ngày nghỉ hằng tuần, ngày lễ/Tết: tối đa 12 giờ OT/ngày.
  const rest = (type, minutes) => lines(run({ overtime: [ot({ work_date: '2026-10-11', day_type: type, minutes })] }))[0];
  assert.equal(rest('weekly_off', 720).status, 'exempt'); assert.match(rest('weekly_off', 750).reasons.join(), /ngày nghỉ hằng tuần\/lễ, Tết, vượt 12 giờ/);
  assert.equal(rest('holiday', 720).status, 'exempt'); assert.match(rest('holiday', 780).reasons.join(), /13 giờ vào ngày nghỉ/);
  // Hồ sơ cũ chưa rõ chế độ: chờ HR xác nhận (dòng OT ngày thường chờ rà soát); ngày nghỉ/lễ và part-time không phụ thuộc chế độ.
  const unknown = one(60, { employee: { ot_regime: undefined } });
  assert.equal(unknown.status, 'pending_review'); assert.match(unknown.reasons.join(), /Chưa xác nhận chế độ giờ làm/);
  assert.equal(lines(run({ employee: { ot_regime: null }, overtime: [ot({ work_date: '2026-10-11', day_type: 'weekly_off', minutes: 120 })] }))[0].status, 'exempt');
  // Tiền OT luôn trả đủ dù vượt giới hạn.
  assert.equal(run({ attendance: [day(d)], overtime: [ot({ work_date: d, minutes: 360 })] }).ot_pay, 900000);
});

test('04: cảnh báo mới -> "Chờ rà soát" kể cả khi đã đánh dấu xác minh; quyết định bao trùm đúng cảnh báo', () => {
  const d = '2026-10-07';
  const base = { attendance: [day(d)] };
  const verified = lines(run({ ...base, overtime: [ot({ work_date: d, minutes: 360, tax_exemption_verified: true })] }))[0];
  assert.equal(verified.status, 'exempt', 'chỉ miễn phần trong trần dù đã xác minh'); assert.equal(verified.pay, 900000);
  // verified=true chỉ thay căn cứ phê duyệt (không có người duyệt/số văn bản).
  assert.equal(lines(run({ ...base, overtime: [ot({ work_date: d, approved_by: null, tax_exemption_verified: true })] }))[0].status, 'exempt');
  // Kế toán quyết định cho đúng các cảnh báo đang có -> miễn thuế.
  const review = { decision: 'exempt', basis: 'QĐ 12 làm thêm khẩn cấp', decided_by: 7, decided_at: '2026-12-01T08:00:00.000Z', reasons: verified.reasons };
  const ok = lines(run({ ...base, overtime: [ot({ work_date: d, minutes: 360, tax_exemption_verified: true, tax_exemption_review: review })] }))[0];
  assert.equal(ok.status, 'exempt'); assert.equal(ok.review.decided_by, 7); assert.equal(ok.review.basis, 'QĐ 12 làm thêm khẩn cấp');
  // Phát sinh cảnh báo MỚI sau khi quyết định (lũy kế năm vượt) -> quay lại chờ rà soát, quyết định cũ được đánh dấu stale.
  const stale = lines(run({ ...base, otYearToDateHours: 199, overtime: [ot({ work_date: d, minutes: 360, tax_exemption_verified: true, tax_exemption_review: review })] }))[0];
  assert.equal(stale.status, 'exempt'); assert.equal(stale.eligible_hours, 1); assert.equal(stale.statutory_amount, 150000);
  // Quyết định chịu thuế giữ nguyên (thận trọng); verified=false luôn chịu thuế.
  assert.equal(lines(run({ ...base, overtime: [ot({ work_date: d, minutes: 360, tax_exemption_review: { ...review, decision: 'taxable' } })] }))[0].status, 'taxable');
  assert.equal(lines(run({ ...base, overtime: [ot({ work_date: d, tax_exemption_verified: false })] }))[0].status, 'taxable');
});

test('06: dòng làm đêm thông thường — thiếu giờ vào/ra hoặc nhập tay thì chờ Kế toán xác nhận', () => {
  const d = '2026-10-07';
  const night = (a, extra = {}) => run({ attendance: [{ ...day(d), check_in: '22:00', check_out: '06:00', night_minutes: 480, ...a }], ...extra }).snapshot.tax_exemption.night;
  const ok = night({});
  assert.deepEqual([ok.lines.length, ok.lines[0].status, ok.pending_review], [1, 'exempt', 0]);
  const noPunch = night({ check_in: null, check_out: null });
  assert.equal(noPunch.lines[0].status, 'pending_review'); assert.match(noPunch.lines[0].reasons.join(), /Thiếu giờ vào\/ra/);
  assert.equal(noPunch.exempt, 0); assert.equal(noPunch.pending_review, ok.exempt, 'phần miễn thuế chuyển sang chờ rà soát');
  assert.equal(noPunch.allowance_pay, ok.allowance_pay, 'phụ cấp đêm vẫn trả đủ');
  assert.match(night({ source: 'manual' }).lines[0].reasons.join(), /nhập\/điều chỉnh thủ công/);
  const rv = night({ check_in: null, tax_exemption_review: { decision: 'exempt', basis: 'Biên bản trực đêm', reasons: ['Thiếu giờ vào/ra thực tế để xác định giờ làm đêm'] } });
  assert.equal(rv.lines[0].status, 'exempt'); assert.equal(rv.exempt, ok.exempt);
  assert.equal(night({ tax_exemption_verified: false }).lines[0].status, 'taxable');
  assert.deepEqual(night({}, { taxPolicy: { brackets: [[null, 5]] } }).lines, [], 'chưa áp dụng miễn thuế: không có dòng rà soát');
});

const T = {};
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
test('06 API: rà soát dòng làm đêm trên bảng nháp; lưu người, thời điểm, căn cứ; chặn trình duyệt khi còn chờ', async () => {
  for (const u of ['hr1', 'acc1', 'ceo1', 'head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) T[u] = await login(u);
  const periods = (await call('/attendance/periods', { token: T.hr1 })).data.sort((a, b) => a.start.localeCompare(b.start));
  const p = periods[0];
  const nv = (await db.all('employees')).find(e => e.code === 'NV011');
  let d = p.start; while ([0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay())) d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
  const att = await db.insert('attendance', { employee_id: nv.id, work_date: d, shift: 'CA3', check_in: null, check_out: null, night_minutes: 480, work_day: 1, regular_minutes: 480, standard_minutes: 480, status: 'present', locked: false, source: 'manual', note: 'Nhập tay ca đêm' });
  for (const m of ['head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) assert.equal((await post(`/attendance/periods/${p.id}/confirm`, T[m])).status, 200);
  assert.equal((await post(`/attendance/periods/${p.id}/lock`, T.hr1)).status, 200);
  const created = await post('/payroll/runs', T.acc1, { year: p.year, month: p.month }); assert.equal(created.status, 200, JSON.stringify(created.data));
  const runId = created.data.id;
  assert.ok(created.data.ot_review_pending >= 1); assert.equal(created.data.night_review_pending, 1);
  const list = await call(`/payroll/runs/${runId}/ot-review?kind=night&status=pending_review`, { token: T.acc1 });
  assert.equal(list.status, 200); assert.equal(list.data.length, 1);
  const l = list.data[0];
  assert.deepEqual([l.kind, l.code, l.work_date, l.attendance_id], ['night', 'NV011', d, att.id]);
  assert.ok(l.reasons.length === 2 && l.allowance_pay > 0 && l.exempt_amount > 0, JSON.stringify(l));
  const pols = (await call('/policies', { token: T.acc1 })).data;
  for (const x of [...pols.tax, ...pols.insurance]) if (!x.is_verified) await post(`/policies/${x.kind}/${x.id}/verify`, T.acc1, { legal_basis: 'TEST FIXTURE', evidence_ref: 'TEST', confirm: true });
  const blocked = await post(`/payroll/runs/${runId}/submit`, T.acc1); assert.equal(blocked.status, 409); assert.match(blocked.data.detail, /OT\/làm đêm chờ rà soát/);
  const url = `/payroll/runs/${runId}/ot-review`;
  assert.equal((await post(url, T.acc1, { kind: 'night', decision: 'exempt', basis: 'abcdef' })).status, 422, 'thiếu attendance_id');
  assert.equal((await post(url, T.acc1, { kind: 'night', attendance_id: 999999, decision: 'exempt', basis: 'abcdef' })).status, 404);
  assert.equal((await post(url, T.hr1, { kind: 'night', attendance_id: att.id, decision: 'exempt', basis: 'abcdef' })).status, 403);
  const before = (await db.all('payroll_items')).find(i => i.run_id === runId && i.code === 'NV011');
  const dec = await post(url, T.acc1, { kind: 'night', attendance_id: att.id, decision: 'exempt', basis: 'Biên bản trực đêm BB-11, camera cổng' });
  assert.equal(dec.status, 200, JSON.stringify(dec.data));
  assert.equal(dec.data.tax_exemption.night.pending_review, 0); assert.equal(dec.data.tax_exemption.night.lines[0].status, 'exempt');
  assert.equal(dec.data.net >= before.net, true, 'thuế không tăng; tiền đêm trả đủ');
  assert.equal(dec.data.tax_exemption.night.allowance_pay, before.snapshot.tax_exemption.night.allowance_pay);
  const saved = (await db.all('payroll_runs')).find(r => r.id === runId);
  const rv = saved.night_reviews[String(att.id)];
  assert.equal(rv.decision, 'exempt'); assert.ok(rv.decided_by && rv.decided_at && /BB-11/.test(rv.basis)); assert.equal(rv.reasons.length, 2);
  assert.ok(saved.edit_history.some(h => h.action === 'night_review' && h.line_id === String(att.id)));
  assert.ok((await db.all('audit')).some(a => a.action === 'payroll.night_review'));
  const pend = (await call(`/payroll/runs/${runId}/ot-review?status=pending_review`, { token: T.acc1 })).data;
  for (const x of pend) assert.equal((await post(url, T.acc1, { kind: x.kind, overtime_id: x.overtime_id, attendance_id: x.attendance_id, decision: 'taxable', basis: 'Không đủ căn cứ' })).status, 200);
  assert.equal((await post(`/payroll/runs/${runId}/submit`, T.acc1)).status, 200, 'đã rà xong thì trình duyệt được');
  // Bị từ chối -> không rà soát được cho tới khi mở lại.
  assert.equal((await post(`/payroll/runs/${runId}/decision`, T.ceo1, { approve: false, note: 'Kiểm tra lại ca đêm' })).status, 200);
  assert.match((await post(url, T.acc1, { kind: 'night', attendance_id: att.id, decision: 'taxable', basis: 'abcdef' })).data.detail, /mở lại/);
  assert.match((await post(`/payroll/runs/${runId}/submit`, T.acc1)).data.detail, /mở lại để đối soát/, 'không trình lại trực tiếp');
  assert.equal((await post(`/payroll/runs/${runId}/reopen`, T.acc1)).status, 200);
  assert.equal((await post(url, T.acc1, { kind: 'night', attendance_id: att.id, decision: 'taxable', basis: 'Sau đối soát: không đủ căn cứ' })).status, 200);
  // Kiểm tra lại trước khi trình: một nhân viên có dữ liệu trong kỳ nhưng mất dòng lương -> chặn, bổ sung xong mới trình được.
  const victim = (await db.all('payroll_items')).find(i => i.run_id === runId && i.code !== 'NV011' && i.work_days > 0);
  await db.remove('payroll_items', victim.id);
  const miss = await post(`/payroll/runs/${runId}/submit`, T.acc1); assert.equal(miss.status, 409); assert.match(miss.data.detail, /chưa có dòng lương/);
  const added = await post(`/payroll/runs/${runId}/add-missing`, T.acc1); assert.equal(added.status, 200); assert.deepEqual(added.data.employees, [victim.code]);
  const hist = (await db.all('payroll_runs')).find(r => r.id === runId).edit_history.map(x => x.action);
  assert.deepEqual(hist.slice(-3), ['reopen', 'night_review', 'add_missing']);
  // Bảng đã có bảng chính khác hoạt động cùng kỳ thì không mở lại được.
  assert.equal((await post(`/payroll/runs/${runId}/submit`, T.acc1)).status, 200);
  assert.equal((await post(`/payroll/runs/${runId}/decision`, T.ceo1, { approve: false, note: 'Lần 2' })).status, 200);
  const other = await db.insert('payroll_runs', { year: p.year, month: p.month, status: 'calculated', run_kind: 'regular', created_by: 1, payment_date: p.end });
  assert.equal((await post(`/payroll/runs/${runId}/reopen`, T.acc1)).status, 409);
  await db.remove('payroll_runs', other.id);
  const supp = await db.insert('payroll_runs', { year: p.year, month: p.month, status: 'rejected', run_kind: 'supplement', created_by: 1, payment_date: p.end });
  assert.equal((await post(`/payroll/runs/${supp.id}/reopen`, T.acc1)).status, 409, 'bảng bổ sung lịch sử không mở lại');
  assert.equal((await post('/payroll/runs/999999/reopen', T.acc1)).status, 404);
});

test('03 API: HR chọn chế độ giờ làm; hồ sơ mới mặc định theo ngày; hồ sơ cũ "Chờ xác nhận"', async () => {
  const dep = (await db.all('departments'))[0];
  const created = await post('/employees', T.hr1, { code: 'NV' + Date.now() % 1e6, full_name: 'Nhân viên QA', department_id: dep.id });
  assert.equal(created.status, 200, JSON.stringify(created.data)); assert.equal(created.data.ot_regime, 'daily');
  assert.equal((await post('/employees', T.hr1, { code: 'NVX' + Date.now() % 1e6, full_name: 'x', department_id: dep.id, ot_regime: 'shift' })).status, 422);
  const ref = (await db.all('employees')).find(e => e.code === 'NV020');
  const old = await db.insert('employees', { code: 'NV951', full_name: 'Hồ sơ cũ', department_id: ref.department_id, department: ref.department, block: 'office', status: 'active', hired_on: '2024-01-01' });
  const hrView = await call(`/employees/${old.id}`, { token: T.hr1 });
  assert.equal(hrView.status, 200); assert.equal(hrView.data.ot_regime, null, 'HR thấy "Chờ xác nhận"');
  assert.equal((await call(`/employees/${old.id}`, { token: T.acc1 })).data.ot_regime, undefined, 'ngoài danh sách trường của Kế toán');
  const url = `/employees/${old.id}/work-regime`;
  const put = (t, body) => call(url, { method: 'PUT', token: t, body });
  assert.deepEqual((await call(url, { token: T.hr1 })).data, { ot_regime: null, ot_regime_basis: null }, 'hồ sơ cũ: chờ xác nhận');
  assert.equal((await put(T.acc1, { ot_regime: 'daily' })).status, 403);
  assert.equal((await put(T.hr1, { ot_regime: 'monthly' })).status, 422);
  assert.equal((await put(T.hr1, { ot_regime: 'weekly' })).status, 422, 'theo tuần cần căn cứ lịch công ty');
  const w = await put(T.hr1, { ot_regime: 'weekly', basis: 'Lịch làm việc 48 giờ/tuần, QĐ 03/2026' });
  assert.equal(w.status, 200); assert.equal(w.data.ot_regime, 'weekly'); assert.match(w.data.ot_regime_basis.basis, /QĐ 03/);
  assert.equal((await call(url, { token: T.hr1 })).data.ot_regime, 'weekly');
  const back = await put(T.hr1, { ot_regime: 'daily' }); assert.equal(back.status, 200); assert.equal(back.data.ot_regime_basis.basis, null, 'theo ngày không bắt buộc căn cứ');
  assert.equal((await call(url, { method: 'DELETE', token: T.hr1 })).status, 405);
  assert.ok((await db.all('audit')).some(a => a.action === 'employee.work_regime'));
});

test('07: dashboard tách "Kỳ công" và "Ngày dữ liệu gần nhất" (không vượt hôm nay)', async () => {
  const t = today(); const { year, month } = periodKeyOf(t);
  const nv = (await db.all('employees')).find(e => e.code === 'NV012');
  await db.insert('attendance', { employee_id: nv.id, work_date: t, shift: 'HC', check_in: '08:00', check_out: '17:00', work_day: 1, regular_minutes: 480, status: 'present', locked: false });
  const tomorrow = new Date(Date.parse(t + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  if (tomorrow <= periodBounds(year, month).end) await db.insert('attendance', { employee_id: nv.id, work_date: tomorrow, shift: 'HC', work_day: 0, regular_minutes: 0, status: 'absent', locked: false });
  const r = await call(`/reports/overview?year=${year}&month=${month}`, { token: T.ceo1 });
  assert.equal(r.status, 200);
  // expected bounds written out from the rule (kỳ công 26 tháng trước → 25 tháng này; kỳ 7/2026 bắt đầu 01/07), not from periodBounds()
  const pad = n => String(n).padStart(2, '0'), py = month === 1 ? year - 1 : year, pm = month === 1 ? 12 : month - 1;
  const want = [year === 2026 && month === 7 ? '2026-07-01' : `${py}-${pad(pm)}-26`, `${year}-${pad(month)}-25`];
  assert.deepEqual([r.data.period.start, r.data.period.end], want);
  assert.equal(r.data.latest_data_date, t);
  const later = await call(`/reports/overview?year=${month === 12 ? year + 1 : year}&month=${month === 12 ? 1 : month + 1}`, { token: T.ceo1 });
  assert.equal(later.data.latest_data_date, null, 'kỳ chưa có dữ liệu');
});
