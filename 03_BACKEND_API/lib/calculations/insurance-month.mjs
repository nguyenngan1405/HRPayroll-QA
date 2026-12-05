// compulsory insurance per CALENDAR month, assessed separately for BHXH, BHYT and BHTN.
// Pure functions, no I/O. Rules reviewed against Vietnamese law on 03/12/2026 (see legal-basis.mjs, insuranceTypes):
//  - >= 14 scheduled working days without salary in the month (unpaid leave, sick leave, maternity leave, days
//    outside employment/contract) are counted, then BHXH/BHYT/BHTN are decided SEPARATELY per type.
//  - several labour contracts with different employers: BHXH at the FIRST contract (điểm a khoản 5 Điều 2 Luật BHXH
//    41/2024/QH15); BHYT follows the contract used for BHXH (Luật BHYT sửa đổi 51/2024/QH15); BHTN follows the same
//    contract (Luật Việc làm 74/2025/QH15); TNLĐ-BNN is paid by EVERY employer on its own contract (Luật ATVSLĐ).
//    Declared by HR as insurance_elsewhere {bhxh,bhyt,bhtn} all true, with evidence.
//  - BHTN: not for foreign nationals.
//  - BHXH: excluded when declared exempt (e.g. receiving pension) - HR record, never inferred.
// A month is COMPLETE only when its last day is inside a locked timesheet period AND every scheduled
// working day has an attendance record or an approved leave. Until then results are provisional.
import { calendarMonthBounds, scheduledDates, eachDate, weekday, DEFAULT_PRODUCTION_WORK_DAYS } from './work-calendar.mjs';
import { contractLastDate } from '../validation/contract.mjs';

export const NON_WORKING_LEAVE = new Set(['unpaid', 'sick', 'maternity']);
export const INSURANCE_THRESHOLD_DAYS = 14;
export const INSURANCE_TYPES = ['bhxh', 'bhyt', 'bhtn'];
export const monthKey = (year, month) => `${year}-${String(month).padStart(2, '0')}`;
export function previousMonth(year, month) { return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }; }

const activeContractOn = (contracts, d) => contracts.find(c => (c.status !== 'terminated' || c.terminated_on) && c.start_date <= d && (!contractLastDate(c) || contractLastDate(c) >= d));

/**
 * Per-type obligation for the month (đối chiếu pháp lý 03/12/2026 — tách theo từng loại):
 *  - BHXH: không hưởng lương từ 14 ngày làm việc trở lên -> thông thường không đóng. Ngoại lệ: (a) hai bên thỏa thuận đóng
 *    tiếp (dùng căn cứ đóng của tháng gần nhất); (b) tháng đầu làm việc hoặc tháng đầu trở lại làm việc mà nghỉ hưởng chế độ
 *    ốm đau từ 14 ngày làm việc trở lên -> VẪN đóng BHXH tháng đó.
 *  - BHYT: nghỉ hưởng chế độ ốm đau hoặc thai sản từ 14 ngày làm việc trở lên trong tháng -> cơ quan BHXH đóng (quỹ).
 *    Nghỉ không lương thông thường từ 14 ngày là nhánh khác: doanh nghiệp/NLĐ không đóng tháng đó.
 *  - BHTN: khoản 4 Điều 33 Luật Việc làm 74/2025/QH15 — tháng không hưởng lương từ 14 ngày làm việc trở lên thì không đóng.
 * @param firstMonth tháng đầu làm việc hoặc tháng đầu trở lại làm việc (do insuranceMonthStatus xác định).
 */
export function insuranceTypes({ employee, nonWorking, reasons, firstMonth = false }) {
  const over = nonWorking >= INSURANCE_THRESHOLD_DAYS;
  const ex = employee.insurance_exemptions ?? {};
  const elsewhere = employee.insurance_elsewhere ?? {};
  const benefitDays = (reasons.sick ?? 0) + (reasons.maternity ?? 0);
  const fundPaysBhyt = over && (benefitDays >= INSURANCE_THRESHOLD_DAYS || employee.long_term_sick === true);
  const sickFirstMonth = over && firstMonth && (reasons.sick ?? 0) >= INSURANCE_THRESHOLD_DAYS;
  const agreed = over && employee.insurance_continue_agreement === true;
  const declaredExempt = k => ex[k] || employee.insurance_excluded === true;
  const bhxh = declaredExempt('bhxh') ? { due: false, reason: 'declared_exempt' }
    : elsewhere.bhxh ? { due: false, reason: 'paid_at_other_employer', payer: 'other_employer' }
    : !over ? { due: true, reason: 'compulsory' }
    : sickFirstMonth ? { due: true, reason: 'first_month_sick_still_due' }
    : agreed ? { due: true, reason: 'agreed_continue_last_base' }
    : { due: false, reason: 'non_working_14_days' };
  const bhyt = over ? { due: false, reason: fundPaysBhyt ? 'paid_by_social_insurance_fund' : 'non_working_14_days', payer: fundPaysBhyt ? 'bhxh_fund' : 'none' }
    : elsewhere.bhyt ? { due: false, reason: 'paid_at_other_employer', payer: 'other_employer' }
    : declaredExempt('bhyt') ? { due: false, reason: 'declared_exempt' } : { due: true, reason: 'compulsory', payer: 'employer_employee' };
  const bhtn = over ? { due: false, reason: 'unpaid_14_days_employment_law_33_4' } : employee.nationality === 'foreign' ? { due: false, reason: 'foreign_national' }
    : elsewhere.bhtn ? { due: false, reason: 'paid_at_other_employer' }
    : declaredExempt('bhtn') ? { due: false, reason: 'declared_exempt' } : { due: true, reason: 'compulsory' };
  return { bhxh, bhyt, bhtn };
}

/**
 * @param lockedThrough last date covered by a LOCKED timesheet period at calculation time.
 * @param dataCutoff legacy alias for lockedThrough.
 */
export function insuranceMonthStatus({ employee, contracts = [], config = {}, year, month, attendance = [], leaves = [], assignments = [], holidays = [], lockedThrough, dataCutoff }) {
  const cutoff = lockedThrough ?? dataCutoff ?? null;
  const { start, end } = calendarMonthBounds(year, month);
  const sorted = contracts.filter(c => c.employee_id === employee.id).sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));
  const contract = activeContractOn(sorted, end) ?? activeContractOn(sorted, start) ?? sorted[0] ?? null;
  const own = attendance.filter(a => a.employee_id === employee.id && a.work_date >= start && a.work_date <= end);
  const byDate = new Map(own.map(a => [a.work_date, a]));
  const paidHolidayKeys = new Set(own.filter(a => a.status === 'leave' && Number(a.work_day) > 0 && !a.unpaid).map(a => `${employee.id}:${a.work_date}`));
  const holidaySet = new Set(holidays.map(h => h.day ?? h));
  let scheduled = scheduledDates({ employee, contract, config, start, end, assignments, holidays, paidHolidayKeys });
  // No roster in the month (e.g. the contract ended and the worker was taken off the roster): the Monday–Saturday days
  // without a contract or outside employment still count as non-working days, so the month is not charged.
  if (!scheduled.length && sorted.length) {
    scheduled = eachDate(start, end).filter(d => DEFAULT_PRODUCTION_WORK_DAYS.includes(weekday(d))
      && (!activeContractOn(sorted, d) || (employee.hired_on && d < employee.hired_on) || (employee.resigned_on && d > employee.resigned_on)));
  }
  const approvedLeave = leaves.filter(l => l.employee_id === employee.id && l.status === 'approved' && l.kind !== 'explanation' && l.start_date <= end && l.end_date >= start);
  let nonWorking = 0;
  const reasons = {}, missing = [];
  const add = r => { nonWorking++; reasons[r] = (reasons[r] ?? 0) + 1; };
  for (const d of scheduled) {
    if ((employee.hired_on && d < employee.hired_on) || (employee.resigned_on && d > employee.resigned_on)) { add('not_employed'); continue; }
    if (sorted.length && !activeContractOn(sorted, d)) { add('no_contract'); continue; }
    const row = byDate.get(d);
    if (row) {
      const kind = row.leave_kind ?? (row.unpaid === true ? 'unpaid' : null);
      if (row.unpaid === true || NON_WORKING_LEAVE.has(kind)) add(kind ?? 'unpaid');
      continue;
    }
    const leave = approvedLeave.find(l => l.start_date <= d && l.end_date >= d);
    if (leave) { if (NON_WORKING_LEAVE.has(leave.kind)) add(leave.kind); continue; }
    if (holidaySet.has(d)) continue; // paid public holiday on a scheduled day
    missing.push(d); // scheduled working day with no record at all
  }
  const lockedToEnd = !!cutoff && cutoff >= end;
  const complete = lockedToEnd && missing.length === 0;
  // Tháng đầu làm việc / tháng đầu trở lại làm việc (ngày trở lại do HR ghi nhận: employee.returned_to_work_on).
  const inMonth = d => !!d && d >= start && d <= end;
  const firstMonth = inMonth(employee.hired_on) || inMonth(employee.returned_to_work_on);
  const types = insuranceTypes({ employee, nonWorking, reasons, firstMonth });
  return { month: monthKey(year, month), scheduled_days: scheduled.length, non_working_days: nonWorking, reasons,
    missing_days: lockedToEnd ? missing : missing.filter(d => !cutoff || d <= cutoff), complete, locked_through: cutoff,
    types, insured: types.bhxh.due };
}

/** Sum what was actually charged for one calendar month across all prior lines (main + supplementary runs). */
export function chargedForMonth(items, month) {
  const out = { lines: 0, employee: { bhxh: 0, bhyt: 0, bhtn: 0 }, company: { bhxh: 0, bhyt: 0, bhtn: 0, tnld: 0 }, candidate: null, provisional: false };
  for (const i of items) {
    if (i.snapshot?.insurance_month?.month !== month) continue;
    out.lines++;
    for (const k of INSURANCE_TYPES) out.employee[k] += Number(i[k] || 0);
    const c = i.snapshot?.company_insurance ?? {};
    for (const k of ['bhxh', 'bhyt', 'bhtn', 'tnld']) out.company[k] += Number(c[k] || 0);
    if (i.snapshot.insurance_month.complete !== true) out.provisional = true;
    out.candidate ??= i.snapshot.insurance_month.candidate ?? null;
  }
  return out;
}

/**
 * Months that still need reconciliation for one employee: provisional months charged in earlier lines that no
 * earlier line has reconciled yet. Input order does not matter; each month is reconciled at most once.
 */
export function monthsToReconcile(priorItems, currentMonth) {
  const reconciled = new Set();
  for (const i of priorItems) for (const r of [].concat(i.snapshot?.insurance_reconciliation ?? [])) if (r?.month && r.final_complete !== false) reconciled.add(r.month);
  const months = new Set();
  for (const i of priorItems) {
    const m = i.snapshot?.insurance_month?.month;
    if (m && m < currentMonth && i.snapshot.insurance_month.complete !== true && !reconciled.has(m)) months.add(m);
  }
  return [...months].sort();
}

/**
 * Per-type reconciliation of one month once final data exists. Published lines are never modified:
 * the correction (collect +, refund -) is a separate line in the current payroll.
 */
export function reconcileMonth({ priorItems, finalStatus }) {
  const charged = chargedForMonth(priorItems, finalStatus.month);
  if (!charged.lines) return null;
  if (!finalStatus.complete) return { month: finalStatus.month, final_complete: false, action: 'wait', employee_delta: 0, company_delta: 0,
    missing_days: finalStatus.missing_days, warning: `Tháng bảo hiểm ${finalStatus.month} chưa đủ dữ liệu (thiếu ${finalStatus.missing_days.length} ngày công hoặc chưa khóa kỳ); chưa đối soát` };
  const byType = {}; let employeeDelta = 0, companyDelta = 0; const warnings = [];
  for (const k of INSURANCE_TYPES) {
    const paidEmp = charged.employee[k], paidCo = charged.company[k] + (k === 'bhxh' ? charged.company.tnld : 0);
    const due = finalStatus.types[k].due;
    let e = 0, c = 0, action = 'none';
    if (!due && (paidEmp || paidCo)) { e = -paidEmp; c = -paidCo; action = 'refund'; }
    else if (due && !paidEmp && !paidCo) {
      const cand = charged.candidate?.by_type?.[k];
      if (cand) { e = cand.employee; c = cand.company; action = 'collect'; }
      else { action = 'manual_review'; warnings.push(`Thiếu căn cứ đóng ${k.toUpperCase()} tháng ${finalStatus.month}; cần kế toán đối soát thủ công`); }
    }
    byType[k] = { due, paid_employee: paidEmp, paid_company: paidCo, employee_delta: e, company_delta: c, action, reason: finalStatus.types[k].reason };
    employeeDelta += e; companyDelta += c;
  }
  const changed = Object.values(byType).some(t => t.action !== 'none');
  return { month: finalStatus.month, final_complete: true, changed, action: changed ? 'adjust' : 'none', by_type: byType,
    employee_delta: employeeDelta, company_delta: companyDelta, warning: warnings.join('; ') || undefined, final: { non_working_days: finalStatus.non_working_days, reasons: finalStatus.reasons } };
}
