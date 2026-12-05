-- =============================================================================
-- HRPayroll · install.sql
-- Tạo toàn bộ cơ sở dữ liệu (25 bảng nghiệp vụ, khóa ngoại, RLS, trigger) trong một lần chạy.
-- Dùng cho Supabase SQL Editor: dán toàn bộ file → Run. Chạy lại an toàn, không xóa dữ liệu.
-- FILE SINH TỰ ĐỘNG từ schema/001_core.sql … schema/013_production_team.sql — không sửa trực tiếp;
-- sửa file trong schema/ rồi chạy: npm run db:bundle
-- =============================================================================

-- =============================================================================
-- HRPayroll · 001_core.sql
-- Khởi tạo
-- Schema public và bảng theo dõi phiên bản CSDL.
-- Chạy đầu tiên. Chạy lại an toàn (CREATE ... IF NOT EXISTS).
-- =============================================================================
BEGIN;

CREATE SCHEMA IF NOT EXISTS public;

CREATE TABLE IF NOT EXISTS public.hrp_schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());

COMMIT;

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

-- =============================================================================
-- HRPayroll · 005_payroll.sql
-- Tiền lương
-- Chính sách lương/thuế/bảo hiểm theo ngày hiệu lực, bảng lương, chi tiết lương, phiếu lương, điều chỉnh lương.
-- Bảng: hrp_policies, hrp_payroll_runs, hrp_payroll_items, hrp_payslips, hrp_payroll_adjustments
-- Khóa ngoại khai báo tại 007_foreign_keys.sql.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- hrp_policies — Chính sách lương, thuế, bảo hiểm theo ngày hiệu lực
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_policies (
  id BIGSERIAL PRIMARY KEY,
  "kind" TEXT NOT NULL,
  "version" INTEGER,
  "effective_from" DATE,
  "is_verified" BOOLEAN DEFAULT false,
  "verified_by" BIGINT,
  "note" TEXT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_policies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_policies FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_policies_id_seq FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- hrp_payroll_runs — Bảng lương theo kỳ: tính → trình duyệt → duyệt → phát hành
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_payroll_runs (
  id BIGSERIAL PRIMARY KEY,
  "year" INTEGER NOT NULL,
  "month" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'calculated',
  "created_by" BIGINT,
  "approved_by" BIGINT,
  "approved_at" TIMESTAMPTZ,
  "budget" NUMERIC(18,2),
  "demo_estimate" BOOLEAN DEFAULT true,
  "decision_note" TEXT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_payroll_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_payroll_runs FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_payroll_runs_id_seq FROM anon, authenticated;
-- Mỗi kỳ chỉ có một bảng lương CHÍNH đang hiệu lực (không tính bảng đã bị từ chối); chặn tính lương trùng khi thao tác đồng thời.
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_payroll_runs_1') THEN ALTER TABLE public.hrp_payroll_runs ADD CONSTRAINT ck_hrp_payroll_runs_1 CHECK (month BETWEEN 1 AND 12); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_payroll_runs_2') THEN ALTER TABLE public.hrp_payroll_runs ADD CONSTRAINT ck_hrp_payroll_runs_2 CHECK (status IN ('calculated','pending_approval','approved','rejected','published')); END IF; END $$;
CREATE INDEX IF NOT EXISTS ix_hrp_payroll_runs_status ON public.hrp_payroll_runs ("status");
-- tạo thẳng chỉ mục ở dạng cuối cùng (chỉ bảng lương CHÍNH). Không tạo lại chỉ mục cũ "mỗi kỳ một bảng lương" vì
-- database đã có bảng lương bổ sung lịch sử (run_kind=supplement) sẽ lỗi 23505 khi chạy lại install.sql.
DROP INDEX IF EXISTS public.ux_hrp_payroll_runs_active_period;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_payroll_runs_active_regular_period ON public.hrp_payroll_runs (year, month)
  WHERE status <> 'rejected' AND COALESCE(extra->>'run_kind','regular') = 'regular';

-- -----------------------------------------------------------------------------
-- hrp_payroll_items — Chi tiết lương từng nhân viên trong bảng lương
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_payroll_items (
  id BIGSERIAL PRIMARY KEY,
  "run_id" BIGINT NOT NULL,
  "employee_id" BIGINT NOT NULL,
  "code" TEXT,
  "name" TEXT,
  "department" TEXT,
  "work_days" NUMERIC(8,2) DEFAULT 0,
  "ot_hours" NUMERIC(8,2) DEFAULT 0,
  "work_pay" NUMERIC(18,2) DEFAULT 0,
  "ot_pay" NUMERIC(18,2) DEFAULT 0,
  "allowance" NUMERIC(18,2) DEFAULT 0,
  "bonus" NUMERIC(18,2) DEFAULT 0,
  "gross" NUMERIC(18,2) DEFAULT 0,
  "bhxh" NUMERIC(18,2) DEFAULT 0,
  "bhyt" NUMERIC(18,2) DEFAULT 0,
  "bhtn" NUMERIC(18,2) DEFAULT 0,
  "tax" NUMERIC(18,2) DEFAULT 0,
  "other_deduction" NUMERIC(18,2) DEFAULT 0,
  "total_deduction" NUMERIC(18,2) DEFAULT 0,
  "net" NUMERIC(18,2) DEFAULT 0,
  "snapshot" JSONB DEFAULT '{}'::jsonb,
  "errors" JSONB DEFAULT '[]'::jsonb,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_payroll_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_payroll_items FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_payroll_items_id_seq FROM anon, authenticated;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_payroll_items_1') THEN ALTER TABLE public.hrp_payroll_items ADD CONSTRAINT ck_hrp_payroll_items_1 CHECK (gross >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hrp_payroll_items_2') THEN ALTER TABLE public.hrp_payroll_items ADD CONSTRAINT ck_hrp_payroll_items_2 CHECK (total_deduction >= 0); END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_payroll_items_1 ON public.hrp_payroll_items (run_id,employee_id);
CREATE INDEX IF NOT EXISTS ix_hrp_payroll_items_run_id ON public.hrp_payroll_items ("run_id");
CREATE INDEX IF NOT EXISTS ix_hrp_payroll_items_employee_id ON public.hrp_payroll_items ("employee_id");

-- -----------------------------------------------------------------------------
-- hrp_payslips — Phiếu lương điện tử đã phát hành
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_payslips (
  id BIGSERIAL PRIMARY KEY,
  "payroll_item_id" BIGINT NOT NULL,
  "employee_id" BIGINT NOT NULL,
  "run_id" BIGINT NOT NULL,
  "year" INTEGER NOT NULL,
  "month" INTEGER NOT NULL,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_payslips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_payslips FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_payslips_id_seq FROM anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrp_payslips_1 ON public.hrp_payslips (payroll_item_id);
CREATE INDEX IF NOT EXISTS ix_hrp_payslips_employee_id ON public.hrp_payslips ("employee_id");
CREATE INDEX IF NOT EXISTS ix_hrp_payslips_run_id ON public.hrp_payslips ("run_id");

-- -----------------------------------------------------------------------------
-- hrp_payroll_adjustments — Thưởng, phụ cấp, khấu trừ theo kỳ
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hrp_payroll_adjustments (
  id BIGSERIAL PRIMARY KEY,
  "employee_id" BIGINT NOT NULL,
  "created_by" BIGINT,
  "year" INTEGER,
  "month" INTEGER,
  "amount" NUMERIC(18,2),
  "kind" TEXT,
  "note" TEXT,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hrp_payroll_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrp_payroll_adjustments FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.hrp_payroll_adjustments_id_seq FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS ix_hrp_payroll_adjustments_employee_id ON public.hrp_payroll_adjustments ("employee_id");

COMMIT;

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

-- =============================================================================
-- HRPayroll · 007_foreign_keys.sql
-- Khóa ngoại
-- Quan hệ giữa các bảng; tách riêng để các bảng tạo được theo thứ tự bất kỳ.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- Tổ chức và nhân sự
-- -----------------------------------------------------------------------------
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_employees_department_id') THEN ALTER TABLE public.hrp_employees ADD CONSTRAINT fk_hrp_employees_department_id FOREIGN KEY ("department_id") REFERENCES public.hrp_departments(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_users_employee_id') THEN ALTER TABLE public.hrp_users ADD CONSTRAINT fk_hrp_users_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_contracts_employee_id') THEN ALTER TABLE public.hrp_contracts ADD CONSTRAINT fk_hrp_contracts_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;

-- -----------------------------------------------------------------------------
-- Lịch làm việc
-- -----------------------------------------------------------------------------
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_assignments_employee_id') THEN ALTER TABLE public.hrp_assignments ADD CONSTRAINT fk_hrp_assignments_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_assignments_shift_id') THEN ALTER TABLE public.hrp_assignments ADD CONSTRAINT fk_hrp_assignments_shift_id FOREIGN KEY ("shift_id") REFERENCES public.hrp_shifts(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_assignments_created_by') THEN ALTER TABLE public.hrp_assignments ADD CONSTRAINT fk_hrp_assignments_created_by FOREIGN KEY ("created_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_shift_changes_employee_id') THEN ALTER TABLE public.hrp_shift_changes ADD CONSTRAINT fk_hrp_shift_changes_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_shift_changes_requested_shift_id') THEN ALTER TABLE public.hrp_shift_changes ADD CONSTRAINT fk_hrp_shift_changes_requested_shift_id FOREIGN KEY ("requested_shift_id") REFERENCES public.hrp_shifts(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_shift_changes_approved_by') THEN ALTER TABLE public.hrp_shift_changes ADD CONSTRAINT fk_hrp_shift_changes_approved_by FOREIGN KEY ("approved_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_registrations_employee_id') THEN ALTER TABLE public.hrp_registrations ADD CONSTRAINT fk_hrp_registrations_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_registrations_department_id') THEN ALTER TABLE public.hrp_registrations ADD CONSTRAINT fk_hrp_registrations_department_id FOREIGN KEY ("department_id") REFERENCES public.hrp_departments(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_registrations_shift_id') THEN ALTER TABLE public.hrp_registrations ADD CONSTRAINT fk_hrp_registrations_shift_id FOREIGN KEY ("shift_id") REFERENCES public.hrp_shifts(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_registrations_approved_by') THEN ALTER TABLE public.hrp_registrations ADD CONSTRAINT fk_hrp_registrations_approved_by FOREIGN KEY ("approved_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_registrations_created_by') THEN ALTER TABLE public.hrp_registrations ADD CONSTRAINT fk_hrp_registrations_created_by FOREIGN KEY ("created_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_staffing_department_id') THEN ALTER TABLE public.hrp_staffing ADD CONSTRAINT fk_hrp_staffing_department_id FOREIGN KEY ("department_id") REFERENCES public.hrp_departments(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_staffing_created_by') THEN ALTER TABLE public.hrp_staffing ADD CONSTRAINT fk_hrp_staffing_created_by FOREIGN KEY ("created_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;

-- -----------------------------------------------------------------------------
-- Chấm công, nghỉ phép, tăng ca
-- -----------------------------------------------------------------------------
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_periods_locked_by') THEN ALTER TABLE public.hrp_periods ADD CONSTRAINT fk_hrp_periods_locked_by FOREIGN KEY ("locked_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_attendance_employee_id') THEN ALTER TABLE public.hrp_attendance ADD CONSTRAINT fk_hrp_attendance_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_leave_balance_employee_id') THEN ALTER TABLE public.hrp_leave_balance ADD CONSTRAINT fk_hrp_leave_balance_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_leave_employee_id') THEN ALTER TABLE public.hrp_leave ADD CONSTRAINT fk_hrp_leave_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_leave_approver_id') THEN ALTER TABLE public.hrp_leave ADD CONSTRAINT fk_hrp_leave_approver_id FOREIGN KEY ("approver_id") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_overtime_employee_id') THEN ALTER TABLE public.hrp_overtime ADD CONSTRAINT fk_hrp_overtime_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_overtime_approved_by') THEN ALTER TABLE public.hrp_overtime ADD CONSTRAINT fk_hrp_overtime_approved_by FOREIGN KEY ("approved_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_overtime_production_order_id') THEN ALTER TABLE public.hrp_overtime ADD CONSTRAINT fk_hrp_overtime_production_order_id FOREIGN KEY ("production_order_id") REFERENCES public.hrp_production_orders(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_overtime_assignment_id') THEN ALTER TABLE public.hrp_overtime ADD CONSTRAINT fk_hrp_overtime_assignment_id FOREIGN KEY ("assignment_id") REFERENCES public.hrp_ot_assignments(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_production_orders_department_id') THEN ALTER TABLE public.hrp_production_orders ADD CONSTRAINT fk_hrp_production_orders_department_id FOREIGN KEY ("department_id") REFERENCES public.hrp_departments(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_production_orders_created_by') THEN ALTER TABLE public.hrp_production_orders ADD CONSTRAINT fk_hrp_production_orders_created_by FOREIGN KEY ("created_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_ot_assignments_employee_id') THEN ALTER TABLE public.hrp_ot_assignments ADD CONSTRAINT fk_hrp_ot_assignments_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_ot_assignments_created_by') THEN ALTER TABLE public.hrp_ot_assignments ADD CONSTRAINT fk_hrp_ot_assignments_created_by FOREIGN KEY ("created_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;

-- -----------------------------------------------------------------------------
-- Tiền lương
-- -----------------------------------------------------------------------------
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_policies_verified_by') THEN ALTER TABLE public.hrp_policies ADD CONSTRAINT fk_hrp_policies_verified_by FOREIGN KEY ("verified_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_payroll_runs_created_by') THEN ALTER TABLE public.hrp_payroll_runs ADD CONSTRAINT fk_hrp_payroll_runs_created_by FOREIGN KEY ("created_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_payroll_runs_approved_by') THEN ALTER TABLE public.hrp_payroll_runs ADD CONSTRAINT fk_hrp_payroll_runs_approved_by FOREIGN KEY ("approved_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_payroll_items_run_id') THEN ALTER TABLE public.hrp_payroll_items ADD CONSTRAINT fk_hrp_payroll_items_run_id FOREIGN KEY ("run_id") REFERENCES public.hrp_payroll_runs(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_payroll_items_employee_id') THEN ALTER TABLE public.hrp_payroll_items ADD CONSTRAINT fk_hrp_payroll_items_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_payslips_payroll_item_id') THEN ALTER TABLE public.hrp_payslips ADD CONSTRAINT fk_hrp_payslips_payroll_item_id FOREIGN KEY ("payroll_item_id") REFERENCES public.hrp_payroll_items(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_payslips_employee_id') THEN ALTER TABLE public.hrp_payslips ADD CONSTRAINT fk_hrp_payslips_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_payslips_run_id') THEN ALTER TABLE public.hrp_payslips ADD CONSTRAINT fk_hrp_payslips_run_id FOREIGN KEY ("run_id") REFERENCES public.hrp_payroll_runs(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_payroll_adjustments_employee_id') THEN ALTER TABLE public.hrp_payroll_adjustments ADD CONSTRAINT fk_hrp_payroll_adjustments_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE RESTRICT; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_payroll_adjustments_created_by') THEN ALTER TABLE public.hrp_payroll_adjustments ADD CONSTRAINT fk_hrp_payroll_adjustments_created_by FOREIGN KEY ("created_by") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;

-- -----------------------------------------------------------------------------
-- Hệ thống
-- -----------------------------------------------------------------------------
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_notifications_user_id') THEN ALTER TABLE public.hrp_notifications ADD CONSTRAINT fk_hrp_notifications_user_id FOREIGN KEY ("user_id") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_notifications_employee_id') THEN ALTER TABLE public.hrp_notifications ADD CONSTRAINT fk_hrp_notifications_employee_id FOREIGN KEY ("employee_id") REFERENCES public.hrp_employees(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrp_audit_user_id') THEN ALTER TABLE public.hrp_audit ADD CONSTRAINT fk_hrp_audit_user_id FOREIGN KEY ("user_id") REFERENCES public.hrp_users(id) ON DELETE SET NULL; END IF; END $$;

COMMIT;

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

BEGIN;

CREATE OR REPLACE FUNCTION public.hrp_protect_published_payroll() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE run_ids bigint[];
BEGIN
  IF TG_TABLE_NAME = 'hrp_payroll_runs' THEN
    IF OLD.status = 'published' THEN
      RAISE EXCEPTION 'Bang luong da phat hanh' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF TG_OP = 'INSERT' THEN
      run_ids := ARRAY[NEW.run_id];
    ELSIF TG_OP = 'DELETE' THEN
      run_ids := ARRAY[OLD.run_id];
    ELSE
      run_ids := ARRAY[OLD.run_id, NEW.run_id];
    END IF;
    PERFORM id FROM public.hrp_payroll_runs WHERE id = ANY(run_ids) ORDER BY id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.hrp_payroll_runs WHERE id = ANY(run_ids) AND status = 'published') THEN
      IF TG_TABLE_NAME = 'hrp_payslips' AND TG_OP = 'INSERT' THEN
        IF EXISTS (SELECT 1 FROM public.hrp_payroll_items i JOIN public.hrp_payroll_runs r ON r.id=i.run_id
          WHERE i.id=NEW.payroll_item_id AND i.employee_id=NEW.employee_id AND i.run_id=NEW.run_id
            AND r.year=NEW.year AND r.month=NEW.month AND r.status='published') THEN
          RETURN NEW;
        END IF;
      END IF;
      RAISE EXCEPTION 'Bang luong da phat hanh' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

DROP TRIGGER IF EXISTS trg_hrp_protect_run ON public.hrp_payroll_runs;
CREATE TRIGGER trg_hrp_protect_run BEFORE UPDATE OR DELETE ON public.hrp_payroll_runs
FOR EACH ROW EXECUTE FUNCTION public.hrp_protect_published_payroll();

DROP TRIGGER IF EXISTS trg_hrp_protect_payroll_item ON public.hrp_payroll_items;
CREATE TRIGGER trg_hrp_protect_payroll_item BEFORE INSERT OR UPDATE OR DELETE ON public.hrp_payroll_items
FOR EACH ROW EXECUTE FUNCTION public.hrp_protect_published_payroll();

DROP TRIGGER IF EXISTS trg_hrp_protect_payslip ON public.hrp_payslips;
CREATE TRIGGER trg_hrp_protect_payslip BEFORE INSERT OR UPDATE OR DELETE ON public.hrp_payslips
FOR EACH ROW EXECUTE FUNCTION public.hrp_protect_published_payroll();

INSERT INTO public.hrp_schema_migrations(version) VALUES ('002-published-payroll-guard') ON CONFLICT DO NOTHING;
COMMIT;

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

-- RC7: non-destructive team lookup index; existing JSON data is retained.
BEGIN;
CREATE INDEX IF NOT EXISTS ix_hrp_employees_production_team ON public.hrp_employees (department_id, (extra->>'production_team')) WHERE block = 'production';
INSERT INTO public.hrp_schema_migrations(version) VALUES ('006-production-team') ON CONFLICT DO NOTHING;
COMMIT;
