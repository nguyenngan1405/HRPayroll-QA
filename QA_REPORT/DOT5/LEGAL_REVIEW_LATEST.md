# Đối chiếu pháp luật và công thức – phiên bản mới nhất

Ngày rà soát: 2026-12-05. Đây là QA technical review, không phải ý kiến tư vấn pháp luật.

## Tình trạng

Các test pháp lý mock/offline hiện có kiểm tra policy theo ngày hiệu lực, thuế TNCN, OT/làm đêm, giới hạn làm thêm, hợp đồng, bảo hiểm, phép năm và quyết toán. Một số test database/API thật không thể chạy vì package `postgres` chưa được cài đầy đủ trong môi trường này. Không đánh dấu kết luận tuân thủ toàn diện.

## Căn cứ cần lưu đối chiếu

- [Cổng cơ sở dữ liệu quốc gia về văn bản pháp luật](https://vbpl.vn/)
- [Cổng văn bản Chính phủ](https://vanban.chinhphu.vn/)
- [Cổng chính sách và pháp luật của Chính phủ](https://xaydungchinhsach.chinhphu.vn/)
- [Tổng cục Thuế](https://www.gdt.gov.vn/)
- [Bộ Tài chính](https://mof.gov.vn/)
- [Bảo hiểm xã hội Việt Nam](https://baohiemxahoi.gov.vn/)
- [Luật BHXH 41/2024/QH15](https://vanban.chinhphu.vn/?pageid=27160&docid=211199)
- [Nghị định 158/2025/NĐ-CP](https://vanban.chinhphu.vn/?pageid=27160&docid=214189)
- [Nghị định 293/2025/NĐ-CP](https://vanban.chinhphu.vn/?pageid=27160&docid=215832)

## Điểm lệch cần xử lý trước FINAL

SRS mới nhất chứa các quy tắc phạt đi muộn 30.000 đồng, trừ 0,25 ngày và 0,5 ngày, trong khi mã/test hiện tại có dấu hiệu giữ quy tắc “không phạt tiền, tính theo thời gian thực tế” từ tài liệu/phạm vi trước đó. Đây là quyết định nghiệp vụ chưa thể tự chọn. Cần stakeholder chốt baseline; không tự sửa công thức theo một trong hai tài liệu.

Các căn cứ pháp luật phải được kiểm tra theo từng kỳ tính, địa bàn, loại hợp đồng, đối tượng bảo hiểm và ngày thực trả. Kết quả hiện tại: **NOT VERIFIED FOR FINAL**.
