# 07 — Xử lý sự cố thường gặp

## Mã lỗi API

- `502/500` ở `/api/health`: kiểm tra Supabase URI, quyền, cổng; xem Function logs.
- `503 schema_not_ready` ở `/api/health`: database chưa chạy đủ `install.sql`; trường `missing` liệt kê migration/thành phần còn thiếu (ví dụ `migration:005-regular-run-index`). Sao lưu rồi chạy lại `install.sql`.
- Lỗi `23505` khi chạy SQL cũ: không tự tạo lại chỉ mục "mỗi kỳ một bảng lương"; sao lưu rồi chạy `02_CO_SO_DU_LIEU/install.sql` hiện tại.
- `401`: tài khoản không tồn tại hoặc mật khẩu sai; demo không tự sinh nếu chưa seed/migrate.
- `403`: có thể là phân quyền RBAC đúng thiết kế; thử vai trò phù hợp.
- `404` ở trang con: kiểm tra Netlify `netlify.toml` và rule SPA.
- `npm ci` lỗi: Node/npm hoặc mạng; không dùng `npm audit fix --force` khi chưa kiểm thử.
- `422/409` khi khóa công, đổi ca, tính lương: đọc lý do nghiệp vụ trả về, không tự sửa thẳng DB.
- `409` khi chấm công/tính lương đồng thời: dữ liệu đã được ghi bởi thao tác khác — tải lại trang, không bấm lặp.

## Kiểm nghiệm tự động (`1_CHAY_KIEM_NGHIEM.bat`)

- **Không cài được Node.js:** máy không có winget → tải Node.js 22 LTS tại https://nodejs.org rồi chạy lại.
- **`npm install` lỗi:** kiểm tra Internet/proxy; lần đầu tải ~100 MB PostgreSQL nhúng.
- **Bước PostgreSQL thật lỗi khởi động:** nếu phần mềm diệt virus chặn `postgres.exe` thì cho phép riêng thư mục dự án (không tắt hẳn diệt virus), hoặc đặt dự án ở đường dẫn không dấu (ví dụ `C:\HRPayroll`). Windows Firewall hỏi quyền thì chọn Cancel cũng được (chỉ dùng 127.0.0.1).
- Gửi file `KET_QUA_KIEM_NGHIEM_*.zip` để được phân tích.

## Chấm công theo tháng và kỳ công

- Danh sách chấm công theo **tháng dương lịch** (từ ngày 01 đến hết tháng).
- Bảng **Kỳ công & khóa công** bên dưới vẫn dùng chu kỳ 26 tháng trước → 25 tháng này
  như đặc tả. Hai loại kỳ này có mục đích khác nhau.
- Nếu tháng mới chỉ có dữ liệu một ngày, việc chọn đúng tháng vẫn chỉ hiển thị
  bản ghi đã tồn tại, không tự tạo/chế ra ngày chấm công.

## Không xem được phiếu lương

- Đăng nhập tài khoản có mã nhân viên, ví dụ `nv010` hoặc `sx010`.
- Người dùng tự đặt PIN 6 chữ số bằng mật khẩu đăng nhập, hoặc nhập PIN đã đặt.
- Chỉ các kỳ `hrp_payroll_runs.status = 'published'` và có dòng trong
  `hrp_payslips` cho nhân viên đó mới xuất hiện. Script `04` (nếu được chạy
  thành công) tạo **phiếu lương Demo tháng 09/2026**, kỳ 10/2026 còn ở trạng thái
  chưa phát hành. Không dùng số liệu này để trả lương thật.
- Để kiểm tra dữ liệu Supabase an toàn, mở SQL Editor và chạy
  `02_CO_SO_DU_LIEU/checks/check_attendance_payslips.sql`.

## API phiếu lương chậm / 504 Gateway Timeout

**Bản sửa này tối ưu các truy vấn gây chậm, nhưng chưa chứng minh được nguyên nhân 504 trên Netlify của bạn.** Nếu lỗi còn xuất hiện, vào Netlify → Cloud compute → Functions → api → Function log, thử lại một lần, rồi xem lỗi mới nhất. Nếu có thông báo `password authentication failed`, `Connection terminated`, `connect ETIMEDOUT` thì phải sửa kết nối DB/ENV; không phải sửa PIN.

**Bảo mật:** Mật khẩu Supabase từng được chia sẻ trong chat; thay mật khẩu database và cập nhật ENV trước khi dùng dữ liệu thật. Xóa `HRPAYROLL_SETUP_KEY` khỏi Netlify sau khi seed xong và đảm bảo redeploy.

## Cập nhật web đang chạy mà trang vẫn cũ

Xem mục Deploys trên Netlify, chờ `Production deploy is live`, rồi tải lại bằng Ctrl+F5. Deploy mã nguồn không xóa dữ liệu Supabase. **Không** chạy script tạo demo khi DB đã có dữ liệu; chỉ chạy lại `install.sql` khi `/api/health` báo thiếu migration (sao lưu trước, xem Trường hợp B trong `03_HUONG_DAN_TRIEN_KHAI.md`).
