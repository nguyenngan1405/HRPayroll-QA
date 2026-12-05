// whole-backend coverage across ALL automated suites, including the real-PostgreSQL runs (db.mjs is
// measured there). Run through c8 (npm run test:coverage) so child processes are measured and merged.
// Nothing is excluded from 03_BACKEND_API; the threshold is the project target (95% per metric) - not lowered.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const node = process.execPath, env = { ...process.env, HRP_IN_PLACE: '1' };
const offline = ['02_tinh_luong', '04_nghiep_vu_va_phan_quyen', '05_hoi_quy_tinh_luong', '06_nghiem_thu_srs_55_ca', '08_hoi_quy_nghiep_vu', '10_sua_du_lieu_lich_su', '11_quality', '12_payroll_scale',
  '13_tinh_luong_ky_cong', '14_bao_mat_rbac', '16_bao_hiem_luong', '17_thue_tncn', '18_nghiep_vu_mo_rong', '20_bao_mat_sau', '21_api_mo_rong', '22_sua_lich_su_mock', '23_nhanh_don_vi', '24_nhanh_api_am', '25_nhanh_doi_soat', '26_ca_kip_cham_cong', '27_quy_trinh_bang_luong', '28_hop_dong_tai_khoan', '30_ky_cong_cham_cong', '31_cham_cong_dong_ho_gia', '32_hop_dong_vung_luong', '33_bao_cao_phep_luong', '34_doi_chieu_phap_ly', '35_phan_quyen_ho_so', '36_ot_mien_thue', '37_gioi_han_lam_them', '38_doi_soat_tinh_lai', '39_bao_hiem_dn_chinh_sach', '40_duyet_don_hop_dong', '41_bao_hiem_hop_dong_dac_biet', '42_nhanh_hop_dong_ca_phep', '43_bang_luong_bo_loc', '44_phep_nam_quyet_toan_thue_an_ca', '45_hoi_quy_dot_3','46_hoi_quy_dot_4','47_xuat_csv'].map(f => `05_KIEM_THU/${f}.test.mjs`);
let failed = 0;
for (const f of offline) { const r = spawnSync(node, ['--test', f], { cwd: root, env: { ...env, HRP_REAL_DB: '' }, stdio: 'inherit', timeout: 900000 }); if (r.status !== 0) { failed++; console.error('FAILED', f); } }
const offlineOnly=process.argv.includes('--offline');
if(!offlineOnly){
  const r = spawnSync(node, ['05_KIEM_THU/07_csdl_postgresql_that.test.mjs'], { cwd: root, env, stdio: 'inherit', timeout: 3600000 });
  if (r.status !== 0) { failed++; console.error('FAILED real PostgreSQL suite'); }
}
console.log('COVERAGE_RUN ' + JSON.stringify({ suites: offline.length + Number(!offlineOnly), failed, offlineOnly }));
process.exitCode = failed ? 1 : 0;
