// Termination settlement estimate (pure): unused annual leave payout and severance allowance.
//  - Unused annual leave is paid (khoản 3 Điều 113 BLLĐ 2019). Daily rate = contract salary of the month before the
//    termination month / normal working days of that month (khoản 3 Điều 67 NĐ 145/2020). This pay is exempt from PIT
//    within the legal rate (khoản 2 Điều 26 NĐ 253/2026/NĐ-CP).
//  - Severance allowance (Điều 46 BLLĐ 2019): for an employee with 12 months or more of regular work, half a month's
//    average salary of the 6 months before termination per year of work, counting only time NOT covered by unemployment
//    insurance; a remainder up to 6 months counts as half a year, more than 6 months as a full year (Điều 8 NĐ 145/2020).
//    Not payable when the employee is entitled to retire or quits without a legal basis (khoản 1 Điều 46).
import { annualLeaveDetail } from '../periods.mjs';

const addMonths = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCMonth(t.getUTCMonth() + n); return t.toISOString().slice(0, 10); };
const monthsBetween = (a, b) => { // whole months from a to b (inclusive of b's day)
  if (!a || !b || b < a) return 0;
  const da = new Date(a + 'T00:00:00Z'), db = new Date(b + 'T00:00:00Z');
  // the day after b, so that 01/01 → 31/12 is 12 months
  const nb = new Date(db.getTime() + 86400000);
  let m = (nb.getUTCFullYear() - da.getUTCFullYear()) * 12 + nb.getUTCMonth() - da.getUTCMonth();
  if (nb.getUTCDate() < da.getUTCDate()) m--;
  return Math.max(0, m);
};
const lastDay = c => c.terminated_on ?? c.end_date ?? null;
const covers = (c, d) => c.start_date <= d && (!lastDay(c) || lastDay(c) >= d);

export function settlementEstimate({ employee, contracts, leaves, terminationDate, reason = 'resign_with_notice' }) {
  const date = terminationDate;
  const year = Number(date.slice(0, 4));
  const ent = annualLeaveDetail({ ...employee, resigned_on: date }, year);
  const used = leaves.filter(l => l.employee_id === employee.id && l.kind === 'annual' && l.status === 'approved' && l.start_date.slice(0, 4) === String(year) && l.start_date <= date)
    .reduce((n, l) => n + Number(l.days || 0), 0);
  const unused = Math.max(0, ent.total - used);
  // previous month salary and normal working days
  const prevEnd = new Date(Date.UTC(year, Number(date.slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);
  const prevStart = prevEnd.slice(0, 8) + '01';
  const own = contracts.filter(c => c.employee_id === employee.id).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const prevContract = own.filter(c => covers(c, prevEnd)).at(-1) ?? own.filter(c => covers(c, date)).at(-1) ?? own.at(-1) ?? null;
  const week = employee.block === 'production' ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
  let normalDays = 0; for (let t = Date.parse(prevStart + 'T00:00:00Z'); t <= Date.parse(prevEnd + 'T00:00:00Z'); t += 86400000) if (week.includes(new Date(t).getUTCDay())) normalDays++;
  // contract salary per month: monthly contracts as written; daily / hourly contracts (part-time) converted with the
  // agreed hours per day and the normal working days of the month (otherwise an hourly worker's leave would be paid 0)
  const perMonth = c => { if (!c) return 0; const v = Number(c.salary ?? 0), unit = c.pay_unit ?? 'month';
    if (unit === 'month') return v; if (unit === 'day') return v * normalDays;
    if (unit === 'hour') return v * Number(c.daily_schedule_hours || c.extra?.daily_schedule_hours || 8) * normalDays; return 0; };
  const monthSalary = perMonth(prevContract);
  const daily = normalDays ? monthSalary / normalDays : 0;
  const leavePay = Math.round(daily * unused);
  // severance: total work time and time covered by unemployment insurance (contracts of at least 1 month, not probation)
  const start = employee.hired_on ?? own[0]?.start_date ?? date;
  const totalMonths = monthsBetween(start, date);
  let uncoveredMonths = 0;
  for (const c of own) {
    if (c.start_date > date) continue;
    const end = [lastDay(c) ?? date, date].sort()[0];
    const m = monthsBetween(c.start_date, end);
    const insured = c.kind !== 'probation' && !c.is_seasonal && (c.kind === 'indefinite' || monthsBetween(c.start_date, lastDay(c) ?? date) >= 1);
    if (!insured) uncoveredMonths += m;
  }
  const excluded = ['retirement', 'unlawful_resign'].includes(reason);
  const eligible = totalMonths >= 12 && !excluded;
  const years = uncoveredMonths <= 0 ? 0 : Math.floor(uncoveredMonths / 12) + (uncoveredMonths % 12 === 0 ? 0 : uncoveredMonths % 12 <= 6 ? 0.5 : 1);
  // average contract salary of the 6 months before termination
  const sample = [1, 2, 3, 4, 5, 6].map(k => addMonths(date, -k)).map(d => own.filter(c => covers(c, d)).at(-1)).filter(Boolean).map(perMonth);
  const avg = sample.length ? sample.reduce((a, b) => a + b, 0) / sample.length : monthSalary;
  const severance = eligible ? Math.round(avg / 2 * years) : 0;
  return {
    termination_date: date, year,
    annual_leave: { ...ent, used, unused, previous_month: prevStart.slice(0, 7), contract_salary: monthSalary, normal_days: normalDays, daily_rate: Math.round(daily), payout: leavePay,
      tax: 'Miễn thuế TNCN trong mức luật định (khoản 2 Điều 26 NĐ 253/2026/NĐ-CP)' },
    severance: { eligible, reason, total_months: totalMonths, months_without_unemployment_insurance: uncoveredMonths, years, average_salary: Math.round(avg), amount: severance,
      basis: 'Điều 46 BLLĐ 2019; Điều 8 NĐ 145/2020/NĐ-CP' },
    total: leavePay + severance,
    note: 'Ước tính để HR và Kế toán đối chiếu; chưa gồm lương những ngày làm việc cuối và các khoản thỏa thuận khác. Thời hạn thanh toán: 14 ngày làm việc kể từ ngày chấm dứt (Điều 48 BLLĐ).',
  };
}
