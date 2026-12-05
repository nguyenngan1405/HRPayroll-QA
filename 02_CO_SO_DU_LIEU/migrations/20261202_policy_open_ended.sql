-- =============================================================================
-- HRPayroll · migrations/20261202_policy_open_ended.sql  (TÙY CHỌN)
-- Mục đích: CSDL tạo trước khi có quy tắc này có phiên bản chính sách mới nhất hết hạn cứng 31/12/2026,
-- khiến kỳ lương 01/2027 bị chặn. Script này chỉ mở hạn (effective_to = không giới hạn) cho
-- PHIÊN BẢN MỚI NHẤT của tax / insurance / minimum_wage đang hết hạn đúng 2026-12-31 và ghi
-- review_due để nhắc rà soát. KHÔNG đổi is_verified, KHÔNG đổi số liệu chính sách, KHÔNG sửa
-- bảng lương đã tính/phát hành.
-- Điều kiện: đã SAO LƯU (pg_dump) và đã áp dụng schema/010_period_adjustments.sql.
-- Chỉ chạy khi bộ phận pháp chế/kế toán xác nhận chính sách vẫn còn hiệu lực sau 31/12/2026;
-- nếu có văn bản mới, tạo phiên bản mới qua API POST /policies/{kind} thay vì chạy script này.
-- Chạy lại an toàn.
-- =============================================================================
BEGIN;
UPDATE public.hrp_policies p
SET extra = (p.extra - 'effective_to') || jsonb_build_object('review_due', '2026-12-31', 'open_ended_by', 'migration-20261202'),
    updated_at = now()
WHERE p.kind IN ('tax','insurance','minimum_wage')
  AND p.extra->>'effective_to' = '2026-12-31'
  AND NOT EXISTS (SELECT 1 FROM public.hrp_policies q WHERE q.kind = p.kind AND q.effective_from > p.effective_from);
INSERT INTO public.hrp_audit(user_id, action, target, at, extra)
VALUES (NULL, 'policy.migration.open_ended', '20261202', now(), '{}'::jsonb);
COMMIT;
