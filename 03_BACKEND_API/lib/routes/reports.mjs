import { contractAlerts } from '../validation/contract.mjs';
import { all, select, selectReportRows } from '../db.mjs';
import { buildReconciliation } from '../reconciliation.mjs';
import { fail, today, periodBounds } from '../auth.mjs';
import { addDays, summaryPayroll } from '../http-helpers.mjs';

function departmentAt(employee,date){
 const next=(employee.employment_history??[]).filter(event=>event.event==='transfer'&&event.effective_date>date)
   .sort((a,b)=>a.effective_date.localeCompare(b.effective_date))[0];
 return next?.from_department_id??employee.department_id;
}
export default async function handle(ctx) {
 const { path, method, params, user, role, deps, scope, emap }=ctx;
 // Reporting, strictly scoped. No business reports for Admin.
 if(path==='/reports/overview'&&method==='GET'){
  if(['admin','worker','office_staff'].includes(role))fail(403,'Không có quyền xem báo cáo tổng hợp');
  // every figure is scoped to the caller AND to the selected period (?year=&month=&department_id=).
  const payrollVisible=['director','accountant','hr'].includes(role);
  const [runs,periods,contracts]=await selectReportRows([
    ['payroll_runs',payrollVisible?{}:{ids:[]}],['periods',{columns:['year','month','start','end','status']}],
    ['contracts',{columns:['employee_id','status','start_date','end_date','kind','terminated_on','contract_no']}]]);
  const depFilter=params.get('department_id');
  if(depFilter&&!/^\d+$/.test(depFilter))fail(422,'Phòng ban không hợp lệ');
  const inScope=scope.filter(e=>!depFilter||String(e.department_id)===depFilter);
  let year=Number(params.get('year')),month=Number(params.get('month'));
  if(params.get('year')||params.get('month')){
    if(!Number.isInteger(year)||year<2000||year>2100||!Number.isInteger(month)||month<1||month>12)fail(422,'Kỳ báo cáo không hợp lệ');
  } else {
    const ref=periods.filter(p=>p.start<=today()).sort((a,b)=>b.year-a.year||b.month-a.month)[0];
    year=ref?.year??Number(today().slice(0,4));month=ref?.month??Number(today().slice(5,7));
  }
  const period=periods.find(p=>p.year===year&&p.month===month)??{year,month,...periodBounds(year,month),status:'not_opened'};
  const within=d=>d>=period.start&&d<=period.end;
  const ids=new Set(inScope.map(e=>e.id));const scopeIds=[...ids];
  // read only the selected period and the caller's scope.
  const periodRuns=runs.filter(r=>r.year===year&&r.month===month&&r.status!=='rejected');
  const finalRuns=periodRuns.filter(r=>['approved','published'].includes(r.status));
  const latest=role==='hr'?null:periodRuns.find(r=>(r.run_kind??'regular')==='regular')
    ??runs.filter(r=>r.status!=='rejected').sort((a,b)=>b.year-a.year||b.month-a.month)[0];
  const todayStr=today();
  const reportEnd=period.end<todayStr?period.end:todayStr;
  const [records,leaves,ot,pendingLeave,pendingOt,items]=await selectReportRows([
    ['attendance',{employeeIds:scopeIds,range:{field:'work_date',from:period.start,to:reportEnd},
      columns:['employee_id','work_date','status','work_day','deduction_day','check_in','late_minutes','late_level']}],
    ['leave',{employeeIds:scopeIds,overlap:{start:'start_date',end:'end_date',from:period.start,to:period.end},
      columns:['employee_id','start_date','end_date','kind','status','days']}],
    ['overtime',{employeeIds:scopeIds,range:{field:'work_date',from:period.start,to:period.end},
      columns:['employee_id','work_date','status','minutes']}],
    ['leave',{employeeIds:scopeIds,status:'pending',columns:[]}],
    ['overtime',{employeeIds:scopeIds,status:'pending',columns:[]}],
    ['payroll_items',{employeeIds:scopeIds,summarySnapshot:true,runIds:[...new Set([...finalRuns.map(r=>r.id),...(latest?[latest.id]:[])])],
      columns:['run_id','employee_id','department','gross','net','tax','bhxh','bhyt','bhtn','ot_pay','allowance','bonus','total_deduction','errors','snapshot']}]]);
  const employedInPeriod=inScope.filter(e=>(!e.hired_on||e.hired_on<=period.end)&&(!e.resigned_on||e.resigned_on>=period.start));
  const active=inScope.filter(e=>e.status==='active');
  // một mốc ngày duy nhất cho nhãn, biểu đồ và thống kê chấm công — chỉ dữ liệu thực tế đến hôm nay.
  const ref_date=records.map(a=>a.work_date).sort().at(-1)||null;
  const current=records.filter(a=>a.work_date===ref_date), statuses={};for(const r of current)statuses[r.status]=(statuses[r.status]||0)+1;
  const group={};for(const e of active)group[e.department]=(group[e.department]||0)+1;
  const daily={};for(const a of records){const row=daily[a.work_date]??={on_time:0,late:0,absent:0,leave:0};
    row[a.status==='late'?'late':a.status==='absent'?'absent':a.status==='leave'?'leave':'on_time']++;}
  const periodOT=ot.filter(x=>ids.has(x.employee_id)&&within(x.work_date));
  const periodLeave=leaves.filter(x=>ids.has(x.employee_id)&&x.start_date<=period.end&&x.end_date>=period.start&&!['explanation'].includes(x.kind));
  const round2=n=>Math.round(n*100)/100;
  // tách "kỳ công" (26–25) và "ngày dữ liệu gần nhất" (chấm công thực tế trong kỳ, không vượt hôm nay).
  const latest_data_date=ref_date;
  const contractCutoff=addDays(todayStr,30);
  const out={year,month,period:{start:period.start,end:period.end,status:period.status},department_id:depFilter?Number(depFilter):null,ref_date,latest_data_date,
   total_employees:active.length,employed_in_period:employedInPeriod.length,active_employees:active.length,resigned_in_period:inScope.filter(e=>e.resigned_on&&within(e.resigned_on)).length,
   office:active.filter(e=>e.block==='office').length,production:active.filter(e=>e.block==='production').length,
   by_department:Object.entries(group).map(([name,value])=>({name,value})),today:statuses,daily:Object.entries(daily).sort(([a],[b])=>a.localeCompare(b)).slice(-31).map(([date,v])=>({date,...v})),
   work_days:round2(records.reduce((n,a)=>n+Number(a.work_day||0)-Number(a.deduction_day||0),0)),
   ot_hours_approved:round2(periodOT.filter(o=>o.status==='approved').reduce((n,o)=>n+Number(o.minutes||0)/60,0)),
   leave_days_approved:periodLeave.filter(l=>l.status==='approved').reduce((n,l)=>n+Number(l.days||0),0),
   pending_leave:pendingLeave.length,pending_ot:pendingOt.length,
   late_list:current.filter(x=>x.late_minutes).slice(0,8).map(a=>({code:emap.get(a.employee_id)?.code,name:emap.get(a.employee_id)?.full_name,department:emap.get(a.employee_id)?.department,check_in:a.check_in,late_minutes:a.late_minutes,level:a.late_level})),
   // Scoped: a department head only sees contracts of their own department.
   contracts_expiring:contracts.filter(c=>ids.has(c.employee_id)&&c.status!=='terminated'&&c.end_date&&c.end_date>=todayStr&&c.end_date<=contractCutoff).length,
   // hết hạn nhưng hồ sơ vẫn đang làm và chưa có hợp đồng kế tiếp (khoản 2 Điều 20 BLLĐ)
   contracts_expired_working:contractAlerts({contracts:contracts.filter(c=>ids.has(c.employee_id)),employees:inScope,today:todayStr}).filter(a=>a.category==='expired_working').length};
  if(payrollVisible){
   // Payroll figures: approved/published runs of the selected period only (regular + supplementary).
   const runIds=new Set(finalRuns.map(r=>r.id));
   const pi=items.filter(x=>runIds.has(x.run_id)&&ids.has(x.employee_id));
   const sum=k=>pi.reduce((a,i)=>a+Number(i[k]||0),0);
   const byDep={};for(const i of pi){const d=byDep[i.department]??={department:i.department,employees:0,gross:0,company_insurance:0,cost:0};
     d.employees++;d.gross+=Number(i.gross||0);d.company_insurance+=Number(i.snapshot?.company_insurance?.total||0);d.cost=d.gross+d.company_insurance;}
   out.payroll_period={runs:periodRuns.map(r=>({id:r.id,status:r.status,run_kind:r.run_kind??'regular'})),final:finalRuns.length>0,employees:new Set(pi.map(i=>i.employee_id)).size,
     gross:sum('gross'),net:sum('net'),tax:sum('tax'),employee_insurance:sum('bhxh')+sum('bhyt')+sum('bhtn'),
     company_insurance:pi.reduce((a,i)=>a+Number(i.snapshot?.company_insurance?.total||0),0),ot_pay:sum('ot_pay'),by_department:Object.values(byDep)};
   if(latest)out.payroll=summaryPayroll(latest,items.filter(x=>x.run_id===latest.id));
  }
  return out;
 }
 // expected vs actual per period/module/employee with explained exceptions (read-only).
 if(path==='/reports/data-reconciliation'&&method==='GET'){
  if(!['hr','accountant','director'].includes(role))fail(403,'Không có quyền xem đối soát dữ liệu');
  const year=Number(params.get('year'));if(!Number.isInteger(year)||year<2000||year>2100)fail(422,'Năm không hợp lệ');
  const lastDay=addDays(today(),-1);
  const [contracts,attendance,assignments,leaves,overtime,shiftChanges,adjustments,runs,items,payslips,periods,holidays,policies]=await Promise.all(
    ['contracts','attendance','assignments','leave','overtime','shift_changes','payroll_adjustments','payroll_runs','payroll_items','payslips','periods','holidays','policies'].map(all));
  return buildReconciliation({year,lastDay,employees:scope,contracts,attendance,assignments,leaves,overtime,shiftChanges,adjustments,runs,items,payslips,periods,holidays,policies});
 }
 if(path==='/reports/departments'&&method==='GET'){
  if(['admin','worker','office_staff'].includes(role))fail(403,'Không có quyền xem báo cáo phòng ban');
  // optional period filter (?year=&month=); without it the report covers all recorded history.
  let range=null;if(params.get('year')||params.get('month')){const y=Number(params.get('year')),m=Number(params.get('month'));
    if(!Number.isInteger(y)||y<2000||y>2100||!Number.isInteger(m)||m<1||m>12)fail(422,'Kỳ báo cáo không hợp lệ');range=periodBounds(y,m);}
  const cutoff=today();const holidayDays=new Set((await all('holidays')).map(h=>String(h.day).slice(0,10)));
  const atts=await select('attendance',{employeeIds:scope.map(e=>e.id),columns:['employee_id','status','work_date'],range:{field:'work_date',from:range?.start,to:range&&range.end<cutoff?range.end:cutoff}});return deps.map(d=>{
   const members=scope.filter(e=>(!range||(!e.hired_on||e.hired_on<=range.end)&&(!e.resigned_on||e.resigned_on>=range.start))&&departmentAt(e,range?.end??cutoff)===d.id);
   const records=atts.filter(a=>emap.has(a.employee_id)&&departmentAt(emap.get(a.employee_id),a.work_date)===d.id);
   // ngày lễ được ghi trạng thái 'leave' (hưởng lương) nhưng không phải ngày nghỉ theo đơn; tỷ lệ đúng giờ chỉ tính trên ngày có đi làm
   const isHoliday=a=>holidayDays.has(String(a.work_date).slice(0,10));const worked=records.filter(a=>['present','early','late'].includes(a.status));
   const stats={on_time_rate:worked.length?Math.round(worked.filter(a=>['present','early'].includes(a.status)).length/worked.length*1000)/10:0,
    late:records.filter(a=>a.status==='late').length,absent:records.filter(a=>a.status==='absent').length,
    leave:records.filter(a=>a.status==='leave'&&!isHoliday(a)).length,holiday:records.filter(a=>a.status==='leave'&&isHoliday(a)).length};
   return {department:d.name,block:d.block,employees:members.length,...stats};
  }).filter(x=>x.employees||x.late||x.absent||x.leave||x.holiday||x.on_time_rate);
 }
 if(path==='/notifications'&&method==='GET'){
  if(role==='admin')fail(403,'Admin không xem thông báo nghiệp vụ');return (await all('notifications')).filter(n=>n.role===role||n.user_id===user.id).reverse().slice(0,20);
 }
}
