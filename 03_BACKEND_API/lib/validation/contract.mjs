// Contract input checks shared by HTTP handlers. Legacy kinds remain readable.
const fail=(status,detail)=>{throw Object.assign(new Error(detail),{status});};
import { isCalendarDate } from './date.mjs';
export { isCalendarDate } from './date.mjs';
export function addCalendarMonths(s, months) {
  const d=new Date(s+'T00:00:00Z'),day=d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()+months);
  const last=new Date(d); last.setUTCMonth(last.getUTCMonth()+1,0);
  d.setUTCDate(Math.min(day,last.getUTCDate()));
  return d.toISOString().slice(0,10);
}
export function contractLastDate(contract) {
  return [contract.end_date, contract.terminated_on].filter(Boolean).sort()[0];
}

export function hasContractMonths(contract, months) {
  if (!contract || contract.kind === 'probation') return false;
  if (!contract.end_date) return true;
  const next = new Date(Date.parse(contract.end_date) + 86400000).toISOString().slice(0, 10);
  return next >= addCalendarMonths(contract.start_date, months);
}

export function validateContract(body) {
  if (!['indefinite','fixed_term','probation','short_term'].includes(body.kind)) fail(422,'Loại hợp đồng không hợp lệ');
  if (!isCalendarDate(body.start_date)) fail(422,'Ngày bắt đầu không hợp lệ');
  const end=body.end_date || null;
  if (end && !isCalendarDate(end)) fail(422,'Ngày kết thúc không hợp lệ');
  if (body.kind==='indefinite' && end) fail(422,'Hợp đồng không xác định thời hạn không có ngày kết thúc');
  if (body.kind!=='indefinite' && !end) fail(422,'Cần ngày kết thúc');
  if (end && end<body.start_date) fail(422,'Ngày kết thúc không được trước ngày bắt đầu');
  if (body.kind==='fixed_term' && end>addCalendarMonths(body.start_date,36)) fail(422,'Hợp đồng xác định thời hạn tối đa 36 tháng');
  if (body.kind==='short_term' && end>=addCalendarMonths(body.start_date,1)) fail(422,'Hợp đồng ngắn hạn cũ chỉ áp dụng dưới 1 tháng');
  if (!Number.isFinite(Number(body.salary)) || Number(body.salary)<=0) fail(422,'Mức lương không hợp lệ');
  if (!['month','day','hour'].includes(body.pay_unit??'month')) fail(422,'Đơn vị trả lương không hợp lệ');
  if (body.kind==='probation') {
    const max={manager:180,degree:60,vocational:30,other:6}[body.probation_grade];
    const days=(Date.parse(end)-Date.parse(body.start_date))/86400000+1;
    if (!max) fail(422,'Cần chọn nhóm công việc thử việc');
    // The 6-working-day category requires an actual work calendar; do not treat calendar days as work days.
    if (body.probation_grade!=='other' && days>max) fail(422,'Thời gian thử việc vượt giới hạn');
    if (body.probation_grade==='other' && days>6) fail(422,'Cần xác minh lịch làm việc cho thử việc trên 6 ngày lịch');
    if (!Number.isFinite(Number(body.official_salary)) || Number(body.official_salary)<=0 || Number(body.salary)<0.85*Number(body.official_salary)) fail(422,'Lương thử việc phải đạt ít nhất 85% lương công việc');
  }
  if (!['full_time','part_time',undefined,null].includes(body.work_type)) fail(422,'Hình thức làm việc không hợp lệ');
  if (body.allowances!=null) {
    if (!Array.isArray(body.allowances) || body.allowances.length>20) fail(422,'Danh sách phụ cấp không hợp lệ');
    for (const a of body.allowances) if (!a || typeof a.name!=='string' || !a.name.trim() || !Number.isFinite(Number(a.amount)) || Number(a.amount)<0 || (a.insurable!=null && typeof a.insurable!=='boolean')) fail(422,'Phụ cấp cần tên, số tiền >= 0 và cờ insurable true/false');
  }
  if (body.standard_days!=null && (!Number.isFinite(Number(body.standard_days)) || Number(body.standard_days)<=0 || Number(body.standard_days)>31)) fail(422,'Công chuẩn thỏa thuận không hợp lệ');
  if (body.work_days!=null && (!Array.isArray(body.work_days) || !body.work_days.length || body.work_days.some(d=>!Number.isInteger(d)||d<0||d>6))) fail(422,'Lịch làm việc trong tuần không hợp lệ (0=CN ... 6=T7)');
}
// Labour Code 2019 Art. 20(2): after a fixed-term contract expires, at most ONE further fixed-term contract may be
// signed; a third consecutive contract must be indefinite (statutory exceptions are not automated - HR override).
export function consecutiveFixedTerms(contracts, employeeId) {
  const list = contracts.filter(c => c.employee_id === employeeId && ['fixed_term','short_term'].includes(c.kind)).sort((a,b)=>a.start_date.localeCompare(b.start_date));
  return list.length;
}

const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const plusDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
/**
 * Contract alerts for HR (pure):
 *  - expiring: a fixed-term/probation contract ends within `days` (default 30). For a fixed-term contract the employer
 *    must notify the employee in writing at least 15 days before it ends (khoản 1 Điều 45 BLLĐ 2019).
 *  - expired_working: the contract has ended, the employee is still active and no next contract exists. Within 30 days
 *    the parties must sign a new contract; after 30 days a fixed-term contract becomes an indefinite-term contract
 *    (khoản 2 Điều 20 BLLĐ 2019). A probation contract that ended without an employment contract also needs action
 *    (Điều 27 BLLĐ 2019).
 */
export function contractAlerts({ contracts, employees, today, days = 30 }) {
  const out = [];
  for (const c of contracts) {
    if (c.status === 'terminated' || c.terminated_on || !c.end_date) continue;
    const e = employees.find(x => String(x.id) === String(c.employee_id));
    if (!e || e.status !== 'active' || (e.resigned_on && e.resigned_on <= c.end_date)) continue;
    const successor = contracts.some(x => x !== c && String(x.employee_id) === String(c.employee_id) && x.status !== 'terminated' && x.start_date > c.start_date && x.start_date <= plusDays(c.end_date, 1));
    if (successor) continue;
    const base = { contract_id: c.id, contract_no: c.contract_no ?? null, employee_id: e.id, code: e.code, name: e.full_name, department: e.department, kind: c.kind, end_date: c.end_date };
    if (c.end_date >= today && c.end_date <= plusDays(today, days)) {
      const notice = c.kind === 'probation' ? null : plusDays(c.end_date, -15);
      out.push({ ...base, category: 'expiring', days_left: dayDiff(today, c.end_date), notice_deadline: notice, notice_overdue: !!notice && notice < today,
        action: c.kind === 'probation' ? 'Đánh giá kết quả thử việc và thông báo cho người lao động khi kết thúc thử việc (Điều 27 BLLĐ)'
          : `Gia hạn/ký hợp đồng mới hoặc gửi thông báo chấm dứt bằng văn bản trước ngày ${notice} (ít nhất 15 ngày, khoản 1 Điều 45 BLLĐ)` });
    } else if (c.end_date < today) {
      const since = dayDiff(c.end_date, today);
      const converted = c.kind !== 'probation' && since > 30;
      out.push({ ...base, category: 'expired_working', days_since: since, deadline: plusDays(c.end_date, 30), converted_to_indefinite: converted,
        action: c.kind === 'probation' ? 'Thử việc đã kết thúc mà chưa có hợp đồng lao động: ký hợp đồng lao động hoặc chấm dứt (Điều 27 BLLĐ)'
          : converted ? 'Đã quá 30 ngày kể từ khi hết hạn mà chưa ký hợp đồng mới: nếu người lao động vẫn làm việc thì hợp đồng đã trở thành không xác định thời hạn (điểm b khoản 2 Điều 20 BLLĐ); cần lập hợp đồng ghi nhận hoặc xử lý chấm dứt'
          : `Hợp đồng đã hết hạn nhưng hồ sơ vẫn đang làm việc: nếu người lao động tiếp tục làm việc phải ký hợp đồng mới trước ngày ${plusDays(c.end_date, 30)} (điểm a khoản 2 Điều 20 BLLĐ); nếu không thì làm thủ tục chấm dứt` });
    }
  }
  return out.sort((a, b) => (a.category === b.category ? 0 : a.category === 'expired_working' ? -1 : 1) || String(a.end_date).localeCompare(String(b.end_date)));
}

/**
 * Minimum notice for a unilateral termination (Điều 35 – người lao động, Điều 36 – người sử dụng lao động, BLLĐ 2019):
 * indefinite 45 days, fixed term 12–36 months 30 days, fixed term under 12 months 3 working days (counted as 3 days here),
 * probation: no notice (Điều 27 khoản 2). Mutual agreement / contract expiry need no notice under these articles.
 */
export function requiredNotice(contract) {
  if (!contract || contract.kind === 'probation') return { days: 0, unit: 'calendar' };
  if (!contract.end_date) return { days: 45, unit: 'calendar' };
  return hasContractMonths(contract, 12) ? { days: 30, unit: 'calendar' } : { days: 3, unit: 'working' };
}
/** Days of notice actually given between the notice date (exclusive) and the effective date (inclusive). */
export function noticeGiven(noticeDate, effectiveDate, unit) {
  if (!noticeDate || noticeDate >= effectiveDate) return 0;
  if (unit === 'calendar') return dayDiff(noticeDate, effectiveDate);
  let n = 0; // working days Monday–Friday (strict reading)
  for (let d = plusDays(noticeDate, 1); d <= effectiveDate; d = plusDays(d, 1)) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w >= 1 && w <= 5) n++; }
  return n;
}
