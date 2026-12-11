-- Create the internship_applications table for local PostgreSQL
-- Run this script to set up your local database

CREATE TABLE IF NOT EXISTS internship_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_name TEXT NOT NULL,
  father_name TEXT NOT NULL,
  mother_name TEXT NOT NULL,
  gender TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  address TEXT NOT NULL,
  internship_topic TEXT,
  course TEXT,
  college_name TEXT NOT NULL,
  honours_subject TEXT,
  current_semester TEXT,
  class_roll_no TEXT,
  university_name TEXT,
  university_roll_number TEXT NOT NULL UNIQUE,
  university_registration_number TEXT,
  contact_number TEXT NOT NULL,
  whatsapp_number TEXT,
  email_address TEXT NOT NULL UNIQUE,
  photo TEXT,
  signature TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for faster lookups
CREATE INDEX IF NOT EXISTS idx_email ON internship_applications(email_address);
CREATE INDEX IF NOT EXISTS idx_roll_number ON internship_applications(university_roll_number);
CREATE INDEX IF NOT EXISTS idx_created_at ON internship_applications(created_at DESC);

-- ==================== RATE LIMITING TABLES ====================

-- Rate limits table for IP-based rate limiting
-- limit_type can be 'submission' or 'admin'
CREATE TABLE IF NOT EXISTS rate_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address TEXT NOT NULL,
  limit_type TEXT NOT NULL DEFAULT 'submission',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for rate limiting lookups
CREATE INDEX IF NOT EXISTS idx_rate_limits_ip ON rate_limits(ip_address, limit_type);
CREATE INDEX IF NOT EXISTS idx_rate_limits_created ON rate_limits(created_at);

-- Email cooldowns table to prevent rapid resubmission with same email
CREATE TABLE IF NOT EXISTS email_cooldowns (
  email TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index for email cooldown cleanup
CREATE INDEX IF NOT EXISTS idx_email_cooldowns_created ON email_cooldowns(created_at);

-- Suspicious activity tracking for temporary IP bans
-- activity_type can be 'failed_validation', 'rate_limit_exceeded', etc.
CREATE TABLE IF NOT EXISTS suspicious_activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address TEXT NOT NULL,
  activity_type TEXT NOT NULL,
  details TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_suspicious_ip ON suspicious_activity(ip_address);
CREATE INDEX IF NOT EXISTS idx_suspicious_created ON suspicious_activity(created_at);

-- ==================== CERTIFICATES ====================

CREATE TABLE IF NOT EXISTS certificates (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id      UUID NOT NULL REFERENCES internship_applications(id) ON DELETE RESTRICT,
  serial_number       TEXT NOT NULL UNIQUE,
  rts_reg_number      TEXT NOT NULL,
  marks               INTEGER NOT NULL CHECK (marks >= 0 AND marks <= 100),
  grade               TEXT NOT NULL,
  grade_point         INTEGER NOT NULL,
  start_date          DATE NOT NULL,
  end_date            DATE NOT NULL,
  certificate_url     TEXT,
  created_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_certificates_application_id ON certificates(application_id);

-- ==================== LMS & VIDEO TRACKING ====================

-- Profiles (Students and Admins)
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin')),
  avatar_url TEXT,
  college TEXT,
  roll_number TEXT,
  password_hash TEXT,
  application_id UUID REFERENCES internship_applications(id) ON DELETE RESTRICT,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_phone_unique ON profiles(phone) WHERE phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_application ON profiles(application_id);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON profiles(role);

-- Courses
CREATE TABLE IF NOT EXISTS courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  category TEXT DEFAULT 'IT & Software',
  thumbnail_url TEXT,
  duration_weeks INTEGER DEFAULT 5,
  duration_hours INTEGER DEFAULT 90,
  is_published BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Modules
CREATE TABLE IF NOT EXISTS modules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  thumbnail_url TEXT,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- A module can be attached to many courses (shared library)
CREATE TABLE IF NOT EXISTS course_modules (
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  module_id UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (course_id, module_id)
);
CREATE INDEX IF NOT EXISTS idx_course_modules_module ON course_modules(module_id);

-- Student's chosen course (picked on the application form)
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS course_id UUID REFERENCES courses(id) ON DELETE SET NULL;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS course_id UUID REFERENCES courses(id) ON DELETE SET NULL;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_profiles_course ON profiles(course_id);
CREATE INDEX IF NOT EXISTS idx_applications_course ON internship_applications(course_id);

-- Videos
CREATE TABLE IF NOT EXISTS videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  youtube_video_id TEXT NOT NULL,
  thumbnail_url TEXT,
  archived_at TIMESTAMPTZ,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  required_watch_percent INTEGER NOT NULL DEFAULT 90,
  order_index INTEGER NOT NULL DEFAULT 0,
  is_published BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_videos_module_id ON videos(module_id);

-- Video Progress (Aggregated progress per student-video)
CREATE TABLE IF NOT EXISTS video_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL,
  student_email TEXT NOT NULL,
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  total_seconds_watched INTEGER NOT NULL DEFAULT 0,
  completion_percentage NUMERIC(5,2) NOT NULL DEFAULT 0,
  is_completed BOOLEAN NOT NULL DEFAULT false,
  last_watched_position INTEGER NOT NULL DEFAULT 0,
  watched_intervals JSONB DEFAULT '[]'::jsonb,
  completed_at TIMESTAMPTZ,
  first_watched_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(student_email, video_id)
);

CREATE INDEX IF NOT EXISTS idx_video_progress_student ON video_progress(student_email);
CREATE INDEX IF NOT EXISTS idx_video_progress_video ON video_progress(video_id);
CREATE INDEX IF NOT EXISTS idx_video_progress_student_id ON video_progress(student_id);

-- Watch Sessions
CREATE TABLE IF NOT EXISTS watch_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_email TEXT NOT NULL,
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  start_time TIMESTAMPTZ DEFAULT NOW(),
  end_time TIMESTAMPTZ,
  duration_seconds INTEGER DEFAULT 0,
  ip_address TEXT,
  user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_watch_sessions_student ON watch_sessions(student_email);
CREATE INDEX IF NOT EXISTS idx_watch_sessions_video ON watch_sessions(video_id);

-- Detailed Watch Events (play, pause, seek, heartbeat, blur, focus, ended)
CREATE TABLE IF NOT EXISTS watch_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES watch_sessions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('play', 'pause', 'seek', 'heartbeat', 'blur', 'focus', 'ended')),
  video_time INTEGER NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_watch_events_session ON watch_events(session_id);

-- Enquiries / Leads
CREATE TABLE IF NOT EXISTS enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  college TEXT,
  course_interest TEXT,
  message TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'contacted', 'enrolled', 'closed')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries(status);
CREATE INDEX IF NOT EXISTS idx_enquiries_created ON enquiries(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_watch_sessions_start ON watch_sessions(start_time DESC);
CREATE INDEX IF NOT EXISTS idx_video_progress_completed ON video_progress(video_id) WHERE is_completed;
CREATE INDEX IF NOT EXISTS idx_rate_limits_lookup ON rate_limits(limit_type, ip_address, created_at);


-- Mandatory modules are shown to every student; student questions are answered by the admin
ALTER TABLE modules ADD COLUMN IF NOT EXISTS is_mandatory BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS student_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  video_id UUID REFERENCES videos(id) ON DELETE SET NULL,
  question TEXT NOT NULL,
  answer TEXT,
  answered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_student_questions_student ON student_questions(student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_questions_open ON student_questions(created_at DESC) WHERE answer IS NULL;

-- ==================== APPLICATION APPROVAL (007) ====================
-- Run after 006. New applications are requests, never automatic portal admission.
-- Existing linked student accounts are grandfathered once; reruns never undo reviews.
BEGIN;

ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS approval_status TEXT;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS review_note TEXT;
UPDATE internship_applications a
SET approval_status = CASE WHEN EXISTS (
  SELECT 1 FROM profiles p WHERE p.application_id = a.id AND p.role = 'student'
) THEN 'approved' ELSE 'pending' END
WHERE a.approval_status IS NULL;
ALTER TABLE internship_applications ALTER COLUMN approval_status SET DEFAULT 'pending';
ALTER TABLE internship_applications ALTER COLUMN approval_status SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'applications_approval_status_check' AND conrelid = 'internship_applications'::regclass) THEN
    ALTER TABLE internship_applications ADD CONSTRAINT applications_approval_status_check CHECK (approval_status IN ('pending', 'approved', 'rejected'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_applications_approval ON internship_applications(approval_status, created_at DESC);

-- Atomic and row-locked for concurrent admins. Only the trusted server DB role can
-- call this function; no SECURITY DEFINER escalation or public RPC approval path.
CREATE OR REPLACE FUNCTION review_internship_application(
  p_application_id UUID, p_decision TEXT, p_note TEXT, p_password_hash TEXT
) RETURNS TABLE (application_id UUID, approval_status TEXT, profile_id UUID, changed BOOLEAN)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  application_row internship_applications%ROWTYPE;
  student_id UUID;
  assigned_course UUID;
BEGIN
  IF p_decision NOT IN ('approved', 'rejected') OR p_decision IS NULL THEN
    RAISE EXCEPTION 'Invalid approval decision' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(p_note, '')) > 1000 THEN
    RAISE EXCEPTION 'Review note is too long' USING ERRCODE = '22023';
  END IF;
  SELECT a.* INTO application_row FROM internship_applications a WHERE a.id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002'; END IF;
  SELECT p.id, p.course_id INTO student_id, assigned_course FROM profiles p
    WHERE p.application_id = p_application_id AND p.role = 'student' ORDER BY p.created_at LIMIT 1 FOR UPDATE;
  IF application_row.approval_status = p_decision THEN
    RETURN QUERY SELECT p_application_id, p_decision, student_id, false;
    RETURN;
  END IF;
  IF p_decision = 'approved' THEN
    assigned_course := coalesce(assigned_course, application_row.course_id);
    IF assigned_course IS NULL OR NOT EXISTS (SELECT 1 FROM courses c WHERE c.id = assigned_course AND c.is_published) THEN
      RAISE EXCEPTION 'A published course must be assigned before approval' USING ERRCODE = '22023';
    END IF;
    IF student_id IS NULL THEN
      IF p_password_hash IS NULL OR length(p_password_hash) < 32 THEN
        RAISE EXCEPTION 'Initial password hash is required' USING ERRCODE = '22023';
      END IF;
      INSERT INTO profiles (full_name, email, phone, role, college, roll_number, password_hash, application_id, course_id)
        VALUES (application_row.student_name, lower(application_row.email_address), application_row.contact_number, 'student',
          application_row.college_name, application_row.university_roll_number, p_password_hash, p_application_id, assigned_course)
        RETURNING id INTO student_id;
    END IF;
    -- Never reset a student's chosen password when reconsidering a rejection.
    UPDATE profiles p SET course_id = assigned_course, token_version = p.token_version + 1
      WHERE p.application_id = p_application_id AND p.role = 'student';
  ELSE
    -- Rejection also revokes sessions if this application was previously approved.
    UPDATE profiles p SET token_version = p.token_version + 1
      WHERE p.application_id = p_application_id AND p.role = 'student';
  END IF;
  UPDATE internship_applications a SET approval_status = p_decision, reviewed_at = NOW(), review_note = nullif(trim(p_note), '')
    WHERE a.id = p_application_id;
  RETURN QUERY SELECT p_application_id, p_decision, student_id, true;
END;
$$;
REVOKE ALL ON FUNCTION review_internship_application(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION review_internship_application(UUID, TEXT, TEXT, TEXT) TO service_role;
  END IF;
END $$;
-- The application uses server APIs and signed cookies, not Supabase client auth.
-- Prevent direct REST writes to admission/account tables or reads of video IDs.
REVOKE ALL ON TABLE internship_applications, profiles, modules, videos, course_modules,
  video_progress, watch_sessions, watch_events, student_questions FROM PUBLIC;
DO $$ DECLARE client_role TEXT; BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE internship_applications, profiles, modules, videos, course_modules, video_progress, watch_sessions, watch_events, student_questions FROM %I', client_role);
    END IF;
  END LOOP;
END $$;
COMMIT;

-- Modules can be unpublished (hidden from students)
ALTER TABLE modules ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT true;
-- Stable progress identity: changing/reusing an email must never split or transfer learning history.
-- Run after 010, before deploying the corresponding application code. Back up first;
-- this transaction locks the progress table while consolidating legacy duplicates.
BEGIN;
LOCK TABLE video_progress IN ACCESS EXCLUSIVE MODE;
CREATE TEMP TABLE progress_identity_merge ON COMMIT DROP AS
WITH stats AS (
  SELECT student_id, video_id, MAX(total_seconds_watched) AS old_seconds,
    MAX(completion_percentage) AS old_percentage, BOOL_OR(is_completed) AS old_completed,
    MIN(completed_at) AS completed_at, MIN(first_watched_at) AS first_watched_at, MAX(updated_at) AS updated_at
  FROM video_progress GROUP BY student_id, video_id
), keepers AS (
  SELECT DISTINCT ON (student_id,video_id) id,student_id,video_id
  FROM video_progress ORDER BY student_id,video_id,updated_at DESC,id
), ranges AS (
  SELECT p.student_id,p.video_id,
    GREATEST(0, LEAST(v.duration_seconds, FLOOR(CASE WHEN jsonb_typeof(i->0)='number' THEN (i->>0)::numeric ELSE 0 END))) AS a,
    GREATEST(0, LEAST(v.duration_seconds, CEIL(CASE WHEN jsonb_typeof(i->1)='number' THEN (i->>1)::numeric ELSE 0 END))) AS b
  FROM video_progress p JOIN videos v ON v.id=p.video_id,
    LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p.watched_intervals)='array' THEN p.watched_intervals ELSE '[]'::jsonb END) i
), ordered AS (
  SELECT *, MAX(b) OVER (PARTITION BY student_id,video_id ORDER BY a,b ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS prev_end
  FROM ranges WHERE b>a
), islands AS (
  SELECT *, SUM(CASE WHEN prev_end IS NULL OR a>prev_end+1 THEN 1 ELSE 0 END)
    OVER (PARTITION BY student_id,video_id ORDER BY a,b) AS island FROM ordered
), merged AS (
  SELECT student_id,video_id,island,MIN(a) AS a,MAX(b) AS b FROM islands GROUP BY student_id,video_id,island
), covered AS (
  SELECT student_id,video_id,jsonb_agg(jsonb_build_array(a,b) ORDER BY a) AS intervals,SUM(b-a) AS seconds
  FROM merged GROUP BY student_id,video_id
)
SELECT k.id,s.*,COALESCE(c.intervals,'[]'::jsonb) AS intervals,
  GREATEST(s.old_seconds,COALESCE(c.seconds,0)) AS seconds,v.duration_seconds,v.required_watch_percent
FROM stats s JOIN keepers k USING(student_id,video_id)
JOIN videos v ON v.id=s.video_id LEFT JOIN covered c USING(student_id,video_id);

UPDATE video_progress p SET
  watched_intervals=n.intervals,total_seconds_watched=n.seconds,
  completion_percentage=LEAST(100,GREATEST(n.old_percentage,CASE WHEN n.duration_seconds>0 THEN ROUND(n.seconds*100.0/n.duration_seconds,2) ELSE 0 END)),
  is_completed=n.old_completed OR (n.duration_seconds>0 AND n.seconds*100>=n.duration_seconds::bigint*n.required_watch_percent),
  completed_at=COALESCE(n.completed_at,CASE WHEN n.duration_seconds>0 AND n.seconds*100>=n.duration_seconds::bigint*n.required_watch_percent THEN NOW() END),
  first_watched_at=n.first_watched_at,updated_at=n.updated_at
FROM progress_identity_merge n WHERE p.id=n.id;
DELETE FROM video_progress p USING progress_identity_merge n
  WHERE p.student_id=n.student_id AND p.video_id=n.video_id AND p.id<>n.id;
ALTER TABLE video_progress DROP CONSTRAINT IF EXISTS video_progress_student_email_video_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_video_progress_identity ON video_progress(student_id,video_id);
COMMIT;

BEGIN;
CREATE TABLE IF NOT EXISTS live_classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  module_id UUID REFERENCES modules(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '',
  meet_url TEXT NOT NULL CHECK (meet_url ~ '^https://meet[.]google[.]com/[a-z]{3}-[a-z]{4}-[a-z]{3}$'),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT false,
  is_cancelled BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_live_classes_course_start ON live_classes(course_id, starts_at);
ALTER TABLE live_classes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON live_classes FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON live_classes FROM %I', r);
    END IF;
  END LOOP;
END $$;
COMMIT;
BEGIN;
CREATE TABLE IF NOT EXISTS question_bank (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  module_id UUID REFERENCES modules(id) ON DELETE SET NULL,
  prompt TEXT NOT NULL CHECK (length(prompt) BETWEEN 1 AND 3000),
  options JSONB NOT NULL CHECK (jsonb_typeof(options)='array' AND jsonb_array_length(options) BETWEEN 2 AND 6),
  answer_index INTEGER NOT NULL CHECK (answer_index >= 0 AND answer_index < jsonb_array_length(options)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_question_bank_course ON question_bank(course_id);
CREATE TABLE IF NOT EXISTS exams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  module_id UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 300),
  pass_percent INTEGER NOT NULL DEFAULT 50 CHECK (pass_percent BETWEEN 0 AND 100),
  requires_module_completion BOOLEAN NOT NULL DEFAULT true,
  opens_at TIMESTAMPTZ,
  closes_at TIMESTAMPTZ,
  question_ids UUID[] NOT NULL CHECK (cardinality(question_ids) BETWEEN 1 AND 200),
  questions JSONB,
  is_published BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (closes_at IS NULL OR opens_at IS NULL OR closes_at > opens_at),
  CHECK (NOT is_published OR (published_at IS NOT NULL AND questions IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_exams_course ON exams(course_id, created_at DESC);
CREATE TABLE IF NOT EXISTS exam_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  questions JSONB NOT NULL,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  deadline_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  focus_events INTEGER NOT NULL DEFAULT 0 CHECK (focus_events >= 0),
  correct_count INTEGER,
  score_percent NUMERIC(5,2),
  passed BOOLEAN,
  UNIQUE(exam_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_student ON exam_attempts(student_id);
ALTER TABLE question_bank ENABLE ROW LEVEL SECURITY;
ALTER TABLE exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON question_bank, exams, exam_attempts FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON question_bank, exams, exam_attempts FROM %I', r);
    END IF;
  END LOOP;
END $$;
COMMIT;
-- Scores remain an internal record until explicitly released for each submitted attempt.
-- Existing attempts are deliberately private by default; no answers/scores are changed.
BEGIN;
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS result_published_at TIMESTAMPTZ;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='exam_result_requires_submission'
    AND conrelid='exam_attempts'::regclass) THEN
    ALTER TABLE exam_attempts ADD CONSTRAINT exam_result_requires_submission
      CHECK (result_published_at IS NULL OR submitted_at IS NOT NULL);
  END IF;
END $$;
COMMIT;
-- A click/request is evidence only. Only a signed admin action sets present/absent.
BEGIN;
CREATE TABLE IF NOT EXISTS class_attendance (
  class_id UUID NOT NULL REFERENCES live_classes(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','present','absent')),
  join_clicked_at TIMESTAMPTZ,
  last_join_clicked_at TIMESTAMPTZ,
  join_click_count INTEGER NOT NULL DEFAULT 0 CHECK (join_click_count>=0),
  requested_at TIMESTAMPTZ,
  request_note TEXT NOT NULL DEFAULT '' CHECK (length(request_note)<=1000),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (class_id,student_id),
  CHECK ((join_click_count=0)=(join_clicked_at IS NULL)),
  CHECK (status='pending' OR decided_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_class_attendance_student ON class_attendance(student_id,class_id);
CREATE TABLE IF NOT EXISTS class_attendance_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES live_classes(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('join_clicked','requested','admin_present','admin_absent')),
  actor_role TEXT NOT NULL CHECK (actor_role IN ('student','admin')),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note)<=1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_class_attendance_events_class ON class_attendance_events(class_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_class_attendance_events_student ON class_attendance_events(class_id,student_id,created_at DESC);
ALTER TABLE class_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_attendance_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON class_attendance,class_attendance_events FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON class_attendance,class_attendance_events FROM %I',r);
    END IF;
  END LOOP;
END $$;
COMMIT;

-- ==================== SYLLABUS + ATTENDANCE SHEETS (016) ====================
-- Course syllabus PDFs (one per course, versioned) and generated internship attendance sheets.
BEGIN;
CREATE TABLE IF NOT EXISTS course_syllabi (
  course_id UUID PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE,
  filename TEXT NOT NULL CHECK (length(filename) BETWEEN 1 AND 160),
  size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 8388608),
  data BYTEA NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  is_published BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS attendance_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  ref_code TEXT NOT NULL DEFAULT '003' CHECK (ref_code ~ '^[A-Za-z0-9-]{1,12}$')
);
INSERT INTO attendance_settings(id) VALUES (true) ON CONFLICT DO NOTHING;
-- Last number issued for each year/code series, e.g. 2026/003/<n>. Numbers are never reused.
CREATE TABLE IF NOT EXISTS attendance_ref_counters (
  year INTEGER NOT NULL,
  code TEXT NOT NULL,
  last_no INTEGER NOT NULL DEFAULT 0 CHECK (last_no >= 0),
  PRIMARY KEY (year, code)
);
CREATE TABLE IF NOT EXISTS attendance_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  ref_no TEXT NOT NULL UNIQUE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  min_percent INTEGER NOT NULL DEFAULT 90 CHECK (min_percent BETWEEN 0 AND 100),
  details JSONB NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  ref_final BOOLEAN NOT NULL DEFAULT false,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CHECK (end_date >= start_date),
  UNIQUE (student_id, course_id)
);
ALTER TABLE attendance_reports ADD COLUMN IF NOT EXISTS ref_final BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_attendance_reports_course ON attendance_reports(course_id, is_published);
ALTER TABLE course_syllabi ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_ref_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON course_syllabi, attendance_reports, attendance_settings, attendance_ref_counters FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON course_syllabi, attendance_reports, attendance_settings, attendance_ref_counters FROM %I', r);
    END IF;
  END LOOP;
END $$;
COMMIT;

-- ==================== PRACTICE EXAMS (017) ====================
-- Practice exams: ungraded-for-record module practice. Students may retake as often as they like and
-- see their result immediately. They stay available until an admin deletes them.
CREATE TABLE IF NOT EXISTS practice_exams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  module_id UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  pass_percent INTEGER NOT NULL DEFAULT 50 CHECK (pass_percent BETWEEN 0 AND 100),
  question_ids UUID[] NOT NULL CHECK (cardinality(question_ids) BETWEEN 1 AND 200),
  is_published BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_practice_exams_course ON practice_exams(course_id, created_at DESC);
CREATE TABLE IF NOT EXISTS practice_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES practice_exams(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  questions JSONB NOT NULL,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  submitted_at TIMESTAMPTZ,
  correct_count INTEGER,
  score_percent NUMERIC(5,2),
  passed BOOLEAN
);
CREATE INDEX IF NOT EXISTS idx_practice_attempts_student ON practice_attempts(practice_id, student_id, started_at DESC);
-- At most one unfinished attempt per student and practice set (a new start resumes it).
CREATE UNIQUE INDEX IF NOT EXISTS uq_practice_open_attempt ON practice_attempts(practice_id, student_id) WHERE submitted_at IS NULL;
ALTER TABLE practice_exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE practice_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON practice_exams, practice_attempts FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON practice_exams, practice_attempts FROM %I', r);
    END IF;
  END LOOP;
END $$;

-- ==================== SHARED QUESTION BANKS + MULTI-COURSE EXAMS (018) ====================
BEGIN;
CREATE TABLE IF NOT EXISTS question_banks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE question_bank ADD COLUMN IF NOT EXISTS bank_id UUID REFERENCES question_banks(id) ON DELETE CASCADE;
-- Existing questions: one bank per course that had questions.
DO $$ DECLARE r record; b uuid; BEGIN
  FOR r IN SELECT DISTINCT q.course_id, c.title FROM question_bank q JOIN courses c ON c.id = q.course_id WHERE q.bank_id IS NULL LOOP
    INSERT INTO question_banks(title) VALUES (left(r.title || ' – question bank', 200)) RETURNING id INTO b;
    UPDATE question_bank SET bank_id = b WHERE course_id = r.course_id AND bank_id IS NULL;
  END LOOP;
END $$;
ALTER TABLE question_bank ALTER COLUMN bank_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_question_bank_bank ON question_bank(bank_id);

CREATE TABLE IF NOT EXISTS exam_courses (
  exam_id UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  PRIMARY KEY (exam_id, course_id)
);
CREATE INDEX IF NOT EXISTS idx_exam_courses_course ON exam_courses(course_id);
CREATE TABLE IF NOT EXISTS practice_courses (
  practice_id UUID NOT NULL REFERENCES practice_exams(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  PRIMARY KEY (practice_id, course_id)
);
CREATE INDEX IF NOT EXISTS idx_practice_courses_course ON practice_courses(course_id);
INSERT INTO exam_courses(exam_id, course_id) SELECT id, course_id FROM exams WHERE course_id IS NOT NULL ON CONFLICT DO NOTHING;
INSERT INTO practice_courses(practice_id, course_id) SELECT id, course_id FROM practice_exams WHERE course_id IS NOT NULL ON CONFLICT DO NOTHING;

-- The legacy course_id columns are no longer authoritative: allow NULL and stop a course delete from
-- cascading into exams / questions that other courses share.
ALTER TABLE exams ALTER COLUMN course_id DROP NOT NULL;
ALTER TABLE practice_exams ALTER COLUMN course_id DROP NOT NULL;
ALTER TABLE question_bank ALTER COLUMN course_id DROP NOT NULL;
DO $$ DECLARE t text; c record; BEGIN
  FOREACH t IN ARRAY ARRAY['exams', 'practice_exams', 'question_bank'] LOOP
    FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = t::regclass AND contype = 'f' AND confrelid = 'courses'::regclass LOOP
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', t, c.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE %I ADD FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL', t);
  END LOOP;
END $$;

ALTER TABLE question_banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE practice_courses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON question_banks, exam_courses, practice_courses FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON question_banks, exam_courses, practice_courses FROM %I', r);
    END IF;
  END LOOP;
END $$;
COMMIT;

-- ==================== STUDENT DATA PROTECTION (migration 019) ====================
-- Protect student records from accidental mass deletion.
-- Background: on 2026-11-30 a pg_cron job deleted 254 applications older than 30 days, and
-- profiles.application_id ON DELETE CASCADE took every matching student account with it.
--  * Unschedules the "delete-old-applications" cron job if it still exists.
--  * Deleting an application no longer deletes the student account or certificate: it is refused
--    while either still points at it (ON DELETE RESTRICT).
--  * One statement may delete at most 5 rows from internship_applications, profiles or certificates,
--    and TRUNCATE on them is refused. For a deliberate bulk delete, take a backup first, then run
--      BEGIN; SET LOCAL app.allow_bulk_delete = 'on'; DELETE ...; COMMIT;
-- Safe to re-run.

DO $$ BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE $q$SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'delete-old-applications'$q$;
  END IF;
END $$;

ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_application_id_fkey;
ALTER TABLE profiles ADD CONSTRAINT profiles_application_id_fkey
  FOREIGN KEY (application_id) REFERENCES internship_applications(id) ON DELETE RESTRICT;
ALTER TABLE certificates DROP CONSTRAINT IF EXISTS certificates_application_id_fkey;
ALTER TABLE certificates ADD CONSTRAINT certificates_application_id_fkey
  FOREIGN KEY (application_id) REFERENCES internship_applications(id) ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION guard_bulk_delete() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE n bigint;
BEGIN
  IF current_setting('app.allow_bulk_delete', true) = 'on' THEN RETURN NULL; END IF;
  SELECT count(*) INTO n FROM old_rows;
  IF n > 5 THEN
    RAISE EXCEPTION 'Refusing to delete % rows from % in one statement. Student data is protected; take a backup, then SET LOCAL app.allow_bulk_delete = ''on'' if this is intended.', n, TG_TABLE_NAME;
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION guard_truncate() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF current_setting('app.allow_bulk_delete', true) = 'on' THEN RETURN NULL; END IF;
  RAISE EXCEPTION 'Refusing to TRUNCATE %. Student data is protected; take a backup, then SET LOCAL app.allow_bulk_delete = ''on'' if this is intended.', TG_TABLE_NAME;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['internship_applications', 'profiles', 'certificates'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_guard_bulk_delete', t);
    EXECUTE format('CREATE TRIGGER %I AFTER DELETE ON %I REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION guard_bulk_delete()', t || '_guard_bulk_delete', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_guard_truncate', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION guard_truncate()', t || '_guard_truncate', t);
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION guard_bulk_delete(), guard_truncate() FROM PUBLIC;

-- ==================== PERMANENT STUDENT IDS (020) ====================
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

-- ==================== ATTENDANCE PUBLICATION EXPORTS (021) ====================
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

-- ==================== ACCEPTANCE LETTER DETAILS (022) ====================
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


-- ==================== COLLEGE-WISE CLASSES (023) ====================
-- Existing NULL rows retain their original course-wide audience. Never guess a college.
-- New/edited schedules require a college in the application API.
BEGIN;
ALTER TABLE live_classes ADD COLUMN IF NOT EXISTS college_name TEXT
  CHECK (college_name IS NULL OR (college_name = btrim(college_name) AND length(college_name) BETWEEN 1 AND 200));
CREATE INDEX IF NOT EXISTS idx_live_classes_college_course_start
  ON live_classes(college_name, course_id, starts_at);
COMMIT;

-- ==================== COLLEGE-WISE EXAMS (024) ====================
-- Never infer an audience for old exams. NULL means unassigned, not all colleges.
-- Admins retain history and can schedule a college-specific copy of a locked exam.
BEGIN;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS college_name TEXT
  CHECK (college_name IS NULL OR (college_name = btrim(college_name) AND length(college_name) BETWEEN 1 AND 200));
CREATE INDEX IF NOT EXISTS idx_exams_college_module ON exams(college_name, module_id);
COMMIT;
