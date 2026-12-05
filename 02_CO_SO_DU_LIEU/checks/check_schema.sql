-- =============================================================================
-- HRPayroll · checks/check_schema.sql
-- Kiểm tra sau khi cài đặt: 24 bảng hrp_* có RLS, phiên bản schema, số bản ghi chính.
-- Chỉ đọc (SELECT), không thay đổi dữ liệu.
-- =============================================================================

SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'hrp_%' ORDER BY tablename;

SELECT version, applied_at FROM public.hrp_schema_migrations ORDER BY applied_at DESC;

-- Account / employee count is zero before demo initialization:

SELECT (SELECT count(*) FROM public.hrp_users) AS users, (SELECT count(*) FROM public.hrp_employees) AS employees, (SELECT count(*) FROM public.hrp_attendance) AS attendance;
