-- =============================================================================
-- HRPayroll · migrations/20261127_unique_payroll_run_per_period.sql
-- Mỗi kỳ chỉ cho phép một bảng lương đang hiệu lực (không tính bảng đã bị từ chối).
-- Chỉ chạy MỘT LẦN trên CSDL tạo trước ngày 27/11/2026. CSDL mới (install.sql) đã có sẵn.
-- Dừng với thông báo rõ nếu đang có kỳ bị trùng bảng lương — cần xử lý trước.
-- =============================================================================

BEGIN;

DO $$ BEGIN
  IF EXISTS (SELECT year, month FROM public.hrp_payroll_runs WHERE status <> 'rejected' GROUP BY year, month HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Co ky luong co nhieu bang luong chua bi tu choi. Hay xu ly truoc khi tao index.';
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_payroll_runs_active_period ON public.hrp_payroll_runs (year, month) WHERE status <> 'rejected';

COMMIT;
