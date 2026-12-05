-- Immutable publication receipts: retries/download recovery never publish a second batch.
BEGIN;
CREATE TABLE IF NOT EXISTS attendance_publication_exports (
  id UUID PRIMARY KEY,
  college TEXT NOT NULL,
  course_id UUID,
  selected_ids UUID[],
  new_count INTEGER NOT NULL CHECK (new_count > 0),
  overall_count INTEGER NOT NULL CHECK (overall_count >= new_count),
  filename TEXT NOT NULL,
  workbook BYTEA NOT NULL CHECK (octet_length(workbook) <= 26214400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_attendance_publication_exports_scope
  ON attendance_publication_exports(college, created_at DESC);
ALTER TABLE attendance_publication_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON attendance_publication_exports FROM PUBLIC;
DO $$ DECLARE r TEXT; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON attendance_publication_exports FROM %I',r);
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
    GRANT SELECT, INSERT ON attendance_publication_exports TO service_role;
  END IF;
END $$;
COMMIT;
