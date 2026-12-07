/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic browser regression fixtures. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://localhost:3000';
const fixture = {
  id: '11111111-2222-4333-8444-555555555555', student_name: 'Aditya Kumar Singh',
  college_name: 'Bansopan Ram Bahadur Singh Yadav College, Kanhauli, Patna',
  father_name: 'Sample Parent', mother_name: 'Sample Parent', date_of_birth: '2003-01-01',
  email_address: 'student@example.test', contact_number: '9000000000', gender: 'Male', address: 'Patna',
  internship_topic: 'Basic IT', university_roll_number: '232130405017', university_name: 'Patliputra University',
  university_registration_number: '231410012345', approval_status: 'pending', created_at: '2026-12-01T00:00:00Z',
};
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 950 } });
      const errors = []; const writes = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(() => localStorage.setItem('rts_lang', 'en'));
      let application = { ...fixture };
      await page.route('**/api/**', async (route) => {
        const request = route.request(); const pathname = new URL(request.url()).pathname;
        let data = {};
        if (request.method() !== 'GET') {
          const body = request.postDataJSON(); writes.push({ pathname, body });
          application = { ...application, approval_status: 'approved', reference_code: body.reference_code,
            acceptance_letter_date: body.letter_date, student_registration_id: `2026/${body.reference_code}/17`, reviewed_at: '2026-12-07T10:00:00Z' };
          data = pathname.endsWith('approve-all') ? { approved: 1, failed: [], remaining: 0 } : { review: { ...application, changed: true } };
        } else if (pathname === '/api/admin/verify') data = { authenticated: true };
        else if (pathname === '/api/admin/submissions') data = { submissions: [application] };
        else if (pathname.endsWith('/duplicate-flags')) data = { flags: {} };
        else if (pathname.endsWith('/duplicates')) data = { matches: [], current: application };
        else if (pathname === '/api/admin/analytics') data = { recentSessions: [] };
        else if (pathname === '/api/admin/overview') data = { totals: {}, courses: [], daily: [] };
        else if (pathname === '/api/admin/questions') data = { questions: [] };
        else if (pathname === '/api/enquiries') data = { enquiries: [] };
        await route.fulfill({ json: data });
      });
      await page.goto(base + '/admin?section=applications');
      await page.getByRole('button', { name: 'View Details', exact: true }).first().click();
      await page.getByRole('button', { name: 'Approve & enable access', exact: true }).click();
      const dialog = page.getByRole('alertdialog', { name: 'Approve this student?' });
      await dialog.getByLabel('Letter date', { exact: true }).fill('2026-12-02');
      await dialog.getByLabel('Reference code', { exact: true }).fill('BAD/CODE');
      assert.equal(await dialog.getByLabel('Reference code', { exact: true }).evaluate((input) => input.checkValidity()), false);
      await dialog.getByRole('button', { name: 'Approve student', exact: true }).click();
      assert.equal(writes.length, 0, 'invalid reference is not submitted');
      assert(await dialog.isVisible());
      await dialog.getByLabel('Reference code', { exact: true }).fill('RTS-09');
      assert.equal(await dialog.getByLabel('Reference code', { exact: true }).evaluate((input) => input.checkValidity()), true);
      if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/acceptance-approval-${width}.png`, fullPage: true });
      await dialog.getByRole('button', { name: 'Approve student', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(writes[0].body.letter_date, '2026-12-02'); assert.equal(writes[0].body.reference_code, 'RTS-09');
      await page.getByText('2026/RTS-09/17', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Close application details', exact: true }).click();
      application = { ...fixture };
      await page.goto(base + '/admin?section=applications');
      await page.getByRole('button', { name: 'Approve all pending (1)', exact: true }).click();
      const bulk = page.getByRole('alertdialog', { name: 'Approve all pending applications?' });
      await bulk.getByLabel('Letter date', { exact: true }).fill('2026-12-03');
      await bulk.getByLabel('Reference code', { exact: true }).fill('BULK-4');
      await bulk.getByRole('button', { name: 'Approve all', exact: true }).click();
      await bulk.waitFor({ state: 'hidden' });
      await page.getByText('Approved 1 applications.', { exact: true }).waitFor();
      assert.equal(writes[1].body.letter_date, '2026-12-03'); assert.equal(writes[1].body.reference_code, 'BULK-4');
      application = { ...application, approval_status: 'rejected' };
      await page.goto(base + '/admin?section=applications');
      await page.getByRole('button', { name: 'All applications 1', exact: true }).click();
      await page.getByRole('button', { name: 'View Details', exact: true }).first().click();
      await page.getByRole('button', { name: 'Approve & enable access', exact: true }).click();
      await dialog.waitFor();
      assert.equal(await dialog.getByLabel('Reference code', { exact: true }).inputValue(), 'BULK-4');
      assert(await dialog.getByLabel('Reference code', { exact: true }).getAttribute('readonly') !== null, 'issued code is locked');
      assert.equal(await dialog.getByLabel('Letter date', { exact: true }).inputValue(), '2026-12-03');
      assert.deepEqual(errors, []);
      await page.close();
      console.log(`PASS approval UI ${width}px: date/code editing, validation, single + bulk payloads, saved details and locked issued reference`);
    }
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
