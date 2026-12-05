BEGIN;

CREATE OR REPLACE FUNCTION public.hrp_protect_published_payroll() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE run_ids bigint[];
BEGIN
  IF TG_TABLE_NAME = 'hrp_payroll_runs' THEN
    IF OLD.status = 'published' THEN
      RAISE EXCEPTION 'Bang luong da phat hanh' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF TG_OP = 'INSERT' THEN
      run_ids := ARRAY[NEW.run_id];
    ELSIF TG_OP = 'DELETE' THEN
      run_ids := ARRAY[OLD.run_id];
    ELSE
      run_ids := ARRAY[OLD.run_id, NEW.run_id];
    END IF;
    PERFORM id FROM public.hrp_payroll_runs WHERE id = ANY(run_ids) ORDER BY id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.hrp_payroll_runs WHERE id = ANY(run_ids) AND status = 'published') THEN
      IF TG_TABLE_NAME = 'hrp_payslips' AND TG_OP = 'INSERT' THEN
        IF EXISTS (SELECT 1 FROM public.hrp_payroll_items i JOIN public.hrp_payroll_runs r ON r.id=i.run_id
          WHERE i.id=NEW.payroll_item_id AND i.employee_id=NEW.employee_id AND i.run_id=NEW.run_id
            AND r.year=NEW.year AND r.month=NEW.month AND r.status='published') THEN
          RETURN NEW;
        END IF;
      END IF;
      RAISE EXCEPTION 'Bang luong da phat hanh' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

DROP TRIGGER IF EXISTS trg_hrp_protect_run ON public.hrp_payroll_runs;
CREATE TRIGGER trg_hrp_protect_run BEFORE UPDATE OR DELETE ON public.hrp_payroll_runs
FOR EACH ROW EXECUTE FUNCTION public.hrp_protect_published_payroll();

DROP TRIGGER IF EXISTS trg_hrp_protect_payroll_item ON public.hrp_payroll_items;
CREATE TRIGGER trg_hrp_protect_payroll_item BEFORE INSERT OR UPDATE OR DELETE ON public.hrp_payroll_items
FOR EACH ROW EXECUTE FUNCTION public.hrp_protect_published_payroll();

DROP TRIGGER IF EXISTS trg_hrp_protect_payslip ON public.hrp_payslips;
CREATE TRIGGER trg_hrp_protect_payslip BEFORE INSERT OR UPDATE OR DELETE ON public.hrp_payslips
FOR EACH ROW EXECUTE FUNCTION public.hrp_protect_published_payroll();

INSERT INTO public.hrp_schema_migrations(version) VALUES ('002-published-payroll-guard') ON CONFLICT DO NOTHING;
COMMIT;
