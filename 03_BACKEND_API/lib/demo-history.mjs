//  demo history generator. DEMO ENVIRONMENT ONLY (HRPAYROLL_ENVIRONMENT=demo).
// - Never writes attendance for today or the future (only days strictly before asOf).
// - Existing records always win; repeated runs add only what is missing (idempotent).
// - A LOCKED period with missing days is repaired through the same request -> approval -> apply flow
//   as production (period_adjustments), never by editing locked rows.
// - Published payroll is never modified and no supplementary run is created (feature removed):
//   employees missing from a published run are only REPORTED for manual review.
import { today, fail, PROJECT_START } from './auth.mjs';
import { all, bulk, insert, update, applyPeriodAdjustment, select } from './db.mjs';
import { calculatePeriodPayroll, employeesNeedingLine } from './calculations/period-payroll.mjs';
import { isCalendarDate } from './validation/date.mjs';
import { missingRows, missingPublishedSlips } from './calculations/history-repair.mjs';
import { demoLateRows } from './calculations/demo-late.mjs';
import { measureWork, minutes, nightMinutes } from './calculations/work-time.mjs';
import { eachDate, officeWorkDays, weekday } from './calculations/work-calendar.mjs';
import { validateContract } from './validation/contract.mjs';
import { ensurePeriods } from './periods.mjs';
import { addDays } from './http-helpers.mjs';

export function assertDemoEnvironment() {
  if (process.env.HRPAYROLL_ENVIRONMENT !== 'demo') fail(403, 'Chỉ sinh dữ liệu mô phỏng khi HRPAYROLL_ENVIRONMENT=demo; hệ thống thật chỉ mở kỳ và ghi nhận nghiệp vụ thực');
}


const dayMs = 86400000;
// dữ liệu dự án từ 01/07/2026. Ngày lễ trong phạm vi: Quốc khánh 02/09 + 01/09 (phương án doanh nghiệp chọn theo
// Thông báo 9441/TB-BNV, thông báo nội bộ trước 30 ngày) và 24/11 Ngày Văn hóa Việt Nam (NQ 28/2026/QH16).
const holidays = [
  ['2026-09-01', 'Nghỉ Quốc khánh (phương án 01/09)', 'TB 9441/TB-BNV; TB nội bộ DEMO-01/2026'], ['2026-09-02', 'Quốc khánh', 'BLLĐ 2019 Điều 112'],
  ['2026-11-24', 'Ngày Văn hóa Việt Nam', 'NQ 28/2026/QH16 khoản 1 Điều 2']
];

function demoContracts(employees) {
  return employees.flatMap((employee, i) => {
    const base = {employee_id:employee.id, contract_no:'DEMO-'+employee.code,
      minimum_wage_region:employee.minimum_wage_region, status:'active', start_date:'2025-01-01',
      pay_unit:'month', salary:employee.base_salary, work_type:employee.work_type};
    if (i>=190 && i<195) return [
      {...base,kind:'probation',start_date:'2026-07-01',end_date:'2026-07-30',probation_grade:'degree',
        official_salary:base.salary,salary:Math.round(base.salary*.85)},
      {...base,contract_no:base.contract_no+'-LD',kind:'fixed_term',start_date:'2026-07-31',end_date:'2027-12-31'}
    ];
    if (i===195) return [{...base,kind:'fixed_term',start_date:'2026-09-01',end_date:'2026-10-31'}];
    if (i===196) return [{...base,kind:'fixed_term',is_seasonal:true,start_date:'2026-08-03',end_date:'2026-08-21'}];
    if (i===197) return [{...base,kind:'fixed_term',start_date:'2026-05-01',end_date:'2027-04-30',
      work_type:'part_time',work_days:[1,2,3,4,5],daily_schedule_hours:4,pay_unit:'hour',salary:35000,insurance_salary:3500000}];
    if (i===198) return [{...base,kind:'fixed_term',start_date:'2026-06-01',end_date:'2027-05-31',
      work_type:'part_time',work_days:[1,2,3,4,5],daily_schedule_hours:4,pay_unit:'hour',salary:30000,insurance_salary:1800000}];
    if (i===199) return [{...base,kind:'indefinite',end_date:null,status:'terminated',terminated_on:'2026-08-12'}];
    if (i===40) return [{...base,kind:'fixed_term',end_date:'2026-08-12'},
      {...base,contract_no:base.contract_no+'-LD',kind:'indefinite',start_date:'2026-08-13',salary:base.salary+3000000}];
    // Contract allowances (monthly): lunch (not insurable) for every 5th office employee, responsibility (insurable) for team leads.
    const allowances = employee.block==='office'&&i%5===1 ? [{name:'Phụ cấp ăn trưa',amount:730000,insurable:false,meal:true}]
      : i%25===3 ? [{name:'Phụ cấp trách nhiệm',amount:500000,insurable:true}] : undefined;
    return i%4===0 ? [{...base,kind:'fixed_term',end_date:'2027-12-31',allowances}] : [{...base,kind:'indefinite',end_date:null,allowances}];
  });
}


async function saveBatches(table, rows) {
  const saved = [];
  for (let i=0; i<rows.length; i+=500) saved.push(...await bulk(table, rows.slice(i,i+500)));
  return saved;
}
const employeeDay = r => `${r.employee_id}:${r.work_date}`;

// Seeded ordering gives different work patterns per employee and period while keeping demo repair reproducible.
function score(key) {
  let value=2166136261;
  for(const ch of key)value=Math.imul(value^ch.charCodeAt(0),16777619);
  return (value^(value>>>16))>>>0;
}
const clock = minute => `${String(Math.floor(minute%1440/60)).padStart(2,'0')}:${String(minute%60).padStart(2,'0')}`;
function scheduledAbsences({employee,dates,period,contracts,holidayDays,officeDays}) {
  const key=`${employee.code}:${period.year}-${period.month}`;
  const eligible=dates.filter(day=>{
    const active=contracts.find(c=>c.start_date<=day&&(!c.end_date||c.end_date>=day)&&(!c.terminated_on||c.terminated_on>=day));
    const office=employee.block==='office'||(active?.work_type??employee.work_type)==='part_time';
    return active&&day>=(employee.hired_on??day)&&day<=(employee.resigned_on??day)&&!holidayDays.has(day)&&
      (office?officeDays.has(weekday(day)):weekday(day)!==0);
  });
  const maxDays=Math.min(4,Math.max(0,eligible.length-(employee.block==='production'?22:17)));
  const count=score(key+':count')%(maxDays+1);
  const missed=eligible.map(day=>[day,score(key+':'+day)]).sort((a,b)=>a[1]-b[1]).slice(0,count);
  return new Map(missed.map(([day],i)=>[day,i===0&&score(key+':leave')%3===0?'annual':'unpaid']));
}

/** Deterministic demo records for one period, limited to days <= lastDay. */
export function generatePeriod({period, lastDay, employees, contractsByEmployee, holidayDays, shiftByCode, account, supervisor, closed, resume, calendarModel, officeDays, demoConfig}) {
  const attendance=[], overtime=[], overtimePlans=[], assignments=[], leaveRequests=[], shiftChanges=[], annual=[];
  const allDates=calendarModel?eachDate(period.start,period.end):[];
  const sundays=allDates.filter(day=>weekday(day)===0);
  const leaves=calendarModel?new Map(employees.map(employee=>[employee.id,scheduledAbsences({
    employee,dates:allDates,period,contracts:contractsByEmployee.get(employee.id)??[],holidayDays,officeDays,
  })])):null;
  const recordOvertime=(employee,work_date,start,end,day_type,manager)=>{
    const minutesWorked=end-start;
    overtimePlans.push({employee_id:employee.id,work_date,start_time:clock(start),end_time:clock(end),
      hours:minutesWorked/60,status:'planned',created_by:manager.id,reason:'Phân công tăng ca (demo)'});
    overtime.push({employee_id:employee.id,work_date,minutes:minutesWorked,night_minutes:nightMinutes(start,end),
      day_type,status:'approved',approved_by:manager.id,approval_ref:'DEMO-OT-'+work_date,reason:'Tăng ca đã duyệt (demo)'});
  };
  for (let stamp=Date.parse(period.start); stamp<=Date.parse(period.end)&&stamp<=Date.parse(lastDay); stamp+=dayMs) {
    const date=new Date(stamp);
    const work_date=date.toISOString().slice(0,10);
    const weekday=date.getUTCDay();
    for (const [i,employee] of employees.entries()) {
      const active=(contractsByEmployee.get(employee.id)??[]).filter(c=>c.start_date<=work_date
        && (!c.end_date||c.end_date>=work_date) && (!c.terminated_on||c.terminated_on>=work_date)).sort((a,b)=>b.start_date.localeCompare(a.start_date))[0];
      if (!active || (employee.hired_on && employee.hired_on>work_date) || (employee.resigned_on && employee.resigned_on<work_date)) continue;
      const partTime=(active.work_type??employee.work_type)==='part_time';
      const office=employee.block==='office'||partTime;
      const crew=(Math.floor(stamp/dayMs)+i)%4;
      const works=calendarModel?(office?officeDays.has(weekday):weekday!==0):(office?weekday>=1&&weekday<=5:crew!==3);
      const holiday=holidayDays.has(work_date);
      const manager=calendarModel?supervisor(employee):{id:account('hr1')};
      if(calendarModel&&!works){
        const restOvertime=!office&&!holiday&&i%3===0&&manager&&
          score(employee.code+':'+period.month+':rest')%4===0&&sundays.slice(1,3).includes(work_date);
        if(restOvertime){
          // CA1 ends at 14:00 on Saturday and starts at 06:00 on Monday.
          // One hour on Sunday afternoon leaves >24h weekly rest and 14h before Monday.
          attendance.push({employee_id:employee.id,work_date,shift:'OT',status:'present',check_in:'15:00',check_out:'16:00',
            worked_hours:1,work_day:0,regular_minutes:0,night_minutes:0,rest_day_type:'weekly_off',locked:closed&&!resume});
          recordOvertime(employee,work_date,900,960,'weekly_off',manager);
        }
        continue;
      }
      if (!works&&!holiday) {
        if(i%41===8&&date.getUTCDate()%7===0) overtime.push({employee_id:employee.id,work_date,minutes:60,night_minutes:0,day_type:'weekly_off',status:'approved',approved_by:account('hr1'),reason:'OT ngày nghỉ (demo)'});
        continue;
      }
      let shift=shiftByCode.get(office?'HC':calendarModel?'CA'+(i%3+1):crew===3?'CA1':'CA'+(crew+1));
      const originalShift=shift;
      const changeDay=calendarModel && weekday===1 && date.getUTCDate()===14 ? 14 : 13;
      const change= !office&&works&&!holiday&&date.getUTCDate()===changeDay&&i%29===0;
      if(!calendarModel&&change&&closed&&i%2===0) shift=shiftByCode.get(shift.code==='CA1'?'CA2':'CA1');
      if(partTime){const hours=Number(active.daily_schedule_hours??(active.pay_unit==='day'?active.normal_hours:undefined)??4); if(!Number.isFinite(hours)||hours<=0||hours>8) throw Error('Giờ part-time không hợp lệ'); const end=480+Math.round(hours*60)+(hours>4?90:0); shift={...shift,end:String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0'),break_minutes:hours>4?90:0};}
      if (works&&!holiday) assignments.push({employee_id:employee.id,work_date,shift_id:shift.id,
        kip:office?null:String(i%4+1),created_by:account('hr1')});
      const base={employee_id:employee.id,work_date,shift:shift.code,deduction_day:0,locked:closed&&!resume};
      const randomLeave=manager?leaves?.get(employee.id)?.get(work_date):null;
      const leave=works&&(holiday||(calendarModel?!!randomLeave:(date.getUTCDate()===14&&i%37===0)||(date.getUTCDate()===16&&i%43===0)));
      const leaveKind=holiday?'holiday':calendarModel?randomLeave:date.getUTCDate()===16?(i%2?'sick':'unpaid'):'annual';
      if (leave) {
        if (!holiday&&!manager){
          attendance.push({...base,work_day:0,status:'absent',worked_hours:0,note:'Vắng mặt (demo)'});
          continue;
        }
        if (!holiday) {
          if(leaveKind==='annual') annual.push({employee_id:employee.id,year:date.getUTCFullYear()});
          leaveRequests.push({code:'DEMO-PHEP-'+employee.code+'-'+work_date,employee_id:employee.id,
            kind:leaveKind,start_date:work_date,end_date:work_date,days:1,status:'approved',approver_id:manager.id,
            reason:'Nghỉ '+leaveKind+' (demo)'});
        }
        const paid=leaveKind==='holiday'||leaveKind==='annual';
        attendance.push({...base,work_day:paid?1:0,status:'leave',leave_kind:leaveKind,worked_hours:0,unpaid:leaveKind==='unpaid',
          paid_minutes:paid?(measureWork(shift,shift.start,shift.end).standard_minutes):0,note:holiday?'Nghỉ lễ có hưởng lương':leaveKind==='annual'?'Nghỉ phép hưởng lương (demo)':leaveKind==='sick'?'Nghỉ ốm - BHXH chi trả (demo)':'Nghỉ không lương (demo)'});
      } else if (!holiday) {

        if(change) {const requested=shiftByCode.get(originalShift.code==='CA1'?'CA2':'CA1'); shiftChanges.push({code:'DEMO-CA-'+employee.code+'-'+work_date,employee_id:employee.id,work_date,current:originalShift.code,requested:requested.code,requested_shift_id:requested.id,reason:'Đổi ca (demo)',status:closed?(shift!==originalShift?'approved':'rejected'):'pending',...(closed?{approved_by:account('hr1'),decided_at:work_date+'T05:00:00+07:00'}:{})});}
        const dayScore=calendarModel?score(employee.code+':'+work_date):0;
        const late=calendarModel?dayScore%67===0:(i+date.getUTCDate())%37===0;
        const early=calendarModel?dayScore%79===0:(i+date.getUTCDate())%43===0;
        const extra=calendarModel&&!partTime&&manager&&weekday!==6&&shift.code!=='CA3'&&
          [4,9,16,22,27].includes(date.getUTCDate())&&dayScore%7===0;
        const lateOffset=office&&!partTime&&calendarModel&&i%5!==0?(i%11===0&&date.getUTCDate()<=8?3:dayScore%13===0?[3,8,45,100][dayScore%4]:0):late?8:0;
        if(office&&!partTime&&lateOffset>90&&manager){
          const status=dayScore%3===0?'approved':dayScore%3===1?'rejected':closed?'rejected':'pending';
          leaveRequests.push({code:'DEMO-GT-'+employee.code+'-'+work_date,employee_id:employee.id,kind:'explanation',start_date:work_date,end_date:work_date,days:1,status,...(status==='pending'?{}:{approver_id:manager.id}),reason:'Giải trình chấm công (demo)'});
        }
        const check_in=clock(minutes(shift.start)+lateOffset);
        const otStart=shift.code==='HC'?1080:minutes(shift.end);
        const otEnd=otStart+(dayScore%2?60:90);
        const check_out=extra?clock(otEnd):early&&office&&!partTime?'17:22':shift.end;
        if(extra)recordOvertime(employee,work_date,otStart,otEnd,'weekday',manager);
        const measured=measureWork(shift,check_in,check_out,lateOffset<=5?0:lateOffset<=30?1:lateOffset<=90?2:3);
        attendance.push({...base,work_day:measured.work_day,status:measured.status,check_in,check_out,regular_minutes:measured.regular_minutes,standard_minutes:measured.standard_minutes,
          worked_hours:calendarModel?measured.worked_hours+(extra?(otEnd-otStart)/60:0):measured.regular_minutes/60,late_minutes:measured.late_minutes,late_level:measured.late_level,early_minutes:measured.early_minutes,night_minutes:measured.night_minutes});
      }
      if (!calendarModel&&((i===10&&holiday)||(i%37===8&&date.getUTCDate()===8&&works&&!holiday&&!leave))) {
        overtime.push({employee_id:employee.id,work_date,minutes:60,night_minutes:shift.code==='CA2'?60:0,
          day_type:holiday?'holiday':'weekday',status:'approved',approved_by:account('hr1'),
          reason:'Tăng ca đã duyệt (demo)'});
      }
      if (!closed&&works&&(!calendarModel||!leave)&&date.getUTCDate()===19&&i<10) {
        leaveRequests.push({code:'DEMO-YC-'+employee.code+'-'+work_date,employee_id:employee.id,
          kind:'unpaid',start_date:work_date,end_date:work_date,days:1,status:i%2?'pending':'rejected',
          reason:'Đơn nghỉ không lương (demo)'});
      }
    }
  }
  const byEmployee=Map.groupBy(attendance,a=>a.employee_id);
  const approved=new Set(leaveRequests.filter(l=>l.kind==='explanation'&&l.status==='approved').map(l=>`${l.employee_id}:${l.start_date}`));
  const normalized=employees.flatMap(e=>demoLateRows((byEmployee.get(e.id)??[]).map(a=>({...a,demo_explanation_approved:approved.has(`${a.employee_id}:${a.work_date}`)})),e,demoConfig).rows.map(({demo_explanation_approved,...a})=>a));
  return {attendance:normalized,overtime,overtimePlans,assignments,leaveRequests,shiftChanges,annual};
}

export async function seedDemoHistory({employees, accounts, departments, shifts, policies, asOf=today(), resume=false}) {
  assertDemoEnvironment();
  if (!isCalendarDate(asOf) || asOf < PROJECT_START || asOf > today()) throw Error('Ngày demo không hợp lệ (dữ liệu dự án bắt đầu từ '+PROJECT_START+')');
  const lastDay = addDays(asOf, -1); // no data for today or the future
  const closed = period => period.end < asOf;
  const sampleContracts=resume?[]:demoContracts(employees);
  for(const contract of sampleContracts)validateContract(contract);
  const contracts = resume ? await all('contracts') : await bulk('contracts', sampleContracts);
  const opened = await ensurePeriods(asOf, {openLeaveBalances:false});
  const oldHolidays=await all('holidays');
  await bulk('holidays', holidays.filter(([day])=>!oldHolidays.some(h=>h.day===day)).map(([day,name,decision_ref])=>({day,name,kind:'national',decision_ref})));
  const holidayRows=(await all('holidays')).filter(h=>h.kind==='national');
  const holidayDays = new Set(holidayRows.map(h=>h.day));
  const shiftByCode = new Map(shifts.map(shift=>[shift.code,shift]));
  const account = username => accounts.find(user=>user.username===username).id;
  const contractsByEmployee = Map.groupBy(contracts, c=>c.employee_id);
  const calendarModel=policies.some(policy=>policy.kind==='config'&&policy.demo_attendance_model==='calendar-schedule');
  const accountEmployee=new Map(employees.map(employee=>[employee.id,employee]));
  const supervisors=Map.groupBy(accounts.filter(user=>['dept_head','foreman'].includes(user.role)),
    user=>accountEmployee.get(user.employee_id)?.department_id);
  const supervisor=employee=>supervisors.get(employee.department_id)?.find(user=>user.employee_id!==employee.id);
  const oldPlans=calendarModel?await all('ot_assignments'):[];
  const otPlanByDay=new Map(oldPlans.map(plan=>[employeeDay(plan),plan.id]));
  const attachPlan=row=>calendarModel?{...row,assignment_id:otPlanByDay.get(employeeDay(row))??null}:row;
  const annualUsed = new Map();
  const annualKey=(id,year)=>`${id}:${year}`;
  let payslips=0, attendanceCount=0;
  const skipped=[], repaired=[], lockedGaps=[], needsReview=[];
  const [oldAttendance,oldAssignments,oldLeave,oldOT,runs,items,slips,oldShiftChanges,adjustments]=
    await Promise.all(['attendance','assignments','leave','overtime','payroll_runs','payroll_items','payslips','shift_changes','payroll_adjustments'].map(all));
  const periods=(await all('periods')).filter(p=>p.start<=lastDay).sort((a,b)=>a.year-b.year||a.month-b.month);
  const publishRun=async(run,rows)=>{
    const saved=await saveBatches('payroll_items',rows.map(row=>({...row,run_id:run.id})));
    const newSlips=await saveBatches('payslips',saved.map(row=>({payroll_item_id:row.id,employee_id:row.employee_id,run_id:run.id,year:run.year,month:run.month})));
    await update('payroll_runs',run.id,{status:'published',approved_by:account('ceo1'),approved_at:new Date().toISOString(),decision_note:'Phát hành mô phỏng (demo)'});
    run.status='published';runs.push(run);items.push(...saved);slips.push(...newSlips);payslips+=saved.length;return saved;
  };
  const priorItemsFor=period=>{const key=r=>r.year*12+r.month,cur=key(period);
    const ids=new Set(runs.filter(r=>key(r)<cur&&key(r)>=cur-13&&['published','approved'].includes(r.status)).map(r=>r.id));return items.filter(i=>ids.has(i.run_id));};
  const calc=(period,extra={})=>calculatePeriodPayroll({employees,attendance:oldAttendance,overtime:oldOT,adjustments,contracts,policies,period,
    assignments:oldAssignments,holidays:holidayRows,leaves:oldLeave,priorItems:priorItemsFor(period),...extra});

  for (const period of periods) {
    const year=period.year;
    const within=d=>d>=period.start&&d<=period.end;
    let locked=period.status==='locked';
    const calendarConfig=policies.filter(p=>p.kind==='config'&&p.effective_from<=period.end&&(!p.effective_to||p.effective_to>=period.end)).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0];
    const gen=generatePeriod({period,lastDay,employees,contractsByEmployee,holidayDays,shiftByCode,account,supervisor,
      closed:closed(period),resume,calendarModel,officeDays:officeWorkDays(calendarConfig),demoConfig:calendarConfig});
    for(const a of gen.annual)annualUsed.set(annualKey(a.employee_id,a.year),(annualUsed.get(annualKey(a.employee_id,a.year))??0)+1);
    const periodAttendance=oldAttendance.filter(r=>within(r.work_date));
    const missingAttendance=missingRows(periodAttendance,gen.attendance,employeeDay);
    const existingDays=new Set(periodAttendance.map(employeeDay));
    const newLeave=missingRows(oldLeave,gen.leaveRequests.filter(r=>!existingDays.has(`${r.employee_id}:${r.start_date}`)),r=>r.code);
    if(locked){
      // Locked period with missing records -> HR request, director approval, single audited apply,
      // one request per module (attendance, roster, OT, shift change). Existing locked rows are never touched.
      const backfill=async(kind,table,rows,existing,reason)=>{
        const missing=missingRows(existing,rows,employeeDay);if(!missing.length)return 0;
        const request=await insert('period_adjustments',{period_id:period.id,kind,status:'pending',reason,
          evidence_ref:`DEMO-DOISOAT-${kind}-${year}-${String(period.month).padStart(2,'0')}`,payload:missing.map(({locked:_l,...r})=>r),requested_by:account('hr1')});
        await update('period_adjustments',request.id,{status:'approved',decided_by:account('ceo1'),decided_at:new Date().toISOString(),decision_note:'Phê duyệt mô phỏng (demo)'});
        const applied=await applyPeriodAdjustment(request.id,account('ceo1'));
        const seen=new Set(existing.map(employeeDay));
        const fresh=(await select(table,{range:{field:'work_date',from:period.start,to:period.end}})).filter(r=>!seen.has(employeeDay(r)));
        lockedGaps.push({year,month:period.month,kind,missing:missing.length,adjustment_id:request.id,applied:applied.inserted});
        return fresh;
      };
      const attFresh=await backfill('attendance_backfill','attendance',gen.attendance,periodAttendance,'Khôi phục ngày công thiếu từ chứng từ chấm công gốc (demo)');
      if(attFresh){oldAttendance.push(...attFresh);attendanceCount+=attFresh.length;}
      const asgFresh=await backfill('assignment_backfill','assignments',gen.assignments,oldAssignments.filter(r=>within(r.work_date)),'Khôi phục lịch phân ca thiếu (demo)');
      if(asgFresh)oldAssignments.push(...asgFresh);
      const otFresh=await backfill('overtime_backfill','overtime',gen.overtime.map(o=>attachPlan({...o,approval_ref:'DEMO-OT-'+o.work_date})),oldOT.filter(r=>within(r.work_date)),'Khôi phục OT đã duyệt thiếu (demo)');
      if(otFresh)oldOT.push(...otFresh);
      const scFresh=await backfill('shift_change_backfill','shift_changes',gen.shiftChanges,oldShiftChanges.filter(r=>within(r.work_date)),'Khôi phục đơn đổi ca thiếu (demo)');
      if(scFresh)oldShiftChanges.push(...scFresh);
      // Leave requests are business documents (not period-guarded): restore the approved ones that are missing.
      const savedLeave=await saveBatches('leave',newLeave.filter(l=>l.status==='approved'));oldLeave.push(...savedLeave);
    } else {
      const newAssignments=missingRows(oldAssignments.filter(r=>within(r.work_date)),gen.assignments,employeeDay);
      const newOT=missingRows(oldOT.filter(r=>within(r.work_date)),gen.overtime.filter(r=>!existingDays.has(employeeDay(r))),employeeDay);
      const newChanges=missingRows(oldShiftChanges,gen.shiftChanges.filter(r=>!existingDays.has(employeeDay(r))),employeeDay);
      oldShiftChanges.push(...await saveBatches('shift_changes',newChanges));
      oldAssignments.push(...await saveBatches('assignments',newAssignments));
      oldLeave.push(...await saveBatches('leave',newLeave));
      oldAttendance.push(...await saveBatches('attendance',missingAttendance));
      for(const plan of await saveBatches('ot_assignments',gen.overtimePlans.filter(p=>!existingDays.has(employeeDay(p))&&!otPlanByDay.has(employeeDay(p)))))
        otPlanByDay.set(employeeDay(plan),plan.id);
      oldOT.push(...await saveBatches('overtime',newOT.map(attachPlan)));
      attendanceCount+=missingAttendance.length;
    }
    if (!closed(period)) continue; // the open period is filled up to yesterday and stays open.
    const regular=runs.find(r=>(r.run_kind??'regular')==='regular'&&r.year===year&&r.month===period.month&&r.status!=='rejected');
    if(regular){
      const missing=missingPublishedSlips(regular,items,slips);
      slips.push(...await saveBatches('payslips',missing));payslips+=missing.length;
      // no supplementary run. A published run is never changed; missing employees are reported for review.
      const missingEmployees=employeesNeedingLine({runs,items,period,attendance:oldAttendance,overtime:oldOT,adjustments});
      const codes=[...missingEmployees].map(id=>employees.find(e=>e.id===id)?.code??String(id));
      if(regular.status==='published'&&codes.length)needsReview.push({year,month:period.month,run_id:regular.id,employees:codes,
        note:'Bảng lương đã phát hành thiếu dòng: không tự sửa, cần đối soát thủ công'});
      repaired.push({year,month:period.month,slips:missing.length,status:regular.status,missingPayrollEmployees:codes});
      continue;
    }
    // No payroll yet for a closed period.
    if(!locked&&[...oldLeave,...oldOT,...oldShiftChanges].some(r=>r.status==='pending'&&within(r.work_date??r.start_date))){skipped.push(`${year}-${period.month}: pending`);continue;}
    const periodRows=oldAttendance.filter(a=>within(a.work_date));
    if(!periodRows.length){skipped.push(`${year}-${period.month}: no attendance`);continue;}
    const proposed=employees.filter(e=>periodRows.some(a=>a.employee_id===e.id&&a.worked_hours>0)).flatMap((e,i)=>i%13===0?[{employee_id:e.id,year,month:period.month,kind:'allowance',amount:250000,note:'DEMO-ALLOWANCE',created_by:account('acc1')}]:i%17===0?[{employee_id:e.id,year,month:period.month,kind:'bonus',amount:500000,note:'DEMO-BONUS',created_by:account('acc1')}]:[]);
    adjustments.push(...await saveBatches('payroll_adjustments',missingRows(adjustments,proposed,r=>`${r.employee_id}:${r.year}:${r.month}:${r.note}`)));
    if(!locked){
      for(const a of oldAttendance)if(within(a.work_date)&&!a.locked){if(resume)await update('attendance',a.id,{locked:true});a.locked=true;}
      await update('periods',period.id,{status:'locked',locked_by:account('hr1'),locked_at:period.end+'T18:00:00+07:00',confirmed_departments:departments.map(d=>d.id)});
      locked=true;
    }
    const rows=calc({...period,payment_date:period.end}).filter(row=>row.gross>0||row.total_deduction!==0);
    if (!rows.length || rows.some(row=>row.errors.length)) throw Error('Dữ liệu lương demo có lỗi kỳ '+period.month+': '+rows.find(r=>r.errors.length)?.errors.join('; '));
    const run=await insert('payroll_runs',{year,month:period.month,status:'calculated',run_kind:'regular',created_by:account('acc1'),payment_date:period.end,demo_estimate:true});
    await publishRun(run,rows);
  }
  return {payslips,attendance:attendanceCount,annualUsed,skipped,repaired,lockedGaps,needsReview,periods_opened:opened.created.length,last_data_day:lastDay};
}
