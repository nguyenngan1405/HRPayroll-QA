import { all, one, insert, update, withTransaction, lockRow } from '../db.mjs';
import { requireRole, fail, today, periodBounds } from '../auth.mjs';
import { periodKeyOf } from '../periods.mjs';
import { contractRules, standardDaysGuide } from '../calculations/contract-rules.mjs';
import { selectEffectivePolicy } from '../payroll.mjs';
import { payrollPolicies2026 } from '../calculations/policies-2026.mjs';
import { match, makeAudit, str } from '../http-helpers.mjs';
import { isCalendarDate } from '../validation/date.mjs';
import { LEGAL_BASIS } from '../calculations/legal-basis.mjs';
import { OT_LIMITS, OT_LIMIT_RULES } from '../payroll.mjs';

export default async function handle(ctx) {
 const { path, method, body, user, emps }=ctx;
 // Payroll parameters are DEMO ONLY; require explicit verification before submitting a run.
 if(path==='/policies'&&method==='GET'){
   requireRole(user,'policy.view');const policies=await all('policies');const configs=policies.filter(p=>p.kind==='config').map(p=>({...p,late_fine_enabled:process.env.HRPAYROLL_ENVIRONMENT==='demo'&&p.demo_late_policy===true,late_fine_amount:30000}));
   const tax=policies.filter(p=>p.kind==='tax'),insurance=policies.filter(p=>p.kind==='insurance'),minimum_wage=policies.filter(p=>p.kind==='minimum_wage');
   const salaries=emps.reduce((a,e)=>a+Number(e.insurance_salary||0),0);
   return {configs,tax,insurance,minimum_wage,monthly_estimate_uncapped:{company:salaries*0.215,employee:salaries*0.105}};
 }
 if(path==='/policies/legal-basis'&&method==='GET'){
   requireRole(user,'policy.view');const policies=await all('policies');
   return {formulas:LEGAL_BASIS,policies:policies.filter(p=>p.kind!=='config').map(p=>({id:p.id,kind:p.kind,version:p.version??null,effective_from:p.effective_from,effective_to:p.effective_to??null,instrument:p.instrument??null,source_url:p.source_url??null,is_verified:p.is_verified===true,verification:p.verification??null})),
     warning:'Mọi công thức đang ở trạng thái chưa xác minh pháp lý; cần người có thẩm quyền đối chiếu văn bản hiệu lực.'};
 }
 // Contract types in use with the salary/insurance/PIT rule of each (values of the versions in force today) and the
 // standard days needed for the full base salary in the current payroll period.
 async function rulesNow(){
   const [policies,holidays]=await Promise.all([all('policies'),all('holidays')]);const d=today();
   const pick=k=>selectEffectivePolicy(policies,k,d)??selectEffectivePolicy(payrollPolicies2026,k,d);
   const key=periodKeyOf(d);const b=periodBounds(key.year,key.month);
   return {contract_overview:contractRules({minimumWage:pick('minimum_wage'),insurance:pick('insurance'),tax:pick('tax')}),
     standard_days:standardDaysGuide({period:{year:key.year,month:key.month,start:b.start,end:b.end},config:pick('config')??{},holidays})};
 }
 if(path==='/policies/legal-reference'&&method==='GET'){
   requireRole(user,'policy.view');return {ot_rates:[{day_type:'Ngày thường',day:'150%',night:'200% hoặc 210%'},
     {day_type:'Ngày nghỉ hằng tuần',day:'200%',night:'270%'},{day_type:'Ngày lễ, Tết',day:'300%',night:'390%'}],
    night_work_premium:'30% trở lên',
    ...(await rulesNow()),
    limits:{ot_month_hours:OT_LIMITS.month_hours,ot_year_hours:OT_LIMITS.year_hours,month_year_basis:'Điều 107 BLLĐ 2019: cộng theo tháng/năm dương lịch của ngày làm thêm; 300 giờ/năm chỉ cho ngành/trường hợp được phép (cấu hình)',day_rules:OT_LIMIT_RULES},
    notes:['Hệ số và ngưỡng thuế/bảo hiểm trong bộ dữ liệu demo chỉ là mẫu thử; không dùng tính lương pháp lý hoặc chi trả thực tế.']};
 }
 if(path==='/policies/config'&&method==='POST'){
   requireRole(user,'config.manage');
   if(body.standard_days!==undefined&&(!Number.isFinite(Number(body.standard_days))||Number(body.standard_days)<=0||Number(body.standard_days)>31))fail(422,'Số ngày công chuẩn không hợp lệ');
   // only known configuration keys are stored (no mass assignment of is_verified, ids, ...).
   const ALLOWED=['effective_from','standard_days','standard_days_mode','office_work_days','ot_mult_weekday','ot_mult_weekly_off','ot_mult_holiday','night_allowance_rate','grace_per_month','ot_limit_month_hours','ot_limit_year_hours','note'];
   const unknown=Object.keys(body).filter(k=>!ALLOWED.includes(k));if(unknown.length)fail(422,'Tham số cấu hình không hỗ trợ: '+unknown.join(', '));
   if(body.effective_from!==undefined&&!isCalendarDate(body.effective_from))fail(422,'Ngày hiệu lực không hợp lệ');
   if(body.standard_days_mode!==undefined&&!['calendar','fixed'].includes(body.standard_days_mode))fail(422,'Chế độ công chuẩn không hợp lệ');
   if(body.office_work_days!==undefined&&(!Array.isArray(body.office_work_days)||!body.office_work_days.length||body.office_work_days.some(d=>!Number.isInteger(d)||d<0||d>6)))fail(422,'Tuần làm việc không hợp lệ');
   for(const k of ['ot_mult_weekday','ot_mult_weekly_off','ot_mult_holiday'])if(body[k]!==undefined&&(!Number.isFinite(Number(body[k]))||Number(body[k])<{ot_mult_weekday:1.5,ot_mult_weekly_off:2,ot_mult_holiday:3}[k]))fail(422,'Hệ số làm thêm thấp hơn mức luật định');
   if(body.night_allowance_rate!==undefined&&(!Number.isFinite(Number(body.night_allowance_rate))||Number(body.night_allowance_rate)<30))fail(422,'Phụ cấp làm đêm phải từ 30%');
   for(const [key,max] of [['ot_limit_month_hours',OT_LIMITS.month_hours],['ot_limit_year_hours',OT_LIMITS.year_hours]]){
     if(body[key]!==undefined&&(!Number.isFinite(Number(body[key]))||Number(body[key])<=0||Number(body[key])>max))
       fail(422,`Giới hạn ${key} phải lớn hơn 0 và tối đa ${max}; chưa có hồ sơ áp dụng giới hạn đặc biệt`);
   }
   if(body.grace_per_month!==undefined&&(!Number.isInteger(body.grace_per_month)||body.grace_per_month<0||body.grace_per_month>31))fail(422,'Số lần ân hạn không hợp lệ');
   if(body.office_work_days&&new Set(body.office_work_days).size!==body.office_work_days.length)fail(422,'Ngày làm việc bị trùng');
   return withTransaction(async()=>{
     let old=(await all('policies')).filter(p=>p.kind==='config');
     const anchor=old.slice().sort((a,b)=>a.id-b.id)[0];if(anchor)await lockRow('policies',anchor.id);
     old=(await all('policies')).filter(p=>p.kind==='config');
     const effective=body.effective_from??today();
     const previous=selectEffectivePolicy(old,'config',effective)??{};
     const runs=await all('payroll_runs');
     if(runs.some(r=>['approved','published'].includes(r.status)&&`${r.year}-${String(r.month).padStart(2,'0')}-25`>=effective))fail(409,'Ngày hiệu lực ảnh hưởng bảng lương đã duyệt hoặc phát hành');
     const inherited=Object.fromEntries([...ALLOWED,'demo_late_policy','demo_attendance_model'].filter(k=>k!=='effective_from'&&previous[k]!==undefined).map(k=>[k,previous[k]]));
     const c=await insert('policies',{...inherited,...body,kind:'config',effective_from:effective,version:Math.max(0,...old.map(p=>Number(p.version)||0))+1,created_by:user.id});
     await makeAudit(user,'policy.config',c.id,previous,c);return c;
   });
 }
 // verification records WHO verified, WHEN, against WHICH instrument, with a history; never automatic.
 const pm=path.match(/^\/policies\/(tax|insurance|minimum_wage)\/(\d+)\/verify$/);
 if(pm&&method==='POST'){
   requireRole(user,'policy.verify');const p=await one('policies',pm[2]);if(!p||p.kind!==pm[1])fail(404,'Không tìm thấy chính sách');
   if(p.is_verified===true)fail(409,'Chính sách đã được xác minh');
   if(!p.instrument||!p.source_url)fail(409,'Chính sách thiếu căn cứ pháp lý (văn bản, nguồn); không thể xác minh');
   if(!str(body.legal_basis)||!str(body.evidence_ref))fail(422,'Cần ghi căn cứ đã đối chiếu (legal_basis) và chứng từ xác minh (evidence_ref)');
   if(body.confirm!==true)fail(422,'Cần xác nhận đã đối chiếu văn bản có hiệu lực (confirm=true)');
   const verification={status:'verified',verified_by:user.id,verified_at:new Date().toISOString(),legal_basis:str(body.legal_basis),evidence_ref:str(body.evidence_ref),note:str(body.note)||null};
   const history=[...(Array.isArray(p.verification_history)?p.verification_history:[]),verification];
   await update('policies',p.id,{is_verified:true,verified_by:user.id,verification,verification_history:history});
   await makeAudit(user,'policy.verify',p.id,{is_verified:false},{is_verified:true,legal_basis:verification.legal_basis,evidence_ref:verification.evidence_ref});return {is_verified:true,verification};
 }
 // New policy version: closes the previous open-ended version the day before, unless that would change a
 // date range already used by a calculated or published payroll.
 const nv=path.match(/^\/policies\/(tax|insurance|minimum_wage)$/);
 if(nv&&method==='POST'){
   requireRole(user,'policy.verify');const kind=nv[1];
   if(!isCalendarDate(body.effective_from))fail(422,'Ngày hiệu lực không hợp lệ');
   if(body.effective_to!=null&&(!isCalendarDate(body.effective_to)||body.effective_to<body.effective_from))fail(422,'Ngày hết hiệu lực không hợp lệ');
   if(!str(body.instrument)||!/^https:\/\//.test(String(body.source_url||'')))fail(422,'Cần số hiệu văn bản (instrument) và đường dẫn nguồn https');
   if(kind==='tax'&&(!Array.isArray(body.brackets)||!body.brackets.length||body.brackets.at(-1)?.[0]!==null))fail(422,'Biểu thuế phải kết thúc bằng bậc không giới hạn');
   if(kind==='minimum_wage'&&(typeof body.regional_rates!=='object'||!body.regional_rates))fail(422,'Thiếu bảng lương tối thiểu vùng');
   const policies=(await all('policies')).filter(p=>p.kind===kind);
   if(policies.some(p=>p.effective_from===body.effective_from))fail(409,'Đã có phiên bản cùng ngày hiệu lực');
   const previous=policies.filter(p=>p.effective_from<body.effective_from&&(!p.effective_to||p.effective_to>=body.effective_from));
   if(kind!=='minimum_wage'&&previous.length){
     const [runs,items]=await Promise.all([all('payroll_runs'),all('payroll_items')]);
     // chỉ chặn khi bảng đã DUYỆT/PHÁT HÀNH dùng phiên bản cũ (không đổi lịch sử). Bảng nháp/chờ duyệt/bị từ chối được phép:
     // các dòng sẽ bị phát hiện "cần tính lại" và bị chặn trình/duyệt cho tới khi tính lại và phiên bản mới được xác minh.
     const affected=runs.filter(r=>['approved','published'].includes(r.status)&&`${r.year}-${String(r.month).padStart(2,'0')}-25`>=body.effective_from);
     const affectedIds=new Set(affected.map(r=>r.id));
     if(items.some(i=>affectedIds.has(i.run_id)&&previous.some(p=>p.id===i.snapshot?.policy_ids?.[kind])))fail(409,'Đã có bảng lương dùng phiên bản cũ sau ngày hiệu lực mới; lập điều chỉnh/truy thu thay vì đổi lịch sử');
   }
   const before=previous.map(p=>({id:p.id,effective_to:p.effective_to??null}));
   const closeOn=new Date(Date.parse(body.effective_from+'T00:00:00Z')-86400000).toISOString().slice(0,10);
   for(const p of previous)await update('policies',p.id,{effective_to:closeOn});
   const {id:_i,is_verified:_v,verified_by:_b,verification:_x,verification_history:_h,...data}=body;
   const created=await insert('policies',{...data,kind,version:Math.max(0,...policies.map(p=>Number(p.version||0)))+1,is_verified:false,
     verification:{status:'unverified',verified_by:null,verified_at:null,legal_basis:null},created_by:user.id});
   await makeAudit(user,'policy.version',created.id,{previous:before},{id:created.id,kind,effective_from:created.effective_from,effective_to:created.effective_to??null});
   return created;
 }
}
