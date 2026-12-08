# College-wise online classes

## Admin flow

Learning → Online classes:

- **College filter** applies to both **Calendar** and **Class list**, together with
  course and publication/cancellation filters. Calendar badges count only the
  filtered classes. Same-title sessions for different colleges are never grouped.
- **Schedule class** requires a college. The active college filter preselects it.
  Use **Additional colleges (optional)** to select more colleges for the same
  schedule and Meet link (up to 50 colleges per batch). Each receives an independent
  occurrence and attendance roster. The batch is atomic: an invalid college or
  course/module selection creates no classes.
  Options are the trimmed college names already entered on applications, plus
  colleges on existing schedules (including historical ones). New colleges must
  first be entered on a student application; advance scheduling is supported even
  before admission approval.
- Select one course, a module within one course, or **All courses in selected colleges**.
  The last option creates one occurrence per selected college and course. It
  never broadcasts to unselected colleges.
- Different colleges may have classes with **identical or overlapping times**.
  There is no global time-slot booking restriction. Separate scheduling actions
  can use different Meet links; a multi-college action shares its entered link.
- After saving, the view switches to the saved college (all colleges for a batch),
  the matching course scope, all statuses, and the saved class date/month, so an
  older filter or calendar date cannot hide a successfully saved class.
- Standard Google Meet links, account-query variants (`?authuser=...`) and
  `/meet/` aliases are saved as the canonical meeting-code URL, matching the
  existing production URL constraint.
- Class cards, grouped cards, the editor, and the attendance roster identify the
  college. Editing/reopening preserves the selection. Failed saves preserve edits.
- College, course, module and start time cannot change after attendance activity.
  Create another occurrence instead. Descriptions, links, publication, end times
  and cancellation can still change without discarding historical evidence.

## Student and attendance boundaries

- The server resolves the student's college from the **current linked application**
  and the course from current enrollment, not request parameters or a cached
  profile college. Matching uses exact college names after trimming outer spaces,
  consistent with existing college-based attendance exports.
- Approval, course/module publication and existing module-assignment rules still
  apply. Students see only matching published college/course occurrences.
- Join links, external attendance requests, admin rosters and new manual/bulk
  decisions enforce the same college boundary. A cross-college student ID rejects
  a selected batch atomically. Historical participant records remain available to
  the admin, clearly flagged as historical, for corrections.
- A college correction takes effect immediately in class access. A student's own
  past attendance is retained, but a historical record does not grant a new join
  or attendance-request permission to the previous college's class.
- Generated attendance sheets include only that student's college-specific dates
  plus legacy shared dates. Another college's sessions never inflate the sheet's
  denominator. Published sheets are not silently regenerated. Students without
  relevant dates are skipped explicitly, not given an empty/fabricated sheet.
- Public news remains a generic sign-in notice; it exposes no college, student,
  class title or meeting URL.

## Existing schedules and rollout

Apply **`migrations/023_college_wise_classes.sql` before deploying this code**.
It adds a nullable college column and an index, is rerunnable, and does not change
student records or attendance. Fresh installation SQL also includes the change.
No new dependency is required. No production migration is performed by tests.
The simultaneous/multi-college scheduling follow-up requires **no additional
migration** beyond 023; it uses the existing college column and constraints.

Old rows have no reliable college mapping. They retain their original audience
and display **Legacy · all colleges**, with a dedicated filter. We do not guess
or duplicate past schedules/attendance. They can still be cancelled, hidden or
edited without changing their audience. Before attendance exists, an admin can
assign a college. After attendance exists, schedule a new college-specific
occurrence instead. **Every newly created class requires a college**, including
all-course scheduling; legacy NULL cannot be used to create a new broadcast.

## Verification

- `TEST_DATABASE_URL=<local PostgreSQL URL> npm run test:classes:parallel`
  verifies concurrent independent saves with identical timestamps, canonical Meet
  links against production-style constraints, atomic multi-college course/module/
  all-course creation, invalid-batch rollback, separate access/attendance, and the
  HTTP batch response. Uses only a temporary local schema.

- `TEST_DATABASE_URL=<local PostgreSQL URL> npm run test:classes:colleges`
  requires a loopback host and uses a temporary random schema. Covers migration
  reruns/legacy retention, mandatory/unknown colleges, stale profile vs current
  application, same-course cross-college access, all-course restrictions, class
  edits, join/request/roster/atomic marking, history and audience freeze, sheet
  dates, route auth/CSRF, and forged student college query parameters.
- `BASE_URL=http://127.0.0.1:3015 npm run test:classes:colleges-ui`
  uses synthetic intercepted HTTP fixtures at 390px and 1280px. Covers required
  selection, filter inheritance, all-course payloads, calendar counts, separate
  college grouping, combined filters, edit/retry persistence, legacy labels, same-time second-college creation,
  multi-college selection, saved-date/filter focus and viewport overflow. Set `PLAYWRIGHT_MODULE` to a local Playwright module path
  when it isn't installed in the project's runtime. `SCREENSHOT_DIR` is optional.
- `TEST_DATABASE_URL=<local PostgreSQL URL> npm run test:classes:colleges-e2e`
  runs the fresh production build against a temporary local schema with real
  signed student/admin logins and real HTTP APIs. Only the external Google Meet
  destination is stubbed. It verifies the student Join popup, admin approval,
  cross-college list/join/request/roster/bulk denial, college correction/history,
  real admin all-course scheduling/save/reload, multi-college same-time
  creation with a copied Meet URL, future-month focus, and concurrent real HTTP
  saves at identical timestamps.
- Existing `test:lms`, `test:student-registration`, `test:student-edit` and
  `test:learning-e2e` fixtures include the new schema/college field.
