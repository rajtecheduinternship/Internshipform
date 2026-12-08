/* eslint-disable @typescript-eslint/no-require-imports -- Isolated TypeScript server-module integration harness. */
// TEST_DATABASE_URL must be local. A random schema is created and removed; no production access.
const fs = require('node:fs'); const path = require('node:path'); const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto'); const pg = require('pg'); const ts = require('typescript');
const sharp = require('sharp'); const { NextRequest } = require('next/server');
const root = path.resolve(__dirname, '..');
const database = process.env.TEST_DATABASE_URL;
if (!database || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(database).hostname)) throw Error('Set TEST_DATABASE_URL to a local, test-capable PostgreSQL database.');
const schema = 'rts_student_edit_' + randomBytes(6).toString('hex');
const owner = new pg.Pool({ connectionString: database });
const pool = new pg.Pool({ connectionString: database, options: '-c search_path=' + schema });
const cache = new Map();
const mocks = { '@/lib/db': { getPgPool: () => pool, db: {} } };
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const mod = { exports: {} }; cache.set(file, mod.exports);
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', code)((name) => name in mocks ? mocks[name] : name.startsWith('@/') ? load(name.slice(2) + '.ts') : name === './types' ? load('lib/types.ts') : require(name), mod, mod.exports);
  cache.set(file, mod.exports); return mod.exports;
}
const sql = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\bpublic\b/g, schema);
process.env.SESSION_SECRET = 'student-edit-test-secret-never-production';
let created = false;
(async () => {
  try {
    await owner.query(`CREATE SCHEMA ${schema}`); created = true;
    await pool.query(sql('schema.sql').split('-- ==================== APPLICATION APPROVAL (007)')[0]);
    for (const file of ['007_application_approval.sql', '008_course_duration_hours.sql', '010_module_published.sql', '011_progress_identity.sql', '012_live_classes.sql', '015_class_attendance.sql', '016_syllabus_and_attendance_reports.sql', '020_permanent_student_ids.sql', '022_acceptance_letter_details.sql', '023_college_wise_classes.sql']) await pool.query(sql('migrations/' + file));
    const auth = load('lib/auth.ts'); const lms = load('lib/lms.ts'); const fields = load('lib/student-fields.ts');
    const validation = load('lib/student-edit-validation.ts'); const route = load('app/api/admin/students/[id]/route.ts');
    const courses = (await pool.query("INSERT INTO courses(title,slug,is_published) VALUES('Office skills','office',true),('Digital skills','digital',true) RETURNING id")).rows.map((row) => row.id);
    async function student(n) {
      const application = (await pool.query(`INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_name,university_roll_number,contact_number,email_address,course_id)
        VALUES($1,'Parent A','Parent B','Female','2003-01-02','Patna','Original College','Original University',$2,$3,$4,$5) RETURNING id`, ['Student ' + n, 'ROLL-' + n, '900000000' + n, `student${n}@example.test`, courses[0]])).rows[0];
      const hash = await auth.hashCustomPassword('Original-Password');
      const review = (await pool.query("SELECT * FROM review_internship_application($1,'approved','Original note',$2,'EDIT','2026-12-01')", [application.id, hash])).rows[0];
      return { id: review.profile_id, applicationId: application.id, reference: review.student_registration_id, hash };
    }
    const first = await student(1); const second = await student(2);
    const adminCookie = `${auth.ADMIN_COOKIE}=${auth.createAdminToken()}`;
    const request = (body, cookie = adminCookie, origin = 'http://localhost') => new NextRequest('http://localhost/api/admin/students/' + first.id, {
      method: body === undefined ? 'GET' : 'PATCH', headers: { host: 'localhost', origin, ...(cookie ? { cookie } : {}), 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const context = { params: Promise.resolve({ id: first.id }) };
    const patch = (body) => route.PATCH(request(body), context);
    const application = async () => (await pool.query('SELECT *,date_of_birth::text AS date_of_birth,acceptance_letter_date::text AS acceptance_letter_date FROM internship_applications WHERE id=$1', [first.applicationId])).rows[0];
    const profile = async () => (await pool.query('SELECT * FROM profiles WHERE id=$1', [first.id])).rows[0];

    assert.equal((await route.GET(request(undefined, ''), context)).status, 401);
    assert.equal((await route.PATCH(request({ full_name: 'No' }, ''), context)).status, 401);
    assert.equal((await route.PATCH(request({ full_name: 'No' }, adminCookie, 'https://evil.test'), context)).status, 403);
    assert.equal((await route.PATCH(request({ full_name: 'No' }, `${auth.SESSION_COOKIE}=${auth.createSessionToken(first.id, 0)}`), context)).status, 401);
    for (const key of ['student_registration_id', 'reference_code', 'approval_status', 'reviewed_at', 'role', 'password_hash', 'token_version', 'application_id', 'created_at', 'ip_address']) {
      assert.equal((await patch({ [key]: 'forged', full_name: 'Must not change' })).status, 400, key);
    }
    assert.equal((await profile()).full_name, 'Student 1');
    console.log('PASS admin-only and CSRF guards; issued IDs, approval/audit and account-security fields reject writes');

    const photo = 'data:image/png;base64,' + (await sharp({ create: { width: 2, height: 2, channels: 3, background: '#216043' } }).png().toBuffer()).toString('base64');
    const edited = {
      full_name: 'Priya Kumari Verma', father_name: 'Ajay Kumar Verma', mother_name: 'Anita Devi', gender: 'Female', date_of_birth: '2003-02-28',
      address: 'Patna, Bihar', phone: '+91 9234567890', email: 'PRIYA.CORRECTED@EXAMPLE.TEST', whatsapp_number: '9123456780',
      college: 'College of Commerce, Arts and Science, Patna', university_name: 'Patna University', course: 'B.Sc.', honours_subject: 'Computer Science',
      current_semester: 'Semester 5', class_roll_no: 'CLASS-51', roll_number: 'PU-ROLL-2026-0247', university_registration_number: 'PU-REG-2023-0247',
      internship_topic: 'Basic IT and Artificial Intelligence', course_id: courses[1], acceptance_letter_date: '2026-11-30', review_note: 'Corrected from verified records.',
      photo, signature: photo,
    };
    assert.equal(fields.STUDENT_FIELDS.length, 21);
    for (const field of fields.STUDENT_FIELDS) assert(field.key in edited, 'fixture exercises ' + field.key);
    const auditBefore = (await application()).reviewed_at.toISOString();
    let response = await patch(edited); assert.equal(response.status, 200, await response.text());
    const app = await application(); const account = await profile(); const normalized = validation.parseStudentEdit(edited).edit;
    for (const field of fields.STUDENT_FIELDS) {
      assert.equal(app[field.applicationColumn], normalized[field.key], 'application persists ' + field.key);
      if (field.profileColumn) assert.equal(account[field.profileColumn], normalized[field.key], 'profile syncs ' + field.key);
    }
    assert.equal(app.photo, photo); assert.equal(app.signature, photo); assert.equal(account.password_hash, first.hash);
    assert.equal(app.student_registration_id, first.reference); assert.equal(app.reviewed_at.toISOString(), auditBefore);
    response = await route.GET(request(), context); const detail = await response.json();
    for (const field of fields.STUDENT_FIELDS) assert.equal(detail.profile[field.key], normalized[field.key], 'detail reload includes ' + field.key);
    assert(!('password_hash' in detail.profile)); assert(!('token_version' in detail.profile));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const pdf = load('lib/acceptance-letter.ts').generateAcceptanceLetterPDF(app, first.reference).toString('latin1');
    const pdfText = Array.from(pdf.matchAll(/\(([^()]*)\)\s*Tj/g), (match) => match[1]).join(' ').replace(/\s+/g, ' ');
    for (const text of ['Priya Kumari Verma', 'PU-ROLL-2026-0247', 'PU-REG-2023-0247', 'Patna University', '30/11/2026']) assert(pdfText.includes(text), 'future letter uses corrected ' + text);
    console.log('PASS all 21 editable fields and both images save/reload, profile/application stay synchronized, future letters use corrected details, password/IDs/audit stay unchanged');

    response = await patch({ whatsapp_number: '', university_registration_number: '', class_roll_no: null, honours_subject: '', photo: '', signature: null });
    assert.equal(response.status, 200);
    const cleared = await application();
    for (const key of ['whatsapp_number', 'university_registration_number', 'class_roll_no', 'honours_subject', 'photo', 'signature']) assert.equal(cleared[key], null, 'clear optional ' + key);
    console.log('PASS optional fields, WhatsApp number, photo and signature can really be cleared');

    for (const body of [{ full_name: '' }, { college: '' }, { university_name: 'x'.repeat(201) }, { date_of_birth: '2026-02-30' }, { date_of_birth: '9999-12-31' }, { acceptance_letter_date: '2026-02-30' }, { email: 'not-email' }, { phone: '123' }, { whatsapp_number: 'not a number' }, { course_id: 'invalid' }, { university_name: {} }, { gender: 'invalid' }, { photo: 'https://evil.test/image.png' }, { photo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }, { signature: 'data:image/png;base64,YWJjZA==' }, { photo: photo.replace('image/png', 'image/jpeg') }, { photo: 'data:image/png;base64,' + Buffer.alloc(250 * 1024 + 1).toString('base64') }, { password: 'short' }, { reset_password: 'true' }, { password: 'Valid-Password', reset_password: true }, {}, []]) {
      response = await patch(body); assert.equal(response.status, 400, JSON.stringify(body).slice(0, 90));
    }
    const huge = new NextRequest('http://localhost/api/admin/students/' + first.id, { method: 'PATCH', headers: { host: 'localhost', origin: 'http://localhost', cookie: adminCookie }, body: ' '.repeat(700 * 1024 + 1) });
    assert.equal((await route.PATCH(huge, context)).status, 413);
    console.log('PASS strict types, real calendar dates, required/optional semantics, length/phone/email checks, image content/size checks, malformed and oversized payloads');

    response = await patch({ university_name: 'Must roll back', phone: '9345678901', roll_number: 'ROLL-2' });
    assert.equal(response.status, 409); assert.equal((await profile()).phone, '9234567890'); assert.equal((await application()).university_name, 'Patna University');
    response = await patch({ university_name: 'Must roll back', course_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
    assert.equal(response.status, 404); assert.equal((await application()).course_id, courses[1]);
    assert.equal((await application()).university_name, 'Patna University');
    console.log('PASS duplicate roll and missing course roll back the entire profile/application transaction');

    const version = (await profile()).token_version;
    response = await patch({ reset_password: true }); assert.equal(response.status, 200);
    assert(await auth.verifyPassword(edited.roll_number, (await profile()).password_hash)); assert.equal((await profile()).token_version, version + 1);
    response = await patch({ password: 'A-new-Custom-Password' }); assert.equal(response.status, 200);
    assert(await auth.verifyPassword('A-new-Custom-Password', (await profile()).password_hash));
    const orphan = (await pool.query("INSERT INTO profiles(full_name,email,phone,role) VALUES('Unlinked','orphan@example.test','9456789012','student') RETURNING id")).rows[0].id;
    await assert.rejects(lms.adminUpdateStudent(orphan, { university_name: 'Must not silently disappear' }), (error) => error.code === '22023');
    assert(await lms.adminUpdateStudent(orphan, { full_name: 'Corrected unlinked account' }));
    assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM profiles')).rows[0].n, 3);
    assert.equal((await pool.query('SELECT id FROM profiles WHERE id=$1', [second.id])).rows[0].id, second.id);
    console.log('PASS explicit password operations revoke sessions, reset uses the corrected roll, and unlinked records never silently discard application-only edits');
    console.log('All student editor integration tests passed; only isolated local fixtures were changed.');
  } finally {
    await pool.end(); if (created) await owner.query(`DROP SCHEMA ${schema} CASCADE`); await owner.end();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
