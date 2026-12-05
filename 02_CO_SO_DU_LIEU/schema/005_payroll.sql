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
