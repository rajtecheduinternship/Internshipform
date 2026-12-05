-- Run after 019_protect_student_data. Issue permanent registration IDs at admission, not PDF generation.
-- Transactional, rerunnable backfill; never renumbers existing documents or IDs.
BEGIN;
LOCK TABLE internship_applications, profiles, attendance_reports IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS student_registration_id TEXT;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS reference_code TEXT NOT NULL DEFAULT '003';
CREATE UNIQUE INDEX IF NOT EXISTS applications_student_registration_id_key ON internship_applications(student_registration_id);
CREATE SEQUENCE IF NOT EXISTS student_registration_sequence AS BIGINT START 1;
-- Seed ABOVE every legacy series, including numbers no longer attached to a sheet.
SELECT setval('student_registration_sequence', GREATEST(
  (SELECT last_value + CASE WHEN is_called THEN 1 ELSE 0 END FROM student_registration_sequence),
  COALESCE((SELECT MAX(last_no)::bigint FROM attendance_ref_counters),0)+1,
  COALESCE((SELECT MAX(substring(ref_no from '/([0-9]+)$')::bigint) FROM attendance_reports),0)+1,
  COALESCE((SELECT MAX(substring(student_registration_id from '/([0-9]+)$')::bigint) FROM internship_applications),0)+1
), false);
-- A student may have several historic sheets: prefer their first final/published number.
WITH legacy AS (
  SELECT DISTINCT ON (p.application_id) p.application_id, r.ref_no
  FROM attendance_reports r JOIN profiles p ON p.id=r.student_id
  WHERE p.application_id IS NOT NULL AND r.ref_no ~ '^[0-9]{4}/[A-Za-z0-9-]{1,12}/[0-9]+$'
  ORDER BY p.application_id, (r.ref_final OR r.is_published) DESC, r.generated_at, r.id
)
UPDATE internship_applications a SET student_registration_id=l.ref_no, reference_code=split_part(l.ref_no,'/',2)
FROM legacy l WHERE a.id=l.application_id AND a.student_registration_id IS NULL;
-- Chronological order gives the oldest admitted students the earliest new numbers.
DO $$ DECLARE a RECORD; BEGIN
  FOR a IN SELECT ap.id, ap.created_at FROM internship_applications ap
    WHERE ap.student_registration_id IS NULL AND (ap.approval_status='approved' OR EXISTS(
      SELECT 1 FROM profiles p WHERE p.application_id=ap.id AND p.role='student'))
    ORDER BY ap.created_at, ap.id
  LOOP
    UPDATE internship_applications SET student_registration_id=
      EXTRACT(YEAR FROM COALESCE(a.created_at, now()) AT TIME ZONE 'Asia/Kolkata')::int::text || '/003/' || nextval('student_registration_sequence')::text
    WHERE id=a.id;
  END LOOP;
END $$;
-- Multiple course documents may legitimately display the SAME permanent student ID.
ALTER TABLE attendance_reports DROP CONSTRAINT IF EXISTS attendance_reports_ref_no_key;
CREATE INDEX IF NOT EXISTS idx_attendance_reports_ref_no ON attendance_reports(ref_no);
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
-- Keep the original four-argument approval RPC for older clients/imports. The new
-- overload locks the same application before setting its code and invoking admission.
CREATE OR REPLACE FUNCTION review_internship_application(
  p_application_id UUID, p_decision TEXT, p_note TEXT, p_password_hash TEXT, p_reference_code TEXT
) RETURNS TABLE(application_id UUID, approval_status TEXT, profile_id UUID, changed BOOLEAN, student_registration_id TEXT)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v RECORD;
BEGIN
  IF p_reference_code IS NULL OR p_reference_code !~ '^[A-Za-z0-9-]{1,12}$' THEN
    RAISE EXCEPTION 'Invalid reference code' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM internship_applications a WHERE a.id=p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE='P0002'; END IF;
  UPDATE internship_applications a SET reference_code=p_reference_code
    WHERE a.id=p_application_id AND a.student_registration_id IS NULL AND p_decision='approved';
  SELECT * INTO v FROM review_internship_application(p_application_id,p_decision,p_note,p_password_hash);
  RETURN QUERY SELECT v.application_id, v.approval_status, v.profile_id, v.changed, a.student_registration_id
    FROM internship_applications a WHERE a.id=p_application_id;
END $$;
REVOKE ALL ON SEQUENCE student_registration_sequence FROM PUBLIC;
REVOKE ALL ON FUNCTION assign_student_registration_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION review_internship_application(UUID,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;
DO $$ DECLARE r TEXT; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE student_registration_sequence FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION review_internship_application(UUID,TEXT,TEXT,TEXT,TEXT) FROM %I',r);
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
    GRANT USAGE, SELECT ON SEQUENCE student_registration_sequence TO service_role;
    GRANT EXECUTE ON FUNCTION assign_student_registration_id() TO service_role;
    GRANT EXECUTE ON FUNCTION review_internship_application(UUID,TEXT,TEXT,TEXT,TEXT) TO service_role;
  END IF;
END $$;
COMMIT;
