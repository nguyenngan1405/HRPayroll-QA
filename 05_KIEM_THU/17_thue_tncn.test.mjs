//  tests for PIT finalization, multi-source income, residency, legal-basis warnings.
// Expected values are computed by hand in this file. Legal rules are UNVERIFIED.
import test from 'node:test';
import assert from 'node:assert/strict';
import { finalizePIT, determineResidency } from '../03_BACKEND_API/lib/calculations/pit-finalization.mjs';
import { calculateEmployeePayroll } from '../03_BACKEND_API/lib/payroll.mjs';
import { LEGAL_BASIS } from '../03_BACKEND_API/lib/calculations/legal-basis.mjs';
import { startMockApi } from './lib/mock-api.mjs';

const brackets = [[10000000, 5], [30000000, 10], [60000000, 20], [100000000, 30], [null, 35]];
const taxPolicy = { brackets, personal_deduction: 15500000, dependent_deduction: 6200000 };
// Independent progressive tax (annual brackets = monthly x 12).
const prog = (x, scale = 1) => { let t = 0, prev = 0; for (const [l, r] of brackets) { const top = l == null ? Infinity : l * scale; const s = Math.max(0, Math.min(x, top) - prev); t += s * r / 100; prev = top; if (x <= top) break; } return Math.round(t); };
const emp = (extra = {}) => ({ id: 1, code: 'NV001', status: 'active', dependents: 0, ...extra });
const longC = { employee_id: 1, kind: 'indefinite', start_date: '2020-01-01', end_date: null };
const line = (month, gross, tax, ins = 0, extra = {}) => ({ employee_id: 1, gross, tax, bhxh: ins, bhyt: 0, bhtn: 0, snapshot: { ot_tax_exempt: 0, tax_mode: 'progressive', ...extra }, run: { year: 2026, month, payment_date: `2026-${String(month).padStart(2, '0')}-28` } });
const monthlyTax = (gross, ins = 0, deps = 0) => prog(Math.max(0, gross - ins - 15500000 - deps * 6200000));
const yes = { authorize_company: true };

test('#08 constant income all year: annual tax equals monthly withholding (nil)', () => {
  const lines = Array.from({ length: 12 }, (_, i) => line(i + 1, 30000000, monthlyTax(30000000)));
  const r = finalizePIT({ year: 2026, employee: emp(), contracts: [longC], lines, taxPolicy, declaration: yes });
  assert.equal(r.annual_tax, prog(30000000 * 12 - 15500000 * 12, 12));
  assert.equal(r.difference, 0); assert.equal(r.outcome, 'nil'); assert.equal(r.eligible_company_finalization, true);
});
test('#08 uneven income (large bonus month) -> pay more; partial year -> refund', () => {
  const lines = [...Array.from({ length: 11 }, (_, i) => line(i + 1, 20000000, monthlyTax(20000000))), line(12, 120000000, monthlyTax(120000000))];
  const r = finalizePIT({ year: 2026, employee: emp(), contracts: [longC], lines, taxPolicy, declaration: yes });
  const annual = prog(20000000 * 11 + 120000000 - 15500000 * 12, 12), withheld = monthlyTax(20000000) * 11 + monthlyTax(120000000);
  assert.equal(r.annual_tax, annual); assert.equal(r.withheld, withheld); assert.equal(r.difference, annual - withheld);
  assert.equal(r.outcome, annual > withheld ? 'pay_more' : 'refund');
  // Joined in July (contract >= 3 months, still employed at year end): full-year personal deduction -> refund.
  const half = Array.from({ length: 6 }, (_, i) => line(i + 7, 40000000, monthlyTax(40000000)));
  const p = finalizePIT({ year: 2026, employee: emp(), contracts: [{ ...longC, start_date: '2026-07-01' }], lines: half, taxPolicy, declaration: yes });
  const pAnnual = prog(Math.max(0, 40000000 * 6 - 15500000 * 12), 12);
  assert.equal(p.annual_tax, pAnnual); assert.equal(p.difference, pAnnual - monthlyTax(40000000) * 6); assert.equal(p.outcome, 'refund');
  // Income paid in January 2027 for December 2026 belongs to 2027.
  const late = finalizePIT({ year: 2026, employee: emp(), contracts: [longC], lines: [{ ...line(12, 30000000, 0), run: { year: 2026, month: 12, payment_date: '2027-01-05' } }], taxPolicy, declaration: yes });
  assert.equal(late.gross, 0);
});
test('#08/#09 eligibility for company finalization: authorization, other income, leaving, short contract, change of employer', () => {
  const lines = [line(1, 30000000, monthlyTax(30000000))];
  const run = (d, e = emp(), c = [longC]) => finalizePIT({ year: 2026, employee: e, contracts: c, lines, taxPolicy, declaration: d });
  assert.deepEqual(run({}).reasons, ['no_authorization']);
  assert.equal(run({ ...yes, has_other_income: true, other_income_avg_monthly: 8000000, other_income_withheld_10: true }).eligible_company_finalization, true);
  // Ngưỡng đối chiếu 03/12/2026: bình quân tháng KHÔNG QUÁ 15 triệu (NĐ 253/2026 Điều 51, TT 89/2026 Điều 22).
  assert.equal(run({ ...yes, has_other_income: true, other_income_avg_monthly: 15000000, other_income_withheld_10: true }).eligible_company_finalization, true, '15 triệu: biên vẫn đủ điều kiện');
  assert.deepEqual(run({ ...yes, has_other_income: true, other_income_avg_monthly: 15000001, other_income_withheld_10: true }).reasons, ['other_income_not_qualifying']);
  assert.deepEqual(run({ ...yes, has_other_income: true, other_income_avg_monthly: 8000000, other_income_withheld_10: true, finalize_other_income: true }).reasons, ['requests_other_income_finalization'],
    'người lao động yêu cầu quyết toán cả thu nhập nơi khác thì không ủy quyền được');
  assert.deepEqual(run({ ...yes, has_other_income: true, other_income_avg_monthly: 5000000, other_income_withheld_10: false }).reasons, ['other_income_not_qualifying']);
  assert.ok(run(yes, emp({ status: 'resigned', resigned_on: '2026-10-31' })).reasons.includes('not_working_at_finalization'));
  assert.ok(run(yes, emp(), [{ employee_id: 1, kind: 'fixed_term', start_date: '2026-03-01', end_date: '2026-04-15' }]).reasons.includes('no_contract_3_months'));
  assert.deepEqual(run({ ...yes, joined_from_other_employer: true }).reasons, ['income_from_previous_employer']);
  assert.equal(run({ ...yes, joined_from_other_employer: true, transfer_by_reorganization: true }).eligible_company_finalization, true);
  // Other income is never guessed: the computation uses only income paid by this employer.
  assert.equal(run({ ...yes, has_other_income: true, other_income_avg_monthly: 8000000, other_income_withheld_10: true }).gross, 30000000);
  // Dependants: declared months override.
  const d = finalizePIT({ year: 2026, employee: emp({ dependents: 1 }), contracts: [longC], lines, taxPolicy, declaration: { ...yes, dependent_months: 7 } });
  assert.equal(d.dependant_deduction, 6200000 * 7);
});
test('#10 residency determination and resident vs non-resident tax', () => {
  assert.deepEqual(determineResidency({ days_present: 183 }).status, 'resident');
  assert.deepEqual(determineResidency({ days_present: 182, permanent_residence: false, lease_days: 100 }).status, 'nonresident');
  assert.deepEqual(determineResidency({ days_present: 90, permanent_residence: true }).status, 'resident');
  assert.deepEqual(determineResidency({ days_present: 90, lease_days: 200 }).status, 'resident');
  assert.deepEqual(determineResidency({}).status, 'unknown');
  const base = { period: { year: 2026, month: 10, start: '2026-09-26', end: '2026-10-25' }, config: { standard_days: 22 }, taxPolicy: { ...taxPolicy, nonresident_rate: 20 }, insurancePolicy: { emp_bhxh: 0, emp_bhyt: 0, emp_bhtn: 0 },
    attendance: Array.from({ length: 22 }, () => ({ work_day: 1 })) };
  const resident = calculateEmployeePayroll({ ...base, employee: { id: 1, base_salary: 50000000, dependents: 1 } });
  assert.equal(resident.tax, prog(50000000 - 15500000 - 6200000));
  const non = calculateEmployeePayroll({ ...base, employee: { id: 1, base_salary: 50000000, dependents: 1, tax_residency: 'nonresident' } });
  assert.equal(non.tax, 50000000 * .2); assert.equal(non.snapshot.tax_mode, 'nonresident');
  const fin = finalizePIT({ year: 2026, employee: emp({ tax_residency: 'nonresident' }), contracts: [longC], lines: [line(1, 50000000, 10000000)], taxPolicy, declaration: yes });
  assert.equal(fin.outcome, 'not_applicable'); assert.equal(fin.eligible_company_finalization, false);
});
test('#07 every formula has a legal-basis entry (unverified or reviewed 03/12/2026, never self-verified); unverified policies raise a warning', () => {
  assert.ok(LEGAL_BASIS.length >= 16);
  assert.ok(LEGAL_BASIS.every(x => ['unverified', 'reviewed', 'reviewed_partial'].includes(x.status) && x.basis && x.code && x.tests));
  assert.deepEqual(LEGAL_BASIS.filter(x => x.status === 'unverified').map(x => x.id), [], 'every item reviewed (L01, L07, L12 on 05/12/2026)');
  const r = calculateEmployeePayroll({ employee: { id: 1, base_salary: 10000000 }, period: { year: 2026, month: 10, start: '2026-09-26', end: '2026-10-25' }, config: { standard_days: 22 }, taxPolicy: { brackets: [[null, 5]] }, insurancePolicy: {} });
  assert.ok(r.snapshot.warnings.some(w => /chưa được xác minh pháp lý/.test(w)));
  const v = calculateEmployeePayroll({ employee: { id: 1, base_salary: 10000000 }, period: { year: 2026, month: 10, start: '2026-09-26', end: '2026-10-25' }, config: { standard_days: 22 }, taxPolicy: { brackets: [[null, 5]], is_verified: true }, insurancePolicy: { is_verified: true } });
  assert.ok(!v.snapshot.warnings.some(w => /chưa được xác minh pháp lý/.test(w)));
});
test('#07-#10 API: tax profile records (HR/Kế toán), finalization working paper (Kế toán/BGĐ), legal basis', async () => {
  const h = await startMockApi({ history: false });
  try {
    const hr = await h.login('hr1'), acc = await h.login('acc1'), ceo = await h.login('ceo1'), staff = await h.login('nv010'), head = await h.login('head1');
    const nv = (await h.db.all('employees')).find(e => e.code === 'NV010');
    const put = (t, body) => h.call(`/employees/${nv.id}/tax-profile`, { method: 'PUT', token: t, body });
    assert.equal((await put(staff, { long_term_sick: true })).status, 403);
    assert.equal((await put(head, { long_term_sick: true })).status, 404, 'other department: not visible');
    assert.equal((await put(hr, { tax_residency: 'nonresident' })).status, 422, 'change needs basis');
    assert.equal((await put(hr, { residency_basis: { days_present: 200 }, tax_residency: 'nonresident', determined_on: '2026-12-01' })).status, 422, 'contradicting basis');
    const ok = await put(acc, { residency_basis: { days_present: 120, lease_days: 0, permanent_residence: false }, determined_on: '2026-12-01' });
    assert.equal(ok.status, 200); assert.equal(ok.data.tax_residency, 'nonresident');
    assert.equal((await put(hr, { declaration: { year: 2026, authorize_company: true } })).status, 422, 'evidence required');
    assert.equal((await put(hr, { declaration: { year: 2026, authorize_company: 'yes', evidence_ref: 'M08' } })).status, 422);
    assert.equal((await put(hr, { declaration: { year: 2026, authorize_company: true, has_other_income: false, evidence_ref: 'Mẫu 08/UQ-QTT-TNCN' } })).status, 200);
    assert.equal((await put(hr, { insurance_elsewhere: { bhyt: true } })).status, 422, 'evidence required');
    assert.equal((await put(hr, { insurance_elsewhere: { bhyt: true, xyz: true }, evidence_ref: 'x' })).status, 422);
    assert.equal((await put(hr, { insurance_elsewhere: { bhyt: true }, evidence_ref: 'Thẻ BHYT nơi khác' })).status, 422, 'BHYT follows the BHXH contract: cannot be elsewhere alone');
    assert.equal((await put(hr, { insurance_elsewhere: { bhxh: true, bhyt: true, bhtn: true }, evidence_ref: 'Xác nhận HĐ đầu tiên nơi khác' })).status, 200);
    const prof = await h.call(`/employees/${nv.id}/tax-profile`, { token: hr });
    assert.equal(prof.data.tax_residency, 'nonresident'); assert.equal(prof.data.insurance_elsewhere.bhyt, true); assert.equal(prof.data.tax_declarations[2026].authorize_company, true);
    assert.ok((await h.db.all('audit')).some(a => a.action === 'employee.tax_profile'));
    assert.equal((await h.call('/payroll/tax-finalization?year=2026', { token: hr })).status, 403);
    assert.equal((await h.call('/payroll/tax-finalization?year=abc', { token: acc })).status, 422);
    const fin = await h.call('/payroll/tax-finalization?year=2026', { token: ceo });
    assert.equal(fin.status, 200); assert.ok(Array.isArray(fin.data.rows)); assert.match(fin.data.warning, /chưa xác minh/);
    const lb = await h.call('/policies/legal-basis', { token: acc });
    assert.equal(lb.status, 200); assert.ok(lb.data.formulas.every(f => ['unverified', 'reviewed', 'reviewed_partial'].includes(f.status)), 'the catalogue never claims verification');
    assert.ok(lb.data.formulas.filter(f => f.status !== 'unverified').every(f => ['2026-12-03', '2026-12-05'].includes(f.reviewed_on) && f.review_source));
    assert.equal((await h.call('/policies/legal-basis', { token: staff })).status, 403);
  } finally { h.cleanup(); }
});
