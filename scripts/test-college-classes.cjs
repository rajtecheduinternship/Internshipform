/* eslint-disable @typescript-eslint/no-require-imports */
// Local, isolated real-PostgreSQL tests. Never load production credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
if (!process.env.TEST_DATABASE_URL || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.TEST_DATABASE_URL).hostname)) throw new Error('Set TEST_DATABASE_URL to a local PostgreSQL database.');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { setup, load } = require('./lms-test-harness.cjs');
(async () => {
  const h = await setup();
  try {
    const { pool, root, lms } = h;
    const schema = (await pool.query('SELECT current_schema() AS name')).rows[0].name;
    for (const file of ['007_application_approval.sql', '012_live_classes.sql', '015_class_attendance.sql', '016_syllabus_and_attendance_reports.sql']) await pool.query(fs.readFileSync(path.join(root, 'migrations', file), 'utf8').replaceAll('SET search_path = public', `SET search_path = ${schema}`));
    const course = (await pool.query("INSERT INTO courses(title,slug,is_published) VALUES('Course','college-test',true) RETURNING id")).rows[0].id;
    const course2 = (await pool.query("INSERT INTO courses(title,slug,is_published) VALUES('Other course','other-college-test',true) RETURNING id")).rows[0].id;
    const raw = { course_id: course, college_name: 'College A', title: 'College class', description: '', meet_url: 'https://meet.google.com/abc-defg-hij', starts_at: new Date(Date.now()-60000).toISOString(), ends_at: new Date(Date.now()+3600000).toISOString(), is_published: true };
    const legacy = (await pool.query(`INSERT INTO live_classes(course_id,title,meet_url,starts_at,ends_at,is_published) VALUES($1,'Legacy',$2,$3,$4,true) RETURNING id`, [course,raw.meet_url,raw.starts_at,raw.ends_at])).rows[0].id;
    const migration = fs.readFileSync(path.join(root, 'migrations/023_college_wise_classes.sql'), 'utf8');
    await pool.query(migration); await pool.query(migration);
    assert.equal((await pool.query('SELECT college_name FROM live_classes WHERE id=$1',[legacy])).rows[0].college_name,null,'migration preserves legacy audience');
    const mocks = { ...h.mocks, '@/lib/lms': lms, '@/lib/learning-errors': load('lib/learning-errors.ts'), '@/lib/attendance-policy': load('lib/attendance-policy.ts') };
    const classes = load('lib/live-classes.ts',mocks); const attendance = load('lib/attendance.ts',mocks); const report = load('lib/attendance-report.ts',mocks);
    let n = 0;
    async function student(college, c = course, status = 'approved') {
      n++;
      const app = (await pool.query(`INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_roll_number,contact_number,email_address,approval_status,student_registration_id)
        VALUES($1,'Father','Mother','Female','2000-01-01','Test',$2,$3,$4,$5,$6,$7) RETURNING id`, ['Student '+n,college,'ROLL-'+n,String(9000000000+n),`s${n}@college.test`,status,'2026/003/'+n])).rows[0].id;
      const id = (await pool.query("INSERT INTO profiles(full_name,email,role,application_id,course_id,college) VALUES($1,$2,'student',$3,$4,'Stale profile college') RETURNING id",['Student '+n,`s${n}@college.test`,app,c])).rows[0].id;
      return { id, app };
    }
    const a = await student('  College A  '); const b = await student('College B');
    const otherCourse = await student('College A',course2); const pending = await student('College A',course,'pending');
    assert.deepEqual(await classes.classColleges(),['College A','College B']);
    for (const college_name of [undefined, null, '', '  ', 5, 'x'.repeat(201)]) await assert.rejects(classes.saveClass({...raw,college_name}));
    await assert.rejects(classes.saveClass({...raw,college_name:'Unknown College'}));
    await assert.rejects(classes.saveClassForAllCourses({...raw,college_name:''}));
    await classes.saveClass({...raw,college_name:null,title:'Legacy maintenance'},legacy);
    assert.equal((await pool.query('SELECT college_name FROM live_classes WHERE id=$1',[legacy])).rows[0].college_name,null);
    const ca = await classes.saveClass({...raw,college_name:' College A '});
    const cb = await classes.saveClass({...raw,college_name:'College B',starts_at:'2026-01-02T10:00:00+05:30',ends_at:'2026-01-02T11:00:00+05:30'});
    assert.equal(ca.college_name,'College A');
    const ids = async (s,c=course) => (await classes.listClasses(c,s.id)).map((x)=>x.id).sort();
    assert.deepEqual(await ids(a),[ca.id,legacy].sort()); assert.deepEqual(await ids(b),[cb.id,legacy].sort());
    assert.deepEqual(await ids(otherCourse),[]); assert.deepEqual(await ids(pending),[]);
    assert.deepEqual(await classes.listClasses(course),[],'student identity required');
    await pool.query('UPDATE internship_applications SET college_name=$1 WHERE id=$2',['College B',a.app]);
    assert.deepEqual(await ids(a),[cb.id,legacy].sort(),'live application college overrides stale profile');
    await pool.query('UPDATE internship_applications SET college_name=$1 WHERE id=$2',['College A',a.app]);
    await assert.rejects(attendance.recordJoin(ca.id,b.id,course),(e)=>e.status===404);
    await assert.rejects(attendance.requestAttendance(ca.id,b.id,course,'External link'),(e)=>e.status===404);
    assert(!(await attendance.studentAttendance(b.id,course)).some((x)=>x.class_id===ca.id));
    assert.deepEqual((await attendance.adminAttendance(ca.id)).students.map((s)=>s.student_id),[a.id]);
    await assert.rejects(attendance.markAttendance(ca.id,[a.id,b.id],'present'),(e)=>e.status===403);
    assert.equal((await pool.query('SELECT 1 FROM class_attendance WHERE class_id=$1',[ca.id])).rowCount,0,'cross-college batch rolls back');
    await attendance.recordJoin(ca.id,a.id,course); await attendance.markAttendance(ca.id,[a.id],'present');
    await assert.rejects(classes.saveClass({...raw,college_name:'College B'},ca.id),(e)=>e.status===409,'audience immutable after attendance');
    await classes.saveClass({...raw,title:'Corrected title'},ca.id);
    await pool.query('UPDATE internship_applications SET college_name=$1 WHERE id=$2',['College B',a.app]);
    const historical = (await attendance.studentAttendance(a.id,course)).find((x)=>x.class_id===ca.id);
    assert.equal(historical.status,'present'); assert.equal(historical.can_request,false);
    assert.equal((await attendance.adminAttendance(ca.id)).students.find((s)=>s.student_id===a.id).currently_enrolled,false);
    await assert.rejects(attendance.recordJoin(ca.id,a.id,course));
    await pool.query('UPDATE internship_applications SET college_name=$1 WHERE id=$2',['College A',a.app]);
    const all = await classes.saveClassForAllCourses({...raw,title:'All courses scoped'});
    assert.equal(all.length,2); assert(all.every((x)=>x.college_name==='College A'));
    assert(!(await ids(b)).some((id)=>all.some((x)=>x.id===id)),'all-course classes never leak to another college');
    assert((await ids(otherCourse,course2)).includes(all.find((x)=>x.course_id===course2).id));
    const movable = await classes.saveClass({...raw,title:'Move before attendance'});
    await classes.saveClass({...raw,college_name:'College B',title:'Move before attendance'},movable.id);
    assert(!(await ids(a)).includes(movable.id)); assert((await ids(b)).includes(movable.id));
    // Reports must not count another college's dates as a student's attendance days.
    assert.equal((await report.classDateRange(course,'College A')).first,new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}));
    await report.generateReports(course,'2026-01-01','2027-01-01');
    const sheets = (await pool.query('SELECT student_id,details FROM attendance_reports')).rows;
    assert(!sheets.find((x)=>x.student_id===a.id).details.rows.some((x)=>x.date==='2026-01-02'));
    assert(sheets.find((x)=>x.student_id===b.id).details.rows.some((x)=>x.date==='2026-01-02'));
    await attendance.recordJoin(legacy,b.id,course);
    await classes.saveClass({...raw,college_name:'',title:'Cancelled legacy',is_cancelled:true},legacy);
    assert.equal((await pool.query('SELECT college_name FROM live_classes WHERE id=$1',[legacy])).rows[0].college_name,null,'legacy maintenance after attendance retains audience');
    const noClasses = await student('College C');
    await assert.rejects(report.generateReports(course,'2026-01-01','2027-01-01',undefined,'new','College C'),(e)=>e.status===409,'no phantom sheet for colleges without class dates');
    assert.equal((await pool.query('SELECT 1 FROM attendance_reports WHERE student_id=$1',[noClasses.id])).rowCount,0);
    // Exercise real route handlers: role guard, CSRF, mandatory college, and ignored forged student college.
    process.env.SESSION_SECRET='college-class-test-secret';
    const auth = load('lib/auth.ts',{'@/lib/db':{db:{}}}); const { NextRequest } = require('next/server');
    const route = load('app/api/admin/classes/route.ts',{...mocks,'@/lib/auth':auth,'@/lib/live-classes':classes});
    const req = (body,cookie,origin='http://localhost') => new NextRequest('http://localhost/api/admin/classes',{method:'POST',headers:{host:'localhost',origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
    const cookie = `${auth.ADMIN_COOKIE}=${auth.createAdminToken()}`;
    assert.equal((await route.POST(req(raw))).status,401);
    assert.equal((await route.POST(req(raw,cookie,'https://evil.test'))).status,403);
    assert.equal((await route.POST(req({...raw,college_name:null},cookie))).status,400);
    assert.equal((await route.POST(req({...raw,scope:'all'},cookie))).status,201);
    const portal = load('app/api/portal/classes/route.ts',{...mocks,'@/lib/auth':{getSessionProfile:async()=>({id:b.id,course_id:course})},'@/lib/live-classes':classes});
    const response = await portal.GET(new NextRequest('http://localhost/api/portal/classes?college_name=College%20A'));
    assert((await response.json()).classes.every((x)=>x.college_name===null||x.college_name==='College B'));
    console.log('PASS college classes: required selection, migration rerun/legacy retention, live student audience, course/module publication, scoped all-course schedule, cross-college join/request/roster/atomic-mark rejection, history, identity freeze, attendance sheet dates, HTTP auth/CSRF and forged-filter privacy');
  } finally { await h.cleanup(); }
})().catch((e)=>{console.error(e);process.exitCode=1;});
