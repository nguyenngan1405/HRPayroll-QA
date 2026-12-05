import test from 'node:test';
import assert from 'node:assert/strict';
import {generatePeriod} from '../03_BACKEND_API/lib/demo-history.mjs';
import {demoLateRows} from '../03_BACKEND_API/lib/calculations/demo-late.mjs';
process.env.HRPAYROLL_ENVIRONMENT='demo';
test('200 demo profiles: deterministic attendance, cutoff, stored days and explanation match payroll rule',()=>{
 const employees=Array.from({length:200},(_,i)=>({id:i+1,code:`NV${i+1}`,block:'office',work_type:'full_time'}));
 const config={demo_late_policy:true};
 const args={period:{year:2026,month:9,start:'2026-09-01',end:'2026-09-30'},lastDay:'2026-09-29',employees,contractsByEmployee:new Map(employees.map(e=>[e.id,[{start_date:'2026-07-01'}]])),holidayDays:new Set(['2026-09-01','2026-09-02']),shiftByCode:new Map([['HC',{id:1,code:'HC',block:'office',start:'08:00',end:'17:30',break_minutes:90}]]),account:()=>999,supervisor:()=>({id:999}),closed:true,resume:false,calendarModel:true,officeDays:new Set([1,2,3,4,5,6]),demoConfig:config};
 const result=generatePeriod(args);assert.deepEqual(result,generatePeriod(args));assert.ok(result.attendance.every(a=>a.work_date<=args.lastDay));
 const approved=new Set(result.leaveRequests.filter(l=>l.kind==='explanation'&&l.status==='approved').map(l=>`${l.employee_id}:${l.start_date}`));
 for(const e of employees){const rows=result.attendance.filter(a=>a.employee_id===e.id);const recalc=demoLateRows(rows.map(a=>({...a,demo_explanation_approved:approved.has(`${e.id}:${a.work_date}`)})),e,config).rows;assert.deepEqual(rows.map(a=>[a.work_day,a.late_level,a.late_penalty]),recalc.map(a=>[a.work_day,a.late_level,a.late_penalty]));}
 assert.ok(result.attendance.some(a=>a.late_penalty===30000));assert.ok(result.attendance.some(a=>a.late_level===2));assert.ok(result.leaveRequests.some(l=>l.kind==='explanation'&&l.status==='approved'));assert.ok(result.leaveRequests.some(l=>l.kind==='explanation'&&l.status==='rejected'));
});
