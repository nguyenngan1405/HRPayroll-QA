import { all, insert, update, select, remove, withTransaction, lockRow } from '../db.mjs';
import { requireRole, fail, today, periodBounds, employmentStatus } from '../auth.mjs';
import { periodKeyOf, annualLeaveEntitlement } from '../periods.mjs';
import { standardDaysFor } from '../calculations/work-calendar.mjs';
import { selectEffectivePolicy } from '../payroll.mjs';
import { isCalendarDate } from '../validation/date.mjs';
import { contractAlerts } from '../validation/contract.mjs';
import { settlementEstimate } from '../calculations/settlement.mjs';
import { determineResidency } from '../calculations/pit-finalization.mjs';
import { page, is, match, addDays, str, enrich, visible, recordAvatar, makeAudit } from '../http-helpers.mjs';

export default async function handle(ctx) {
 const { path, method, params, body, user, role, emps, deps, scope, emap, dmap }=ctx;
 if(path.startsWith('/employees')&&role==='admin')fail(403,'Admin không có quyền truy cập hồ sơ nhân sự');
 if(path==='/employees/departments'&&method==='GET'){requireRole(user,'employee.view');return deps.map(d=>({id:d.id,name:d.name,block:d.block}));}
 if(path==='/employees/contracts/expiring'&&method==='GET'){
  requireRole(user,'contract.alerts');const days=Math.min(400,Math.max(1,Number(params.get('days')||30)));
  return contractAlerts({contracts:await all('contracts'),employees:emps,today:today(),days});
 }
 if(path==='/employees/contracts/scan'&&method==='POST'){requireRole(user,'contract.alerts');const alerts=contractAlerts({contracts:await all('contracts'),employees:emps,today:today()});return {created:0,alerts:alerts.length,expiring:alerts.filter(a=>a.category==='expiring').length,expired_working:alerts.filter(a=>a.category==='expired_working').length,note:'Cảnh báo hiển thị trên Dashboard và trang Hợp đồng (30 ngày trước khi hết hạn và sau khi hết hạn).'};}
 if(path==='/employees'&&method==='GET'){
  if(['worker','office_staff'].includes(role))fail(403,'Nhân viên chỉ được truy cập hồ sơ cá nhân');
  requireRole(user,'employee.view');
  let records=scope.filter(e=>(!params.get('block')||e.block===params.get('block'))&&(!params.get('status')||employmentStatus(e)===params.get('status')||(params.get('status')==='active'&&employmentStatus(e)==='pending_resignation'))&&
    (!params.get('department_id')||is(e.department_id,params.get('department_id')))&&(!params.get('q')||match(`${e.code} ${e.full_name} ${e.email||''}`,params.get('q'))));
  const stats={total:scope.length,office:scope.filter(e=>e.block==='office').length,production:scope.filter(e=>e.block==='production').length,
   active:scope.filter(e=>['active','pending_resignation'].includes(employmentStatus(e))).length,resigned:scope.filter(e=>employmentStatus(e)==='resigned').length,part_time:scope.filter(e=>e.work_type==='part_time').length};
  const paged=page(records,params);return {...paged,stats,items:paged.items.map(e=>enrich(e,user,deps))};
 }
 if(path==='/employees'&&method==='POST'){
  requireRole(user,'employee.manage');if(emps.some(e=>e.code===str(body.code)))fail(409,'Mã nhân viên đã tồn tại');
  const dep=dmap.get(Number(body.department_id));if(!dep||!body.full_name)fail(422,'Thiếu phòng ban hoặc họ tên');
  // only known profile fields (tax/insurance declarations go through /tax-profile with evidence).
  const ALLOWED=['gender','dob','phone','email','position','hired_on','base_salary','insurance_salary','dependents','work_type','minimum_wage_region','nationality','annual_leave_base'];
  const data=Object.fromEntries(ALLOWED.filter(k=>body[k]!==undefined).map(k=>[k,body[k]]));
  if(data.annual_leave_base!=null&&![12,14,16].includes(Number(data.annual_leave_base)))fail(422,'Số ngày phép năm cơ bản phải là 12, 14 hoặc 16 (BLLĐ Điều 113)');
  if(data.hired_on!=null&&!isCalendarDate(data.hired_on))fail(422,'Ngày vào làm không hợp lệ');
  // hồ sơ mới mặc định chế độ giờ làm "theo ngày"; HR chọn "theo tuần" khi lịch công ty áp dụng.
  if(body.ot_regime!==undefined&&!['daily','weekly'].includes(body.ot_regime))fail(422,'Chế độ giờ làm phải là daily (theo ngày) hoặc weekly (theo tuần)');
  data.ot_regime=body.ot_regime??'daily';
  if(dep.block==='production'&&typeof body.production_team==='string')data.production_team=body.production_team.trim().slice(0,80)||null;
  const e=await insert('employees',{...data,code:str(body.code),full_name:str(body.full_name),department_id:dep.id,department:dep.name,block:dep.block,status:'active',avatar_url:null});
  const y=new Date().getFullYear(),total=annualLeaveEntitlement(e,y);
  await insert('leave_balance',{employee_id:e.id,year:y,total,used:0,remaining:total});await makeAudit(user,'employee.create',e.code);return enrich(e,user,deps);
 }
 const empMatch=path.match(/^\/employees\/(\d+)(?:\/(avatar|resign|settlement|payroll-history|transfer|history|tax-profile|work-regime|production-team))?$/);
 if(empMatch){const e=emap.get(Number(empMatch[1]));if(!e||!visible(user,emps,e.id))fail(404,'Nhân viên không tồn tại hoặc ngoài phạm vi');
  if(method==='PUT'&&empMatch[2]==='production-team'){requireRole(user,'employee.manage');if(e.block!=='production')fail(422,'Chỉ áp dụng khối sản xuất');if(typeof body.production_team!=='string'||body.production_team.trim().length>80)fail(422,'Tên tổ không hợp lệ');const production_team=body.production_team.trim()||null;await update('employees',e.id,{production_team});await makeAudit(user,'employee.production_team',e.code,{production_team:e.production_team??null},{production_team});return {production_team};}
  if(method==='GET'&&!empMatch[2]){
    const contracts=await all('contracts');const canSalary=['hr','accountant','director'].includes(role)||user.employee_id===e.id;
    const c=canSalary?contracts.filter(c=>c.employee_id===e.id&&c.status!=='terminated'&&c.start_date<=today()&&(!c.end_date||c.end_date>=today())).sort((a,b)=>b.start_date.localeCompare(a.start_date))[0]:null;
    // standard days follow the work calendar of the current period, not a fixed 26.
    const {year,month}=periodKeyOf(today());const period={year,month,...periodBounds(year,month)};
    const [policies,assignments,holidays]=await Promise.all([all('policies'),select('assignments',{employeeIds:[e.id],range:{field:'work_date',from:period.start,to:period.end}}),all('holidays')]);
    const config=selectEffectivePolicy(policies,'config',period.end)??{};
    let standard=null;try{standard=standardDaysFor({employee:e,contract:c,config,period,assignments,holidays:holidays.filter(h=>h.kind==='national')});}catch{standard=null;}
    const monthly=c&&(c.pay_unit??'month')==='month';
    return {...enrich(e,user,deps),standard_days:standard?.days??null,standard_days_mode:standard?.source??'unknown',period:{year,month,start:period.start,end:period.end},
      contract:c?{...c,no:c.contract_no,start:c.start_date,end:c.end_date}:null,
      daily_rate:monthly&&standard?.days?Math.round(c.salary/standard.days):c?.pay_unit==='day'?Number(c.salary):null,
      hourly_rate:monthly&&standard?.days?Math.round(c.salary/standard.days/8):c?.pay_unit==='hour'?Number(c.salary):null};
  }
  if(method==='GET'&&empMatch[2]==='payroll-history'){
    // payroll history follows payroll permissions (Kế toán/BGĐ). HR does not read payroll; employees use the PIN payslip.
    requireRole(user,'payroll.view');
    const items=(await all('payroll_items')).filter(x=>x.employee_id===e.id);
    const runs=await all('payroll_runs');
    return {hired_on:e.hired_on,entries:items.flatMap(x=>{const run=runs.find(r=>r.id===x.run_id);return run?[{...x,year:run.year,month:run.month,status:run.status,run}]:[]}).sort((a,b)=>b.year-a.year||b.month-a.month)};
  }
  if(method==='PUT'&&empMatch[2]==='avatar'){if(user.role!=='hr'&&user.employee_id!==e.id)fail(403,'Không có quyền đổi ảnh');const result=await recordAvatar(user,e.id,body.data_uri);await makeAudit(user,'avatar.update.employee',e.code);return result;}
  if(method==='POST'&&empMatch[2]==='resign'){
    requireRole(user,'employee.manage');
    return withTransaction(async()=>{
      const current=await lockRow('employees',e.id);
      if(current.status==='resigned')return {status:'resigned',resigned_on:current.resigned_on};
      const on=body.effective_date??current.resigned_on??today();
      if(!isCalendarDate(on)||(current.hired_on&&on<current.hired_on))fail(422,'Ngày nghỉ việc không hợp lệ');
      const accounts=await all('users');
      if(accounts.some(u=>u.employee_id===e.id&&u.role==='director'))fail(409,'Cần bàn giao tài khoản Ban Giám đốc trước khi kết thúc hồ sơ');
      const pending=on>=today(); // Last working day remains available through midnight in Vietnam.
      const status=pending?'pending_resignation':'resigned';
      if(pending&&current.resigned_on===on)return {status,resigned_on:on};
      const history=[...(Array.isArray(current.employment_history)?current.employment_history:[]),{event:pending?'resignation_notice':'resign',effective_date:on,reason:str(body.reason)||null,by:user.id}];
      await update('employees',e.id,{status:pending?'active':'resigned',resigned_on:on,employment_history:history});
      if(!pending){
        const contracts=await select('contracts',{employeeIds:[e.id]});
        for(const c of contracts.filter(c=>c.status==='active'&&(!c.end_date||c.end_date>on)))
          await update('contracts',c.id,{status:'terminated',terminated_on:on});
        const future={employeeIds:[e.id],range:{field:'work_date',from:addDays(on,1)}};
        for(const a of await select('assignments',future))await remove('assignments',a.id);
        for(const a of await select('ot_assignments',future))if(a.status==='planned')await update('ot_assignments',a.id,{status:'cancelled',cancelled_by:user.id});
        for(const kind of ['shift_changes','registrations','leave']){
          for(const row of await select(kind,{employeeIds:[e.id]})){
            if(row.status==='pending'&&(row.work_date??row.end_date)>on)await update(kind,row.id,{status:'rejected'});
          }
        }
        const linked=accounts.filter(u=>u.employee_id===e.id);
        const revoked=new Set(linked.map(u=>String(u.id)));
        for(const account of accounts){
          const delegations=account.approval_delegations??[];
          const keep=delegations.filter(d=>!revoked.has(String(d.to_user_id)));
          if(revoked.has(String(account.id))){
            const fresh=await lockRow('users',account.id);
            await update('users',account.id,{is_active:false,token_version:Number(fresh.token_version||0)+1,approval_delegations:[]});
          }else if(keep.length!==delegations.length)await update('users',account.id,{approval_delegations:keep});
        }
      }
      await makeAudit(user,pending?'employee.resignation_notice':'employee.resign',e.code,{status:current.status},{status,resigned_on:on});
      return {status,resigned_on:on};
    });
  }
  if(method==='POST'&&empMatch[2]==='transfer'){
    requireRole(user,'employee.manage');
    return withTransaction(async()=>{
      const current=await lockRow('employees',e.id);
      const pending=current.pending_transfer;
      const dep=dmap.get(Number(body.department_id??pending?.department_id));
      const on=body.effective_date??pending?.effective_date??today();
      if(!dep||!isCalendarDate(on))fail(422,'Phòng ban hoặc ngày hiệu lực không hợp lệ');
      if(dep.id===current.department_id)fail(409,'Nhân viên đã thuộc phòng ban này');
      if(current.status!=='active'||(current.resigned_on&&on>current.resigned_on))fail(409,'Hồ sơ không còn hiệu lực vào ngày chuyển');
      if((await all('periods')).some(p=>p.status==='locked'&&p.start<=on&&p.end>=on))fail(409,'Ngày hiệu lực thuộc kỳ công đã khóa');
      if(on>today()){
        await update('employees',e.id,{pending_transfer:{department_id:dep.id,effective_date:on,by:user.id}});
        await makeAudit(user,'employee.transfer_scheduled',e.code,null,{department_id:dep.id,effective_date:on});
        return {status:'scheduled',department:dep.name,effective_date:on};
      }
      const accounts=await all('users');
      const account=accounts.find(a=>a.employee_id===e.id);
      if(account?.role==='director')fail(409,'Cần xử lý quyền Ban Giám đốc trước khi chuyển phòng ban');
      const history=[...(Array.isArray(current.employment_history)?current.employment_history:[]),{event:'transfer',effective_date:on,from_department_id:current.department_id,from_department:current.department,from_block:current.block,to_department_id:dep.id,to_department:dep.name,to_block:dep.block,by:user.id}];
      await update('employees',e.id,{department_id:dep.id,department:dep.name,block:dep.block,production_team:null,pending_transfer:null,employment_history:history});
      if(account){
        const fresh=await lockRow('users',account.id);
        const role=dep.block==='production'?'worker':'office_staff';
        await update('users',account.id,{role,approval_delegations:[],token_version:Number(fresh.token_version||0)+1});
        await makeAudit(user,'account.transfer_role',account.username,{role:fresh.role},{role,employee_id:e.id});
      }
      await makeAudit(user,'employee.transfer',e.code,{department_id:current.department_id},{department_id:dep.id,effective_date:on});
      return {status:'applied',department:dep.name,effective_date:on};
    });
  }
  // tax residency, other-income declarations and insurance declarations are HR/accounting records
  // entered from documents; the system never infers them.
  // chế độ giờ làm dùng để xét giới hạn làm thêm theo ngày (Điều 60 NĐ 145/2020). Hồ sơ cũ chưa có = "Chờ xác nhận".
  if(empMatch[2]==='work-regime'){
    requireRole(user,'employee.manage');
    if(method==='GET')return {ot_regime:e.ot_regime??null,ot_regime_basis:e.ot_regime_basis??null};
    if(method!=='PUT')fail(405,'Phương thức không hỗ trợ');
    if(!['daily','weekly'].includes(body.ot_regime))fail(422,'Chế độ giờ làm phải là daily (theo ngày) hoặc weekly (theo tuần)');
    if(body.ot_regime==='weekly'&&str(body.basis).length<3)fail(422,'Chế độ theo tuần cần ghi căn cứ (lịch làm việc công ty áp dụng)');
    const patch={ot_regime:body.ot_regime,ot_regime_basis:{basis:str(body.basis)||null,by:user.id,at:new Date().toISOString()}};
    await update('employees',e.id,patch);await makeAudit(user,'employee.work_regime',e.code,{ot_regime:e.ot_regime??null},patch);
    return {ot_regime:patch.ot_regime,ot_regime_basis:patch.ot_regime_basis};
  }
  if(empMatch[2]==='tax-profile'){
    requireRole(user,'tax.profile');
    if(method==='GET')return {tax_residency:e.tax_residency??'resident',residency_basis:e.residency_basis??null,residency_determined:e.residency_determined??null,tax_declarations:e.tax_declarations??{},
      insurance_elsewhere:e.insurance_elsewhere??{},insurance_exemptions:e.insurance_exemptions??{},long_term_sick:e.long_term_sick===true,nationality:e.nationality??null,
      insurance_continue_agreement:e.insurance_continue_agreement===true,returned_to_work_on:e.returned_to_work_on??null,
      request_flat_withholding:e.request_flat_withholding===true,flat_withholding_commitment:e.flat_withholding_commitment===true};
    if(method!=='PUT')fail(405,'Phương thức không hỗ trợ');
    const patch={};const before={tax_residency:e.tax_residency??'resident',insurance_elsewhere:e.insurance_elsewhere??{},insurance_exemptions:e.insurance_exemptions??{}};
    if(body.residency_basis!==undefined){
      const r=determineResidency(body.residency_basis??{});if(r.status==='unknown')fail(422,'Thiếu căn cứ xác định cư trú (số ngày có mặt, nơi ở thường trú hoặc hợp đồng thuê nhà)');
      if(body.tax_residency&&body.tax_residency!==r.status)fail(422,`Tình trạng cư trú khai báo (${body.tax_residency}) không khớp căn cứ (${r.status})`);
      if(!isCalendarDate(body.determined_on))fail(422,'Cần ngày xác định cư trú');
      Object.assign(patch,{tax_residency:r.status,residency_basis:body.residency_basis,residency_determined:{on:body.determined_on,reasons:r.reasons,evidence_ref:str(body.evidence_ref)||null,by:user.id}});
    } else if(body.tax_residency!==undefined)fail(422,'Thay đổi cư trú cần kèm căn cứ (residency_basis)');
    if(body.declaration!==undefined){
      const d=body.declaration;const y=Number(d?.year);
      if(!Number.isInteger(y)||y<2000||y>2100)fail(422,'Năm khai báo không hợp lệ');
      for(const k of ['authorize_company','has_other_income','other_income_withheld_10','finalize_other_income','joined_from_other_employer','transfer_by_reorganization'])if(d[k]!=null&&typeof d[k]!=='boolean')fail(422,'Trường khai báo '+k+' phải là true/false');
      if(d.other_income_avg_monthly!=null&&(!Number.isFinite(Number(d.other_income_avg_monthly))||Number(d.other_income_avg_monthly)<0))fail(422,'Thu nhập khác không hợp lệ');
      if(d.dependent_months!=null&&(!Number.isInteger(Number(d.dependent_months))||Number(d.dependent_months)<0||Number(d.dependent_months)>240))fail(422,'Số tháng giảm trừ người phụ thuộc không hợp lệ');
      if(!str(d.evidence_ref))fail(422,'Cần số hiệu mẫu khai/văn bản của người lao động (evidence_ref)');
      patch.tax_declarations={...(e.tax_declarations??{}),[y]:{...d,year:y,recorded_by:user.id,recorded_at:new Date().toISOString()}};
    }
    for(const k of ['insurance_elsewhere','insurance_exemptions']){
      if(body[k]===undefined)continue;const v=body[k]??{};
      if(typeof v!=='object'||Object.entries(v).some(([t,b])=>!['bhxh','bhyt','bhtn'].includes(t)||typeof b!=='boolean'))fail(422,k+' chỉ gồm bhxh/bhyt/bhtn với giá trị true/false');
      if(Object.values(v).some(Boolean)&&!str(body.evidence_ref))fail(422,'Cần chứng từ cho khai báo bảo hiểm (evidence_ref)');
      // nhiều HĐLĐ: BHXH theo HĐ giao kết đầu tiên, BHYT và BHTN theo HĐ làm căn cứ đóng BHXH -> khai báo đồng thời cả ba
      if(k==='insurance_elsewhere'&&Object.values(v).some(Boolean)&&!(v.bhxh===true&&v.bhyt===true&&v.bhtn===true))fail(422,'Đóng ở nơi khác (hợp đồng giao kết đầu tiên) phải khai đồng thời BHXH, BHYT, BHTN: BHYT, BHTN đóng theo hợp đồng làm căn cứ đóng BHXH (Luật BHXH 41/2024 Điều 2 khoản 5; Luật 51/2024/QH15; Luật Việc làm 74/2025). Công ty vẫn đóng TNLĐ-BNN.');
      patch[k]=v;
    }
    if(body.long_term_sick!==undefined){if(typeof body.long_term_sick!=='boolean')fail(422,'long_term_sick phải là true/false');patch.long_term_sick=body.long_term_sick;}
    // thỏa thuận đóng tiếp BHXH khi nghỉ không lương >= 14 ngày; ngày trở lại làm việc
    // (tháng đầu trở lại + ốm >= 14 ngày vẫn đóng BHXH); yêu cầu khấu trừ 10% dưới ngưỡng; cam kết tạm chưa khấu trừ.
    for(const k of ['insurance_continue_agreement','request_flat_withholding','flat_withholding_commitment']){
      if(body[k]===undefined)continue;if(typeof body[k]!=='boolean')fail(422,k+' phải là true/false');
      if(body[k]===true&&!str(body.evidence_ref))fail(422,'Cần chứng từ (evidence_ref) cho '+k);patch[k]=body[k];
    }
    if(body.returned_to_work_on!==undefined){if(body.returned_to_work_on!==null&&!isCalendarDate(body.returned_to_work_on))fail(422,'Ngày trở lại làm việc không hợp lệ');patch.returned_to_work_on=body.returned_to_work_on;}
    if(!Object.keys(patch).length)fail(422,'Không có thông tin cần cập nhật');
    await update('employees',e.id,patch);await makeAudit(user,'employee.tax_profile',e.code,before,{...patch,evidence_ref:str(body.evidence_ref)||null});
    return {ok:true,...patch};
  }
  if(method==='GET'&&empMatch[2]==='history'){
    requireRole(user,'employee.view');const contracts=(await all('contracts')).filter(c=>c.employee_id===e.id).sort((a,b)=>a.start_date.localeCompare(b.start_date));
    const canContract=['hr','director'].includes(role);
    return {code:e.code,hired_on:e.hired_on??null,resigned_on:e.resigned_on??null,pending_transfer:role==='hr'?e.pending_transfer??null:undefined,events:Array.isArray(e.employment_history)?e.employment_history:[],
      contracts:canContract?contracts.map(c=>({id:c.id,contract_no:c.contract_no,kind:c.kind,start_date:c.start_date,end_date:c.end_date,status:c.status,terminated_on:c.terminated_on??null,renewal_of:c.renewal_of??null})):undefined};
  }
  if(method==='GET'&&empMatch[2]==='settlement'){
    if(!['hr','accountant','director'].includes(role))fail(403,'Chỉ HR, Kế toán, Ban Giám đốc xem quyết toán nghỉ việc');
    const on=params.get('date')??e.resigned_on??today();if(!isCalendarDate(on))fail(422,'Ngày chấm dứt không hợp lệ');
    const reason=params.get('reason')??'resign_with_notice';
    if(!['resign_with_notice','mutual','contract_expiry','employer_unilateral','retirement','unlawful_resign'].includes(reason))fail(422,'Lý do chấm dứt không hợp lệ');
    const [contracts,leaves]=await Promise.all([all('contracts'),all('leave')]);
    return {employee_id:e.id,employee_code:e.code,status:e.status,...settlementEstimate({employee:e,contracts,leaves,terminationDate:on,reason})};
  }
 }
}
