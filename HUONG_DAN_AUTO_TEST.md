# Hướng dẫn chạy kiểm thử tự động

Windows: cài Node.js 22 LTS, giải nén ZIP, nhấp đúp `TEST_ALL.bat`. Cần Internet lần đầu để tải thư viện npm và Chromium. Báo cáo mở tự động tại `qa-results/index.html`. Cài thủ công: `npm ci`; `npm ci --prefix 04_FRONTEND_WEB`; `npm run setup:browser`; sau đó `npm run test:all`. Khi không tải được Chromium: `set HRP_CHROME_PATH=C:\Program Files\Google\Chrome\Application\chrome.exe` trước khi chạy.

## Nội dung

- Nhóm 01–39 trong `05_KIEM_THU/`: cấu trúc CSDL, công thức lương, bộ điều hợp CSDL, nghiệp vụ và 88 ca phân quyền, hồi quy lương, nghiệm thu SRS 55 ca, bảo hiểm từng loại, thuế TNCN và quyết toán, nghiệp vụ mở rộng, bảo mật, API mở rộng và âm tính, đối soát dữ liệu, ca kíp, quy trình bảng lương, hợp đồng/tài khoản, kỳ công, chấm công với đồng hồ giả lập, lương tối thiểu vùng, báo cáo, đối chiếu pháp lý, phân quyền trường hồ sơ, miễn thuế OT, giới hạn làm thêm, đối soát tính lại, bảo hiểm doanh nghiệp và phiên bản chính sách.
- PostgreSQL 17 thật (DB01–DB27): các nhóm trên chạy lại trên CSDL thật, dữ liệu lịch sử 200 nhân viên, Playwright 15 tài khoản, hiệu năng, ma trận thiết bị mô phỏng, diễn tập nâng cấp database M01–M16, ràng buộc và đồng thời G01–G08.
- Build giao diện, kiểm tra cấu hình Netlify cục bộ, coverage (c8, toàn bộ `03_BACKEND_API`, ngưỡng 95% mỗi chỉ số, không loại trừ mã) và mutation testing.

## Ý nghĩa trạng thái

PASS = tiến trình test đã chạy và trả exit 0; FAIL = lỗi test/khởi động; BLOCKED = thiếu điều kiện; NOT_VERIFIED = cần môi trường thật hoặc người có thẩm quyền. Mã thoát khác 0 nếu còn bất kỳ trạng thái chưa đạt. Không coi kết quả unit test là xác minh pháp luật hoặc dữ liệu Supabase thật.

PostgreSQL dùng embedded-postgres, tạo cụm riêng và xóa sau khi chạy. Runner không nhận URL database ngoài. Playwright dùng API và frontend build cục bộ trên DB demo, không kết nối website thật. Ảnh lỗi lưu `qa-results/browser`; log từng nhóm và `real-db-results.json` trong `qa-results/`.

Để kiểm tra dữ liệu Supabase hiện tại, chạy truy vấn chỉ đọc `02_CO_SO_DU_LIEU/checks/check_lich_su.sql` trong SQL Editor. Không đưa URL hay mật khẩu database thật vào bộ test.
