/* eslint-disable @typescript-eslint/no-require-imports -- Isolate server modules without a database. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { NextRequest } = require('next/server');

function load(file, mocks = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(
    (name) => name in mocks ? mocks[name] : name === '@/lib/acceptance-settings' ? load('lib/acceptance-settings.ts') : require(name), mod, mod.exports,
  );
  return mod.exports;
}
const generator = load('lib/acceptance-letter.ts');
const referenceNumber = '2026/003/17';
const makePDF = (record) => generator.generateAcceptanceLetterPDF(record, referenceNumber);
const id = '11111111-2222-4333-8444-555555555555';
const application = {
  id, approval_status: 'approved', student_name: 'Ananya Kumar',
  university_registration_number: 'REG-2026-12345', university_roll_number: 'ROLL-2026-67890',
  college_name: 'A.N. College, Patna', university_name: 'Patliputra University',
  reviewed_at: '2026-12-06T20:00:00Z', created_at: '2026-01-01T00:00:00Z',
  contact_number: 'PRIVATE-PHONE', email_address: 'PRIVATE-EMAIL',
};

(async () => {
  const settings = load('lib/acceptance-settings.ts');
  assert.equal(settings.currentIstDate(new Date('2026-12-06T20:00:00Z')), '2026-12-07');
  for (const date of ['2026-12-05', '2024-02-29']) assert(settings.validLetterDate(date));
  for (const date of ['2026-02-30', '2026-02-29', '2026-13-01', '05/12/2026', '', null, '1800-01-01']) assert(!settings.validLetterDate(date));
  const chosenDatePDF = makePDF({ ...application, acceptance_letter_date: '2026-12-05' }).toString('latin1');
  assert(chosenDatePDF.includes('05/12/2026'), 'printed date uses the stored admin choice');
  assert(!chosenDatePDF.includes('07/12/2026'), 'approval audit date is not substituted for the chosen letter date');
  assert.throws(() => makePDF({ ...application, acceptance_letter_date: '2026-02-30' }));
  const pdf = makePDF(application);
  const text = pdf.toString('latin1');
  assert(text.startsWith('%PDF-'));
  assert(pdf.length < 2_000_000, 'letterhead is compressed for mobile downloads');
  for (const expected of [referenceNumber, application.student_name, application.college_name, application.university_registration_number, '07/12/2026', 'Dear Candidate,', 'We appreciate your interest', 'Thank you.']) assert(text.includes(expected), expected);
  assert(!text.includes('PRIVATE-'));
  assert(!text.includes(id), 'internal application UUID is not the printed reference');
  assert.throws(() => generator.generateAcceptanceLetterPDF(application, id));
  assert.throws(() => generator.generateAcceptanceLetterPDF(application));
  assert.throws(() => generator.generateAcceptanceLetterPDF({ ...application, student_registration_id: referenceNumber }));
  assert.equal(generator.acceptanceLetterReference(application, referenceNumber), referenceNumber);
  assert.equal(generator.acceptanceLetterReference({ ...application, student_registration_id: '2026/ADM-4/812' }, null), '2026/ADM-4/812');
  assert.equal(generator.acceptanceLetterReference({ ...application, student_registration_id: '2026/ADM-4/812' }, '2025/OLD/9'), '2025/OLD/9', 'keep existing legacy sheet reference');
  assert.equal(generator.acceptanceLetterReference(application, null), null, 'never synthesize missing references');
  assert.equal(generator.acceptanceLetterReference(application, id), null);
  assert.equal(generator.acceptanceLetterReference(application, '2026/003/17\n'), null);
  assert(text.includes(application.university_roll_number), 'show roll number alongside registration when both exist');
  assert.match(text, /\/F10 [0-9.]+ Tf[\s\S]*?\(Ananya Kumar\) Tj/, 'student name uses Times Bold');
  assert(text.includes('INTERNSHIP ACCEPTANCE LETTER'));
  assert(makePDF({ ...application, university_registration_number: null }).toString('latin1').includes(application.university_roll_number), 'required roll number fallback');
  assert(!makePDF({ ...application, university_registration_number: null, university_roll_number: '' }).toString('latin1').includes('undefined'));
  assert(!text.includes('01/01/2026'), 'not the pre-approval submission date');
  assert.equal((text.match(/\/Type \/Page\b/g) || []).length, 1);
  assert(text.includes('/Subtype /Image'), 'official letterhead embedded');
  for (const approval_status of ['pending', 'rejected', undefined]) assert.throws(() => makePDF({ ...application, approval_status }));
  assert.throws(() => makePDF({ ...application, college_name: '' }));
  assert.throws(() => makePDF({ ...application, reviewed_at: 'invalid' }));
  const longPdf = makePDF({ ...application, college_name: 'A very long affiliated college name '.repeat(8), university_name: 'A long university name '.repeat(5) });
  assert.equal((longPdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 1);
  assert.throws(() => makePDF({ ...application, college_name: 'oversized '.repeat(3000) }));
  assert(makePDF({ ...application, university_name: null }).toString('latin1').includes('Patliputra'));
  const noRegistration = makePDF({ ...application, university_registration_number: null }).toString('latin1');
  assert(!noRegistration.includes('University Registration No.:'), 'omit missing optional registration label');
  assert(noRegistration.includes('University Roll No.:'));
  const unbroken = makePDF({ ...application, college_name: 'College'.repeat(35), university_roll_number: '1234567890'.repeat(20) });
  assert.equal((unbroken.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 1, 'long unbroken fields wrap');
  const { jsPDF } = require('jspdf');
  const drawn = [];
  const images = [];
  const rectangles = [];
  class InspectedPDF extends jsPDF {
    constructor(options) {
      super(options);
      const rect = this.rect;
      this.rect = (...args) => { rectangles.push(args); return rect.apply(this, args); };
      const addImage = this.addImage;
      this.addImage = (...args) => {
        images.push({ width: args[4], height: args[5] });
        return addImage.apply(this, args);
      };
      const text = this.text;
      this.text = (value, ...args) => {
        drawn.push({ value, font: this.getFont().fontStyle, x: args[0], y: args[1], width: this.getTextWidth(value) });
        return text.call(this, value, ...args);
      };
    }
  }
  const inspected = load('lib/acceptance-letter.ts', { jspdf: { jsPDF: InspectedPDF } });
  inspected.generateAcceptanceLetterPDF(application, referenceNumber);
  assert.equal(images.length, 2, 'separate header and seal bands');
  assert.equal(rectangles.filter((args) => args[4] === null).length, 2, 'clipping rectangles must stay unpainted so their paths are not discarded before clipping');
  for (const image of images) assert(Math.abs(image.width / image.height - 1600 / 1973) < 0.00001, 'original letterhead/logo aspect ratio is preserved');
  const boldText = drawn.filter((draw) => draw.font === 'bold').map((draw) => draw.value).join(' ').replace(/\s+/g, ' ');
  for (const value of [application.student_name, application.college_name, application.university_roll_number, application.university_registration_number, application.university_name]) {
    assert(boldText.includes(value), `${value} is rendered in bold, including across wrapped lines`);
  }
  assert(drawn.some((draw) => draw.value.includes('accept your application') && draw.font === 'bold'));
  assert(drawn.some((draw) => draw.value === 'We appreciate your interest in our organization.' && draw.font === 'normal'), 'ordinary body remains regular weight');
  for (const draw of drawn.filter((draw) => draw.y >= 101)) {
    assert(draw.x >= 18 && draw.x + draw.width <= 192.01, 'text remains inside the body margins');
    assert(draw.y <= 232, 'body stays above the stamp');
  }
  drawn.length = 0;
  inspected.generateAcceptanceLetterPDF({ ...application, college_name: 'A full college name '.repeat(15), university_roll_number: '1234567890'.repeat(20) }, referenceNumber);
  for (const draw of drawn.filter((draw) => draw.y >= 101)) {
    assert(draw.x >= 18 && draw.x + draw.width <= 192.01, 'long bold fields remain inside margins');
    assert(draw.y <= 232, 'long bold fields stay above stamp');
  }
  console.log('PASS PDF: original pad, bold student/college/numbers/university/key wording, IST approval date, privacy, mixed-font wrapping, approval gates');

  let student = null;
  let record = application;
  let lookups = 0;
  let attendanceReference = referenceNumber;
  const route = load('app/api/portal/acceptance-letter/route.ts', {
    '@/lib/auth': { getSessionProfile: async () => student },
    '@/lib/db': { db: { getApplicationById: async (requested) => { lookups++; assert.equal(requested, id); return record; }, getStudentAttendanceReference: async (studentId, courseId) => { assert.equal(studentId, 'student-owner'); assert.equal(courseId, 'enrolled-course'); return attendanceReference; } } },
    '@/lib/acceptance-letter': generator,
  });
  // A client-supplied ID must never affect which application is loaded.
  const req = new NextRequest('http://localhost/api/portal/acceptance-letter?id=someone-else');
  let response = await route.GET(req);
  assert.equal(response.status, 401); assert.equal(lookups, 0);
  student = { role: 'admin', application_id: id };
  assert.equal((await route.GET(req)).status, 401);
  student = { role: 'student', application_id: null };
  assert.equal((await route.GET(req)).status, 401);
  student = { id: 'student-owner', role: 'student', application_id: id, course_id: 'enrolled-course' };
  for (record of [null, { ...application, approval_status: 'pending' }, { ...application, approval_status: 'rejected' }, { ...application, id: 'different-owner' }]) {
    response = await route.GET(req); assert.equal(response.status, 403);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
  record = application;
  response = await route.GET(req);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.match(response.headers.get('content-disposition'), /^attachment;/);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert(Buffer.from(await response.arrayBuffer()).toString('latin1').startsWith('%PDF-'));
  attendanceReference = null;
  response = await route.GET(req);
  assert.equal(response.status, 409, 'missing official reference must not yield a UUID letter');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  record = { ...application, student_registration_id: '2026/003/23' };
  response = await route.GET(req);
  assert.equal(response.status, 200, 'permanent admission ID works before an attendance sheet exists');
  assert(Buffer.from(await response.arrayBuffer()).toString('latin1').includes('2026/003/23'));
  attendanceReference = '2025/LEGACY/9';
  response = await route.GET(req);
  assert(Buffer.from(await response.arrayBuffer()).toString('latin1').includes('2025/LEGACY/9'), 'existing sheet reference wins over permanent ID');
  attendanceReference = referenceNumber;
  const originalError = console.error;
  try {
    console.error = () => {};
    record = { ...application, college_name: '' };
    response = await route.GET(req);
    assert.equal(response.status, 500);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert(!(await response.text()).includes('Student name and college are required'));
  } finally { console.error = originalError; }
  // Exercise both supported database adapters without reading or writing real records.
  const savedEnv = { USE_LOCAL_DB: process.env.USE_LOCAL_DB, DATABASE_URL: process.env.DATABASE_URL };
  let lookupError = null;
  let rows = [{ ref_no: referenceNumber }];
  let queries = 0;
  try {
    process.env.USE_LOCAL_DB = 'true';
    process.env.DATABASE_URL = 'postgresql://fixture.invalid/test';
    const local = load('lib/db.ts', { pg: { Pool: class {
      async query(sql, values) {
        queries++;
        assert.match(sql, /^SELECT ref_no FROM attendance_reports/);
        assert.deepEqual(values, ['student-owner', 'enrolled-course']);
        if (lookupError) throw lookupError;
        return { rows };
      }
    } } }).db;
    assert.equal(await local.getStudentAttendanceReference('student-owner', null), null);
    assert.equal(queries, 0, 'no unscoped lookup when enrollment is absent');
    assert.equal(await local.getStudentAttendanceReference('student-owner', 'enrolled-course'), referenceNumber);
    rows = [];
    assert.equal(await local.getStudentAttendanceReference('student-owner', 'enrolled-course'), null);
    lookupError = { code: '42P01' };
    assert.equal(await local.getStudentAttendanceReference('student-owner', 'enrolled-course'), null, 'old schema can use a permanent student ID');
    for (const code of ['08006', '42501']) {
      lookupError = { code };
      await assert.rejects(local.getStudentAttendanceReference('student-owner', 'enrolled-course'), (error) => error.code === code);
    }
    process.env.USE_LOCAL_DB = 'false';
    lookupError = null;
    const chain = {
      select(columns) { assert.equal(columns, 'ref_no'); return this; },
      eq(column, value) { assert.equal(value, column === 'student_id' ? 'student-owner' : 'enrolled-course'); return this; },
      async maybeSingle() { return { data: { ref_no: referenceNumber }, error: lookupError }; },
    };
    const hosted = load('lib/db.ts', { '@supabase/supabase-js': { createClient: () => ({ from(table) { assert.equal(table, 'attendance_reports'); return chain; } }) } }).db;
    assert.equal(await hosted.getStudentAttendanceReference('student-owner', 'enrolled-course'), referenceNumber);
    for (const code of ['42P01', 'PGRST205']) {
      lookupError = { code };
      assert.equal(await hosted.getStudentAttendanceReference('student-owner', 'enrolled-course'), null);
    }
    lookupError = { code: '42501' };
    await assert.rejects(hosted.getStudentAttendanceReference('student-owner', 'enrolled-course'), (error) => error.code === '42501');
  } finally {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
  console.log('PASS references: saved attendance ID first, admission ID before sheets, no UUID/counter fallback, private missing-ID response, scoped PostgreSQL + Supabase reads');
  console.log('PASS API: unauthenticated/admin/unlinked/revoked/missing/mismatched blocked; owner-only download; private errors');
  if (process.env.ACCEPTANCE_PREVIEW) {
    fs.writeFileSync(process.env.ACCEPTANCE_PREVIEW, pdf);
    fs.writeFileSync(process.env.ACCEPTANCE_PREVIEW.replace(/\.pdf$/, '-long.pdf'), longPdf);
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
