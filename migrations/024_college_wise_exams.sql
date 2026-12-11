-- Never infer an audience for old exams. NULL means unassigned, not all colleges.
-- Admins retain history and can schedule a college-specific copy of a locked exam.
BEGIN;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS college_name TEXT
  CHECK (college_name IS NULL OR (college_name = btrim(college_name) AND length(college_name) BETWEEN 1 AND 200));
CREATE INDEX IF NOT EXISTS idx_exams_college_module ON exams(college_name, module_id);
COMMIT;
