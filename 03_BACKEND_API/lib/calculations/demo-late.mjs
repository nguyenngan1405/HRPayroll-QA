// SRS simulation only; never enabled in real environment.
export function demoLateEnabled(config){return process.env.HRPAYROLL_ENVIRONMENT==='demo'&&config?.demo_late_policy===true;}
export function demoLateRows(rows,employee,config,prior=[]){
 if(!demoLateEnabled(config)||employee.block!=='office'||employee.work_type==='part_time')return {rows,penalty:0};
 const used=new Map();let penalty=0;
 for(const a of prior){if(a.shift==='HC'&&a.check_in&&a.late_minutes>0&&a.late_minutes<=5&&!a.rest_day_type){const m=a.work_date.slice(0,7);used.set(m,Math.min(3,(used.get(m)||0)+1));}}
 const result=[...rows].sort((a,b)=>String(a.work_date).localeCompare(String(b.work_date))).map(a=>{
 if(a.shift!=='HC'||!a.check_in||!a.check_out||a.status==='leave'||a.rest_day_type)return a;
 const late=Math.max(0,Number(a.late_minutes)||0),month=a.work_date.slice(0,7),count=used.get(month)||0;
 if(late>0&&late<=5&&count<3)used.set(month,count+1);
 const level=late<=0||(late<=5&&count<3)?0:late<=30?1:late<=90?2:3;
 const late_penalty=level===1?30000:0;penalty+=late_penalty;
 const deduction=level===2?.25:level===3&&!a.demo_explanation_approved?.5:0;
 const early=Math.max(0,Number(a.early_minutes)||0),standard=Number(a.standard_minutes)||480;
 return {...a,late_level:level,late_penalty,regular_minutes:Math.max(0,standard*(1-deduction)-early),work_day:Math.max(0,1-deduction-early/standard),deduction_day:0};
 });return {rows:result,penalty};
}
