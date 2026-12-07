/* eslint-disable @typescript-eslint/no-require-imports -- Browser regression test. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(() => localStorage.setItem('rts_lang', 'en'));
      let fail = true;
      await page.route('**/api/**', async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === '/api/portal/acceptance-letter') {
          return fail
            ? route.fulfill({ status: 403, json: { error: 'Your application is no longer approved.' } })
            : route.fulfill({ contentType: 'application/pdf', body: Buffer.from('%PDF-1.3\n% Synthetic download fixture\n%%EOF') });
        }
        const data = pathname === '/api/portal/me'
          ? { profile: { id: 'student', full_name: 'Ananya Kumar', email: 'student@example.test', phone: '9000000000' } }
          : { courses: [], classes: [], exams: [], attendance: [] };
        return route.fulfill({ json: data });
      });
      for (const pathname of ['/portal/account', '/portal/videos']) {
        await page.goto(base + pathname);
        const button = page.getByRole('button', { name: 'Download acceptance letter (PDF)', exact: true });
        await button.waitFor();
        fail = true;
        await button.click();
        await page.getByRole('alert').filter({ hasText: 'Your application is no longer approved.' }).waitFor();
        assert(await button.isEnabled(), 'error permits retry');
        fail = false;
        const downloadEvent = page.waitForEvent('download');
        await button.click();
        const download = await downloadEvent;
        assert.equal(download.suggestedFilename(), 'RTS-Acceptance-Letter.pdf');
        assert.equal(await download.failure(), null);
        const card = page.getByRole('region', { name: 'Acceptance letter', exact: true });
        await card.getByRole('alert').waitFor({ state: 'hidden' });
        assert.equal(await card.getByRole('alert').count(), 0, 'retry clears the letter error');
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no horizontal overflow');
        if (process.env.ACCEPTANCE_SCREENSHOT && pathname === '/portal/account') {
          await page.screenshot({ path: process.env.ACCEPTANCE_SCREENSHOT.replace('.png', `-${width}.png`), fullPage: true });
        }
      }
      assert.deepEqual(errors, []);
      await page.close();
      console.log(`PASS UI ${width}px: account + learning home, error/retry, PDF download, no overflow or browser errors`);
    }
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
