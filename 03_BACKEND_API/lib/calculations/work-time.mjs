// Local time of the work date. No access to HTTP or storage.
export function minutes(value) {
  const m=/^(\d{2}):(\d{2})$/.exec(value||'');
  if(!m||+m[1]>23||+m[2]>59) throw Object.assign(new Error('Gio cham cong khong hop le'),{status:422});
  return +m[1]*60 + +m[2];
}
export function nightMinutes(start,end) {
  let total=0;
  for(let day=Math.floor(start/1440)-1;day<=Math.floor(end/1440);day++) {
    const a=day*1440+1320,b=(day+1)*1440+360;
    total+=Math.max(0,Math.min(b,end)-Math.max(a,start));
  }
  return total;
}
export function lateLevel(late,graceUsed,limit=3) {
  if(late<=0||(late<=5&&graceUsed<limit))return 0;
  return late<=30?1:late<=90?2:3;
}
export function measureWork(shift,checkIn,checkOut,level=0) {
  const start=minutes(shift.start),end0=minutes(shift.end),end=end0<=start?end0+1440:end0;
  const rawIn=minutes(checkIn),inTime=end>1440&&rawIn<end0?rawIn+1440:rawIn;
  const out0=minutes(checkOut),outTime=end>1440&&out0<inTime?out0+1440:out0;
  if(outTime<inTime)throw Object.assign(new Error('Gio ra truoc gio vao'),{status:422});
  const a=Math.max(start,inTime),b=Math.min(end,outTime);
  const breakLength=shift.block==='office'?Number(shift.break_minutes??90):0;
  // Office break defaults to 12:00-13:30; production continuous shift break counts as work.
  const breakStart=minutes(shift.break_start||'12:00');
  const breakOverlap=Math.max(0,Math.min(b,breakStart+breakLength)-Math.max(a,breakStart));
  const regular=Math.max(0,b-a-breakOverlap),standard=end-start-breakLength;
  const early=Math.max(0,end-outTime),late=Math.max(0,inTime-start);
  const workDay=Math.max(0,Math.min(1,regular/standard));
  return {worked_hours:Math.round(regular/60*100)/100,regular_minutes:regular,standard_minutes:standard,night_minutes:nightMinutes(a,Math.max(a,b))- (breakOverlap&&nightMinutes(breakStart,breakStart+breakLength)?breakOverlap:0),early_minutes:early,late_minutes:late,late_level:level,work_day:Math.round(workDay*100)/100,deduction_day:0,status:late>0?'late':early>0?'early':'present',shiftEnd:end,actualEnd:outTime};
}
