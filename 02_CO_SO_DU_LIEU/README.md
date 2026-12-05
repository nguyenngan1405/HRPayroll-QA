# Cơ sở dữ liệu

- `schema/` chứa nguồn SQL phân theo nghiệp vụ (`001_core.sql` … `013_production_team.sql`). Chạy `npm run db:bundle` để sinh lại `install.sql`.
- `install.sql` cài mới hoặc bổ sung phần còn thiếu cho database đang có; chạy lại nhiều lần an toàn, không xóa và không sửa dữ liệu.
- `migrations/20261202_policy_open_ended.sql` là migration **tùy chọn**: phiên bản chính sách mới nhất không tự hết hạn 31/12/2026 (chạy sau khi pháp chế xác nhận).
- `checks/` chứa các truy vấn chỉ đọc để kiểm tra schema và dữ liệu.
- Tạo dữ liệu lịch sử bằng `npm run seed:demo` trên cơ sở dữ liệu demo trống đã cài schema. Seed gọi cùng hàm tính kỳ lương với API.

## Mã migration

`hrp_schema_migrations` ghi các mã: `001-relational-core`, `002-published-payroll-guard`, `003-period-adjustments`, `004-locked-backfill-modules`, `005-regular-run-index`, `006-production-team`. `/api/health` chỉ trả `schema_ready: true` khi có đủ các mã này và các thành phần bảo vệ (trigger, chỉ mục mỗi kỳ một bảng lương **chính**).

## Cập nhật database đang có

1. Sao lưu trước: `pg_dump --format=custom --file=hrpayroll_sao_luu.dump "<URI>"` hoặc bản sao lưu Supabase; kiểm tra khôi phục được trên bản sao.
2. Chạy toàn bộ `install.sql` trên bản sao, chạy lần thứ hai để chắc chắn chạy lại không lỗi; so sánh tài khoản, mật khẩu/PIN, kỳ khóa, bảng lương và phiếu lương trước/sau.
3. Làm lại trên database chính; kiểm tra `hrp_schema_migrations` có đủ 6 mã ở trên và `/api/health` trả 200.
4. Dữ liệu bảng lương/phiếu lương đã phát hành (kể cả bảng bổ sung lịch sử nếu có) giữ nguyên và vẫn tra cứu, tổng hợp báo cáo, đối soát bảo hiểm, quyết toán thuế.

Quy trình này đã được diễn tập trên PostgreSQL 17 với database theo schema cũ có dữ liệu (`05_KIEM_THU/19_nang_cap_csdl_cu.mjs`, M01–M16). Chưa diễn tập trên Supabase thật.

## RC7
Migration `20261205_production_team.sql` bổ sung chỉ mục tổ sản xuất, không đổi dữ liệu cũ. Seed mới chuẩn hóa công và phạt demo trước khi lưu chấm công; không chạy seed mới trên database có tài khoản. RC7 chưa kiểm thử PostgreSQL thật.
