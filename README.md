# HRPayroll

Hệ thống quản lý nhân sự, chấm công và tính lương cho doanh nghiệp có khối văn phòng và khối sản xuất: hồ sơ nhân viên, hợp đồng, phân ca, chấm công, đơn từ, làm thêm giờ, khóa công, chính sách thuế/bảo hiểm, bảng lương, phiếu lương điện tử, báo cáo và nhật ký. Dữ liệu dự án bắt đầu từ 01/07/2026.

**Quy trình lương:** khóa công → tính lương → đối soát công, OT, phụ cấp, thuế, bảo hiểm → trình duyệt (Kế toán) → Ban Giám đốc duyệt → Kế toán phát hành → chi trả theo bảng đã duyệt. Bảng lương nháp có thể bổ sung nhân viên còn thiếu, tính lại các dòng lệch dữ liệu và rà soát miễn thuế OT/làm đêm; bảng bị từ chối được Kế toán mở lại để đối soát. Bảng đã phát hành không bị sửa.

Đây là sản phẩm đồ án: không dùng để chi trả lương thật khi các phiên bản chính sách thuế/bảo hiểm chưa được người có thẩm quyền xác minh trong hệ thống. Kết quả kiểm thử và quy tắc nghiệp vụ: [Kết quả kiểm thử](01_TAI_LIEU/01_KET_QUA_KIEM_THU.md). Tài liệu đặc tả (SRS, User Story, mô hình hóa) trong `01_TAI_LIEU/Word/`.

## Cấu trúc dự án

| Thư mục | Nội dung |
|---|---|
| `01_TAI_LIEU/` | Kết quả kiểm thử, hướng dẫn triển khai, dữ liệu demo, xử lý sự cố, bản đồ chức năng và ba tài liệu Word |
| `02_CO_SO_DU_LIEU/` | Schema PostgreSQL theo nghiệp vụ (`schema/`), `install.sql`, migration tùy chọn và truy vấn kiểm tra |
| `03_BACKEND_API/` | API Netlify Functions, phân quyền, tính lương, thuế, bảo hiểm |
| `04_FRONTEND_WEB/` | Giao diện React/Vite |
| `05_KIEM_THU/` | Bộ kiểm thử và dữ liệu tham chiếu cho diễn tập nâng cấp database |
| `06_CONG_CU/` | Chạy cục bộ, tạo dữ liệu demo, gộp schema, kiểm tra cấu hình Netlify |

Ở thư mục gốc: `netlify.toml` cấu hình triển khai, `.env.example` mô tả biến môi trường, `package-lock.json` cố định phiên bản thư viện. Các tệp `.bat` dùng trên Windows: `1_CHAY_KIEM_NGHIEM.bat` (kiểm nghiệm nhanh), `TEST_ALL.bat` (toàn bộ kiểm thử), `2_TRIEN_KHAI_NETLIFY.bat` (triển khai), `3_CHAY_WEB_TREN_MAY.bat` (chạy trên máy).

## Chạy demo trên máy

Cài Node.js từ 22 trở lên. Trong thư mục chứa tệp này, chạy:

```sh
npm ci
npm ci --prefix 04_FRONTEND_WEB
npm start
```

Trình chạy bật PostgreSQL 17 cục bộ, tạo schema và nạp dữ liệu lần đầu. Mở [ứng dụng](http://localhost:8888) và [kiểm tra API](http://localhost:8888/api/health). Dừng bằng Ctrl+C. Cơ sở dữ liệu cục bộ lưu trong `.du-lieu-local/`. `npm run reset:local` xóa cơ sở dữ liệu demo cục bộ trước khi tạo lại, chỉ dùng khi không cần giữ dữ liệu đó.

| Vai trò | Tài khoản mẫu | Luồng sử dụng |
|---|---|---|
| Nhân viên văn phòng | `nv010` | Chấm công theo tháng hoặc kỳ 26–25, đặt PIN để mở phiếu lương đã phát hành |
| Công nhân | `sx010` | Xem công, lịch phân ca và phiếu lương cá nhân |
| HR | `hr1` | Hồ sơ, hợp đồng và cảnh báo hợp đồng, quỹ phép năm, theo dõi đơn nghỉ (không duyệt), khóa kỳ công |
| Kế toán | `acc1` | Tính lương kỳ đã khóa, đối soát, rà soát miễn thuế, xác minh chính sách, trình duyệt; **phát hành** bảng lương đã được duyệt và chi trả, xuất CSV |
| Giám đốc | `ceo1` | **Duyệt hoặc từ chối** bảng lương (không phát hành), duyệt đơn của Trưởng phòng/Quản đốc, xem phần bảo hiểm doanh nghiệp |
| Quản trị | `admin` | Quản lý tài khoản, xem nhật ký; không duyệt và không xem dữ liệu nghiệp vụ |

Mật khẩu chỉ dùng cho demo là `Demo@12345678`. Danh sách tài khoản còn lại có trong [Tài khoản demo](01_TAI_LIEU/05_TAI_KHOAN_DEMO.md). Các kênh FaceID, vân tay và GPS/Wi-Fi trong bản demo dùng dữ liệu mô phỏng.

## Dữ liệu

- `02_CO_SO_DU_LIEU/install.sql` cài các bảng, khóa, RLS và trigger; chạy lại nhiều lần an toàn. Cài đặt trên PostgreSQL mới cần các role `anon` và `authenticated` mà Supabase cung cấp sẵn.
- Mọi lệnh sinh dữ liệu mẫu chỉ chạy khi `HRPAYROLL_ENVIRONMENT=demo` (riêng `npm start` tự đặt cho CSDL cục bộ của nó).
- `npm run seed:demo` nạp 200 nhân viên, 15 tài khoản và dữ liệu theo kỳ **từ 01/07/2026** (kỳ 07/2026: 01/07–25/07; kỳ 08/2026: 26/07–25/08; sau đó 26–25) trên cơ sở dữ liệu demo mới đã cài schema; các kỳ đã kết thúc được khóa và phát hành lương giả lập, kỳ hiện tại để mở. Mốc đổi được bằng `HRPAYROLL_PROJECT_START`. Tác vụ từ chối chạy lại khi đã có tài khoản.
- Với cơ sở dữ liệu đang có: sao lưu, chạy thử trên bản sao rồi chạy lại `install.sql` (xem [Hướng dẫn triển khai](01_TAI_LIEU/03_HUONG_DAN_TRIEN_KHAI.md), Trường hợp B). Không chạy seed vào cơ sở dữ liệu có sẵn; kỳ đã phát hành giữ nguyên.

## Kiểm thử

- Toàn bộ: `npm run test:all` (Windows: `TEST_ALL.bat`). Báo cáo tạo trong `qa-results/index.html`. Nếu không tải được Chromium của Playwright, đặt `HRP_CHROME_PATH` tới Chrome đã cài. Hướng dẫn chi tiết: [HUONG_DAN_AUTO_TEST.md](HUONG_DAN_AUTO_TEST.md).
- Theo nhóm: `npm run test:offline`, `npm run test:payroll-period`, `npm run test:business`, `npm run test:security`, `npm run test:srs`, `npm run test:realdb` (PostgreSQL 17 tạm), `npm run test:coverage`, `npm run test:mutation`, `npm run check:netlify`.
- `npm run qa` chạy kiểm nghiệm nhanh; runner trả mã lỗi nếu còn hạng mục chưa được nghiệm thu, kể cả khi các bài đã chạy đều đạt.

## Triển khai Netlify

Dùng thư mục này làm thư mục gốc của dự án. Netlify đọc `netlify.toml` để cài dependency frontend, build Vite và đóng gói API. Chỉ đặt `SUPABASE_DATABASE_URL` và `HRPAYROLL_JWT_SECRET` trong biến server của Netlify. Chi tiết: [Hướng dẫn triển khai](01_TAI_LIEU/03_HUONG_DAN_TRIEN_KHAI.md). Sau khi triển khai, `/api/health` phải trả HTTP 200 với `schema_ready: true`.
