// Targeted mutation testing. Each mutant is applied to a DISPOSABLE copy of the project; the
// relevant offline suites run against it. A mutant is "killed" when at least one suite fails.
// No database, network or production files are touched. Report: qa-results/mutation.json
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
const root = process.cwd(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hrp-mut-')); const results = [];
const SUITES = {
  calc: [['--test', '05_KIEM_THU/11_quality.test.mjs', '05_KIEM_THU/13_tinh_luong_ky_cong.test.mjs', '05_KIEM_THU/10_sua_du_lieu_lich_su.test.mjs']],
  legacy: [['05_KIEM_THU/02_tinh_luong.test.mjs'], ['05_KIEM_THU/05_hoi_quy_tinh_luong.test.mjs'], ['05_KIEM_THU/08_hoi_quy_nghiep_vu.test.mjs']],
  security: [['--test', '05_KIEM_THU/14_bao_mat_rbac.test.mjs']],
  rbac: [['05_KIEM_THU/04_nghiep_vu_va_phan_quyen.test.mjs']],
  srs: [['05_KIEM_THU/06_nghiem_thu_srs_55_ca.test.mjs']],
  rules: [['--test', '05_KIEM_THU/16_bao_hiem_luong.test.mjs', '05_KIEM_THU/17_thue_tncn.test.mjs', '05_KIEM_THU/25_nhanh_doi_soat.test.mjs', '05_KIEM_THU/34_doi_chieu_phap_ly.test.mjs', '05_KIEM_THU/36_ot_mien_thue.test.mjs', '05_KIEM_THU/37_gioi_han_lam_them.test.mjs', '05_KIEM_THU/41_bao_hiem_hop_dong_dac_biet.test.mjs']],
  api: [['--test', '05_KIEM_THU/18_nghiep_vu_mo_rong.test.mjs', '05_KIEM_THU/21_api_mo_rong.test.mjs', '05_KIEM_THU/20_bao_mat_sau.test.mjs', '05_KIEM_THU/35_phan_quyen_ho_so.test.mjs', '05_KIEM_THU/38_doi_soat_tinh_lai.test.mjs', '05_KIEM_THU/39_bao_hiem_dn_chinh_sach.test.mjs', '05_KIEM_THU/40_duyet_don_hop_dong.test.mjs', '05_KIEM_THU/44_phep_nam_quyet_toan_thue_an_ca.test.mjs']]
};
// [area, file (relative to 03_BACKEND_API), from, to, suites]
const MUTANTS = [
  ['OT', 'lib/payroll.mjs', "dayType==='weekly_off'?2:1.5", "dayType==='weekly_off'?2:1", ['calc']],
  ['OT', 'lib/payroll.mjs', "o.status==='approved'", "o.status!=='rejected'", ['calc']],
  ['OT night', 'lib/payroll.mjs', "positive(config.night_allowance_rate??30)/100)+.2*actualDayReference", "positive(config.night_allowance_rate??30)/100)+.2", ['calc']],
  ['Thuế', 'lib/payroll.mjs', 'tax+=slice*positive(percent)/100', 'tax+=slice*positive(percent)/200', ['calc']],
  ['Thuế', 'lib/payroll.mjs', '-positive(taxPolicy.personal_deduction??0)', '-0', ['calc', 'legacy']],
  ['Thuế', 'lib/payroll.mjs', "const flatDue=(gross-exempt>=Number(taxPolicy.flat_threshold??2000000)", "const flatDue=(gross>=Number(taxPolicy.flat_threshold??2000000)", ['calc', 'legacy']],
  ['Bảo hiểm', 'lib/payroll.mjs', 'const capOf=b=>Math.min(b,positive(insurancePolicy.salary_cap??b));', 'const capOf=b=>b;', ['calc', 'legacy']],
  ['Bảo hiểm', 'lib/calculations/insurance-month.mjs', 'const over = nonWorking >= INSURANCE_THRESHOLD_DAYS;', 'const over = nonWorking > INSURANCE_THRESHOLD_DAYS;', ['calc', 'rules']],
  ['Bảo hiểm', 'lib/calculations/insurance-month.mjs', "if (!finalStatus.complete) return { month: finalStatus.month, final_complete: false, action: 'wait'", "if (false) return { month: finalStatus.month, final_complete: false, action: 'wait'", ['calc', 'rules']],
  ['Bảo hiểm', 'lib/calculations/insurance-month.mjs', "if ((employee.hired_on && d < employee.hired_on) || (employee.resigned_on && d > employee.resigned_on)) { add('not_employed'); continue; }", '', ['calc']],
  ['Công chuẩn', 'lib/calculations/work-calendar.mjs', "if (fixedWeek) return { days: roster.length, source: 'calendar_week' };", "if (fixedWeek) return { days: 26, source: 'calendar_week' };", ['calc']],
  ['Công chuẩn', 'lib/payroll.mjs', 'const monthlyScale=monthlyShareRaw>1+1e-9?1/monthlyShareRaw:1;', 'const monthlyScale=1;', ['calc']],
  ['Công chuẩn', 'lib/payroll.mjs', 'const standardDays=Number(standardInput??config.standard_days);', 'const standardDays=Number(standardInput??config.standard_days??26);', ['calc', 'legacy']],
  ['Hợp đồng', 'lib/routes/contracts.mjs', "if(kind==='fixed_term'&&consecutiveFixedTerms(records,c.employee_id)>=2", "if(kind==='fixed_term'&&consecutiveFixedTerms(records,c.employee_id)>=3", ['security']],
  ['Hợp đồng', 'lib/validation/contract.mjs', 'Number(body.salary)<0.85*Number(body.official_salary)', 'Number(body.salary)<0.5*Number(body.official_salary)', ['calc', 'srs', 'rbac']],
  ['Hợp đồng', 'lib/routes/contracts.mjs', "if(unit==='month'&&(body.work_type??workType)!=='part_time'&&Number(body.official_salary)<rates.month)", 'if(false)', ['security']],
  ['Quyền', 'lib/roles.mjs', '"payroll.adjust": [\n      "accountant"\n    ],', '"payroll.adjust": [\n      "accountant",\n      "hr"\n    ],', ['security']],
  ['Quyền', 'lib/routes/attendance.mjs', "     requireRole(user,periodMatch[2]==='confirm'?'attendance.confirm':'attendance.lock');\n", '', ['security']],
  // Former survivor: now detected by a test that widens the role matrix at runtime (defense in depth).
  ['Quyền (phòng thủ nhiều lớp)', 'lib/routes/attendance.mjs', "if(a.requested_by===user.id)fail(403,'Không tự duyệt yêu cầu của mình');", '', ['security']],
  ['Quyền', 'lib/routes/leave.mjs', "date:l.start_date});if(!right.ok)fail(403,right.reason);", "date:l.start_date});if(false)fail(403,right.reason);", ['security', 'api']],
  ['Dashboard', 'lib/routes/reports.mjs', 'contracts_expiring:contracts.filter(c=>ids.has(c.employee_id)&&', 'contracts_expiring:contracts.filter(c=>', ['security']],
  ['Dashboard', 'lib/routes/reports.mjs', "const finalRuns=periodRuns.filter(r=>['approved','published'].includes(r.status));", 'const finalRuns=periodRuns;', ['security']],
  ['Lịch sử (tháng 1)', 'lib/demo-history.mjs', 'const lastDay = addDays(asOf, -1);', 'const lastDay = asOf;', ['srs']],
  ['Lịch sử (phiếu tháng 10)', 'lib/calculations/history-repair.mjs', "if(run.status!=='published') return [];", 'if(false) return [];', ['calc']],
  ['Lịch sử', 'lib/calculations/history-repair.mjs', 'if(seen.has(k))return false;', 'if(false)return false;', ['calc']],
  ['Mở kỳ', 'lib/periods.mjs', 'if (Number(date.slice(8, 10)) >= 26)', 'if (Number(date.slice(8, 10)) > 26)', ['calc']],
  // ---- Bảo hiểm, thuế, nghiệp vụ mở rộng ----
  ['BH đủ dữ liệu', 'lib/calculations/insurance-month.mjs', 'const complete = lockedToEnd && missing.length === 0;', 'const complete = lockedToEnd;', ['rules']],
  ['BH thai sản', 'lib/calculations/insurance-month.mjs', "const benefitDays = (reasons.sick ?? 0) + (reasons.maternity ?? 0);", 'const benefitDays = (reasons.sick ?? 0);', ['rules']],
  ['BHTN người nước ngoài', 'lib/calculations/insurance-month.mjs', "employee.nationality === 'foreign' ?", 'false ?', ['rules']],
  ['BHYT nơi khác', 'lib/calculations/insurance-month.mjs', ': elsewhere.bhyt ?', ': false ?', ['rules']],
  ['Đối soát một lần', 'lib/calculations/insurance-month.mjs', ' && !reconciled.has(m)', '', ['rules']],
  ['Cộng nhiều bảng', 'lib/calculations/insurance-month.mjs', 'out.employee[k] += Number(i[k] || 0);', 'out.employee[k] = Number(i[k] || 0);', ['rules']],
  ['Nghỉ việc', 'lib/calculations/period-payroll.mjs', ' && !hasSettlement) return null;', ') return null;', ['rules']],
  ['Công chuẩn theo HĐ', 'lib/payroll.mjs', 'const stdOf=c=>{const v=Number(standardDaysByContract?.[c?.id]);', 'const stdOf=c=>{const v=NaN;', ['rules']],
  ['Lễ không có công', 'lib/calculations/period-payroll.mjs', 'if (extra.length) employeeAttendance = [...employeeAttendance, ...extra];', '', ['rules']],
  ['Thu nhập không công', 'lib/calculations/period-payroll.mjs', 'for (const a of adjustments) if', 'for (const a of []) if', ['rules']],
  ['Bảng nháp', 'lib/routes/payroll.mjs', "if(['pending_approval','approved'].includes(run.status))", 'if(false)', ['api']],
  ['Nghỉ giữa ca', 'lib/routes/shifts.mjs', 'return start-end<MIN_REST_MINUTES;', 'return false;', ['api']],
  ['Kỳ khóa không ghi đè', 'lib/routes/attendance.mjs', 'if(existingDays.has(k))fail(409,', 'if(false)fail(409,', ['api']],
  ['Cấu hình', 'lib/routes/policies.mjs', 'if(unknown.length)fail(422,', 'if(false)fail(422,', ['api']],
  ['Đối soát dữ liệu', 'lib/reconciliation.mjs', "add(month, e, 'attendance', 'missing_attendance', { date: d });", 'void 0;', ['rules', 'api']],
  ['Quyết toán ủy quyền', 'lib/calculations/pit-finalization.mjs', "if (declaration.authorize_company !== true) reasons.push('no_authorization');", '', ['rules']],
  ['Cư trú 183 ngày', 'lib/calculations/pit-finalization.mjs', 'days >= 183', 'days > 183', ['rules']],
  ['Biểu thuế năm', 'lib/calculations/pit-finalization.mjs', 'limit == null ? null : limit * 12', 'limit == null ? null : limit', ['rules']],
  // Đối chiếu pháp lý 03/12/2026
  ['Miễn thuế OT có căn cứ phê duyệt', 'lib/payroll.mjs', "if(status==='exempt')otExempt+=statutoryAmount;", "if(status==='exempt')otExempt+=0;", ['legacy', 'rules']],
  ['Ủy quyền 15 triệu', 'lib/calculations/pit-finalization.mjs', 'export const AUTHORIZATION_OTHER_INCOME_CAP = 15000000;', 'export const AUTHORIZATION_OTHER_INCOME_CAP = 10000000;', ['rules']],
  ['Không yêu cầu QT nơi khác', 'lib/calculations/pit-finalization.mjs', "reasons.push('requests_other_income_finalization');", '', ['rules']],
  ['BHXH tháng đầu ốm', 'lib/calculations/insurance-month.mjs', ": sickFirstMonth ? { due: true, reason: 'first_month_sick_still_due' }", ": false ? { due: true, reason: 'first_month_sick_still_due' }", ['rules']],
  ['Thỏa thuận đóng tiếp', 'lib/calculations/insurance-month.mjs', 'const agreed = over && employee.insurance_continue_agreement === true;', 'const agreed = false;', ['rules']],
  ['BHYT quỹ chỉ ngày ốm/thai sản', 'lib/calculations/insurance-month.mjs', 'benefitDays >= INSURANCE_THRESHOLD_DAYS ||', 'over ||', ['rules']],
  ['Yêu cầu khấu trừ 10%', 'lib/payroll.mjs', "||e.request_flat_withholding===true)", ")", ['rules']],
  ['Cam kết chưa khấu trừ', 'lib/payroll.mjs', "&&e.flat_withholding_commitment!==true;", ";", ['rules']],
  ['Kỳ đầu từ 01/07', 'lib/auth.mjs', 'if(start<PROJECT_START&&end>=PROJECT_START)start=PROJECT_START;', '', ['rules']],
  ['Ngày 24/11', 'lib/periods.mjs', "['11-24', 'Ngày Văn hóa Việt Nam', 'NQ 28/2026/QH16 khoản 1 Điều 2', 2026]", "['11-25', 'Ngày Văn hóa Việt Nam', 'NQ 28/2026/QH16 khoản 1 Điều 2', 2026]", ['rules']],
  ['Trường lương theo vai trò', 'lib/auth.mjs', "if(self||['director','hr','accountant'].includes(u.role))f.push(...EMPLOYEE_FIELDS.pay);", 'f.push(...EMPLOYEE_FIELDS.pay);', ['api']],
  ['Ngày sinh chỉ HR/bản thân', 'lib/auth.mjs', "if(self||u.role==='hr')f.push(...EMPLOYEE_FIELDS.personal);", 'f.push(...EMPLOYEE_FIELDS.personal);', ['api']],
  ['OT chờ rà soát', 'lib/payroll.mjs', "else status=covered&&review?.decision==='exempt'&&!mixedGap?'exempt':'pending_review';", "else status='exempt';", ['rules']],
  ['Chặn trình duyệt khi còn OT chờ rà', 'lib/routes/payroll.mjs', 'if(pendingOT)fail(409,', 'if(false)fail(409,', ['rules']],
  ['Theo tuần: tổng ≤ 12 giờ/ngày', 'lib/payroll.mjs', "else if(regime==='weekly'){if(total>OT_LIMITS.day_total_hours)", "else if(regime==='weekly'){if(total>99)", ['rules']],
  ['Theo ngày: OT ≤ 50%', 'lib/payroll.mjs', 'if(otHours>cap+1e-9)rs.push(', 'if(otHours>cap*2)rs.push(', ['rules']],
  ['Part-time trần tổng 12 giờ', 'lib/payroll.mjs', 'else if(partTime){', 'else if(false){', ['rules']],
  ['Ngày nghỉ/lễ ≤ 12 giờ OT', 'lib/payroll.mjs', 'if(restDay){if(otHours>OT_LIMITS.rest_day_ot_hours)', 'if(restDay){if(false)', ['rules']],
  ['Hồ sơ chưa rõ chế độ', 'lib/payroll.mjs', "else rs.push('Chưa xác nhận chế độ giờ làm", "else (()=>0)('Chưa xác nhận chế độ giờ làm", ['rules']],
  ['Quyền đặt chế độ giờ làm', 'lib/routes/employees.mjs', "if(empMatch[2]==='work-regime'){\n    requireRole(user,'employee.manage');", "if(empMatch[2]==='work-regime'){", ['rules']],
  ['Tháng dương lịch gồm giờ trước 26', 'lib/payroll.mjs', 'bump(monthAcc,h.work_date.slice(0,7),hrs);', '', ['rules']],
  ['Năm theo ngày bắt đầu kỳ', 'lib/calculations/period-payroll.mjs', 'const yearStart = `${String(period.start).slice(0, 4)}-01-01`;', 'const yearStart = `${period.year}-01-01`;', ['rules']],
  ['Cảnh báo ghi đè "đã xác minh"', 'lib/payroll.mjs', "else if(!reviewReasons.length)status='exempt';", "else if(!reviewReasons.length||r.o.tax_exemption_verified===true)status='exempt';", ['rules']],
  ['Cảnh báo mới sau quyết định', 'lib/payroll.mjs', 'const covered=!!review&&Array.isArray(review.reasons)&&reasons.every(x=>review.reasons.includes(x));', 'const covered=!!review;', ['rules']],
  ['Đêm thiếu giờ vào/ra chờ rà', 'lib/payroll.mjs', 'if(!a.check_in||!a.check_out)reasons.push(', 'if(false)reasons.push(', ['rules']],
  ['Không trình lại trực tiếp bảng bị từ chối', 'lib/routes/payroll.mjs', "if(run.status==='rejected')fail(409,'Bảng lương bị từ chối: Kế toán cần mở lại để đối soát trước khi trình lại');", '', ['rules']],
  ['Mở lại chỉ bảng chính', 'lib/routes/payroll.mjs', "if(!isRegular(run))fail(409,'Chỉ mở lại", "if(false)fail(409,'Chỉ mở lại", ['rules']],
  ['Kiểm tra lại dòng thiếu khi trình', 'lib/routes/payroll.mjs', 'if(drift.missing.size)fail(409,`Còn ${drift.missing.size} nhân viên', 'if(false)fail(409,`Còn ${drift.missing.size} nhân viên', ['rules']],
  ['Quyết định cũ không lưu cảnh báo', 'lib/payroll.mjs', 'const covered=!!review&&Array.isArray(review.reasons)&&reasons.every(x=>review.reasons.includes(x));', 'const covered=!!review&&(!Array.isArray(review.reasons)||reasons.every(x=>review.reasons.includes(x)));', ['rules']],
  ['Theo ngày tối đa 8 giờ bình thường', 'lib/payroll.mjs', 'Math.min(normalHours,OT_LIMITS.daily_normal_hours)*OT_LIMITS.daily_ratio', 'normalHours*OT_LIMITS.daily_ratio', ['rules']],
  ['Cảnh báo giờ bình thường > 8', 'lib/payroll.mjs', 'if(normalHours>OT_LIMITS.daily_normal_hours+1e-9)rs.push(', 'if(false)rs.push(', ['rules']],
  ['Chặn trình khi dòng lệch dữ liệu', 'lib/routes/payroll.mjs', 'if(drift.stale.length)fail(409,`Có ', 'if(false)fail(409,`Có ', ['api']],
  ['Chặn duyệt khi dữ liệu đổi sau trình', 'lib/routes/payroll.mjs', 'if(drift.stale.length||drift.missing.size)fail(409,`Dữ liệu đầu vào', 'if(false)fail(409,`Dữ liệu đầu vào', ['api']],
  ['So lệch phần miễn/chờ rà soát thuế', 'lib/routes/payroll.mjs', 'for(const [f,get] of Object.entries(DRIFT_SNAPSHOT))', 'for(const [f,get] of [])', ['api']],
  ['Mốc ngày Dashboard', 'lib/routes/reports.mjs', 'to:reportEnd}', 'to:period.end}', ['api']],
  ['Mốc ngày thống kê phòng ban', 'lib/routes/reports.mjs', "to:range&&range.end<cutoff?range.end:cutoff}", "to:range?.end}", ['api']],
  ['BH doanh nghiệp trong so lệch', 'lib/routes/payroll.mjs', 'company_tnld:i=>i.snapshot?.company_insurance?.tnld,company_insurance:i=>i.snapshot?.company_insurance?.total};', '};', ['api']],
  ['Phiên bản chính sách trong so lệch', 'lib/routes/payroll.mjs', "if(k in sp&&String(sp[k]??'')!==String(fp[k]??''))", 'if(false)', ['api']],
  ['Xác minh chính sách khi duyệt', 'lib/routes/payroll.mjs', 'if([...used].some(id=>!all_.some(p=>p.id===id&&p.is_verified===true)))fail(409,', 'if(false)fail(409,', ['api']],
  ['Phiên bản mới khi bảng còn nháp', 'lib/routes/policies.mjs', "const affected=runs.filter(r=>['approved','published'].includes(r.status)&&", "const affected=runs.filter(r=>r.status!=='rejected'&&", ['api']],
  ['Tra cứu giới hạn ngày theo chế độ', 'lib/routes/policies.mjs', 'day_rules:OT_LIMIT_RULES}', 'day_rules:[]}', ['api']],
  ['Phân công OT theo chế độ', 'lib/routes/production.mjs', "regime:['daily','weekly'].includes(e.ot_regime)?e.ot_regime:null", "regime:'daily'", ['api']],
  ['Không tự duyệt đơn', 'lib/approval.mjs', "if (same(approver.employee_id, employee.id)) return", "if (false) return", ['api']],
  ['HR/Admin không duyệt', 'lib/approval.mjs', "if (['hr', 'admin', 'accountant'].includes(approver.role)) return", "if (false) return", ['api']],
  ['Quản lý chuyển Ban Giám đốc', 'lib/approval.mjs', "if (MANAGER_ROLES.includes(requester?.role)) return 'director';", "", ['api']],
  ['Cùng phòng ban người duyệt', 'lib/approval.mjs', "(role === 'director' || same(empOf(u)?.department_id, employee.department_id))", "true", ['api']],
  ['Ủy quyền còn hiệu lực', 'lib/approval.mjs', "d && !d.revoked_at && d.start_date <= date && d.end_date >= date", "d && d.start_date <= date", ['api']],
  ['Không ủy quyền cho HR', 'lib/approval.mjs', "if (!allowed.includes(delegate.role)) return", "if (false) return", ['api']],
  ['Cảnh báo HĐ 30 ngày', 'lib/validation/contract.mjs', "if (c.end_date >= today && c.end_date <= plusDays(today, days)) {", "if (c.end_date >= today && c.end_date <= plusDays(today, 1)) {", ['api']],
  ['Quá 30 ngày thành KXĐ', 'lib/validation/contract.mjs', "const converted = c.kind !== 'probation' && since > 30;", "const converted = false;", ['api']],
  ['Báo trước khi đơn phương', 'lib/routes/contracts.mjs', "if(given<need.days&&!notice.basis)fail(422,", "if(false)fail(422,", ['api']],
  ['BHXH người nước ngoài 12 tháng', 'lib/payroll.mjs', "hasContractMonths(contract,12)&&!foreignExempt", "hasContractMonths(contract,1)&&!foreignExempt", ['rules']],
  ['Căn cứ BH hợp đồng giờ', 'lib/payroll.mjs', "const monthlyBase=positive(contract?.insurance_salary ?? derivedMonthly ??", "const monthlyBase=positive(contract?.insurance_salary ?? (unitPaid?0:null) ??", ['rules']],
  ['Công chuẩn theo thời hạn HĐ', 'lib/calculations/work-calendar.mjs', "const windowEnd = [period.end, employee.resigned_on, coverage?.end]", "const windowEnd = [period.end, employee.resigned_on]", ['rules']],
  ['Phép năm theo tỷ lệ tháng', 'lib/periods.mjs', "const total = months >= 12 ? full : Math.floor(full / 12 * months + 0.5 + 1e-9);", "const total = full;", ['api']],
  ['Tháng làm việc từ nửa tháng', 'lib/periods.mjs', "if (worked * 2 >= total) months++;", "if (worked > 0) months++;", ['api']],
  ['Thâm niên 5 năm', 'lib/periods.mjs', "const seniority = Math.floor(years / 5), full = base + seniority;", "const seniority = 0, full = base + seniority;", ['api']],
  ['Lương giờ quy đổi khi quyết toán phép', 'lib/calculations/settlement.mjs', "if (unit === 'hour') return v * Number(", "if (unit === 'hour') return 0 * Number(", ['api']],
  ['TNLĐ-BNN khi BHXH đóng ở HĐ đầu tiên nơi khác', 'lib/payroll.mjs', "insuranceMonth?.types?.bhxh?.reason==='paid_at_other_employer'?contribution", "false?contribution", ['rules']],
  ['BHXH đóng nơi khác (HĐ đầu tiên)', 'lib/calculations/insurance-month.mjs', ": elsewhere.bhxh ? { due: false, reason: 'paid_at_other_employer', payer: 'other_employer' }", ": false ? null", ['rules']],
  ['Khai báo nhiều HĐ phải đủ BHXH/BHYT/BHTN', 'lib/routes/employees.mjs', "!(v.bhxh===true&&v.bhyt===true&&v.bhtn===true)", "false", ['rules', 'api']],
  ['Kiểm tra trùng đơn trong giao dịch', 'lib/routes/leave.mjs', "(await all('leave')).some(x=>x.employee_id===user.employee_id", "[].some(x=>x.employee_id===user.employee_id", ['api']],
  ['Thâm niên tính đủ năm vào 01/01', 'lib/periods.mjs', "(h.slice(5) > '01-01' ? 1 : 0)", "(h.slice(5) >= '01-01' ? 1 : 0)", ['api']],
  ['Miễn thuế tiền ăn ca', 'lib/payroll.mjs', "const mealExempt=money(Math.min(mealAllowance,mealCap));", "const mealExempt=money(mealAllowance);", ['api']],
  ['Giám đốc duy nhất ghi nhận', 'lib/routes/leave.mjs', "const soleHead=requester?.role==='director'&&!primaryApprovers({employee,requester,users,emps}).length;", "const soleHead=false;", ['api']],
  ['Phép chưa nghỉ theo ngày làm việc tháng trước', 'lib/calculations/settlement.mjs', "const daily = normalDays ? monthSalary / normalDays : 0;", "const daily = monthSalary / 26;", ['api']],
  ['Trợ cấp thôi việc chỉ phần không BHTN', 'lib/calculations/settlement.mjs', "if (!insured) uncoveredMonths += m;", "uncoveredMonths += m;", ['api']]
];
const run = suites => {
  for (const key of suites) for (const args of SUITES[key]) {
    const r = spawnSync(process.execPath, args, { cwd: tmp, encoding: 'utf8', timeout: 300000, env: { ...process.env, HRP_REAL_DB: '' } });
    if (r.status !== 0) return { failed: true, by: key + ':' + args.filter(a => !a.startsWith('--')).map(a => path.basename(a)).join('+') };
  }
  return { failed: false };
};
try {
  for (const d of ['03_BACKEND_API', '05_KIEM_THU', '02_CO_SO_DU_LIEU', '06_CONG_CU']) fs.cpSync(path.join(root, d), path.join(tmp, d), { recursive: true, filter: s => !s.includes('node_modules') });
  fs.cpSync(path.join(root, '04_FRONTEND_WEB', 'src'), path.join(tmp, '04_FRONTEND_WEB', 'src'), { recursive: true });
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(tmp, 'node_modules'));
  fs.copyFileSync(path.join(root, 'package.json'), path.join(tmp, 'package.json'));
  const baseline = run(Object.keys(SUITES));
  if (baseline.failed) throw Error('Baseline failed (' + baseline.by + '); mutation score invalid');
  for (const [area, file, from, to, suites, note] of MUTANTS) {
    const p = path.join(tmp, '03_BACKEND_API', file), original = fs.readFileSync(p, 'utf8');
    if (!original.includes(from)) throw Error('Mutation target missing: ' + from);
    fs.writeFileSync(p, original.replace(from, to));
    const r = run(suites); fs.writeFileSync(p, original);
    results.push({ area, file, from: from.slice(0, 120), to: to.slice(0, 120), killed: r.failed, killed_by: r.by ?? null, note: note ?? null });
    console.log(r.failed ? 'KILLED  ' : 'SURVIVED', area.padEnd(24), from.slice(0, 80), r.by ? '<- ' + r.by : '');
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync('qa-results', { recursive: true });
  const summary = { total: results.length, killed: results.filter(r => r.killed).length, survived: results.filter(r => !r.killed).length, equivalent_survivors: results.filter(r => !r.killed && r.note === 'equivalent').length };
  fs.writeFileSync('qa-results/mutation.json', JSON.stringify({ summary, results }, null, 2));
  console.log('MUTATION ' + JSON.stringify(summary));
}
if (!results.length || results.some(r => !r.killed && r.note !== 'equivalent')) process.exitCode = 1;
