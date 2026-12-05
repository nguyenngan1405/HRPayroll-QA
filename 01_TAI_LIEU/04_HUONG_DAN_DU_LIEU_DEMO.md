# 04 — Dữ liệu demo

Chạy `npm start` để hệ thống tạo dữ liệu tự động trên PostgreSQL cục bộ lần đầu. Với cơ sở dữ liệu demo riêng, chạy `02_CO_SO_DU_LIEU/install.sql` trước, đặt URI trong biến môi trường server `SUPABASE_DATABASE_URL` và chạy `npm run seed:demo`. Tác vụ chỉ chạy khi chưa có tài khoản.

Dữ liệu gồm 200 nhân viên và 15 tài khoản. **Dữ liệu dự án bắt đầu từ 01/07/2026** (đổi được bằng `HRPAYROLL_PROJECT_START`): không có kỳ, công hay lương trước ngày này; kỳ 7/2026 chạy 01/07–25/07, các kỳ sau từ ngày 26 tháng trước đến ngày 25.

- Các kỳ đã qua được khóa công và phát hành lương giả lập (số kỳ phụ thuộc ngày khởi tạo); kỳ hiện tại đang mở.
- Ngày lễ trong phạm vi: 01/09 + 02/09 (phương án doanh nghiệp chọn theo TB 9441/TB-BNV) và 24/11 Ngày Văn hóa Việt Nam (NQ 28/2026/QH16).
- Chính sách nạp sẵn là các phiên bản hiệu lực từ 01/07/2026, ở trạng thái **chưa xác minh** cho đến khi Kế toán bấm Xác minh.
- Hợp đồng: không xác định thời hạn, xác định thời hạn, thử việc riêng, ngắn hạn, không trọn thời gian trả theo giờ. Có nhân viên vào/nghỉ giữa năm, tăng lương giữa kỳ, người phụ thuộc, ca đêm, OT, nghỉ phép.
- Có 2 công nhân (SX131, SX132) cố ý để hợp đồng đã hết hạn mà hồ sơ vẫn "đang làm" để minh họa **Cảnh báo hợp đồng** (trang Hợp đồng, Dashboard HR).
- Tài khoản khớp phòng ban và chức danh: HR thuộc Phòng Nhân sự, Kế toán thuộc Phòng Kế toán, Trưởng phòng/Quản đốc quản lý phòng/xưởng của mình; Ban Giám đốc không có Trưởng phòng.
- Quản đốc cần **xếp lịch ca** (trang Ca làm việc → xoay ca) trước khi công nhân gửi đơn nghỉ cho các ngày tương lai.

Các bảng lương lịch sử dùng `calculatePeriodPayroll`, cùng điểm vào tính lương với API kế toán. Kỳ đã phát hành không được ghi đè.
