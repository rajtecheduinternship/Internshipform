import { getPgPool } from '@/lib/db';
import { isUuid } from '@/lib/lms';
import { LearningError } from '@/lib/learning-errors';

/** The sheet must show at least this overall attendance (admin decision). */
export const MIN_PERCENT = 90;
/** Hours each day attended counts for; must match the timing printed by lib/attendance-pdf.ts. */
const HOURS_PER_DAY = 4.5;
export function attendanceReportScope(courseId: unknown, college: unknown): { course: string | null; college: string | null } {
  if (courseId !== null && courseId !== undefined && courseId !== '' && !isUuid(courseId)) throw new LearningError('Choose a valid course.');
  if (college !== null && college !== undefined && (typeof college !== 'string' || !college.trim() || college.length > 200)) throw new LearningError('Choose a valid college.');
  const result = { course: isUuid(courseId) ? courseId as string : null, college: typeof college === 'string' ? college.trim() : null };
  if (!result.course && !result.college) throw new LearningError('Choose a college or course.');
  return result;
}
export async function reportColleges() {
  return (await getPgPool().query(`SELECT DISTINCT btrim(ap.college_name) AS college FROM profiles p
    JOIN internship_applications ap ON ap.id=p.application_id WHERE p.role='student' AND ap.approval_status='approved'
    AND btrim(ap.college_name)<>'' ORDER BY college`)).rows.map((r: { college: string }) => r.college);
}
export type ClassMark = 'present' | 'absent' | 'unmarked';
export interface SheetRow { date: string; day: number; status: 'Present' | 'Absent' }
export interface Tally { present: number; total: number; percent: number }
export interface ReportDetails {
  student_name: string; gender: string; registration_number: string; roll_number: string;
  college: string; university: string; hours: number; course_title: string;
  rows: SheetRow[];
  /** Only classes the admin explicitly approved as present. */
  recorded: Tally;
  /** What the printed sheet shows after the rules below. */
  sheet: Tally;
  unmarked_days: number;
  topped_up_days: number;
}
export interface ReportSummary {
  id: string; student_id: string; student_name: string; ref_no: string; start_date: string; end_date: string;
  recorded_percent: number; sheet_percent: number; topped_up_days: number; unmarked_days: number; total_days: number;
  missing_registration: boolean; is_published: boolean; published_at: string | null; generated_at: string;
}
export interface SheetReport extends ReportSummary { course_id: string; details: ReportDetails }

const tally = (present: number, total: number): Tally => ({ present, total, percent: total ? Math.round(present / total * 1000) / 10 : 0 });

/**
 * One sheet row per class date (several classes on one day make one row).
 *  - recorded: a day counts only if the admin approved a class that day as present.
 *  - A class nobody marked counts as attended; a day is Absent only when every class
 *    that day was explicitly marked absent.
 *  - If attendance is still below `minPercent`, or below the `minDays` the course hours need,
 *    the earliest Absent days are shown as Present until both are reached
 *    (`topped_up_days` records how many). Dates without a class are never added.
 */
export function buildSheet(classes: { date: string; mark: ClassMark }[], minPercent = MIN_PERCENT, minDays = 0) {
  const byDate = new Map<string, ClassMark[]>();
  for (const c of classes) byDate.set(c.date, [...(byDate.get(c.date) || []), c.mark]);
  const dates = [...byDate.keys()].sort();
  const total = dates.length;
  const recordedPresent = dates.filter((d) => byDate.get(d)!.includes('present')).length;
  const unmarkedDays = dates.filter((d) => !byDate.get(d)!.includes('present') && byDate.get(d)!.includes('unmarked')).length;
  const rows: SheetRow[] = dates.map((date, i) => ({ date, day: i + 1, status: byDate.get(date)!.every((m) => m === 'absent') ? 'Absent' : 'Present' }));
  const needed = Math.max(Math.ceil(total * minPercent / 100), Math.min(total, minDays));
  let present = rows.filter((r) => r.status === 'Present').length;
  let toppedUp = 0;
  for (const row of rows) {
    if (present >= needed) break;
    if (row.status === 'Absent') { row.status = 'Present'; present++; toppedUp++; }
  }
  return { rows, recorded: tally(recordedPresent, total), sheet: tally(present, total), unmarked_days: unmarkedDays, topped_up_days: toppedUp };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(value: unknown, name: string) {
  if (typeof value !== 'string' || !DATE.test(value) || Number.isNaN(+new Date(`${value}T00:00:00Z`))) throw new LearningError(`${name} must be a valid date.`);
  return value;
}
const ISTDATE = "(lc.starts_at AT TIME ZONE 'Asia/Kolkata')::date";
const SUMMARY = `r.id, r.student_id, p.full_name AS student_name, r.ref_no, r.start_date::text, r.end_date::text, r.is_published, r.published_at, r.generated_at,
  (r.details->'recorded'->>'percent')::float AS recorded_percent, (r.details->'sheet'->>'percent')::float AS sheet_percent,
  (r.details->>'topped_up_days')::int AS topped_up_days, (r.details->>'unmarked_days')::int AS unmarked_days, (r.details->'sheet'->>'total')::int AS total_days,
  COALESCE(r.details->>'registration_number','')='' AS missing_registration`;

export async function classDateRange(courseId: unknown, college?: unknown) {
  const filter = attendanceReportScope(courseId, college);
  const r = (await getPgPool().query(`SELECT MIN(${ISTDATE})::text AS first, MAX(${ISTDATE})::text AS last, COUNT(DISTINCT ${ISTDATE})::int AS days
    FROM live_classes lc WHERE ($1::uuid IS NULL OR lc.course_id=$1) AND lc.is_published AND NOT lc.is_cancelled AND lc.starts_at<=clock_timestamp()
    AND ($2::text IS NULL OR lc.college_name IS NULL OR lc.college_name=$2)
    AND ($2::text IS NULL OR EXISTS(SELECT 1 FROM profiles p JOIN internship_applications ap ON ap.id=p.application_id
      WHERE p.course_id=lc.course_id AND p.role='student' AND ap.approval_status='approved' AND btrim(ap.college_name)=$2))`, [filter.course, filter.college])).rows[0];
  return { first: r.first as string | null, last: r.last as string | null, days: r.days as number };
}

/**
 * mode 'new'    – only approved students who have no sheet yet (a later batch, e.g. a new college). Existing sheets are left untouched.
 * mode 'drafts' – rebuild sheets that are still drafts. Published sheets are never changed here; hide one first to redo it.
 */
export async function generateReports(courseId: unknown, startDate: unknown, endDate: unknown, _refCode?: unknown, mode: unknown = 'new', college?: unknown): Promise<{ generated: number; kept: number; class_days: number; skipped: string[] }> {
  if (mode !== 'new' && mode !== 'drafts') throw new LearningError('Choose what to generate.');
  const filter = attendanceReportScope(courseId, college);
  const start = validDate(startDate, 'Start date'), end = validDate(endDate, 'End date');
  if (end < start) throw new LearningError('End date must not be before the start date.');
  if (+new Date(`${end}T00:00:00Z`) - +new Date(`${start}T00:00:00Z`) > 366 * 86400000) throw new LearningError('Choose a range of at most one year.');
  if (!filter.course) {
    const courses = (await getPgPool().query(`SELECT DISTINCT p.course_id AS id, c.title FROM profiles p
      JOIN courses c ON c.id=p.course_id JOIN internship_applications ap ON ap.id=p.application_id
      WHERE p.role='student' AND ap.approval_status='approved' AND btrim(ap.college_name)=$1 ORDER BY c.title`, [filter.college])).rows;
    const result = { generated: 0, kept: 0, class_days: 0, skipped: [] as string[] };
    // Each course commits independently; explicitly report any skipped/failed courses.
    for (const course of courses) {
      try {
        const part = await generateReports(course.id, start, end, undefined, mode, filter.college);
        result.generated += part.generated; result.kept += part.kept; result.class_days += part.class_days;
      } catch (e) {
        if (!(e instanceof LearningError)) console.error('Attendance generation failed for a course; sensitive details suppressed.');
        result.skipped.push(`${course.title}: ${e instanceof LearningError ? e.message : 'Could not generate; retry this course.'}`);
      }
    }
    if (!courses.length) throw new LearningError('No approved students belong to this college.', 409);
    return result;
  }
  const db = await getPgPool().connect();
  try {
    await db.query('BEGIN');
    const course = (await db.query('SELECT title, duration_hours FROM courses WHERE id=$1', [courseId])).rows[0];
    if (!course) throw new LearningError('Course not found.', 404);
    const classes = (await db.query(`SELECT lc.id, lc.college_name, ${ISTDATE}::text AS date FROM live_classes lc
      WHERE lc.course_id=$1 AND lc.is_published AND NOT lc.is_cancelled AND lc.starts_at<=clock_timestamp() AND ${ISTDATE} BETWEEN $2::date AND $3::date`, [courseId, start, end])).rows as { id: string; college_name: string | null; date: string }[];
    if (!classes.length) throw new LearningError('No published classes took place in this date range, so there is nothing to put on a sheet.', 409);
    const students = (await db.query(`SELECT p.id, p.full_name, ap.student_registration_id, ap.gender, ap.university_registration_number AS reg, ap.university_roll_number AS roll, ap.college_name AS college, ap.university_name AS university
      FROM profiles p JOIN internship_applications ap ON ap.id=p.application_id
      WHERE p.course_id=$1 AND p.role='student' AND ap.approval_status='approved' AND ($2::text IS NULL OR btrim(ap.college_name)=$2) ORDER BY p.full_name, p.id FOR UPDATE OF p`, [courseId, filter.college])).rows;
    if (!students.length) throw new LearningError('No approved students are enrolled in this course.', 409);
    const existing = new Map((await db.query('SELECT student_id, is_published FROM attendance_reports WHERE course_id=$1', [courseId])).rows.map((r: { student_id: string; is_published: boolean }) => [r.student_id, r.is_published] as [string, boolean]));
    const todo = students.filter((st) => mode === 'new' ? !existing.has(st.id) : existing.get(st.id) === false);
    const kept = students.length - todo.length;
    if (!todo.length) throw new LearningError(mode === 'new' ? 'Every approved student already has a sheet. Nothing new to generate.' : 'There are no draft sheets to rebuild. Hide a published sheet first if it must be redone.', 409);
    const marks = (await db.query('SELECT class_id, student_id, status FROM class_attendance WHERE class_id=ANY($1::uuid[]) AND student_id=ANY($2::uuid[])',
      [classes.map((c) => c.id), todo.map((s) => s.id)])).rows as { class_id: string; student_id: string; status: string }[];
    const markOf = new Map(marks.map((m) => [`${m.class_id}:${m.student_id}`, m.status === 'present' ? 'present' : m.status === 'absent' ? 'absent' : 'unmarked'] as [string, ClassMark]));
    let generated = 0;
    let withoutClasses = 0;
    const includedDates = new Set<string>();
    for (const s of todo) {
      const applicableClasses = classes.filter((c) => c.college_name === null || c.college_name === (s.college || '').trim());
      if (!applicableClasses.length) { withoutClasses++; continue; }
      applicableClasses.forEach((c) => includedDates.add(c.date));
      const sheet = buildSheet(applicableClasses.map((c) => ({ date: c.date, mark: markOf.get(`${c.id}:${s.id}`) || 'unmarked' })), MIN_PERCENT, Math.ceil((course.duration_hours || 90) / HOURS_PER_DAY));
      const details: ReportDetails = {
        student_name: s.full_name, gender: s.gender || '', registration_number: (s.reg || '').trim(), roll_number: (s.roll || '').trim(),
        college: (s.college || '').trim(), university: (s.university || '').trim(), hours: course.duration_hours || 90, course_title: course.title, ...sheet,
      };
      // Legacy documents retain their reference. Every new document uses the permanent student ID.
      const prior = (await db.query('SELECT ref_no FROM attendance_reports WHERE student_id=$1 AND course_id=$2 FOR UPDATE', [s.id, courseId])).rows[0];
      const refNo = prior?.ref_no || s.student_registration_id;
      if (!refNo) throw new LearningError('Student IDs are missing. Apply migration 020 before generating sheets.', 409);
      const saved = await db.query(`INSERT INTO attendance_reports(student_id,course_id,ref_no,start_date,end_date,min_percent,details)
        VALUES($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT(student_id,course_id) DO UPDATE SET ref_no=EXCLUDED.ref_no,start_date=EXCLUDED.start_date,end_date=EXCLUDED.end_date,min_percent=EXCLUDED.min_percent,
          details=EXCLUDED.details,is_published=false,published_at=NULL,generated_at=clock_timestamp() WHERE NOT attendance_reports.is_published`, [s.id, courseId, refNo, start, end, MIN_PERCENT, JSON.stringify(details)]);
      generated += saved.rowCount || 0;
    }
    if (withoutClasses === todo.length) throw new LearningError('No published classes took place for the selected students’ college in this date range.', 409);
    await db.query('COMMIT');
    return { generated, kept: kept + todo.length - generated - withoutClasses, class_days: includedDates.size, skipped: withoutClasses ? [`${withoutClasses} student(s) have no classes scheduled for their college in this date range.`] : [] };
  } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
}

/** Approved, enrolled students with no sheet yet. */
export async function missingCount(courseId: unknown, college?: unknown) {
  const filter = attendanceReportScope(courseId, college);
  return (await getPgPool().query(`SELECT COUNT(*)::int AS n FROM profiles p JOIN internship_applications ap ON ap.id=p.application_id
    WHERE ($1::uuid IS NULL OR p.course_id=$1) AND p.role='student' AND ap.approval_status='approved'
    AND ($2::text IS NULL OR btrim(ap.college_name)=$2)
    AND NOT EXISTS (SELECT 1 FROM attendance_reports r WHERE r.student_id=p.id AND r.course_id=p.course_id)`, [filter.course, filter.college])).rows[0].n as number;
}

export async function listReports(courseId: unknown, college?: unknown) {
  const filter = attendanceReportScope(courseId, college);
  return (await getPgPool().query(`SELECT ${SUMMARY} FROM attendance_reports r JOIN profiles p ON p.id=r.student_id
    JOIN internship_applications ap ON ap.id=p.application_id WHERE ($1::uuid IS NULL OR r.course_id=$1)
    AND ($2::text IS NULL OR btrim(ap.college_name)=$2) ORDER BY p.full_name, p.id`, [filter.course, filter.college])).rows as ReportSummary[];
}

export const ATTENDANCE_PUBLICATION_LOCK = 'SELECT pg_advisory_xact_lock(194217,1)';

/** ids omitted = every sheet within exactly the selected college/course scope. */
export async function setReportsPublished(courseId: unknown, ids: unknown, published: unknown, college?: unknown) {
  const filter = attendanceReportScope(courseId, college);
  if (typeof published !== 'boolean') throw new LearningError('Invalid request.');
  if (ids !== undefined && ids !== null && (!Array.isArray(ids) || !ids.length || ids.length > 2000 || !ids.every(isUuid))) throw new LearningError('Select at least one sheet.');
  const client = await getPgPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(ATTENDANCE_PUBLICATION_LOCK);
    const r = await client.query(`UPDATE attendance_reports r SET is_published=$3, ref_final=ref_final OR $3, published_at=CASE WHEN $3 THEN COALESCE(r.published_at,clock_timestamp()) ELSE NULL END
    FROM profiles p JOIN internship_applications ap ON ap.id=p.application_id
    WHERE r.student_id=p.id AND ($1::uuid IS NULL OR r.course_id=$1) AND ($4::text IS NULL OR btrim(ap.college_name)=$4)
    AND ($2::uuid[] IS NULL OR r.id=ANY($2::uuid[])) AND r.is_published<>$3 RETURNING r.id`, [filter.course, (ids as string[] | null | undefined) ?? null, published, filter.college]);
    await client.query('COMMIT');
    return { updated: r.rowCount || 0 };
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

async function one(where: string, params: unknown[]) {
  const row = (await getPgPool().query(`SELECT ${SUMMARY}, r.course_id, r.details FROM attendance_reports r JOIN profiles p ON p.id=r.student_id WHERE ${where}`, params)).rows[0];
  return (row as SheetReport | undefined) || null;
}
export async function adminReport(id: unknown) {
  if (!isUuid(id)) throw new LearningError('Sheet not found.', 404);
  const r = await one('r.id=$1', [id]); if (!r) throw new LearningError('Sheet not found.', 404); return r;
}
/** A student only ever sees their own, published sheet for their current course. */
export async function studentReport(studentId: string, courseId: string | null | undefined) {
  if (!isUuid(studentId) || !isUuid(courseId)) return null;
  return one('r.student_id=$1 AND r.course_id=$2 AND r.is_published', [studentId, courseId]);
}
