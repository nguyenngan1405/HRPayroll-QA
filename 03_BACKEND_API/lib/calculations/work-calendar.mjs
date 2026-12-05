// work calendar helpers shared by payroll, leave and insurance. Pure functions, no I/O.
// Standard days ("công chuẩn") are derived from the employee's working calendar of the period,
// never silently from a fixed 26-day divisor.
const DAY = 86400000;
export const DEFAULT_PRODUCTION_WORK_DAYS = [1, 2, 3, 4, 5, 6]; // Monday-Saturday
export const DEFAULT_OFFICE_WORK_DAYS = [1, 2, 3, 4, 5]; // Monday-Friday fallback for legacy policies

export function eachDate(start, end) {
  const out = [];
  for (let t = Date.parse(start + 'T00:00:00Z'); t <= Date.parse(end + 'T00:00:00Z'); t += DAY) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}
export const weekday = d => new Date(d + 'T00:00:00Z').getUTCDay();
export function calendarMonthBounds(year, month) {
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { start, end };
}
export function officeWorkDays(config = {}, contract = null) {
  const days = contract?.work_days ?? config.office_work_days ?? DEFAULT_OFFICE_WORK_DAYS;
  if (!Array.isArray(days) || !days.length || days.some(d => !Number.isInteger(Number(d)) || d < 0 || d > 6)) throw Object.assign(new Error('Lịch làm việc trong tuần không hợp lệ'), { status: 422 });
  return new Set(days.map(Number));
}
export function isWeeklyRestDay({date, employee, contract, config, assignedShift}) {
  if (assignedShift) return assignedShift === 'OFF';
  if((contract?.work_type??employee.work_type)==='part_time'&&!contract?.work_days)return true;
  const fixedWeek = employee.block !== 'production' || contract?.work_days ||
    (contract?.work_type ?? employee.work_type) === 'part_time';
  return fixedWeek ? !officeWorkDays(config,contract).has(weekday(date))
    : !DEFAULT_PRODUCTION_WORK_DAYS.includes(weekday(date));
}
/**
 * Scheduled working dates of one employee inside [start,end].
 * - contract.work_days (array of weekdays) or office block / part-time: fixed weekly calendar.
 * - production: roster assignments + national holidays falling on a non-assigned day are NOT added
 *   (a holiday on the worker's day off is not a scheduled day); holidays on rostered days are scheduled.
 * Holidays on scheduled weekdays stay in the calendar because they are paid days (Art. 112 Labour Code).
 */
export function scheduledDates({ employee, contract, config = {}, start, end, assignments = [], holidays = [], paidHolidayKeys = new Set() }) {
  const fixedWeek = contract?.work_days || ((contract?.work_type??employee.work_type)!=='part_time'&&employee.block!=='production');
  if (fixedWeek) {
    const week = officeWorkDays(config, contract);
    return eachDate(start, end).filter(d => week.has(weekday(d)));
  }
  // Production: rostered days. The roster has no assignment on a holiday; the holiday counts when a
  // paid holiday attendance row shows the worker would have been rostered (paidHolidayKeys "empId:date").
  const days = new Set(assignments.filter(a => a.employee_id === employee.id && a.work_date >= start && a.work_date <= end).map(a => a.work_date));
  for (const h of holidays) { const d = h.day ?? h; if (d >= start && d <= end && paidHolidayKeys.has(`${employee.id}:${d}`)) days.add(d); }
  return [...days].sort();
}
/**
 * Standard days for a monthly-paid employee in a payroll period.
 * Priority: explicit agreed figure on the contract (lịch riêng) > calendar of the period > config fallback (flagged).
 * For production workers employed only part of the period, the roster inside the employment window is
 * extrapolated to the whole period so that joiners are not paid as if the period were shorter.
 */
export function standardDaysFor({ employee, contract, config = {}, period, assignments = [], holidays = [], paidHolidayKeys = new Set(), coverage = null }) {
  const agreed = Number(contract?.standard_days);
  if (Number.isFinite(agreed) && agreed > 0) return { days: agreed, source: 'contract' };
  if (config.standard_days_mode === 'fixed') {
    const fixed = Number(config.standard_days);
    if (Number.isFinite(fixed) && fixed > 0) return { days: fixed, source: 'config_fixed' };
  }
  const fixedWeek = contract?.work_days || ((contract?.work_type??employee.work_type)!=='part_time'&&employee.block!=='production');
  const roster = scheduledDates({ employee, contract, config, start: period.start, end: period.end, assignments, holidays, paidHolidayKeys });
  if (fixedWeek) return { days: roster.length, source: 'calendar_week' };
  // Employment window = period ∩ employment ∩ contract coverage (all contracts of the employee in the period):
  // a worker whose contract ended mid-period has no roster afterwards, so the roster must be extrapolated too.
  const windowStart = [period.start, employee.hired_on, coverage?.start].filter(Boolean).sort().at(-1);
  const windowEnd = [period.end, employee.resigned_on, coverage?.end].filter(Boolean).sort()[0];
  if (!roster.length && (contract?.work_type??employee.work_type)==='part_time') return {days:0,source:'part_time_roster_missing'};
  if (!roster.length) {
    // Unscheduled production defaults to Monday-Saturday; explicit fixed policy was handled above.
    return { days: eachDate(period.start, period.end).filter(d => DEFAULT_PRODUCTION_WORK_DAYS.includes(weekday(d))).length, source: 'production_week_no_roster' };
  }
  const periodDays = eachDate(period.start, period.end).length;
  const windowDays = windowEnd >= windowStart ? eachDate(windowStart, windowEnd).length : 0;
  if (windowDays > 0 && windowDays < periodDays) {
    const inWindow = roster.filter(d => d >= windowStart && d <= windowEnd).length || roster.length;
    // never above a Monday–Saturday week for the whole period (very short windows over-extrapolate)
    const weekCap = eachDate(period.start, period.end).filter(d => DEFAULT_PRODUCTION_WORK_DAYS.includes(weekday(d))).length;
    return { days: Math.min(weekCap, Math.round(inWindow * periodDays / windowDays * 100) / 100), source: 'roster_extrapolated' };
  }
  return { days: roster.length, source: 'roster' };
}
