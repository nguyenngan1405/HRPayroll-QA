# 02 — Thay đổi phạm vi kiểm thử SRS

**Trạng thái:** cần giảng viên/nhóm xác nhận bằng văn bản trước khi nộp. Khi chưa xác nhận, bộ test gốc `05_KIEM_THU/tham_chieu/srs_45_ca_goc.mjs` (41/45) vẫn là căn cứ.

## 1. Lý do
| Ca gốc | Vấn đề | Quyết định |
|---|---|---|
| S01, S02, S03 | Đòi máy FaceID/vân tay và kênh GPS/Wi-Fi thật. Không thể đạt bằng code mà không làm giả. | Đổi FR-ATT-01, FR-ATT-02, FR-SHF-04, FR-INT-01 sang **kênh mô phỏng**. |
| S41 | Dùng bảng lương **trống**; mâu thuẫn với ca Q02 (bảng lương trống phải bị từ chối). Không code nào đạt cả hai. | Dữ liệu S41 dùng bảng lương **có dữ liệu**; thêm S41b kiểm tra bảng lương trống bị từ chối. |

## 2. Đề xuất sửa SRS (để đồng bộ tài liệu)
- **FR-ATT-01 (Must):** "Hệ thống tiếp nhận sự kiện check-in/out từ máy FaceID/Vân tay qua API. *Trong phạm vi đồ án, máy chấm công được mô phỏng*; hệ thống không thực hiện nhận diện sinh trắc học."
- **FR-ATT-02 (Should):** "Chấm công GPS kết hợp Wi-Fi cho Khối Văn phòng: kiểm tra vùng địa lý (geofence) và danh sách Wi-Fi tin cậy. *Trên web, BSSID Wi-Fi do người dùng nhập (mô phỏng)*; ứng dụng di động thật mới đọc được BSSID."
- **FR-SHF-04 / FR-INT-01 (Must):** "Lịch ca đã duyệt được đồng bộ tới thiết bị; *trong phạm vi đồ án, đồng bộ tới thiết bị mô phỏng*, có xác nhận (ack) và ghi Audit Log."
- **NFR-PERF-01:** không đo được (không có phần cứng) — ghi "ngoài phạm vi".

## 3. Hiện thực
- `03_BACKEND_API/lib/device-sim.mjs`: bật bằng `HRPAYROLL_DEVICE_MODE=simulated`; **mặc định tắt**.
- `POST /attendance/device-events` (quyền `device.ingest` – HR): `device_id`, `employee_code`, `kind`, `method` = face/fingerprint, `event_id`. Chống ghi trùng theo `event_id`. Dùng chung quy tắc khóa kỳ, ca, đi muộn, OT với chấm công web. Bản ghi có `source=device-sim:<method>`, `simulated=true`, ghi Audit.
- `POST /attendance/punch` với `channel:'gps'`: chỉ Khối Văn phòng; cần `lat`, `lng`, `accuracy_m ≤ 100`, `wifi_bssid` thuộc `HRPAYROLL_TRUSTED_WIFI`, trong bán kính `HRPAYROLL_GPS_SITES`. Ngoài vùng/Wi-Fi lạ → 403; thiếu dữ liệu → 422; chưa cấu hình → 409.
- `POST /shifts/devices/sync` (Quản đốc): gửi lịch đã duyệt 14 ngày của phạm vi quản lý tới 2 thiết bị mô phỏng, trả `ack-simulated`, ghi Audit `device.sync.simulated`.
- `GET /attendance/channels`; giao diện Chấm công có khung vàng **"CHẾ ĐỘ MÔ PHỎNG"**.
- Phê duyệt lương: bảng lương trống bị chặn ở bước trình duyệt và bước Ban Giám đốc duyệt.

## 4. Kết quả
- Bộ SRS sửa đổi: 45 mã gốc + 10 ca âm tính (S01b–e, S02b–e, S03b, S41b) = **55/55 PASS**, chạy cả trên dữ liệu giả lập và PostgreSQL thật.
- Bộ gốc (tham khảo): 41/45 — S01–S03, S41 FAIL đúng như phân tích ở mục 1.
