const regionalRates = {
  1: { month: 5310000, hour: 25500 },
  2: { month: 4730000, hour: 22700 },
  3: { month: 4140000, hour: 20000 },
  4: { month: 3700000, hour: 17800 }
};
const regionalBhtnCaps = Object.fromEntries(Object.entries(regionalRates).map(([region, rates]) => [region, rates.month * 20]));
const insurance = { kind: 'insurance', emp_bhxh: 8, emp_bhyt: 1.5, emp_bhtn: 1,
  co_bhxh: 17, co_bhyt: 3, co_tnld: .5, co_bhtn: 1, regional_bhtn_caps: regionalBhtnCaps,
  salary_cap_bhtn: regionalBhtnCaps[1], is_verified: false, verification: { status: 'unverified', verified_by: null, verified_at: null, legal_basis: null } };
const tax = { kind: 'tax', personal_deduction: 15500000, dependent_deduction: 6200000,
  ot_exemption_2026: true, full_night_exemption: true, flat_rate: 10, nonresident_rate: 20,
  brackets: [[10000000,5],[30000000,10],[60000000,20],[100000000,30],[null,35]], is_verified: false,
  verification: { status: 'unverified', verified_by: null, verified_at: null, legal_basis: null } };
// the latest version of each policy is OPEN-ENDED (effective_to null) until a newer version is
// recorded; laws do not all expire on 31/12. review_due only triggers a reminder, never an expiry.

export const payrollPolicies2026 = [
  { kind: 'minimum_wage', version: 1, effective_from: '2026-01-01', effective_to: null, review_due: '2026-12-31', is_verified: false,
    issued_on: '2025-11-10', instrument: '293/2025/NĐ-CP',
    source_url: 'https://vanban.chinhphu.vn/?docid=215832&pageid=27160', regional_rates: regionalRates },
  { ...insurance, version: 1, effective_from: '2026-01-01', effective_to: '2026-06-30',
    reference_salary: 2340000, salary_cap: 46800000, instrument: '41/2024/QH15, 51/2024/QH15, 74/2025/QH15, 374/2025/NĐ-CP',
    source_url: 'https://vanban.chinhphu.vn/?docid=216493&pageid=27160' },
  { ...insurance, version: 2, effective_from: '2026-07-01', effective_to: null, review_due: '2026-12-31', issued_on: '2026-05-15',
    reference_salary: 2530000, salary_cap: 50600000, instrument: '161/2026/NĐ-CP và Luật BHXH',
    source_url: 'https://xaydungchinhsach.chinhphu.vn/tu-1-7-nhieu-khoan-tro-cap-bhxh-thay-doi-the-nao-khi-luong-co-so-tang-119260523163024829.htm' },
  { ...tax, version: 1, effective_from: '2026-01-01', effective_to: '2026-06-30', flat_threshold: 2000000,
    instrument: '109/2025/QH15, NQ 110/2025/UBTVQH15, TT 111/2013/TT-BTC',
    source_url: 'https://vanban.chinhphu.vn/?docid=216495&pageid=27160' },
  { ...tax, version: 2, effective_from: '2026-07-01', effective_to: null, review_due: '2026-12-31', issued_on: '2026-06-30', flat_threshold: 5000000,
    // tiền ăn giữa ca/ăn trưa bằng tiền: phần không quá 1,2 triệu/người/tháng không tính vào thu nhập chịu thuế (điểm g khoản 2 Điều 8)
    meal_exempt_cap: 1200000,
    instrument: '253/2026/NĐ-CP', source_url: 'https://vanban.chinhphu.vn/?docid=218684&pageid=27160' }
];
