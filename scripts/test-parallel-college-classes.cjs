/* eslint-disable @typescript-eslint/no-require-imports */
// Local PostgreSQL only. Exact production-style constraints, isolated random schema.
const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
if(!process.env.TEST_DATABASE_URL||!['localhost','127.0.0.1','[::1]'].includes(new URL(process.env.TEST_DATABASE_URL).hostname))throw Error('Set TEST_DATABASE_URL to local PostgreSQL.');
process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
const {setup}=require('./lms-test-harness.cjs');
(async()=>{const h=await setup();try{
 const {pool,root,load,lms}=h;const schema=(await pool.query('SELECT current_schema() AS name')).rows[0].name;
 await pool.query(fs.readFileSync(path.join(root,'schema.sql'),'utf8').replace(/\bpublic\b/g,schema));
 const mocks={...h.mocks,'@/lib/lms':lms,'@/lib/learning-errors':load('lib/learning-errors.ts'),'@/lib/attendance-policy':load('lib/attendance-policy.ts')};
 const classes=load('lib/live-classes.ts',mocks);const attendance=load('lib/attendance.ts',mocks);
 const courses=[];for(const title of ['Parallel A','Parallel B'])courses.push((await pool.query('INSERT INTO courses(title,slug,is_published) VALUES($1,$1,true) RETURNING id',[title])).rows[0].id);
 const students=[];for(let i=0;i<4;i++){
  const college=i%2?'College B':'College A';const course=courses[i<2?0:1];
  const app=(await pool.query("INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_roll_number,contact_number,email_address,course_id,approval_status) VALUES($1,'Father','Mother','Female','2000-01-01','Test',$2,$3,$4,$5,$6,'approved') RETURNING id",['Parallel Student '+i,college,'PARALLEL-'+i,String(9345000000+i),`parallel${i}@example.test`,course])).rows[0].id;
  students.push((await pool.query("INSERT INTO profiles(full_name,email,role,application_id,course_id) VALUES($1,$2,'student',$3,$4) RETURNING id",['Parallel Student '+i,`parallel${i}@example.test`,app,course])).rows[0].id);
 }
 const raw={college_name:'College A',course_id:courses[0],module_id:null,title:'Same title and timing',description:'Parallel college sessions',meet_url:'https://meet.google.com/abc-defg-hij',starts_at:new Date(Date.now()-60000).toISOString(),ends_at:new Date(Date.now()+3600000).toISOString(),is_published:true};
 const [a,b]=await Promise.all([classes.saveClass(raw),classes.saveClass({...raw,college_name:'College B',meet_url:'https://meet.google.com/xyz-abcd-efg'})]);
 assert.notEqual(a.id,b.id);assert.equal(+a.starts_at,+b.starts_at);assert.equal(+a.ends_at,+b.ends_at);
 assert.deepEqual((await classes.listClasses(courses[0],students[0])).map(c=>c.id),[a.id]);assert.deepEqual((await classes.listClasses(courses[0],students[1])).map(c=>c.id),[b.id]);
 await Promise.all([attendance.recordJoin(a.id,students[0],courses[0]),attendance.recordJoin(b.id,students[1],courses[0])]);
 await assert.rejects(attendance.recordJoin(a.id,students[1],courses[0]),e=>e.status===404);
 await Promise.all([attendance.markAttendance(a.id,[students[0]],'present'),attendance.markAttendance(b.id,[students[1]],'absent')]);
 assert.deepEqual((await attendance.adminAttendance(a.id)).students.map(s=>s.student_id),[students[0]]);assert.deepEqual((await attendance.adminAttendance(b.id)).students.map(s=>s.student_id),[students[1]]);
 assert.equal((await attendance.studentAttendance(students[0],courses[0])).find(r=>r.class_id===a.id).status,'present');assert.equal((await attendance.studentAttendance(students[1],courses[0])).find(r=>r.class_id===b.id).status,'absent');
 console.log('PASS concurrent independent colleges already accept exactly the same start/end and retain separate attendance');
 // Links copied from Meet must pass the existing strict database constraint after validation.
 for(const meet_url of ['https://meet.google.com/abc-defg-hij?authuser=1','https://meet.google.com/meet/abc-defg-hij','https://meet.google.com/meet/abc-defg-hij?authuser=2']){
  const row=await classes.saveClass({...raw,meet_url});assert.equal(row.meet_url,'https://meet.google.com/abc-defg-hij');
 }
 const before=Number((await pool.query('SELECT COUNT(*) AS count FROM live_classes')).rows[0].count);
 const batch=await classes.saveClassForColleges({...raw,college_names:['College A',' College B ']});assert.equal(batch.length,2);assert.deepEqual(new Set(batch.map(c=>c.college_name)),new Set(['College A','College B']));assert.equal(new Set(batch.map(c=>c.id)).size,2);
 const all=await classes.saveClassForAllCourses({...raw,college_names:['College A','College B']});assert.equal(all.length,4);for(const college of ['College A','College B'])assert.deepEqual(new Set(all.filter(c=>c.college_name===college).map(c=>c.course_id)),new Set(courses));
 assert.equal(Number((await pool.query('SELECT COUNT(*) AS count FROM live_classes')).rows[0].count),before+6);
 for(const college_names of [null,'College A',[],['College A','College A'],['College A','Unknown College'],['College A',''],Array(51).fill('College A')]){
  const n=Number((await pool.query('SELECT COUNT(*) AS count FROM live_classes')).rows[0].count);await assert.rejects(classes.saveClassForColleges({...raw,college_names}));assert.equal(Number((await pool.query('SELECT COUNT(*) AS count FROM live_classes')).rows[0].count),n,'invalid/unknown college batch makes no partial classes');
 }
 const mod=(await pool.query("INSERT INTO modules(title,is_published) VALUES('Parallel module',true) RETURNING id")).rows[0].id;await pool.query('INSERT INTO course_modules(course_id,module_id) VALUES($1,$2)',[courses[0],mod]);
 const moduleBatch=await classes.saveClassForColleges({...raw,module_id:mod,college_names:['College A','College B']});assert(moduleBatch.every(c=>c.module_id===mod));
 await assert.rejects(classes.saveClassForColleges({...raw,course_id:courses[1],module_id:mod,college_names:['College A','College B']}));
 await assert.rejects(classes.saveClass({...raw,college_names:['College A','College B']},a.id),e=>e.status===400,'editing one class cannot implicitly create/reassign others');
 process.env.SESSION_SECRET='parallel-class-http-test-secret';const auth=load('lib/auth.ts',{'@/lib/db':{db:{}}});const {NextRequest}=require('next/server');
 const route=load('app/api/admin/classes/route.ts',{...mocks,'@/lib/auth':auth,'@/lib/live-classes':classes});const cookie=`${auth.ADMIN_COOKIE}=${auth.createAdminToken()}`;
 const req=body=>new NextRequest('http://localhost/api/admin/classes',{method:'POST',headers:{host:'localhost',origin:'http://localhost','content-type':'application/json',cookie},body:JSON.stringify(body)});
 const response=await route.POST(req({...raw,college_names:['College A','College B']}));assert.equal(response.status,201);assert.equal((await response.json()).classes.length,2);
 const allResponse=await route.POST(req({...raw,scope:'all',college_names:['College A','College B']}));assert.equal(allResponse.status,201);assert.equal((await allResponse.json()).classes.length,4);
 assert.equal((await route.POST(req({...raw,college_names:['College A','Unknown College']}))).status,400);
 console.log('PASS parallel college scheduling: identical times, canonical Meet links, atomic multi-college course/module/all-course saves, invalid-batch rollback, separate student access/attendance and real HTTP batch response');
}finally{await h.cleanup();}})().catch(e=>{console.error(e);process.exitCode=1;});
