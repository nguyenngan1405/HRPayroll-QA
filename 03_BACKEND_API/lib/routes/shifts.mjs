import { contractLastDate } from '../validation/contract.mjs';
import { all, one, insert, bulk, update, select, selectReportRows, lockRow, withTransaction, personalShiftAssignments, personalShiftChangeRequests } from '../db.mjs';
import { officeWorkDays, weekday } from '../calculations/work-calendar.mjs';
import { selectEffectivePolicy } from '../payroll.mjs';
import { minutes } from '../calculations/work-time.mjs';

// minimum rest between two shifts (Labour Code: at least 12 hours before changing shift - to verify).
export const MIN_REST_MINUTES=12*60;
export function restViolation(shiftA,dateA,shiftB,dateB){
 const abs=(s,d,t)=>Date.parse(d+'T00:00:00Z')/60000+minutes(t)+(t===s.end&&minutes(s.end)<=minutes(s.start)?1440:0);
 const [first,fd,second,sd]=dateA<=dateB?[shiftA,dateA,shiftB,dateB]:[shiftB,dateB,shiftA,dateA];
 const end=abs(first,fd,first.end),start=abs(second,sd,second.start);
 return start-end<MIN_REST_MINUTES;
}
import { requireRole, fail, today } from '../auth.mjs';
import { is, match, addDays, dateTime, str, visible, blockedDay, makeAudit } from '../http-helpers.mjs';
import { isCalendarDate } from '../validation/date.mjs';
import { simulationEnabled, SIM_DEVICES } from '../device-sim.mjs';

function scheduledShift({employee,date,assigned,holidays,policies,contracts}){
 if((employee.hired_on&&date<employee.hired_on)||(employee.resigned_on&&date>employee.resigned_on)||employee.status==='resigned'&&!employee.resigned_on)return 'OFF';
 const contract=contracts.filter(c=>c.employee_id===employee.id&&(c.status!=='terminated'||c.terminated_on)&&c.start_date<=date&&(!contractLastDate(c)||contractLastDate(c)>=date))
   .sort((a,b)=>b.start_date.localeCompare(a.start_date))[0];
 if(assigned)return assigned;
 if(holidays.some(h=>h.day===date&&(!h.applies_to||h.applies_to==='all'||h.applies_to===employee.block)))return 'OFF';
 if((contract?.work_type??employee.work_type)==='part_time'&&!contract?.work_days)return 'OFF';
 const config=selectEffectivePolicy(policies,'config',date)??{};
 return (employee.block!=='production'||contract?.work_days)&&officeWorkDays(config,contract).has(weekday(date))?'HC':'OFF';
}

export default async function handle(ctx) {
 const { path, method, params, body, user, role, emps, deps, scope, emap, dmap }=ctx;
 // Shift rosters: room-specific and employee-only access. Device sync is SIMULATED only when HRPAYROLL_DEVICE_MODE=simulated.
 if(path==='/shifts'||path.startsWith('/shifts/'))requireRole(user,'shift.view');
 if(path==='/shifts'&&method==='GET')return all('shifts');
 // Personal calendar: avoid scanning every employee's shifts, leave requests and periods.
 if(['worker','office_staff'].includes(role)|| (role==='hr'&&params.get('personal')==='1')){
  if(path==='/shifts/change-requests'&&method==='GET')return user.employee_id?personalShiftChangeRequests(user.employee_id):[];
  if(path==='/shifts/schedule'&&method==='GET'){
   const employee=scope.find(e=>is(e.id,user.employee_id));if(!employee||employee.status!=='active')return [];
   const start=params.get('start')||today();if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!Number.isFinite(Date.parse(start)))fail(422,'Ngày bắt đầu không hợp lệ');
   const days=Math.min(31,Math.max(1,Number(params.get('days')||14)));
   const [assigned,holidays,policies,contracts]=await Promise.all([personalShiftAssignments(employee.id,start,addDays(start,days-1)),all('holidays'),all('policies'),select('contracts',{employeeIds:[employee.id]})]);
   const byDay=new Map(assigned.map(a=>[a.work_date,a.shift]));
   // approved/pending leave is shown on the calendar (sync after approval)
   const myLeave=(await select('leave',{employeeIds:[employee.id],overlap:{start:'start_date',end:'end_date',from:start,to:addDays(start,days-1)}}))
     .filter(l=>l.kind!=='explanation'&&['approved','pending'].includes(l.status));
   return [{employee_id:employee.id,code:employee.code,name:employee.full_name,
     days:Array.from({length:days},(_,i)=>{const date=addDays(start,i);const l=myLeave.find(x=>x.start_date<=date&&x.end_date>=date);
       return {date,shift:scheduledShift({employee,date,assigned:byDay.get(date),holidays,policies,contracts}),...(l?{leave:{code:l.code,status:l.status,kind:l.kind}}:{})};})}];
  }
 }
 // Simple holidays/kíp reads do not need the full staffing/leave context.
 if(path==='/shifts/holidays'&&method==='GET')return all('holidays');
 if(path==='/shifts/kips'&&method==='GET')return ['A','B','C','D'].map((name,i)=>({id:i+1,name:`Kíp ${name}`,code:name,members:scope.filter(e=>e.block==='production'&&e.id%4===i).length}));
 if(path.startsWith('/shifts/')||path.startsWith('/staffing/')){
  // read rosters and leave only for the requested window (max 62 days) instead of the whole tables.
  const anchor=[params.get('start'),params.get('day'),body?.start,body?.work_date].find(isCalendarDate)??today(); // ?day= (absent list) must load ITS window
  const winFrom=addDays(anchor,-2),winTo=addDays(anchor,Math.min(64,Math.max(16,Number(params.get('days')||body?.days||0)+2,(body?.end&&isCalendarDate(body.end))?Math.round((Date.parse(body.end)-Date.parse(anchor))/86400000)+2:0)));
  const coverage=path==='/staffing/coverage'&&method==='GET';
  if(coverage)requireRole(user,'staffing.view');
  const assignmentsFilter={range:{field:'work_date',from:winFrom,to:winTo}};
  const leavesFilter={overlap:{start:'start_date',end:'end_date',from:winFrom,to:winTo}};
  const employeeIds=scope.map(e=>e.id);
  const [shifts,assignments,leaves,holidays,policies,staffing]=coverage
    ? await selectReportRows([
        ['shifts',{columns:['code','start','end']}],
        ['assignments',{...assignmentsFilter,employeeIds,columns:['employee_id','work_date','shift_id']}],
        ['leave',{...leavesFilter,employeeIds,columns:['employee_id','kind','status','start_date','end_date']}],
        ['holidays',{}],['policies',{}],['staffing',{columns:['department_id','shift_code','min_staff']}]
      ])
    : await Promise.all([all('shifts'),select('assignments',assignmentsFilter),select('leave',leavesFilter),all('holidays'),all('policies')]);
  const contracts=employeeIds.length?await select('contracts',{employeeIds}):[];
  const codeOf=id=>shifts.find(s=>s.id===id)?.code||'OFF';
  const getShift=(eid,d)=>assignments.find(a=>a.employee_id===eid&&a.work_date===d);
  const leaveOf=(eid,d)=>leaves.find(l=>l.employee_id===eid&&l.kind!=='explanation'&&['approved','pending'].includes(l.status)&&l.start_date<=d&&l.end_date>=d);
  const shiftCode=(e,d)=>scheduledShift({employee:e,date:d,assigned:getShift(e.id,d)?codeOf(getShift(e.id,d).shift_id):null,holidays,policies,contracts});
  const shiftOf=code=>shifts.find(s=>s.code===code);
  // Rest check against the neighbouring days' shifts (production rosters).
  const restProblem=(eid,d,shift,rows=assignments)=>[addDays(d,-1),addDays(d,1)].some(n=>{const a=rows.find(x=>x.employee_id===eid&&x.work_date===n);const other=a&&shifts.find(s=>s.id===a.shift_id);return other&&other.code!=='OFF'&&restViolation(shift,d,other,n);});
  const contractUnavailable=(employee,date)=>{
   const own=contracts.filter(c=>c.employee_id===employee.id);
   return own.length>0&&!own.some(c=>(c.status!=='terminated'||c.terminated_on)&&c.start_date<=date&&(!contractLastDate(c)||contractLastDate(c)>=date));
  };
  const availabilityProblem=(employee,date)=>{
   if((employee.hired_on&&date<employee.hired_on)||(employee.resigned_on&&date>employee.resigned_on))return 'outside_employment';
   if(contractUnavailable(employee,date))return 'contract_unavailable';
   const shift=shiftOf(shiftCode(employee,date));
   if(shift&&restProblem(employee.id,date,shift))return 'insufficient_rest';
   return null;
  };
  const periods=coverage?[]:await all('periods');
  if(path==='/shifts/schedule'&&method==='GET'){
   const start=params.get('start')||today(),days=Math.min(31,Math.max(1,Number(params.get('days')||14))),limit=Math.min(200,Number(params.get('limit')||20));
   return scope.filter(e=>e.status==='active'&&(!params.get('department_id')||is(e.department_id,params.get('department_id')))).slice(0,limit).map(e=>({
     employee_id:e.id,code:e.code,name:e.full_name,days:Array.from({length:days},(_,i)=>{const d=addDays(start,i),l=leaveOf(e.id,d);
       return {date:d,shift:shiftCode(e,d),...(l?{leave:{code:l.code,status:l.status,kind:l.kind}}:{})};})}));
  }
  if(path==='/shifts/availability'&&method==='GET'){
   requireRole(user,'availability.view');const start=params.get('start')||today(),days=Math.min(31,Math.max(1,Number(params.get('days')||14))),daysList=Array.from({length:days},(_,i)=>addDays(start,i));
   const employees=scope.filter(e=>e.status==='active').map(e=>({employee_id:e.id,code:e.code,name:e.full_name,department:e.department,days:daysList.map(d=>{
     const leave=leaveOf(e.id,d), holiday=holidays.find(h=>h.day===d&&(!h.applies_to||h.applies_to==='all'||h.applies_to===e.block));
     const problem=availabilityProblem(e,d);
     return {date:d,...(problem?{state:problem}:leave?{state:leave.status==='approved'?'leave':'leave_pending',kind:leave.kind,code:leave.code}:
        holiday?{state:'holiday',name:holiday.name}:shiftCode(e,d)==='OFF'?{state:'off'}:{state:'work',shift:shiftCode(e,d)})};
   })}));
   return {employees,summary:daysList.map((d,i)=>({date:d,working:employees.filter(e=>e.days[i].state==='work').length,
     off:employees.filter(e=>['off','holiday'].includes(e.days[i].state)).length,leave:employees.filter(e=>e.days[i].state==='leave').length,
     leave_pending:employees.filter(e=>e.days[i].state==='leave_pending').length,unavailable:employees.filter(e=>['outside_employment','contract_unavailable','insufficient_rest'].includes(e.days[i].state)).length}))};
  }
  if(path==='/shifts/absent'&&method==='GET'){
   requireRole(user,'availability.view');const d=params.get('day')||today();return leaves.filter(l=>l.kind!=='explanation'&&['pending','approved'].includes(l.status)&&l.start_date<=d&&l.end_date>=d&&visible(user,emps,l.employee_id))
    .map(l=>({code:emap.get(l.employee_id)?.code,name:emap.get(l.employee_id)?.full_name,department:emap.get(l.employee_id)?.department,kind:l.kind,status:l.status,leave_code:l.code}));
  }
  if(path==='/shifts/change-requests'&&method==='GET')return (await all('shift_changes')).filter(c=>visible(user,emps,c.employee_id));
  if(path==='/shifts/change-requests'&&method==='POST'){
   requireRole(user,'shift.change_request');if(!user.employee_id||!isCalendarDate(body.work_date)||!body.requested_shift_id||!str(body.reason))fail(422,'Thiếu thông tin đổi ca');
   if(blockedDay(periods,body.work_date))fail(409,'Không được đổi ca trong kỳ công đã khóa');
   const selected=shifts.find(s=>is(s.id,body.requested_shift_id));if(!selected||selected.block!=='production')fail(422,'Ca đề nghị không hợp lệ');
   if(dateTime(body.work_date,selected.start)-Date.now()<12*3600000)fail(409,'Phải gửi đơn trước ca ít nhất 12 giờ');
   const e=emap.get(user.employee_id);const old=shiftCode(e,body.work_date);
   if(old===selected.code)fail(409,'Ca đề nghị trùng ca hiện tại');
   if(leaveOf(e.id,body.work_date)?.status==='approved')fail(409,'Ngày đã có đơn nghỉ được duyệt');
   if(restProblem(e.id,body.work_date,selected))fail(409,'Ca đề nghị không đủ 12 giờ nghỉ so với ca liền kề');
   const arr=await all('shift_changes');if(arr.some(c=>c.employee_id===e.id&&c.work_date===body.work_date&&c.status==='pending'))fail(409,'Đã có đơn đang chờ duyệt');
   const draft=await insert('shift_changes',{code:`DC-${crypto.randomUUID()}`,employee_id:e.id,employee:e.full_name,
      work_date:body.work_date,current:old,requested:selected.code,requested_shift_id:selected.id,reason:str(body.reason),status:'pending',created_at:new Date().toISOString()});const created={...draft,code:`DC${String(draft.id).padStart(6,'0')}`};await update('shift_changes',draft.id,{code:created.code});
   await makeAudit(user,'shift.change_request',created.code);return created;
  }
  const cm=path.match(/^\/shifts\/change-requests\/(\d+)\/decision$/);
  if(cm&&method==='POST'){
   requireRole(user,'shift.change_approve');if(typeof body.approve!=='boolean')fail(422,'Quyết định phải là true hoặc false');
   return withTransaction(async()=>{
    const c=await lockRow('shift_changes',cm[1]);if(!c||!visible(user,emps,c.employee_id))fail(403,'Đơn ngoài phạm vi');
    if(c.employee_id===user.employee_id)fail(403,'Không tự duyệt đơn của mình');
    if(c.status!=='pending')fail(409,'Đơn đã xử lý');if(blockedDay(await all('periods'),c.work_date))fail(409,'Kỳ công đã khóa');
    const status=body.approve?'approved':'rejected';
    if(body.approve){
     const near=await select('assignments',{employeeIds:[c.employee_id],range:{field:'work_date',from:addDays(c.work_date,-1),to:addDays(c.work_date,1)}});
     const target=shifts.find(s=>s.id===Number(c.requested_shift_id));if(!target)fail(409,'Ca đề nghị không còn tồn tại');
     if(restProblem(c.employee_id,c.work_date,target,near))fail(409,'Không đủ 12 giờ nghỉ giữa hai ca; không thể duyệt');
     const leave=(await select('leave',{employeeIds:[c.employee_id],overlap:{start:'start_date',end:'end_date',from:c.work_date,to:c.work_date}})).find(l=>l.status==='approved'&&l.kind!=='explanation');
     if(leave)fail(409,'Ngày đổi ca đã có đơn nghỉ được duyệt');
     const old=near.find(a=>a.work_date===c.work_date);
     if((old?codeOf(old.shift_id):shiftCode(emap.get(c.employee_id),c.work_date))!==c.current)fail(409,'Lịch ca đã thay đổi; cần gửi lại đơn');
     if(dateTime(c.work_date,target.start)<=Date.now())fail(409,'Ca đề nghị đã bắt đầu');
     if(old)await update('assignments',old.id,{shift_id:c.requested_shift_id});
     else await insert('assignments',{employee_id:c.employee_id,work_date:c.work_date,shift_id:c.requested_shift_id});
    }
    await update('shift_changes',c.id,{status,approved_by:user.id,decided_at:new Date().toISOString()});await makeAudit(user,'shift.change_decision',c.code,{status:c.status},{status});return {status,staffing_warnings:[]};
   });
  }
  if(path==='/shifts/rotation'&&method==='POST'){
   requireRole(user,'shift.rotation');const start=body.start||today(),days=Math.min(62,Math.max(1,Number(body.days||28)));
   const existing=new Set(assignments.map(a=>`${a.employee_id}|${a.work_date}`));const prod=scope.filter(e=>e.block==='production'&&e.status==='active');
   const entries=[];for(const e of prod){for(let i=0;i<days;i++){
    const d=addDays(start,i);if(blockedDay(periods,d)||leaveOf(e.id,d)?.status==='approved'||existing.has(`${e.id}|${d}`))continue;
    const crew=(e.id%4), cycle=(i+crew)%4;if(cycle===3)continue;
    const shift=shifts.find(s=>s.code===['CA1','CA2','CA3'][cycle]);if(shift)entries.push({employee_id:e.id,work_date:d,shift_id:shift.id});
   }}
   for(let i=0;i<entries.length;i+=500)await bulk('assignments',entries.slice(i,i+500));
   await makeAudit(user,'shift.rotation',start);return {assignments:entries.length};
  }
  if(path==='/shifts/assign-bulk'&&method==='POST'||path==='/shifts/assign-parttime'&&method==='POST'){
   requireRole(user,path.includes('parttime')?'shift.assign_parttime':'shift.assign');
   const ids=Array.isArray(body.employee_ids)?body.employee_ids:[],shift=shifts.find(s=>s.id===Number(body.shift_id));
   if(!shift||!isCalendarDate(body.start)||!isCalendarDate(body.end)||body.end<body.start)fail(422,'Ngày hoặc ca không hợp lệ');
   const days=1+Math.round((Date.parse(body.end)-Date.parse(body.start))/86400000);if(days>62)fail(422,'Tối đa 62 ngày');
   const additions=[],skipped=[];for(const id of ids){const emp=scope.find(e=>is(e.id,id));if(!emp){skipped.push(`#${id}: ngoài phạm vi`);continue;}
    if(shift.block&&emp.block!==shift.block&&emp.work_type!=='part_time'){skipped.push(`${emp.code}: ca ${shift.code} không thuộc khối ${emp.block}`);continue;}
    const planned=[...assignments];
    for(let i=0;i<days;i++){const d=addDays(body.start,i);if(blockedDay(periods,d)||leaveOf(emp.id,d)?.status==='approved'||getShift(emp.id,d)){
      skipped.push(`${emp.code} ${d}: kỳ khóa, nghỉ hoặc đã có ca`);continue;}
      if(restProblem(emp.id,d,shift,planned.concat(additions))){skipped.push(`${emp.code} ${d}: không đủ 12 giờ nghỉ giữa hai ca`);continue;}
      additions.push({employee_id:emp.id,work_date:d,shift_id:shift.id});}}
   for(let i=0;i<additions.length;i+=300)await bulk('assignments',additions.slice(i,i+300));await makeAudit(user,'shift.assign_bulk',body.start);
   return {assigned:additions.length,skipped:skipped.slice(0,30),staffing_warnings:[]};
  }
  if(path==='/shifts/holidays'&&method==='GET')return holidays;
  // holidays come from official decisions; nothing is inferred. kind: national (statutory day), compensatory
  // (nghỉ bù, needs a decision), company (not a statutory paid holiday). applies_to: all | office | production.
  if(path==='/shifts/holidays'&&method==='POST'){
   requireRole(user,'holiday.manage');
   if(!isCalendarDate(body.day)||!str(body.name))fail(422,'Ngày lễ không hợp lệ');
   const kind=body.kind??'national';if(!['national','compensatory','company'].includes(kind))fail(422,'Loại ngày nghỉ không hợp lệ');
   const applies_to=body.applies_to??'all';if(!['all','office','production'].includes(applies_to))fail(422,'Phạm vi áp dụng không hợp lệ');
   if(['national','compensatory'].includes(kind)&&!str(body.decision_ref))fail(422,'Cần số hiệu văn bản/thông báo chính thức (decision_ref)');
   if(kind==='compensatory'&&!isCalendarDate(body.compensates_for))fail(422,'Ngày nghỉ bù cần ghi ngày lễ được bù (compensates_for)');
   if(holidays.some(h=>h.day===body.day))fail(409,'Ngày lễ đã tồn tại');
   if(blockedDay(periods,body.day))fail(409,'Ngày thuộc kỳ công đã khóa; cần điều chỉnh có phê duyệt');
   const h=await insert('holidays',{day:body.day,name:str(body.name),kind,applies_to,decision_ref:str(body.decision_ref)||null,compensates_for:body.compensates_for??null,created_by:user.id});
   await makeAudit(user,'holiday.add',h.day,null,{kind,applies_to,decision_ref:h.decision_ref});return h;
  }
  // Roster window pushed to (simulated) terminals: approved roster only, today .. today+13, employees in the caller's scope.
  const rosterWindow=()=>{const start=today(),end=addDays(start,13),ids=new Set(scope.filter(e=>e.status==='active').map(e=>e.id));
    return assignments.filter(a=>ids.has(a.employee_id)&&a.work_date>=start&&a.work_date<=end&&codeOf(a.shift_id)!=='OFF')
      .map(a=>({employee_code:emap.get(a.employee_id)?.code,work_date:a.work_date,shift:codeOf(a.shift_id)}));};
  if(path==='/shifts/devices'&&method==='GET'){requireRole(user,'device.view');
    if(!simulationEnabled())return {devices:[],pending_sync:0,mode:'demo',warning:'Chưa tích hợp máy FaceID/Vân tay thực tế'};
    return {devices:SIM_DEVICES,pending_sync:rosterWindow().length,mode:'simulated',warning:'Thiết bị MÔ PHỎNG – không kết nối phần cứng thật'};}
  if(path==='/shifts/devices/sync'&&method==='POST'){requireRole(user,'device.sync');
    if(!simulationEnabled())return {synced:0,mode:'demo',warning:'Không gửi tới thiết bị thật'};
    const roster=rosterWindow(),devices=SIM_DEVICES.map(d=>d.id),at=new Date().toISOString();
    await makeAudit(user,'device.sync.simulated',devices.join(','),null,{synced:roster.length,devices,window:[today(),addDays(today(),13)],at});
    return {synced:roster.length,devices,mode:'simulated',acknowledged:devices.map(id=>({device_id:id,status:'ack-simulated',at})),
      sample:roster.slice(0,5),warning:'Mô phỏng – lịch chỉ được ghi nhận, không gửi tới thiết bị thật'};}
  if(path==='/shifts/registrations'&&method==='GET')return (await all('registrations')).filter(r=>visible(user,emps,r.employee_id));
  if(path==='/shifts/registrations'&&method==='POST'){
   requireRole(user,'shift.register');if(!Array.isArray(body.dates)||!body.dates.length||body.dates.length>62||!body.dates.every(isCalendarDate)||!user.employee_id)fail(422,'Thiếu hoặc sai ngày đăng ký');
   const existingReg=(await all('registrations')).filter(r=>r.employee_id===user.employee_id&&r.status!=='rejected');
   const shift=shifts.find(s=>is(s.id,body.shift_id));if(!shift)fail(422,'Ca không tồn tại');
   const created=await bulk('registrations',[...new Set(body.dates)].filter(d=>d>=today()&&!blockedDay(periods,d)&&!existingReg.some(r=>r.work_date===d)).map(d=>({code:'DK'+d.replace(/-/g,'')+'-'+user.employee_id,employee_id:user.employee_id,employee:emap.get(user.employee_id)?.full_name,
    employee_code:emap.get(user.employee_id)?.code,work_date:d,shift:shift.code,shift_id:shift.id,status:'pending'})));
   await makeAudit(user,'shift.register',created.length);return {created};
  }
  const rm=path.match(/^\/shifts\/registrations\/(\d+)\/decision$/);
  if(rm&&method==='POST'){
   requireRole(user,'shift.register_approve');if(typeof body.approve!=='boolean')fail(422,'Quyết định phải là true hoặc false');
   return withTransaction(async()=>{const reg=await lockRow('registrations',rm[1]);if(!reg||!visible(user,emps,reg.employee_id))fail(403,'Ngoài phạm vi');if(reg.employee_id===user.employee_id)fail(403,'Không tự duyệt đơn của mình');
   if(reg.status!=='pending')fail(409,'Đơn đã xử lý');if(body.approve&&!getShift(reg.employee_id,reg.work_date)&&!blockedDay(periods,reg.work_date))await insert('assignments',{employee_id:reg.employee_id,work_date:reg.work_date,shift_id:reg.shift_id});
   const status=body.approve?'approved':'rejected';await update('registrations',reg.id,{status,approved_by:user.id});await makeAudit(user,'shift.register_decision',reg.id,{status:reg.status},{status});return {status};});
  }
  if(path==='/staffing/requirements'&&method==='GET'){
   requireRole(user,'staffing.view');const reqs=await all('staffing');return reqs.filter(r=>scope.some(e=>e.department_id===r.department_id)).map(r=>({...r,department:dmap.get(r.department_id)?.name,block:dmap.get(r.department_id)?.block,
    headcount:scope.filter(e=>e.department_id===r.department_id).length,part_time:scope.filter(e=>e.department_id===r.department_id&&e.work_type==='part_time').length}));
  }
  if(path==='/staffing/requirements'&&method==='PUT'){
   requireRole(user,'staffing.manage');if(!dmap.has(Number(body.department_id))||Number(body.min_staff)<0||Number(body.min_staff)>500)fail(422,'Định biên không hợp lệ');
   const rows=await all('staffing'),found=rows.find(r=>r.department_id===Number(body.department_id)&&r.shift_code===body.shift_code);
   const data={department_id:Number(body.department_id),shift_code:body.shift_code,min_staff:Number(body.min_staff)};
   if(found)await update('staffing',found.id,data);else await insert('staffing',data);
   await makeAudit(user,'staffing.update',`${body.department_id}/${body.shift_code}`);return {ok:true};
  }
  if(path==='/staffing/auto'&&method==='POST'){
   requireRole(user,'staffing.manage');const rows=await all('staffing'),overwrite=params.get('overwrite')==='true';const proposals=[];
   for(const d of deps){const members=emps.filter(e=>e.department_id===d.id&&e.status==='active');if(!members.length)continue;
    for(const shift_code of (d.block==='office'?['HC']:['CA1','CA2','CA3'])){
      const min_staff=Math.max(1,Math.round(members.length*(d.block==='office'?0.7:0.2))),prev=rows.find(r=>r.department_id===d.id&&r.shift_code===shift_code);
      if(!prev||overwrite)proposals.push({department_id:d.id,department:d.name,shift_code,min_staff,current:prev?.min_staff??null});
    }}return {proposals};
  }
  if(path==='/staffing/coverage'&&method==='GET'){
   requireRole(user,'staffing.view');const start=params.get('start')||today(),days=Math.min(31,Number(params.get('days')||7));const reqs=staffing.filter(r=>scope.some(e=>e.department_id===r.department_id));
   const rows=reqs.map(r=>({department_id:r.department_id,department:dmap.get(r.department_id)?.name,shift:r.shift_code,shift_label:r.shift_code,required:r.min_staff,
     days:Array.from({length:days},(_,i)=>{const d=addDays(start,i),members=scope.filter(e=>e.department_id===r.department_id&&e.status==='active'&&shiftCode(e,d)===r.shift_code&&!availabilityProblem(e,d));
       const absent=members.filter(e=>leaveOf(e.id,d)?.status==='approved').length,pending=members.filter(e=>leaveOf(e.id,d)?.status==='pending').length;
       const available=Math.max(0,members.length-absent);return {date:d,available,required:r.min_staff,on_leave:absent,pending_leave:pending,status:available>=r.min_staff?'ok':'short',risk:available-pending<r.min_staff};})}));
   return {rows,short_cells:rows.reduce((a,r)=>a+r.days.filter(d=>d.status==='short').length,0)};
  }
  fail(404,'Không tìm thấy chức năng ca kíp');
 }
}
