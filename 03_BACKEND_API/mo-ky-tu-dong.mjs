// Netlify Scheduled Function - opens the next timesheet period, fixed-date holidays and the new
// year's leave quota every day (idempotent). It never generates attendance or payroll data.
import { ensurePeriods } from './lib/periods.mjs';
import { today } from './lib/auth.mjs';
import { audit, all } from './lib/db.mjs';

import employeesRoute from './lib/routes/employees.mjs';

async function applyDueEmploymentChanges(date){
  const [emps,deps,users]=await Promise.all(['employees','departments','users'].map(all));
  const emap=new Map(emps.map(e=>[e.id,e])),dmap=new Map(deps.map(d=>[d.id,d]));
  let applied=0,failed=0;
  for(const employee of emps.filter(e=>e.status==='active')){
    const resignation=employee.resigned_on&&employee.resigned_on<date;
    const pending=employee.pending_transfer;
    if(!resignation&&(!pending||pending.effective_date>date))continue;
    const type=resignation?'resign':'transfer';
    const actorId=resignation?(employee.employment_history??[]).findLast(e=>e.event==='resignation_notice'&&e.effective_date===employee.resigned_on)?.by:pending.by;
    const user=users.find(u=>u.id===actorId&&u.role==='hr'&&u.is_active!==false&&!u.is_locked);
    try{
      if(!user)throw new Error('Người ghi nhận thay đổi không còn quyền nhân sự');
      await employeesRoute({path:`/employees/${employee.id}/${type}`,method:'POST',body:{},user,role:user.role,emps,scope:emps,deps,emap,dmap});
      applied++;
    }catch(err){
      failed++;
      await audit(null,'employee.lifecycle_scheduled_error',employee.code,null,{type,reason:err.status?err.message:'Không thể hoàn tất thay đổi hồ sơ'});
    }
  }
  return {applied,failed};
}

export default async function handler() {
  try {
    const result = await ensurePeriods(today());
    if (result.created.length || result.holidays_added || result.leave_balances_opened) await audit(null, 'period.open.scheduled', today(), null, result);
    const employment=await applyDueEmploymentChanges(today());
    return new Response(JSON.stringify({ ok: employment.failed===0, ...result, employment }), { headers: { 'content-type': 'application/json' } });
  } catch (err) {
    console.error('HRPayroll scheduled period open failed', err?.stack || err);
    return new Response(JSON.stringify({ ok: false }), { status: 500, headers: { 'content-type': 'application/json' } });
  }
}
export const config = { schedule: '@daily' };
