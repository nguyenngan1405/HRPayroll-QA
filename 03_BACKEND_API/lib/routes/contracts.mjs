import { all, one, insert, update } from '../db.mjs';
import { requireRole, fail, today } from '../auth.mjs';
import { page, match, visible, makeAudit, str } from '../http-helpers.mjs';
import { validateContract, isCalendarDate, contractLastDate, hasContractMonths, consecutiveFixedTerms, requiredNotice, noticeGiven } from '../validation/contract.mjs';

import { selectEffectivePolicy } from '../payroll.mjs';
import { payrollPolicies2026 } from '../calculations/policies-2026.mjs';

export default async function handle(ctx) {
 const { path, method, params, body, user, emps, emap }=ctx;
 // Contract records; HR only can edit. Historical contracts remain visible to HR and Director.
 if(path==='/contracts/types'&&method==='GET'){
   requireRole(user,'contract.view');return {kinds:[
    {value:'indefinite',label:'Không xác định thời hạn'},{value:'fixed_term',label:'Xác định thời hạn'}],
    work_types:[{value:'full_time',label:'Toàn thời gian'},{value:'part_time',label:'Không trọn thời gian'}],
    probation_grades:[{value:'manager',label:'Quản lý',max_days:180},{value:'degree',label:'Cao đẳng trở lên',max_days:60},
      {value:'vocational',label:'Trung cấp nghề',max_days:30},{value:'other',label:'Công việc khác',max_days:6}]};
 }
 if(path==='/contracts'&&method==='GET'){
   requireRole(user,'contract.view');const contracts=await all('contracts');
   return page(contracts.filter(c=>!params.get('kind')||c.kind===params.get('kind')||(params.get('kind')==='fixed_term'&&c.kind==='short_term'))
    .filter(c=>!params.get('employee_code')||match(`${emap.get(c.employee_id)?.code||''} ${emap.get(c.employee_id)?.full_name||''}`,params.get('employee_code')))
    .reverse().map(c=>({...c,employee_code:emap.get(c.employee_id)?.code,employee:emap.get(c.employee_id)?.full_name,
      kind_label:({indefinite:'Không xác định thời hạn',fixed_term:'Xác định thời hạn',probation:'Hợp đồng thử việc riêng',short_term:'Xác định thời hạn'})[c.kind],
      insured:null,tax_mode:hasContractMonths(c,3)?'progressive':'flat'})),params,15);
 }
 if(path==='/contracts'&&method==='POST'){
   requireRole(user,'contract.manage');const employee=emps.find(e=>e.code===body.employee_code);
   if(!employee)fail(422,'Không tìm thấy nhân viên hợp đồng');
   validateContract(body);
   const workType=body.work_type??employee.work_type??'full_time';
   if(!['full_time','part_time'].includes(workType))fail(422,'Hình thức làm việc không hợp lệ');
   const policy=selectEffectivePolicy(await all('policies'),'minimum_wage',body.start_date)
     ??selectEffectivePolicy(payrollPolicies2026,'minimum_wage',body.start_date);
   const region=body.minimum_wage_region??employee.minimum_wage_region;
   const unit=body.pay_unit??'month';
   const rates=policy?.regional_rates?.[region];
   // Probation: the 85% rule is checked in validateContract; the OFFICIAL wage must still meet the regional minimum.
   if(policy&&body.kind==='probation'){
     if(!rates)fail(422,'Cần xác định vùng lương tối thiểu tại nơi làm việc');
     if(unit==='month'&&(body.work_type??workType)!=='part_time'&&Number(body.official_salary)<rates.month)fail(422,'Lương chính thức sau thử việc thấp hơn mức tối thiểu vùng');
   }
   if(policy&&body.kind!=='probation'){
     if(!rates && Number(body.salary)<Math.min(...Object.values(policy.regional_rates).map(r=>r[unit==='month'?'month':'hour'])))fail(422,'Mức lương thấp hơn mức tối thiểu vùng');
     if(!rates)fail(422,'Cần xác định vùng lương tối thiểu tại nơi làm việc');
     const hours=Number(body.normal_hours);
     const hourlyComparison=unit!=='month'||workType==='part_time';
     if(hourlyComparison&&unit!=='hour'&&(!Number.isFinite(hours)||hours<=0))fail(422,'Cần số giờ làm việc bình thường theo đơn vị trả lương');
     const comparable=hourlyComparison&&unit!=='hour'?Number(body.salary)/hours:Number(body.salary);
     if(comparable<rates[hourlyComparison?'hour':'month'])fail(422,'Mức lương thấp hơn mức tối thiểu vùng áp dụng');
   }
   const monthlyInsurance=body.insurance_salary;
   if(monthlyInsurance!=null&&(!Number.isFinite(Number(monthlyInsurance))||Number(monthlyInsurance)<0))fail(422,'Căn cứ đóng bảo hiểm không hợp lệ');
   const records=await all('contracts');
   if(['fixed_term','short_term'].includes(body.kind)&&consecutiveFixedTerms(records,employee.id)>=2&&body.statutory_exception!==true)fail(422,'Đã ký 2 hợp đồng xác định thời hạn liên tiếp: hợp đồng tiếp theo phải là không xác định thời hạn (Điều 20 BLLĐ)');
   if(records.some(c=>c.employee_id===employee.id&&(c.status!=='terminated'||c.terminated_on)&&(!contractLastDate(c)||contractLastDate(c)>=body.start_date)&&(!body.end_date||c.start_date<=body.end_date)))fail(409,'Thời hạn hợp đồng bị chồng lấn');
   const created=await insert('contracts',{...body,kind:body.kind==='short_term'?'fixed_term':body.kind,is_seasonal:body.kind==='short_term'||body.is_seasonal===true,work_type:workType,minimum_wage_region:region,employee_id:employee.id,contract_no:body.contract_no||`HD-${new Date().getFullYear()}-${crypto.randomUUID().slice(0,8).toUpperCase()}`,status:'active'});
   if((body.pay_unit??'month')==='month'&&body.start_date<=today()&&(!body.end_date||body.end_date>=today()))await update('employees',employee.id,{base_salary:Number(body.salary),insurance_salary:Number(body.salary)});
   await makeAudit(user,'contract.create',employee.code,null,{contract_id:created.id,kind:created.kind,start_date:created.start_date,end_date:created.end_date??null});return created;
 }
 const tmatch=path.match(/^\/contracts\/(\d+)\/terminate$/);
 if(tmatch&&method==='POST'){
   requireRole(user,'contract.manage');const c=await one('contracts',tmatch[1]);if(!c)fail(404,'Hợp đồng không tồn tại');
   if(c.status==='terminated')fail(409,'Hợp đồng đã chấm dứt');
   const end=body?.effective_date||today();if(!isCalendarDate(end)||end<c.start_date||(c.end_date&&end>c.end_date))fail(422,'Ngày chấm dứt không hợp lệ');
   if(!str(body?.reason))fail(422,'Cần lý do chấm dứt hợp đồng');
   // Đơn phương chấm dứt phải báo trước (Điều 35 NLĐ, Điều 36 NSDLĐ BLLĐ 2019); thỏa thuận/hết hạn không áp dụng.
   const initiated=body?.initiated_by??'mutual';
   if(!['employee','employer','mutual','expiry'].includes(initiated))fail(422,'Hình thức chấm dứt không hợp lệ');
   if(initiated==='expiry'&&(!c.end_date||end!==c.end_date))fail(422,'Chấm dứt do hết hạn phải đúng ngày hết hạn hợp đồng');
   let notice=null;
   if(['employee','employer'].includes(initiated)){
     const need=requiredNotice(c);
     if(body?.notice_date!=null&&(!isCalendarDate(body.notice_date)||body.notice_date>end))fail(422,'Ngày báo trước không hợp lệ');
     const given=noticeGiven(body?.notice_date,end,need.unit);
     notice={required_days:need.days,unit:need.unit,given_days:given,notice_date:body?.notice_date??null,basis:str(body?.no_notice_basis)||null};
     if(given<need.days&&!notice.basis)fail(422,`Thời hạn báo trước chưa đủ: cần ít nhất ${need.days} ngày${need.unit==='working'?' làm việc':''}, mới có ${given} ngày (${initiated==='employee'?'Điều 35':'Điều 36'} BLLĐ 2019). Nếu thuộc trường hợp không cần báo trước, ghi rõ căn cứ.`);
   }
   const periods=await all('periods');if(periods.some(p=>p.status==='locked'&&p.start<=end&&p.end>=end&&end<(c.end_date??'9999-12-31')))fail(409,'Ngày chấm dứt thuộc kỳ công đã khóa; cần điều chỉnh kỳ khóa có phê duyệt');
   await update('contracts',c.id,{status:'terminated',terminated_on:end,termination_reason:str(body.reason),termination_initiated_by:initiated,termination_notice:notice});
   await makeAudit(user,'contract.terminate',c.contract_no,{status:c.status,end_date:c.end_date??null},{status:'terminated',terminated_on:end,initiated_by:initiated,notice});
   return {status:'terminated',terminated_on:end,initiated_by:initiated,notice};
 }
 // renewal keeps the previous contract unchanged (history) and creates the next one from the day after.
 const rmatch=path.match(/^\/contracts\/(\d+)\/renew$/);
 if(rmatch&&method==='POST'){
   requireRole(user,'contract.manage');const c=await one('contracts',rmatch[1]);if(!c)fail(404,'Hợp đồng không tồn tại');
   if(c.status==='terminated'||!c.end_date)fail(409,'Chỉ gia hạn hợp đồng có thời hạn còn hiệu lực');
   const employee=emps.find(e=>e.id===c.employee_id);if(!employee||employee.status!=='active')fail(409,'Nhân viên không còn làm việc');
   const start=new Date(Date.parse(c.end_date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
   const requestedKind=body.kind??'fixed_term';
   const kind=requestedKind==='short_term'?'fixed_term':requestedKind;
   const next={...c,...body,kind,start_date:start,end_date:kind==='indefinite'?null:body.end_date,employee_code:employee.code,official_salary:undefined,probation_grade:undefined};
   delete next.id;delete next.status;delete next.terminated_on;delete next.contract_no;delete next.created_at;delete next.updated_at;
   validateContract({...next,kind:requestedKind});
   const records=await all('contracts');
   if(kind==='fixed_term'&&consecutiveFixedTerms(records,c.employee_id)>=2&&body.statutory_exception!==true)fail(422,'Đã ký 2 hợp đồng xác định thời hạn liên tiếp: hợp đồng tiếp theo phải là không xác định thời hạn (Điều 20 BLLĐ)');
   if(records.some(x=>x.id!==c.id&&x.employee_id===c.employee_id&&(x.status!=='terminated'||x.terminated_on)&&(!contractLastDate(x)||contractLastDate(x)>=start)&&(!next.end_date||x.start_date<=next.end_date)))fail(409,'Thời hạn hợp đồng bị chồng lấn');
   const created=await insert('contracts',{...next,employee_code:undefined,employee_id:c.employee_id,renewal_of:c.id,status:'active',contract_no:body.contract_no||`${c.contract_no}-GH${records.filter(x=>x.renewal_of===c.id).length+1}`});
   await makeAudit(user,'contract.renew',c.contract_no,{contract_id:c.id,end_date:c.end_date},{contract_id:created.id,kind,start_date:start,end_date:next.end_date});
   return created;
 }
}
