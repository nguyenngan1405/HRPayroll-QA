import { demoLateRows } from './calculations/demo-late.mjs';
import { contractLastDate, hasContractMonths } from './validation/contract.mjs';
import { minutes, nightMinutes } from './calculations/work-time.mjs';
import { wageRates, attendanceWage, paidWorkFraction } from './calculations/wage.mjs';
// HRPayroll - deterministic demo payroll calculations based on effective configuration.
// This is not a certified Vietnamese payroll/tax engine; policy approval and legal
// verification are required before real payments.
export function selectEffectivePolicy(policies, kind, date) {
  return policies.filter(p=>p.kind===kind&&(!p.effective_from||p.effective_from<=date)&&(!p.effective_to||p.effective_to>=date))
    .sort((a,b)=>String(b.effective_from||'').localeCompare(String(a.effective_from||''))||Number(b.version||0)-Number(a.version||0))[0];
}
const money=n=>Math.round(Number(n)||0);
const positive=n=>Math.max(0,Number(n)||0);
export function progressiveTax(income, brackets=[]) {
  let previous=0, remaining=positive(income), tax=0;
  for(const [limit,percent] of brackets) {
    const ceiling=limit==null?Infinity:Number(limit);
    if(ceiling<previous) throw Error('Các bậc thuế không tăng dần');
    const slice=Math.max(0,Math.min(remaining,ceiling-previous));
    tax+=slice*positive(percent)/100;
    remaining-=slice; previous=ceiling;
    if(remaining<=0)break;
  }
  if(remaining>0)throw Error('Thiếu bậc thuế cao nhất');
  return money(tax);
}
// OT statutory limits (Labour Code 2019 Art. 107, Decree 145/2020 Art. 60). Used for WARNINGS only:
// exceeding them never removes the obligation to pay for hours actually worked and approved.
export const OT_LIMITS={month_hours:40,year_hours:200,daily_ratio:.5,daily_normal_hours:8,day_total_hours:12,rest_day_ot_hours:12}; // 300 h/year only for sectors allowed by law: set config.ot_limit_year_hours
// Phụ cấp tiền ăn giữa ca/ăn trưa (đánh dấu meal:true hoặc tên chứa "ăn trưa", "ăn giữa ca", "ăn ca").
export const isMealAllowance=al=>al?.meal===true||/ăn\s*(trưa|giữa\s*ca|ca)\b/i.test(String(al?.name??''));
const INCOME_KINDS={bonus:'bonus',reward:'bonus',allowance:'allowance',subsidy:'allowance',back_pay:'back_pay'};
const str0=v=>typeof v==='string'?v.trim():'';
// Giới hạn làm thêm trong MỘT ngày (Điều 105, 107 BLLĐ 2019; Điều 60 NĐ 145/2020). Dùng chung cho bảng lương và phân công OT.
// regime: 'daily' | 'weekly' | null (chưa xác nhận). normalHours: giờ làm bình thường theo lịch; regularHours: giờ bình thường thực làm.
export function otDayLimitReasons({regime=null,partTime=false,restDay=false,normalHours=8,regularHours=normalHours,otHours=0}){
  const h2=x=>Math.round(x*100)/100,rs=[];const total=regularHours+otHours;
  if(restDay){if(otHours>OT_LIMITS.rest_day_ot_hours)rs.push(`Làm thêm ${h2(otHours)} giờ vào ngày nghỉ hằng tuần/lễ, Tết, vượt ${OT_LIMITS.rest_day_ot_hours} giờ/ngày`);}
  else if(partTime){if(total>OT_LIMITS.day_total_hours)rs.push(`Không trọn thời gian: tổng giờ làm trong ngày ${h2(total)} giờ, vượt ${OT_LIMITS.day_total_hours} giờ`);}
  else if(regime==='weekly'){if(total>OT_LIMITS.day_total_hours)rs.push(`Chế độ theo tuần: giờ bình thường + làm thêm ${h2(total)} giờ, vượt ${OT_LIMITS.day_total_hours} giờ/ngày`);}
  else if(regime==='daily'){
    const cap=Math.min(normalHours,OT_LIMITS.daily_normal_hours)*OT_LIMITS.daily_ratio;
    if(normalHours>OT_LIMITS.daily_normal_hours+1e-9)rs.push(`Chế độ theo ngày: giờ làm bình thường ${h2(normalHours)} giờ, vượt ${OT_LIMITS.daily_normal_hours} giờ/ngày`);
    if(otHours>cap+1e-9)rs.push(`Chế độ theo ngày: làm thêm ${h2(otHours)} giờ, vượt 50% giờ làm bình thường (${h2(cap)} giờ)`);}
  else rs.push('Chưa xác nhận chế độ giờ làm (theo ngày/theo tuần); HR cần xác nhận trước khi xét giới hạn ngày');
  return rs;
}
// Mô tả giới hạn cho màn hình tra cứu (đồng bộ với otDayLimitReasons).
export const OT_LIMIT_RULES=[
  {regime:'daily',label:'Theo ngày (mặc định hồ sơ toàn thời gian mới)',rule:`Tối đa ${OT_LIMITS.daily_normal_hours} giờ làm bình thường/ngày; làm thêm ≤ 50% số giờ làm bình thường (tối đa ${OT_LIMITS.daily_normal_hours*OT_LIMITS.daily_ratio} giờ)`,basis:'Điều 105 BLLĐ 2019; khoản 1 Điều 60 NĐ 145/2020'},
  {regime:'weekly',label:'Theo tuần (HR chọn theo lịch công ty, có căn cứ)',rule:`Giờ làm bình thường + làm thêm ≤ ${OT_LIMITS.day_total_hours} giờ/ngày (ví dụ ngày 10 giờ bình thường còn tối đa 2 giờ làm thêm)`,basis:'Điều 105 BLLĐ 2019; khoản 2 Điều 60 NĐ 145/2020'},
  {regime:'part_time',label:'Không trọn thời gian',rule:`Tổng giờ làm bình thường + làm thêm ≤ ${OT_LIMITS.day_total_hours} giờ/ngày`,basis:'Khoản 3 Điều 60 NĐ 145/2020'},
  {regime:'rest_day',label:'Ngày nghỉ hằng tuần, ngày lễ, Tết',rule:`Làm thêm ≤ ${OT_LIMITS.rest_day_ot_hours} giờ/ngày`,basis:'Khoản 4 Điều 60 NĐ 145/2020'},
  {regime:'pending',label:'Hồ sơ chưa xác nhận chế độ',rule:'Dòng làm thêm ngày thường chờ HR xác nhận chế độ và Kế toán rà soát',basis:'Quy trình nội bộ'}];
export function calculateEmployeePayroll({employee,attendance=[],overtime=[],adjustments=[],contracts=[],config={},taxPolicy={},insurancePolicy={},period,
  standardDays:standardInput,standardSource,standardDaysByContract=null,insuranceMonth=null,insuranceReconciliation=null,otYearToDateHours=0,otHistory=null,settlementOnly=false,priorAttendance=[]}) {
  if(!Array.isArray(taxPolicy.brackets)||!taxPolicy.brackets.length||taxPolicy.brackets.at(-1)?.[0]!==null) throw Object.assign(new Error('Thiếu hoặc sai biểu thuế áp dụng cho kỳ lương'),{status:422});
  const e=employee;
  const demoLate=demoLateRows(attendance,e,config,priorAttendance);attendance=demoLate.rows;
  // no silent 26-day default. Callers pass calendar standard days; unit callers may pass config.standard_days.
  const standardDays=Number(standardInput??config.standard_days);
  const standard_source=standardInput!=null?(standardSource||'calendar'):'config';
  const warnings=[];
  if(/no_roster/.test(standard_source)&&attendance.some(a=>Number(a.work_day)>0))warnings.push('Không có lịch phân ca trong kỳ: công chuẩn tạm tính theo tuần làm việc cấu hình, cần HR kiểm tra');
  // Use the contract on the work date, not merely the contract on the closing date.
  const employeeContracts=contracts.filter(c=>c.employee_id===e.id).sort((a,b)=>String(b.start_date).localeCompare(String(a.start_date)));
  const effectiveEnd=contractLastDate;
  const eligible=c=>c.status!=='terminated'||!!c.terminated_on;
  const activeOn=d=>employeeContracts.find(c=>eligible(c)&&c.start_date<=d&&(!effectiveEnd(c)||effectiveEnd(c)>=d));
  const contract=activeOn(period.end)||employeeContracts.find(c=>eligible(c)&&c.start_date<=period.end&&(!effectiveEnd(c)||!period.start||effectiveEnd(c)>=period.start));
  const base=positive(contract?.salary ?? e.base_salary),payUnit=contract?.pay_unit||'month';
  if(!Number.isFinite(standardDays)||standardDays<0||(standardDays===0&&payUnit==='month'&&!settlementOnly))throw Object.assign(new Error('Thiếu hoặc sai số ngày công chuẩn theo lịch làm việc'),{status:422});
  if(standardDays===0&&standardSource==='part_time_roster_missing')warnings.push('Chưa có lịch part-time đã xác nhận để đối chiếu số công chuẩn và căn cứ bảo hiểm');
  const lastContract=employeeContracts.find(eligible);
  if(e.status==='active'&&!settlementOnly&&lastContract&&!activeOn(period.end)&&contractLastDate(lastContract)&&contractLastDate(lastContract)<period.end)
    warnings.push(`Hợp đồng ${lastContract.contract_no??''} đã hết hạn ngày ${contractLastDate(lastContract)} nhưng nhân viên vẫn ở trạng thái đang làm: HR cần ký hợp đồng mới hoặc chấm dứt (khoản 2 Điều 20 BLLĐ)`);
  const {daily,hourly}=wageRates(base,payUnit,standardDays,contract?.normal_hours);
  // each contract segment uses the standard days of ITS OWN calendar (e.g. 5-day then 6-day week).
  const stdOf=c=>{const v=Number(standardDaysByContract?.[c?.id]);return Number.isFinite(v)&&v>0?v:standardDays;};
  const ratesOn=d=>{const c=d?activeOn(d):contract;const unit=c?.pay_unit||'month';const std=stdOf(c);return {contract:c,unit,standard:std,...wageRates(positive(c?.salary??e.base_salary),unit,std,c?.normal_hours)};};
  const missingContractDates=new Set();
  const checkedRates=d=>{const rates=ratesOn(d);if(d&&employeeContracts.length&&!rates.contract)missingContractDates.add(d);return rates;};
  const work_days=Math.round(attendance.reduce((n,a)=>n+paidWorkFraction(a),0)*100)/100;
  // Monthly-paid days are capped at the calendar standard: extra days are weekly-off work and must be OT.
  // Share of the month actually paid = sum over days of (paid fraction / standard days of that day's contract); capped at 1.
  const monthlyShareRaw=attendance.reduce((n,a)=>{const r=ratesOn(a.work_date);return n+(r.unit==='month'?paidWorkFraction(a)/r.standard:0);},0);
  const monthlyFraction=monthlyShareRaw*standardDays;
  const monthlyScale=monthlyShareRaw>1+1e-9?1/monthlyShareRaw:1;
  if(monthlyShareRaw>1+1e-9)warnings.push(`Ngày công hưởng lương (${Math.round(monthlyFraction*100)/100}) vượt công chuẩn theo lịch (${standardDays}); phần vượt phải ghi nhận là làm thêm giờ`);
  let regularPay=0,leavePay=0;
  for(const a of attendance){const r=checkedRates(a.work_date);const pay=attendanceWage([a],r,r.unit)*(r.unit==='month'?monthlyScale:1);
    if(a.status==='leave')leavePay+=pay;else regularPay+=pay;}
  const work_pay=money(regularPay+leavePay);
  let ot_hours=0,ot_pay_raw=0,exemptNight=0,exemptRegularNight=0;
  const otByDay=new Map();const seenOT=new Set();const otRows=[];
  for(const o of overtime.filter(o=>o.status==='approved')){
    const key=o.id!=null?`id:${o.id}`:`${o.work_date}:${o.minutes}:${o.night_minutes}:${o.day_type}:${o.shift_work_date??''}`;
    if(seenOT.has(key)){warnings.push(`OT trùng bị bỏ qua ngày ${o.work_date}`);continue;}seenOT.add(key);
    const hours=positive(o.minutes)/60;ot_hours+=hours;otByDay.set(o.work_date,(otByDay.get(o.work_date)??0)+hours);
    const nightHours=Math.min(hours,positive(o.night_minutes)/60);
    const dayType=o.day_type||'weekday';
    if(!['weekday','weekly_off','holiday'].includes(dayType))throw Object.assign(new Error('Loại ngày làm thêm không hợp lệ'),{status:422});
    const minimum=dayType==='holiday'?3:dayType==='weekly_off'?2:1.5;
    const configured=dayType==='holiday'?config.ot_mult_holiday:dayType==='weekly_off'?config.ot_mult_weekly_off:config.ot_mult_weekday;
    const multiplier=Math.max(minimum,positive(o.multiplier),positive(configured));
    const statutoryDayReference=dayType==='weekday'?(o.prior_day_overtime||(hours>nightHours)?1.5:1):minimum;
    const actualDayReference=statutoryDayReference===1?1:multiplier;
    const rate=checkedRates(o.work_date).hourly;
    const pay=(hours-nightHours)*rate*multiplier+nightHours*rate*(multiplier+Math.max(.3,positive(config.night_allowance_rate??30)/100)+.2*actualDayReference);
    // Mức theo luật lao động (150/200/300%, đêm +30%, OT đêm +20% lương ban ngày): phần được xét miễn thuế; phần trả vượt chịu thuế.
    const statutory=rate*((hours-nightHours)*minimum+nightHours*(minimum+.3+.2*statutoryDayReference));
    ot_pay_raw+=pay;otRows.push({o,hours,nightHours,dayType,pay,statutory,dayRate:rate*minimum,nightRate:rate*(minimum+.3+.2*statutoryDayReference)});
  }
  // giới hạn làm thêm theo Điều 107 BLLĐ 2019 và Điều 60 NĐ 145/2020:
  //  - Ngày: theo CHẾ ĐỘ giờ làm của hồ sơ. Theo ngày: OT ≤ 50% giờ làm bình thường của ngày (k1). Theo tuần: giờ bình thường + OT ≤ 12 (k2).
  //    Không trọn thời gian: tổng ≤ 12 giờ/ngày (k3). Ngày nghỉ hằng tuần, lễ, Tết: OT ≤ 12 giờ/ngày (k4). Hồ sơ chưa rõ chế độ: chờ HR xác nhận.
  //  - Tháng/năm: cộng theo THÁNG/NĂM DƯƠNG LỊCH của ngày làm thêm (không theo kỳ công 26–25), gồm cả OT đã duyệt trước kỳ.
  const monthLimit=Math.min(Number(config.ot_limit_month_hours??OT_LIMITS.month_hours),OT_LIMITS.month_hours),yearLimit=Math.min(Number(config.ot_limit_year_hours??OT_LIMITS.year_hours),OT_LIMITS.year_hours);
  const h2=x=>Math.round(x*100)/100;
  const regime=['daily','weekly'].includes(e.ot_regime)?e.ot_regime:null;
  const partTimeOn=d=>((activeOn(d)??contract)?.work_type??e.work_type)==='part_time';
  const regularHoursOn=d=>attendance.filter(a=>a.work_date===d&&a.status!=='leave').reduce((h,a)=>h+positive(a.regular_minutes??(positive(a.worked_hours??0)*60))/60,0);
  const normalHoursOn=d=>{const a=attendance.find(x=>x.work_date===d&&positive(x.standard_minutes));if(a)return positive(a.standard_minutes)/60;
    const c=activeOn(d)??contract;return positive(c?.daily_schedule_hours)||positive(c?.normal_hours)||8;};
  const dayTypesOn=new Map();for(const r of otRows){const t=dayTypesOn.get(r.o.work_date)??new Set();t.add(r.dayType);dayTypesOn.set(r.o.work_date,t);}
  const dayReasons=new Map(),dayCaps=new Map(),dayAcc=new Map();
  for(const [d,dayOT] of otByDay){
    const types=dayTypesOn.get(d);
    const restDay=!types.has('weekday');
    const partTime=partTimeOn(d),normalHours=normalHoursOn(d),regularHours=regularHoursOn(d);
    const cap=restDay ? OT_LIMITS.rest_day_ot_hours
      : partTime||regime==='weekly' ? Math.max(0,OT_LIMITS.day_total_hours-regularHours)
      : regime==='daily' ? Math.min(normalHours,OT_LIMITS.daily_normal_hours)*OT_LIMITS.daily_ratio : Infinity;
    dayCaps.set(d,cap);
    const rs=otDayLimitReasons({regime,partTime,restDay,normalHours,regularHours,otHours:dayOT});
    dayReasons.set(d,rs);for(const x of rs)warnings.push(`Ngày ${d}: ${x}; vẫn phải trả đủ, cần rà soát`);
  }
  const monthAcc=new Map(),yearAcc=new Map();const bump=(m,k,v)=>{const n=(m.get(k)??0)+v;m.set(k,n);return n;};
  if(Array.isArray(otHistory)){const seenH=new Set();
    for(const h of otHistory){if(h.status!=null&&h.status!=='approved')continue;if(h.employee_id!=null&&e.id!=null&&h.employee_id!==e.id)continue;
      if(!h.work_date||(period.start&&h.work_date>=period.start))continue;const k=h.id!=null?`id:${h.id}`:null;if(k){if(seenH.has(k))continue;seenH.add(k);}
      const hrs=positive(h.minutes)/60;bump(monthAcc,h.work_date.slice(0,7),hrs);bump(yearAcc,h.work_date.slice(0,4),hrs);}}
  else if(positive(otYearToDateHours))yearAcc.set(String(period.start?String(period.start).slice(0,4):period.year),positive(otYearToDateHours));
  const overMonth=new Map(),overYear=new Map();
  let otExempt=0,otPending=0;const otLines=[];
  for(const r of otRows.slice().sort((x,y)=>String(x.o.work_date).localeCompare(String(y.o.work_date)))){
    const reasons=[...(dayReasons.get(r.o.work_date)??[])];const d=String(r.o.work_date);const mk=d.slice(0,7),yk=d.slice(0,4);
    const previousDay=dayAcc.get(d)??0,previousMonth=monthAcc.get(mk)??0,previousYear=yearAcc.get(yk)??0;
    const m=bump(monthAcc,mk,r.hours),y=bump(yearAcc,yk,r.hours);
    bump(dayAcc,d,r.hours);
    const eligibleHours=Math.max(0,Math.min(r.hours,(dayCaps.get(d)??Infinity)-previousDay,monthLimit-previousMonth,yearLimit-previousYear));
    if(m>monthLimit){reasons.push(`Lũy kế làm thêm tháng ${mk.slice(5)}/${yk} là ${h2(m)} giờ, vượt ${monthLimit} giờ`);overMonth.set(mk,m);}
    if(y>yearLimit){reasons.push(`Lũy kế làm thêm năm ${yk} là ${h2(y)} giờ, vượt ${yearLimit} giờ`);overYear.set(yk,y);}
    const reviewReasons=reasons.filter(reason=>reason.startsWith('Chưa xác nhận')||reason.includes('giờ làm bình thường')&&!reason.includes('50%'));
    if((dayTypesOn.get(d)?.size??0)>1)reviewReasons.push('Có nhiều loại ngày trong cùng ngày công, cần đối soát giờ làm thêm');
    if(!r.o.approved_by&&!str0(r.o.approval_ref)&&r.o.tax_exemption_verified!==true)reviewReasons.push('Thiếu căn cứ phê duyệt làm thêm (người duyệt/số văn bản)');
    // Khi chia dòng hỗn hợp, chỉ tính phần chắc chắn đủ điều kiện theo đơn giá thấp hơn.
    // Phần chênh có thể đủ điều kiện được tách riêng, không cho xác minh vượt giới hạn.
    const dayHours=r.hours-r.nightHours;
    const dayEligible=Math.min(eligibleHours,dayHours);
    const floorAmount=dayEligible*r.dayRate+(eligibleHours-dayEligible)*r.nightRate;
    const nightEligible=Math.min(eligibleHours,r.nightHours);
    const ceilingAmount=nightEligible*r.nightRate+(eligibleHours-nightEligible)*r.dayRate;
    const mixedGap=money(Math.max(0,ceilingAmount-floorAmount));
    if(mixedGap)reviewReasons.push('Dòng có OT ngày và đêm cắt qua giới hạn; cần tách log theo giờ thực tế');
    reasons.push(...reviewReasons.filter(reason=>!reasons.includes(reason)));
    const statutoryAmount=money(Math.min(r.pay,floorAmount));const review=r.o.tax_exemption_review??null;
    const covered=!!review&&Array.isArray(review.reasons)&&reviewReasons.every(x=>review.reasons.includes(x));
    let status;
    if(taxPolicy.ot_exemption_2026!==true)status='not_applicable';
    else if(r.o.tax_exemption_verified===false||review?.decision==='taxable'||eligibleHours===0)status='taxable';
    else if(!reviewReasons.length)status='exempt';
    else status=covered&&review?.decision==='exempt'&&!mixedGap?'exempt':'pending_review';
    if(status==='exempt')otExempt+=statutoryAmount;else if(status==='pending_review')otPending+=statutoryAmount+mixedGap;
    otLines.push({overtime_id:r.o.id??null,work_date:r.o.work_date,day_type:r.dayType,hours:h2(r.hours),night_hours:h2(r.nightHours),
      pay:money(r.pay),statutory_amount:statutoryAmount,above_statutory:money(r.pay-r.statutory),eligible_hours:h2(eligibleHours),excess_hours:h2(r.hours-eligibleHours),split_review_amount:mixedGap,reasons,status,review:review&&!covered?{...review,stale:true}:review});
  }
  for(const [k,v] of overMonth)warnings.push(`Tổng giờ làm thêm tháng ${k.slice(5)}/${k.slice(0,4)} là ${h2(v)} giờ, vượt giới hạn ${monthLimit} giờ/tháng; vẫn phải trả đủ, cần rà soát`);
  for(const [k,v] of overYear)warnings.push(`Tổng giờ làm thêm lũy kế năm ${k} là ${h2(v)} giờ, vượt giới hạn ${yearLimit} giờ; vẫn phải trả đủ, cần rà soát`);
  if(otPending>0)warnings.push(`Có ${otLines.filter(l=>l.status==='pending_review').length} dòng OT chờ rà soát miễn thuế (${Math.round(otPending)} đ tạm tính chịu thuế); Kế toán phải quyết định trước khi trình duyệt`);
  const ot_pay=money(ot_pay_raw);
  // dòng làm đêm thông thường cũng xét miễn thuế từng dòng. Dòng thiếu giờ vào/ra thực tế hoặc công đêm điều chỉnh thủ công
  // phải được Kế toán xác nhận (kết quả + căn cứ) trước khi trình duyệt; tiền đêm vẫn trả đủ.
  let nightPayRaw=0,nightPendingAllowance=0,nightPendingRegular=0;const nightLines=[];
  for(const a of attendance){
    if(!positive(a.work_day)||a.status==='leave')continue;
    let night=positive(a.night_minutes);
    if(a.night_minutes==null&&a.check_in&&a.check_out){try{const start=minutes(a.check_in);let end=minutes(a.check_out);if(end<start)end+=1440;night=Math.min(480,nightMinutes(start,end));}catch{night=0;}}
    else if(a.night_minutes==null&&['CA3','C3'].includes(a.shift))night=positive(a.work_day)*480;
    const hourlyRate=checkedRates(a.work_date).hourly;
    const allowance=hourlyRate*Math.min(480,night)/60*Math.max(30,positive(config.night_allowance_rate??30))/100;nightPayRaw+=allowance;
    if(!(night>0))continue;
    const hours=Math.min(480,night,positive(a.regular_minutes??(positive(a.worked_hours??a.work_day*8)*60)))/60;
    const exAllowance=hourlyRate*hours*.3,exRegular=taxPolicy.full_night_exemption===true&&e.tax_residency!=='nonresident'?hourlyRate*hours:0;
    const reasons=[];
    if(!a.check_in||!a.check_out)reasons.push('Thiếu giờ vào/ra thực tế để xác định giờ làm đêm');
    if(a.explained===true||['manual','period-adjustment','import'].includes(a.source))reasons.push('Công đêm được nhập/điều chỉnh thủ công');
    const review=a.tax_exemption_review??null;const covered=!!review&&Array.isArray(review.reasons)&&reasons.every(x=>review.reasons.includes(x));
    let status;
    if(taxPolicy.ot_exemption_2026!==true)status='not_applicable';
    else if(a.tax_exemption_verified===false||review?.decision==='taxable')status='taxable';
    else if(!reasons.length)status='exempt';
    else status=covered&&review?.decision==='exempt'?'exempt':'pending_review';
    if(status==='exempt'){exemptNight+=exAllowance;exemptRegularNight+=exRegular;}
    else if(status==='pending_review'){nightPendingAllowance+=exAllowance;nightPendingRegular+=exRegular;}
    if(taxPolicy.ot_exemption_2026===true)nightLines.push({attendance_id:a.id??null,work_date:a.work_date,night_hours:h2(hours),allowance_pay:money(allowance),
      exempt_amount:money(exAllowance+exRegular),reasons,status,review:review&&!covered?{...review,stale:true}:review});
  }
  const nightPay=money(nightPayRaw);
  const nightPending=money(Math.min(nightPay,money(nightPendingAllowance))+nightPendingRegular);
  if(nightPending>0)warnings.push(`Có ${nightLines.filter(l=>l.status==='pending_review').length} dòng làm đêm chờ rà soát miễn thuế (${Math.round(nightPending)} đ tạm tính chịu thuế); Kế toán phải xác nhận trước khi trình duyệt`);
  // Contract allowances (monthly amounts) are prorated by paid days over the calendar standard.
  const paidShare=Math.min(1,monthlyShareRaw);
  let contractAllowance=0,insurableAllowance=0,mealAllowance=0;
  for(const al of Array.isArray(contract?.allowances)?contract.allowances:[]){
    const amount=positive(al.amount);if(!amount)continue;
    const prorated=payUnit==='month'?amount*paidShare:amount;contractAllowance+=prorated;if(al.insurable===true)insurableAllowance+=amount;
    if(isMealAllowance(al))mealAllowance+=prorated;
  }
  const periodAdjustments=adjustments.filter(a=>a.employee_id===e.id&&(a.year==null||Number(a.year)===period.year)&&(a.month==null||Number(a.month)===period.month));
  let bonus=0,extraAllowance=0,backPay=0,fines=0;
  for(const a of periodAdjustments){
    const kind=String(a.kind||a.type||'').toLowerCase(), amount=positive(a.amount);
    if(INCOME_KINDS[kind]==='bonus')bonus+=amount;
    else if(INCOME_KINDS[kind]==='allowance')extraAllowance+=amount;
    else if(INCOME_KINDS[kind]==='back_pay')backPay+=amount;
    // Only verified compensation for material damage (Art. 129) may be deducted; never a disciplinary fine.
    else if(kind==='deduction'&&a.legal_basis_verified===true&&a.reason_type==='material_damage')fines+=amount;
  }
  bonus=money(bonus+backPay);
  const allowance=money(nightPay+extraAllowance+contractAllowance);
  const gross=money(work_pay+ot_pay+allowance+bonus);
  const income={regular_work:money(regularPay),paid_leave_holiday:money(leavePay),overtime:ot_pay,night_work:nightPay,
    contract_allowance:money(contractAllowance),other_allowance:money(extraAllowance),bonus:money(bonus-backPay),back_pay:money(backPay)};
  const incomeDiff=gross-Object.values(income).reduce((a,b)=>a+b,0);if(incomeDiff)income.rounding=incomeDiff;
  const nonresident=e.tax_residency==='nonresident';
  const legacyUnpaid=positive(e.unpaid_workdays_by_month?.[`${period.year}-${String(period.month).padStart(2,'0')}`]);
  const legacyDue=!insuranceMonth&&legacyUnpaid>=14?false:true;
  const due=k=>insuranceMonth?.types?insuranceMonth.types[k]?.due!==false:insuranceMonth?insuranceMonth.insured!==false&&(k!=='bhtn'||e.nationality!=='foreign'):legacyDue&&(k!=='bhtn'||e.nationality!=='foreign');
  const partTime=(contract?.work_type??e.work_type)==='part_time';
  // Hourly/daily contracts without a recorded monthly insurance salary: monthly equivalent = rate × scheduled hours/days
  // of the standard month (flagged so HR records the agreed figure on the contract).
  const unitPaid=contract?.pay_unit==='hour'||contract?.pay_unit==='day';
  const unitHours=positive(contract?.daily_schedule_hours??contract?.normal_hours??8);
  const derivedMonthly=unitPaid&&contract?.insurance_salary==null?money(positive(contract?.salary)*(contract.pay_unit==='hour'?unitHours:1)*positive(standardDays)):null;
  if(derivedMonthly!=null)warnings.push(`Hợp đồng trả theo ${contract.pay_unit==='hour'?'giờ':'ngày'} chưa ghi tiền lương tháng đóng bảo hiểm: tạm tính ${derivedMonthly.toLocaleString('vi-VN')} đ (đơn giá × công chuẩn); HR cần cập nhật trên hợp đồng`);
  const monthlyBase=positive(contract?.insurance_salary ?? derivedMonthly ?? (contract?.salary??e.insurance_salary??base))+insurableAllowance;
  const reference=positive(insurancePolicy.reference_salary);
  // Người nước ngoài: BHXH bắt buộc khi có giấy phép/HĐLĐ từ đủ 12 tháng, trừ di chuyển nội bộ doanh nghiệp và người đủ
  // tuổi nghỉ hưu (khoản 2 Điều 2 Luật BHXH 2024). Người Việt Nam: HĐLĐ từ đủ 1 tháng.
  const foreign=e.nationality==='foreign';
  const foreignExempt=foreign&&(e.intra_company_transferee===true||e.retirement_age_reached===true);
  const insuredByContract=contract?hasContractMonths(contract,1):!employeeContracts.length;
  // Điểm c khoản 1 Điều 12 Luật BHYT (sửa đổi 2024): người nước ngoài theo HĐLĐ xác định thời hạn từ đủ 12 tháng.
  const bhytByContract=!foreign||(contract?.kind==='fixed_term'&&hasContractMonths(contract,12)&&!foreignExempt);
  const bhxhByContract=!foreign||(contract?hasContractMonths(contract,12)&&!foreignExempt:!employeeContracts.length&&!foreignExempt);
  if(foreign&&contract&&insuredByContract&&!bhxhByContract)warnings.push(foreignExempt?'Người nước ngoài thuộc trường hợp không đóng BHXH bắt buộc (di chuyển nội bộ/đủ tuổi nghỉ hưu)':'Người nước ngoài có HĐLĐ dưới 12 tháng: chưa thuộc diện BHXH bắt buộc');
  const eligibleByLaw=!settlementOnly&&insuredByContract&&(!partTime||monthlyBase>=reference)&&e.insurance_excluded!==true;
  const candidateBase=eligibleByLaw?Math.max(reference,monthlyBase):0;
  const capOf=b=>Math.min(b,positive(insurancePolicy.salary_cap??b));
  const region=(contract?.minimum_wage_region??e.minimum_wage_region);
  const unemploymentCap=insurancePolicy.regional_bhtn_caps?.[region]??insurancePolicy.salary_cap_bhtn;
  const unemploymentOf=b=>Math.min(b,positive(unemploymentCap??b));
  const contribution=(basis,percent)=>money(basis*positive(percent)/100);
  // separate base, rate, status and amount per insurance type; company TNLĐ-BNN follows BHXH.
  const rate={bhxh:[insurancePolicy.emp_bhxh??8,insurancePolicy.co_bhxh],bhyt:[insurancePolicy.emp_bhyt??1.5,insurancePolicy.co_bhyt],bhtn:[insurancePolicy.emp_bhtn??1,insurancePolicy.co_bhtn]};
  const baseOf=k=>k==='bhtn'?unemploymentOf(candidateBase):capOf(candidateBase);
  const byType={},candidateByType={};
  for(const k of ['bhxh','bhyt','bhtn']){
    const b=baseOf(k),emp=contribution(b,rate[k][0]),co=contribution(b,rate[k][1])+(k==='bhxh'?contribution(b,insurancePolicy.co_tnld):0);
    candidateByType[k]={base:b,employee:emp,company:co};
    const contractEligible=k==='bhxh'?bhxhByContract:k==='bhyt'?bhytByContract:true;
    const isDue=eligibleByLaw&&due(k)&&contractEligible;
    byType[k]={due:isDue,base:isDue?b:0,employee_rate:positive(rate[k][0]),company_rate:positive(rate[k][1])+(k==='bhxh'?positive(insurancePolicy.co_tnld):0),
      employee:isDue?emp:0,company:isDue?co:0,reason:!eligibleByLaw?(settlementOnly?'settlement_only':'not_eligible_by_contract'):!contractEligible?'foreign_not_eligible':insuranceMonth?.types?.[k]?.reason??(isDue?'compulsory':'not_due'),payer:insuranceMonth?.types?.[k]?.payer};
  }
  const insuranceBase=byType.bhxh.base||byType.bhyt.base;
  const bhxh=byType.bhxh.employee,bhyt=byType.bhyt.employee,bhtn=byType.bhtn.employee;
  const company={bhxh:byType.bhxh.due?contribution(byType.bhxh.base,insurancePolicy.co_bhxh):0,bhyt:byType.bhyt.company,bhtn:byType.bhtn.company,
    // TNLĐ-BNN: mỗi người sử dụng lao động đóng theo hợp đồng của mình, kể cả khi BHXH đóng ở hợp đồng đầu tiên nơi khác
    tnld:byType.bhxh.due?contribution(byType.bhxh.base,insurancePolicy.co_tnld):eligibleByLaw&&bhxhByContract&&insuranceMonth?.types?.bhxh?.reason==='paid_at_other_employer'?contribution(capOf(candidateBase),insurancePolicy.co_tnld):0};
  company.total=company.bhxh+company.bhyt+company.bhtn+company.tnld;
  const candidate={base:candidateBase,by_type:candidateByType,employee_total:Object.values(candidateByType).reduce((a,x)=>a+x.employee,0),company_total:Object.values(candidateByType).reduce((a,x)=>a+x.company,0)};
  // zero or more reconciliations of earlier provisional months (each month once).
  const recs=[].concat(insuranceReconciliation??[]).filter(Boolean);
  const insAdj=money(recs.reduce((a,r)=>a+Number(r.employee_delta||0),0));
  const coAdj=money(recs.reduce((a,r)=>a+Number(r.company_delta||0),0));
  if(coAdj)company.reconciliation=coAdj;
  for(const r of recs)if(r.warning)warnings.push(r.warning);
  if(insuranceMonth&&!insuranceMonth.complete&&!settlementOnly)warnings.push(`Tháng bảo hiểm ${insuranceMonth.month} chưa đủ dữ liệu đến cuối tháng; sẽ đối soát ở kỳ sau`);
  if(taxPolicy.is_verified!==true||insurancePolicy.is_verified!==true)warnings.push('Chính sách thuế/bảo hiểm áp dụng chưa được xác minh pháp lý; chỉ là ước tính');
  const otExemptFinal=Math.min(ot_pay,money(otExempt));
  const nightExempt=taxPolicy.ot_exemption_2026===true?Math.min(nightPay,money(exemptNight))+Math.min(work_pay,money(exemptRegularNight)):0;
  // Tiền ăn giữa ca/ăn trưa trả bằng tiền: phần trong mức trần không tính vào thu nhập chịu thuế (từ 01/07/2026: 1,2 triệu/tháng).
  const mealCap=positive(taxPolicy.meal_exempt_cap??(String(taxPolicy.effective_from??'')>='2026-07-01'?1200000:0));
  const mealExempt=money(Math.min(mealAllowance,mealCap));
  const exempt=otExemptFinal+nightExempt+mealExempt;
  const tax_exemption={
    ot:{pay:ot_pay,exempt:otExemptFinal,pending_review:money(otPending),taxable:money(ot_pay-otExemptFinal-otPending),lines:otLines},
    night:{allowance_pay:nightPay,exempt:nightExempt,taxable:money(Math.max(0,nightPay-Math.min(nightPay,money(exemptNight)))),pending_review:nightPending,lines:nightLines},
    meal:{pay:money(mealAllowance),cap:mealCap,exempt:mealExempt,taxable:money(mealAllowance-mealExempt)},
    note:'Tiền OT/làm đêm phải trả luôn được tính đủ. Phần miễn thuế chỉ trong mức luật định; phần chờ rà soát tạm tính chịu thuế cho đến khi Kế toán quyết định.'};
  const taxable=positive(gross-exempt-bhxh-bhyt-bhtn-insAdj-positive(taxPolicy.personal_deduction??0)-positive(e.dependents)*positive(taxPolicy.dependent_deduction??0));
  const paymentDate=period.payment_date??period.end;
  const paymentContract=(!e.resigned_on||paymentDate<=e.resigned_on)?activeOn(paymentDate):null;
  const flat=!nonresident&&(!paymentContract||!hasContractMonths(paymentContract,3))&&taxPolicy.flat_rate!=null;
  // Khấu trừ 10% (HĐLĐ < 3 tháng/không HĐLĐ): ngưỡng theo lần trả (2 triệu trước 01/07/2026, 5 triệu từ 01/07/2026 — chính sách
  // chọn theo NGÀY THỰC TRẢ). Dưới ngưỡng vẫn khấu trừ nếu cá nhân yêu cầu; có cam kết hợp lệ (mẫu cam kết) thì tạm chưa khấu trừ.
  const flatDue=(gross-exempt>=Number(taxPolicy.flat_threshold??2000000)||e.request_flat_withholding===true)&&e.flat_withholding_commitment!==true;
  const flatTax=flatDue?contribution(gross-exempt,taxPolicy.flat_rate):0;
  const tax=nonresident?contribution(gross-exempt,taxPolicy.nonresident_rate??20):flat?flatTax:progressiveTax(taxable,taxPolicy.brackets);
  const deductionLimit=Math.floor(Math.max(0,gross-bhxh-bhyt-bhtn-tax)*.3);
  const total_deduction=money(bhxh+bhyt+bhtn+tax+fines+insAdj+demoLate.penalty);
  const net=gross-total_deduction;
  const errors=[];
  if(missingContractDates.size)errors.push('Thiếu hợp đồng hiệu lực vào ngày: '+[...missingContractDates].join(', '));
  if(fines>deductionLimit)errors.push('Khấu trừ bồi thường vượt 30% tiền lương sau bảo hiểm và thuế');
  if(net<0)errors.push('Lương thực nhận âm');
  if(!Number.isFinite(net)||!Number.isFinite(gross))errors.push('Giá trị lương không hợp lệ');
  return {employee_id:e.id,code:e.code,name:e.full_name,department:e.department,
    work_days,ot_hours:Math.round(ot_hours*100)/100,work_pay,ot_pay,allowance,bonus,gross,bhxh,bhyt,bhtn,tax,
    other_deduction:money(fines+insAdj+demoLate.penalty),total_deduction,net,errors,
    snapshot:{standard_days:standardDays,standard_days_source:standard_source,base_salary:base,insurance_salary:insuranceBase,contract_id:contract?.id??null,
      pay_unit:payUnit,daily_rate:money(daily),hourly_rate:money(hourly),late_penalty_demo:demoLate.penalty,company_insurance:company,contract_kind:contract?.kind??null,contract_under_month:!!contract&&(contract.kind==='short_term'||(contract.kind==='fixed_term'&&!hasContractMonths(contract,1))),contract_no:contract?.contract_no??null,work_type:contract?.work_type??e.work_type,insured:insuranceBase>0,taxable_income:money(flat||nonresident?gross-exempt:taxable),tax_mode:nonresident?'nonresident':flat?'flat':'progressive',ot_tax_exempt:exempt,tax_exemption,
      income,deductions:{bhxh,bhyt,bhtn,tax,compensation:money(fines),insurance_reconciliation:insAdj},
      insurance_month:insuranceMonth?{...insuranceMonth,candidate}:{month:`${period.year}-${String(period.month).padStart(2,'0')}`,insured:legacyDue,complete:null,non_working_days:legacyUnpaid,candidate},
      insurance_types:byType,standard_days_by_contract:standardDaysByContract??null,row_kind:settlementOnly?'settlement_only':'regular',
      insurance_reconciliation:recs.length?recs:null,warnings,
      policy_versions:{config:config.version??null,tax:taxPolicy.version??null,insurance:insurancePolicy.version??null},
      policy_ids:{config:config.id??null,tax:taxPolicy.id??null,insurance:insurancePolicy.id??null},
      policy_verified:{tax:taxPolicy.is_verified===true,insurance:insurancePolicy.is_verified===true},
      demo_estimate:true,calculation_note:'Dữ liệu mô phỏng; kiểm chứng chính sách pháp lý trước chi trả.'}};
}
