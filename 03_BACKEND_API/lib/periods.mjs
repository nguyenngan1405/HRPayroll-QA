// open timesheet periods automatically and safely (idempotent, year rollover aware).
// This module NEVER creates attendance, overtime or payroll data. It only opens periods, records fixed-date
// public holidays, opens the new year's leave quota and reports warnings for HR. Demo data is generated
// elsewhere (demo-history.mjs) and only in an explicitly enabled demo environment.
import { all, bulk, insert } from './db.mjs';
import { periodBounds, PROJECT_START } from './auth.mjs';
import { selectEffectivePolicy } from './payroll.mjs';

// Solar-calendar holidays defined by the Labour Code (Art. 112). Lunar holidays (Tết, Giỗ Tổ) and the extra
// National Day day are decided yearly by the Government and must be entered by HR; we only warn.
// [mm-dd, name, legal basis, first year]. 24/11 Ngày Văn hóa Việt Nam: nghỉ hưởng nguyên lương theo khoản 1 Điều 2
// Nghị quyết 28/2026/QH16 (đối chiếu 03/12/2026), áp dụng từ năm 2026.
export const FIXED_HOLIDAYS = [['01-01', 'Tết Dương lịch', 'BLLĐ 2019 Điều 112'], ['04-30', 'Ngày Chiến thắng 30/4', 'BLLĐ 2019 Điều 112'],
  ['05-01', 'Quốc tế Lao động', 'BLLĐ 2019 Điều 112'], ['09-02', 'Quốc khánh', 'BLLĐ 2019 Điều 112'], ['11-24', 'Ngày Văn hóa Việt Nam', 'NQ 28/2026/QH16 khoản 1 Điều 2', 2026]];
// Art. 112 (2019 Labour Code) = 11 days/year; from 2026 + 24/11 = 12 days.
export const requiredHolidayCount = year => 11 + FIXED_HOLIDAYS.filter(h => h[3] && year >= h[3]).length;
export const REQUIRED_HOLIDAY_COUNT = requiredHolidayCount(2026);

/** Period (year, month) that contains a date: 26th onwards belongs to the next month's period. */
export function periodKeyOf(date) {
  let year = Number(date.slice(0, 4)), month = Number(date.slice(5, 7));
  if (Number(date.slice(8, 10)) >= 26) { month += 1; if (month > 12) { month = 1; year += 1; } }
  return { year, month };
}
export function periodsBetween(first, last) {
  const out = []; let { year, month } = first;
  while (year < last.year || (year === last.year && month <= last.month)) {
    out.push({ year, month, ...periodBounds(year, month) });
    month += 1; if (month > 12) { month = 1; year += 1; }
  }
  return out;
}
const iso = d => new Date(d).toISOString().slice(0, 10);
const weekdaysIn = (from, to) => { let n = 0; for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86400000) { const w = new Date(t).getUTCDay(); if (w >= 1 && w <= 5) n++; } return n; };
/**
 * Months of work in `year` counted under Điều 66 NĐ 145/2020: a month counts when the days employed cover at least half of the
 * month's normal working days (Monday–Friday used as the normal week here).
 */
export function workedMonthsInYear(employee, year, asOf = null) {
  const start = [`${year}-01-01`, employee.hired_on].filter(Boolean).sort().at(-1);
  const end = [`${year}-12-31`, employee.resigned_on, asOf].filter(Boolean).sort()[0];
  if (end < start) return 0;
  let months = 0;
  for (let m = 1; m <= 12; m++) {
    const ms = `${year}-${String(m).padStart(2, '0')}-01`, me = iso(Date.UTC(year, m, 0));
    if (me < start || ms > end) continue;
    const total = weekdaysIn(ms, me), worked = weekdaysIn(ms < start ? start : ms, me > end ? end : me);
    if (worked * 2 >= total) months++;
  }
  return months;
}
/**
 * Annual leave days for `year` (Điều 113, 114 BLLĐ 2019; Điều 66 NĐ 145/2020):
 *  - full entitlement = 12/14/16 days by job group (HR records annual_leave_base) + 1 day per 5 full years of service
 *    (seniority counted at 1 January of the year);
 *  - fewer than 12 months of work in the year (joined or left during the year): entitlement / 12 × months worked,
 *    rounded to whole days with .5 and above rounded up.
 * Returns the number of days; `annualLeaveDetail` returns the parts.
 */
export function annualLeaveDetail(employee, year, base = [12, 14, 16].includes(Number(employee.annual_leave_base)) ? Number(employee.annual_leave_base) : 12) {
  // full calendar years of service on 1 January (hired 01/01/2022 → 5 years on 01/01/2027; a day count / 365.25 loses leap days)
  const h = String(employee.hired_on ?? '').slice(0, 10);
  const years = h ? Math.max(0, year - Number(h.slice(0, 4)) - (h.slice(5) > '01-01' ? 1 : 0)) : 0;
  const seniority = Math.floor(years / 5), full = base + seniority;
  const months = employee.hired_on || employee.resigned_on ? workedMonthsInYear(employee, year) : 12;
  const total = months >= 12 ? full : Math.floor(full / 12 * months + 0.5 + 1e-9);
  return { base, seniority, full, months, total, prorated: months < 12 };
}
export function annualLeaveEntitlement(employee, year, base) {
  return annualLeaveDetail(employee, year, base).total;
}

/**
 * Ensure every period from the earliest known one up to the period containing `asOf` exists.
 * Safe to run repeatedly; existing periods, holidays and balances are left untouched.
 */
export async function ensurePeriods(asOf, { firstPeriod = periodKeyOf(PROJECT_START), openLeaveBalances = true } = {}) {
  const [periods, holidays, balances, employees, contracts, policies] = await Promise.all(['periods', 'holidays', 'leave_balance', 'employees', 'contracts', 'policies'].map(all));
  const target = periodKeyOf(asOf);
  const earliest = periods.length ? periods.slice().sort((a, b) => a.year - b.year || a.month - b.month)[0] : firstPeriod;
  const wanted = periodsBetween({ year: earliest.year, month: earliest.month }, target);
  const created = [];
  for (const p of wanted) {
    if (periods.some(x => x.year === p.year && x.month === p.month)) continue;
    created.push(await insert('periods', { ...p, status: 'open', confirmed_departments: [] }));
  }
  const years = [...new Set(wanted.flatMap(p => [Number(p.start.slice(0, 4)), Number(p.end.slice(0, 4))]))];
  const holidayRows = [];
  const warnings = [];
  for (const y of years) {
    for (const [md, name, decision_ref, fromYear] of FIXED_HOLIDAYS) {
      const day = `${y}-${md}`;
      if (fromYear && y < fromYear) continue;
      if (!holidays.some(h => h.day === day)) holidayRows.push({ day, name, kind: 'national', decision_ref, source: 'fixed_date' });
    }
    const count = holidays.filter(h => h.kind === 'national' && String(h.day).startsWith(String(y))).length + holidayRows.filter(h => h.day.startsWith(String(y))).length;
    if (count < requiredHolidayCount(y)) warnings.push({ code: 'holiday_calendar_incomplete', year: y, recorded: count,
      message: `Lịch nghỉ lễ ${y} mới có ${count}/${requiredHolidayCount(y)} ngày; HR cần nhập Tết Âm lịch, Giỗ Tổ và ngày nghỉ Quốc khánh theo thông báo của Chính phủ` });
  }
  const insertedHolidays = holidayRows.length ? await bulk('holidays', holidayRows) : [];
  const balanceRows = [];
  const current0 = wanted.at(-1);
  const balanceYears = openLeaveBalances && current0 ? [...new Set([Number(current0.start.slice(0, 4)), Number(current0.end.slice(0, 4))])] : [];
  for (const y of balanceYears) for (const e of employees.filter(e => e.status === 'active' && (!e.hired_on || e.hired_on <= `${y}-12-31`))) {
    if (!balances.some(b => b.employee_id === e.id && Number(b.year) === y)) { const total = annualLeaveEntitlement(e, y); balanceRows.push({ employee_id: e.id, year: y, total, used: 0, remaining: total, opened_by: 'period-open' }); }
  }
  const insertedBalances = balanceRows.length ? await bulk('leave_balance', balanceRows) : [];
  const current = wanted.at(-1);
  if (current) {
    for (const kind of ['config', 'tax', 'insurance', 'minimum_wage']) {
      const p = selectEffectivePolicy(policies, kind, current.end);
      if (!p) warnings.push({ code: 'policy_missing', kind, message: `Chưa có chính sách ${kind} hiệu lực đến ${current.end}` });
      else if (kind !== 'config' && p.is_verified !== true) warnings.push({ code: 'policy_unverified', kind, version: p.version ?? null, message: `Chính sách ${kind} phiên bản ${p.version ?? '?'} chưa được xác minh pháp lý` });
    }
    const expiring = contracts.filter(c => c.status !== 'terminated' && c.end_date && c.end_date >= current.start && c.end_date <= current.end
      && !contracts.some(n => n.employee_id === c.employee_id && n.id !== c.id && n.start_date > c.end_date));
    if (expiring.length) warnings.push({ code: 'contracts_expiring', count: expiring.length, contract_ids: expiring.map(c => c.id), message: `${expiring.length} hợp đồng hết hạn trong kỳ ${current.month}/${current.year} chưa có hợp đồng kế tiếp` });
  }
  return { created: created.map(p => ({ id: p.id, year: p.year, month: p.month, start: p.start, end: p.end })), holidays_added: insertedHolidays.length,
    leave_balances_opened: insertedBalances.length, current: current ? { year: current.year, month: current.month } : null, warnings };
}
