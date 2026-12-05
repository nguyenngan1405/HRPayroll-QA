import { all, select, insert, bulk, update, lockRow, withTransaction } from '../db.mjs';
import { minutes } from '../calculations/work-time.mjs';
import { requireRole, fail } from '../auth.mjs';
import { visible, makeAudit, str, blockedDay, addDays } from '../http-helpers.mjs';
import { isCalendarDate } from '../validation/date.mjs';
import { isWeeklyRestDay } from '../calculations/work-calendar.mjs';
import { contractLastDate } from '../validation/contract.mjs';
import { PAID_HOLIDAY_KINDS } from '../calculations/period-payroll.mjs';
import { otDayLimitReasons, selectEffectivePolicy, OT_LIMITS } from '../payroll.mjs';

export default async function handle(ctx) {
 const { path, method, body, user, emps, scope }=ctx;
 if(path==='/production-orders'&&method==='GET'){
  requireRole(user,'production_order.manage');return (await all('production_orders')).filter(o=>scope.some(e=>e.department_id===o.department_id));
 }
 if(path==='/production-orders'&&method==='POST'){
  requireRole(user,'production_order.manage');
  const own=emps.find(e=>e.id===user.employee_id);
  const department_id=Number(body.department_id??own?.department_id);
  if(!scope.some(e=>e.department_id===department_id))fail(403,'Lệnh sản xuất ngoài phạm vi quản lý');
  if(!isCalendarDate(body.work_date)||!str(body.code))fail(422,'Mã lệnh và ngày sản xuất không hợp lệ');
  if(blockedDay(await all('periods'),body.work_date))fail(409,'Kỳ công đã khóa');
  const orders=await all('production_orders');if(orders.some(o=>o.code===str(body.code)))fail(409,'Mã lệnh sản xuất đã tồn tại');
  // store only known fields (no mass assignment of status/ids).
  const created=await insert('production_orders',{code:str(body.code),title:str(body.title)||null,work_date:body.work_date,start_date:isCalendarDate(body.start_date)?body.start_date:body.work_date,end_date:isCalendarDate(body.end_date)?body.end_date:body.work_date,department_id,status:'active',created_by:user.id});await makeAudit(user,'production_order.create',created.id);return created;
 }
 if(path==='/overtime-assignments/mine'&&method==='GET'){
  return user.employee_id?(await select('ot_assignments',{employeeIds:[user.employee_id]})).filter(a=>a.status!=='cancelled'):[];
 }
 if(path==='/overtime-assignments'&&method==='GET'){
  requireRole(user,'ot.assign');
  const [assignments,orders]=await Promise.all([all('ot_assignments'),all('production_orders')]);
  const members=new Map(scope.map(e=>[e.id,e]));
  const departments=new Set(scope.map(e=>e.department_id));
  const codes=new Map(orders.filter(o=>departments.has(o.department_id)).map(o=>[o.id,o.code]));
  return assignments.filter(a=>members.has(a.employee_id)).map(a=>{
    const employee=members.get(a.employee_id);
    return {...a,code:employee.code,employee:employee.full_name,
      production_order_code:codes.get(Number(a.production_order_id))??null};
  });
 }
 if((path==='/overtime-assignments'||path==='/overtime-assignments/preview')&&method==='POST'){
  const preview=path.endsWith('/preview');
  requireRole(user,'ot.assign');const codes=Array.isArray(body.employee_codes)?body.employee_codes:[];
  if(!isCalendarDate(body.work_date))fail(422,'Ngày làm thêm không hợp lệ');
  const start=body.start_time,end=body.end_time;
  const hasTimes=start!=null||end!=null;
  const timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if(hasTimes&&(!timePattern.test(start)||!timePattern.test(end)||start===end))fail(422,'Giờ bắt đầu và giờ kết thúc tăng ca không hợp lệ');
  const hours=hasTimes?((minutes(end)-minutes(start)+1440)%1440)/60:Number(body.hours);
  if(!Number.isFinite(hours)||hours<=0||hours>12)fail(422,'Số giờ làm thêm không hợp lệ');
  const targets=scope.filter(e=>codes.includes(e.code)&&e.status==='active').sort((a,b)=>a.id-b.id);
  if(!targets.length)fail(422,'Chưa chọn nhân viên thuộc phạm vi');
  if(new Set(codes).size!==targets.length)fail(403,'Có nhân viên ngoài phạm vi hoặc không hoạt động');
  if(user.role==='foreman'&&targets.some(e=>e.block!=='production'||(body.production_team!=null&&(e.production_team||'')!==body.production_team)))fail(403,'Nhân viên ngoài tổ sản xuất đã chọn');
  return withTransaction(async()=>{
    for(const target of targets)await lockRow('employees',target.id);
    const periods=await all('periods');
    if(blockedDay(periods,body.work_date)||(hasTimes&&end<start&&end!=='00:00'&&blockedDay(periods,addDays(body.work_date,1))))fail(409,'Kỳ công đã khóa');
    const orderCode=str(body.production_order_code);
    const orderId=body.production_order_id;
    const order=orderCode||orderId!=null?(await all('production_orders')).find(o=>orderCode?o.code===orderCode:o.id===Number(orderId)):null;
    if(orderCode||orderId!=null){
      requireRole(user,'production_order.manage');
      if(!order||order.status!=='active'||targets.some(e=>e.department_id!==order.department_id))fail(422,'Lệnh sản xuất không hợp lệ hoặc ngoài phạm vi phân công');
      if(body.work_date<(order.start_date??order.work_date)||body.work_date>(order.end_date??order.work_date))fail(422,'Ngày tăng ca ngoài thời gian của lệnh sản xuất');
    }
    const year=body.work_date.slice(0,4),month=body.work_date.slice(0,7);
    const filter={employeeIds:targets.map(e=>e.id),range:{field:'work_date',from:year+'-01-01',to:year+'-12-31'}};
    const plans=(await select('ot_assignments',filter)).filter(x=>x.status!=='cancelled');
    const actual=(await select('overtime',filter)).filter(x=>x.status!=='rejected');
    const existing=plans.filter(x=>x.work_date===body.work_date);
    const skipped=[],rows=[],warnings=[];
    const date=body.work_date;
    const [contracts,holidays,policies,shifts,shiftAssignments,leaves]=await Promise.all([
      all('contracts'),all('holidays'),all('policies'),all('shifts'),
      select('assignments',{employeeIds:targets.map(e=>e.id),range:{field:'work_date',from:date,to:date}}),all('leave'),
    ]);
    const config=selectEffectivePolicy(policies,'config',date)??{};
    const shiftCodes=new Map(shifts.map(s=>[s.id,s.code]));
    const assignmentByEmployee=new Map(shiftAssignments.map(a=>[a.employee_id,shiftCodes.get(a.shift_id)]));
    for(const target of targets){
      const e=await lockRow('employees',target.id);
      if(e.status!=='active'||e.department_id!==target.department_id||e.production_team!==target.production_team||(e.resigned_on&&date>e.resigned_on)){skipped.push(e.code+': hồ sơ không còn phù hợp');continue;}
      if(leaves.some(l=>l.employee_id===e.id&&l.status==='approved'&&l.kind!=='explanation'&&l.start_date<=date&&l.end_date>=date)){skipped.push(e.code+': đang nghỉ phép');continue;}
      if(existing.some(x=>x.employee_id===e.id)){skipped.push(e.code+': đã có phân công OT ngày này');continue;}
      // Use the same rest day and regular-hours rules when assigning and recording overtime.
      const c=contracts.filter(x=>x.employee_id===e.id&&x.start_date<=date&&(!contractLastDate(x)||contractLastDate(x)>=date)&&
        (x.status!=='terminated'||x.terminated_on)).sort((a,b)=>b.start_date.localeCompare(a.start_date))[0];
      const holiday=holidays.some(h=>h.day===date&&PAID_HOLIDAY_KINDS.has(h.kind??'national')&&
        (!h.applies_to||h.applies_to==='all'||h.applies_to===e.block));
      const restDay=holiday||isWeeklyRestDay({date,employee:e,contract:c,config,assignedShift:assignmentByEmployee.get(e.id)});
      const partTime=(c?.work_type??e.work_type)==='part_time';const normal=Number(c?.daily_schedule_hours)||Number(c?.normal_hours)||(partTime?4:8);
      const daily=new Map();
      for(const row of plans.filter(x=>x.employee_id===e.id))daily.set(row.work_date,Number(row.hours||0));
      const actualDaily=new Map();
      for(const row of actual.filter(x=>x.employee_id===e.id))actualDaily.set(row.work_date,(actualDaily.get(row.work_date)??0)+Number(row.minutes||0)/60);
      for(const [day,value] of actualDaily)daily.set(day,Math.max(value,daily.get(day)??0));
      const reasons=otDayLimitReasons({regime:e.ot_regime,partTime,restDay,normalHours:normal,regularHours:restDay?0:normal,otHours:hours+(daily.get(date)??0)});
      const monthHours=[...daily].filter(([day])=>day.startsWith(month)).reduce((sum,[,value])=>sum+value,0);
      const yearHours=[...daily.values()].reduce((sum,value)=>sum+value,0);
      const monthLimit=Math.min(Number(config.ot_limit_month_hours??OT_LIMITS.month_hours),OT_LIMITS.month_hours);
      const yearLimit=Math.min(Number(config.ot_limit_year_hours??OT_LIMITS.year_hours),OT_LIMITS.year_hours);
      if(monthHours+hours>monthLimit)reasons.push(`Vượt giới hạn ${monthLimit} giờ/tháng`);
      if(yearHours+hours>yearLimit)reasons.push(`Vượt giới hạn ${yearLimit} giờ/năm`);
      if(hasTimes&&assignmentByEmployee.has(e.id)){
        const shift=shifts.find(s=>s.code===assignmentByEmployee.get(e.id));
        if(shift?.start&&shift?.end&&shift.code!=='OFF'){const a=minutes(start),b=a+hours*60,c=minutes(shift.start),d=c+(minutes(shift.end)-c+1440)%1440;if([-1440,0,1440].some(k=>a<d+k&&b>c+k))reasons.push('Trùng giờ ca chính');}
      }
      if(reasons.length){skipped.push(`${e.code}: ${reasons.join(', ')}`);continue;}
      rows.push({employee_id:e.id,employee:e.full_name,code:e.code,work_date:body.work_date,hours,start_time:hasTimes?start:null,end_time:hasTimes?end:null,reason:str(body.reason)||null,production_order_id:order?.id??null,status:'planned',created_by:user.id});}
    if(preview)return {eligible:rows.map(r=>r.code),skipped,warnings,employees:targets.map(e=>({code:e.code,shift:assignmentByEmployee.get(e.id)??null,eligible:rows.some(r=>r.code===e.code)}))};
    const records=rows.length?await bulk('ot_assignments',rows):[];
    if(records.length){const users=await all('users');for(const r of records)for(const u of users.filter(u=>u.employee_id===r.employee_id&&u.is_active!==false))await insert('notifications',{user_id:u.id,employee_id:r.employee_id,kind:'ot_assigned',title:'Lịch tăng ca',message:`${r.work_date}: ${r.start_time??''}–${r.end_time??''} (${r.hours} giờ)`,status:'unread'});}
    await makeAudit(user,'ot.assign',records.length,null,{work_date:body.work_date,employees:records.map(r=>r.code)});return {assigned:records,created:records.length,skipped,warnings};
  });
 }
 const cancelMatch=path.match(/^\/overtime-assignments\/(\d+)\/cancel$/);
 if(cancelMatch&&method==='POST'){
  requireRole(user,'ot.assign');return withTransaction(async()=>{
    const item=await lockRow('ot_assignments',cancelMatch[1]);if(!item||!visible(user,emps,item.employee_id))fail(403,'Không có quyền');
    if(item.status==='cancelled')fail(409,'Phân công đã hủy');if(blockedDay(await all('periods'),item.work_date))fail(409,'Kỳ công đã khóa');
    await update('ot_assignments',item.id,{status:'cancelled',cancelled_by:user.id});await makeAudit(user,'ot.assign.cancel',item.id);return {status:'cancelled'};
  });
 }
}
