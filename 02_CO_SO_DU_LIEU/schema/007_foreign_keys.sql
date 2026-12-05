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
