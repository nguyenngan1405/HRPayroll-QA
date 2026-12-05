export default {
  "permissions": {
    "account.manage": [
      "admin"
    ],
    "audit.view": [
      "admin"
    ],
    "device.view": [
      "foreman",
      "hr"
    ],
    "device.sync": [
      "foreman"
    ],
    "device.ingest": [
      "hr"
    ],
    "employee.view": [
      "accountant",
      "dept_head",
      "director",
      "foreman",
      "hr"
    ],
    "employee.view_self": [
      "accountant",
      "dept_head",
      "director",
      "foreman",
      "hr",
      "office_staff",
      "worker"
    ],
    "employee.manage": [
      "hr"
    ],
    "contract.view": [
      "director",
      "hr"
    ],
    "contract.manage": [
      "hr"
    ],
    "contract.alerts": [
      "hr"
    ],
    "settlement.view": [
      "accountant",
      "director",
      "hr"
    ],
    "shift.view": [
      "accountant",
      "dept_head",
      "director",
      "foreman",
      "hr",
      "office_staff",
      "worker"
    ],
    "shift.assign": [
      "foreman"
    ],
    "shift.rotation": [
      "foreman"
    ],
    "shift.change_request": [
      "worker"
    ],
    "shift.change_approve": [
      "foreman"
    ],
    "holiday.manage": [
      "hr"
    ],
    "staffing.view": [
      "dept_head",
      "director",
      "foreman",
      "hr"
    ],
    "staffing.manage": [
      "director",
      "hr"
    ],
    "shift.register": [
      "office_staff"
    ],
    "shift.register_approve": [
      "dept_head"
    ],
    "shift.assign_parttime": [
      "dept_head"
    ],
    "availability.view": [
      "dept_head",
      "foreman"
    ],
    "attendance.view": [
      "accountant",
      "dept_head",
      "director",
      "foreman",
      "hr",
      "office_staff",
      "worker"
    ],
    "attendance.punch": [
      "accountant",
      "dept_head",
      "director",
      "foreman",
      "hr",
      "office_staff",
      "worker"
    ],
    "attendance.confirm": [
      "dept_head",
      "foreman"
    ],
    "attendance.adjust": [
      "hr"
    ],
    "attendance.adjust_approve": [
      "director"
    ],
    "attendance.lock": [
      "hr"
    ],
    "attendance.closeday": [
      "hr"
    ],
    "leave.create": [
      "accountant",
      "dept_head",
      "director",
      "foreman",
      "hr",
      "office_staff",
      "worker"
    ],
    "leave.approve": [
      "dept_head",
      "director",
      "foreman"
    ],
    "leave.delegate": [
      "dept_head",
      "director",
      "foreman"
    ],
    "leave.balance_manage": [
      "hr"
    ],
    "ot.view": [
      "accountant",
      "dept_head",
      "director",
      "foreman",
      "hr",
      "office_staff",
      "worker"
    ],
    "ot.approve": [
      "dept_head",
      "director",
      "foreman"
    ],
    "ot.assign": [
      "dept_head",
      "foreman"
    ],
    "production_order.manage": [
      "foreman"
    ],
    "payroll.view": [
      "accountant",
      "director"
    ],
    "payroll.calc": [
      "accountant"
    ],
    "payroll.submit": [
      "accountant"
    ],
    "payroll.approve": [
      "director"
    ],
    "payroll.publish": [
      "accountant"
    ],
    "payroll.budget": [
      "accountant",
      "director"
    ],
    "payroll.adjust": [
      "accountant"
    ],
    "payroll.adjust_view": [
      "accountant",
      "director",
      "hr"
    ],
    "payslip.view_self": [
      "accountant",
      "dept_head",
      "director",
      "foreman",
      "hr",
      "office_staff",
      "worker"
    ],
    "tax.profile": [
      "accountant",
      "hr"
    ],
    "tax.finalization": [
      "accountant",
      "director"
    ],
    "policy.view": [
      "accountant",
      "director",
      "hr"
    ],
    "policy.verify": [
      "accountant",
      "director"
    ],
    "config.manage": [
      "accountant",
      "hr"
    ],
    "report.view": [
      "accountant",
      "dept_head",
      "director",
      "foreman",
      "hr",
      "office_staff",
      "worker"
    ],
    "report.salary": [
      "accountant",
      "director",
      "hr"
    ]
  },
  "labels": {
    "admin": "System Admin",
    "director": "Ban Giám đốc",
    "hr": "HR C&B",
    "accountant": "Kế toán",
    "dept_head": "Trưởng phòng",
    "foreman": "Quản đốc",
    "office_staff": "Nhân viên VP",
    "worker": "Công nhân"
  }
};
