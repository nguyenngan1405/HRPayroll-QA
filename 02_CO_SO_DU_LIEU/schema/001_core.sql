-- =============================================================================
-- HRPayroll · 001_core.sql
-- Khởi tạo
-- Schema public và bảng theo dõi phiên bản CSDL.
-- Chạy đầu tiên. Chạy lại an toàn (CREATE ... IF NOT EXISTS).
-- =============================================================================
BEGIN;

CREATE SCHEMA IF NOT EXISTS public;

CREATE TABLE IF NOT EXISTS public.hrp_schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());

COMMIT;
