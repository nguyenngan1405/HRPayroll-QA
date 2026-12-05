# Bằng chứng kiểm thử thực tế – 2026-12-05

## Lệnh đã chạy thành công

`node --test 05_KIEM_THU/27_quy_trinh_bang_luong.test.mjs 05_KIEM_THU/33_bao_cao_phep_luong.test.mjs` → 7/7 PASS sau sửa.

`node --test 05_KIEM_THU/05_hoi_quy_tinh_luong.test.mjs 05_KIEM_THU/08_hoi_quy_nghiep_vu.test.mjs 05_KIEM_THU/10_sua_du_lieu_lich_su.test.mjs 05_KIEM_THU/14_bao_mat_rbac.test.mjs 05_KIEM_THU/17_thue_tncn.test.mjs 05_KIEM_THU/27_quy_trinh_bang_luong.test.mjs 05_KIEM_THU/33_bao_cao_phep_luong.test.mjs` → 29/29 PASS.

`npm run build` → FAIL/BLOCKED bởi thiếu dependency frontend (`react`, `react-router-dom`, `@tanstack/react-query`, `lucide-react`, ...); không đánh dấu PASS.

`npm run test:offline` → các phần cấu trúc CSDL, tính lương, adapter và 88 ca RBAC mock PASS; các phần import `postgres` không chạy do dependency chưa sẵn sàng.

## Nguyên tắc bằng chứng

Mọi trạng thái không có log chạy trong phiên này hoặc chưa có môi trường tương ứng phải giữ là NOT RUN, BLOCKED hoặc NOT VERIFIED. Không sử dụng kết quả fixture cũ để nâng trạng thái lên PASS.
