# 05 — Tài khoản demo (chỉ dùng để kiểm thử)

Tạo bằng `06_CONG_CU/tao_du_lieu_demo.ps1` (hoặc `POST /api/setup/bootstrap` với header `X-Setup-Key`).
**Mật khẩu chung:** `Demo@12345678` — không an toàn cho dữ liệu thật; đổi hoặc khóa trước khi dùng thật.

| Vai trò | Tài khoản | Ghi chú phạm vi |
|---|---|---|
| Quản trị hệ thống | `admin` | Quản lý tài khoản, xem audit; **không** xem công/lương |
| Ban Giám đốc | `ceo1` | Duyệt/từ chối bảng lương (không phát hành); duyệt đơn nghỉ/OT của Trưởng phòng, Quản đốc và thành viên Ban Giám đốc khác |
| Giám đốc tài chính | `cfo1` | Cùng quyền Ban Giám đốc (vai trò director) |
| Nhân sự (HR) | `hr1`, `hr2` | Hồ sơ, hợp đồng, cảnh báo hợp đồng, khóa sổ công, theo dõi đơn nghỉ (**không** duyệt), thiết bị mô phỏng |
| Kế toán | `acc1`, `acc2` | Chính sách (tổng quan loại hợp đồng, công chuẩn), tính lương, trình duyệt; phát hành bảng lương đã được Ban Giám đốc duyệt và chi trả |
| Trưởng phòng | `head1` (Hành chính), `head2` (Phó phòng Hành chính), `head3` (Kế toán), `head4` (Nhân sự, quản lý `nv010`) | Duyệt đơn/OT của nhân viên văn phòng trong phòng; ủy quyền khi vắng |
| Quản đốc | `fm1` (Phân xưởng 2), `fm2` (Phân xưởng 1, quản lý `sx010`) | Lịch ca, lệnh sản xuất, phân công tăng ca công nhân, duyệt đơn/OT công nhân trong xưởng |
| Nhân viên văn phòng | `nv010` | Chỉ thấy dữ liệu của mình; chấm công GPS mô phỏng |
| Công nhân sản xuất | `sx010` | Chỉ thấy dữ liệu của mình |

Đăng nhập: `https://<ten-site>.netlify.app` hoặc `http://localhost:8888` khi chạy `netlify dev`.

## Chuỗi duyệt đơn nghỉ phép / làm thêm giờ

| Người gửi | Người duyệt |
|---|---|
| Nhân viên văn phòng (kể cả HR, Kế toán) | Trưởng phòng của phòng đó |
| Công nhân sản xuất | Quản đốc của xưởng đó |
| Trưởng phòng, Quản đốc | Ban Giám đốc |
| Thành viên Ban Giám đốc | Thành viên Ban Giám đốc khác |

Không ai tự duyệt đơn của mình. HR, Kế toán, Admin không duyệt đơn. Khi vắng mặt, người duyệt ghi **ủy quyền** (trang Nghỉ phép & tăng ca) cho người cùng cấp hoặc Ban Giám đốc, có thời hạn và lý do; mọi thao tác duyệt, từ chối, ủy quyền, thu hồi đều lưu nhật ký.
