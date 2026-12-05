-- =============================================================================
-- HRPayroll · 008_triggers.sql
-- Trigger bảo vệ dữ liệu
-- - Nhật ký (hrp_audit) chỉ được ghi thêm, không sửa/xóa.
-- - Không thêm/sửa/xóa dữ liệu công thuộc kỳ công đã khóa (ở mức CSDL).
-- Cuối file ghi nhận phiên bản schema.
-- =============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.hrp_reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Audit log is append-only' USING ERRCODE='P0001'; END $$;

DROP TRIGGER IF EXISTS trg_hrp_immutable_audit ON public.hrp_audit;

CREATE TRIGGER trg_hrp_immutable_audit BEFORE UPDATE OR DELETE ON public.hrp_audit FOR EACH ROW EXECUTE FUNCTION public.hrp_reject_audit_mutation();


-- Period-lock invariants apply to edits through APIs AND direct SQL writes.
-- Database owner can administer, but ordinary HR flows cannot bypass this trigger.
CREATE OR REPLACE FUNCTION public.hrp_reject_mutation_in_locked_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d date; old_d date; s text;
BEGIN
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
DROP TRIGGER IF EXISTS trg_hrp_no_locked_attendance ON public.hrp_attendance;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['attendance','assignments','overtime','shift_changes','ot_assignments'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_hrp_guard_period ON public.%I', 'hrp_'||t);
    EXECUTE format('CREATE TRIGGER trg_hrp_guard_period BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.hrp_reject_mutation_in_locked_period()', 'hrp_'||t);
  END LOOP;
END $$;

INSERT INTO public.hrp_schema_migrations(version) VALUES ('001-relational-core') ON CONFLICT DO NOTHING;

COMMIT;
