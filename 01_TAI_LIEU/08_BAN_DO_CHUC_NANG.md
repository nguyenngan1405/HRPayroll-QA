# Bản đồ chức năng ↔ mã nguồn

Mỗi dòng là một nhóm chức năng nghiệp vụ, theo thứ tự quy trình: **tài khoản → nhân sự → hợp đồng → ca → chấm công → đơn từ → tăng ca → khóa công → chính sách → lương → phiếu lương → báo cáo → nhật ký**.
Đường dẫn backend tính từ `03_BACKEND_API/lib/`, frontend tính từ `04_FRONTEND_WEB/src/`. Mã UC/US/FR/BR lấy từ tài liệu đặc tả `Word/SRS.docx`, `Word/UserStory.docx` và `Word/Mo_hinh_hoa.docx`.

| # | Chức năng | UC / US | Yêu cầu SRS | Backend (API) | Giao diện | Bảng CSDL (`hrp_*`) | Kiểm thử |
|---|---|---|---|---|---|---|---|
| 1 | Đăng nhập, tài khoản, phân quyền 8 vai trò | UC24 / US20 | FR-SEC-01/02, BR-26 | `routes/login.mjs`, `routes/accounts.mjs`, `routes/profile.mjs`, `auth.mjs`, `roles.mjs` | `pages/Login.tsx`, `pages/Accounts.tsx`, `pages/Profile.tsx` | users | 04, 04a (88 ca), S40, S43, S44 |
| 2 | Hồ sơ nhân viên, phòng ban | — | FR-HR-01, BR-01, BR-02 | `routes/employees.mjs` | `pages/Employees.tsx` | employees, departments | 04, S04, S43 |
| 3 | Hợp đồng lao động, cảnh báo hết hạn | UC14 / US18 | FR-HR-02/03, BR-28 | `routes/contracts.mjs`, `validation/contract.mjs` (`contractAlerts`, báo trước), `routes/employees.mjs` (`/contracts/expiring`) | `pages/Contracts.tsx`, `pages/Dashboard.tsx` | contracts | 04a, S36, S38, 40 |
| 4 | Lịch ca 3 ca 4 kíp, đổi ca, đồng bộ thiết bị (mô phỏng) | UC07, UC08, UC12, UC13 / US04, US05, US09, US10 | FR-SHF-01…06, BR-09…14 | `routes/shifts.mjs`, `device-sim.mjs` | `pages/Shifts.tsx` | shifts, assignments, shift_changes, holidays, registrations, staffing | S03, S03b, S09, S22 |
| 5 | Chấm công web, FaceID/vân tay & GPS/Wi‑Fi (mô phỏng) | UC01, UC02, UC03 / US01, US02, US03 | FR-ATT-01…07, BR-02…08 | `routes/attendance.mjs`, `calculations/work-time.mjs`, `device-sim.mjs` | `pages/Attendance.tsx`, `components/SimulatedChannels.tsx`, `components/PersonalAttendanceSummary.tsx` | attendance | S01–S02e, S04–S10, G03 |
| 6 | Đơn giải trình, nghỉ phép, quỹ phép | UC04, UC05, UC09 / US06, US07, US08 | FR-REQ-01…03, FR-TMS-02/03, BR-07, BR-18 | `routes/leave.mjs`, `approval.mjs` (chuỗi duyệt, ủy quyền) | `pages/Leave.tsx` | leave, leave_balance, users (ủy quyền) | S12–S19, G04, 40 |
| 7 | Tăng ca (OT), lệnh sản xuất | UC10 / US11 | FR-OT-01…03, BR-15…17 | `routes/overtime.mjs`, `routes/production.mjs` | `pages/Leave.tsx` (mục OT) | overtime, production_orders, ot_assignments | S11, S20, S21, S23, S33 |
| 8 | Xác nhận & khóa sổ công | UC11, UC15–UC17 / US12, US13 | FR-TMS-01/04, BR-20, BR-21, NFR-DATA-01 | `routes/attendance.mjs` (periods), `db.mjs` (`lockAttendancePeriod`), trigger SQL | `pages/Attendance.tsx` | periods (+ trigger khóa) | S18–S20, S24, G05 |
| 9 | Chính sách lương, thuế, bảo hiểm | UC18, UC20 / US19 | FR-PAY-03, BR-30, NFR-MAINT-01 | `routes/policies.mjs`, `payroll.mjs` (`selectEffectivePolicy`), `calculations/contract-rules.mjs` (tổng quan loại HĐ, công chuẩn) | `pages/Policies.tsx` | policies | S25, S28, S29, S39, 40 |
| 10 | Kế toán tính lương và trình duyệt, Ban Giám đốc duyệt, Kế toán phát hành | UC21, UC22 / US14, US16 | FR-PAY-01/02/04/05/07/08, BR-22…25 | `routes/payroll.mjs`, `payroll.mjs`, `calculations/wage.mjs`, `calculations/penalty.mjs` | `pages/Payroll.tsx` | payroll_runs, payroll_items, payroll_adjustments | 02, 05, S26, S30–S37, S41, S41b, S42, S45, G06 |
| 11 | Phiếu lương điện tử + PIN | UC06 / US15 | FR-PAY-06, NFR-SEC-02 | `routes/payslip.mjs` | `pages/Payroll.tsx` (phiếu của tôi) | payslips, users (PIN) | 04 |
| 12 | Báo cáo, dashboard, thông báo | UC19, UC23 / US17, US22 | FR-REP-01/02, FR-NOT-01, BR-29 | `routes/reports.mjs`, `routes/personal-reports.mjs` | `pages/Dashboard.tsx`, `pages/Reports.tsx`, `components/Layout.tsx` | notifications (đọc tổng hợp các bảng) | 04a |
| 13 | Nhật ký hệ thống (Audit Log) | UC25 / US21 | FR-SEC-03, BR-27, NFR-SEC-03 | `http-helpers.mjs` (`makeAudit`), `routes/accounts.mjs` (audit-logs) | `pages/Accounts.tsx` | audit (trigger cấm sửa/xóa) | S27, G01, G02 |

## Thành phần dùng chung

| File | Vai trò |
|---|---|
| `03_BACKEND_API/api.mjs` | Cổng vào HTTP: đọc JSON, xác thực, chuyển tới route theo đường dẫn `/api/...`, đổi lỗi DB (trùng/khóa) thành 409 |
| `lib/db.mjs`, `lib/schema.mjs` | Kết nối PostgreSQL, danh sách 24 bảng và kiểu cột được phép |
| `lib/http-helpers.mjs` | Phân trang, phạm vi dữ liệu theo vai trò, ghi audit |
| `lib/seed.mjs` | Dữ liệu demo 200 nhân viên / 15 tài khoản |
| `lib/validation/date.mjs` | Kiểm tra ngày hợp lệ |
| `04_FRONTEND_WEB/src/lib/` | Gọi API (`api.ts`), phiên đăng nhập (`auth.tsx`), định dạng (`format.ts`) |
| `04_FRONTEND_WEB/src/components/ui.tsx` | Thành phần giao diện chung (bảng, thẻ, phân trang) |
| `06_CONG_CU/cai_lai_du_lieu.ps1` | Xóa toàn bộ bảng `hrp_*` trên Supabase và cài lại CSDL + dữ liệu demo |
| `06_CONG_CU/chay_fullstack.mjs` | `npm start`: máy chủ local thay Netlify — `/api/*` gọi `03_BACKEND_API/api.mjs`, còn lại phục vụ `04_FRONTEND_WEB/dist` |

## Cơ sở dữ liệu (`02_CO_SO_DU_LIEU/`)

Chi tiết thứ tự chạy: `02_CO_SO_DU_LIEU/README.md`.

| File | Bảng / nội dung | Chức năng (bảng trên) |
|---|---|---|
| `schema/001_core.sql` | hrp_schema_migrations | — |
| `schema/002_organization.sql` | departments, employees, users, contracts | 1, 2, 3 |
| `schema/003_scheduling.sql` | shifts, assignments, shift_changes, holidays, registrations, staffing | 4 |
| `schema/004_attendance.sql` | periods, attendance, leave_balance, leave, overtime, production_orders, ot_assignments | 5, 6, 7, 8 |
| `schema/005_payroll.sql` | policies, payroll_runs, payroll_items, payslips, payroll_adjustments | 9, 10, 11 |
| `schema/006_system.sql` | notifications, audit | 12, 13 |
| `schema/007_foreign_keys.sql` | 42 khóa ngoại | — |
| `schema/008_triggers.sql` | Khóa sổ công, audit chỉ ghi thêm | 8, 13 |
| `install.sql` | Gộp 001 → 008 (sinh bằng `npm run db:bundle`) — dán 1 lần vào Supabase | — |
| `schema/012_payroll_regular_run_index.sql` (trong `install.sql`) | Mỗi kỳ một bảng lương chính; tương thích bảng bổ sung lịch sử (migration 20261127 đã ngừng dùng) | 10 |
| `03_BACKEND_API/lib/demo-history.mjs` | Dữ liệu demo | — |
| `checks/*.sql` | Truy vấn kiểm tra, chỉ đọc | — |

## Kiểm thử (`05_KIEM_THU/`)

| File | Nội dung |
|---|---|
| `chay_tat_ca.mjs` | Chạy toàn bộ theo thứ tự, ghi `qa-results/summary.json` |
| `01_cau_truc_csdl.test.mjs` | Cấu trúc SQL: 24 bảng, cột, RLS, trigger |
| `02_tinh_luong.test.mjs` | Công thức lương, thuế lũy tiến, OT |
| `03_adapter_csdl.test.mjs` | Lớp truy cập DB (driver giả lập) |
| `04_nghiep_vu_va_phan_quyen.test.mjs` + `04a_phan_quyen_88_ca.mjs` | Quy trình đầy đủ khóa công → tính lương → duyệt → phiếu lương; 88 ca phân quyền |
| `05_hoi_quy_tinh_luong.test.mjs` | 5 phép thử lương độc lập |
| `06_nghiem_thu_srs_55_ca.test.mjs` | Nghiệm thu SRS: 45 mã gốc + 10 ca âm tính (S01…S45) |
| `07_csdl_postgresql_that.test.mjs` + `07a_rang_buoc_va_dong_thoi.mjs` | Chạy 01, 04, 06 trên PostgreSQL 17 thật; ràng buộc DB và thao tác đồng thời (G01–G06) |
| `tham_chieu/srs_45_ca_goc.mjs` | Bộ 45 ca gốc trước khi đổi phạm vi, giữ để đối chứng (41/45, xem tài liệu 02) |
