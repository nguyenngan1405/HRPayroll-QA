-- =============================================================================
-- HRPayroll · 010_period_adjustments.sql
-- 1) Bảng yêu cầu điều chỉnh kỳ công ĐÃ KHÓA: HR đề xuất, Ban Giám đốc duyệt, hệ thống áp dụng một lần.
-- 2) Trigger khóa kỳ chỉ cho phép INSERT bổ sung (không UPDATE/DELETE) khi phiên giao dịch gắn
--    hrp.adjustment_id của một yêu cầu đã duyệt, chưa áp dụng và đúng kỳ. Mọi đường ghi khác vẫn bị chặn.
-- 3) Mỗi kỳ chỉ một bảng lương CHÍNH còn hiệu lực; bảng lương BỔ SUNG (run_kind=supplement)
--    được lập riêng, không sửa bảng lương đã phát hành.
-- Chạy lại an toàn (idempotent), không xóa dữ liệu. SAO LƯU (pg_dump) trước khi chạy trên CSDL thật.
-- =============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.hrp_period_adjustments (
  id BIGSERIAL PRIMARY KEY,
  "period_id" BIGINT NOT NULL,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "reason" TEXT NOT NULL,
  "evidence_ref" TEXT,
  "payload" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "requested_by" BIGINT,
  "decided_by" BIGINT,
  "decided_at" TIMESTAMPTZ,
  "applied_at" TIMESTAMPTZ,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_hrp_period_adjustments_status CHECK (status IN ('pending','approved','rejected','applied')),
  CONSTRAINT ck_hrp_period_adjustments_kind CHECK (kind IN ('attendance_backfill'))
);
ALTER TABLE public.hrp_period_adjustments ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS ix_hrp_period_adjustments_period ON public.hrp_period_adjustments ("period_id");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_hrp_period_adjustments_period') THEN
    ALTER TABLE public.hrp_period_adjustments ADD CONSTRAINT fk_hrp_period_adjustments_period FOREIGN KEY ("period_id") REFERENCES public.hrp_periods(id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.hrp_reject_mutation_in_locked_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d date; old_d date; adj text;
BEGIN
  -- Approved backfill of a locked period: INSERT only, row must be flagged locked and carry the adjustment id.
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'hrp_attendance' THEN
    adj := current_setting('hrp.adjustment_id', true);
    IF adj IS NOT NULL AND adj <> '' AND NEW.locked IS TRUE AND (NEW.extra->>'adjustment_id') = adj AND EXISTS (
         SELECT 1 FROM public.hrp_period_adjustments a JOIN public.hrp_periods p ON p.id = a.period_id
         WHERE a.id = adj::bigint AND a.status = 'approved' AND a.applied_at IS NULL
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

-- An applied adjustment is history: it cannot be changed or deleted.
CREATE OR REPLACE FUNCTION public.hrp_protect_applied_adjustment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'applied' OR OLD.status = 'rejected' THEN
    RAISE EXCEPTION 'Yeu cau dieu chinh da xu ly, khong duoc sua' USING ERRCODE='P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Khong xoa yeu cau dieu chinh' USING ERRCODE='P0001'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_hrp_protect_adjustment ON public.hrp_period_adjustments;
CREATE TRIGGER trg_hrp_protect_adjustment BEFORE UPDATE OR DELETE ON public.hrp_period_adjustments
FOR EACH ROW EXECUTE FUNCTION public.hrp_protect_applied_adjustment();

-- One active REGULAR payroll per period; supplementary runs are separate rows.
DROP INDEX IF EXISTS public.ux_hrp_payroll_runs_active_period;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_payroll_runs_active_regular_period ON public.hrp_payroll_runs (year, month)
  WHERE status <> 'rejected' AND COALESCE(extra->>'run_kind','regular') = 'regular';

INSERT INTO public.hrp_schema_migrations(version) VALUES ('003-period-adjustments') ON CONFLICT DO NOTHING;
COMMIT;
