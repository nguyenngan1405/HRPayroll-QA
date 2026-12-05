// personal income tax (PIT) annual finalization support, residency determination and
// multi-source income handling. Pure functions, no I/O. RULES ARE NOT LEGALLY VERIFIED (legal-basis.mjs):
// the result is a working paper for the accountant, never an automatic filing.
import { progressiveTax } from '../payroll.mjs';
import { hasContractMonths } from '../validation/contract.mjs';

const money = n => Math.round(Number(n) || 0);
// Đối chiếu 03/12/2026: điểm b khoản 1 Điều 51 NĐ 253/2026/NĐ-CP, Điều 22 TT 89/2026/TT-BTC: thu nhập vãng lai nơi khác bình quân
// tháng trong năm KHÔNG QUÁ 15 triệu đồng và đã khấu trừ 10% (khoản 2 Điều 50) thì vẫn ủy quyền được (ngưỡng năm, khác ngưỡng 5 triệu/lần trả).
export const AUTHORIZATION_OTHER_INCOME_CAP = 15000000;

/**
 * Residency for a calendar year (to be verified): resident when present >= 183 days, or having a permanent
 * residence, or a lease covering >= 183 days in the year. Never inferred from nationality.
 */
export function determineResidency(basis = {}) {
  const days = Number(basis.days_present ?? NaN);
  const reasons = [];
  if (Number.isFinite(days) && days >= 183) reasons.push('present_183_days');
  if (basis.permanent_residence === true) reasons.push('permanent_residence');
  if (Number(basis.lease_days ?? 0) >= 183) reasons.push('lease_183_days');
  if (reasons.length) return { status: 'resident', reasons };
  if (!Number.isFinite(days) && basis.permanent_residence == null && basis.lease_days == null) return { status: 'unknown', reasons: ['missing_basis'] };
  return { status: 'nonresident', reasons: ['below_thresholds'] };
}

const paidYear = (run, item) => String(run?.payment_date ?? item.payment_date ?? `${run?.year ?? item.year}-${String(run?.month ?? item.month).padStart(2, '0')}-25`).slice(0, 4);

/**
 * @param lines payroll lines of APPROVED/PUBLISHED runs with their run ({...item, run}); income is attributed to the
 *        year in which it is PAID (run.payment_date).
 * @param declaration employee declaration for the year: { authorize_company, has_other_income, other_income_avg_monthly,
 *        other_income_withheld_10, finalize_other_income, joined_from_other_employer, transfer_by_reorganization, dependent_months }
 */
export function finalizePIT({ year, employee, contracts = [], lines = [], taxPolicy, declaration = {}, asOf }) {
  if (!Array.isArray(taxPolicy?.brackets) || taxPolicy.brackets.at(-1)?.[0] !== null) throw Object.assign(new Error('Thiếu biểu thuế năm'), { status: 422 });
  const own = lines.filter(l => l.employee_id === employee.id && paidYear(l.run, l) === String(year));
  const months = new Set(own.map(l => `${l.run?.year ?? l.year}-${l.run?.month ?? l.month}`)).size;
  const sum = f => own.reduce((a, l) => a + Number(f(l) || 0), 0);
  const gross = money(sum(l => l.gross));
  const exempt = money(sum(l => l.snapshot?.ot_tax_exempt));
  const insurance = money(sum(l => Number(l.bhxh || 0) + Number(l.bhyt || 0) + Number(l.bhtn || 0) + Number(l.snapshot?.deductions?.insurance_reconciliation || 0)));
  const withheld = money(sum(l => l.tax));
  const flatLines = own.filter(l => l.snapshot?.tax_mode === 'flat').length;
  const reasons = [];
  const residency = employee.tax_residency === 'nonresident' ? 'nonresident' : 'resident';
  if (residency === 'nonresident') {
    return { employee_id: employee.id, code: employee.code, year, residency, months, gross, exempt, withheld, outcome: 'not_applicable',
      eligible_company_finalization: false, reasons: ['nonresident_taxed_per_payment'] };
  }
  // Eligibility for the employer to finalize on the employee's behalf (authorization).
  const end = `${year}-12-31`;
  const longContract = contracts.some(c => c.employee_id === employee.id && c.kind !== 'probation' && hasContractMonths(c, 3)
    && c.start_date <= end && (!c.end_date || c.end_date >= `${year}-01-01`));
  const workingAtFinalization = employee.status === 'active' && (!employee.resigned_on || employee.resigned_on > (asOf ?? end));
  if (!longContract) reasons.push('no_contract_3_months');
  if (!workingAtFinalization) reasons.push('not_working_at_finalization');
  if (declaration.authorize_company !== true) reasons.push('no_authorization');
  if (declaration.has_other_income === true && !(Number(declaration.other_income_avg_monthly) <= AUTHORIZATION_OTHER_INCOME_CAP && declaration.other_income_withheld_10 === true)) reasons.push('other_income_not_qualifying');
  if (declaration.has_other_income === true && declaration.finalize_other_income === true) reasons.push('requests_other_income_finalization');
  if (declaration.joined_from_other_employer === true && declaration.transfer_by_reorganization !== true) reasons.push('income_from_previous_employer');
  if (flatLines && !longContract) reasons.push('flat_withholding_only');
  const eligible = reasons.length === 0;
  // Annual computation on income paid by THIS employer (others' income is never guessed).
  const personal = money(Number(taxPolicy.personal_deduction ?? 0) * 12);
  const depMonths = Number.isFinite(Number(declaration.dependent_months)) ? Number(declaration.dependent_months) : Number(employee.dependents || 0) * months;
  const dependants = money(Number(taxPolicy.dependent_deduction ?? 0) * depMonths);
  const annualTaxable = Math.max(0, gross - exempt - insurance - personal - dependants);
  const annualBrackets = taxPolicy.brackets.map(([limit, rate]) => [limit == null ? null : limit * 12, rate]);
  const annualTax = progressiveTax(annualTaxable, annualBrackets);
  const difference = annualTax - withheld;
  return { employee_id: employee.id, code: employee.code, year, residency, months, gross, exempt, insurance, personal_deduction: personal,
    dependant_deduction: dependants, dependant_months: depMonths, annual_taxable: annualTaxable, annual_tax: annualTax, withheld, difference,
    outcome: !eligible ? 'self_finalize_or_review' : difference > 0 ? 'pay_more' : difference < 0 ? 'refund' : 'nil',
    eligible_company_finalization: eligible, reasons, other_income_declared: declaration.has_other_income === true,
    note: 'Bảng tính hỗ trợ quyết toán; chính sách chưa xác minh pháp lý; không tự nộp hồ sơ.' };
}
