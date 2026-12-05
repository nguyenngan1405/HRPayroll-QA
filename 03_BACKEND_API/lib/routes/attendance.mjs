import { contractLastDate } from '../validation/contract.mjs';
import { all, insert, update, lockAttendancePeriod, withTransaction, applyPeriodAdjustment, select, attendanceMonths, latestAttendanceDate, lockRow } from '../db.mjs';
import { isCalendarDate } from '../validation/date.mjs';
import { ensurePeriods } from '../periods.mjs';
import { requireRole, fail, today } from '../auth.mjs';
import { page, is, match, str, blockedDay, makeAudit, addDays, dateTime } from '../http-helpers.mjs';

import { minutes, nightMinutes, lateLevel, measureWork } from '../calculations/work-time.mjs';
import { isWeeklyRestDay } from '../calculations/work-calendar.mjs';
import { PAID_HOLIDAY_KINDS } from '../calculations/period-payroll.mjs';
import { demoLateRows } from '../calculations/demo-late.mjs';
import { selectEffectivePolicy } from '../payroll.mjs';
import { deviceMode, simulationEnabled, gpsConfigured, verifyGpsWifi, SIM_DEVICES } from '../device-sim.mjs';

export default async function handle(ctx) {
 const { path, method, params, body, user, role, emps, scope, emap, dmap }=ctx;
 // Attendance: read-only after period locked; web punch is demo; device and GPS/Wi-Fi channels are SIMULATED only (see device-sim.mjs).
 if(path.startsWith('/attendance')){
   if(role==='admin')fail(403,'Admin không xem chấm công');
   // never load the whole attendance table; read only the caller's scope and the needed dates.
   const periods=await all('periods');const ids=new Set(scope.map(e=>e.id));const scopeIds=[...ids];
   const scopedRange=(from,to)=>select('attendance',{employeeIds:scopeIds,...(from||to?{range:{field:'work_date',from:from||null,to:to||null}}:{})});
   const monthEnd=m=>new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5,7)),0)).toISOString().slice(0,10);
   if(path==='/attendance/periods'&&method==='GET')return periods.sort((a,b)=>b.year-a.year||b.month-a.month);
   // idempotent period opening (also run daily by the scheduled function mo-ky-tu-dong.mjs).
   if(path==='/attendance/periods/open'&&method==='POST'){
     requireRole(user,'attendance.lock');const asOf=body.as_of??today();
     if(!isCalendarDate(asOf)||asOf>addDays(today(),31))fail(422,'Ngày mở kỳ không hợp lệ (không mở kỳ quá 1 tháng tới)');
     const result=await ensurePeriods(asOf);await makeAudit(user,'period.open',asOf,null,{created:result.created.length,warnings:result.warnings.length});return result;
   }
   // Calendar-month browse: unlike the payroll period, this covers the 1st through the last day of a selected month.
   // All queries remain restricted to scoped employees; a worker can never enumerate other workers' records.
   if(path==='/attendance/months'&&method==='GET'){
     return attendanceMonths(scopeIds);
   }
   const month=params.get('month');
   const periodKey=params.get('period');
   const selected=periodKey?periods.find(p=>`${p.year}-${String(p.month).padStart(2,'0')}`===periodKey):null;
   if(periodKey&&!selected)fail(404,'Không tìm thấy kỳ công');
   const inSelection=a=>selected?a.work_date>=selected.start&&a.work_date<=selected.end:!month||a.work_date.startsWith(month);
   if(month&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))fail(422,'Tháng không hợp lệ, sử dụng YYYY-MM');
   if(path==='/attendance/summary'&&method==='GET'){
     const date=month||selected?null:(params.get('day')||await latestAttendanceDate(scopeIds));
     const rows=selected?await scopedRange(selected.start,selected.end):month?await scopedRange(month+'-01',monthEnd(month)):date?await scopedRange(date,date):[];
     return {date,month:month||null,total:scope.length,records:rows.length,present:rows.filter(x=>['present','early'].includes(x.status)).length,
      late:rows.filter(x=>x.status==='late').length,absent:rows.filter(x=>x.status==='absent').length,
      missing_out:rows.filter(x=>x.status==='missing_out').length,leave:rows.filter(x=>x.status==='leave').length,off:rows.filter(x=>x.status==='off').length};
   }
   if(path==='/attendance'&&method==='GET'){
     const kind=params.get('kind');
     if(kind)requireRole(user,'contract.view');
     const contracts=kind?Map.groupBy(await all('contracts'),c=>c.employee_id):null;
     const matchesContract=a=>!kind||contracts.get(a.employee_id)?.some(c=>
       (c.status!=='terminated'||c.terminated_on)&&c.start_date<=a.work_date&&(!contractLastDate(c)||contractLastDate(c)>=a.work_date)
       &&(kind==='part_time'?c.work_type==='part_time':c.kind===kind||(kind==='fixed_term'&&c.kind==='short_term')));
     const day=params.get('day');
     let scoped=selected?await scopedRange(selected.start,selected.end):month?await scopedRange(month+'-01',monthEnd(month)):day?await scopedRange(day,day):await scopedRange(params.get('start'),params.get('end'));
     if(process.env.HRPAYROLL_ENVIRONMENT==='demo'&&scoped.length){
       const dates=scoped.map(a=>a.work_date).sort(),from=dates[0].slice(0,7)+'-01',to=dates.at(-1);
       const [history,policies,leaves]=await Promise.all([scopedRange(from,to),all('policies'),all('leave')]);
       const calculated=new Map();
       for(const [id,own] of Map.groupBy(history,a=>a.employee_id)){
         const e=emap.get(id);if(!e)continue;
         const marked=own.map(a=>({...a,demo_explanation_approved:leaves.some(l=>l.employee_id===id&&l.kind==='explanation'&&l.status==='approved'&&l.start_date<=a.work_date&&l.end_date>=a.work_date)}));
         for(const [month,monthRows] of Map.groupBy(marked,a=>a.work_date.slice(0,7))){
           const config=selectEffectivePolicy(policies,'config',monthRows.map(a=>a.work_date).sort().at(-1));
           for(const a of demoLateRows(monthRows,e,config).rows)calculated.set(`${id}:${a.work_date}`,a);
         }
       }
       scoped=scoped.map(a=>calculated.get(`${a.employee_id}:${a.work_date}`)??a);
     }
     const rows=scoped.filter(a=>matchesContract(a)&&inSelection(a)&&(!params.get('department')||match(emap.get(a.employee_id)?.department,params.get('department')))&&(!params.get('day')||a.work_date===params.get('day'))&&(!params.get('start')||a.work_date>=params.get('start'))&&(!params.get('end')||a.work_date<=params.get('end'))&&(!params.get('status')||a.status===params.get('status'))&&(!params.get('q')||match(`${emap.get(a.employee_id)?.code} ${emap.get(a.employee_id)?.full_name}`,params.get('q'))));
     rows.sort((a,b)=>b.work_date.localeCompare(a.work_date)||a.employee_id-b.employee_id);
     return page(rows.map(a=>({id:a.id,work_date:a.work_date,code:emap.get(a.employee_id)?.code,name:emap.get(a.employee_id)?.full_name,department:emap.get(a.employee_id)?.department,
       shift:a.shift,check_in:a.check_in,check_out:a.check_out,worked_hours:a.worked_hours??0,early_minutes:a.early_minutes??0,night_minutes:a.night_minutes??0,late_minutes:a.late_minutes??0,late_level:a.late_level??0,
       late_penalty:a.late_penalty??0,work_day:a.work_day??0,deduction_day:a.deduction_day??0,status:a.status,rest_day_type:a.rest_day_type??null,locked:a.locked})),params);
   }
   // Shared punch engine for web demo, GPS/Wi-Fi (simulated) and device events (simulated). Same lock, shift and OT rules.
   const recordPunch=async(e,kind,source,evidence={})=>{
     if(!['in','out'].includes(kind))fail(422,'Loại chấm công không hợp lệ');
     if(!e||e.status!=='active')fail(403,'Nhân viên không hoạt động');
     const time=new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'}),date=today();
     return withTransaction(async()=>{
     await lockRow('employees',e.id);
     const atts=await select('attendance',{employeeIds:[e.id],range:{field:'work_date',from:addDays(date.slice(0,8)+'01',-1),to:date}});
     const current=atts.find(a=>a.employee_id===e.id&&a.work_date===date);
     const previous=atts.find(a=>a.employee_id===e.id&&a.work_date===addDays(date,-1)&&a.check_in&&!a.check_out);
     const shifts=await all('shifts');
     const priorShift=previous?.rest_shift??(previous&&shifts.find(s=>s.code===previous.shift));
     const overnight=kind==='out'&&previous&&priorShift?.crosses_midnight&&(!current?.check_in||current.check_out)&&minutes(time)<=minutes(priorShift.end)+360;
     const old=overnight?previous:current,workDate=overnight?previous.work_date:date;
     if(blockedDay(periods,workDate)||old?.locked)fail(409,'Kỳ công đã khóa');
     if(kind==='in'&&current?.check_in)fail(409,'Đã chấm công vào cho ngày này');
     if(kind==='out'&&!old?.check_in)fail(409,'Bạn cần chấm công vào trước');
     if(kind==='out'&&old?.check_out)fail(409,'Đã chấm công ra');
     const config=selectEffectivePolicy(await all('policies'),'config',workDate)||{};
     let restDayType=old?.rest_day_type??null,restPlanId=old?.rest_plan_id??null;
     let shift;
     if(kind==='out'){
       shift=old.rest_shift??shifts.find(s=>s.code===old.shift||s.code===String(old.shift).replace(/^C(?=\d)/,'CA'));
     }else{
       const daily={employeeIds:[e.id],range:{field:'work_date',from:date,to:date}};
       const [assignments,contracts]=await Promise.all([select('assignments',daily),select('contracts',{employeeIds:[e.id]})]);
       const assigned=shifts.find(s=>s.id===assignments[0]?.shift_id&&s.is_active!==false);
       const contract=contracts.filter(c=>(c.status!=='terminated'||c.terminated_on)&&c.start_date<=date&&
         (!contractLastDate(c)||contractLastDate(c)>=date)).sort((a,b)=>b.start_date.localeCompare(a.start_date))[0];
       const isOffice=e.block==='office';
       if((contract?.work_type??e.work_type)==='part_time'&&!contract?.work_days&&!assigned)fail(409,'Chưa có lịch làm việc part-time đã xác nhận');
       const weeklyRest=isWeeklyRestDay({date,employee:e,contract,config,assignedShift:assigned?.code});
       shift=assigned??(isOffice||contract?.work_days?shifts.find(s=>s.code==='HC'&&s.is_active!==false):null);
       if(weeklyRest){
         const [holidays,plans]=await Promise.all([all('holidays'),select('ot_assignments',daily)]);
         const holiday=holidays.some(h=>h.day===date&&PAID_HOLIDAY_KINDS.has(h.kind??'national')&&
           (!h.applies_to||h.applies_to==='all'||h.applies_to===e.block));
         restDayType=holiday?'holiday':'weekly_off';
         const plan=plans.find(p=>p.status==='planned'&&p.start_time&&p.end_time);
         restPlanId=plan?.id??null;
         if(!isOffice){
           if(!plan)fail(409,'Cần phân công tăng ca có giờ bắt đầu và kết thúc để chấm công ngày nghỉ');
           shift={code:'OT',start:plan.start_time.slice(0,5),end:plan.end_time.slice(0,5),block:e.block,
             crosses_midnight:plan.end_time<plan.start_time};
         }
       }
     }
     if(!shift||shift.code==='OFF')fail(409,'Chưa có lịch ca hợp lệ');
     if(kind==='in'){
       const late=restDayType?0:Math.max(0,minutes(time)-minutes(shift.start));
       const used=atts.filter(a=>a.employee_id===e.id&&a.work_date.startsWith(date.slice(0,7))&&a.work_date<date&&a.late_minutes>0&&a.late_minutes<=5&&a.late_level===0).length;
       const level=lateLevel(late,used,config.grace_per_month??3);
       await insert('attendance',{employee_id:e.id,work_date:date,shift:shift.code,check_in:time,check_out:null,
         worked_hours:0,late_minutes:late,late_level:level,early_minutes:0,work_day:0,deduction_day:0,status:'missing_out',locked:false,source,...evidence,
         ...(restDayType?{rest_day_type:restDayType,rest_shift:{...shift},rest_plan_id:restPlanId}:{})});
     }else{
       const {shiftEnd,actualEnd,...measured}=measureWork(shift,old.check_in,time,old.late_level||0);
       const restStart=minutes(old.check_in);
       const breakStart=minutes(shift.break_start||'12:00');
       const breakEnd=breakStart+(shift.block==='office'?Number(shift.break_minutes??90):0);
       const workedSegments=restDayType
         ? [[restStart,Math.min(actualEnd,breakStart)],[Math.max(restStart,breakEnd),actualEnd]].filter(([a,b])=>a<b)
         : [];
       const restMinutes=workedSegments.reduce((sum,[a,b])=>sum+b-a,0);
       await update('attendance',old.id,{check_out:time,...measured,
         ...(restDayType?{worked_hours:Math.round(restMinutes/60*100)/100,regular_minutes:0,night_minutes:0,work_day:0,early_minutes:0,late_minutes:0,status:'present'}:{}),
         ...(evidence.device_event_id?{device_event_out:evidence.device_event_id}:{}),...(source!==old.source?{checkout_source:source}:{})});
       const isOffice=e.block==='office',otStart=isOffice?Math.max(shiftEnd,1080):shiftEnd;
       const orders=isOffice||restDayType?[]:await all('production_orders');
       const order=orders.find(o=>o.department_id===e.department_id&&o.work_date===workDate&&o.status==='active');
       const excess=isOffice?Math.floor(Math.max(0,actualEnd-otStart)/30)*30:Math.max(0,actualEnd-otStart);
       if(restDayType&&restMinutes>0){
         const existing=(await select('overtime',{employeeIds:[e.id],range:{field:'work_date',from:workDate,to:date}}))
           .filter(row=>row.status!=='rejected');
         const perDate=new Map();
         for(const [from,to] of workedSegments){
           for(let start=from;start<to;){
             const end=Math.min(to,(Math.floor(start/1440)+1)*1440);
             const day=addDays(workDate,Math.floor(start/1440));
             if(blockedDay(periods,day))fail(409,'Đoạn làm thêm thuộc kỳ công đã khóa');
             const bucket=perDate.get(day)??{minutes:0,night_minutes:0};
             bucket.minutes+=end-start;
             bucket.night_minutes+=nightMinutes(start,end);
             perDate.set(day,bucket);
             start=end;
           }
         }
         for(const [day,data] of perDate){
           if(existing.some(row=>row.work_date===day))continue;
           await insert('overtime',{employee_id:e.id,work_date:day,...data,day_type:restDayType,
             status:'pending',shift_work_date:workDate,assignment_id:restPlanId,production_order_id:order?.id??null});
         }
       }else if(!restDayType&&((isOffice&&excess>=30)||(!isOffice&&excess>=45&&order))){
         const near={employeeIds:[e.id],range:{field:'work_date',from:workDate,to:addDays(workDate,2)}};
         const planWindow={...near,range:{...near.range,from:addDays(workDate,-1)}};
         const [entries, holidays, assignments, plans]=await Promise.all([
           select('overtime',near),all('holidays'),select('assignments',near),select('ot_assignments',planWindow)
         ]);
         for(let start=otStart;start<otStart+excess;){
           const nextMidnight=(Math.floor(start/1440)+1)*1440;
           const end=Math.min(nextMidnight,otStart+excess);
           const segmentDate=addDays(workDate,Math.floor(start/1440));
           if(blockedDay(periods,segmentDate))fail(409,'Đoạn làm thêm thuộc kỳ công đã khóa');
           const assignment=assignments.find(a=>a.employee_id===e.id&&a.work_date===segmentDate);
           const holiday=holidays.some(h=>h.day===segmentDate&&h.kind==='national');
           const weekend=[0,6].includes(new Date(segmentDate+'T00:00:00Z').getUTCDay());
           const day_type=holiday?'holiday':isOffice&&!assignment&&weekend?'weekly_off':'weekday';
           if(!entries.some(o=>o.employee_id===e.id&&o.work_date===segmentDate&&o.status!=='rejected')){
             // A plan identifies actual OT only when it covers the recorded segment.
             const plan=plans.find(p=>{
               if(p.status!=='planned'||!p.start_time||!p.end_time)return false;
               const dateOffset=(Date.parse(p.work_date)-Date.parse(workDate))/60000;
               const planStart=dateOffset+minutes(p.start_time);
               const planEnd=dateOffset+minutes(p.end_time)+(p.end_time<p.start_time?1440:0);
               return planStart<=start&&end<=planEnd;
             });
             await insert('overtime',{employee_id:e.id,work_date:segmentDate,minutes:end-start,
               night_minutes:nightMinutes(start,end),day_type,status:'pending',shift_work_date:workDate,
               assignment_id:plan?.id??null,production_order_id:order?.id??null});
           }
           start=end;
         }
       }
     }
     await makeAudit(user,`attendance.punch.${kind}`,e.code,null,{source,work_date:workDate,time,...evidence});return {duplicate:false,time:new Date().toISOString(),work_date:workDate,source,simulated:!!evidence.simulated};
     });
   };
   if(path==='/attendance/channels'&&method==='GET'){
     return {device_mode:deviceMode(),gps_wifi:gpsConfigured(),devices:simulationEnabled()?SIM_DEVICES:[],
       note:simulationEnabled()?'Chế độ MÔ PHỎNG: không có nhận diện sinh trắc học hoặc kết nối thiết bị thật':'Chỉ chấm công web demo'};
   }
   if(path==='/attendance/punch'&&method==='POST'){
     requireRole(user,'attendance.punch');if(!user.employee_id)fail(403,'Tài khoản không gắn với hồ sơ nhân viên');
     if(!['in','out'].includes(body.kind))fail(422,'Loại chấm công không hợp lệ');
     const e=emap.get(user.employee_id);if(!e||e.status!=='active')fail(403,'Nhân viên không hoạt động');
     if(body.channel!==undefined&&!['web','gps'].includes(body.channel))fail(422,'Kênh chấm công không hợp lệ');
     if(body.channel==='gps'){
       if(e.block!=='office')fail(403,'Kênh GPS/Wi-Fi chỉ áp dụng cho Khối Văn phòng');
       return recordPunch(e,body.kind,'gps-wifi-sim',verifyGpsWifi(body));
     }
     return recordPunch(e,body.kind,'web-demo');
   }
   const periodMatch=path.match(/^\/attendance\/periods\/(\d+)\/(confirm|lock)$/);
   if(periodMatch&&method==='POST'){
     // authorise first, then reveal period state (no 409 information leak to unauthorised roles).
     requireRole(user,periodMatch[2]==='confirm'?'attendance.confirm':'attendance.lock');
     const p=periods.find(p=>is(p.id,periodMatch[1]));if(!p||p.status!=='open')fail(409,'Kỳ công không mở');
     if(p.end>today())fail(409,`Kỳ công chưa kết thúc, đến ${p.end}`);
     const leaves=await all('leave'),ot=await all('overtime');
     const subset=periodMatch[2]==='confirm'?new Set(scope.map(e=>e.id)):new Set(emps.map(e=>e.id));
     const warnings={pending_leave:leaves.filter(l=>subset.has(l.employee_id)&&l.status==='pending'&&l.start_date<=p.end&&l.end_date>=p.start).length,
       pending_ot:ot.filter(o=>subset.has(o.employee_id)&&o.status==='pending'&&o.work_date>=p.start&&o.work_date<=p.end).length,
       unconfirmed_departments:[]};
     if(warnings.pending_leave||warnings.pending_ot)fail(409,'Còn đơn/OT chờ duyệt, chưa thể xác nhận hoặc khóa công');
     if(periodMatch[2]==='confirm'){
       requireRole(user,'attendance.confirm');const ids=[...new Set(scope.map(e=>e.department_id))];
       await update('periods',p.id,{confirmed_departments:[...new Set([...(p.confirmed_departments||[]),...ids])]});
       await makeAudit(user,'attendance.confirm',`${p.month}/${p.year}`);return {confirmed_departments:ids.length,warnings};
     }
     requireRole(user,'attendance.lock');
     const periodAtts=await select('attendance',{range:{field:'work_date',from:p.start,to:p.end}});
     if(!periodAtts.length)fail(409,'Kỳ công chưa có dữ liệu chấm công');
     // Departments with a confirming manager (Trưởng phòng/Quản đốc) must confirm; the Board has none, HR's lock covers it.
     const confirmers=(await all('users')).filter(u=>u.is_active!==false&&['dept_head','foreman'].includes(u.role)).map(u=>emap.get(u.employee_id)?.department_id);
     const present=[...new Set(periodAtts.map(a=>emap.get(a.employee_id)?.department_id).filter(Boolean))];
     const required=present.filter(d=>confirmers.some(x=>String(x)===String(d)));
     warnings.without_manager=present.filter(d=>!required.includes(d)).map(d=>dmap.get(d)?.name||String(d));
     warnings.unconfirmed_departments=required.filter(d=>!(p.confirmed_departments||[]).includes(d)).map(d=>dmap.get(d)?.name||String(d));
     if(warnings.unconfirmed_departments.length)fail(409,`Chưa xác nhận công các bộ phận: ${warnings.unconfirmed_departments.join(', ')}`);
     const locked=await lockAttendancePeriod(p.id,user.id);return {...locked,warnings};
   }
   // corrections to a LOCKED period go through a request -> director approval -> one-time apply flow.
   // Only missing days can be added; existing locked rows are never changed. Every step is audited.
   const adjCreate=path.match(/^\/attendance\/periods\/(\d+)\/adjustments$/);
   if(adjCreate&&method==='POST'){
     requireRole(user,'attendance.adjust');const p=periods.find(x=>is(x.id,adjCreate[1]));if(!p)fail(404,'Không tìm thấy kỳ công');
     if(p.status!=='locked')fail(409,'Kỳ công đang mở: dùng chức năng điều chỉnh công thông thường');
     if(!str(body.reason)||!str(body.evidence_ref))fail(422,'Cần lý do và số chứng từ/biên bản đối soát');
     if(!Array.isArray(body.rows)||!body.rows.length||body.rows.length>5000)fail(422,'Danh sách ngày công bổ sung không hợp lệ');
     // four kinds, each restoring only MISSING records of its own table.
     const kind=body.kind??'attendance_backfill';
     const TABLE={attendance_backfill:'attendance',assignment_backfill:'assignments',overtime_backfill:'overtime',shift_change_backfill:'shift_changes'}[kind];
     if(!TABLE)fail(422,'Loại điều chỉnh không hợp lệ');
     const shifts=await all('shifts');const keys=new Set();const payload=[];
     const existingDays=new Set((await select(TABLE,{range:{field:'work_date',from:p.start,to:p.end}})).filter(r=>TABLE!=='shift_changes'||r.status!=='rejected').map(a=>a.employee_id+':'+a.work_date));
     for(const r of body.rows){
       const e=scope.find(x=>x.code===r.employee_code);if(!e)fail(404,'Nhân viên ngoài phạm vi: '+String(r.employee_code));
       if(!isCalendarDate(r.work_date)||r.work_date<p.start||r.work_date>p.end)fail(422,'Ngày ngoài kỳ: '+String(r.work_date));
       if((e.hired_on&&r.work_date<e.hired_on)||(e.resigned_on&&r.work_date>e.resigned_on))fail(422,`Ngày ${r.work_date} ngoài thời gian làm việc của ${e.code}`);
       const k=`${e.id}:${r.work_date}`;if(keys.has(k))fail(422,'Trùng ngày trong yêu cầu');keys.add(k);
       if(existingDays.has(k))fail(409,`${e.code} đã có dữ liệu ngày ${r.work_date}; không ghi đè dữ liệu đã khóa`);
       if(kind==='attendance_backfill'){
         const shift=shifts.find(x=>x.code===r.shift);if(!shift)fail(422,'Ca làm việc không hợp lệ');
         let row;
         if(r.status==='leave'){
           if(!['annual','holiday','sick','unpaid','maternity'].includes(r.leave_kind))fail(422,'Loại nghỉ không hợp lệ');
           const paid=['annual','holiday'].includes(r.leave_kind);
           row={status:'leave',leave_kind:r.leave_kind,work_day:paid?1:0,unpaid:r.leave_kind==='unpaid',worked_hours:0,paid_minutes:paid?measureWork(shift,shift.start,shift.end).standard_minutes:0};
         }else{
           const {shiftEnd,actualEnd,...m}=measureWork(shift,r.check_in,r.check_out,0);
           row={...m,check_in:r.check_in,check_out:r.check_out};
         }
         payload.push({employee_id:e.id,work_date:r.work_date,shift:shift.code,deduction_day:0,...row});
       }else if(kind==='assignment_backfill'){
         const shift=shifts.find(x=>x.code===r.shift);if(!shift)fail(422,'Ca làm việc không hợp lệ');
         payload.push({employee_id:e.id,work_date:r.work_date,shift_id:shift.id,created_by:user.id});
       }else if(kind==='overtime_backfill'){
         const minutes=Number(r.minutes),night=Number(r.night_minutes??0);
         if(!Number.isInteger(minutes)||minutes<1||minutes>720||!Number.isInteger(night)||night<0||night>minutes)fail(422,'Số phút làm thêm không hợp lệ');
         if(!['weekday','weekly_off','holiday'].includes(r.day_type))fail(422,'Loại ngày làm thêm không hợp lệ');
         if(!str(r.approval_ref))fail(422,'Cần số phiếu duyệt OT gốc (approval_ref)');
         payload.push({employee_id:e.id,work_date:r.work_date,minutes,night_minutes:night,day_type:r.day_type,status:'approved',approval_ref:str(r.approval_ref),reason:'Bổ sung OT đã duyệt từ chứng từ gốc'});
       }else{
         const cur=shifts.find(x=>x.code===r.current),req=shifts.find(x=>x.code===r.requested);
         if(!cur||!req||cur.id===req.id)fail(422,'Ca hiện tại/ca đề nghị không hợp lệ');
         if(!['approved','rejected'].includes(r.status))fail(422,'Trạng thái đổi ca phải là approved hoặc rejected');
         payload.push({code:`BF-${p.year}${String(p.month).padStart(2,'0')}-${e.code}-${r.work_date}`,employee_id:e.id,work_date:r.work_date,current:cur.code,requested:req.code,requested_shift_id:req.id,status:r.status,reason:'Bổ sung đơn đổi ca từ chứng từ gốc'});
       }
     }
     const created=await insert('period_adjustments',{period_id:p.id,kind,status:'pending',reason:str(body.reason),evidence_ref:str(body.evidence_ref),payload,requested_by:user.id});
     await makeAudit(user,'period.adjustment.request',created.id,null,{kind,period:`${p.month}/${p.year}`,rows:payload.length});
     return {id:created.id,kind,status:'pending',rows:payload.length};
   }
   if(path==='/attendance/adjustments'&&method==='GET'){
     if(!['hr','director'].includes(role))fail(403,'Không có quyền xem yêu cầu điều chỉnh kỳ khóa');
     return (await all('period_adjustments')).reverse().map(a=>({...a,rows:Array.isArray(a.payload)?a.payload.length:0,payload:undefined}));
   }
   const adjDecision=path.match(/^\/attendance\/adjustments\/(\d+)\/decision$/);
   if(adjDecision&&method==='POST'){
     requireRole(user,'attendance.adjust_approve');
     const a=(await all('period_adjustments')).find(x=>is(x.id,adjDecision[1]));if(!a)fail(404,'Không tìm thấy yêu cầu');
     if(a.status!=='pending')fail(409,'Yêu cầu đã được xử lý');if(a.requested_by===user.id)fail(403,'Không tự duyệt yêu cầu của mình');
     if(typeof body.approve!=='boolean')fail(422,'Quyết định phải là true hoặc false');
     if(!body.approve&&!str(body.note))fail(422,'Cần nhập lý do từ chối');
     return withTransaction(async()=>{
       const fresh=await lockRow('period_adjustments',a.id);if(fresh?.status!=='pending')fail(409,'Yêu cầu đã được xử lý');
       await update('period_adjustments',a.id,{status:body.approve?'approved':'rejected',decided_by:user.id,decided_at:new Date().toISOString(),decision_note:str(body.note)});
       await makeAudit(user,'period.adjustment.decision',a.id,{status:a.status},{status:body.approve?'approved':'rejected'});
       if(!body.approve)return {status:'rejected'};
       const applied=await applyPeriodAdjustment(a.id,user.id);
       return {...applied,note:'Nếu kỳ đã có bảng lương nháp, Kế toán dùng "Bổ sung nhân viên còn thiếu" trước khi trình duyệt; bảng lương đã phát hành không bị sửa.'};
     });
   }
   if(path==='/attendance/adjust'&&method==='POST'){
     requireRole(user,'attendance.adjust');const rid=Number(body.record_id);const rec=Number.isSafeInteger(rid)&&rid>0?(await select('attendance',{ids:[rid]})).find(r=>ids.has(r.employee_id)):null;if(!rec)fail(404,'Không tìm thấy bản ghi công');
     if(blockedDay(periods,rec.work_date)||rec.locked)fail(409,'Không sửa công đã khóa');if(!str(body.reason))fail(422,'Phải ghi lý do điều chỉnh');
     const explanation=(await all('leave')).find(l=>l.employee_id===rec.employee_id&&l.kind==='explanation'&&l.status==='approved'&&l.start_date<=rec.work_date&&l.end_date>=rec.work_date);
     if(!explanation)fail(409,'Cần đơn giải trình đã duyệt');
     const patch={};
     for(const k of ['check_in','check_out'])if(body[k]){const val=String(body[k]);patch[k]=val.includes('T')?val.slice(11,16):val;minutes(patch[k]);}
     if(!Object.keys(patch).length)fail(422,'Chưa có giờ cần điều chỉnh');
     const shift=(await all('shifts')).find(s=>s.code===rec.shift||s.code===String(rec.shift).replace(/^C(?=\d)/,'CA'));
     if(!shift)fail(409,'Không xác định được ca');
     const ci=patch.check_in??rec.check_in,co=patch.check_out??rec.check_out;
     if(ci&&co){const {shiftEnd,actualEnd,...measured}=measureWork(shift,ci,co,0);Object.assign(patch,measured);}
     else Object.assign(patch,{late_level:0,deduction_day:0,status:'missing_out',work_day:0,worked_hours:0});
     await update('attendance',rec.id,{...patch,explained:true});await makeAudit(user,'attendance.adjust',rec.id,rec,{...rec,...patch,explained:true});return {ok:true};
   }
   if(path==='/attendance/close-day'&&method==='POST'){requireRole(user,'attendance.closeday');return {ok:true,note:'Không tự ghi dữ liệu thiết bị thiếu; chỉ ghi nhận sự kiện thực tế.'};}
   if(path==='/attendance/device-events'&&method==='POST'){
     if(!simulationEnabled())fail(501,'Tích hợp máy chấm công chưa được cấu hình (bật HRPAYROLL_DEVICE_MODE=simulated để dùng chế độ mô phỏng)');
     requireRole(user,'device.ingest');
     const device=SIM_DEVICES.find(d=>d.id===(body.device_id??SIM_DEVICES[0].id));if(!device)fail(422,'Thiết bị mô phỏng không tồn tại');
     if(!device.methods.includes(body.method))fail(422,'Phương thức phải là face hoặc fingerprint');
     const eventId=str(body.event_id);if(!/^[A-Za-z0-9._:-]{4,64}$/.test(eventId))fail(422,'Thiếu mã sự kiện thiết bị (event_id) hợp lệ');
     const e=emps.find(x=>x.code===str(body.employee_code));if(!e)fail(404,'Không tìm thấy nhân viên');
     const replay=(await select('attendance',{employeeIds:[e.id],extraAny:[['device_event_id',eventId],['device_event_out',eventId]]}))[0];
     if(replay)return {duplicate:true,mode:'simulated',simulated:true,event_id:eventId,work_date:replay.work_date};
     const result=await recordPunch(e,body.kind,`device-sim:${body.method}`,{device_id:device.id,device_event_id:eventId,simulated:true});
     return {...result,mode:'simulated',device_id:device.id,event_id:eventId,warning:'Mô phỏng – không có nhận diện sinh trắc học thật'};
   }
   fail(404,'Không tìm thấy API chấm công');
 }
}
