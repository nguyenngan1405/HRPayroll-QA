# 06 — Kiểm thử và nghiệm thu

## Cách chạy

**Cách 1 (khuyên dùng):** nhấp đúp `1_CHAY_KIEM_NGHIEM.bat` ở thư mục gốc. Script `06_CONG_CU/kiem_nghiem_tu_dong.ps1` sẽ:
1. Cài Node.js 22 LTS bằng winget nếu thiếu (chọn **Yes** khi Windows hỏi quyền).
2. `npm install` (backend + PostgreSQL 17 nhúng, ~100 MB lần đầu) và cài thư viện giao diện.
3. Chạy `05_KIEM_THU/chay_tat_ca.mjs` (2–5 phút). PostgreSQL tạm chỉ nghe `127.0.0.1`, tự xóa khi xong. Nếu Docker đang chạy sẵn thì dùng container `postgres:17`. **Không cần cài Docker.**
4. In bảng kết quả, tạo `KET_QUA_KIEM_NGHIEM_<thời gian>.zip` (gửi file này khi cần hỗ trợ).

**Cách 2:** `npm install`, `npm run setup:frontend`, `npm run qa`. Kết quả ở `qa-results/summary.json` và `qa-results/run.log`.

Chạy riêng: `npm run test:offline`, `npm run test:srs`, `npm run test:realdb`, `npm run test:payroll-regression`.

## Thứ tự các bước kiểm thử

| # | Bước | File | Ý nghĩa |
|---|---|---|---|
| 1 | Cú pháp backend | (trong `chay_tat_ca.mjs`) | `node --check` mọi file `03_BACKEND_API` |
| 2 | Đơn vị + nghiệp vụ mock + 88 phân quyền | `01`–`04a` | Cấu trúc SQL, công thức lương, adapter DB, quy trình khóa công → lương → duyệt → phiếu, 8 vai trò |
| 3 | Hồi quy lương | `05` | 5 phép thử lương độc lập |
| 4 | Nghiệm thu SRS sửa đổi | `06` | 55 ca: S01…S45 + ca âm tính (S01b–e, S02b–e, S03b, S41b) |
| 5 | Bộ 45 ca gốc (tham chiếu) | `tham_chieu/` | Ghi INFO, kỳ vọng 41/45 (S01–S03 thiết bị thật, S41 dữ liệu trống) |
| 6 | Build giao diện | `04_FRONTEND_WEB` | `tsc --noEmit` + `vite build` |
| 7 | PostgreSQL 17 thật | `07`, `07a` | Nạp `install.sql` (2 lần, kiểm tra chạy lại an toàn) + migration + `checks/check_schema.sql`, chạy lại bước 2 và 4 trên DB thật, ràng buộc G01–G06 |

## Kết quả

Kết quả chạy đầy đủ gần nhất nằm trong `01_KET_QUA_KIEM_THU.md`. Chạy lại `npm run test:all` để tạo báo cáo HTML `qa-results/index.html` trên máy.

Ràng buộc trên DB thật: G01/G02 audit không sửa/xóa được; G03 10 lượt chấm công đồng thời → 1 bản ghi, còn lại 409; G04 duyệt đồng thời một đơn → trừ phép 1 lần; G05 không sửa được công kỳ đã khóa; G06 tính lương đồng thời → 1 bảng lương chính; G07 duyệt OT đồng thời → một quyết định; G08 role `anon`/`authenticated` của Supabase không đọc/ghi trực tiếp bảng HRPayroll.

## Chưa kiểm chứng (NOT_VERIFIED) — cần môi trường thật hoặc người duyệt

- [ ] Xác nhận pháp lý đầy đủ chính sách lương/thuế/BHXH 2026 và các ca biên
- [ ] Supabase thật: cập nhật database đang có theo Trường hợp B (thử trên bản sao trước)
- [ ] Deploy Netlify và kiểm tra `/api/health` qua HTTPS
- [ ] Đối chiếu đề bài/thang điểm chính thức của giảng viên
- [ ] Tải 5.000 lượt chấm công đồng thời, uptime, RPO/RTO
- [ ] Mã hóa dữ liệu phiếu lương, kiểm toán bảo mật, ảnh chụp before/after của mọi audit
- [x] Thiết bị FaceID/vân tay/GPS thật: **ngoài phạm vi** (mô phỏng) — cần giảng viên đồng ý, xem `02_THAY_DOI_PHAM_VI.md`

Không sửa trạng thái kiểm thử bằng tay để được PASS. Các test giữ kỳ vọng FAIL khi chức năng chưa đúng.
