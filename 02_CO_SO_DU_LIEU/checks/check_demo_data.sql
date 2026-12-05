-- =============================================================================
-- HRPayroll · checks/check_demo_data.sql
-- Thống kê số lượng dữ liệu demo theo từng bảng (chạy sau npm run seed:demo).
-- Chỉ đọc (SELECT), không thay đổi dữ liệu.
-- =============================================================================

SELECT * FROM (
 SELECT 'Nhan vien' AS du_lieu,COUNT(*) AS so_luong FROM public.hrp_employees
 UNION ALL SELECT 'Tai khoan',COUNT(*) FROM public.hrp_users
 UNION ALL SELECT 'Phong ban',COUNT(*) FROM public.hrp_departments
 UNION ALL SELECT 'Ca lam viec',COUNT(*) FROM public.hrp_shifts
 UNION ALL SELECT 'Hop dong',COUNT(*) FROM public.hrp_contracts
 UNION ALL SELECT 'Phan ca',COUNT(*) FROM public.hrp_assignments
 UNION ALL SELECT 'Cham cong',COUNT(*) FROM public.hrp_attendance
 UNION ALL SELECT 'Di muon',COUNT(*) FROM public.hrp_attendance WHERE status='late'
 UNION ALL SELECT 'Vang mat',COUNT(*) FROM public.hrp_attendance WHERE status='absent'
 UNION ALL SELECT 'Nghi phep tren bang cong',COUNT(*) FROM public.hrp_attendance WHERE status='leave'
 UNION ALL SELECT 'So du phep',COUNT(*) FROM public.hrp_leave_balance
 UNION ALL SELECT 'Don nghi phep',COUNT(*) FROM public.hrp_leave
 UNION ALL SELECT 'Don nghi da duyet',COUNT(*) FROM public.hrp_leave WHERE status='approved'
 UNION ALL SELECT 'Don nghi cho duyet',COUNT(*) FROM public.hrp_leave WHERE status='pending'
 UNION ALL SELECT 'OT',COUNT(*) FROM public.hrp_overtime
 UNION ALL SELECT 'OT cho duyet',COUNT(*) FROM public.hrp_overtime WHERE status='pending'
 UNION ALL SELECT 'Lenh san xuat',COUNT(*) FROM public.hrp_production_orders
 UNION ALL SELECT 'Ke hoach OT',COUNT(*) FROM public.hrp_ot_assignments
 UNION ALL SELECT 'Don doi ca',COUNT(*) FROM public.hrp_shift_changes
 UNION ALL SELECT 'Dang ky ca',COUNT(*) FROM public.hrp_registrations
 UNION ALL SELECT 'Dinh bien',COUNT(*) FROM public.hrp_staffing
 UNION ALL SELECT 'Ngay nghi le',COUNT(*) FROM public.hrp_holidays
 UNION ALL SELECT 'Dieu chinh luong',COUNT(*) FROM public.hrp_payroll_adjustments
 UNION ALL SELECT 'Bang luong',COUNT(*) FROM public.hrp_payroll_runs
 UNION ALL SELECT 'Chi tiet bang luong',COUNT(*) FROM public.hrp_payroll_items
 UNION ALL SELECT 'Phieu luong',COUNT(*) FROM public.hrp_payslips
 UNION ALL SELECT 'Thong bao',COUNT(*) FROM public.hrp_notifications
) AS t ORDER BY du_lieu;
