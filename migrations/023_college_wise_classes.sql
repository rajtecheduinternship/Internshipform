-- Existing NULL rows retain their original course-wide audience. Never guess a college.
-- New/edited schedules require a college in the application API.
BEGIN;
ALTER TABLE live_classes ADD COLUMN IF NOT EXISTS college_name TEXT
  CHECK (college_name IS NULL OR (college_name = btrim(college_name) AND length(college_name) BETWEEN 1 AND 200));
CREATE INDEX IF NOT EXISTS idx_live_classes_college_course_start
  ON live_classes(college_name, course_id, starts_at);
COMMIT;
