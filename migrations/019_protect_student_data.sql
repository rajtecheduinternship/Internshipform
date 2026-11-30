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
BEGIN;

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
COMMIT;
