/* eslint-disable @typescript-eslint/no-require-imports */
// Seeds synthetic fixtures only. Refuses non-local or non-empty databases.
// Writes generated demo credentials outside the checkout, never to tracked files.
const fs=require('fs');const crypto=require('crypto');
const pg=require('pg');
const path=require('path');
const root=path.resolve(__dirname,'..');
const dir=process.env.TEST_DEMO_DIR||'/private/tmp/rts-student-demo';
fs.mkdirSync(dir,{recursive:true,mode:0o700});
const dbUrl=process.env.TEST_DEMO_DATABASE_URL;
if(!dbUrl||!['localhost','127.0.0.1','[::1]'].includes(new URL(dbUrl).hostname))throw Error('Set TEST_DEMO_DATABASE_URL to an EMPTY LOCAL PostgreSQL demo database.');
const hash=(password)=>{const salt=crypto.randomBytes(16).toString('hex');return `${salt}:${crypto.scryptSync(password.toLowerCase(),salt,64).toString('hex')}`;};
(async()=>{
 const pool=new pg.Pool({connectionString:dbUrl});
 if((await pool.query("SELECT to_regclass('public.internship_applications') AS t")).rows[0].t)throw Error('Demo database already seeded; refusing to overwrite it.');
 await pool.query(fs.readFileSync(root+'/schema.sql','utf8').split('-- ==================== PERMANENT STUDENT IDS (020)')[0]);
 await pool.query(fs.readFileSync(root+'/migrations/003_news_ticker.sql','utf8'));
 const courses=[];for(const [title,slug] of [['DEMO Office Skills','demo-office'],['DEMO Digital Foundations','demo-digital'],['DEMO Future Course (no classes)','demo-future']])courses.push((await pool.query('INSERT INTO courses(title,slug,is_published,duration_hours) VALUES($1,$2,true,90) RETURNING *',[title,slug])).rows[0]);
 const moduleId=(await pool.query("INSERT INTO modules(title,is_published) VALUES('DEMO Learning Module',true) RETURNING id")).rows[0].id;
 await pool.query('INSERT INTO course_modules(course_id,module_id) VALUES($1,$2),($3,$2)',[courses[0].id,moduleId,courses[1].id]);
 let n=0;const students=[];
 async function student(name,college,course,status='approved'){
  ++n;const phone=String(9000000000+n),roll='DEMO-'+String(n).padStart(3,'0');
  const a=(await pool.query(`INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_roll_number,university_registration_number,honours_subject,current_semester,contact_number,email_address,course_id,approval_status,created_at) VALUES($1,'Demo Father','Demo Mother','Female','2003-01-01','Synthetic data — not a real student',$2,$3,$4,'Computer Science','Semester 5',$5,$6,$7,$8,'2026-01-01'::timestamptz + ($9||' minutes')::interval) RETURNING *`,[name,college,roll,'REG-DEMO-'+n,phone,'demo'+n+'@example.com',course.id,status,n])).rows[0];
  if(status==='approved')a.profile=(await pool.query(`INSERT INTO profiles(full_name,email,phone,role,college,roll_number,password_hash,application_id,course_id) VALUES($1,$2,$3,'student',$4,$5,$6,$7,$8) RETURNING *`,[name,a.email_address,phone,college,roll,hash(roll),a.id,course.id])).rows[0];
  students.push(a);return a;
 }
 const legacy=await student('DEMO Asha Legacy','Demo College A',courses[0]);
 await student('DEMO Arun Office','Demo College A',courses[0]);
 await student('DEMO Bela Other College','Demo College B',courses[0]);
 await student('DEMO Charu Digital','Demo College A',courses[1]);
 await student('DEMO Dev Pending','Demo College A',courses[0],'pending');
 await student('DEMO Esha Pending','Demo College B',courses[1],'pending');
 for(const course of courses.slice(0,2))for(let day=1;day<=5;day++)await pool.query(`INSERT INTO live_classes(course_id,title,meet_url,starts_at,ends_at,is_published) VALUES($1,$2,'https://meet.google.com/abc-defg-hij',$3::timestamptz,$3::timestamptz+interval '1 hour',true)`,[course.id,'DEMO Class '+day,`2026-11-${String(day).padStart(2,'0')}T10:00:00+05:30`]);
 await pool.query("INSERT INTO attendance_ref_counters(year,code,last_no) VALUES(2026,'003',20)");
 await pool.query(`INSERT INTO attendance_reports(student_id,course_id,ref_no,start_date,end_date,details,ref_final,is_published,published_at) VALUES($1,$2,'2026/003/7','2026-11-01','2026-11-05',$3,true,true,now())`,[legacy.profile.id,courses[0].id,JSON.stringify({student_name:legacy.student_name,gender:'Female',registration_number:legacy.university_registration_number,roll_number:legacy.university_roll_number,college:legacy.college_name,university:'Demo University',hours:90,course_title:courses[0].title,rows:Array.from({length:5},(_,i)=>({date:`2026-11-0${i+1}`,day:i+1,status:'Present'})),recorded:{present:5,total:5,percent:100},sheet:{present:5,total:5,percent:100},unmarked_days:0,topped_up_days:0})]);
 await pool.query(fs.readFileSync(root+'/migrations/020_permanent_student_ids.sql','utf8'));
 await pool.query("INSERT INTO news_ticker(message,is_active) VALUES('TEST INSTANCE — Synthetic data only. Do not enter real personal information.',true)");
 const config={root,port:3117,databaseUrl:dbUrl,adminPassword:'Demo-'+crypto.randomBytes(6).toString('hex')+'!',sessionSecret:crypto.randomBytes(32).toString('hex'),courses: courses.map(c=>({id:c.id,title:c.title})),students:students.map(s=>({id:s.id,name:s.student_name,phone:s.contact_number,roll:s.university_roll_number,college:s.college_name,status:s.approval_status,profile_id:s.profile?.id}))};
 fs.writeFileSync(dir+'/runtime.json',JSON.stringify(config,null,2),{mode:0o600});
 await pool.end();console.log('Seeded isolated demo: 3 courses, 2 colleges, 6 synthetic applications, 10 class records and 1 legacy sheet.');
})().catch(e=>{console.error(e);process.exitCode=1});
