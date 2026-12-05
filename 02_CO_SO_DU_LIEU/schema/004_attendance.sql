-- =============================================================================
-- HRPayroll · 004_attendance.sql
-- Chấm công, nghỉ phép, tăng ca
-- Kỳ công, bản ghi chấm công, quỹ phép và đơn từ, tăng ca, lệnh sản xuất, phân công tăng ca.
-- Bảng: hrp_periods, hrp_attendance, hrp_leave_balance, hrp_leave, hrp_overtime, hrp_production_orders, hrp_ot_assignments
-- Khóa ngoại khai báo tại 007_foreign_keys.sql.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- hrp_periods — Kỳ công (26 tháng trước → 25 tháng này), xác nhận và khóa sổ
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_periods (
  id BIGSERIAL PRIMARY KEY,
  "year" INTEGER NOT NULL,
  "month" INTEGER NOT NULL,
  "start" DATE NOT NULL,
  "end" DATE NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "confirmed_departments" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "locked_by" BIGINT,
  "locked_at" TIMESTAMPTZ,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_periods ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_periods FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_periods_id_seq FROM anon, authenticated;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_periods_1') THEN ALTER TABLE public.hrp_periods ADD CONSTRAINT ck_hrp_periods_1 CHECK (month BETWEEN 1 AND 12); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_periods_2') THEN ALTER TABLE public.hrp_periods ADD CONSTRAINT ck_hrp_periods_2 CHECK (start <= "end"); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_periods_3') THEN ALTER TABLE public.hrp_periods ADD CONSTRAINT ck_hrp_periods_3 CHECK (status IN ('open','locked')); END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_periods_1 ON public.hrp_periods (year,month);
CREATE INDEX IF NOT EXISTS ix_hrp_periods_status ON public.hrp_periods ("status");

-- -----------------------------------------------------------------------------
-- hrp_attendance — Bản ghi chấm công theo ngày
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_attendance (
  id BIGSERIAL PRIMARY KEY,
  "employee_id" BIGINT NOT NULL,
  "work_date" DATE NOT NULL,
  "shift" TEXT,
  "check_in" TEXT,
  "check_out" TEXT,
  "worked_hours" NUMERIC(10,2) DEFAULT 0,
  "late_minutes" INTEGER DEFAULT 0,
  "late_level" INTEGER DEFAULT 0,
  "work_day" NUMERIC(5,2) DEFAULT 0,
  "deduction_day" NUMERIC(5,2) DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'present',
  "locked" BOOLEAN DEFAULT false,
  "source" TEXT,
  "explained" BOOLEAN DEFAULT false,
  "note" TEXT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_attendance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_attendance FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_attendance_id_seq FROM anon, authenticated;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_attendance_1') THEN ALTER TABLE public.hrp_attendance ADD CONSTRAINT ck_hrp_attendance_1 CHECK (late_minutes >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_attendance_2') THEN ALTER TABLE public.hrp_attendance ADD CONSTRAINT ck_hrp_attendance_2 CHECK (work_day >= 0 AND work_day <= 1); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_attendance_3') THEN ALTER TABLE public.hrp_attendance ADD CONSTRAINT ck_hrp_attendance_3 CHECK (deduction_day >= 0 AND deduction_day <= 1); END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_attendance_1 ON public.hrp_attendance (employee_id,work_date);
CREATE INDEX IF NOT EXISTS ix_hrp_attendance_employee_id ON public.hrp_attendance ("employee_id");
CREATE INDEX IF NOT EXISTS ix_hrp_attendance_work_date ON public.hrp_attendance ("work_date");
CREATE INDEX IF NOT EXISTS ix_hrp_attendance_status ON public.hrp_attendance ("status");

-- -----------------------------------------------------------------------------
-- hrp_leave_balance — Quỹ phép năm
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_leave_balance (
  id BIGSERIAL PRIMARY KEY,
  "employee_id" BIGINT NOT NULL,
  "year" INTEGER NOT NULL,
  "total" NUMERIC(7,2) NOT NULL DEFAULT 0,
  "used" NUMERIC(7,2) NOT NULL DEFAULT 0,
  "remaining" NUMERIC(7,2) NOT NULL DEFAULT 0,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_leave_balance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_leave_balance FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_leave_balance_id_seq FROM anon, authenticated;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_leave_balance_1') THEN ALTER TABLE public.hrp_leave_balance ADD CONSTRAINT ck_hrp_leave_balance_1 CHECK (total >= 0 AND used >= 0 AND remaining >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_leave_balance_2') THEN ALTER TABLE public.hrp_leave_balance ADD CONSTRAINT ck_hrp_leave_balance_2 CHECK (remaining <= total); END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_leave_balance_1 ON public.hrp_leave_balance (employee_id,year);
CREATE INDEX IF NOT EXISTS ix_hrp_leave_balance_employee_id ON public.hrp_leave_balance ("employee_id");

-- -----------------------------------------------------------------------------
-- hrp_leave — Đơn nghỉ phép, nghỉ ốm, việc riêng, giải trình
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_leave (
  id BIGSERIAL PRIMARY KEY,
  "code" TEXT NOT NULL,
  "employee_id" BIGINT NOT NULL,
  "kind" TEXT NOT NULL,
  "reason_type" TEXT,
  "start_date" DATE NOT NULL,
  "end_date" DATE NOT NULL,
  "days" NUMERIC(7,2) NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "approver_id" BIGINT,
  "decided_at" TIMESTAMPTZ,
  "decision_note" TEXT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_leave ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_leave FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_leave_id_seq FROM anon, authenticated;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_leave_1') THEN ALTER TABLE public.hrp_leave ADD CONSTRAINT ck_hrp_leave_1 CHECK (start_date <= end_date); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_leave_2') THEN ALTER TABLE public.hrp_leave ADD CONSTRAINT ck_hrp_leave_2 CHECK (days > 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_leave_3') THEN ALTER TABLE public.hrp_leave ADD CONSTRAINT ck_hrp_leave_3 CHECK (status IN ('pending','approved','rejected')); END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_leave_1 ON public.hrp_leave (code);
CREATE INDEX IF NOT EXISTS ix_hrp_leave_employee_id ON public.hrp_leave ("employee_id");
CREATE INDEX IF NOT EXISTS ix_hrp_leave_status ON public.hrp_leave ("status");

-- -----------------------------------------------------------------------------
-- hrp_overtime — Tăng ca (OT) và trạng thái duyệt
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_overtime (
  id BIGSERIAL PRIMARY KEY,
  "employee_id" BIGINT NOT NULL,
  "work_date" DATE NOT NULL,
  "minutes" INTEGER NOT NULL DEFAULT 0,
  "night_minutes" INTEGER DEFAULT 0,
  "day_type" TEXT,
  "multiplier" NUMERIC(6,2) DEFAULT 1.5,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "approved_by" BIGINT,
  "decided_at" TIMESTAMPTZ,
  "production_order_id" BIGINT,
  "assignment_id" BIGINT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_overtime ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_overtime FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_overtime_id_seq FROM anon, authenticated;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_overtime_1') THEN ALTER TABLE public.hrp_overtime ADD CONSTRAINT ck_hrp_overtime_1 CHECK (minutes >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_overtime_2') THEN ALTER TABLE public.hrp_overtime ADD CONSTRAINT ck_hrp_overtime_2 CHECK (status IN ('pending','approved','rejected')); END IF; END $$;
CREATE INDEX IF NOT EXISTS ix_hrp_overtime_employee_id ON public.hrp_overtime ("employee_id");
CREATE INDEX IF NOT EXISTS ix_hrp_overtime_work_date ON public.hrp_overtime ("work_date");
CREATE INDEX IF NOT EXISTS ix_hrp_overtime_status ON public.hrp_overtime ("status");

-- -----------------------------------------------------------------------------
-- hrp_production_orders — Lệnh sản xuất — căn cứ phát sinh OT khối sản xuất
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_production_orders (
  id BIGSERIAL PRIMARY KEY,
  "department_id" BIGINT NOT NULL,
  "created_by" BIGINT,
  "status" TEXT,
  "work_date" DATE,
  "start" TEXT,
  "end" TEXT,
  "name" TEXT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_production_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_production_orders FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_production_orders_id_seq FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS ix_hrp_production_orders_department_id ON public.hrp_production_orders ("department_id");
CREATE INDEX IF NOT EXISTS ix_hrp_production_orders_status ON public.hrp_production_orders ("status");
CREATE INDEX IF NOT EXISTS ix_hrp_production_orders_work_date ON public.hrp_production_orders ("work_date");

-- -----------------------------------------------------------------------------
-- hrp_ot_assignments — Phân công tăng ca
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_ot_assignments (
  id BIGSERIAL PRIMARY KEY,
  "employee_id" BIGINT NOT NULL,
  "work_date" DATE,
  "created_by" BIGINT,
  "status" TEXT DEFAULT 'planned',
  "start_time" TEXT,
  "end_time" TEXT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_ot_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_ot_assignments FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_ot_assignments_id_seq FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS ix_hrp_ot_assignments_employee_id ON public.hrp_ot_assignments ("employee_id");
CREATE INDEX IF NOT EXISTS ix_hrp_ot_assignments_work_date ON public.hrp_ot_assignments ("work_date");
CREATE INDEX IF NOT EXISTS ix_hrp_ot_assignments_status ON public.hrp_ot_assignments ("status");

COMMIT;
