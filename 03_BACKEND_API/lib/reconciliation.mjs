// data reconciliation per payroll period and employee across modules. Read-only; never writes or
// "fixes" data. Each exception names the employee, the module and the reason so it can be explained or corrected
// through the normal approval flows.
import { periodBounds, beforeProjectStart } from './auth.mjs';
import { scheduledDates } from './calculations/work-calendar.mjs';
import { selectEffectivePolicy } from './payroll.mjs';
import { contractLastDate } from './validation/contract.mjs';

const eligible = c => c.status !== 'terminated' || !!c.terminated_on;
const activeOn = (list, d) => list.find(c => eligible(c) && c.start_date <= d && (!contractLastDate(c) || contractLastDate(c) >= d));
const key = (e, d) => `${e}:${d}`;

export function buildReconciliation({ year, lastDay, employees, contracts, attendance, assignments, leaves, overtime, shiftChanges, adjustments, runs, items, payslips, periods, holidays, policies }) {
  const byEmp = (rows) => Map.groupBy(rows, r => r.employee_id);
  const C = byEmp(contracts), A = byEmp(attendance), S = byEmp(assignments), L = byEmp(leaves.filter(l => l.status === 'approved'));
  const attKey = new Set(attendance.map(a => key(a.employee_id, a.work_date)));
  const asgByKey = new Map(assignments.map(a => [key(a.employee_id, a.work_date), a]));
  const paidHolidays = holidays.filter(h => ['national', 'compensatory'].includes(h.kind ?? 'national'));
  const holidaySet = new Set(paidHolidays.map(h => h.day));
  const months = [], exceptions = [];
  const add = (month, e, module, issue, detail = {}) => exceptions.push({ month, employee_code: e?.code ?? null, employee_id: e?.id ?? null, module, issue, ...detail });
  for (let m = 1; m <= 12; m++) {
    if (beforeProjectStart(year, m)) continue; // no data before the project start date (01/07/2026)
    const b = periodBounds(year, m); if (b.start > lastDay) break;
    const end = b.end < lastDay ? b.end : lastDay, month = `${year}-${String(m).padStart(2, '0')}`;
    const p = periods.find(x => x.year === year && x.month === m);
    const config = selectEffectivePolicy(policies, 'config', b.end) ?? {};
    const inP = d => d >= b.start && d <= end;
    const live = runs.filter(r => r.year === year && r.month === m && r.status !== 'rejected');
    const liveIds = new Set(live.map(r => r.id)), pubIds = new Set(live.filter(r => r.status === 'published').map(r => r.id));
    const lines = items.filter(i => liveIds.has(i.run_id)), linesByEmp = byEmp(lines);
    const slipItem = new Set(payslips.map(s => s.payroll_item_id));
    const row = { month, period: { start: b.start, end: b.end, status: p?.status ?? 'missing' }, employees: 0, attendance: { expected: 0, actual: 0, missing: 0, unscheduled: 0 },
      assignments: { expected: 0, actual: 0 }, leave_days: { approved: 0, in_timesheet: 0 }, overtime: { approved_hours: 0, paid_hours: 0 }, shift_changes: { approved: 0, applied: 0 },
      adjustments: { amount: 0, paid: 0 }, payroll: { expected_lines: 0, lines: lines.length, runs: live.map(r => ({ id: r.id, kind: r.run_kind ?? 'regular', status: r.status })) }, payslips: { expected: 0, actual: 0 }, explanations: 0 };
    if (!p) add(month, null, 'period', 'period_missing');
    for (const e of employees) {
      const own = C.get(e.id) ?? [];
      const employed = (!e.hired_on || e.hired_on <= end) && (!e.resigned_on || e.resigned_on >= b.start);
      if (!employed) continue;
      row.employees++;
      const from = [b.start, e.hired_on].filter(Boolean).sort().at(-1), to = [end, e.resigned_on].filter(Boolean).sort()[0];
      const contract = activeOn(own, to) ?? activeOn(own, from);
      const ownAtt = (A.get(e.id) ?? []).filter(a => inP(a.work_date));
      const paidHolidayKeys = new Set(ownAtt.filter(a => a.status === 'leave' && Number(a.work_day) > 0).map(a => key(e.id, a.work_date)));
      const sched = from <= to ? scheduledDates({ employee: e, contract, config, start: from, end: to, assignments: S.get(e.id) ?? [], holidays: paidHolidays, paidHolidayKeys }) : [];
      for (const d of sched) {
        if (own.length && !activeOn(own, d)) { add(month, e, 'contract', 'no_active_contract', { date: d }); continue; }
        row.attendance.expected++;
        if (attKey.has(key(e.id, d))) row.attendance.actual++;
        else if (!holidaySet.has(d) || e.block === 'production') { row.attendance.missing++; add(month, e, 'attendance', 'missing_attendance', { date: d }); }
      }
      const schedSet = new Set(sched);
      for (const a of ownAtt) if (!schedSet.has(a.work_date)) row.attendance.unscheduled++; // e.g. approved weekend work: explained, not an error
      const approvedOT = overtime.filter(o => o.employee_id === e.id && o.status === 'approved' && inP(o.work_date));
      const restOTDates = new Set(approvedOT.filter(o => ['weekly_off','holiday'].includes(o.day_type)).map(o => o.shift_work_date ?? o.work_date));
      if (e.block === 'production') for (const a of ownAtt.filter(a => a.status !== 'leave' && !holidaySet.has(a.work_date) &&
        !(a.rest_day_type && restOTDates.has(a.work_date)))) {
        row.assignments.expected++;
        if (asgByKey.has(key(e.id, a.work_date))) row.assignments.actual++; else add(month, e, 'assignments', 'attendance_without_roster', { date: a.work_date });
      }
      for (const l of (L.get(e.id) ?? []).filter(l => ['annual', 'sick', 'unpaid', 'maternity'].includes(l.kind) && l.start_date <= end && l.end_date >= b.start)) {
        for (let t = Date.parse(l.start_date); t <= Date.parse(l.end_date); t += 86400000) {
          const d = new Date(t).toISOString().slice(0, 10); if (!inP(d) || !schedSet.has(d) || holidaySet.has(d)) continue;
          row.leave_days.approved++;
          const a = ownAtt.find(x => x.work_date === d);
          if (a?.status === 'leave') row.leave_days.in_timesheet++; else add(month, e, 'leave', 'approved_leave_not_in_timesheet', { date: d, leave_code: l.code });
        }
      }
      row.explanations += (L.get(e.id) ?? []).filter(l => l.kind === 'explanation' && inP(l.start_date)).length;
      const empLines = linesByEmp.get(e.id) ?? [];
      const otHours = Math.round(approvedOT.reduce((h, o) => h + Number(o.minutes || 0) / 60, 0) * 100) / 100;
      row.overtime.approved_hours += otHours;
      const paidOT = Math.round(empLines.reduce((h, i) => h + Number(i.ot_hours || 0), 0) * 100) / 100;
      row.overtime.paid_hours += paidOT;
      const adj = adjustments.filter(a => a.employee_id === e.id && Number(a.year) === year && Number(a.month) === m).reduce((s, a) => s + Number(a.amount || 0), 0);
      const adjPaid = empLines.reduce((s, i) => s + Number(i.snapshot?.income?.bonus || 0) + Number(i.snapshot?.income?.back_pay || 0) + Number(i.snapshot?.income?.other_allowance || 0), 0);
      row.adjustments.amount += adj; row.adjustments.paid += adjPaid;
      const closed = b.end < lastDay;
      if (closed && live.length) {
        const hasBasis = ownAtt.some(a => Number(a.work_day) > 0) || approvedOT.length || adj;
        if (hasBasis) { row.payroll.expected_lines++; if (!empLines.length) add(month, e, 'payroll', 'missing_payroll_line'); }
        else if (empLines.some(i => Number(i.gross) > 0 && i.snapshot?.row_kind !== 'settlement_only')) add(month, e, 'payroll', 'line_without_basis');
        if (empLines.length && Math.abs(otHours - paidOT) > 0.01) add(month, e, 'overtime', 'ot_hours_mismatch', { approved: otHours, paid: paidOT });
        if (empLines.length && adj !== adjPaid) add(month, e, 'adjustments', 'adjustment_mismatch', { recorded: adj, paid: adjPaid });
      }
      for (const i of empLines.filter(i => pubIds.has(i.run_id))) { row.payslips.expected++; if (slipItem.has(i.id)) row.payslips.actual++; else add(month, e, 'payslips', 'missing_payslip', { payroll_item_id: i.id }); }
    }
    for (const c of shiftChanges.filter(c => c.status === 'approved' && inP(c.work_date))) {
      row.shift_changes.approved++;
      const a = asgByKey.get(key(c.employee_id, c.work_date));
      if (a && Number(a.shift_id) === Number(c.requested_shift_id)) row.shift_changes.applied++;
      else add(month, employees.find(e => e.id === c.employee_id), 'shift_changes', 'approved_change_not_in_roster', { date: c.work_date, code: c.code });
    }
    row.overtime.approved_hours = Math.round(row.overtime.approved_hours * 100) / 100; row.overtime.paid_hours = Math.round(row.overtime.paid_hours * 100) / 100;
    months.push(row);
  }
  const byIssue = {}; for (const x of exceptions) byIssue[x.issue] = (byIssue[x.issue] ?? 0) + 1;
  return { year, last_day: lastDay, months, exceptions, summary: { exceptions: exceptions.length, by_issue: byIssue } };
}
