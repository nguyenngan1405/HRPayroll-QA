# Báo cáo đối chiếu pháp luật Việt Nam năm 2026

Ngày lập: 2026-12-05. Phạm vi: rà soát các căn cứ được mã hóa trong hệ thống và các test pháp lý hiện có. Đây là báo cáo QA kỹ thuật, không thay thế ý kiến tư vấn pháp lý hoặc xác nhận của kế toán doanh nghiệp.

## Kết quả rà soát

Hệ thống đã có mô-đun `03_BACKEND_API/lib/calculations/legal-basis.mjs`, chính sách hiệu lực theo ngày và các test cho lương tối thiểu, OT/nghỉ đêm, thuế TNCN, BHXH/BHYT/BHTN, phép năm và quyết toán. Các test offline liên quan đã chạy PASS trong phiên này ở các nhóm lương, nghiệp vụ, thuế và quy trình bảng lương. Tuy nhiên, kiểm thử PostgreSQL thật, frontend, Playwright, coverage và xác nhận triển khai chưa hoàn tất nên không kết luận tuân thủ toàn diện.

| Chủ đề | Căn cứ cần đối chiếu | Kiểm tra trong hệ thống | Kết luận QA |
|---|---|---|---|
| Lương tối thiểu | Nghị định 293/2025/NĐ-CP, hiệu lực 01/01/2026 | Policy theo vùng/ngày hiệu lực; test `32_hop_dong_vung_luong`, `minwage-availability.log` | PASS ở phạm vi mock/offline; cần xác nhận địa bàn doanh nghiệp |
| BHXH bắt buộc | Luật BHXH 41/2024/QH15; Nghị định 158/2025/NĐ-CP | `insurance-month.mjs`, test bảo hiểm và hợp đồng đặc biệt | Chưa đạt kết luận: nhóm test PostgreSQL/insurance-special còn BLOCKED/FAIL do môi trường và cần xử lý riêng |
| BHYT/BHTN/TNLĐ-BNN | Luật và nghị định hướng dẫn đang hiệu lực; chính sách có version/effective date | Policy version, stale-line guard, test company insurance | PASS một phần ở mock; cần accountant/legal sign-off |
| Thuế TNCN | Luật Thuế TNCN và văn bản hướng dẫn có hiệu lực tại kỳ tính/chi trả | Quyết toán theo ngày thực trả, cư trú, ủy quyền, nhiều nguồn; test `17_thue_tncn`, `legal-review` | PASS ở test offline hiện có; chưa phải hồ sơ khai/nộp thuế tự động |
| Hợp đồng lao động | Bộ luật Lao động 45/2019/QH14 và văn bản hướng dẫn | giới hạn hợp đồng xác định thời hạn, cảnh báo hết hạn, chuỗi gia hạn | PASS ở test nghiệp vụ; cần đối chiếu hồ sơ thực tế |
| Nghỉ hằng năm | Điều 113–114 Bộ luật Lao động; Điều 66 Nghị định 145/2020/NĐ-CP | pro-rata, thâm niên, ngày lễ, quyết toán nghỉ việc | PASS trong test `leave-settlement-meal`; cần xác nhận quy chế doanh nghiệp |
| Làm thêm/ban đêm | Bộ luật Lao động và văn bản hướng dẫn về giới hạn, đồng ý, nghỉ giữa ca, tiền làm thêm | giới hạn theo chế độ làm việc, sự đồng ý, OT đêm, review miễn/không miễn thuế | PASS ở test mock/offline tương ứng; chưa chạy E2E/DB thật |

## Nguồn cần lưu cùng hồ sơ nghiệm thu

- [Nghị định 293/2025/NĐ-CP – Cổng Thông tin điện tử Chính phủ](https://vanban.chinhphu.vn/?pageid=27160&docid=215832)
- [Luật Bảo hiểm xã hội 41/2024/QH15 – Cổng Thông tin điện tử Chính phủ](https://vanban.chinhphu.vn/?pageid=27160&docid=211199)
- [Nghị định 158/2025/NĐ-CP – Cổng Thông tin điện tử Chính phủ](https://vanban.chinhphu.vn/?pageid=27160&docid=214189)
- [Cổng thông tin Bảo hiểm xã hội Việt Nam – thay đổi từ 01/07/2026](https://baohiemxahoi.gov.vn/tintuc/Pages/hoat-dong-he-thong-bao-hiem-xa-hoi.aspx?ItemID=26780&CateID=52)
- [Cơ sở dữ liệu quốc gia về văn bản pháp luật](https://vbpl.vn/)
- [Cổng thông tin điện tử Chính phủ](https://vanban.chinhphu.vn/)
- [Tổng cục Thuế](https://www.gdt.gov.vn/)
- [Bộ Tài chính](https://mof.gov.vn/)

## Giới hạn

Không tự đánh dấu PASS cho các khoản chưa chạy trên PostgreSQL thật, trình duyệt, môi trường Netlify/Supabase, thiết bị thật hoặc chưa có xác nhận của kế toán/pháp chế. Các căn cứ năm 2026 phải được cập nhật lại nếu cơ quan có thẩm quyền ban hành văn bản mới sau ngày lập báo cáo.
