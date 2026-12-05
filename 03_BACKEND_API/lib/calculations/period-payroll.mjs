const fail=(status,detail)=>{throw Object.assign(new Error(detail),{status});};
import { calculateEmployeePayroll, selectEffectivePolicy } from '../payroll.mjs';
import { standardDaysFor, scheduledDates } from './work-calendar.mjs';
import { insuranceMonthStatus, monthsToReconcile, reconcileMonth, monthKey } from './insurance-month.mjs';
import { contractLastDate } from '../validation/contract.mjs';

export const PAID_HOLIDAY_KINDS = new Set(['national', 'compensatory']);
const holidayApplies = (h, employee) => !h.applies_to || h.applies_to === 'all' || h.applies_to === employee.block;
const eligible = c => c.status !== 'terminated' || !!c.terminated_on;
const activeOn = (contracts, d) => contracts.find(c => eligible(c) && c.start_date <= d && (!contractLastDate(c) || contractLastDate(c) >= d));

/**
 * one payroll period (timesheet 26 -> 25).
 * - Standard days per contract segment from that contract's calendar.
 * - Paid public/compensatory holidays on scheduled days are paid even without an attendance row.
 * - Insurance per CALENDAR month and per type; a month is complete only when it is inside locked periods and has
 *   no missing scheduled day; provisional months are reconciled later, each exactly once.
 * - Leavers with pending reconciliation or valid adjustments get a settlement-only line.
 * @param priorItems lines of earlier approved/published runs (main + supplementary), any month. `previousItems` is an alias.
 * @param lockedThrough last date covered by locked periods (defaults to period.end - payroll runs on a locked period).
 */
export function calculatePeriodPayroll({ employees, attendance, overtime, adjustments, contracts, policies, period,
  assignments = [], holidays = [], leaves = [], previousItems = [], priorItems = previousItems, onlyEmployeeIds = null, lockedThrough = period.end, otReviews = null, nightReviews = null }) {
  // accountant decisions on OT tax exemption are stored with the payroll run (run.ot_reviews) and applied per OT row.
  if (otReviews && Object.keys(otReviews).length) overtime = overtime.map(o => otReviews[o.id] ? { ...o, tax_exemption_review: otReviews[o.id] } : o);
  if (nightReviews && Object.keys(nightReviews).length) attendance = attendance.map(a => nightReviews[a.id] ? { ...a, tax_exemption_review: nightReviews[a.id] } : a);
  const inPeriod = row => row.work_date >= period.start && row.work_date <= period.end;
  const config = selectEffectivePolicy(policies, 'config', period.end);
  const taxPolicy = selectEffectivePolicy(policies, 'tax', period.payment_date ?? period.end);
  const insurancePolicy = selectEffectivePolicy(policies, 'insurance', period.end);
  if (!config || !taxPolicy || !insurancePolicy) fail(422, 'Thiếu chính sách lương, bảo hiểm hoặc thuế có hiệu lực trong kỳ');
  const paidHolidays = holidays.filter(h => PAID_HOLIDAY_KINDS.has(h.kind ?? 'national'));
  const work = attendance.filter(inPeriod);
  const approved = overtime.filter(o => inPeriod(o) && o.status === 'approved');
  // năm dương lịch của NGÀY làm thêm. Kỳ 01/2027 (26/12/2026–25/01/2027) cần lũy kế năm 2026 trước 26/12.
  const yearStart = `${String(period.start).slice(0, 4)}-01-01`;
  const otYear = Map.groupBy(overtime.filter(o => o.status === 'approved' && o.work_date >= yearStart && o.work_date < period.start), o => o.employee_id);
  const workByEmployee = Map.groupBy(work, a => a.employee_id);
  const attByEmployee = Map.groupBy(attendance, a => a.employee_id);
  const otByEmployee = Map.groupBy(approved, a => a.employee_id);
  const contractsByEmployee = Map.groupBy(contracts, c => c.employee_id);
  const adjustmentsByEmployee = Map.groupBy(adjustments, a => a.employee_id);
  const assignmentsByEmployee = Map.groupBy(assignments, a => a.employee_id);
  const leavesByEmployee = Map.groupBy(leaves, l => l.employee_id);
  const priorByEmployee = Map.groupBy(priorItems, i => i.employee_id);
  const current = monthKey(period.year, period.month);
  return employees.map(employee => {
    if (onlyEmployeeIds && !onlyEmployeeIds.has(employee.id)) return null;
    const own = contractsByEmployee.get(employee.id) ?? [];
    const ownAssignments = assignmentsByEmployee.get(employee.id) ?? [];
    const ownAttendance = attByEmployee.get(employee.id) ?? [];
    const statusArgs = { employee, contracts: own, config, attendance: ownAttendance, leaves: leavesByEmployee.get(employee.id) ?? [], assignments: ownAssignments, holidays: paidHolidays };
    // Reconciliation of earlier provisional months (independent of input order; each month once).
    const prior = priorByEmployee.get(employee.id) ?? [];
    const reconciliations = monthsToReconcile(prior, current).map(m => reconcileMonth({ priorItems: prior,
      finalStatus: insuranceMonthStatus({ ...statusArgs, year: Number(m.slice(0, 4)), month: Number(m.slice(5, 7)), lockedThrough }) })).filter(Boolean);
    const periodAdjustments = (adjustmentsByEmployee.get(employee.id) ?? []).filter(a => (a.year == null || Number(a.year) === period.year) && (a.month == null || Number(a.month) === period.month));
    let employeeAttendance = workByEmployee.get(employee.id) ?? [];
    employeeAttendance=employeeAttendance.map(a=>({...a,demo_explanation_approved:(leavesByEmployee.get(employee.id)??[]).some(l=>l.kind==='explanation'&&l.status==='approved'&&l.start_date<=a.work_date&&l.end_date>=a.work_date)}));
    const employeeOvertime = otByEmployee.get(employee.id) ?? [];
    const isEmployed = (!employee.hired_on || employee.hired_on <= period.end)
      && (employee.status === 'active' || (employee.resigned_on && employee.resigned_on >= period.start));
    const hasSettlement = reconciliations.some(r => r.employee_delta || r.company_delta || r.warning) || periodAdjustments.length > 0;
    if (!isEmployed && !employeeAttendance.length && !employeeOvertime.length && !hasSettlement) return null;
    const settlementOnly = !isEmployed && !employeeAttendance.length && !employeeOvertime.length;
    const contractAtEnd = own.filter(c => eligible(c) && c.start_date <= period.end && (!contractLastDate(c) || contractLastDate(c) >= period.start))
      .sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)))[0] ?? null;
    // paid holiday on a scheduled day (fixed weekly calendar) without an attendance row -> paid leave row.
    if (!settlementOnly) {
      const have = new Set(employeeAttendance.map(a => a.work_date));
      const extra = [];
      for (const h of paidHolidays) {
        const d = h.day; if (d < period.start || d > period.end || have.has(d) || !holidayApplies(h, employee)) continue;
        if ((employee.hired_on && d < employee.hired_on) || (employee.resigned_on && d > employee.resigned_on)) continue;
        const c = activeOn(own, d); if (own.length && !c) continue;
        const fixedWeek = c?.work_days || employee.block !== 'production' || (c?.work_type ?? employee.work_type) === 'part_time';
        if (!fixedWeek || !scheduledDates({ employee, contract: c, config, start: d, end: d }).length) continue;
        extra.push({ employee_id: employee.id, work_date: d, status: 'leave', leave_kind: 'holiday', work_day: 1, paid_minutes: 480, synthetic: true });
      }
      if (extra.length) employeeAttendance = [...employeeAttendance, ...extra];
    }
    const paidHolidayKeys = new Set(employeeAttendance.filter(a => a.status === 'leave' && Number(a.work_day) > 0 && !a.unpaid).map(a => `${employee.id}:${a.work_date}`));
    const inPeriod = own.filter(c => eligible(c) && c.start_date <= period.end && (!contractLastDate(c) || contractLastDate(c) >= period.start));
    const coverage = inPeriod.length ? { start: inPeriod.map(c => c.start_date).sort()[0],
      end: inPeriod.some(c => !contractLastDate(c)) ? null : inPeriod.map(c => contractLastDate(c)).sort().at(-1) } : null;
    const standard = standardDaysFor({ employee, contract: contractAtEnd, config, period, assignments: ownAssignments, holidays: paidHolidays, paidHolidayKeys, coverage });
    const standardDaysByContract = {};
    for (const c of inPeriod)
      standardDaysByContract[c.id] = standardDaysFor({ employee, contract: c, config, period, assignments: ownAssignments, holidays: paidHolidays, paidHolidayKeys, coverage }).days;
    const insuranceMonth = insuranceMonthStatus({ ...statusArgs, year: period.year, month: period.month, lockedThrough });
    const override = employee.unpaid_workdays_by_month?.[insuranceMonth.month];
    if (override != null) { insuranceMonth.non_working_days = Number(override); insuranceMonth.insured = Number(override) < 14; for (const k of ['bhxh', 'bhyt', 'bhtn']) if (!insuranceMonth.insured) insuranceMonth.types[k] = { due: false, reason: 'manual_override' }; insuranceMonth.source = 'manual_override'; }
    const otHistory = otYear.get(employee.id) ?? [];
    const otYearToDateHours = otHistory.reduce((h, o) => h + Number(o.minutes || 0) / 60, 0);
    return calculateEmployeePayroll({ employee, attendance: employeeAttendance, overtime: employeeOvertime,
      adjustments: periodAdjustments, contracts: own, config, taxPolicy, insurancePolicy, period,
      standardDays: standard.days, standardSource: standard.source, standardDaysByContract, insuranceMonth,
      insuranceReconciliation: reconciliations, otYearToDateHours, otHistory, settlementOnly, priorAttendance:ownAttendance.filter(a=>a.work_date<period.start) });
  }).filter(Boolean);
}

/** employees that need a payroll line in a period but have none in any live run of that period. */
export function employeesNeedingLine({ runs, items, period, attendance, overtime = [], adjustments = [] }) {
  const live = new Set(runs.filter(r => r.year === period.year && r.month === period.month && r.status !== 'rejected').map(r => r.id));
  const paid = new Set(items.filter(i => live.has(i.run_id)).map(i => i.employee_id));
  const inP = d => d >= period.start && d <= period.end;
  const need = new Set();
  for (const a of attendance) if (inP(a.work_date) && Number(a.work_day) > 0 && !paid.has(a.employee_id)) need.add(a.employee_id);
  for (const o of overtime) if (inP(o.work_date) && o.status === 'approved' && !paid.has(o.employee_id)) need.add(o.employee_id);
  for (const a of adjustments) if (Number(a.year) === period.year && Number(a.month) === period.month && !paid.has(a.employee_id)) need.add(a.employee_id);
  return need;
}
