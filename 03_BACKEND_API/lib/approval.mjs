// Approval chain for employee requests (leave, OT).
//  - Office staff (incl. HR, accountants)  -> Trưởng phòng of the same department
//  - Production workers                    -> Quản đốc of the same workshop
//  - Trưởng phòng / Quản đốc / Ban Giám đốc -> Ban Giám đốc (another member when the requester is a director)
// Nobody approves their own request. HR and Admin never approve on their role alone. An absent approver can hand over
// approval only through a recorded delegation (who, to whom, from-to dates, reason) to a person of the same approver
// role (or the Board); the delegate then decides in the approver's place for that window.
export const APPROVER_ROLES = ['dept_head', 'foreman', 'director'];
const MANAGER_ROLES = ['dept_head', 'foreman', 'director'];

export function approverRoleFor(requester, employee) {
  if (MANAGER_ROLES.includes(requester?.role)) return 'director';
  return employee?.block === 'production' ? 'foreman' : 'dept_head';
}

const same = (a, b) => a != null && b != null && String(a) === String(b);
export const activeDelegation = (d, date) => d && !d.revoked_at && d.start_date <= date && d.end_date >= date;

/** Users who hold the approver position for this requester (not counting delegation). */
export function primaryApprovers({ employee, requester, users, emps }) {
  const role = approverRoleFor(requester, employee);
  const empOf = u => emps.find(e => same(e.id, u.employee_id));
  return users.filter(u => u.is_active !== false && !u.is_locked && empOf(u)?.status!=='resigned' && u.role === role && !same(u.employee_id, employee.id)
    && (role === 'director' || same(empOf(u)?.department_id, employee.department_id)));
}

/**
 * Decide whether `approver` may decide a request of `employee` dated `date`.
 * Returns {ok, via:'direct'|'delegation', delegator?, approver_role, reason?}.
 */
export function canDecide({ approver, employee, users, emps, date }) {
  const requester = users.find(u => same(u.employee_id, employee.id)) ?? null;
  const approver_role = approverRoleFor(requester, employee);
  if (same(approver.employee_id, employee.id)) return { ok: false, approver_role, reason: 'Không được tự phê duyệt đơn của chính mình' };
  if (['hr', 'admin', 'accountant'].includes(approver.role)) return { ok: false, approver_role, reason: 'Vai trò này không có quyền phê duyệt đơn' };
  const primary = primaryApprovers({ employee, requester, users, emps });
  if (primary.some(u => same(u.id, approver.id))) return { ok: true, via: 'direct', approver_role };
  const from = primary.find(u => (u.approval_delegations ?? []).some(d => same(d.to_user_id, approver.id) && activeDelegation(d, date)));
  if (from) return { ok: true, via: 'delegation', delegator: { id: from.id, username: from.username }, approver_role };
  const label = { dept_head: 'Trưởng phòng của nhân viên', foreman: 'Quản đốc phân xưởng của công nhân', director: 'Ban Giám đốc' }[approver_role];
  return { ok: false, approver_role, reason: `Đơn này do ${label} phê duyệt (hoặc người được ủy quyền hợp lệ)` };
}

/** Validate a new delegation from `delegator` to `delegate`. Throws a {status,message} via fail. */
export function delegationProblem({ delegator, delegate, start_date, end_date, reason }) {
  if (!APPROVER_ROLES.includes(delegator.role)) return 'Chỉ người có thẩm quyền phê duyệt mới được ủy quyền';
  if (!delegate || delegate.is_active === false || delegate.is_locked) return 'Người nhận ủy quyền không tồn tại hoặc bị khóa';
  if (same(delegate.id, delegator.id)) return 'Không tự ủy quyền cho chính mình';
  const allowed = delegator.role === 'director' ? ['director'] : [delegator.role, 'director'];
  if (!allowed.includes(delegate.role)) return 'Chỉ ủy quyền cho người cùng cấp quản lý hoặc Ban Giám đốc (không ủy quyền cho HR, Kế toán, Admin, nhân viên)';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(start_date)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(end_date)) || end_date < start_date) return 'Thời gian ủy quyền không hợp lệ';
  if (!String(reason ?? '').trim()) return 'Cần nêu lý do ủy quyền (ví dụ vắng mặt, công tác)';
  return null;
}
