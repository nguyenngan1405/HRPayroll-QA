# 01 — Kết quả kiểm thử và quy tắc nghiệp vụ đã hiện thực

Ngày chạy gần nhất: 05/12/2026. Chạy lại bằng `npm run test:all` (Windows: `TEST_ALL.bat`); báo cáo HTML và log tạo trong `qa-results/`.

## 1. Kết quả tổng hợp

| Trạng thái | Số mục | Ghi chú |
|---|---|---|
| PASS | 111 | Nhóm kiểm thử 01–43, build giao diện, kiểm tra Netlify cục bộ, PostgreSQL 17 thật (gồm diễn tập nâng cấp database M01–M16), Playwright 15 tài khoản, ma trận thiết bị 35/35, mutation 99/99, coverage ≥ 95% |
| FAIL | 0 | |
| BLOCKED | 0 | |
| NOT_VERIFIED | 5 | Supabase thật, Netlify thật, kiểm thử tải trên website triển khai, thiết bị thật, Kế toán xác minh chính sách trong hệ thống |

PASS nghĩa là tiến trình kiểm thử đã chạy và trả mã 0; NOT_VERIFIED là hạng mục cần môi trường thật hoặc người có thẩm quyền, không được đánh dấu PASS bằng tay.

**Coverage** (c8, toàn bộ `03_BACKEND_API/**/*.mjs`, không loại trừ file, gộp cả lần chạy PostgreSQL thật): dòng 99,46%, nhánh 95,02%, hàm 98,54%, lệnh 99,46%. Ngưỡng 95% mỗi chỉ số.

**Mutation testing:** 99/99 mutant bị phát hiện. Mỗi mutant sửa một quy tắc nghiệp vụ trên bản sao tạm của mã nguồn; mutant "bị phát hiện" khi ít nhất một nhóm kiểm thử thất bại.

## 2. Quy trình lương

Khóa công → tính lương → đối soát (công, OT, phụ cấp, thuế, bảo hiểm) → trình duyệt (Kế toán) → Ban Giám đốc duyệt → Kế toán phát hành → chi trả theo bảng đã duyệt. Sai sót phải xử lý trước khi phát hành; bảng đã phát hành không bị sửa.

| Quy tắc | Hiện thực | Kiểm thử |
|---|---|---|
| Bổ sung nhân viên còn thiếu | Chỉ trên bảng lương **nháp** (`POST /payroll/runs/{id}/add-missing`); không có chức năng lập bảng lương bổ sung; bảng bổ sung lịch sử (nếu có) vẫn tra cứu được | 18, 27 |
| Dòng lương lệch dữ liệu hiện tại | Trước khi trình và khi duyệt, hệ thống tính lại từ dữ liệu hiện tại và so với dòng đã lưu: công, giờ OT, thu nhập, BH người lao động, BH doanh nghiệp đóng (BHXH, BHYT, BHTN, TNLĐ-BNN), thuế, thực nhận, phần miễn/chờ rà soát thuế và phiên bản chính sách. Dòng lệch phải "Tính lại các dòng thay đổi" (`POST /payroll/runs/{id}/recalculate`); danh sách lệch: `GET /payroll/runs/{id}/check` | 38, 39 |
| Bảng bị từ chối | Không trình lại trực tiếp; Kế toán "Mở lại để đối soát" (`POST /payroll/runs/{id}/reopen`), giữ lý do từ chối, ghi lịch sử chỉnh sửa | 27, 37, 38 |
| Chính sách chưa xác minh | Không trình và không duyệt được bảng dùng phiên bản thuế/bảo hiểm chưa xác minh. Phiên bản mới chỉ bị chặn tạo khi bảng đã duyệt/phát hành dùng phiên bản cũ | 14, 33, 39 |
| Rà soát miễn thuế OT và làm đêm | Mỗi dòng có trạng thái miễn / chịu thuế / chờ rà soát. Dòng có cảnh báo (vượt giới hạn, thiếu căn cứ phê duyệt, thiếu giờ vào/ra, công nhập tay) chờ Kế toán quyết định kèm căn cứ; quyết định lưu người, thời điểm, căn cứ và các cảnh báo đã xét. Cảnh báo mới đưa dòng về "Chờ rà soát". Tiền OT/làm đêm luôn trả đủ | 36, 37 |

## 3. Giới hạn làm thêm giờ

| Quy tắc | Căn cứ |
|---|---|
| Theo ngày (mặc định hồ sơ toàn thời gian mới): tối đa 8 giờ làm bình thường, làm thêm ≤ 50% số giờ đó (tối đa 4 giờ) | Điều 105 BLLĐ 2019; khoản 1 Điều 60 NĐ 145/2020 |
| Theo tuần (HR chọn theo lịch công ty, phải ghi căn cứ): giờ bình thường + làm thêm ≤ 12 giờ/ngày | khoản 2 Điều 60 NĐ 145/2020 |
| Không trọn thời gian: tổng ≤ 12 giờ/ngày | khoản 3 Điều 60 NĐ 145/2020 |
| Ngày nghỉ hằng tuần, lễ, Tết: làm thêm ≤ 12 giờ/ngày | khoản 4 Điều 60 NĐ 145/2020 |
| 40 giờ/tháng, 200 giờ/năm, cộng theo tháng/năm dương lịch của ngày làm thêm (kỳ công vẫn 26–25) | Điều 107 BLLĐ 2019 |
| Hồ sơ chưa xác nhận chế độ: dòng OT ngày thường chờ HR xác nhận | Quy trình nội bộ |

Vượt giới hạn chỉ cảnh báo, không giảm tiền làm thêm. Cùng một quy tắc dùng cho bảng lương, phân công OT và trang Chính sách. Kiểm thử: 36, 37, 39.

## 4. Thuế, bảo hiểm, dữ liệu

- Miễn toàn bộ tiền lương làm thêm/làm đêm trong phạm vi mức luật lao động (khoản 8 Điều 4 Luật 109/2025/QH15, Điều 26 NĐ 253/2026); phần trả vượt chịu thuế.
- Ủy quyền quyết toán khi thu nhập nơi khác bình quân ≤ 15 triệu/tháng (NĐ 253/2026 Điều 51, TT 89/2026 Điều 22); khấu trừ 10% theo ngưỡng ngày thực trả.
- Quy tắc 14 ngày tách theo BHXH, BHYT, BHTN; bảo hiểm tính theo tháng dương lịch, từng loại riêng.
- Ngày lễ gồm 24/11 Ngày Văn hóa Việt Nam (NQ 28/2026/QH16); phép năm 12/14/16 ngày theo đối tượng.
- Dữ liệu dự án bắt đầu 01/07/2026 (`HRPAYROLL_PROJECT_START`): kỳ đầu 01/07–25/07, sau đó 26–25.
- Danh mục căn cứ pháp lý của từng công thức: `03_BACKEND_API/lib/calculations/legal-basis.mjs` (API `/policies/legal-basis`). Cả 16 mục đã được đối chiếu (L01, L07, L12 bổ sung ngày 05/12/2026; L12 dẫn tới sửa: BHYT, BHTN theo hợp đồng đóng BHXH, công ty vẫn đóng TNLĐ-BNN khi BHXH đóng ở hợp đồng đầu tiên nơi khác). Phép năm đã tính theo tỷ lệ tháng làm việc (Điều 66 NĐ 145/2020). "Đã đối chiếu" không phải "đã xác minh": phiên bản chính sách chỉ được xác minh khi Kế toán bấm Xác minh trong hệ thống.
- Phân quyền trường hồ sơ nhân viên theo vai trò (danh sách trường được phép); thông tin thuế/bảo hiểm chỉ qua `/employees/{id}/tax-profile`.
- Dashboard: "Kỳ công đang mở · dd/mm–dd/mm" và "Ngày dữ liệu gần nhất"; nhãn, biểu đồ và thống kê dùng chung một mốc ngày (không tính dữ liệu sau hôm nay).

## 5. Duyệt đơn, hợp đồng, bảo hiểm đặc thù

| Quy tắc | Hiện thực | Kiểm thử |
|---|---|---|
| Chuỗi duyệt: văn phòng → Trưởng phòng; công nhân → Quản đốc; Trưởng phòng/Quản đốc → Ban Giám đốc; không tự duyệt; HR/Kế toán/Admin không duyệt | `lib/approval.mjs`; `/leave/{id}/decision`, `/overtime/{id}/decision` | 40 |
| Ủy quyền khi vắng mặt: người cùng cấp hoặc Ban Giám đốc, có thời hạn, lý do, thu hồi được; nhật ký | `/leave/delegations` | 40 |
| Sau khi duyệt: bảng công, số dư phép, lịch ca hiển thị ngày nghỉ, bảng lương đọc bảng công | `routes/leave.mjs`, `routes/shifts.mjs` | 40 |
| Cảnh báo hợp đồng 30 ngày trước khi hết hạn, hạn thông báo 15 ngày (khoản 1 Điều 45 BLLĐ) | `contractAlerts`, `/employees/contracts/expiring`, trang Hợp đồng, Dashboard HR | 40 |
| Hết hạn mà vẫn làm việc: hạn 30 ngày ký hợp đồng mới, quá hạn thì thành không xác định thời hạn (khoản 2 Điều 20) | như trên; cảnh báo trên phiếu lương | 40, 41 |
| Báo trước khi đơn phương chấm dứt: 45 / 30 / 3 ngày làm việc (Điều 35, 36) | `/contracts/{id}/terminate` | 40 |
| Người nước ngoài: BHXH khi HĐ từ đủ 12 tháng, trừ di chuyển nội bộ/đủ tuổi nghỉ hưu; không BHTN | `payroll.mjs` | 41 |
| HĐ trả theo giờ/ngày chưa ghi lương tháng đóng BH: tạm tính đơn giá × công chuẩn, cảnh báo | `payroll.mjs` | 41 |
| Công nhân hết hạn hợp đồng giữa kỳ: công chuẩn quy đổi theo thời hạn hợp đồng; tháng không còn hợp đồng không đóng bảo hiểm | `work-calendar.mjs`, `insurance-month.mjs` | 41 |
| Kế toán xem tổng quan loại hợp đồng (lương, BHXH, thuế từng loại) và công chuẩn để hưởng đủ lương cơ bản | `calculations/contract-rules.mjs`, trang Bảo hiểm & Thuế | 40, Playwright |

## 6. PostgreSQL thật (cục bộ)

Mỗi nhóm chạy trên một CSDL PostgreSQL 17 tạm, xóa sau khi chạy: cấu trúc/RLS, vòng đời nghiệp vụ và 88 ca phân quyền, SRS 55 ca, bảo mật, nghiệp vụ, thuế, các nhóm 24–43, dữ liệu lịch sử 200 nhân viên từ 01/07/2026, Playwright 15 tài khoản, hiệu năng, thiết bị mô phỏng, ràng buộc và đồng thời G01–G08. Diễn tập nâng cấp M01–M16: database theo schema cũ có dữ liệu được nâng cấp bằng `install.sql` (chạy hai lần), tài khoản, mật khẩu, PIN, kỳ khóa, bảng lương và phiếu lương giữ nguyên; `/api/health` trả 503 trước và 200 sau khi nâng cấp.

## 7. Kế toán xác minh chính sách trong hệ thống

Đăng nhập Kế toán, vào **Chính sách**, chọn từng phiên bản hiệu lực từ 01/07/2026 (Thuế TNCN, Bảo hiểm, Lương tối thiểu vùng), bấm **Xác minh**, ghi căn cứ và chứng từ:
- Thuế: Luật 109/2025/QH15 Điều 9, khoản 2 Điều 29, khoản 8 Điều 4; NQ 110/2025/UBTVQH15; NĐ 253/2026/NĐ-CP Điều 26, khoản 2 Điều 50, Điều 51; TT 89/2026/TT-BTC Điều 22.
- Bảo hiểm: NĐ 161/2026/NĐ-CP Điều 3; Luật BHXH 41/2024/QH15; Luật Việc làm 74/2025/QH15 khoản 4 Điều 33; TNLĐ-BNN 0,5%.
- Lương tối thiểu vùng: NĐ 293/2025/NĐ-CP Điều 3.

Mã nguồn không tự đánh dấu chính sách là đã xác minh.

## 8. Giới hạn còn lại

- Chưa chạy trên Supabase/Netlify thật, chưa kiểm thử tải trên website triển khai, chưa thử trên điện thoại/máy tính bảng thật và Safari/Firefox.
- Chấm công thiết bị/GPS chỉ ở chế độ **mô phỏng**, không có sinh trắc học thật.
- Quyết toán TNCN là bảng tính tham khảo; cần kế toán thuế đối chiếu trước khi nộp.
