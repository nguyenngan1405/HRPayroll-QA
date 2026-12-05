# Kiểm kê chức năng thực tế từ mã nguồn RC1 mới nhất

- Vai trò phát hiện: 8 — admin, director, hr, accountant, dept_head, foreman, office_staff, worker
- Màn hình/page: 12 — Accounts, Attendance, Contracts, Dashboard, Employees, Leave, Login, Payroll, Policies, Profile, Reports, Shifts
- Component UI: 7
- Module API route: 16
- Path API tĩnh phát hiện: 70
- Bảng database khai báo: 26
- Button/field UI heuristic entries: 138

## Vai trò

- `admin`
- `director`
- `hr`
- `accountant`
- `dept_head`
- `foreman`
- `office_staff`
- `worker`

## Màn hình

- `Accounts` — `04_FRONTEND_WEB/src/pages/Accounts.tsx`
- `Attendance` — `04_FRONTEND_WEB/src/pages/Attendance.tsx`
- `Contracts` — `04_FRONTEND_WEB/src/pages/Contracts.tsx`
- `Dashboard` — `04_FRONTEND_WEB/src/pages/Dashboard.tsx`
- `Employees` — `04_FRONTEND_WEB/src/pages/Employees.tsx`
- `Leave` — `04_FRONTEND_WEB/src/pages/Leave.tsx`
- `Login` — `04_FRONTEND_WEB/src/pages/Login.tsx`
- `Payroll` — `04_FRONTEND_WEB/src/pages/Payroll.tsx`
- `Policies` — `04_FRONTEND_WEB/src/pages/Policies.tsx`
- `Profile` — `04_FRONTEND_WEB/src/pages/Profile.tsx`
- `Reports` — `04_FRONTEND_WEB/src/pages/Reports.tsx`
- `Shifts` — `04_FRONTEND_WEB/src/pages/Shifts.tsx`

## API paths

- `/accounts`
- `/accounts/audit-logs`
- `/accounts/roles`
- `/accounts/unlinked-employees`
- `/attendance`
- `/attendance/adjust`
- `/attendance/adjustments`
- `/attendance/channels`
- `/attendance/close-day`
- `/attendance/device-events`
- `/attendance/months`
- `/attendance/periods`
- `/attendance/periods/open`
- `/attendance/punch`
- `/attendance/summary`
- `/auth/change-password`
- `/auth/login`
- `/auth/me`
- `/auth/me/avatar`
- `/contracts`
- `/contracts/types`
- `/employees`
- `/employees/contracts/expiring`
- `/employees/contracts/scan`
- `/employees/departments`
- `/health`
- `/leave`
- `/leave-balance`
- `/leave-balance/init`
- `/leave-balance/recalculate`
- `/leave/delegations`
- `/notifications`
- `/overtime`
- `/overtime-assignments`
- `/payroll`
- `/payroll/adjustments`
- `/payroll/budgets`
- `/payroll/my-payslips`
- `/payroll/pin`
- `/payroll/pin/status`
- `/payroll/runs`
- `/payroll/tax-finalization`
- `/policies`
- `/policies/config`
- `/policies/legal-basis`
- `/policies/legal-reference`
- `/production-orders`
- `/reports/data-reconciliation`
- `/reports/departments`
- `/reports/overview`
- `/reports/personal-attendance`
- `/setup/bootstrap`
- `/shifts`
- `/shifts/`
- `/shifts/absent`
- `/shifts/assign-bulk`
- `/shifts/assign-parttime`
- `/shifts/availability`
- `/shifts/change-requests`
- `/shifts/devices`
- `/shifts/devices/sync`
- `/shifts/holidays`
- `/shifts/kips`
- `/shifts/registrations`
- `/shifts/rotation`
- `/shifts/schedule`
- `/staffing/`
- `/staffing/auto`
- `/staffing/coverage`
- `/staffing/requirements`

## Database tables

- `hrp_assignments`
- `hrp_attendance`
- `hrp_audit`
- `hrp_contracts`
- `hrp_departments`
- `hrp_employees`
- `hrp_holidays`
- `hrp_leave`
- `hrp_leave_balance`
- `hrp_notifications`
- `hrp_ot_assignments`
- `hrp_overtime`
- `hrp_payroll_adjustments`
- `hrp_payroll_items`
- `hrp_payroll_runs`
- `hrp_payslips`
- `hrp_period_adjustments`
- `hrp_periods`
- `hrp_policies`
- `hrp_production_orders`
- `hrp_registrations`
- `hrp_schema_migrations`
- `hrp_shift_changes`
- `hrp_shifts`
- `hrp_staffing`
- `hrp_users`

## UI controls detected

| File | Type | Label |
|---|---|---|
| 04_FRONTEND_WEB/src/pages/Accounts.tsx | button | setTab(id)} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${tab===id?'bg-blue-600 text-white': |
| 04_FRONTEND_WEB/src/pages/Accounts.tsx | button | {setTab('accounts');showForm('new');}} className="btn-primary"> Thêm tài khoản |
| 04_FRONTEND_WEB/src/pages/Accounts.tsx | button | showForm('edit',u)}> |
| 04_FRONTEND_WEB/src/pages/Accounts.tsx | button | showForm('password',u)}> |
| 04_FRONTEND_WEB/src/pages/Accounts.tsx | button | window.confirm(`${u.is_locked?'Mở khóa':'Khóa'} tài khoản ${u.username}?`)&&lock.mutate(u.id)}>{u.is_locked?'Mở khóa':'K |
| 04_FRONTEND_WEB/src/pages/Accounts.tsx | button | setMode(null)}> |
| 04_FRONTEND_WEB/src/pages/Accounts.tsx | button | setMode(null)} className="btn-outline">Hủy |
| 04_FRONTEND_WEB/src/pages/Accounts.tsx | button | {save.isPending?'Đang lưu...':'Lưu thay đổi'} |
| 04_FRONTEND_WEB/src/pages/Accounts.tsx | field | Tìm tên đăng nhập, họ tên... |
| 04_FRONTEND_WEB/src/pages/Attendance.tsx | button | punch.mutate("in")}>Check-in |
| 04_FRONTEND_WEB/src/pages/Attendance.tsx | button | punch.mutate("out")}>Check-out |
| 04_FRONTEND_WEB/src/pages/Attendance.tsx | button | { const filters=new URLSearchParams(selection); Object.entries({status,q,department:dept,kind}).forEach(([key,value]) => |
| 04_FRONTEND_WEB/src/pages/Attendance.tsx | button | confirm.mutate(p.id)}>Xác nhận bảng công |
| 04_FRONTEND_WEB/src/pages/Attendance.tsx | button | window.confirm("Khóa bảng công kỳ này? Sau khi khóa sẽ không sửa được theo luồng thông thường.") && lock.mutate(p.id)}>K |
| 04_FRONTEND_WEB/src/pages/Attendance.tsx | field | Cách xem chấm công |
| 04_FRONTEND_WEB/src/pages/Attendance.tsx | field | Tìm theo mã, tên... |
| 04_FRONTEND_WEB/src/pages/Attendance.tsx | field | Phòng ban |
| 04_FRONTEND_WEB/src/pages/Attendance.tsx | field | Loại hợp đồng |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | button | create.mutate()}>Kiểm tra & lưu hợp đồng |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | button | settle.mutate()}>Ước tính quyết toán |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | button | term.mutate()}>Xác nhận chấm dứt |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | button | setTf(null)}>Hủy |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | button | askRenew(c.id)}>Gia hạn |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | button | setTf({ id: c.id, employee_id: c.employee_id, contract_no: c.contract_no, initiated_by: "mutual", effective_date: "", no |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | field | Loại hồ sơ |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | field | Loại hợp đồng lao động |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | field | Số hợp đồng |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | field | Lý do chấm dứt (bắt buộc) |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | field | Căn cứ không cần báo trước (nếu có) |
| 04_FRONTEND_WEB/src/pages/Contracts.tsx | field | Tìm theo mã, tên... |
| 04_FRONTEND_WEB/src/pages/Dashboard.tsx | field | Kỳ báo cáo |
| 04_FRONTEND_WEB/src/pages/Dashboard.tsx | field | Phòng ban |
| 04_FRONTEND_WEB/src/pages/Employees.tsx | button | Lưu thay đổi |
| 04_FRONTEND_WEB/src/pages/Employees.tsx | button | {setError("");setAdding(true);}}> Thêm nhân viên |
| 04_FRONTEND_WEB/src/pages/Employees.tsx | button | setChosen(`${x.year}-${x.month}`)}>{String(x.month).padStart(2,'0')}/{x.year} |
| 04_FRONTEND_WEB/src/pages/Employees.tsx | button | setAdding(false)}> |
| 04_FRONTEND_WEB/src/pages/Employees.tsx | button | setAdding(false)}>Hủy |
| 04_FRONTEND_WEB/src/pages/Employees.tsx | button | {create.isPending?'Đang lưu...':'Lưu nhân viên'} |
| 04_FRONTEND_WEB/src/pages/Employees.tsx | field | Chế độ giờ làm |
| 04_FRONTEND_WEB/src/pages/Employees.tsx | field | Tìm mã, tên, email... |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | mkOrder.mutate()}>Tạo lệnh |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | create.mutate()}>Phân công ({codes.length}) |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | cancel.mutate(a.id)}>Hủy |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | recalc.mutate()}>Tính lại theo luật |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | open.mutate()}>Mở quỹ phép năm {year + 1} |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | add.mutate()}>Ủy quyền |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | revoke.mutate(d.id)}>Thu hồi |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | create.mutate()}>Gửi đơn |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | decide.mutate({ path: `/leave/${r.id}/decision`, approve: true })}>Duyệt |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | decide.mutate({ path: `/leave/${r.id}/decision`, approve: false })}>Từ chối |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | decide.mutate({ path: `/overtime/${o.id}/decision`, approve: true })}>Duyệt |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | button | decide.mutate({ path: `/overtime/${o.id}/decision`, approve: false })}>Từ chối |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Mã lệnh |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Ngày sản xuất |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Ngày tăng ca |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Giờ bắt đầu tăng ca |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Giờ kết thúc tăng ca |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Lệnh sản xuất |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Lý do tăng ca |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Tìm mã hoặc tên |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Tài khoản nhận |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Từ ngày |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Đến ngày |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Lý do (công tác, nghỉ phép...) |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Loại đơn |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Từ ngày |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Đến ngày |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Loại giải trình |
| 04_FRONTEND_WEB/src/pages/Leave.tsx | field | Nhập lý do |
| 04_FRONTEND_WEB/src/pages/Login.tsx | button | setShowPassword((current) => !current)} aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"} aria-pressed={showPa |
| 04_FRONTEND_WEB/src/pages/Login.tsx | button | {submitting ? "Đang xác thực..." : "Đăng nhập"} {!submitting && } |
| 04_FRONTEND_WEB/src/pages/Login.tsx | field | Nhập tên đăng nhập |
| 04_FRONTEND_WEB/src/pages/Login.tsx | field | Nhập mật khẩu |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | tryPin(needNew)}> {pinBusy ? "Đang kiểm tra..." : needNew ? "Đặt PIN và xem phiếu lương" : "Xem phiếu lương"} |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | { setResetPin(!resetPin); setPinMsg(""); setPwd(""); }}> {resetPin ? "Dùng PIN cũ" : "Quên PIN? Đặt lại bằng mật khẩu"} |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | { setUnlocked(null); setPin(""); qc.removeQueries({ queryKey: ["my-payslips", user?.id] }); }}>Khóa phiếu lương |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | act.mutate({ path: "/payroll/runs", body: { year: p.year, month: p.month, payment_date: payDate \|\| p.end } })}>Tính lươn |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | act.mutate({ path: `/payroll/runs/${cur}/add-missing` })}>Bổ sung nhân viên còn thiếu |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | act.mutate({ path: `/payroll/runs/${cur}/reopen`, body: { note: window.prompt("Ghi chú khi mở lại (không bắt buộc):") ?? |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | act.mutate({ path: `/payroll/runs/${cur}/submit` })}>Gửi duyệt |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | act.mutate({ path: `/payroll/runs/${cur}/publish` })}>Phát hành phiếu lương |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | act.mutate({ path: `/payroll/runs/${cur}/decision`, body: { approve: true } })}>Duyệt bảng lương |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | act.mutate({ path: `/payroll/runs/${cur}/decision`, body: { approve: false, note: window.prompt("Lý do từ chối:") ?? ""  |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | Xác nhận chi trả |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | { setRid(r.id); setPage(1); setSel(null); setDept(""); setKind(""); setWorkType(""); setOnlyOvertime(false); }} classNam |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | act.mutate({ path: `/payroll/runs/${cur}/recalculate` })}>Tính lại các dòng thay đổi |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | decideLine(l, "exempt")}>Miễn thuế |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | decideLine(l, "taxable")}>Chịu thuế |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | { downloadCsv(`/payroll/runs/${cur}`, new URLSearchParams({q, department_name: dept, kind, work_type: workType, with_ove |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | attendance.refetch()}>Thử lại |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | button | { event.stopPropagation(); setSel(i); }}>{i.code} |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | field | Nhập 6 chữ số |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | field | Mật khẩu đăng nhập hiện tại |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | field | Mã hoặc tên nhân viên |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | field | Phòng ban |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | field | Loại hợp đồng |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | field | Hồ sơ khác |
| 04_FRONTEND_WEB/src/pages/Payroll.tsx | field | Hình thức làm việc |
| 04_FRONTEND_WEB/src/pages/Policies.tsx | button | r.refetch()}>Tải lại chính sách |
| 04_FRONTEND_WEB/src/pages/Policies.tsx | button | ask(`/policies/insurance/${i.id}/verify`)}>Xác minh |
| 04_FRONTEND_WEB/src/pages/Policies.tsx | button | ask(`/policies/tax/${t.id}/verify`)}>Xác minh |
| 04_FRONTEND_WEB/src/pages/Profile.tsx | button | {m.isPending?"Đang lưu...":"Cập nhật mật khẩu"} |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | rot.mutate()}>Sinh lịch xoay 3 ca 4 kíp |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | sync.mutate()}>Đồng bộ thiết bị{devs.data ? ` (${devs.data.pending_sync} chờ)` : ""} |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | autoReq.mutate(false)}>Đề xuất cho bộ phận còn thiếu |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | autoReq.mutate(true)}>Đề xuất lại toàn bộ |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | saveMin.mutate(r)}>Lưu |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | doBulk.mutate()}>Bố trí ({bulk.ids.length} người) |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | req.mutate()}>Gửi đơn |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | dec.mutate({ id: r.id, approve: true })}>Duyệt |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | dec.mutate({ id: r.id, approve: false })}>Từ chối |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | register.mutate()}>Gửi đăng ký ({regForm.dates.length} ngày) |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | assignPt.mutate()}>Xếp lịch ({pt.ids.length} người) |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | decReg.mutate({ id: r.id, approve: true })}>Duyệt |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | decReg.mutate({ id: r.id, approve: false })}>Từ chối |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | button | addHol.mutate()}>Thêm ngày lễ |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | field | Lý do |
| 04_FRONTEND_WEB/src/pages/Shifts.tsx | field | Tên ngày lễ |
| 04_FRONTEND_WEB/src/components/Layout.tsx | button | setOpen(false)}/>} setOpen(false)}> HRPayroll . WORKFORCE MANAGEMENT setOpen(false)}> |
| 04_FRONTEND_WEB/src/components/Layout.tsx | button | setOpen(true)} aria-label="Mở menu"> |
| 04_FRONTEND_WEB/src/components/Layout.tsx | button | Tìm |
| 04_FRONTEND_WEB/src/components/Layout.tsx | button | setNotifications(!notifications)}> {unread>0&& {unread} } |
| 04_FRONTEND_WEB/src/components/Layout.tsx | button | setProfileMenu(!profileMenu)}> {user!.full_name} {user!.role_label} |
| 04_FRONTEND_WEB/src/components/Layout.tsx | button | {nav("/profile");setProfileMenu(false);}} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text- |
| 04_FRONTEND_WEB/src/components/Layout.tsx | button | Đăng xuất |
| 04_FRONTEND_WEB/src/components/Layout.tsx | field | Tìm kiếm nhân sự... |
| 04_FRONTEND_WEB/src/components/PageErrorBoundary.tsx | button | this.setState({ failed: false })}>Thử lại |
| 04_FRONTEND_WEB/src/components/PhotoUpload.tsx | button | input.current?.click()} className="group relative rounded-full focus-visible:outline focus-visible:outline-2 focus-visib |
| 04_FRONTEND_WEB/src/components/SimulatedChannels.tsx | button | Lấy vị trí hiện tại |
| 04_FRONTEND_WEB/src/components/SimulatedChannels.tsx | button | gpsPunch.mutate("in")}>Check-in GPS |
| 04_FRONTEND_WEB/src/components/SimulatedChannels.tsx | button | gpsPunch.mutate("out")}>Check-out GPS |
| 04_FRONTEND_WEB/src/components/SimulatedChannels.tsx | button | devPunch.mutate()}>Gửi sự kiện từ thiết bị mô phỏng |
| 04_FRONTEND_WEB/src/components/SimulatedChannels.tsx | field | BSSID Wi-Fi, ví dụ aa:bb:cc:dd:ee:01 (nhập tay – trình duyệt không đọc được Wi-Fi) |
| 04_FRONTEND_WEB/src/components/SimulatedChannels.tsx | field | Mã nhân viên (VD: NV012) |
| 04_FRONTEND_WEB/src/components/TaxInsuranceProfile.tsx | button | Lưu hồ sơ |
| 04_FRONTEND_WEB/src/components/ui.tsx | button | onPage(page - 1)}>‹ |
| 04_FRONTEND_WEB/src/components/ui.tsx | button | onPage(n)}>{n} |
| 04_FRONTEND_WEB/src/components/ui.tsx | button | = pages} onClick={() => onPage(page + 1)}>› |
