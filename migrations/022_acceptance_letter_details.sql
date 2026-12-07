-- Run after 007 (and after 020/021 when present). Compatible with older checkouts.
-- Reuses the permanent-ID sequence/trigger names from 020. Never renumbers issued IDs.
BEGIN;
LOCK TABLE internship_applications IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS acceptance_letter_date DATE;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS student_registration_id TEXT;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS reference_code TEXT NOT NULL DEFAULT '003';
CREATE SEQUENCE IF NOT EXISTS student_registration_sequence AS BIGINT START 1;

-- Only bootstrap IDs on pre-020 installations. When 020 is installed its own
-- immutable-ID trigger and backfill are already authoritative.
DO $bootstrap$
DECLARE next_number BIGINT; legacy_number BIGINT; a RECORD;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='internship_applications'::regclass
      AND tgname='applications_assign_student_registration_id' AND NOT tgisinternal) THEN
    IF to_regclass('attendance_reports') IS NOT NULL THEN
      EXECUTE $sql$WITH legacy AS (
        SELECT DISTINCT ON (p.application_id) p.application_id, r.ref_no
        FROM attendance_reports r JOIN profiles p ON p.id=r.student_id
        WHERE p.application_id IS NOT NULL AND r.ref_no ~ '^[0-9]{4}/[A-Za-z0-9-]{1,12}/[0-9]+$'
        ORDER BY p.application_id, (r.ref_final OR r.is_published) DESC, r.generated_at, r.id
      ) UPDATE internship_applications ap SET student_registration_id=l.ref_no, reference_code=split_part(l.ref_no,'/',2)
        FROM legacy l WHERE ap.id=l.application_id AND ap.student_registration_id IS NULL$sql$;
    END IF;
    SELECT GREATEST(last_value + CASE WHEN is_called THEN 1 ELSE 0 END, 1) INTO next_number FROM student_registration_sequence;
    SELECT COALESCE(MAX(substring(student_registration_id from '/([0-9]+)$')::bigint),0)+1 INTO legacy_number FROM internship_applications;
    next_number := GREATEST(next_number,legacy_number);
    IF to_regclass('attendance_ref_counters') IS NOT NULL THEN
      EXECUTE 'SELECT COALESCE(MAX(last_no)::bigint,0)+1 FROM attendance_ref_counters' INTO legacy_number;
      next_number := GREATEST(next_number,legacy_number);
    END IF;
    IF to_regclass('attendance_reports') IS NOT NULL THEN
      EXECUTE 'SELECT COALESCE(MAX(substring(ref_no from ''/([0-9]+)$'')::bigint),0)+1 FROM attendance_reports' INTO legacy_number;
      next_number := GREATEST(next_number,legacy_number);
    END IF;
    PERFORM setval('student_registration_sequence',next_number,false);
    FOR a IN SELECT ap.id,ap.created_at,ap.reference_code FROM internship_applications ap
      WHERE ap.student_registration_id IS NULL AND (ap.approval_status='approved' OR EXISTS (
        SELECT 1 FROM profiles p WHERE p.application_id=ap.id AND p.role='student'))
      ORDER BY ap.created_at,ap.id
    LOOP
      UPDATE internship_applications SET student_registration_id=
        EXTRACT(YEAR FROM COALESCE(a.created_at,now()) AT TIME ZONE 'Asia/Kolkata')::int::text
        || '/' || a.reference_code || '/' || nextval('student_registration_sequence')::text WHERE id=a.id;
    END LOOP;
  END IF;
END $bootstrap$;
CREATE UNIQUE INDEX IF NOT EXISTS applications_student_registration_id_key ON internship_applications(student_registration_id);

-- Same allocation/immutability rules as migration 020; printed dates do not
-- change the admission year, sequence or any existing attendance reference.
CREATE OR REPLACE FUNCTION assign_student_registration_id() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
  IF TG_OP='UPDATE' AND OLD.student_registration_id IS NOT NULL THEN
    IF NEW.student_registration_id IS DISTINCT FROM OLD.student_registration_id OR NEW.reference_code IS DISTINCT FROM OLD.reference_code THEN
      RAISE EXCEPTION 'Student registration IDs are permanent' USING ERRCODE='22023';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.reference_code IS NULL OR NEW.reference_code !~ '^[A-Za-z0-9-]{1,12}$' THEN
    RAISE EXCEPTION 'Invalid reference code' USING ERRCODE='22023';
  END IF;
  IF NEW.student_registration_id IS NOT NULL THEN
    RAISE EXCEPTION 'Student registration IDs must be allocated by the database' USING ERRCODE='22023';
  END IF;
  IF NEW.approval_status='approved' THEN
    NEW.student_registration_id := EXTRACT(YEAR FROM now() AT TIME ZONE 'Asia/Kolkata')::int::text
      || '/' || NEW.reference_code || '/' || nextval('student_registration_sequence')::text;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS applications_assign_student_registration_id ON internship_applications;
CREATE TRIGGER applications_assign_student_registration_id BEFORE INSERT OR UPDATE ON internship_applications
FOR EACH ROW EXECUTE FUNCTION assign_student_registration_id();

-- A separate overload preserves the original approval RPC for legacy clients.
-- Date + reference + account creation commit or roll back together under one row lock.
CREATE OR REPLACE FUNCTION review_internship_application(
  p_application_id UUID,p_decision TEXT,p_note TEXT,p_password_hash TEXT,p_reference_code TEXT,p_letter_date DATE
) RETURNS TABLE(application_id UUID,approval_status TEXT,profile_id UUID,changed BOOLEAN,
  student_registration_id TEXT,reference_code TEXT,acceptance_letter_date TEXT,reviewed_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE a internship_applications%ROWTYPE; v RECORD;
BEGIN
  SELECT ap.* INTO a FROM internship_applications ap WHERE ap.id=p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE='P0002'; END IF;
  IF p_decision='approved' THEN
    IF p_reference_code IS NULL OR p_reference_code !~ '^[A-Za-z0-9-]{1,12}$'
      OR p_letter_date IS NULL OR NOT isfinite(p_letter_date) OR p_letter_date<'1900-01-01'::date OR p_letter_date>'9999-12-31'::date THEN
      RAISE EXCEPTION 'Invalid letter date or reference code' USING ERRCODE='22023';
    END IF;
    IF a.student_registration_id IS NOT NULL AND p_reference_code<>a.reference_code THEN
      RAISE EXCEPTION 'An issued reference code cannot be changed' USING ERRCODE='22023';
    END IF;
    IF a.student_registration_id IS NULL THEN
      UPDATE internship_applications ap SET reference_code=p_reference_code WHERE ap.id=p_application_id;
    END IF;
  END IF;
  SELECT * INTO v FROM review_internship_application(p_application_id,p_decision,p_note,p_password_hash);
  IF p_decision='approved' AND (v.changed OR a.acceptance_letter_date IS NULL) THEN
    UPDATE internship_applications ap SET acceptance_letter_date=p_letter_date WHERE ap.id=p_application_id;
  END IF;
  RETURN QUERY SELECT v.application_id,v.approval_status,v.profile_id,v.changed,
    ap.student_registration_id,ap.reference_code,ap.acceptance_letter_date::text,ap.reviewed_at
    FROM internship_applications ap WHERE ap.id=p_application_id;
END $$;
REVOKE ALL ON SEQUENCE student_registration_sequence FROM PUBLIC;
REVOKE ALL ON FUNCTION assign_student_registration_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION review_internship_application(UUID,TEXT,TEXT,TEXT,TEXT,DATE) FROM PUBLIC;
DO $$ DECLARE r TEXT; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE student_registration_sequence FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION assign_student_registration_id() FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION review_internship_application(UUID,TEXT,TEXT,TEXT,TEXT,DATE) FROM %I',r);
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
    GRANT USAGE,SELECT ON SEQUENCE student_registration_sequence TO service_role;
    GRANT EXECUTE ON FUNCTION assign_student_registration_id() TO service_role;
    GRANT EXECUTE ON FUNCTION review_internship_application(UUID,TEXT,TEXT,TEXT,TEXT,DATE) TO service_role;
  END IF;
END $$;
COMMIT;
