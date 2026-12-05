import { all, select, selectReportRows, insert, bulk, update, remove, withTransaction, lockRow } from '../db.mjs';
import { requireRole, fail, periodBounds, today } from '../auth.mjs';
import { selectEffectivePolicy } from '../payroll.mjs';
import { calculatePeriodPayroll, employeesNeedingLine, PAID_HOLIDAY_KINDS } from '../calculations/period-payroll.mjs';
import { reviewAttendance } from '../calculations/attendance-review.mjs';
import { eachDate } from '../calculations/work-calendar.mjs';
import { monthKey, monthsToReconcile } from '../calculations/insurance-month.mjs';
import { finalizePIT } from '../calculations/pit-finalization.mjs';
import { isCalendarDate } from '../validation/date.mjs';
import { contractLastDate, hasContractMonths } from '../validation/contract.mjs';
import { page, is, match, str, makeAudit, summaryPayroll } from '../http-helpers.mjs';

async function paymentConfirmation(id){
 const logs=await select('audit',{equals:{action:'payroll.payment',target:String(id)}});
 return logs.find(log=>log.action==='payroll.payment'&&String(log.target)===String(id))?.after_value??null;
}
const isRegular=r=>(r.run_kind??'regular')==='regular';
// lịch sử chỉnh sửa của bảng lương (mở lại sau từ chối, bổ sung dòng, rà soát miễn thuế) lưu cùng bảng lương.
const historyEntry=(run,user,action,detail={})=>[...(Array.isArray(run.edit_history)?run.edit_history:[]),{action,...detail,by:user.id,by_name:user.full_name??user.username??null,at:new Date().toISOString()}];
// Insurance uses calendar months, including earlier provisional months. Overtime needs its year-to-date totals.
async function periodInputs(runs,items,period){
  const key=r=>r.year*12+r.month,cur=key(period);
  const priorRuns=new Set(runs.filter(r=>key(r)<cur&&key(r)>=cur-13&&['published','approved'].includes(r.status)).map(r=>r.id));
  const priorItems=items.filter(i=>priorRuns.has(i.run_id));
  const month=monthKey(period.year,period.month);
  const from=Array.from(Map.groupBy(priorItems,i=>i.employee_id).values())
    .flatMap(own=>monthsToReconcile(own,month))
    .map(m=>m+'-01')
    .concat(period.start.slice(0,7)+'-01',period.start,month+'-01')
    .sort()[0];
  const lastOfMonth=new Date(Date.UTC(period.year,period.month,0)).toISOString().slice(0,10);
  const to=period.end>lastOfMonth?period.end:lastOfMonth;
  const workRange={range:{field:'work_date',from,to}};
  const [attendance,overtime,contracts,adjustments,assignments,holidays,leaves]=await selectReportRows([
    ['attendance',workRange],
    ['overtime',{status:'approved',range:{field:'work_date',from:period.start.slice(0,4)+'-01-01',to:period.end}}],
    ['contracts',{}],['payroll_adjustments',{}],['assignments',workRange],['holidays',{}],['leave',{}],
  ]);
  return {attendance,overtime,contracts,adjustments,assignments,holidays,leaves,priorItems};
}
// so dòng lương đã lưu với kết quả tính lại từ dữ liệu HIỆN TẠI (công, OT, điều chỉnh, hợp đồng, chính sách, quyết định rà soát).
// Dòng lệch = "cần tính lại"; bảng chính chưa phát hành không được trình duyệt cho đến khi tính lại và đối soát xong.
const DRIFT_FIELDS=['work_days','ot_hours','work_pay','ot_pay','allowance','bonus','gross','bhxh','bhyt','bhtn','tax','total_deduction','net'];
const DRIFT_SNAPSHOT={ot_exempt:i=>i.snapshot?.tax_exemption?.ot?.exempt,ot_pending:i=>i.snapshot?.tax_exemption?.ot?.pending_review,
  night_exempt:i=>i.snapshot?.tax_exemption?.night?.exempt,night_pending:i=>i.snapshot?.tax_exemption?.night?.pending_review,
  // bảo hiểm doanh nghiệp đóng (không nằm trong thực nhận nhưng là chi phí phải nộp) — đổi mức TNLĐ-BNN 0,5% -> 0,3% phải bị phát hiện.
  company_bhxh:i=>i.snapshot?.company_insurance?.bhxh,company_bhyt:i=>i.snapshot?.company_insurance?.bhyt,company_bhtn:i=>i.snapshot?.company_insurance?.bhtn,
  company_tnld:i=>i.snapshot?.company_insurance?.tnld,company_insurance:i=>i.snapshot?.company_insurance?.total};
// phiên bản chính sách có hiệu lực khác phiên bản đã dùng -> dòng phải tính lại (kể cả khi số tiền tình cờ không đổi).
const POLICY_KINDS=['config','tax','insurance'];
const differs=(a,b)=>Math.abs(Number(a??0)-Number(b??0))>0.005;
export function lineDifferences(stored,fresh){
  if(!fresh)return [{field:'no_basis',before:null,after:null}];
  const out=[];
  for(const f of DRIFT_FIELDS)if(differs(stored[f],fresh[f]))out.push({field:f,before:Number(stored[f]??0),after:Number(fresh[f]??0)});
  for(const [f,get] of Object.entries(DRIFT_SNAPSHOT))if(differs(get(stored),get(fresh)))out.push({field:f,before:Number(get(stored)??0),after:Number(get(fresh)??0)});
  const sp=stored.snapshot?.policy_ids??{},fp=fresh.snapshot?.policy_ids??{};
  for(const k of POLICY_KINDS)if(k in sp&&String(sp[k]??'')!==String(fp[k]??''))out.push({field:`policy_${k}`,before:sp[k]??null,after:fp[k]??null});
  return out;
}
async function runDrift({run,runs,items,emps,period}){
  const runItems=items.filter(i=>i.run_id===run.id);
  const [inputs,policies]=await Promise.all([periodInputs(runs,items,period),all('policies')]);
  const rows=calculatePeriodPayroll({employees:emps,...inputs,policies,period:{...period,payment_date:run.payment_date??period.end},
    onlyEmployeeIds:new Set(runItems.map(i=>i.employee_id)),otReviews:run.ot_reviews??null,nightReviews:run.night_reviews??null});
  const fresh=new Map(rows.map(r=>[r.employee_id,r]));
  const stale=[];
  for(const item of runItems){const row=fresh.get(item.employee_id)??null;const diff=lineDifferences(item,row);if(diff.length)stale.push({item,row,diff});}
  const missing=employeesNeedingLine({runs,items,period,attendance:inputs.attendance,overtime:inputs.overtime,adjustments:inputs.adjustments});
  return {stale,missing};
}
const driftView=(d,emps)=>({stale:d.stale.map(x=>({employee_id:x.item.employee_id,code:x.item.code,name:x.item.name,changes:x.diff})),
  missing:[...d.missing].map(id=>emps.find(e=>e.id===id)?.code??id)});

const CONTRACT_KINDS = new Set(['indefinite','fixed_term','probation','short_term']);
const WORK_TYPES = new Set(['full_time','part_time']);

function payrollContractInfo(snapshot, contracts, period) {
  const savedKind = CONTRACT_KINDS.has(snapshot.contract_kind) ? snapshot.contract_kind : null;
  const savedWorkType = WORK_TYPES.has(snapshot.work_type) ? snapshot.work_type : null;
  const candidates = contracts.filter(contract => {
    const end = contractLastDate(contract);
    return contract.start_date <= period.end && (!end || end >= period.start) &&
      (contract.status !== 'terminated' || !!contract.terminated_on);
  });
  const hasReference = snapshot.contract_id != null || !!snapshot.contract_no;
  const matches = hasReference ? candidates.filter(contract =>
    (snapshot.contract_id == null || Number(snapshot.contract_id) === contract.id) &&
    (!snapshot.contract_no || snapshot.contract_no === contract.contract_no)
  ) : candidates;
  const historical = matches.length === 1 ? matches[0] : null;
  const inferredKind = CONTRACT_KINDS.has(historical?.kind) ? historical.kind : null;
  const inferredWorkType = WORK_TYPES.has(historical?.work_type) ? historical.work_type : null;
  const kind = savedKind ?? inferredKind ?? 'unknown';
  return {
    kind:kind === 'short_term' ? 'fixed_term' : kind,
    work_type:savedWorkType ?? inferredWorkType ?? 'unknown',
    short_term:kind === 'short_term' || snapshot.contract_under_month === true ||
      (snapshot.contract_under_month == null && kind === 'fixed_term' && historical?.kind === 'fixed_term' &&
        isCalendarDate(historical.start_date) && isCalendarDate(historical.end_date) && !hasContractMonths(historical,1)),
    contract_no:snapshot.contract_no ?? historical?.contract_no ?? null,
    source:savedKind ? 'snapshot' : inferredKind ? 'contract_history' : 'unknown',
  };
}

export default async function handle(ctx) {
 const { path, method, params, body, user, emps, scope }=ctx;
 // Payroll core - demo calculations only. Director approval publishes atomically; manual publish is an idempotent legacy fallback.
 if(path.startsWith('/payroll')){
  requireRole(user,path==='/payroll/adjustments'?(method==='GET'?'payroll.adjust_view':'payroll.adjust'):path==='/payroll/budgets'?'payroll.budget':'payroll.view');
  const needsPeriod=path==='/payroll/runs'&&method==='POST';
  const needsPolicy=needsPeriod||path.endsWith('/submit');
  const [runs,items,periods,policies]=await Promise.all([all('payroll_runs'),all('payroll_items'),needsPeriod?all('periods'):[],needsPolicy?all('policies'):[]]);
  const allRuns=runs.slice().sort((a,b)=>b.year-a.year||b.month-a.month);
  const sm=r=>summaryPayroll(r,items.filter(i=>i.run_id===r.id));
  if(path==='/payroll/runs'&&method==='GET'){requireRole(user,'payroll.view');return allRuns.map(sm);}
  if(path==='/payroll/runs'&&method==='POST'){
    requireRole(user,'payroll.calc');const period=periods.find(p=>p.year===Number(body.year)&&p.month===Number(body.month));
    if(!period||period.status!=='locked')fail(409,'Chỉ tính lương trên kỳ công đã khóa');
    if(runs.some(r=>isRegular(r)&&r.year===period.year&&r.month===period.month&&r.status!=='rejected'))fail(409,'Đã có bảng lương cho kỳ này');
    const paymentDate=body.payment_date??period.end;
    if(!isCalendarDate(paymentDate)||paymentDate<period.end)fail(422,'Ngày chi trả phải từ ngày kết thúc kỳ công');
    const rows=calculatePeriodPayroll({employees:emps,...await periodInputs(runs,items,period),policies,period:{...period,payment_date:paymentDate}});
    return withTransaction(async()=>{
      const run=await insert('payroll_runs',{year:period.year,month:period.month,status:'calculated',created_by:user.id,
        created_at:new Date().toISOString(),budget:null,payment_date:paymentDate,demo_estimate:true});
      for(let i=0;i<rows.length;i+=150)await bulk('payroll_items',rows.slice(i,i+150).map(row=>({...row,run_id:run.id})));
      await makeAudit(user,'payroll.calculate',`${run.month}/${run.year}`);
      return summaryPayroll(run,rows);
    });
  }
  // chức năng lập bảng lương BỔ SUNG đã được gỡ khỏi sản phẩm (quy trình: khóa công → tính → đối soát → trình
  // duyệt → phát hành → chi trả đủ; sai sót phải xử lý TRƯỚC khi phát hành). POST /payroll/runs/:id/supplement không còn
  // route nên trả 404 và không tạo bản ghi. Bảng bổ sung lịch sử (run_kind='supplement') vẫn được đọc, tổng hợp và tra cứu.
  // add missing lines to a run that is still a DRAFT (calculated) so the accountant can finish reconciliation.
  // Submitted/approved runs must be rejected back to draft first; published runs are never changed.
  const addm=path.match(/^\/payroll\/runs\/(\d+)\/add-missing$/);
  if(addm&&method==='POST'){
    requireRole(user,'payroll.calc');
    return withTransaction(async()=>{
      const run=await lockRow('payroll_runs',addm[1]);if(!run)fail(404,'Bảng lương không tồn tại');
      if(run.status==='published')fail(409,'Bảng lương đã phát hành không được sửa; sai sót phải được xử lý trước khi phát hành');
      if(['pending_approval','approved'].includes(run.status))fail(409,'Bảng lương đang chờ duyệt/đã duyệt: cần từ chối để trả về nháp trước khi bổ sung');
      if(run.status!=='calculated')fail(409,'Trạng thái bảng lương không cho phép bổ sung');
      const period=(await all('periods')).find(p=>p.year===run.year&&p.month===run.month);
      if(!period||period.status!=='locked')fail(409,'Kỳ công chưa khóa');
      const freshItems=await all('payroll_items'); // re-read under the run lock: concurrent calls cannot add a line twice
      const inputs=await periodInputs(runs,freshItems,period);
      const missing=employeesNeedingLine({runs,items:freshItems,period,attendance:inputs.attendance,overtime:inputs.overtime,adjustments:inputs.adjustments});
      if(!missing.size)return {added:0,employees:[]};
      const rows=calculatePeriodPayroll({employees:emps,...inputs,policies:await all('policies'),period:{...period,payment_date:run.payment_date??period.end},onlyEmployeeIds:missing,otReviews:run.ot_reviews??null,nightReviews:run.night_reviews??null});
      const saved=await bulk('payroll_items',rows.map(row=>({...row,run_id:run.id})));
      await update('payroll_runs',run.id,{edit_history:historyEntry(run,user,'add_missing',{employees:saved.map(x=>x.code)})});
      await makeAudit(user,'payroll.add_missing',run.id,null,{employees:saved.map(x=>x.employee_id)});
      return {added:saved.length,employees:saved.map(x=>x.code)};
    });
  }
  // rà soát miễn thuế OT từng dòng. Kế toán xem dòng cần rà (ngày, giờ, lý do, số tiền) và ghi quyết định + căn cứ.
  // Quyết định lưu cùng bảng lương (run.ot_reviews) và dòng lương của nhân viên được tính lại; tiền OT phải trả không đổi.
  const otr=path.match(/^\/payroll\/runs\/(\d+)\/ot-review$/);
  // cùng màn rà soát cho dòng làm đêm thông thường (kind='night', khóa theo attendance_id).
  const reviewLines=i=>[...(i.snapshot?.tax_exemption?.ot?.lines??[]).map(l=>({kind:'ot',...l})),...(i.snapshot?.tax_exemption?.night?.lines??[]).map(l=>({kind:'night',...l}))];
  if(otr&&method==='GET'){
    requireRole(user,'payroll.view');const run=runs.find(r=>is(r.id,otr[1]));if(!run)fail(404,'Bảng lương không tồn tại');
    const lines=items.filter(i=>i.run_id===run.id).flatMap(i=>reviewLines(i).filter(l=>l.reasons?.length||l.review||!['exempt','not_applicable'].includes(l.status))
      .map(l=>({employee_id:i.employee_id,code:i.code,name:i.name,department:i.department,...l})));
    return lines.filter(l=>(!params.get('status')||l.status===params.get('status'))&&(!params.get('kind')||l.kind===params.get('kind')));
  }
  if(otr&&method==='POST'){
    requireRole(user,'payroll.calc');
    const night=body.kind==='night'||(body.attendance_id!=null&&body.overtime_id==null);
    const lineId=night?body.attendance_id:body.overtime_id;
    if(lineId==null||lineId==='')fail(422,night?'Thiếu attendance_id của dòng làm đêm':'Thiếu overtime_id của dòng OT');
    if(!['exempt','taxable'].includes(body.decision))fail(422,'Quyết định phải là exempt (miễn thuế) hoặc taxable (chịu thuế)');
    if(str(body.basis).length<5)fail(422,'Cần ghi căn cứ xác minh (văn bản phê duyệt làm thêm, lý do vượt giới hạn, …)');
    return withTransaction(async()=>{
      const run=await lockRow('payroll_runs',otr[1]);if(!run)fail(404,'Bảng lương không tồn tại');
      if(run.status!=='calculated')fail(409,run.status==='rejected'?'Bảng lương bị từ chối: Kế toán cần mở lại để đối soát trước':'Chỉ rà soát trên bảng lương nháp; bảng đã trình/duyệt cần trả về nháp trước');
      const runItems=(await all('payroll_items')).filter(i=>i.run_id===run.id);
      const pick=i=>(night?i.snapshot?.tax_exemption?.night?.lines:i.snapshot?.tax_exemption?.ot?.lines)??[];
      const idKey=night?'attendance_id':'overtime_id';
      const item=runItems.find(i=>pick(i).some(l=>l[idKey]!=null&&is(l[idKey],lineId)));
      if(!item)fail(404,night?'Dòng làm đêm không thuộc bảng lương này':'Dòng OT không thuộc bảng lương này');
      const line=pick(item).find(l=>is(l[idKey],lineId));
      const period=(await all('periods')).find(p=>p.year===run.year&&p.month===run.month);
      // Người quyết định, thời điểm, căn cứ và các cảnh báo được xét. Cảnh báo mới phát sinh sau đó đưa dòng về "chờ rà soát".
      const decision={decision:body.decision,basis:str(body.basis),decided_by:user.id,decided_by_name:user.full_name??user.username??null,decided_at:new Date().toISOString(),reasons:line?.reasons??[]};
      const field=night?'night_reviews':'ot_reviews';
      const reviews={...(run[field]??{}),[String(lineId)]:decision};
      const otReviews=night?(run.ot_reviews??null):reviews,nightReviews=night?reviews:(run.night_reviews??null);
      await update('payroll_runs',run.id,{[field]:reviews,edit_history:historyEntry(run,user,night?'night_review':'ot_review',{employee:item.code,line_id:String(lineId),decision:body.decision,basis:decision.basis})});
      const allItems=await all('payroll_items');
      const inputs=await periodInputs(runs,allItems,period);
      const [row]=calculatePeriodPayroll({employees:emps,...inputs,policies:await all('policies'),period:{...period,payment_date:run.payment_date??period.end},onlyEmployeeIds:new Set([item.employee_id]),otReviews,nightReviews});
      if(!row)fail(409,'Không tính lại được dòng lương');
      await remove('payroll_items',item.id);
      const saved=await insert('payroll_items',{...row,run_id:run.id});
      await makeAudit(user,night?'payroll.night_review':'payroll.ot_review',run.id,{[idKey]:lineId,tax:item.tax,exempt:item.snapshot?.ot_tax_exempt},{...decision,[idKey]:lineId,tax:saved.tax,exempt:saved.snapshot?.ot_tax_exempt});
      return {code:saved.code,ot_pay:saved.ot_pay,tax:saved.tax,net:saved.net,tax_exemption:saved.snapshot.tax_exemption};
    });
  }
  // bảng lương CHÍNH bị Ban Giám đốc từ chối (chưa phát hành) được Kế toán mở lại để đối soát. Giữ lý do từ chối,
  // ghi lịch sử, chuyển về nháp (calculated) để bổ sung dòng/rà soát; trình lại phải qua đủ kiểm tra như lần đầu.
  const chk=path.match(/^\/payroll\/runs\/(\d+)\/(check|recalculate)$/);
  if(chk&&chk[2]==='check'&&method==='GET'){
    requireRole(user,'payroll.view');const run=runs.find(r=>is(r.id,chk[1]));if(!run)fail(404,'Bảng lương không tồn tại');
    if(run.status==='published'||!isRegular(run))return {run_id:run.id,checked:false,reason:run.status==='published'?'Bảng đã phát hành không tính lại':'Bảng bổ sung lịch sử chỉ tra cứu',stale:[],missing:[]};
    const period=(await all('periods')).find(p=>p.year===run.year&&p.month===run.month);if(!period)fail(409,'Không tìm thấy kỳ công');
    return {run_id:run.id,checked:true,...driftView(await runDrift({run,runs,items,emps,period}),emps)};
  }
  if(chk&&chk[2]==='recalculate'&&method==='POST'){
    requireRole(user,'payroll.calc');
    return withTransaction(async()=>{
      const run=await lockRow('payroll_runs',chk[1]);if(!run)fail(404,'Bảng lương không tồn tại');
      if(!isRegular(run))fail(409,'Bảng bổ sung lịch sử chỉ tra cứu');
      if(run.status==='published')fail(409,'Bảng lương đã phát hành không được sửa');
      if(run.status!=='calculated')fail(409,run.status==='rejected'?'Bảng lương bị từ chối: Kế toán cần mở lại để đối soát trước':'Chỉ tính lại trên bảng lương nháp; bảng đã trình/duyệt cần trả về nháp trước');
      const period=(await all('periods')).find(p=>p.year===run.year&&p.month===run.month);if(!period)fail(409,'Không tìm thấy kỳ công');
      const freshItems=await all('payroll_items');
      const drift=await runDrift({run,runs,items:freshItems,emps,period});
      if(!drift.stale.length)return {recalculated:0,removed:0,employees:[],missing:driftView(drift,emps).missing};
      const changed=[];let removed=0;
      for(const x of drift.stale){await remove('payroll_items',x.item.id);
        if(x.row)await insert('payroll_items',{...x.row,run_id:run.id});else removed++;
        changed.push({code:x.item.code,changes:x.diff});}
      await update('payroll_runs',run.id,{edit_history:historyEntry(run,user,'recalculate',{employees:changed.map(c=>c.code),changes:changed})});
      await makeAudit(user,'payroll.recalculate',run.id,null,{changes:changed});
      return {recalculated:changed.length-removed,removed,employees:changed.map(c=>c.code),changes:changed,missing:driftView(drift,emps).missing};
    });
  }
  const reo=path.match(/^\/payroll\/runs\/(\d+)\/reopen$/);
  if(reo&&method==='POST'){
    requireRole(user,'payroll.calc');
    return withTransaction(async()=>{
      const run=await lockRow('payroll_runs',reo[1]);if(!run)fail(404,'Bảng lương không tồn tại');
      if(!isRegular(run))fail(409,'Chỉ mở lại bảng lương chính; bảng bổ sung lịch sử chỉ để tra cứu');
      if(run.status!=='rejected')fail(409,run.status==='published'?'Bảng lương đã phát hành, không được mở lại':'Chỉ mở lại bảng lương đã bị từ chối');
      const others=(await all('payroll_runs')).filter(r=>r.id!==run.id&&isRegular(r)&&r.year===run.year&&r.month===run.month&&r.status!=='rejected');
      if(others.length)fail(409,'Kỳ này đã có bảng lương chính khác đang hoạt động; không mở lại bảng bị từ chối');
      const period=(await all('periods')).find(p=>p.year===run.year&&p.month===run.month);
      const drift=period?driftView(await runDrift({run,runs,items:await all('payroll_items'),emps,period}),emps):{stale:[],missing:[]};
      const patch={status:'calculated',reopened_at:new Date().toISOString(),reopened_by:user.id,
        edit_history:historyEntry(run,user,'reopen',{rejection_note:run.decision_note??null,rejected_by:run.approved_by??null,rejected_at:run.approved_at??null,note:str(body.note)||null,
          needs_recalculation:drift.stale.map(x=>x.code),missing:drift.missing})};
      await update('payroll_runs',run.id,patch);
      await makeAudit(user,'payroll.reopen',run.id,{status:run.status,decision_note:run.decision_note},{status:'calculated',note:str(body.note)||null});
      return {status:'calculated',decision_note:run.decision_note??null,edit_history:patch.edit_history,needs_recalculation:drift.stale,missing:drift.missing};
    });
  }
  const attendanceView=path.match(/^\/payroll\/runs\/(\d+)\/attendance$/);
  if(attendanceView&&method==='GET'){
    const run=runs.find(r=>is(r.id,attendanceView[1]));
    if(!run)fail(404,'Bảng lương không tồn tại');
    const employeeId=params.get('employee_id');
    const employeeIds=[...new Set(items.filter(i=>i.run_id===run.id&&(!employeeId||is(i.employee_id,employeeId))).map(i=>i.employee_id))];
    if(employeeId&&!employeeIds.length)fail(404,'Không tìm thấy nhân viên trong kỳ lương');
    const [storedPeriods,configs,shifts]=await selectReportRows([['periods',{}],['policies',{}],['shifts',{}]]);
    const {start,end}=storedPeriods.find(p=>p.year===run.year&&p.month===run.month)??periodBounds(run.year,run.month);
    const dates=eachDate(start,end);
    const range={field:'work_date',from:start,to:end};
    const [attendance,assignments,contracts,holidays,overtime]=await selectReportRows([
      ['attendance',{employeeIds,range}],['assignments',{employeeIds,range}],['contracts',{employeeIds}],
      ['holidays',{range:{...range,field:'day'}}],['overtime',employeeId?{employeeIds,range}:{range}],
    ]);
    const byEmployee=attendanceRows=>Map.groupBy(attendanceRows,row=>row.employee_id);
    const timeByEmployee=byEmployee(attendance);
    const shiftCodes=new Map(shifts.map(shift=>[shift.id,shift.code]));
    const rosterByEmployee=byEmployee(assignments.map(row=>({...row,shift:shiftCodes.get(row.shift_id)})).filter(row=>row.shift));
    const contractByEmployee=byEmployee(contracts);
    const config=selectEffectivePolicy(configs,'config',end)??{};
    const paidHolidays=holidays.filter(h=>PAID_HOLIDAY_KINDS.has(h.kind??'national'));
    const wanted=new Set(employeeIds);
    const metrics=Object.fromEntries(emps.filter(e=>wanted.has(e.id)).map(employee=>[employee.id,reviewAttendance({
      employee,dates,attendance:timeByEmployee.get(employee.id)??[],assignments:rosterByEmployee.get(employee.id)??[],
      contracts:contractByEmployee.get(employee.id)??[],config,holidays:paidHolidays,includeDays:!!employeeId,
    })]));
    const hours=status=>Math.round(overtime.filter(row=>row.status===status)
      .reduce((total,row)=>total+Number(row.minutes??0),0)/60*100)/100;
    return {start,end,metrics,overtime:{approved_hours:hours('approved'),pending_hours:hours('pending')}};

  }
  const detail=path.match(/^\/payroll\/runs\/(\d+)(?:\/(submit|decision|publish|payment))?$/);
  if(detail){requireRole(user,'payroll.view');const run=runs.find(r=>is(r.id,detail[1]));if(!run)fail(404,'Bảng lương không tồn tại');const rows=items.filter(i=>i.run_id===run.id);
   if(method==='GET'&&!detail[2]){
    const needHistory=rows.filter(i=>!CONTRACT_KINDS.has(i.snapshot?.contract_kind)||
      !WORK_TYPES.has(i.snapshot?.work_type)||(i.snapshot?.contract_kind==='fixed_term'&&i.snapshot.contract_under_month==null));
    const employeeIds=[...new Set(needHistory.map(i=>i.employee_id))];
    const [contractRows,storedPeriods]=employeeIds.length
      ? await selectReportRows([['contracts',{employeeIds}],['periods',{}]])
      : [[],[]];
    const contracts=Map.groupBy(contractRows,c=>c.employee_id);
    const period=storedPeriods.find(p=>p.year===run.year&&p.month===run.month)??periodBounds(run.year,run.month);
    const enriched=rows.map(row=>({...row,contract_info:payrollContractInfo(row.snapshot??{},contracts.get(row.employee_id)??[],period)}));
    const departments=Object.create(null);
    const contract_kinds={};
    const work_types={};
    let history_count=0,unknown_count=0;
    for(const row of enriched){
      const info=row.contract_info;
      if(row.department)departments[row.department]=(departments[row.department]??0)+1;
      contract_kinds[info.kind]=(contract_kinds[info.kind]??0)+1;
      if(info.short_term)contract_kinds.short_term=(contract_kinds.short_term??0)+1;
      work_types[info.work_type]=(work_types[info.work_type]??0)+1;
      if(info.source==='contract_history')history_count++;
      if(info.source==='unknown')unknown_count++;
    }
    const kind=params.get('kind'),workType=params.get('work_type'),deptName=params.get('department_name');
    const filtered=enriched.filter(row=>{
      const info=row.contract_info;
      return (!params.get('q')||match(`${row.code} ${row.name}`,params.get('q'))) &&
        (deptName?row.department===deptName:!params.get('department')||match(row.department,params.get('department'))) &&
        (!kind||(kind==='part_time'?info.work_type==='part_time':kind==='short_term'?info.short_term:info.kind===kind)) &&
        (!workType||info.work_type===workType) &&
        (params.get('with_overtime')!=='1'||Number(row.ot_hours)>0);
    });
    return {...page(filtered,params),summary:{...sm(run),payment_confirmation:run.status==='published'?await paymentConfirmation(run.id):null},filters:{departments,contract_kinds,work_types,history_count,unknown_count}};
   }
   if(method==='POST'&&detail[2]==='submit'){
     requireRole(user,'payroll.submit');
     if(run.status==='rejected')fail(409,'Bảng lương bị từ chối: Kế toán cần mở lại để đối soát trước khi trình lại');
     if(run.status!=='calculated')fail(409,'Chưa thể trình duyệt');
     if(!items.some(i=>i.run_id===run.id))fail(409,'Bảng lương trống, không thể trình duyệt');
     if(sm(run).error_count)fail(409,'Lương âm, không thể chốt');
     const pendingOT=sm(run).ot_review_pending;if(pendingOT)fail(409,`Còn ${pendingOT} dòng OT/làm đêm chờ rà soát miễn thuế; Kế toán cần quyết định trước khi trình duyệt`);
     // kiểm tra lại trước khi trình — dòng lệch dữ liệu hiện tại và nhân viên có dữ liệu mà chưa có dòng lương.
     if(isRegular(run)){const period=(await all('periods')).find(p=>p.year===run.year&&p.month===run.month);
       if(period){const drift=await runDrift({run,runs,items,emps,period});
         if(drift.stale.length)fail(409,`Có ${drift.stale.length} dòng lương lệch với dữ liệu hiện tại (${drift.stale.slice(0,10).map(x=>x.item.code).join(', ')}${drift.stale.length>10?', …':''}); Kế toán cần "Tính lại các dòng thay đổi" và đối soát trước khi trình duyệt`);
         if(drift.missing.size)fail(409,`Còn ${drift.missing.size} nhân viên có dữ liệu trong kỳ nhưng chưa có dòng lương; dùng "Bổ sung dòng còn thiếu" trước khi trình duyệt`);}}
     const periodDate=`${run.year}-${String(run.month).padStart(2,'0')}-25`;
     const verified=kind=> {
       const used=new Set(rows.map(row=>row.snapshot?.policy_ids?.[kind]).filter(Boolean));
       if(used.size) return [...used].every(id=>policies.some(p=>p.id===id&&p.kind===kind&&p.is_verified));
       return selectEffectivePolicy(policies,kind,kind==='tax'?(run.payment_date??periodDate):periodDate)?.is_verified;
     };
     if(!['tax','insurance'].every(verified))fail(409,'Cấu hình bảo hiểm/thuế chưa được xác minh');
     await update('payroll_runs',run.id,{status:'pending_approval'});await makeAudit(user,'payroll.submit',run.id);return {status:'pending_approval'};
   }
   if(method==='POST'&&detail[2]==='decision'){
     requireRole(user,'payroll.approve');if(run.status!=='pending_approval')fail(409,'Bảng lương chưa trình duyệt');
     if(typeof body.approve!=='boolean')fail(422,'Quyết định phải là true hoặc false');
     // Defense in depth: empty runs are blocked at submit and again at approval (AutoQA Q02).
     if(body.approve&&(!rows.length||sm(run).error_count))fail(409,'Bảng lương trống hoặc có lỗi, không thể duyệt');
     if(!body.approve&&!str(body.note))fail(422,'Cần nhập lý do từ chối');
     // dữ liệu đầu vào đổi sau khi trình thì không duyệt số liệu cũ — từ chối để Kế toán mở lại đối soát.
     if(body.approve&&isRegular(run)){const period=(await all('periods')).find(p=>p.year===run.year&&p.month===run.month);
       if(period){const drift=await runDrift({run,runs,items,emps,period});
         if(drift.stale.length||drift.missing.size)fail(409,`Dữ liệu đầu vào đã thay đổi sau khi trình (${drift.stale.length} dòng lệch, ${drift.missing.size} nhân viên chưa có dòng); cần từ chối để Kế toán mở lại đối soát`);}}
     // duyệt chỉ khi mọi chính sách thuế/bảo hiểm mà các dòng đang dùng đã được xác minh.
     if(body.approve){const used=new Set(rows.flatMap(r=>[r.snapshot?.policy_ids?.tax,r.snapshot?.policy_ids?.insurance]).filter(Boolean));
       const all_=await all('policies');if([...used].some(id=>!all_.some(p=>p.id===id&&p.is_verified===true)))fail(409,'Bảng lương dùng chính sách thuế/bảo hiểm chưa được xác minh; không duyệt được');}
     return withTransaction(async()=>{
       const fresh=await lockRow('payroll_runs',run.id);if(fresh?.status!=='pending_approval')fail(409,'Bảng lương chưa trình duyệt');
       const patch={status:body.approve?'approved':'rejected',approved_by:user.id,approved_at:new Date().toISOString(),decision_note:str(body.note)};
       await update('payroll_runs',run.id,patch);await makeAudit(user,'payroll.decision',run.id,{status:run.status},patch);return {status:patch.status};
     });
   }
   if(method==='POST'&&detail[2]==='payment'){
     requireRole(user,'payroll.publish');
     const paid_on=body.paid_on, reference=str(body.reference);
     if(!isCalendarDate(paid_on)||paid_on>today()||!reference||reference.length>200)fail(422,'Cần ngày chi trả đã qua hoặc hôm nay và mã chứng từ hợp lệ');
     return withTransaction(async()=>{
       const fresh=await lockRow('payroll_runs',run.id);
       if(fresh?.status!=='published')fail(409,'Chỉ xác nhận chi trả sau khi phát hành');
       const recorded=await paymentConfirmation(run.id);
       if(recorded){
         if(recorded.paid_on===paid_on&&recorded.reference===reference)return recorded;
         fail(409,'Bảng lương đã có chứng từ chi trả');
       }
       const mismatch=paid_on!==fresh.payment_date;
       const confirmation={paid_on,reference,planned_payment_date:fresh.payment_date??null,tax_review_required:mismatch,recorded_by:user.id,recorded_at:new Date().toISOString()};
       await makeAudit(user,'payroll.payment',run.id,null,confirmation);
       return confirmation;
     });
   }
   if(method==='POST'&&detail[2]==='publish'){
     requireRole(user,'payroll.publish');
     return withTransaction(async()=>{
       const fresh=await lockRow('payroll_runs',run.id);
       if(fresh?.status==='published')return {status:'published',payslips:0,already_published:true};
       if(fresh?.status!=='approved')fail(409,'Chỉ phát hành sau khi Ban Giám đốc duyệt');
       const existing=await select('payslips',{runIds:[run.id]});
       const missing=rows.filter(row=>!existing.some(slip=>String(slip.payroll_item_id)===String(row.id)));
       for(let i=0;i<missing.length;i+=200)await bulk('payslips',missing.slice(i,i+200).map(row=>({payroll_item_id:row.id,employee_id:row.employee_id,month:run.month,year:run.year,run_id:run.id})));
       const publication={status:'published',published_by:user.id,published_at:new Date().toISOString()};
       await update('payroll_runs',run.id,publication);
       await makeAudit(user,'payroll.publish',run.id,{status:'approved'},publication);
       return {status:'published',payslips:missing.length};
     });
   }
  }
  // annual PIT finalization working paper (published/approved runs paid in the year).
  if(path==='/payroll/tax-finalization'&&method==='GET'){
    requireRole(user,'tax.finalization');const year=Number(params.get('year'));
    if(!Number.isInteger(year)||year<2000||year>2100)fail(422,'Năm quyết toán không hợp lệ');
    const confirmations=await all('audit');
    const paid=new Map(confirmations.filter(a=>a.action==='payroll.payment'&&isCalendarDate(a.after_value?.paid_on)).map(a=>[String(a.target),a.after_value]));
    const finals=new Map(runs.filter(r=>r.status==='published'&&paid.has(String(r.id))).map(r=>[r.id,{...r,payment_date:paid.get(String(r.id)).paid_on}]));
    const pending=runs.filter(r=>r.status==='published'&&!paid.has(String(r.id))).map(r=>r.id);
    const review=runs.filter(r=>paid.get(String(r.id))?.tax_review_required&&paid.get(String(r.id)).paid_on.startsWith(String(year))).map(r=>r.id);
    // Include every published run with a recorded payment date, including historical
    // supplementary runs. Do not infer the tax year from the payroll period: the
    // tax year is determined by the actual payment date.
    const lines=items.filter(i=>finals.has(i.run_id)).map(i=>({...i,run:finals.get(i.run_id)}));
    const [contracts,policies]=await Promise.all([all('contracts'),all('policies')]);
    const taxPolicy=selectEffectivePolicy(policies,'tax',`${year}-12-31`);if(!taxPolicy)fail(422,'Không có chính sách thuế hiệu lực cuối năm');
    const ids=new Set(lines.filter(l=>String(l.run.payment_date??`${l.run.year}`).startsWith(String(year))).map(l=>l.employee_id));
    const rows=scope.filter(e=>ids.has(e.id)).map(e=>finalizePIT({year,employee:e,contracts,lines:lines.filter(l=>String(l.run.payment_date??`${l.run.year}`).startsWith(String(year))),taxPolicy,declaration:e.tax_declarations?.[year]??{},asOf:params.get('as_of')??undefined}));
    const total=k=>rows.reduce((a,r)=>a+Number(r[k]||0),0);
    return {year,unconfirmed_run_ids:pending,tax_review_run_ids:review,provisional:pending.length>0||review.length>0,policy:{id:taxPolicy.id??null,version:taxPolicy.version??null,is_verified:taxPolicy.is_verified===true},
      summary:{employees:rows.length,eligible:rows.filter(r=>r.eligible_company_finalization).length,pay_more:rows.filter(r=>r.outcome==='pay_more').reduce((a,r)=>a+r.difference,0),
        refund:rows.filter(r=>r.outcome==='refund').reduce((a,r)=>a-r.difference,0),withheld:total('withheld')},
      warning:taxPolicy.is_verified===true?null:'Chính sách thuế chưa xác minh: chỉ dùng làm bảng tính tham khảo',rows};
  }
  if(path==='/payroll/budgets'&&method==='POST'){
   requireRole(user,'payroll.budget');const run=runs.find(r=>r.year===Number(body.year)&&r.month===Number(body.month));
   if(!run)fail(404,'Kỳ lương chưa được tính');if(run.status==='published')fail(409,'Không sửa ngân sách kỳ đã phát hành');
   await update('payroll_runs',run.id,{budget:Number(body.budget)});await makeAudit(user,'payroll.budget',run.id);return {ok:true};
  }
  if(path==='/payroll/adjustments'&&method==='GET'){
   requireRole(user,'payroll.adjust_view');return (await all('payroll_adjustments')).filter(x=>scope.some(e=>e.id===x.employee_id));
  }
  if(path==='/payroll/adjustments'&&method==='POST'){
   requireRole(user,'payroll.adjust');
   const year=Number(body.year),month=Number(body.month),amount=Number(body.amount);
   if(!Number.isInteger(year)||year<1900||year>9999||!Number.isInteger(month)||month<1||month>12||!Number.isFinite(amount)||amount<0||!['bonus','reward','allowance','back_pay'].includes(body.kind))fail(422,'Kỳ lương, loại hoặc số tiền điều chỉnh không hợp lệ');
   if(runs.some(r=>isRegular(r)&&r.year===year&&r.month===month&&r.status!=='rejected'))fail(409,'Kỳ đã có bảng lương, không được thêm điều chỉnh; dùng truy lĩnh (back_pay) ở kỳ sau');
   const employee=scope.find(e=>e.code===body.employee_code);if(!employee)fail(404,'Không tìm thấy nhân viên');
   const created=await insert('payroll_adjustments',{year,month,amount,kind:body.kind,note:str(body.note),employee_id:employee.id,created_by:user.id});await makeAudit(user,'payroll.adjustment',created.id);return created;
  }
  fail(404,'Không tìm thấy nghiệp vụ lương');
 }
}
