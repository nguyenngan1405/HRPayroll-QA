-- =============================================================================
-- HRPayroll · 002_organization.sql
-- Tổ chức và nhân sự
-- Phòng ban, hồ sơ nhân viên, tài khoản đăng nhập, hợp đồng lao động.
-- Bảng: hrp_departments, hrp_employees, hrp_users, hrp_contracts
-- Khóa ngoại khai báo tại 007_foreign_keys.sql.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- hrp_departments — Phòng ban / bộ phận (khối văn phòng, khối sản xuất)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_departments (
  id BIGSERIAL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "block" TEXT NOT NULL,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_departments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_departments FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_departments_id_seq FROM anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_departments_1 ON public.hrp_departments (name);

-- -----------------------------------------------------------------------------
-- hrp_employees — Hồ sơ nhân viên
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_employees (
  id BIGSERIAL PRIMARY KEY,
  "code" TEXT NOT NULL,
  "full_name" TEXT NOT NULL,
  "department_id" BIGINT NOT NULL,
  "department" TEXT,
  "block" TEXT NOT NULL,
  "gender" TEXT,
  "dob" DATE,
  "phone" TEXT,
  "email" TEXT,
  "position" TEXT,
  "hired_on" DATE,
  "status" TEXT NOT NULL DEFAULT 'active',
  "work_type" TEXT,
  "base_salary" NUMERIC(18,2) DEFAULT 0,
  "insurance_salary" NUMERIC(18,2) DEFAULT 0,
  "dependents" INTEGER DEFAULT 0,
  "avatar_url" TEXT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_employees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_employees FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_employees_id_seq FROM anon, authenticated;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_employees_1') THEN ALTER TABLE public.hrp_employees ADD CONSTRAINT ck_hrp_employees_1 CHECK (status IN ('active','resigned','suspended','on_leave')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_employees_2') THEN ALTER TABLE public.hrp_employees ADD CONSTRAINT ck_hrp_employees_2 CHECK (base_salary >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_employees_3') THEN ALTER TABLE public.hrp_employees ADD CONSTRAINT ck_hrp_employees_3 CHECK (insurance_salary >= 0); END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_employees_1 ON public.hrp_employees (code);
CREATE INDEX IF NOT EXISTS ix_hrp_employees_department_id ON public.hrp_employees ("department_id");
CREATE INDEX IF NOT EXISTS ix_hrp_employees_status ON public.hrp_employees ("status");

-- -----------------------------------------------------------------------------
-- hrp_users — Tài khoản đăng nhập, vai trò, PIN phiếu lương
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_users (
  id BIGSERIAL PRIMARY KEY,
  "username" TEXT NOT NULL,
  "full_name" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "employee_id" BIGINT,
  "password_hash" TEXT NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "is_locked" BOOLEAN NOT NULL DEFAULT false,
  "avatar_url" TEXT,
  "failed_attempts" INTEGER DEFAULT 0,
  "locked_until" TIMESTAMPTZ,
  "last_login" TIMESTAMPTZ,
  "payslip_pin_hash" TEXT,
  "pin_attempts" INTEGER DEFAULT 0,
  "pin_locked_until" TIMESTAMPTZ,
  "token_version" INTEGER NOT NULL DEFAULT 0,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_users FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_users_id_seq FROM anon, authenticated;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_users_1') THEN ALTER TABLE public.hrp_users ADD CONSTRAINT ck_hrp_users_1 CHECK (role IN ('admin','director','hr','accountant','dept_head','foreman','office_staff','worker')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_users_2') THEN ALTER TABLE public.hrp_users ADD CONSTRAINT ck_hrp_users_2 CHECK (failed_attempts >= 0); END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_users_1 ON public.hrp_users (lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_users_2 ON public.hrp_users (employee_id);
CREATE INDEX IF NOT EXISTS ix_hrp_users_employee_id ON public.hrp_users ("employee_id");

-- -----------------------------------------------------------------------------
-- hrp_contracts — Hợp đồng lao động
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_contracts (
  id BIGSERIAL PRIMARY KEY,
  "employee_id" BIGINT NOT NULL,
  "contract_no" TEXT,
  "kind" TEXT NOT NULL,
  "start_date" DATE NOT NULL,
  "end_date" DATE,
  "salary" NUMERIC(18,2) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "terminated_on" DATE,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_contracts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_contracts FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_contracts_id_seq FROM anon, authenticated;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_contracts_1') THEN ALTER TABLE public.hrp_contracts ADD CONSTRAINT ck_hrp_contracts_1 CHECK (salary >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_contracts_2') THEN ALTER TABLE public.hrp_contracts ADD CONSTRAINT ck_hrp_contracts_2 CHECK (end_date IS NULL OR end_date >= start_date); END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_contracts_1 ON public.hrp_contracts (contract_no);
CREATE INDEX IF NOT EXISTS ix_hrp_contracts_employee_id ON public.hrp_contracts ("employee_id");
CREATE INDEX IF NOT EXISTS ix_hrp_contracts_status ON public.hrp_contracts ("status");

COMMIT;
