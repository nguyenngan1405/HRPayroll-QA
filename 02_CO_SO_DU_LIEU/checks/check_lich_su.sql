-- Read-only coverage report, including months without any period or payroll.
WITH months AS (SELECT d::date AS month_start FROM generate_series(date '2026-01-01', date_trunc('month', current_timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'), interval '1 month') d),
periods AS (SELECT m.month_start,p.id,p.start,p."end",p.status,p.year,p.month FROM months m LEFT JOIN hrp_periods p ON p.year=extract(year from m.month_start) AND p.month=extract(month from m.month_start))
SELECT p.month_start,p.status,
 (SELECT count(*) FROM hrp_attendance a WHERE a.work_date BETWEEN p.start AND p."end") AS attendance_rows,
 (SELECT count(*) FROM hrp_assignments a WHERE a.work_date BETWEEN p.start AND p."end") AS assignments,
 (SELECT count(*) FROM hrp_leave l WHERE l.start_date<=p."end" AND l.end_date>=p.start) AS leave_requests,
 (SELECT count(*) FROM hrp_overtime o WHERE o.work_date BETWEEN p.start AND p."end") AS overtime_requests,
 (SELECT count(*) FROM hrp_shift_changes c WHERE c.work_date BETWEEN p.start AND p."end") AS shift_changes,
 (SELECT count(*) FROM hrp_payroll_items i JOIN hrp_payroll_runs r ON r.id=i.run_id WHERE r.year=p.year AND r.month=p.month AND r.status='published') AS published_items,
 (SELECT count(*) FROM hrp_payslips s JOIN hrp_payroll_runs r ON r.id=s.run_id WHERE r.year=p.year AND r.month=p.month AND r.status='published') AS published_slips
FROM periods p ORDER BY p.month_start;
-- Employees with paid attendance but no published payroll item in a closed period.
SELECT DISTINCT p.year,p.month,a.employee_id FROM hrp_periods p JOIN hrp_attendance a ON a.work_date BETWEEN p.start AND p."end"
WHERE p.status='locked' AND a.work_day>0 AND NOT EXISTS (SELECT 1 FROM hrp_payroll_runs r JOIN hrp_payroll_items i ON i.run_id=r.id WHERE r.year=p.year AND r.month=p.month AND r.status='published' AND i.employee_id=a.employee_id) ORDER BY 1,2,3;
