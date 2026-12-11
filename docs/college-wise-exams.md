# College-wise scheduled student examinations

## Admin workflow

1. In **Examinations → Exams**, filter by **College**, optionally **Module** and **Course**. A module can be selected without first choosing a course.
2. **Create exam**: choose a required **College for this exam**, module, one or more courses offering that module, bank questions, title, duration, pass mark and optional IST opening/closing times.
3. Save the draft. The list switches to the saved college/module so the exam is not hidden by the old selection. Publish when ready.
4. Use **Schedule copy for college** to create an independent exam for another college with the same bank-question selection. Explicitly choose its college; each copy has independent attempts/results. Concurrent schedules for different colleges are allowed.
5. College, course and module filters also narrow the result exam selector. Bulk course/module result publication includes the selected college; **All colleges** remains an explicit admin-wide view/action.

A published exam's audience and rules remain immutable, even after unpublishing. Use a new copy for another audience; never reassign existing attempts. Question banks and unlimited, unscheduled practice sets remain shared as before; this feature scopes scheduled examinations, not practice sets.

## Student authorization

Both `studentExams` and `attemptExam` independently resolve the student's **current approved application** via `profiles.application_id`. The current profile course must match the exam's courses, the application college (trimmed) must exactly match `exams.college_name`, and normal course/module/exam publication gates apply.

The audience check wraps the historical released-result exception too. There is no NULL/all-colleges fallback, no use of the cached `profiles.college` string and no trust in a college sent by the browser. Direct read/start/save/submit requests for a different college return 404 even if the student knows the exam ID. Application revocation or a missing application remains denied by the normal signed-session guard. A current college/course reassignment removes access to the old audience, including historical result pages. Admin attempt/answer-review records are retained.

Admin participation counts include only current, approved students in the selected college/courses who have not started, plus actual historical participants (even if subsequently transferred), preserving audit history without marking unrelated colleges absent.

## Migration and rollout — required before deploying application code

Apply `migrations/024_college_wise_exams.sql` once through the normal approved migration process. It is additive and rerunnable: nullable, trimmed 1–200-character `exams.college_name` plus `(college_name,module_id)` index. `schema.sql` includes the same migration for fresh installations. This PR does **not** run a production migration.

**Important behavior change:** existing exams have NULL college. No college can safely be inferred from their course or past participants. They remain in admin history, marked **Unassigned legacy exam · hidden from students**, and cannot be (re)published until scoped. Unpublished, never-published drafts can be edited to choose a college. Previously published exams remain locked; **Schedule copy for college** creates a properly scoped replacement without changing old answers, marks or publication timestamps. Existing unassigned exams/results (including active attempts) become inaccessible from the student portal after rollout. Coordinate deployment outside active exams and schedule any required replacements before students are expected to use them. Do not guess/backfill all historical exams to one college.

Migration rollback alone does not restore behavior while this code is deployed. Revert the application first if necessary; leaving the nullable column/index in place is safe for the previous application. No exam/attempt rows are deleted by migration.

## Verification

- `npm run build -- --webpack`
- `npx tsc --noEmit`
- Targeted ESLint and `git diff --check`
- `npm run test:exams`, `npm run test:exam-results`, `node scripts/test-shared-banks.cjs`
- `npm run test:exams:colleges-e2e` after building, with `TEST_DATABASE_URL` set to local PostgreSQL and (if necessary) `PLAYWRIGHT_MODULE` pointing at Playwright. It refuses non-loopback database hosts, creates a random disposable schema, starts/stops its own production-build server, and never uses production records.

The E2E covers migration from the pre-024 shape with existing history; malformed/missing/unknown college; immutable published audience; real admin/student logins; current application rather than stale profile/forged request college; same-course cross-college and same-college cross-course isolation; all direct attempt methods; real student start/autosave/submit/reload; grade privacy/release; result/roster college scope; released-history audience checks; real admin forms and filters at 390px/1280px.
