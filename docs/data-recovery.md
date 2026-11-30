# Data recovery runbook

What to do when students, applications or progress go missing from the production database.

## What happened on 30 Nov 2026

A pg_cron job from `cron.sql` (`delete-old-applications`) deleted every application older than 30 days at 03:00 UTC.
Each student account was linked to its application with `ON DELETE CASCADE`, so 254 accounts were also deleted,
along with their certificates, exam/practice attempts and attendance. The project was on the Supabase Free plan, which has no backups.

They were restored the same day from the original import spreadsheet with `scripts/restore-students.mjs`.
Video progress has no foreign key to accounts, so it survived; recreating each account with its old id reconnected it.

## What now protects the data

| Protection | Where |
|---|---|
| No cron job deletes applications or accounts | `cron.sql` |
| Deleting an application is refused while an account or certificate uses it (`ON DELETE RESTRICT`) | `migrations/019_protect_student_data.sql` |
| One statement can delete at most 5 rows from `internship_applications`, `profiles` or `certificates`; `TRUNCATE` on them is refused | migration 019 |
| Encrypted daily backup, kept 30 days | `.github/workflows/db-backup.yml` |
| Alarm (failed run + GitHub email) if the student count falls more than 5% in a day | same workflow |
| Manual backup before any hand-run SQL | `scripts/backup-db.sh` |

For a deliberate bulk delete, take a backup first, then:

```sql
BEGIN;
SET LOCAL app.allow_bulk_delete = 'on';
DELETE FROM ...;
COMMIT;
```

## One-time setup

1. Run `migrations/019_protect_student_data.sql` in the Supabase SQL editor.
2. GitHub → repository → Settings → Secrets and variables → Actions → add:
   - `BACKUP_DATABASE_URL`: the **session pooler** connection string (Supabase → Connect → Session pooler, port 5432).
   - `BACKUP_PASSPHRASE`: a long random passphrase. Store a copy in a password manager; without it backups cannot be decrypted.
3. Actions → "Daily database backup" → Run workflow, and check it goes green.
4. Consider the Supabase Pro plan: daily backups for 7 days, plus point-in-time recovery as an add-on.

## When data goes missing

1. **Stop the cause.** Check for scheduled jobs and what they did:
   ```sql
   select jobid, jobname, schedule, active from cron.job;
   select start_time, status, return_message from cron.job_run_details order by start_time desc limit 20;
   ```
   Unschedule anything destructive: `select cron.unschedule('<jobname>');`
2. **Freeze writes to the affected tables if possible.** Do not ask students to re-register; that makes merging harder.
3. **Back up the current state** before changing anything: `DATABASE_URL=... scripts/backup-db.sh`.
4. **Restore.** Pick one:
   - **From the daily backup.** GitHub → Actions → Daily database backup → latest run from *before* the loss → download the artifact, then:
     ```bash
     gpg --decrypt db-YYYYMMDD-HHMM.dump.gpg > backup.dump
     ```
     Restore it into a scratch database (a local Postgres 17, or a new Supabase project), not over production:
     ```bash
     createdb rts_restore && pg_restore --no-owner --dbname=rts_restore backup.dump
     ```
     Then copy only the missing rows back into production, parents before children: `internship_applications` → `profiles` → `certificates`, `video_progress`, `exam_attempts`, `practice_attempts`, `class_attendance`. Skip ids that already exist (`ON CONFLICT (id) DO NOTHING`).
   - **From the import spreadsheet** (students who were bulk-imported, when there is no backup):
     ```bash
     python3 scripts/sheet-to-json.py ~/Downloads/<sheet>.xlsx import-data/students.json
     DATABASE_URL=... STUDENTS_JSON=import-data/students.json node scripts/restore-students.mjs --dry
     DATABASE_URL=... STUDENTS_JSON=import-data/students.json node scripts/restore-students.mjs
     ```
     Add `--mark-watched` to mark every visible video as 90% watched. Restored accounts use the roll number as the password again.
5. **Verify.** Count students, check that no `video_progress` rows lack an account, and log in as a test student:
   ```sql
   select count(*) from profiles where role = 'student';
   select count(*) from video_progress vp left join profiles p on p.id = vp.student_id where p.id is null;
   ```
