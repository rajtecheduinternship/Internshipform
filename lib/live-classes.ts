import { getPgPool } from '@/lib/db';
import { isUuid } from '@/lib/lms';
import { LearningError, text } from '@/lib/learning-errors';

export interface LiveClass {
  id: string; college_name: string | null; course_id: string; module_id: string | null; title: string; description: string;
  meet_url: string; starts_at: string; ends_at: string; is_published: boolean; is_cancelled: boolean;
  course_title: string; module_title: string | null;
}
export function validateClass(raw: Record<string, unknown>, allCourses = false, legacyCollege = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new LearningError('Invalid class data.');
  if (allCourses ? raw.module_id : (!isUuid(raw.course_id) || (raw.module_id && !isUuid(raw.module_id)))) throw new LearningError('Choose a valid course and module.');
  const meet = String(raw.meet_url || '').trim();
  if (!/^https:\/\/meet\.google\.com\/(?:meet\/)?[a-z]{3}-[a-z]{4}-[a-z]{3}(?:\?[^\s#]*)?$/.test(meet)) throw new LearningError('Enter a Google Meet link such as https://meet.google.com/abc-defg-hij.');
  const start = new Date(String(raw.starts_at || ''));
  const end = new Date(String(raw.ends_at || ''));
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || +end <= +start) throw new LearningError('End time must be after start time.');
  if ((raw.is_published !== undefined && typeof raw.is_published !== 'boolean') || (raw.is_cancelled !== undefined && typeof raw.is_cancelled !== 'boolean')) throw new LearningError('Invalid publication or cancellation state.');
  return { college_name: legacyCollege && (raw.college_name == null || raw.college_name === '') ? null : text(raw.college_name, 200, 'College'), course_id: allCourses ? '' : raw.course_id, module_id: raw.module_id || null, title: text(raw.title, 200, 'Title'), description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 3000) : '', meet_url: meet, starts_at: start.toISOString(), ends_at: end.toISOString(), is_published: raw.is_published === true, is_cancelled: raw.is_cancelled === true };
}
export async function classColleges(): Promise<string[]> {
  return (await getPgPool().query(`SELECT college FROM (
    SELECT DISTINCT btrim(college_name) AS college FROM internship_applications
    UNION SELECT college_name FROM live_classes WHERE college_name IS NOT NULL
  ) colleges WHERE college<>'' ORDER BY college`)).rows.map((r: { college: string }) => r.college);
}
async function requireCollege(db: import('pg').PoolClient, college: string) {
  const known = await db.query(`SELECT 1 FROM internship_applications WHERE btrim(college_name)=$1
    UNION ALL SELECT 1 FROM live_classes WHERE college_name=$1 LIMIT 1`, [college]);
  if (!known.rowCount) throw new LearningError('Choose a college from the list.');
}
export async function saveClass(raw: Record<string, unknown>, id?: string) {
  if (id && !isUuid(id)) throw new LearningError('Invalid class.', 404);
  const db = await getPgPool().connect();
  try {
    await db.query('BEGIN');
    const old = id ? (await db.query('SELECT college_name,course_id,module_id,starts_at FROM live_classes WHERE id=$1 FOR UPDATE', [id])).rows[0] : null;
    if (id && !old) throw new LearningError('Class not found.', 404);
    const d = validateClass(raw, false, !!old && old.college_name === null);
    if (old) {
      if ((old.college_name !== d.college_name || old.course_id !== d.course_id || old.module_id !== d.module_id || +old.starts_at !== +new Date(d.starts_at)) && (await db.query('SELECT 1 FROM class_attendance WHERE class_id=$1 LIMIT 1', [id])).rowCount) throw new LearningError('The college, course, module and start time cannot be changed after attendance activity. Create a new class instead.', 409);
    }
    if (d.college_name !== null) await requireCollege(db, d.college_name);
    const applicable = await db.query(`SELECT 1 FROM courses c WHERE c.id=$1 AND ($2::uuid IS NULL OR EXISTS (
      SELECT 1 FROM modules m WHERE m.id=$2 AND (m.is_mandatory OR EXISTS (SELECT 1 FROM course_modules cm WHERE cm.course_id=c.id AND cm.module_id=m.id))))`, [d.course_id, d.module_id]);
    if (!applicable.rowCount) throw new LearningError('The module must belong to the selected course.');
    const values = Object.values(d);
    const result = id
      ? await db.query(`UPDATE live_classes SET college_name=$1,course_id=$2,module_id=$3,title=$4,description=$5,meet_url=$6,starts_at=$7,ends_at=$8,is_published=$9,is_cancelled=$10 WHERE id=$11 RETURNING *`, [...values, id])
      : await db.query(`INSERT INTO live_classes(college_name,course_id,module_id,title,description,meet_url,starts_at,ends_at,is_published,is_cancelled) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, values);
    await db.query('COMMIT'); return result.rows[0];
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
}
/** All courses, but always restricted to the selected college. */
export async function saveClassForAllCourses(raw: Record<string, unknown>) {
  const d = validateClass({ ...raw, module_id: null }, true); const db = await getPgPool().connect();
  try {
    await db.query('BEGIN');
    await requireCollege(db, text(d.college_name, 200, 'College'));
    const courses = (await db.query('SELECT id FROM courses ORDER BY created_at')).rows as { id: string }[];
    if (!courses.length) throw new LearningError('There are no courses to schedule a class for.');
    const rows = [];
    for (const c of courses) rows.push((await db.query(`INSERT INTO live_classes(college_name,course_id,module_id,title,description,meet_url,starts_at,ends_at,is_published,is_cancelled) VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [d.college_name, c.id, d.title, d.description, d.meet_url, d.starts_at, d.ends_at, d.is_published, d.is_cancelled])).rows[0]);
    await db.query('COMMIT'); return rows;
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
}
// Resolve the audience from the current application, never a browser-supplied college.
export async function listClasses(courseId?: string | null, studentId?: string) {
  if (courseId !== undefined && (!isUuid(courseId) || !isUuid(studentId))) return [];
  const result = await getPgPool().query(`SELECT lc.*, c.title AS course_title, m.title AS module_title
    FROM live_classes lc JOIN courses c ON c.id=lc.course_id LEFT JOIN modules m ON m.id=lc.module_id
    ${courseId === undefined ? '' : `WHERE lc.course_id=$1 AND c.is_published AND lc.is_published
      AND EXISTS (SELECT 1 FROM profiles p JOIN internship_applications ap ON ap.id=p.application_id
        WHERE p.id=$2 AND p.course_id=lc.course_id AND p.role='student' AND ap.approval_status='approved'
          AND (lc.college_name IS NULL OR lc.college_name=btrim(ap.college_name)))
      AND (lc.module_id IS NULL OR (m.is_published AND (m.is_mandatory OR EXISTS (
        SELECT 1 FROM course_modules cm WHERE cm.course_id=c.id AND cm.module_id=m.id))))`}
    ORDER BY lc.starts_at DESC`, courseId === undefined ? [] : [courseId, studentId]);
  return result.rows as LiveClass[];
}

/** Public notice-board teaser only. Never expose class titles, course IDs or Meet links. */
export async function publicClassNotice() {
  const result = await getPgPool().query(`SELECT lc.created_at FROM live_classes lc
    JOIN courses c ON c.id=lc.course_id LEFT JOIN modules m ON m.id=lc.module_id
    WHERE lc.is_published AND NOT lc.is_cancelled AND lc.ends_at>NOW() AND c.is_published
      AND (lc.module_id IS NULL OR (m.is_published AND (m.is_mandatory OR EXISTS (
        SELECT 1 FROM course_modules cm WHERE cm.course_id=c.id AND cm.module_id=m.id))))
    ORDER BY lc.created_at DESC LIMIT 1`);
  return result.rowCount ? {
    id: 'online-class-notice',
    message: 'Online classes are scheduled on Google Meet. Students: sign in to view your course calendar. | Google Meet पर ऑनलाइन कक्षाएँ निर्धारित हैं। छात्र: अपने कोर्स का कैलेंडर देखने के लिए लॉगिन करें।',
    created_at: result.rows[0].created_at, link_url: '/portal/classes', is_active: true, sort_order: -1,
  } : null;
}
