-- Scheduled cleanup jobs (pg_cron). Run once in the Supabase SQL editor.
--
-- NEVER schedule a job that deletes from internship_applications or profiles.
-- On 2026-11-30 a job here ("delete-old-applications", applications older than 30 days)
-- deleted 254 students. Student records must only ever be removed deliberately by an admin.
-- migrations/019_protect_student_data.sql unschedules that job and blocks bulk deletes.

create extension if not exists pg_cron;

-- Delete rate limits, email cooldowns, and suspicious activity logs older than 1 day.
-- Runs daily at 3:30 AM (UTC). These tables hold only temporary abuse-prevention data.
select cron.schedule(
  'delete-temp-data',
  '30 3 * * *',
  $$
    begin;
      delete from rate_limits
      where created_at < now() - interval '1 day';

      delete from email_cooldowns
      where created_at < now() - interval '1 day';

      delete from suspicious_activity
      where created_at < now() - interval '1 day';
    commit;
  $$
);
