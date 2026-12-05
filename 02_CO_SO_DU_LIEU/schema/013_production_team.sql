-- RC7: non-destructive team lookup index; existing JSON data is retained.
BEGIN;
CREATE INDEX IF NOT EXISTS ix_hrp_employees_production_team ON public.hrp_employees (department_id, (extra->>'production_team')) WHERE block = 'production';
INSERT INTO public.hrp_schema_migrations(version) VALUES ('006-production-team') ON CONFLICT DO NOTHING;
COMMIT;
