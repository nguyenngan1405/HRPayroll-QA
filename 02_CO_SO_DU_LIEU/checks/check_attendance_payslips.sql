-- =============================================================================
-- HRPayroll · checks/check_attendance_payslips.sql
-- Kiểm tra chấm công theo tháng và phiếu lương đã phát hành.
-- Chỉ đọc (SELECT), không thay đổi dữ liệu.
-- =============================================================================

SELECT to_char(work_date, 'YYYY-MM') AS thang,
       COUNT(*) AS luot_cham_cong,
       COUNT(DISTINCT employee_id) AS so_nhan_vien_co_cong,
       COUNT(*) FILTER (WHERE status = 'late') AS luot_di_muon,
       COUNT(*) FILTER (WHERE status = 'absent') AS luot_vang,
       COUNT(*) FILTER (WHERE status = 'leave') AS luot_nghi_phep
FROM public.hrp_attendance
GROUP BY to_char(work_date, 'YYYY-MM')
ORDER BY thang DESC;

-- 2. Kiem tra ky luong da phat hanh va so phieu tuong ung
SELECT r.year, r.month, r.status,
       (SELECT COUNT(*) FROM public.hrp_payroll_items i WHERE i.run_id = r.id) AS dong_bang_luong,
       (SELECT COUNT(*) FROM public.hrp_payslips s WHERE s.run_id = r.id) AS phieu_luong
FROM public.hrp_payroll_runs r
ORDER BY r.year DESC, r.month DESC;

-- 3. Kiem tra tai khoan demo co lien ket nhan vien va phieu da phat hanh
SELECT u.username, u.role, e.code AS ma_nhan_vien,
       (SELECT COUNT(*)
        FROM public.hrp_payslips s
        JOIN public.hrp_payroll_runs r ON r.id = s.run_id
        WHERE s.employee_id = u.employee_id AND r.status = 'published') AS so_phieu_duoc_xem
FROM public.hrp_users u
LEFT JOIN public.hrp_employees e ON e.id = u.employee_id
WHERE u.username IN ('nv010', 'sx010', 'hr1', 'acc1')
ORDER BY u.username;
