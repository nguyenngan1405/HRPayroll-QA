-- HRPayroll — chạy được nhiều lần, chỉ sửa chỉ mục, không đổi dữ liệu.
-- 1) Chức năng lập bảng lương BỔ SUNG đã gỡ khỏi sản phẩm; bảng bổ sung lịch sử (extra.run_kind = 'supplement') được giữ
--    nguyên và vẫn tra cứu được. Ràng buộc "mỗi kỳ một bảng lương" chỉ áp dụng cho bảng lương CHÍNH.
-- 2) Bảo đảm chỉ mục cũ ux_hrp_payroll_runs_active_period không còn (nguyên nhân lỗi 23505 khi chạy lại bản cũ).
-- 3) Ghi phiên bản schema để /api/health xác nhận database đã có chỉ mục này.
BEGIN;
DROP INDEX IF EXISTS public.ux_hrp_payroll_runs_active_period;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_payroll_runs_active_regular_period ON public.hrp_payroll_runs (year, month)
  WHERE status <> 'rejected' AND COALESCE(extra->>'run_kind','regular') = 'regular';
INSERT INTO public.hrp_schema_migrations(version) VALUES ('005-regular-run-index') ON CONFLICT DO NOTHING;
COMMIT;
