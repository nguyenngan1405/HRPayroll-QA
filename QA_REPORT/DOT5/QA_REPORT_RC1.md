# QA_REPORT – HRPayroll V26 – Đợt 5 RC1

Ngày kiểm thử: 2026-12-05. Phiên bản bàn giao: RC1 đã sửa lỗi phạm vi quyết toán TNCN theo ngày thực trả. Không đặt tên FINAL.

## Kết luận

**RC1 chưa đạt nghiệm thu cuối cùng.** Không được phát hành như FINAL. Có bằng chứng tốt cho nhiều nghiệp vụ mock/offline, nhưng vẫn còn các hạng mục FAIL hoặc BLOCKED và các môi trường triển khai chưa được xác minh.

## Thay đổi mã nguồn đã thực hiện

Đã sửa `03_BACKEND_API/lib/routes/payroll.mjs`: endpoint `/payroll/tax-finalization` nay truyền vào bộ dòng lương đã lọc theo năm **ngày thực trả**, thay vì truyền toàn bộ dòng của các năm vào hàm quyết toán. Cách này giữ lại cả dòng từ run lịch sử, bao gồm supplementary run đã phát hành, nhưng không đưa thu nhập của năm khác vào quyết toán năm đang xem. Không sửa dòng lương đã phát hành và không tạo bảng lương bổ sung.

Nguyên nhân: API xác định đúng tập `lines` theo `payment_date` để lấy nhân viên nhưng trước đó truyền biến `lines` chưa lọc vào `finalizePIT`, làm working paper có thể cộng dòng ngoài năm. Test hồi quy `27_quy_trinh_bang_luong` và `33_bao_cao_phep_luong` đã chạy lại: **7/7 PASS**.

## Bằng chứng đã chạy trong phiên này

- Test hồi quy payroll/report sau sửa: 7/7 PASS.
- Bộ regression chọn lọc gồm payroll calculation, business regression, repair, RBAC, PIT, payroll workflow và reports: 29/29 PASS.
- Kiểm tra 88 ca RBAC mock từ fixture trước đó: 88 PASS/0 FAIL.
- Kiểm thử lương và nghiệp vụ trước đó trong QA report: có các nhóm PASS được giữ nguyên, nhưng không coi đó là thay thế cho PostgreSQL/E2E/deployment.

## Hạng mục chưa đạt hoặc bị chặn

- `npm run test:offline`: các kiểm tra mock đầu tiên PASS; nhóm cần `postgres` không chạy được trong môi trường do package installation không hoàn tất.
- Frontend build: BLOCKED vì dependency frontend chưa được cài; không đánh dấu PASS.
- PostgreSQL thật, migration/history, backup/restore: BLOCKED/NOT RUN.
- Playwright E2E 8 vai trò: BLOCKED vì frontend/PostgreSQL/browser chưa sẵn sàng.
- Coverage tối thiểu 95%: NOT VERIFIED; không dùng số liệu cũ để kết luận.
- Mutation testing: NOT VERIFIED/invalid khi baseline không đầy đủ; không công bố mutation score.
- Netlify/Supabase, post-deploy smoke, thiết bị và trình duyệt thật: NOT VERIFIED do cần môi trường/quyền truy cập.
- Một số test cũ trong QA report có FAIL, chủ yếu do package `postgres` thiếu trong lần chạy trước; các lỗi nghiệp vụ cần được tách riêng và chạy lại sau khi môi trường đầy đủ.

## Đối soát dữ liệu 200 nhân viên

Fixture/QA report trước đó ghi nhận phép tính hàm cho 200 nhân viên PASS, nhưng đây chưa phải bằng chứng đối soát toàn bộ trên PostgreSQL thật từ 01/07/2026 đến ngày hiện tại. Vì vậy trạng thái nghiệm thu của yêu cầu này là **NOT VERIFIED**, không phải PASS. Không tạo log chấm công hoặc xác nhận chi trả trong tương lai.

## Quy tắc phát hành

Chỉ được đổi tên thành FINAL sau khi mọi mục Critical/High đã có bằng chứng, các test FAIL đã được xử lý, PostgreSQL + frontend + Playwright + coverage + mutation được chạy trong môi trường sạch, và có xác nhận pháp lý/kế toán cho chính sách năm 2026.
