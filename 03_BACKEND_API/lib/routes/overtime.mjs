import { all, one, select, update, withTransaction, lockRow } from '../db.mjs';
import { requireRole, fail } from '../auth.mjs';
import { page, match, visible, blockedDay, makeAudit } from '../http-helpers.mjs';
import { OT_LIMITS, otDayLimitReasons, selectEffectivePolicy } from '../payroll.mjs';
import { canDecide } from '../approval.mjs';

export default async function handle(ctx) {
 const { path, method, params, body, user, emps, emap }=ctx;
 if(path.startsWith('/overtime')&&user.role==='admin')fail(403,'Admin không truy cập nghiệp vụ làm thêm giờ');
 if(path==='/overtime'&&method==='GET'){
  const users=await all('users');
  const decision=o=>o.status==='pending'&&emap.get(o.employee_id)?canDecide({approver:user,employee:emap.get(o.employee_id),users,emps,date:o.work_date}):{ok:false};
  const records=(await all('overtime')).filter(x=>(visible(user,emps,x.employee_id)||decision(x).ok)&&(!params.get('status')||x.status===params.get('status'))).reverse();
  return page(records.map(o=>({...o,can_decide:decision(o).ok===true,employee:emap.get(o.employee_id)?.full_name,code:emap.get(o.employee_id)?.code,
    date:o.work_date,hours:Math.round((o.minutes||0)/60*100)/100,night_hours:Math.round((o.night_minutes||0)/60*100)/100,
    planned:!!o.assignment_id,has_order:!!o.production_order_id})),params);
 }
 const otMatch=path.match(/^\/overtime\/(\d+)\/decision$/);
 if(otMatch&&method==='POST'){
  requireRole(user,'ot.approve');
  const entry=await one('overtime',otMatch[1]);
  if(!entry)fail(403,'Ngoài phạm vi quản lý');
  return withTransaction(async()=>{
  const employee=await lockRow('employees',entry.employee_id);
  const o=await lockRow('overtime',entry.id);
  if(!o||!employee)fail(403,'Ngoài phạm vi quản lý');
  const users=await all('users');
  if(o.employee_id===user.employee_id)fail(403,'Không tự duyệt OT');
  const right=canDecide({approver:user,employee,users,emps,date:o.work_date});if(!right.ok)fail(403,right.reason);
  if(o.status!=='pending')fail(409,'OT đã được xử lý');
  if(typeof body.approve!=='boolean')fail(422,'Quyết định phải là true hoặc false');
  if(blockedDay(await all('periods'),o.work_date))fail(409,'Kỳ công đã khóa');
  // Rows come from clocked work, so a plan violation must not erase wages owed.
  const status=body.approve?'approved':'rejected';
  const warnings=[];
  if(body.approve){
    const year=o.work_date.slice(0,4),month=o.work_date.slice(0,7);
    const history=await select('overtime',{employeeIds:[employee.id],status:'approved',range:{field:'work_date',from:year+'-01-01',to:year+'-12-31'}});
    const hours=rows=>rows.reduce((sum,row)=>sum+Number(row.minutes||0)/60,0)+Number(o.minutes||0)/60;
    const config=selectEffectivePolicy(await all('policies'),'config',o.work_date)??{};
    const yearLimit=Math.min(Number(config.ot_limit_year_hours??OT_LIMITS.year_hours),OT_LIMITS.year_hours);
    const monthLimit=Math.min(Number(config.ot_limit_month_hours??OT_LIMITS.month_hours),OT_LIMITS.month_hours);
    if(hours(history)>yearLimit)warnings.push(`Giờ thực làm vượt ${yearLimit} giờ/năm`);
    if(hours(history.filter(x=>x.work_date.startsWith(month)))>monthLimit)warnings.push(`Giờ thực làm vượt ${monthLimit} giờ/tháng`);
    const [attendance]=await select('attendance',{employeeIds:[employee.id],range:{field:'work_date',from:o.work_date,to:o.work_date}});
    const dayRows=[...history.filter(x=>x.work_date===o.work_date),o];
    const normalHours=Number(attendance?.standard_minutes||480)/60;
    warnings.push(...otDayLimitReasons({regime:employee.ot_regime,partTime:employee.work_type==='part_time',restDay:dayRows.every(x=>['holiday','weekly_off'].includes(x.day_type)),
      normalHours,regularHours:Number(attendance?.regular_minutes??normalHours*60)/60,otHours:hours(dayRows.slice(0,-1))}));
  }
  await update('overtime',o.id,{status,approved_by:user.id,decided_at:new Date().toISOString(),decision_via:right.via,compliance_warnings:warnings});
  await makeAudit(user,'ot.decision',o.id,{status:o.status},{status,warnings});return {status,warnings};});
 }
}
