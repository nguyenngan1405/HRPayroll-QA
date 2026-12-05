// Canonical allowed relational tables and column types for the database adapter.
export const TABLES = {
  "departments": {
    "name": "TEXT",
    "block": "TEXT"
  },
  "employees": {
    "code": "TEXT",
    "full_name": "TEXT",
    "department_id": "BIGINT",
    "department": "TEXT",
    "block": "TEXT",
    "gender": "TEXT",
    "dob": "DATE",
    "phone": "TEXT",
    "email": "TEXT",
    "position": "TEXT",
    "hired_on": "DATE",
    "status": "TEXT",
    "work_type": "TEXT",
    "base_salary": "NUMERIC(18,2)",
    "insurance_salary": "NUMERIC(18,2)",
    "dependents": "INTEGER",
    "avatar_url": "TEXT"
  },
  "users": {
    "username": "TEXT",
    "full_name": "TEXT",
    "role": "TEXT",
    "employee_id": "BIGINT",
    "password_hash": "TEXT",
    "is_active": "BOOLEAN",
    "is_locked": "BOOLEAN",
    "avatar_url": "TEXT",
    "failed_attempts": "INTEGER",
    "locked_until": "TIMESTAMPTZ",
    "last_login": "TIMESTAMPTZ",
    "payslip_pin_hash": "TEXT",
    "pin_attempts": "INTEGER",
    "pin_locked_until": "TIMESTAMPTZ",
    "token_version": "INTEGER"
  },
  "contracts": {
    "employee_id": "BIGINT",
    "contract_no": "TEXT",
    "kind": "TEXT",
    "start_date": "DATE",
    "end_date": "DATE",
    "salary": "NUMERIC(18,2)",
    "status": "TEXT",
    "terminated_on": "DATE"
  },
  "shifts": {
    "code": "TEXT",
    "name": "TEXT",
    "start": "TEXT",
    "end": "TEXT",
    "crosses_midnight": "BOOLEAN",
    "break_minutes": "INTEGER",
    "block": "TEXT",
    "is_active": "BOOLEAN"
  },
  "periods": {
    "year": "INTEGER",
    "month": "INTEGER",
    "start": "DATE",
    "end": "DATE",
    "status": "TEXT",
    "confirmed_departments": "JSONB",
    "locked_by": "BIGINT",
    "locked_at": "TIMESTAMPTZ"
  },
  "assignments": {
    "employee_id": "BIGINT",
    "shift_id": "BIGINT",
    "work_date": "DATE",
    "kip": "TEXT",
    "created_by": "BIGINT"
  },
  "attendance": {
    "employee_id": "BIGINT",
    "work_date": "DATE",
    "shift": "TEXT",
    "check_in": "TEXT",
    "check_out": "TEXT",
    "worked_hours": "NUMERIC(10,2)",
    "late_minutes": "INTEGER",
    "late_level": "INTEGER",
    "work_day": "NUMERIC(5,2)",
    "deduction_day": "NUMERIC(5,2)",
    "status": "TEXT",
    "locked": "BOOLEAN",
    "source": "TEXT",
    "explained": "BOOLEAN",
    "note": "TEXT"
  },
  "leave_balance": {
    "employee_id": "BIGINT",
    "year": "INTEGER",
    "total": "NUMERIC(7,2)",
    "used": "NUMERIC(7,2)",
    "remaining": "NUMERIC(7,2)"
  },
  "leave": {
    "code": "TEXT",
    "employee_id": "BIGINT",
    "kind": "TEXT",
    "reason_type": "TEXT",
    "start_date": "DATE",
    "end_date": "DATE",
    "days": "NUMERIC(7,2)",
    "reason": "TEXT",
    "status": "TEXT",
    "approver_id": "BIGINT",
    "decided_at": "TIMESTAMPTZ",
    "decision_note": "TEXT"
  },
  "overtime": {
    "employee_id": "BIGINT",
    "work_date": "DATE",
    "minutes": "INTEGER",
    "night_minutes": "INTEGER",
    "day_type": "TEXT",
    "multiplier": "NUMERIC(6,2)",
    "status": "TEXT",
    "approved_by": "BIGINT",
    "decided_at": "TIMESTAMPTZ",
    "production_order_id": "BIGINT",
    "assignment_id": "BIGINT"
  },
  "production_orders": {
    "department_id": "BIGINT",
    "created_by": "BIGINT",
    "status": "TEXT",
    "work_date": "DATE",
    "start": "TEXT",
    "end": "TEXT",
    "name": "TEXT"
  },
  "ot_assignments": {
    "employee_id": "BIGINT",
    "work_date": "DATE",
    "created_by": "BIGINT",
    "status": "TEXT",
    "start_time": "TEXT",
    "end_time": "TEXT"
  },
  "shift_changes": {
    "code": "TEXT",
    "employee_id": "BIGINT",
    "work_date": "DATE",
    "current": "TEXT",
    "requested": "TEXT",
    "requested_shift_id": "BIGINT",
    "reason": "TEXT",
    "status": "TEXT",
    "approved_by": "BIGINT",
    "decided_at": "TIMESTAMPTZ"
  },
  "holidays": {
    "day": "DATE",
    "name": "TEXT",
    "kind": "TEXT"
  },
  "registrations": {
    "employee_id": "BIGINT",
    "work_date": "DATE",
    "department_id": "BIGINT",
    "shift_id": "BIGINT",
    "status": "TEXT",
    "approved_by": "BIGINT",
    "created_by": "BIGINT"
  },
  "staffing": {
    "department_id": "BIGINT",
    "min_staff": "INTEGER",
    "shift_code": "TEXT",
    "work_date": "DATE",
    "required": "INTEGER",
    "created_by": "BIGINT"
  },
  "policies": {
    "kind": "TEXT",
    "version": "INTEGER",
    "effective_from": "DATE",
    "is_verified": "BOOLEAN",
    "verified_by": "BIGINT",
    "note": "TEXT"
  },
  "payroll_runs": {
    "year": "INTEGER",
    "month": "INTEGER",
    "status": "TEXT",
    "created_by": "BIGINT",
    "approved_by": "BIGINT",
    "approved_at": "TIMESTAMPTZ",
    "budget": "NUMERIC(18,2)",
    "demo_estimate": "BOOLEAN",
    "decision_note": "TEXT"
  },
  "payroll_items": {
    "run_id": "BIGINT",
    "employee_id": "BIGINT",
    "code": "TEXT",
    "name": "TEXT",
    "department": "TEXT",
    "work_days": "NUMERIC(8,2)",
    "ot_hours": "NUMERIC(8,2)",
    "work_pay": "NUMERIC(18,2)",
    "ot_pay": "NUMERIC(18,2)",
    "allowance": "NUMERIC(18,2)",
    "bonus": "NUMERIC(18,2)",
    "gross": "NUMERIC(18,2)",
    "bhxh": "NUMERIC(18,2)",
    "bhyt": "NUMERIC(18,2)",
    "bhtn": "NUMERIC(18,2)",
    "tax": "NUMERIC(18,2)",
    "other_deduction": "NUMERIC(18,2)",
    "total_deduction": "NUMERIC(18,2)",
    "net": "NUMERIC(18,2)",
    "snapshot": "JSONB",
    "errors": "JSONB"
  },
  "payslips": {
    "payroll_item_id": "BIGINT",
    "employee_id": "BIGINT",
    "run_id": "BIGINT",
    "year": "INTEGER",
    "month": "INTEGER"
  },
  "payroll_adjustments": {
    "employee_id": "BIGINT",
    "created_by": "BIGINT",
    "year": "INTEGER",
    "month": "INTEGER",
    "amount": "NUMERIC(18,2)",
    "kind": "TEXT",
    "note": "TEXT"
  },
  "notifications": {
    "user_id": "BIGINT",
    "employee_id": "BIGINT",
    "kind": "TEXT",
    "title": "TEXT",
    "message": "TEXT",
    "status": "TEXT",
    "read_at": "TIMESTAMPTZ"
  },
  "audit": {
    "user_id": "BIGINT",
    "action": "TEXT",
    "target": "TEXT",
    "at": "TIMESTAMPTZ",
    "before_value": "JSONB",
    "after_value": "JSONB"
  },
  "period_adjustments": {
    "period_id": "BIGINT",
    "kind": "TEXT",
    "status": "TEXT",
    "reason": "TEXT",
    "evidence_ref": "TEXT",
    "payload": "JSONB",
    "requested_by": "BIGINT",
    "decided_by": "BIGINT",
    "decided_at": "TIMESTAMPTZ",
    "applied_at": "TIMESTAMPTZ"
  }
};
