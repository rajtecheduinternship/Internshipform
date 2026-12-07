/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic browser fixtures. */
const assert = require('node:assert/strict'); const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const sharp = require('sharp'); const base = process.env.BASE_URL || 'http://localhost:3000';
const id = '11111111-2222-4333-8444-555555555555';
const c1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; const c2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
(async () => {
  const image = await sharp({ create: { width: 3, height: 2, channels: 3, background: '#216043' } }).png().toBuffer();
  const oldImage = 'data:image/png;base64,' + image.toString('base64');
  const replacement = await sharp({ create: { width: 4, height: 3, channels: 3, background: '#2743ac' } }).png().toBuffer();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 950 } });
      const errors = []; const writes = []; let discard = false; let fail = true;
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('dialog', (dialog) => discard ? dialog.accept() : dialog.dismiss());
      await page.addInitScript(() => localStorage.setItem('rts_lang', 'en'));
      let profile = {
        id, application_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', student_registration_id: '2026/003/17', reference_code: '003', approval_status: 'approved',
        full_name: 'Original Student', father_name: 'Original Father', mother_name: 'Original Mother', gender: 'Female', date_of_birth: '2003-01-02', address: 'Patna',
        phone: '9000000001', email: 'student@example.test', whatsapp_number: '9000000002', college: 'Original College', university_name: 'Original University',
        course: 'B.A.', honours_subject: 'History', current_semester: 'Semester 3', class_roll_no: 'C-17', roll_number: 'OLD-ROLL', university_registration_number: 'OLD-REG',
        internship_topic: 'Office skills', course_id: c1, acceptance_letter_date: '2026-12-01', review_note: 'Original review', photo: oldImage, signature: oldImage,
      };
      const courses = [{ id: c1, title: 'Office skills', student_count: 1 }, { id: c2, title: 'Digital skills', student_count: 0 }];
      await page.route('**/api/**', async (route) => {
        const request = route.request(); const pathname = new URL(request.url()).pathname; let data = {};
        if (pathname === `/api/admin/students/${id}`) {
          if (request.method() === 'PATCH') {
            const body = request.postDataJSON(); writes.push(body);
            if (fail) return route.fulfill({ status: 409, json: { error: 'Another student already uses this roll number.' } });
            profile = { ...profile, ...Object.fromEntries(Object.entries(body).map(([key, value]) => [key, value === '' ? null : value])) };
            data = { success: true };
          } else data = { profile, course: { title: courses.find((course) => course.id === profile.course_id)?.title || '', modules: [] } };
        } else if (pathname === '/api/admin/verify') data = { authenticated: true };
        else if (pathname === '/api/admin/students') data = { students: [{ ...profile, total_videos: 0, completed_videos: 0, watch_seconds: 0, last_login_at: null, last_activity: null }] };
        else if (pathname === '/api/admin/courses') data = { courses };
        else if (pathname === '/api/admin/submissions') data = { submissions: [] };
        else if (pathname.endsWith('/duplicate-flags')) data = { flags: {} };
        else if (pathname === '/api/admin/analytics') data = { recentSessions: [] };
        else if (pathname === '/api/admin/overview') data = { totals: {}, courses: [], daily: [] };
        else if (pathname === '/api/admin/questions') data = { questions: [] };
        else if (pathname === '/api/enquiries') data = { enquiries: [] };
        await route.fulfill({ json: data });
      });
      await page.goto(base + '/admin?section=students');
      await page.getByRole('button', { name: 'Original Student', exact: true }).click();
      await page.getByRole('button', { name: 'Edit student details & password', exact: true }).click();
      const editor = page.getByRole('region', { name: 'Edit student', exact: true });
      await editor.waitFor();
      await editor.locator('#edit-full_name').waitFor();
      for (const label of ['Student name', "Father's name", "Mother's name", 'Gender', 'Date of birth', 'Address', 'Phone (sign-in ID)', 'Email', 'WhatsApp number', 'College', 'University name', 'Degree / programme', 'Honours subject', 'Current semester', 'Class roll number', 'University roll number', 'University registration number', 'Internship topic', 'Internship course', 'Acceptance letter date', 'Internal review note']) {
        assert.equal(await editor.getByLabel(label, { exact: true }).count(), 1, label + ' is editable');
      }
      const changes = {
        'Student name': 'Priya Kumari Verma', "Father's name": 'Ajay Kumar Verma', "Mother's name": 'Anita Devi',
        'Date of birth': '2003-02-28', Address: 'Corrected address, Patna, Bihar', 'Phone (sign-in ID)': '9234567890', Email: 'priya@example.test',
        'WhatsApp number': '', College: 'Bansopan Ram Bahadur Singh Yadav College, Kanhauli, Patna', 'University name': 'Patna University',
        'Degree / programme': 'B.Sc.', 'Honours subject': 'Computer Science', 'Current semester': 'Semester 5', 'Class roll number': 'CLASS-51',
        'University roll number': 'PU-ROLL-2026-247', 'University registration number': 'PU-REG-2023-247', 'Internship topic': 'Artificial Intelligence',
        'Acceptance letter date': '2026-11-30', 'Internal review note': 'Corrected from verified college records.',
      };
      for (const [label, value] of Object.entries(changes)) await editor.getByLabel(label, { exact: true }).fill(value);
      await editor.getByLabel('Gender', { exact: true }).selectOption('Other');
      await editor.getByLabel('Internship course', { exact: true }).selectOption(c2);
      assert(await editor.getByRole('button', { name: 'Reset to roll number', exact: true }).isDisabled(), 'unsaved roll cannot be used for a password reset');
      await editor.getByLabel('Student photo', { exact: false }).setInputFiles({ name: 'corrected.png', mimeType: 'image/png', buffer: replacement });
      await editor.getByRole('button', { name: 'Remove signature', exact: true }).click();
      await editor.getByRole('button', { name: 'Hide', exact: true }).click();
      assert(await editor.isVisible(), 'declining discard keeps the complete draft');
      await editor.getByRole('button', { name: 'Save details', exact: true }).click();
      await editor.getByRole('alert').filter({ hasText: 'Another student' }).waitFor();
      assert.equal(await editor.getByLabel('University name', { exact: true }).inputValue(), 'Patna University', 'error preserves edits');
      fail = false;
      await editor.getByRole('button', { name: 'Save details', exact: true }).click();
      await editor.getByRole('status').filter({ hasText: 'Details saved.' }).waitFor();
      const body = writes[1];
      assert.equal(body.university_name, 'Patna University'); assert.equal(body.roll_number, 'PU-ROLL-2026-247');
      assert.equal(body.university_registration_number, 'PU-REG-2023-247'); assert.equal(body.course_id, c2); assert.equal(body.whatsapp_number, '');
      assert.equal(body.signature, ''); assert.equal(body.photo, 'data:image/png;base64,' + replacement.toString('base64'));
      for (const key of ['student_registration_id', 'reference_code', 'approval_status', 'reviewed_at', 'password', 'password_hash']) assert(!(key in body), key + ' is not accidentally sent');
      assert.equal(profile.student_registration_id, '2026/003/17');
      await editor.getByRole('button', { name: 'Hide', exact: true }).click();
      await page.getByRole('button', { name: 'Edit student details & password', exact: true }).click();
      assert.equal(await editor.getByLabel('University name', { exact: true }).inputValue(), 'Patna University');
      assert.equal(await editor.getByLabel('University registration number', { exact: true }).inputValue(), 'PU-REG-2023-247');
      assert.equal(await editor.getByLabel('WhatsApp number', { exact: true }).inputValue(), '');
      assert(await editor.getByRole('button', { name: 'Reset to roll number', exact: true }).isEnabled());
      assert.equal(await editor.getByRole('button', { name: 'Remove signature', exact: true }).count(), 0);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal page overflow');
      if (process.env.SCREENSHOT_DIR) {
        await editor.getByLabel('University name', { exact: true }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/student-editor-${width}.png`, fullPage: true });
      }
      discard = true; await page.close(); assert.deepEqual(errors, []);
      console.log(`PASS student editor UI ${width}px: 21 fields, images, optional clearing, changed-only save, retry, reload, unsaved-change guard and password protection`);
    }
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
