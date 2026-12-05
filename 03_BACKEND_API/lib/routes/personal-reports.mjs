import { personalAttendanceSummary } from '../db.mjs';
import { fail } from '../auth.mjs';

export default async function handle(ctx) {
 const { path, method, user, role }=ctx;
 // Employee-only report: identity comes from verified token, never a browser query parameter.
 if(path==='/reports/personal-attendance'&&method==='GET'){
  if(!['worker','office_staff'].includes(role))fail(403,'Chỉ dành cho nhân viên');
  if(!user.employee_id)fail(403,'Tài khoản chưa liên kết hồ sơ nhân viên');
  return personalAttendanceSummary(user.employee_id);
 }
}
