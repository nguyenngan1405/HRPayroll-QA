-- =============================================================================
-- HRPayroll · 003_scheduling.sql
-- Lịch làm việc
-- Ca làm việc, phân ca 3 ca 4 kíp, đổi ca, ngày lễ, đăng ký ca, định biên.
-- Bảng: hrp_shifts, hrp_assignments, hrp_shift_changes, hrp_holidays, hrp_registrations, hrp_staffing
-- Khóa ngoại khai báo tại 007_foreign_keys.sql.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- hrp_shifts — Danh mục ca làm việc (HC, CA1, CA2, CA3)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_shifts (
  id BIGSERIAL PRIMARY KEY,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "start" TEXT NOT NULL,
  "end" TEXT NOT NULL,
  "crosses_midnight" BOOLEAN DEFAULT false,
  "break_minutes" INTEGER DEFAULT 0,
  "block" TEXT,
  "is_active" BOOLEAN DEFAULT true,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_shifts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_shifts FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_shifts_id_seq FROM anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_shifts_1 ON public.hrp_shifts (code);

-- -----------------------------------------------------------------------------
-- hrp_assignments — Phân ca theo ngày cho từng nhân viên
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_assignments (
  id BIGSERIAL PRIMARY KEY,
  "employee_id" BIGINT NOT NULL,
  "shift_id" BIGINT NOT NULL,
  "work_date" DATE NOT NULL,
  "kip" TEXT,
  "created_by" BIGINT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_assignments FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_assignments_id_seq FROM anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_assignments_1 ON public.hrp_assignments (employee_id,work_date);
CREATE INDEX IF NOT EXISTS ix_hrp_assignments_employee_id ON public.hrp_assignments ("employee_id");
CREATE INDEX IF NOT EXISTS ix_hrp_assignments_work_date ON public.hrp_assignments ("work_date");

-- -----------------------------------------------------------------------------
-- hrp_shift_changes — Đơn đổi ca
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_shift_changes (
  id BIGSERIAL PRIMARY KEY,
  "code" TEXT NOT NULL,
  "employee_id" BIGINT NOT NULL,
  "work_date" DATE NOT NULL,
  "current" TEXT,
  "requested" TEXT,
  "requested_shift_id" BIGINT,
  "reason" TEXT,
  "status" TEXT DEFAULT 'pending',
  "approved_by" BIGINT,
  "decided_at" TIMESTAMPTZ,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_shift_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_shift_changes FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_shift_changes_id_seq FROM anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_shift_changes_1 ON public.hrp_shift_changes (code);
CREATE INDEX IF NOT EXISTS ix_hrp_shift_changes_employee_id ON public.hrp_shift_changes ("employee_id");
CREATE INDEX IF NOT EXISTS ix_hrp_shift_changes_work_date ON public.hrp_shift_changes ("work_date");
CREATE INDEX IF NOT EXISTS ix_hrp_shift_changes_status ON public.hrp_shift_changes ("status");

-- -----------------------------------------------------------------------------
-- hrp_holidays — Ngày lễ
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_holidays (
  id BIGSERIAL PRIMARY KEY,
  "day" DATE NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_holidays ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_holidays FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_holidays_id_seq FROM anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_holidays_1 ON public.hrp_holidays (day);

-- -----------------------------------------------------------------------------
-- hrp_registrations — Đăng ký ca làm việc
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_registrations (
  id BIGSERIAL PRIMARY KEY,
  "employee_id" BIGINT NOT NULL,
  "work_date" DATE,
  "department_id" BIGINT,
  "shift_id" BIGINT,
  "status" TEXT DEFAULT 'pending',
  "approved_by" BIGINT,
  "created_by" BIGINT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_registrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_registrations FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_registrations_id_seq FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS ix_hrp_registrations_employee_id ON public.hrp_registrations ("employee_id");
CREATE INDEX IF NOT EXISTS ix_hrp_registrations_work_date ON public.hrp_registrations ("work_date");
CREATE INDEX IF NOT EXISTS ix_hrp_registrations_department_id ON public.hrp_registrations ("department_id");
CREATE INDEX IF NOT EXISTS ix_hrp_registrations_status ON public.hrp_registrations ("status");

-- -----------------------------------------------------------------------------
-- hrp_staffing — Định biên nhân sự theo bộ phận và ca
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_staffing (
  id BIGSERIAL PRIMARY KEY,
  "department_id" BIGINT,
  "min_staff" INTEGER,
  "shift_code" TEXT,
  "work_date" DATE,
  "required" INTEGER,
  "created_by" BIGINT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_staffing ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_staffing FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_staffing_id_seq FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS ix_hrp_staffing_department_id ON public.hrp_staffing ("department_id");
CREATE INDEX IF NOT EXISTS ix_hrp_staffing_work_date ON public.hrp_staffing ("work_date");

COMMIT;
