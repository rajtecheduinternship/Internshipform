This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.


## Permanent student IDs (migration 020)

Student registration IDs now belong to the application, not an attendance PDF.
The format remains `IST admission year / reference code / number` (for example,
`2026/003/123`). Admins may change the default `003` before individual or bulk
approval. The number comes from one database sequence across all years/codes;
concurrent approvals/imports are safe. Numbers are never recycled; rollbacks can
leave gaps. An issued ID and its reference code are immutable, including after
rejection, re-approval, course changes, and PDF rebuilds.

**Rollout:** Back up the database, apply
`migrations/020_permanent_student_ids.sql` after migration 019, then deploy the
application code. Do not deploy the new approval API before this migration.
The migration backfills approved applications and applications with an existing
student account, oldest first. Pending forms without accounts receive their IDs
when approved. Existing attendance references are retained; where several exist
for one student, the earliest finalized/published reference becomes the canonical
student ID. Other historic documents keep their own original references.
New numbers start above every existing attendance series, including its stored
counter. Rerunning the migration preserves assigned IDs and document references.
A fresh installation can use the updated `schema.sql`.

Approved CSV/database imports receive an ID from the same database trigger, even
if they bypass the admin API. Imports left pending receive one at approval.
Importers can supply `reference_code` (1–12 ASCII letters, digits, or hyphens),
but must not supply `student_registration_id`. ID allocation does not itself
create an account or bypass the existing course/contact validation in admission.

Attendance sheets require choosing a college in the UI, then optionally a course.
With no course selected, generation covers that college's enrolled courses,
using each course's own class dates. Listing, missing counts, selected/all-sheet
publishing and hiding all respect the same college/course scope. College-wide
generation commits one course at a time and reports skipped/failed courses;
retry the indicated course if needed. Existing published sheets are never rebuilt
until explicitly hidden. New sheets reuse the student's ID; generating sheets
never allocates or changes one. Student IDs are visible/searchable in the admin
student directory, shown in admission details, and shown on the student's profile.

Run the migration/backfill/concurrency/scope tests against a disposable PostgreSQL
instance (not production):

```sh
TEST_DATABASE_URL=postgresql://user:password@localhost:5432/test_db npm run test:student-registration
```

The tests create and remove randomly named schemas, including a fresh-install
schema, and do not read the application's `.env`.


### Synthetic local browser/API test

`scripts/seed-student-registration-demo.cjs` seeds an **empty local-only** demo
PostgreSQL database. It refuses an existing application database or a non-local
host. Set `TEST_DEMO_DATABASE_URL` to that database; optionally set `TEST_DEMO_DIR`
(default `/private/tmp/rts-student-demo`). It generates mock colleges, courses,
classes, approved/pending students and one historical attendance sheet, and writes
synthetic credentials to a private `runtime.json` outside the repository.

Start a production build locally with `USE_LOCAL_DB=true` and only the demo's
`DATABASE_URL`, `ADMIN_PASSWORD` and `SESSION_SECRET`; do not copy production
`.env`/storage credentials into a public test instance. Then run:

```sh
TEST_DEMO_CONFIG=/private/tmp/rts-student-demo/runtime.json npm run test:student-registration:e2e
```

Set `PLAYWRIGHT_MODULE` or `BROWSER_EXECUTABLE` if Playwright/Chromium are installed
outside this checkout. `BASE_URL` optionally selects a different test-server URL.
The test uses real HTTP requests and browser forms, not intercepted API responses,
and saves desktop/mobile screenshots and a JSON check summary in
`/private/tmp/rts-student-demo/screenshots` (override with `SCREENSHOT_DIR`).
The demo server and any ngrok tunnel must stay running for shared testing; anyone
using the demo should enter synthetic data only.


## Attendance publishing batches and Excel exports (migration 021)

Apply `migrations/021_attendance_publication_exports.sql` after migration 020,
**before deploying** the publication/export UI. The fresh-install `schema.sql`
includes both migrations. No production migration is run automatically.

Choose a college and leave Course on All courses to publish across the entire
college. `Publish new & download Excel` publishes only draft sheets; previously
published sheets retain their IDs and publication timestamps. Publishing selected
sheets or an individual sheet also downloads an Excel workbook automatically.
The workbook has two tabs: **Overall published** (the complete published selection
at that moment) and **Newly published** (only the sheets changed by that batch).
For example, publishing 100 then another 100 yields 100/100 rows in the first
workbook and 200/100 in the second. Each row represents one student/course sheet.
Both the permanent student ID and sheet reference ID are included, together with
personal, academic, contact, course/date and recorded/printed attendance details.
Passwords, photos/signatures, IP addresses and authentication data are excluded.
Phones/IDs are text cells, percentages are numeric percentage cells, and submitted
text is never interpreted as an Excel formula. CSV is not used because the export
requires two worksheet tabs.

`Download overall Excel` creates a current workbook without publishing anything;
its Newly published tab is empty. Published/draft counts and a status filter make
existing and waiting sheets visible separately. A missing sheet must first be
generated; publishing does not invent attendance records for ungenerated students.

Each publication uses a caller-generated request UUID. A database transaction
serializes publication/hide operations, creates the workbook before commit and
stores an immutable workbook receipt. A failed build rolls back publication. A
network/download failure can be recovered with Retry publish & download or Recent
publication exports, including after a page reload. Reusing the request UUID
returns the original bytes without publishing a second time; changing its scope
is rejected. History shows the ten most recent batches for the exact selection;
original snapshots stay unchanged if later student details/publication states
change. These files contain student data and require an admin session.
Exports support up to 25,000 published sheets per selection; choose a course for
larger colleges. Saved batch workbooks are retained in the database; include
`attendance_publication_exports` in backups and storage-capacity planning.

```sh
TEST_DATABASE_URL=postgresql://user:password@localhost:5432/test_db npm run test:attendance-publication
```

The isolated regression suite tests 100 + 100 students, cumulative/new-only tabs,
college/course/selected scopes, concurrent admins, request replay and recovery,
unchanged old timestamps/IDs, file-generation rollback, and signed-route security.


With the isolated demo server running, use
`TEST_DEMO_CONFIG=/private/tmp/rts-student-demo/runtime.json npm run test:attendance-publication:e2e`
(with `PLAYWRIGHT_MODULE`/`BASE_URL` overrides when needed). This creates a uniquely
named fake college, exercises genuine automatic downloads over two batches,
checks unchanged earlier timestamps, deliberately drops one committed response,
and verifies byte-identical retry/history downloads without republishing. It also
checks status filters and mobile layout, then leaves two new draft sheets in the
demo for a human to publish. No production connection is permitted by the seeder.
