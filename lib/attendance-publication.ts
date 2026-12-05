import type { Pool, PoolClient } from 'pg';
import { getPgPool } from '@/lib/db';
import { isUuid } from '@/lib/lms';
import { LearningError } from '@/lib/learning-errors';
import { attendanceReportScope, ATTENDANCE_PUBLICATION_LOCK } from '@/lib/attendance-report';
import { buildAttendanceWorkbook, type AttendanceExportRow } from '@/lib/attendance-workbook';

const MAX_ROWS = 25_000;
export interface PublicationExport {
  id: string; college: string; course_id: string | null; selected_ids: string[] | null;
  new_count: number; overall_count: number; filename: string; workbook: Buffer; created_at: Date | string;
}
export type PublicationSummary = Pick<PublicationExport, 'id' | 'new_count' | 'overall_count' | 'filename' | 'created_at'>;
function filterScope(course: unknown, college: unknown) {
  const filter = attendanceReportScope(course, college);
  if (!filter.college) throw new LearningError('Choose a college before publishing or exporting attendance.');
  return { ...filter, college: filter.college };
}
function selected(ids: unknown): string[] | null {
  if (ids === undefined || ids === null) return null;
  if (!Array.isArray(ids) || !ids.length || ids.length > 2000 || !ids.every(isUuid)) throw new LearningError('Select between 1 and 2,000 attendance sheets.');
  return [...new Set((ids as string[]).map(id => id.toLowerCase()))].sort();
}
const ist = (value: unknown) => value ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium', hour12: false }).format(new Date(value as string | Date)) : '';
async function exportRows(db: Pool | PoolClient, course: string | null, college: string) {
  const result = await db.query(`SELECT r.id AS report_id, r.student_id, a.student_registration_id, r.ref_no,
    p.full_name AS student_name, btrim(a.college_name) AS college, c.title AS course_title,
    a.father_name, a.mother_name, a.gender, a.date_of_birth::text, a.university_name AS university,
    a.university_roll_number AS roll_number, a.university_registration_number AS registration_number,
    a.class_roll_no, a.honours_subject, a.current_semester AS semester, a.email_address AS email,
    a.contact_number AS phone, a.whatsapp_number, a.address, a.approval_status, a.created_at AS registered_at,
    r.start_date::text, r.end_date::text, (r.details->'sheet'->>'total')::int AS total_days,
    (r.details->'recorded'->>'present')::int AS recorded_present,
    (r.details->'recorded'->>'percent')::float / 100 AS recorded_percent,
    (r.details->'sheet'->>'present')::int AS sheet_present,
    (r.details->'sheet'->>'percent')::float / 100 AS sheet_percent,
    (r.details->>'unmarked_days')::int AS unmarked_days, (r.details->>'topped_up_days')::int AS topped_up_days,
    r.published_at
    FROM attendance_reports r JOIN profiles p ON p.id=r.student_id
    JOIN internship_applications a ON a.id=p.application_id JOIN courses c ON c.id=r.course_id
    WHERE r.is_published AND ($1::uuid IS NULL OR r.course_id=$1) AND btrim(a.college_name)=$2
    ORDER BY p.full_name, r.student_id, r.course_id, r.id LIMIT $3`, [course, college, MAX_ROWS + 1]);
  if (result.rows.length > MAX_ROWS) throw new LearningError('This export exceeds 25,000 sheets. Select a course to make a smaller export.', 409);
  return result.rows.map(row => ({ ...row, registered_at: ist(row.registered_at), published_at: ist(row.published_at) })) as AttendanceExportRow[];
}
const filename = (college: string, suffix: string) => `Attendance-${college.replace(/[^A-Za-z0-9-]/g, '_').slice(0, 60) || 'College'}-${suffix}.xlsx`;
const note = (college: string, course: string | null, at: Date | string, id?: string) => `College: ${college} | ${course ? 'Selected course' : 'All courses'} | Snapshot: ${ist(at)} IST${id ? ` | Batch: ${id}` : ' | Overall export (no new publication)'}`;

/** Atomic publication + workbook snapshot. A retried request returns the SAME bytes and batch. */
export async function publishAttendanceExport(course: unknown, college: unknown, ids: unknown, requestId: unknown): Promise<PublicationExport> {
  const filter = filterScope(course, college), selectedIds = selected(ids);
  if (!isUuid(requestId)) throw new LearningError('A valid publication request ID is required.');
  const client = await getPgPool().connect();
  try {
    await client.query('BEGIN');
    // Shared with publish/hide in the older JSON API. Concurrent admins cannot split or reissue a batch.
    await client.query(ATTENDANCE_PUBLICATION_LOCK);
    const prior = (await client.query('SELECT * FROM attendance_publication_exports WHERE id=$1', [requestId])).rows[0] as PublicationExport | undefined;
    if (prior) {
      if (prior.college !== filter.college || prior.course_id !== filter.course || JSON.stringify(prior.selected_ids) !== JSON.stringify(selectedIds)) throw new LearningError('This publication request belongs to a different selection. Refresh and try again.', 409);
      await client.query('COMMIT');
      return prior;
    }
    const changed = await client.query(`UPDATE attendance_reports r SET is_published=true, ref_final=true,
      published_at=COALESCE(r.published_at,clock_timestamp()) FROM profiles p JOIN internship_applications a ON a.id=p.application_id
      WHERE r.student_id=p.id AND NOT r.is_published AND ($1::uuid IS NULL OR r.course_id=$1)
      AND btrim(a.college_name)=$2 AND ($3::uuid[] IS NULL OR r.id=ANY($3::uuid[])) RETURNING r.id`, [filter.course, filter.college, selectedIds]);
    if (!changed.rows.length) throw new LearningError('No new draft sheets to publish. Previously published students are unchanged. Use Download overall Excel for the current list.', 409);
    const overall = await exportRows(client, filter.course, filter.college);
    const newIds = new Set(changed.rows.map(row => row.id as string));
    const newly = overall.filter(row => newIds.has(row.report_id as string));
    if (newly.length !== newIds.size) throw new LearningError('Student details changed while publishing. Please try again.', 409);
    const at = (await client.query('SELECT clock_timestamp() AS at')).rows[0].at as Date;
    const workbook = await buildAttendanceWorkbook(overall, newly, note(filter.college, filter.course, at, requestId as string));
    if (workbook.length > 25 * 1024 * 1024) throw new LearningError('The workbook is too large. Select a course to make a smaller export.', 409);
    const saved = (await client.query(`INSERT INTO attendance_publication_exports(id,college,course_id,selected_ids,new_count,overall_count,filename,workbook,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [requestId, filter.college, filter.course, selectedIds, newly.length, overall.length,
      filename(filter.college, requestId as string), workbook, at])).rows[0] as PublicationExport;
    await client.query('COMMIT');
    return saved;
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}

/** Fresh cumulative workbook without changing any student's publication state. */
export async function overallAttendanceExport(course: unknown, college: unknown): Promise<PublicationExport> {
  const filter = filterScope(course, college), client = await getPgPool().connect();
  try {
    await client.query('BEGIN'); await client.query(ATTENDANCE_PUBLICATION_LOCK);
    const rows = await exportRows(client, filter.course, filter.college);
    const at = (await client.query('SELECT clock_timestamp() AS at')).rows[0].at as Date;
    const workbook = await buildAttendanceWorkbook(rows, [], note(filter.college, filter.course, at));
    await client.query('COMMIT');
    return { id: '', college: filter.college, course_id: filter.course, selected_ids: null, new_count: 0, overall_count: rows.length,
      filename: filename(filter.college, `Overall-${at.toISOString().slice(0, 10)}`), workbook, created_at: at };
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
export async function publicationExport(id: unknown) {
  if (!isUuid(id)) throw new LearningError('Export not found.', 404);
  const row = (await getPgPool().query('SELECT * FROM attendance_publication_exports WHERE id=$1', [id])).rows[0] as PublicationExport | undefined;
  if (!row) throw new LearningError('Export not found.', 404);
  return row;
}
export async function publicationHistory(course: unknown, college: unknown): Promise<PublicationSummary[]> {
  const filter = filterScope(course, college);
  return (await getPgPool().query(`SELECT id,new_count,overall_count,filename,created_at FROM attendance_publication_exports
    WHERE college=$2 AND course_id IS NOT DISTINCT FROM $1::uuid ORDER BY created_at DESC,id DESC LIMIT 10`, [filter.course, filter.college])).rows;
}
