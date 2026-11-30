// Re-creates students from the import spreadsheet after data loss (used on 2026-11-30, see docs/data-recovery.md).
// Usage: DATABASE_URL=... STUDENTS_JSON=import-data/students.json node scripts/restore-students.mjs [--dry] [--mark-watched]
// Build STUDENTS_JSON from the import spreadsheet with: python3 scripts/sheet-to-json.py <file.xlsx> import-data/students.json
// - Re-creates application (approved) + portal account (password = university roll number, as before).
// - Re-uses each student's OLD account id when their surviving video_progress rows reveal it,
//   so their real watch history reconnects automatically.
// - With --mark-watched, marks every video the student can see as 90% watched (the completion threshold); never lowers real progress.
// - Skips anyone whose email or phone already exists. One transaction: all or nothing.
import { readFileSync } from 'node:fs';
import { randomBytes, scryptSync } from 'node:crypto';
import pg from 'pg';

const dry = process.argv.includes('--dry');
const markWatched = process.argv.includes('--mark-watched');
const NOTE = process.env.RESTORE_NOTE || `Restored ${new Date().toISOString().slice(0, 10)} from import sheet`;
if (!process.env.STUDENTS_JSON) throw new Error('Set STUDENTS_JSON');
const students = JSON.parse(readFileSync(process.env.STUDENTS_JSON));
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || '') ? false : { rejectUnauthorized: false } });
const hash = (roll) => { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(roll.trim().toLowerCase(), salt, 64).toString('hex')}`; };

const client = await pool.connect();
try {
  await client.query('BEGIN');
  const courses = new Map((await client.query('SELECT id, title FROM courses')).rows.map((c) => [c.title.toLowerCase(), c.id]));
  const rolls = new Set((await client.query('SELECT university_roll_number r FROM internship_applications')).rows.map((r) => r.r));
  const oldIds = new Map((await client.query(
    `SELECT DISTINCT lower(vp.student_email) e, vp.student_id id FROM video_progress vp
       LEFT JOIN profiles p ON p.id = vp.student_id WHERE p.id IS NULL`)).rows.map((r) => [r.e, r.id]));

  const restored = [], skipped = [], renamed = [];
  for (const s of students) {
    const courseId = courses.get(s.course.toLowerCase());
    if (!courseId) throw new Error(`Unknown course "${s.course}" for ${s.name}`);
    const dup = await client.query(
      `SELECT 1 FROM internship_applications WHERE email_address=$1 OR contact_number=$2
       UNION ALL SELECT 1 FROM profiles WHERE email=$1 OR phone=$2`, [s.email, s.phone]);
    if (dup.rowCount) {
      // Deleted imported student who re-applied (application exists, no account): attach old account id to the new application.
      const hasProfile = (await client.query('SELECT 1 FROM profiles WHERE email=$1 OR phone=$2', [s.email, s.phone])).rowCount;
      const oldId = oldIds.get(s.email);
      const app = (await client.query('SELECT id, university_roll_number r, course_id FROM internship_applications WHERE email_address=$1 OR contact_number=$2 ORDER BY created_at DESC LIMIT 1', [s.email, s.phone])).rows[0];
      if (!hasProfile && oldId && app) {
        await client.query(`UPDATE internship_applications SET approval_status='approved', reviewed_at=NOW(), review_note=$2 WHERE id=$1`, [app.id, NOTE]);
        const cid = app.course_id || courseId;
        await client.query(
          `INSERT INTO profiles (id, full_name, email, phone, role, college, roll_number, password_hash, application_id, course_id)
           VALUES ($1,$2,$3,$4,'student','Not specified',$5,$6,$7,$8)`,
          [oldId, s.name, s.email, s.phone, app.r, hash(app.r), app.id, cid]);
        restored.push({ id: oldId, email: s.email, courseId: cid, reused: true });
        renamed.push(`${s.name}: re-applied today, linked old account to new application (password = roll on that application)`);
        continue;
      }
      skipped.push(`${s.name} (${s.phone})`); continue;
    }

    let roll = s.univRoll;
    if (rolls.has(roll)) { let n = 2; while (rolls.has(`${s.univRoll}-${n}`)) n++; roll = `${s.univRoll}-${n}`; renamed.push(`${s.name}: ${s.univRoll} -> ${roll}`); }
    rolls.add(roll);

    const app = await client.query(
      `INSERT INTO internship_applications (student_name, father_name, mother_name, gender, date_of_birth, address, internship_topic,
         college_name, honours_subject, current_semester, class_roll_no, university_name, university_roll_number, contact_number,
         email_address, course_id, approval_status, reviewed_at, review_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'Not specified',$8,$9,$10,'Patliputra University',$11,$12,$13,$14,'approved',NOW(),$15) RETURNING id`,
      [s.name, s.father, s.mother, s.gender, s.dob, s.address, s.course, s.paper, s.sem, s.classRoll, roll, s.phone, s.email, courseId, NOTE]);
    const oldId = oldIds.get(s.email) || null;
    const prof = await client.query(
      `INSERT INTO profiles (id, full_name, email, phone, role, college, roll_number, password_hash, application_id, course_id)
       VALUES (COALESCE($1::uuid, gen_random_uuid()),$2,$3,$4,'student','Not specified',$5,$6,$7,$8) RETURNING id`,
      [oldId, s.name, s.email, s.phone, roll, hash(roll), app.rows[0].id, courseId]);
    restored.push({ id: prof.rows[0].id, email: s.email, courseId, reused: !!oldId });
  }

  // --mark-watched: every published video each restored student can see -> at least 90% watched and completed.
  let progressRows = 0;
  for (const r of markWatched ? restored : []) {
    const res = await client.query(
      `INSERT INTO video_progress (student_id, student_email, video_id, total_seconds_watched, completion_percentage, is_completed,
         last_watched_position, watched_intervals, completed_at)
       SELECT $1, $2, v.id, CEIL(v.duration_seconds*0.9)::int, 90, true, CEIL(v.duration_seconds*0.9)::int,
              jsonb_build_array(jsonb_build_array(0, CEIL(v.duration_seconds*0.9)::int)), NOW()
         FROM videos v JOIN modules m ON m.id = v.module_id AND m.is_published
          AND (m.is_mandatory OR EXISTS (SELECT 1 FROM course_modules cm WHERE cm.module_id = m.id AND cm.course_id = $3))
        WHERE v.is_published AND v.archived_at IS NULL
       ON CONFLICT (student_id, video_id) DO UPDATE SET
         total_seconds_watched = GREATEST(video_progress.total_seconds_watched, EXCLUDED.total_seconds_watched),
         completion_percentage = GREATEST(video_progress.completion_percentage, EXCLUDED.completion_percentage),
         last_watched_position = GREATEST(video_progress.last_watched_position, EXCLUDED.last_watched_position),
         watched_intervals = CASE WHEN video_progress.is_completed THEN video_progress.watched_intervals ELSE EXCLUDED.watched_intervals END,
         is_completed = true,
         completed_at = COALESCE(video_progress.completed_at, NOW()), updated_at = NOW()`,
      [r.id, r.email, r.courseId]);
    progressRows += res.rowCount;
  }

  const orphansLeft = (await client.query(
    `SELECT count(*)::int n FROM video_progress vp LEFT JOIN profiles p ON p.id=vp.student_id WHERE p.id IS NULL`)).rows[0].n;
  const counts = (await client.query(
    `SELECT (SELECT count(*) FROM internship_applications)::int apps, (SELECT count(*) FROM profiles WHERE role='student')::int students`)).rows[0];
  console.log({ restored: restored.length, reusedOldId: restored.filter((r) => r.reused).length, skipped, renamed, progressRows, orphansLeft, after: counts });
  if (dry) { await client.query('ROLLBACK'); console.log('DRY RUN - rolled back, nothing saved'); }
  else { await client.query('COMMIT'); console.log('COMMITTED'); }
} catch (e) { await client.query('ROLLBACK'); console.error('FAILED, rolled back:', e.message); process.exitCode = 1; }
finally { client.release(); await pool.end(); }
