-- =============================================================================
-- HRPayroll · 011_locked_backfill_modules.sql
-- Mở rộng yêu cầu điều chỉnh kỳ khóa (010) sang phân ca (assignments), làm thêm giờ (overtime) và đổi ca
-- (shift_changes). Mỗi loại chỉ được INSERT vào đúng bảng của nó, khi yêu cầu ĐÃ DUYỆT, CHƯA ÁP DỤNG, ngày
-- thuộc đúng kỳ và bản ghi mang adjustment_id. Không cho phép UPDATE/DELETE dữ liệu kỳ khóa.
-- Ngày lễ: thêm loại (kind), căn cứ quyết định, phạm vi áp dụng (lưu trong extra) - không đổi cấu trúc bảng.
-- Chạy lại an toàn (idempotent). SAO LƯU (pg_dump) trước khi chạy trên CSDL thật. Cần chạy sau 010.
-- =============================================================================
BEGIN;

ALTER TABLE public.hrp_period_adjustments DROP CONSTRAINT IF EXISTS ck_hrp_period_adjustments_kind;
ALTER TABLE public.hrp_period_adjustments ADD CONSTRAINT ck_hrp_period_adjustments_kind
  CHECK (kind IN ('attendance_backfill','assignment_backfill','overtime_backfill','shift_change_backfill'));

CREATE OR REPLACE FUNCTION public.hrp_reject_mutation_in_locked_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d date; old_d date; adj text; want text;
BEGIN
  -- Approved backfill of a locked period: INSERT only, into the table that matches the request kind.
  IF TG_OP = 'INSERT' THEN
    adj := current_setting('hrp.adjustment_id', true);
    want := CASE TG_TABLE_NAME WHEN 'hrp_attendance' THEN 'attendance_backfill' WHEN 'hrp_assignments' THEN 'assignment_backfill'
                 WHEN 'hrp_overtime' THEN 'overtime_backfill' WHEN 'hrp_shift_changes' THEN 'shift_change_backfill' ELSE NULL END;
    IF want IS NOT NULL AND adj IS NOT NULL AND adj <> '' AND (NEW.extra->>'adjustment_id') = adj
       AND (TG_TABLE_NAME <> 'hrp_attendance' OR (to_jsonb(NEW)->>'locked')::boolean IS TRUE) AND EXISTS (
         SELECT 1 FROM public.hrp_period_adjustments a JOIN public.hrp_periods p ON p.id = a.period_id
         WHERE a.id = adj::bigint AND a.kind = want AND a.status = 'approved' AND a.applied_at IS NULL
           AND NEW.work_date BETWEEN p.start AND p."end") THEN
      RETURN NEW;
    END IF;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') THEN
    IF TG_TABLE_NAME = 'hrp_attendance' THEN
      IF OLD.locked IS TRUE THEN
        RAISE EXCEPTION 'Ban ghi cong da duoc khoa' USING ERRCODE='P0001';
      END IF;
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN d := OLD.work_date; ELSE d := NEW.work_date; END IF;
  IF TG_OP = 'UPDATE' THEN
    old_d := OLD.work_date;
    IF EXISTS (SELECT 1 FROM public.hrp_periods p WHERE old_d BETWEEN p.start AND p."end" AND p.status='locked') THEN
      RAISE EXCEPTION 'Khong the sua ban ghi thuoc ky cong da khoa' USING ERRCODE='P0001';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.hrp_periods p WHERE d BETWEEN p.start AND p."end" AND p.status='locked') THEN
    RAISE EXCEPTION 'Khong the thay doi du lieu thuoc ky cong da khoa' USING ERRCODE='P0001';
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;

INSERT INTO public.hrp_schema_migrations(version) VALUES ('004-locked-backfill-modules') ON CONFLICT DO NOTHING;
COMMIT;
