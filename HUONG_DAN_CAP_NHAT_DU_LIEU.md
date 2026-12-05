# Hướng dẫn dữ liệu demo và dữ liệu lịch sử

- Khởi tạo mới tạo dữ liệu theo ngày Việt Nam tại thời điểm chạy, **bắt đầu từ 01/07/2026** (`HRPAYROLL_PROJECT_START`, mặc định 2026-07-01). Kỳ đầu (07/2026) chạy 01/07–25/07/2026; kỳ 08/2026 chạy 26/07–25/08/2026, sau đó theo quy tắc 26–25. Không có công, ca, phép, OT hay bảng lương trước 01/07/2026; ngày vào làm, ngày ký hợp đồng và ngày hiệu lực văn bản vẫn là ngày thực tế.
- Kỳ đã qua ngày 25: tính lương bằng `calculatePeriodPayroll`, khóa công, phát hành phiếu demo. Kỳ hiện tại: chỉ tạo công/ca/phép/OT đến hôm qua, chưa phát hành lương.
- Database đang có tài khoản không tự thay đổi khi deploy. Muốn tạo database demo: dùng database mới, chạy `02_CO_SO_DU_LIEU/install.sql`, `npm ci`, đặt `SUPABASE_DATABASE_URL` trong terminal, `npm run seed:demo`. Sau đó cấu hình Netlify trỏ database mới. Không đưa URI vào Git.
- Công cụ `06_CONG_CU/cai_lai_du_lieu.ps1` xóa toàn bộ bảng HRPayroll và tài khoản/PIN: chỉ dùng trên database demo sau khi sao lưu và xác nhận không có dữ liệu thật.
- Kiểm tra số phiếu theo kỳ: `02_CO_SO_DU_LIEU/checks/check_attendance_payslips.sql`. Đăng nhập `nv010`, thiết lập PIN và xem phiếu từ kỳ 07/2026.

## Bổ sung kỳ trống trên database demo (không xóa dữ liệu)

Sao lưu database demo, ngừng truy cập web trong khi chạy. Không chạy trên dữ liệu thật. Trong PowerShell, sau khi đặt `SUPABASE_DATABASE_URL`:

```powershell
$env:HRPAYROLL_ALLOW_DEMO_BACKFILL='YES'
npm run seed:demo -- --extend
Remove-Item Env:HRPAYROLL_ALLOW_DEMO_BACKFILL
```

Kết quả `skipped` là kỳ đã có dữ liệu (kể cả kỳ chỉ có một phần). Không ghi đè phiếu lương đã phát hành; dòng thiếu trong bảng đã phát hành chỉ được báo trong `needsReview` để rà soát. Nếu database không có hợp đồng DEMO, lệnh từ chối. Chính sách hết hiệu lực sẽ chặn tính lương kỳ sau; hệ thống không tự tạo chính sách pháp luật.
