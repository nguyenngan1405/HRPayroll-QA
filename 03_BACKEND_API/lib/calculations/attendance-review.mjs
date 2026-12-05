import { officeWorkDays, weekday } from './work-calendar.mjs';
import { paidWorkFraction } from './wage.mjs';
import { contractLastDate } from '../validation/contract.mjs';

const NON_WORK_STATUSES = new Set(['leave', 'absent', 'off', 'missing_out']);
const roundDays = days => Math.round(days * 100) / 100;

export function reviewAttendance({employee, dates, attendance, assignments, contracts, config, holidays, includeDays}) {
  const byDate = Map.groupBy(attendance, record => record.work_date);
  const roster = new Map(assignments.map(assignment => [assignment.work_date, assignment.shift]));
  const activeContracts = contracts
    .filter(contract => contract.status !== 'terminated' || contract.terminated_on)
    .sort((a,b) => b.start_date.localeCompare(a.start_date));
  const days = dates.map(date => {
    const records = byDate.get(date) ?? [];
    const record = records[0];
    const shift = roster.get(date);
    const contract = activeContracts.find(c => c.start_date <= date && (!contractLastDate(c) || contractLastDate(c) >= date));
    const employed = (!employee.hired_on || employee.hired_on <= date) && (!employee.resigned_on || employee.resigned_on >= date) &&
      (!activeContracts.length || !!contract);
    const fixedWeek = contract?.work_days || (employee.block !== 'production' && (contract?.work_type ?? employee.work_type) !== 'part_time');
    const isHoliday = holidays.some(h => h.day === date && (!h.applies_to || h.applies_to === 'all' || h.applies_to === employee.block));
    const rostered = !!shift && shift !== 'OFF';
    const paidHolidayRecord = isHoliday && record?.status === 'leave' && paidWorkFraction(record) > 0;
    // Old production periods can lack some assignments. A named shift on the timesheet
    // supplies evidence for that date only, and an explicit rostered rest day takes priority.
    const inferred = employed && !fixedWeek && !shift && !!record?.shift &&
      record.shift !== 'OFF' && record.status !== 'off' && !record.rest_day_type;
    const planned = employed && (shift ? rostered : fixedWeek
      ? officeWorkDays(config, contract).has(weekday(date))
      : rostered || (!shift && paidHolidayRecord) || inferred);
    const paidHoliday = planned && isHoliday && !record;
    const credit = paidHoliday ? 1 : records.reduce((sum,row) => sum + paidWorkFraction(row),0);
    const worked = Math.min(1, records.reduce((sum,row) =>
      sum + (row.rest_day_type || NON_WORK_STATUSES.has(row.status) ? 0 : paidWorkFraction(row)),0));
    const scheduleUnknown = employed && !fixedWeek && !shift && !planned;
    return {
      date, planned, inferred, credit, worked, scheduleUnknown,
      shift: record?.shift ?? (rostered ? shift : null),
      check_in: record?.check_in ?? null, check_out: record?.check_out ?? null,
      status: record?.rest_day_type && record.check_out ? 'overtime_only' :
        paidHoliday || (isHoliday && record?.status === 'leave') ? 'holiday' : record?.status ??
        (!employed ? 'outside_employment' : scheduleUnknown ? 'unknown_schedule' : planned ? 'unrecorded' : 'off'),
    };
  });
  const hasSchedule = roster.size > 0 || days.some(day => day.planned) || !days.some(day => day.scheduleUnknown);
  const planned = days.filter(day => day.planned);
  const unrecorded = planned.filter(day => day.status === 'unrecorded' || day.status === 'missing_out').length;
  const missing = roundDays(planned.reduce((sum,day) => sum + Math.max(0,1-day.credit),0));
  return {
    scheduled_days: hasSchedule ? planned.length : null,
    inferred_days: planned.filter(day => day.inferred).length,
    worked_days: roundDays(days.reduce((sum,day) => sum + day.worked,0)),
    overtime_only_days: days.filter(day => day.status === 'overtime_only' && day.check_in && day.check_out).length,
    presence_days: days.filter(day => day.worked > 0 || (day.status === 'overtime_only' && day.check_in && day.check_out)).length,
    credited_days: roundDays(days.reduce((sum,day) => sum + day.credit,0)),
    missing_days: hasSchedule ? missing : null,
    status: !hasSchedule ? 'unknown_schedule' : !planned.length ? 'no_scheduled_days' : unrecorded ? 'review' : missing > 0 ? 'short' : 'full',
    ...(includeDays ? {days:days.map(({date,planned,inferred,credit,worked,shift,check_in,check_out,status}) =>
      ({date,planned,inferred,credit:roundDays(credit),worked:roundDays(worked),shift,check_in,check_out,status}))} : {}),
  };
}

