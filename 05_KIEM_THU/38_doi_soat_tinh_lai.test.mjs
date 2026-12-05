// Đối soát trước khi trình/duyệt:
// 1 dữ liệu đầu vào đổi sau khi tính -> dòng lương "cần tính lại", chặn trình/duyệt cho tới khi tính lại và đối soát (bảng chính chưa phát hành);
// 4 Dashboard dùng một mốc ngày (đến hôm nay) cho nhãn, biểu đồ và thống kê chấm công.
// (Mục 2 và 3: nhóm 36 và 37.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, login, db } = h;
test.after(() => h.cleanup());
const { periodBounds, today } = await import('../03_BACKEND_API/lib/auth.mjs');
const { periodKeyOf } = await import('../03_BACKEND_API/lib/periods.mjs');
const { lineDifferences } = await import('../03_BACKEND_API/lib/routes/payroll.mjs');

const T = {};
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const weekday = (from, skip = new Set()) => { let d = from; while ([0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay()) || skip.has(d)) d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10); return d; };

test('so sánh dòng lương: trường tiền, giờ và phần miễn/chờ rà soát thuế', () => {
  const base = { work_days: 20, ot_hours: 0, ot_pay: 0, gross: 1000, tax: 10, net: 900, snapshot: { tax_exemption: { ot: { exempt: 0, pending_review: 0 }, night: { exempt: 0, pending_review: 0 } } } };
  assert.deepEqual(lineDifferences(base, structuredClone(base)), []);
  assert.deepEqual(lineDifferences({ ...base, gross: '1000.00' }, base), [], 'NUMERIC từ PostgreSQL là chuỗi');
  assert.deepEqual(lineDifferences(base, { ...base, ot_hours: 1, ot_pay: 150000 }).map(x => x.field), ['ot_hours', 'ot_pay']);
  const pend = structuredClone(base); pend.snapshot.tax_exemption.ot.pending_review = 900000;
  assert.deepEqual(lineDifferences(base, pend), [{ field: 'ot_pending', before: 0, after: 900000 }]);
  const night = structuredClone(base); night.snapshot.tax_exemption.night.exempt = 5;
  assert.deepEqual(lineDifferences(base, night).map(x => x.field), ['night_exempt']);
  assert.deepEqual(lineDifferences(base, null), [{ field: 'no_basis', before: null, after: null }]);
});

test('mục 1: OT đã duyệt bổ sung sau khi tính -> dòng cần tính lại; chặn trình và duyệt; tính lại xong mới trình được', async () => {
  for (const u of ['hr1', 'acc1', 'ceo1', 'head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) T[u] = await login(u);
  const p = (await call('/attendance/periods', { token: T.hr1 })).data.sort((a, b) => a.start.localeCompare(b.start))[0];
  for (const m of ['head1', 'head2', 'head3', 'head4', 'fm1', 'fm2']) assert.equal((await post(`/attendance/periods/${p.id}/confirm`, T[m])).status, 200);
  assert.equal((await post(`/attendance/periods/${p.id}/lock`, T.hr1)).status, 200);
  const created = await post('/payroll/runs', T.acc1, { year: p.year, month: p.month }); assert.equal(created.status, 200);
  const id = created.data.id;
  const pols = (await call('/policies', { token: T.acc1 })).data;
  for (const x of [...pols.tax, ...pols.insurance]) if (!x.is_verified) await post(`/policies/${x.kind}/${x.id}/verify`, T.acc1, { legal_basis: 'TEST FIXTURE', evidence_ref: 'TEST', confirm: true });
  const check = () => call(`/payroll/runs/${id}/check`, { token: T.acc1 });
  const c0 = await check(); assert.equal(c0.status, 200); assert.deepEqual([c0.data.checked, c0.data.stale, c0.data.missing], [true, [], []], 'bảng vừa tính khớp dữ liệu');
  // Nhân viên NV015 đã có dòng lương (OT = 0). Bổ sung 1 giờ OT đã duyệt bằng yêu cầu điều chỉnh kỳ khóa được BGĐ duyệt.
  const nv = (await db.all('employees')).find(e => e.code === 'NV015');
  const before = (await db.all('payroll_items')).find(i => i.run_id === id && i.employee_id === nv.id);
  assert.ok(before, 'đã có dòng lương'); assert.equal(Number(before.ot_pay), 0);
  const used = new Set((await db.all('overtime')).filter(o => o.employee_id === nv.id).map(o => o.work_date));
  const backfillOT = async date => {
    const req = await post(`/attendance/periods/${p.id}/adjustments`, T.hr1, { kind: 'overtime_backfill', reason: 'Phiếu OT giấy bị sót', evidence_ref: 'OT-015',
      rows: [{ employee_code: 'NV015', work_date: date, minutes: 60, night_minutes: 0, day_type: 'weekday', approval_ref: 'PD-OT-015' }] });
    assert.equal(req.status, 200, JSON.stringify(req.data));
    assert.equal((await post(`/attendance/adjustments/${req.data.id}/decision`, T.ceo1, { approve: true })).status, 200);
  };
  // (a) Bảng nháp chưa trình lần nào cũng bị chặn khi dữ liệu đổi.
  const d1 = weekday(p.start, used); used.add(d1);
  await backfillOT(d1);
  const c1 = await check();
  assert.deepEqual(c1.data.stale.map(x => x.code), ['NV015']);
  const ch = Object.fromEntries(c1.data.stale[0].changes.map(x => [x.field, x]));
  assert.equal(ch.ot_hours.after, 1); assert.equal(ch.ot_pay.before, 0); assert.ok(ch.ot_pay.after > 0);
  const blocked = await post(`/payroll/runs/${id}/submit`, T.acc1);
  assert.equal(blocked.status, 409); assert.match(blocked.data.detail, /1 dòng lương lệch với dữ liệu hiện tại \(NV015\)/);
  assert.equal((await post(`/payroll/runs/${id}/recalculate`, T.hr1)).status, 403);
  const rc = await post(`/payroll/runs/${id}/recalculate`, T.acc1); assert.equal(rc.status, 200, JSON.stringify(rc.data));
  assert.deepEqual([rc.data.recalculated, rc.data.employees], [1, ['NV015']]);
  const after = (await db.all('payroll_items')).find(i => i.run_id === id && i.employee_id === nv.id);
  assert.equal(Number(after.ot_pay), ch.ot_pay.after); assert.ok(Number(after.net) > Number(before.net));
  assert.deepEqual((await check()).data.stale, []);
  assert.deepEqual((await post(`/payroll/runs/${id}/recalculate`, T.acc1)).data.employees, [], 'không còn dòng lệch');
  // Dòng không còn căn cứ (nhân viên đã nghỉ trước kỳ, không có công/OT/điều chỉnh/quyết toán) -> bị loại khi tính lại.
  const ghost = await db.insert('employees', { code: 'NV952', full_name: 'Đã nghỉ trước kỳ', department_id: nv.department_id, department: nv.department, block: 'office', status: 'resigned', hired_on: '2024-01-01', resigned_on: '2025-01-31' });
  await db.insert('payroll_items', { run_id: id, employee_id: ghost.id, code: 'NV952', name: ghost.full_name, department: nv.department, gross: 1, net: 1, total_deduction: 0, bhxh: 0, bhyt: 0, bhtn: 0, tax: 0, snapshot: { company_insurance: { total: 0 } } });
  const g = await check(); assert.deepEqual(g.data.stale.map(x => [x.code, x.changes[0].field]), [['NV952', 'no_basis']]);
  const gr = await post(`/payroll/runs/${id}/recalculate`, T.acc1); assert.deepEqual([gr.data.recalculated, gr.data.removed, gr.data.employees], [0, 1, ['NV952']]);
  assert.ok(!(await db.all('payroll_items')).some(i => i.run_id === id && i.employee_id === ghost.id));
  // Kiểm tra dữ liệu bắt buộc của API rà soát và bảng không tồn tại.
  assert.equal((await post(`/payroll/runs/${id}/ot-review`, T.acc1, { decision: 'exempt', basis: 'abcdef' })).status, 422, 'thiếu overtime_id');
  assert.equal((await call('/payroll/runs/999999/ot-review', { token: T.acc1 })).status, 404);
  assert.equal((await post('/payroll/runs/999999/ot-review', T.acc1, { overtime_id: 1, decision: 'exempt', basis: 'abcdef' })).status, 404);
  assert.equal((await post(`/payroll/runs/${id}/submit`, T.acc1)).status, 200);
  // (b) Dữ liệu đổi sau khi trình: BGĐ không duyệt được số liệu cũ; từ chối -> mở lại (ghi dòng cần tính lại) -> trình thẳng bị chặn.
  const d2 = weekday(p.start, used); used.add(d2);
  await backfillOT(d2);
  const appr = await post(`/payroll/runs/${id}/decision`, T.ceo1, { approve: true });
  assert.equal(appr.status, 409); assert.match(appr.data.detail, /đã thay đổi sau khi trình/);
  assert.equal((await db.all('payslips')).filter(s => s.run_id === id).length, 0, 'không phát hành');
  assert.equal((await post(`/payroll/runs/${id}/decision`, T.ceo1, { approve: false, note: 'Có OT bổ sung chưa vào bảng' })).status, 200);
  const reo = await post(`/payroll/runs/${id}/reopen`, T.acc1); assert.equal(reo.status, 200);
  assert.deepEqual(reo.data.needs_recalculation.map(x => x.code), ['NV015']);
  const run = (await db.all('payroll_runs')).find(r => r.id === id);
  assert.deepEqual(run.edit_history.at(-1).needs_recalculation, ['NV015']); assert.equal(run.edit_history.at(-1).rejection_note, 'Có OT bổ sung chưa vào bảng');
  const again = await post(`/payroll/runs/${id}/submit`, T.acc1); assert.equal(again.status, 409, 'mở lại không đủ: phải tính lại');
  assert.equal((await post(`/payroll/runs/${id}/recalculate`, T.acc1)).data.recalculated, 1);
  const otPay = Number((await db.all('payroll_items')).find(i => i.run_id === id && i.employee_id === nv.id).ot_pay);
  assert.equal(otPay, 166667, '2 giờ OT: round total, not each rounded hour');
  const hist = (await db.all('payroll_runs')).find(r => r.id === id).edit_history;
  assert.deepEqual(hist.filter(x => x.action === 'recalculate').map(x => x.employees), [['NV015'], ['NV952'], ['NV015']]);
  assert.ok((await db.all('audit')).some(a => a.action === 'payroll.recalculate'));
  assert.equal((await post(`/payroll/runs/${id}/submit`, T.acc1)).status, 200);
  const ok = await post(`/payroll/runs/${id}/decision`, T.ceo1, { approve: true }); assert.equal(ok.status, 200); assert.equal(ok.data.status, 'approved');
  assert.equal((await post(`/payroll/runs/${id}/publish`, T.acc1)).status, 200);
  // Bảng đã phát hành: không tính lại, không so lệch.
  assert.equal((await post(`/payroll/runs/${id}/recalculate`, T.acc1)).status, 409);
  const pub = await check(); assert.equal(pub.data.checked, false); assert.match(pub.data.reason, /đã phát hành/);
  assert.match((await post(`/payroll/runs/${id}/reopen`, T.acc1)).data.detail, /đã phát hành, không được mở lại/);
  assert.equal((await call('/payroll/runs/999999/check', { token: T.acc1 })).status, 404);
  assert.equal((await post('/payroll/runs/999999/recalculate', T.acc1)).status, 404);
});

test('mục 1: bảng đang chờ duyệt / bị từ chối / bảng bổ sung lịch sử không tính lại trực tiếp', async () => {
  const p = (await call('/attendance/periods', { token: T.hr1 })).data.sort((a, b) => a.start.localeCompare(b.start))[0];
  const mk = status => db.insert('payroll_runs', { year: p.year, month: p.month, status, run_kind: status === 'supp' ? 'supplement' : 'regular', created_by: 1, payment_date: p.end });
  const rej = await mk('rejected');
  assert.match((await post(`/payroll/runs/${rej.id}/recalculate`, T.acc1)).data.detail, /mở lại/);
  const supp = await db.insert('payroll_runs', { year: p.year, month: p.month, status: 'calculated', run_kind: 'supplement', created_by: 1, payment_date: p.end });
  assert.equal((await post(`/payroll/runs/${supp.id}/recalculate`, T.acc1)).status, 409);
  assert.equal((await call(`/payroll/runs/${supp.id}/check`, { token: T.acc1 })).data.checked, false);
  const pend = await db.insert('payroll_runs', { year: p.year + 5, month: p.month, status: 'pending_approval', run_kind: 'regular', created_by: 1, payment_date: p.end });
  assert.match((await post(`/payroll/runs/${pend.id}/recalculate`, T.acc1)).data.detail, /bảng lương nháp/);
  const orphan = await db.insert('payroll_runs', { year: p.year + 6, month: p.month, status: 'calculated', run_kind: 'regular', created_by: 1, payment_date: p.end });
  assert.equal((await post(`/payroll/runs/${orphan.id}/recalculate`, T.acc1)).status, 409, 'không có kỳ công');
  assert.equal((await call(`/payroll/runs/${orphan.id}/check`, { token: T.acc1 })).status, 409);
  for (const r of [rej, supp, pend, orphan]) await db.remove('payroll_runs', r.id);
});

test('mục 4: nhãn ngày dữ liệu, biểu đồ và thống kê chấm công dùng cùng mốc (không tính bản ghi sau hôm nay)', async () => {
  const t = today(); const { year, month } = periodKeyOf(t); const end = periodBounds(year, month).end;
  const tomorrow = new Date(Date.parse(t + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  const nv = (await db.all('employees')).find(e => e.code === 'NV016');
  await db.insert('attendance', { employee_id: nv.id, work_date: t, shift: 'HC', check_in: '08:00', check_out: '17:00', work_day: 1, regular_minutes: 480, status: 'present', locked: false });
  const depsUrl = `/reports/departments?year=${year}&month=${month}`;
  const depsBefore = await call(depsUrl, { token: T.ceo1 }); assert.equal(depsBefore.status, 200);
  if (tomorrow <= end) await db.insert('attendance', { employee_id: nv.id, work_date: tomorrow, shift: 'HC', work_day: 0, regular_minutes: 0, status: 'absent', locked: false });
  const r = await call(`/reports/overview?year=${year}&month=${month}`, { token: T.ceo1 });
  assert.equal(r.status, 200);
  assert.equal(r.data.latest_data_date, t); assert.equal(r.data.ref_date, t, 'ngày tham chiếu = ngày dữ liệu gần nhất');
  assert.ok(r.data.daily.every(x => x.date <= t), 'biểu đồ không có ngày sau hôm nay');
  assert.equal(r.data.daily.at(-1).date, t);
  assert.ok(!r.data.today.absent, 'thống kê "hôm nay" không lấy bản ghi vắng ngày mai');
  const depsAfter = await call(depsUrl, { token: T.ceo1 });
  assert.deepEqual(depsAfter.data, depsBefore.data, 'thống kê phòng ban cũng không tính bản ghi sau hôm nay');
});
