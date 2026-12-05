// Converts contracted pay units to day/hour rates. No I/O.
export function wageRates(base, payUnit, standardDays, normalHours) {
  if (payUnit==='hour') return {daily:base*8,hourly:base};
  if (payUnit==='day') return {daily:base,hourly:base/(normalHours||8)};
  return {daily:base/standardDays,hourly:normalHours?base/normalHours:base/standardDays/8};
}
export function paidWorkFraction(row) {
  if (row.status!=='leave' && Number(row.standard_minutes)>0 && row.regular_minutes!=null) {
    return Math.max(0, Math.min(1, Number(row.regular_minutes)/Number(row.standard_minutes)));
  }
  return Math.max(0, Number(row.work_day||0)-Number(row.deduction_day||0));
}
export function attendanceWage(attendance, rates, payUnit) {
  return attendance.reduce((sum,a)=>{
    const days=paidWorkFraction(a);
    if (payUnit!=='hour') return sum+rates.daily*days;
    const hours=a.status==='leave'?(days<=0?0:a.paid_minutes==null?days*8:Math.max(0,Number(a.paid_minutes))/60):a.regular_minutes!=null?Math.max(0,Number(a.regular_minutes))/60:a.worked_hours==null?days*8:Math.min(8,Math.max(0,Number(a.worked_hours))); // Legacy rows may include OT; ordinary hours capped at 8 until schedule is migrated.
    if (!Number.isFinite(hours)) throw Object.assign(new Error('Số giờ làm việc không hợp lệ'),{status:422});
    return sum+rates.hourly*hours;
  },0);
}
