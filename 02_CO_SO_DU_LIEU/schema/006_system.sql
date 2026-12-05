-- =============================================================================
-- HRPayroll · 006_system.sql
-- Hệ thống
-- Thông báo và nhật ký thao tác (audit log).
-- Bảng: hrp_notifications, hrp_audit
-- Khóa ngoại khai báo tại 007_foreign_keys.sql.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- hrp_notifications — Thông báo cho người dùng
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_notifications (
  id BIGSERIAL PRIMARY KEY,
  "user_id" BIGINT,
  "employee_id" BIGINT,
  "kind" TEXT,
  "title" TEXT,
  "message" TEXT,
  "status" TEXT,
  "read_at" TIMESTAMPTZ,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_notifications FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_notifications_id_seq FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS ix_hrp_notifications_user_id ON public.hrp_notifications ("user_id");
CREATE INDEX IF NOT EXISTS ix_hrp_notifications_employee_id ON public.hrp_notifications ("employee_id");
CREATE INDEX IF NOT EXISTS ix_hrp_notifications_status ON public.hrp_notifications ("status");

-- -----------------------------------------------------------------------------
-- hrp_audit — Nhật ký thao tác — chỉ ghi thêm, không sửa/xóa
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_audit (
  id BIGSERIAL PRIMARY KEY,
  "user_id" BIGINT,
  "action" TEXT NOT NULL,
  "target" TEXT,
  "at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "before_value" JSONB,
  "after_value" JSONB,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_audit FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_audit_id_seq FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS ix_hrp_audit_user_id ON public.hrp_audit ("user_id");

COMMIT;
