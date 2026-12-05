// Overview for the Policies page: contract types the company uses, with the salary, insurance and PIT rule of each,
// filled from the policy versions in force on `date`. Pure function (no I/O).
import { eachDate, weekday, DEFAULT_OFFICE_WORK_DAYS, DEFAULT_PRODUCTION_WORK_DAYS } from './work-calendar.mjs';

const vnd = n => Number(n || 0).toLocaleString('vi-VN') + ' đ';
const pct = n => `${Number(n || 0).toLocaleString('vi-VN')}%`;

export function contractRules({ minimumWage, insurance, tax }) {
  const r = minimumWage?.regional_rates ?? {};
  const regions = [1, 2, 3, 4].filter(k => r[k]).map(k => `Vùng ${'I'.repeat(k > 3 ? 1 : k)}${k === 4 ? 'V' : ''}: ${vnd(r[k].month)}/tháng · ${vnd(r[k].hour)}/giờ`).join('; ');
  const ins = insurance ?? {};
  const empIns = `NLĐ: BHXH ${pct(ins.emp_bhxh)} · BHYT ${pct(ins.emp_bhyt)} · BHTN ${pct(ins.emp_bhtn)}`;
  const coIns = `DN: BHXH ${pct(ins.co_bhxh)} + TNLĐ-BNN ${pct(ins.co_tnld)} · BHYT ${pct(ins.co_bhyt)} · BHTN ${pct(ins.co_bhtn)}`;
  const caps = `trần BHXH/BHYT ${vnd(ins.salary_cap)} (20 × mức tham chiếu ${vnd(ins.reference_salary)}); trần BHTN 20 × lương tối thiểu vùng`;
  const t = tax ?? {};
  const progressive = `Lũy tiến từng phần 5%–35% trên thu nhập tính thuế sau giảm trừ bản thân ${vnd(t.personal_deduction)} và ${vnd(t.dependent_deduction)}/người phụ thuộc; tiền làm thêm/làm đêm phần trả cao hơn được miễn thuế`;
  const flat = `Khấu trừ ${pct(t.flat_rate)} trên thu nhập mỗi lần chi trả từ ${vnd(t.flat_threshold)} trở lên (có thể cam kết mẫu 08/CK-TNCN nếu đủ điều kiện)`;
  return {
    as_of_policies: { minimum_wage: minimumWage?.effective_from ?? null, insurance: ins.effective_from ?? null, tax: t.effective_from ?? null,
      verified: { minimum_wage: minimumWage?.is_verified === true, insurance: ins.is_verified === true, tax: t.is_verified === true } },
    minimum_wage: regions,
    rows: [
      { kind: 'HĐLĐ không xác định thời hạn', used_for: 'Nhân viên chính thức văn phòng và sản xuất',
        salary: `Không thấp hơn lương tối thiểu vùng nơi làm việc. Trả theo tháng: lương hợp đồng × ngày công hưởng lương / công chuẩn của kỳ`,
        insurance: `Bắt buộc BHXH, BHYT, BHTN. ${empIns}. ${coIns}. Căn cứ đóng: tiền lương tháng ghi trên hợp đồng, ${caps}`,
        tax: progressive, basis: 'Điều 20, 90, 91 BLLĐ 2019; Luật BHXH 2024; Luật Thuế TNCN' },
      { kind: 'HĐLĐ xác định thời hạn từ 3 tháng (tối đa 36 tháng)', used_for: 'Nhân viên theo dự án, công nhân hợp đồng có thời hạn',
        salary: 'Như hợp đồng không xác định thời hạn. Ký tối đa 2 lần liên tiếp, lần sau phải là không xác định thời hạn. Báo trước 15 ngày khi hết hạn',
        insurance: `Bắt buộc BHXH, BHYT, BHTN như trên (${empIns})`, tax: progressive, basis: 'Điều 20, 45 BLLĐ 2019' },
      { kind: 'HĐLĐ xác định thời hạn từ 1 đến dưới 3 tháng', used_for: 'Công việc ngắn hạn, thời vụ',
        salary: 'Không thấp hơn lương tối thiểu vùng (tháng hoặc giờ)', insurance: `Bắt buộc BHXH, BHYT, BHTN (hợp đồng từ đủ 1 tháng). ${empIns}`,
        tax: flat, basis: 'Luật BHXH 2024 Điều 2; Thông tư 111/2013/TT-BTC Điều 25' },
      { kind: 'HĐLĐ dưới 1 tháng', used_for: 'Công việc vài ngày/vài tuần',
        salary: 'Không thấp hơn lương tối thiểu giờ/tháng của vùng', insurance: 'Không thuộc diện BHXH, BHYT, BHTN bắt buộc theo hợp đồng này',
        tax: flat, basis: 'Luật BHXH 2024 Điều 2; Luật Thuế TNCN' },
      { kind: 'Hợp đồng thử việc riêng', used_for: 'Người lao động mới trước khi ký HĐLĐ (≤ 180/60/30/6 ngày theo nhóm công việc)',
        salary: 'Ít nhất 85% mức lương của công việc đó; lương chính thức sau thử việc không thấp hơn tối thiểu vùng',
        insurance: 'Không đóng BHXH bắt buộc theo hợp đồng thử việc riêng (nếu thử việc ghi trong HĐLĐ thì đóng theo HĐLĐ)',
        tax: flat, basis: 'Điều 24–27 BLLĐ 2019' },
      { kind: 'Làm việc không trọn thời gian (part-time)', used_for: 'Theo tháng hoặc theo giờ',
        salary: 'Lương giờ không thấp hơn tối thiểu giờ của vùng; trả theo giờ thực làm',
        insurance: `Bắt buộc khi tiền lương tháng ≥ mức tham chiếu ${vnd(ins.reference_salary)} (lương làm căn cứ đóng thấp nhất); hợp đồng trả theo giờ/ngày cần ghi tiền lương tháng đóng BH, nếu thiếu hệ thống tạm tính đơn giá × công chuẩn và cảnh báo`,
        tax: 'Theo thời hạn hợp đồng: từ 3 tháng lũy tiến, dưới 3 tháng khấu trừ 10%', basis: 'Điều 32 BLLĐ 2019; điểm i khoản 1 Điều 2 Luật BHXH 2024' },
      { kind: 'Người lao động nước ngoài', used_for: 'Có giấy phép lao động',
        salary: 'Như hợp đồng tương ứng', insurance: 'BHXH bắt buộc khi HĐLĐ từ đủ 12 tháng (trừ di chuyển nội bộ doanh nghiệp, người đủ tuổi nghỉ hưu); không đóng BHTN; BHYT theo hợp đồng từ đủ 1 tháng',
        tax: `Cá nhân cư trú: ${progressive.split(';')[0]}; không cư trú: ${pct(t.nonresident_rate)} trên thu nhập`, basis: 'Khoản 2 Điều 2 Luật BHXH 2024; Luật Việc làm; Luật Thuế TNCN' },
    ],
  };
}

/** Standard days ("công chuẩn") needed to earn the full monthly base salary in a payroll period. */
export function standardDaysGuide({ period, config = {}, holidays = [] }) {
  const office = new Set(Array.isArray(config.office_work_days) && config.office_work_days.length ? config.office_work_days : DEFAULT_OFFICE_WORK_DAYS);
  const dates = eachDate(period.start, period.end);
  const officeDays = dates.filter(d => office.has(weekday(d))).length;
  const productionWeek = dates.filter(d => DEFAULT_PRODUCTION_WORK_DAYS.includes(weekday(d))).length;
  const holidayDays = holidays.map(h => h.day ?? h).filter(d => d >= period.start && d <= period.end);
  return {
    period: { year: period.year, month: period.month, start: period.start, end: period.end },
    mode: config.standard_days_mode === 'fixed' ? 'fixed' : 'calendar',
    fixed: config.standard_days_mode === 'fixed' ? Number(config.standard_days) : null,
    office_days: officeDays, office_week: [...office].sort(),
    production_week_days: productionWeek, holidays_in_period: holidayDays,
    explanation: [
      `Khối văn phòng (lịch ${[...office].sort().map(d => d === 0 ? 'CN' : 'T' + (d + 1)).join(', ')}): ${officeDays} ngày công chuẩn trong kỳ ${period.start} → ${period.end}. Ngày lễ rơi vào ngày làm việc vẫn tính là ngày công hưởng lương.`,
      `Khối sản xuất: công chuẩn = số ngày được xếp ca của từng người trong kỳ (theo lịch ca, ước tối đa ${productionWeek} ngày nếu làm T2–T7). Nhân viên vào/nghỉ giữa kỳ được quy đổi theo cả kỳ.`,
      'Làm đủ số ngày công chuẩn (kể cả ngày nghỉ phép năm, lễ có hưởng lương) thì nhận đủ lương cơ bản theo hợp đồng; thiếu ngày thì lương = lương hợp đồng × ngày công / công chuẩn; ngày làm vượt công chuẩn tính là làm thêm giờ.',
    ],
  };
}
