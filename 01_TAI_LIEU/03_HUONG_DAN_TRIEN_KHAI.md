# 03 — Hướng dẫn triển khai Netlify + Supabase

## Trước khi bắt đầu

**Bản demo/đồ án để kiểm thử nghiệp vụ.** Không sử dụng thông tin thật hoặc chi trả lương thật. Tải GitHub là **không cần thiết**: triển khai giao diện + Functions bằng Netlify CLI. Supabase là dịch vụ lưu database, không phải nơi chạy trang web.

Cần có Node.js 22+, tài khoản Netlify, project Supabase (nên tạo riêng cho demo), và một kết nối Internet ổn định. Mọi lệnh chạy trong thư mục gốc dự án có `package.json` ở gốc.

## Bước 1 — Chọn đường dữ liệu (rất quan trọng)

Tệp SQL duy nhất cần chạy là `02_CO_SO_DU_LIEU/install.sql`. Tệp này gộp theo thứ tự `schema/001_core.sql` … `schema/012_payroll_regular_run_index.sql`, chạy lại nhiều lần an toàn, **không xóa và không sửa dữ liệu**. Không chạy riêng lẻ các tệp trong `schema/` trừ khi được hướng dẫn. Không tự tạo lại chỉ mục cũ "mỗi kỳ một bảng lương": chỉ mục đó gây lỗi 23505 nếu database có bảng lương bổ sung lịch sử; `install.sql` dùng chỉ mục "mỗi kỳ một bảng lương **chính**".

**Trường hợp A — Database MỚI (trống).**
1. Supabase > SQL Editor > New query, dán toàn bộ `02_CO_SO_DU_LIEU/install.sql` > **Run**.
2. Chạy `02_CO_SO_DU_LIEU/checks/check_schema.sql` (chỉ đọc).
3. Sau khi triển khai Functions (bước 6), mở `/api/health`: phải trả HTTP 200, `schema_ready: true`, `schema_version: 005-regular-run-index`, `missing: []`.
4. Khởi tạo dữ liệu (bước 5). Dữ liệu khởi tạo bắt đầu từ **01/07/2026**: kỳ công đầu là 01/07–25/07/2026, kỳ sau 26/07–25/08/2026 và tiếp tục theo quy tắc 26–25.

**Trường hợp B — Database ĐANG CÓ DỮ LIỆU (cập nhật mã nguồn mới).**
1. **Sao lưu**: Supabase > Database > Backups (hoặc `pg_dump --format=custom --file=hrpayroll_sao_luu.dump "<URI>"`). Giữ bản sao ngoài Git.
2. **Chạy thử trên bản sao trước** (project Supabase phụ khôi phục từ bản sao lưu): dán `install.sql` > Run, **chạy lần thứ hai** để chắc chắn chạy lại không lỗi.
3. Trên bản sao, so sánh trước/sau: số tài khoản và `password_hash`/`payslip_pin_hash` của `hrp_users`, các kỳ `hrp_periods` đã khóa, `hrp_payroll_runs`/`hrp_payroll_items`/`hrp_payslips` đã phát hành (kể cả bảng lương bổ sung lịch sử). Truy vấn mẫu ở `checks/check_schema.sql` và `checks/check_lich_su.sql`.
4. Kiểm tra `SELECT version FROM hrp_schema_migrations` có đủ: `001-relational-core`, `002-published-payroll-guard`, `003-period-adjustments`, `004-locked-backfill-modules`, `005-regular-run-index`. Database cài từ mã nguồn trước đây có thể còn các dòng mã migration cũ; chúng vô hại và được giữ nguyên, nhưng **phải chạy lại `install.sql`** để ghi các mã hiện tại, nếu không `/api/health` trả 503.
5. Làm lại các bước 2–4 trên database chính. **Không chạy seed/tạo demo** trên database có dữ liệu; mọi bản ghi hiện hữu được giữ nguyên (kể cả dữ liệu trước 01/07/2026).
6. **Chế độ giờ làm của hồ sơ đã có:** hồ sơ chưa có chế độ hiển thị "Chờ xác nhận". HR mở từng hồ sơ trong Quản lý nhân sự > Chi tiết > "Chế độ giờ làm" và chọn:
   - Theo ngày: mặc định cho hồ sơ toàn thời gian.
   - Theo tuần: chọn khi công ty áp dụng lịch theo tuần, và phải ghi căn cứ.

   Có thể đặt hàng loạt qua `PUT /api/employees/{id}/work-regime`. Trước khi xác nhận xong, dòng OT ngày thường của hồ sơ đó ở trạng thái chờ rà soát miễn thuế (tiền vẫn trả đủ), và bảng lương chưa trình duyệt được.
7. **Bảng lương chưa phát hành:** Kế toán mở màn hình Tính lương. Nếu có thẻ "Dữ liệu đầu vào đã thay đổi" thì bấm "Tính lại các dòng thay đổi" (bảng bị từ chối thì "Mở lại để đối soát" trước). Quyết định miễn thuế không lưu danh sách cảnh báo đã xét sẽ quay về "Chờ rà soát" và cần quyết định lại. Bảng đã phát hành không bị tính lại.
8. `/api/health` trả HTTP 503 `schema_not_ready` kèm danh sách `missing` nếu database chưa chạy đủ migration; trả 200 `schema_ready: true` sau khi nâng cấp xong.

Bộ kiểm thử đã diễn tập đúng các bước này trên PostgreSQL 17: database mới chạy `install.sql` hai lần; bản sao database theo schema cũ có dữ liệu và bảng lương bổ sung lịch sử chạy `install.sql` hai lần, so sánh tài khoản, mật khẩu, PIN, kỳ khóa, bảng lương và phiếu lương (`05_KIEM_THU/19_nang_cap_csdl_cu.mjs`, mục M11–M16).

## Bước 2 — Lấy URI Supabase (không gửi URI cho ChatGPT)

Trên Supabase chọn **Connect → Transaction pooler**. URI thường có dạng `postgresql://postgres.<project-ref>:<password>@<region>.pooler.supabase.com:6543/postgres`. Mật khẩu database chứa ký tự đặc biệt phải được URL-encode. Không đặt URI trong frontend, file txt chia sẻ hay GitHub.

## Bước 3 — Cài và liên kết Netlify CLI trên Windows

Mở PowerShell tại thư mục gốc:

```powershell
node -v
npm -v
npm install -g netlify-cli
netlify login
netlify link
```

Nếu chưa có site: chạy `netlify sites:create` rồi `netlify link`. Site demo đang chạy của nhóm (`hethongquanlynv.netlify.app`) liên kết bằng `netlify link --id 38bd0222-3106-4f77-af4d-b78103be2659`. Kiểm tra bằng `netlify status` trước khi deploy, bảo đảm đang chọn đúng site.

## Bước 4 — ENV trên Netlify

Vào **Netlify → website → Project configuration → Environment variables**. Tạo (mẫu đầy đủ ở `.env.example` thư mục gốc):

| Biến | Giá trị | Bảo mật |
|---|---|---|
| `SUPABASE_DATABASE_URL` | URI ở bước 2 (transaction pooler) | Chỉ server-side Functions |
| `HRPAYROLL_JWT_SECRET` | Chuỗi bí mật >=32 ký tự | Chỉ Functions |
| `HRPAYROLL_DEVICE_MODE` | `simulated` (tùy chọn, bật thiết bị/GPS mô phỏng; kèm `HRPAYROLL_GPS_SITES`, `HRPAYROLL_TRUSTED_WIFI`) | Chỉ Functions; để trống ở môi trường thật |

Tạo secret trong PowerShell: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Nếu khởi tạo demo bằng script local, **không cần `HRPAYROLL_SETUP_KEY`**. Chỉ dùng khóa này nếu cần bật endpoint setup từ xa; phải xóa sau khi dùng.

Trong `04_FRONTEND_WEB/.env.example` để `VITE_API_BASE_URL=` trống. Không tạo biến `VITE_SUPABASE_DATABASE_URL` vì sẽ làm lộ mật khẩu DB trong browser.

## Bước 5 — Cài thư viện, test và khởi tạo dữ liệu

Tại thư mục gốc dự án:

```powershell
npm install
npm run setup:frontend
npm run qa      # hoặc nhấp đúp 1_CHAY_KIEM_NGHIEM.bat
```

**Nếu Supabase mới:** chạy `powershell -ExecutionPolicy Bypass -File .\06_CONG_CU\tao_du_lieu_demo.ps1`. Script hỏi xác nhận `DEMO` và URI bí mật, sau đó tạo 200 nhân viên, 15 tài khoản và dữ liệu theo kỳ từ 01/07/2026 (kỳ 07/2026 bắt đầu 01/07) đến hôm qua. Nó từ chối nếu đã có tài khoản. Chỉ chạy khi database trống.

Kiểm tra số bản ghi với `checks/check_schema.sql` trong Supabase SQL Editor.

**Database đã có dữ liệu:** làm theo Trường hợp B ở Bước 1 (chỉ `install.sql`, chạy thử trên bản sao trước).

## Bước 6 — Build và triển khai Netlify, không GitHub

**Triển khai bản thử trước host chính:** `netlify deploy --no-build` (không `--prod`) tạo đường link bản thử nối tới database bản sao; kiểm tra `/api/health`, đăng nhập và tra cứu theo vai trò (bước 7) rồi mới `--prod` lên host chính.


```powershell
npm run build
netlify deploy --prod --no-build
```

Đây là lệnh từ thư mục gốc: Netlify lấy `04_FRONTEND_WEB/dist`, đóng gói `03_BACKEND_API`, xử lý `/api/*` qua Netlify Functions. Không kéo riêng `dist` lên Netlify Drop vì API sẽ bị thiếu.

Có thể chạy `2_TRIEN_KHAI_NETLIFY.bat` sau khi `netlify link` và ENV đã cấu hình.

## Bước 7 — Kiểm tra đường link hoạt động

Mở `https://TEN-SITE.netlify.app/api/health`. Kết quả mong đợi: HTTP 200, `status: ok`, `mode: relational`, `schema_ready: true`, `schema_version: 005-regular-run-index`, `missing: []`. HTTP 503 `schema_not_ready` nghĩa là database chưa chạy đủ `install.sql` (xem danh sách `missing`). Nếu lỗi, mở **Netlify → Logs → Functions → api**, kiểm tra `SUPABASE_DATABASE_URL`, SQL và trạng thái deploy.

Mở `https://TEN-SITE.netlify.app/login`, dùng tài khoản demo trong `01_TAI_LIEU/05_TAI_KHOAN_DEMO.md`. Kiểm tra đặc biệt: Admin không thấy dữ liệu lương; NV chỉ thấy bản thân; Kế toán không thể tính lương trước khi khóa công; Ban Giám đốc phải duyệt trước khi phát hành phiếu. Sau đó chạy kiểm thử các vai trò theo `01_TAI_LIEU/06_KIEM_THU_VA_NGHIEM_THU.md`.

## Bước 8 — Chạy local chỉ với một Terminal (tùy chọn)

```powershell
netlify dev
```

Mở `http://localhost:8888`. Netlify Dev tự chạy frontend và Functions theo `[dev]` của `netlify.toml`. Muốn thử DB thực cần site đã liên kết và Netlify CLI có quyền đọc ENV, hoặc thiết lập biến server-only theo cách an toàn.

## Cập nhật code những lần sau

Mỗi lần sửa giao diện hoặc Functions, từ thư mục gốc chạy `npm run build` và `netlify deploy --prod --no-build`. Không chạy SQL hoặc tạo demo lại nếu database đã có dữ liệu. Khi mã nguồn mới có thay đổi schema, sao lưu rồi chạy lại `install.sql` theo Trường hợp B trước khi deploy Functions.

## Khi có lỗi

Xem `01_TAI_LIEU/07_XU_LY_SU_CO.md`.

## Giới hạn quan trọng

Bản này vẫn cần nghiệm thu thực tế các chính sách lương/thuế/bảo hiểm; kiểm thử tích hợp thiết bị FaceID, GPS/Wi-Fi; đồng bộ dữ liệu; kịch bản giao dịch đồng thời; sao lưu/phục hồi; phân quyền an ninh và hiệu năng. Không cam kết đáp ứng 5.000 lượt chấm công đồng thời hoặc sử dụng production khi chưa có kết quả kiểm thử.
