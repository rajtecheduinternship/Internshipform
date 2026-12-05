/* eslint-disable @typescript-eslint/no-require-imports */
// Real PostgreSQL + XLSX + signed-route tests. No application .env or production records.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {randomBytes,randomUUID}=require('node:crypto'),pg=require('pg'),ts=require('typescript'),JSZip=require('jszip');
const {NextRequest}=require('next/server');
if(!process.env.TEST_DATABASE_URL)throw Error('Set TEST_DATABASE_URL to an isolated test database.');
const root=path.resolve(__dirname,'..'),schema='rts_publication_test_'+randomBytes(6).toString('hex');
const owner=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL});
const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,options:'-c search_path='+schema,max:8});
function load(file,mocks={}){const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;const m={exports:{}};new Function('require','module','exports',code)(n=>n in mocks?mocks[n]:require(n),m,m.exports);return m.exports;}
const sql=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\bpublic\b/g,schema);
let next=0;
async function seed(count,college,courseIds){
 const start=next+1;next+=count;
 const profiles=(await pool.query(`WITH a AS (INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_roll_number,contact_number,email_address,course_id,approval_status,university_registration_number,honours_subject,current_semester)
 SELECT 'Student '||n,'Father '||n,'Mother '||n,'Female','2002-01-01','An address & details <safe>',$3,'ROLL-'||n,'0'||lpad(n::text,9,'0'),'student'||n||'@example.com',($4::uuid[])[1+(n % array_length($4::uuid[],1))],'approved','REG-'||n,'Computer Science','5th Semester' FROM generate_series($1::int,$2::int)n RETURNING *)
 INSERT INTO profiles(full_name,email,phone,role,college,roll_number,application_id,course_id)
 SELECT student_name,email_address,contact_number,'student',college_name,university_roll_number,id,course_id FROM a RETURNING id,course_id`,[start,next,college,courseIds])).rows;
 for(const p of profiles)await pool.query(`INSERT INTO attendance_reports(student_id,course_id,ref_no,start_date,end_date,details)
 SELECT $1,$2,a.student_registration_id,'2026-11-01','2026-11-05',$3 FROM internship_applications a JOIN profiles p ON p.application_id=a.id WHERE p.id=$1`,[p.id,p.course_id,JSON.stringify({sheet:{total:5,present:5,percent:100},recorded:{total:5,present:4,percent:80},unmarked_days:1,topped_up_days:0})]);
 return (await pool.query('SELECT r.id,r.student_id,r.ref_no,r.course_id FROM attendance_reports r WHERE student_id=ANY($1::uuid[])',[profiles.map(p=>p.id)])).rows;
}
async function rowCounts(workbook){const zip=await JSZip.loadAsync(workbook);const sheets=await Promise.all([1,2].map(i=>zip.file(`xl/worksheets/sheet${i}.xml`).async('string')));return sheets.map(s=>(s.match(/<row r="/g)||[]).length-4);}
(async()=>{
 await owner.query(`CREATE SCHEMA ${schema}`);
 try{
  await pool.query(sql('schema.sql'));await pool.query(sql('migrations/021_attendance_publication_exports.sql'));
  const c1=(await pool.query("INSERT INTO courses(title,slug,is_published) VALUES('Office','office',true) RETURNING id")).rows[0].id;
  const c2=(await pool.query("INSERT INTO courses(title,slug,is_published) VALUES('Digital','digital',true) RETURNING id")).rows[0].id;
  const errors=load('lib/learning-errors.ts'),mocks={'@/lib/db':{getPgPool:()=>pool},'@/lib/lms':{isUuid:x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)},'@/lib/learning-errors':errors};
  const reports=load('lib/attendance-report.ts',mocks),workbook=load('lib/attendance-workbook.ts');
  const serviceMocks={...mocks,'@/lib/attendance-report':reports,'@/lib/attendance-workbook':workbook};
  const service=load('lib/attendance-publication.ts',serviceMocks);
  const first=await seed(100,'College A',[c1,c2]),other=await seed(10,'College B',[c1]);
  // Submitted strings must remain literal, even if they resemble Excel formulas.
  await pool.query('UPDATE profiles SET full_name=$2 WHERE id=$1',[first[0].student_id,'=HYPERLINK("https://example.com","Not a formula")']);
  const key=randomUUID(),one=await service.publishAttendanceExport(null,'College A',undefined,key);
  assert.equal(one.new_count,100);assert.equal(one.overall_count,100);assert.deepEqual(await rowCounts(one.workbook),[100,100]);
  const oneTimes=(await pool.query('SELECT id,published_at,ref_no FROM attendance_reports WHERE id=ANY($1::uuid[]) ORDER BY id',[first.map(r=>r.id)])).rows;
  assert.ok(oneTimes.every(r=>r.published_at));
  const replay=await service.publishAttendanceExport(null,'College A',undefined,key);assert.ok(replay.workbook.equals(one.workbook),'same receipt returns byte-identical workbook');
  await assert.rejects(service.publishAttendanceExport(null,'College B',undefined,key),/different selection/);
  await seed(100,'College A',[c1,c2]);const two=await service.publishAttendanceExport(null,'College A',null,randomUUID());
  assert.equal(two.new_count,100);assert.equal(two.overall_count,200);assert.deepEqual(await rowCounts(two.workbook),[200,100]);
  assert.deepEqual((await pool.query('SELECT id,published_at,ref_no FROM attendance_reports WHERE id=ANY($1::uuid[]) ORDER BY id',[first.map(r=>r.id)])).rows,oneTimes,'old 100 retain IDs and publication dates');
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM attendance_reports WHERE id=ANY($1::uuid[]) AND is_published',[other.map(r=>r.id)])).rows[0].n,0,'another college is untouched');
  await assert.rejects(service.publishAttendanceExport(null,'College A',null,randomUUID()),/No new draft/);
  assert.ok((await service.publicationExport(key)).workbook.equals(one.workbook),'old batch stays an immutable snapshot after later batches');
  const all=await service.overallAttendanceExport(null,'College A');assert.deepEqual(await rowCounts(all.workbook),[200,0]);
  const empty=await service.overallAttendanceExport(null,'College B');assert.deepEqual(await rowCounts(empty.workbook),[0,0]);
  await seed(30,'College A',[c1]);
  const concurrent=await Promise.allSettled([service.publishAttendanceExport(null,'College A',null,randomUUID()),service.publishAttendanceExport(null,'College A',null,randomUUID())]);
  assert.equal(concurrent.filter(r=>r.status==='fulfilled').length,1,'two admins cannot republish the same drafts');
  assert.equal(concurrent.find(r=>r.status==='fulfilled').value.new_count,30);
  await seed(5,'College A',[c1]);const sameKey=randomUUID();
  const same=await Promise.all([service.publishAttendanceExport(null,'College A',null,sameKey),service.publishAttendanceExport(null,'College A',null,sameKey)]);
  assert.ok(same[0].workbook.equals(same[1].workbook));assert.equal(same[0].new_count,5);
  const selection=await seed(4,'College A',[c1,c2]);const chosen=selection.find(r=>r.course_id===c1);
  const chosenBatch=await service.publishAttendanceExport(c1,'College A',[chosen.id,other[0].id],randomUUID());assert.equal(chosenBatch.new_count,1);
  assert.equal((await pool.query('SELECT is_published FROM attendance_reports WHERE id=$1',[other[0].id])).rows[0].is_published,false);
  const failureKey=randomUUID(),failing=load('lib/attendance-publication.ts',{...serviceMocks,'@/lib/attendance-workbook':{buildAttendanceWorkbook:async()=>{throw Error('Simulated workbook failure');}}});
  await assert.rejects(failing.publishAttendanceExport(null,'College A',null,failureKey),/Simulated workbook failure/);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM attendance_publication_exports WHERE id=$1',[failureKey])).rows[0].n,0);
  assert.equal((await reports.listReports(null,'College A')).filter(r=>!r.is_published).length,3,'export failure rolls back publication');
  await assert.rejects(service.publishAttendanceExport(null,'College A',[],randomUUID()),/Select between/);
  await assert.rejects(service.publishAttendanceExport(null,'',null,randomUUID()),/college/);
  const history=await service.publicationHistory(null,'College A');assert.equal(history.length,4);assert.ok(history.every(h=>!('workbook'in h)));
  assert.equal((await service.publicationHistory(null,'College B')).length,0);
  process.env.SESSION_SECRET='synthetic-publication-route-test-secret';
  const auth=load('lib/auth.ts',{'@/lib/db':{}}),route=load('app/api/admin/attendance-reports/export/route.ts',{'@/lib/auth':auth,'@/lib/learning-errors':errors,'@/lib/attendance-publication':service});
  const request=(method,query='',data,admin=true,origin='http://localhost')=>new NextRequest('http://localhost/api/admin/attendance-reports/export'+query,{method,headers:{host:'localhost',origin,...(admin?{cookie:'rts_admin='+auth.createAdminToken()}:{}),...(data?{'content-type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});
  assert.equal((await route.GET(request('GET','?college=College%20A',null,false))).status,401);
  assert.equal((await route.POST(request('POST','',{college:'College A',request_id:randomUUID()},true,'https://evil.example'))).status,403);
  const response=await route.POST(request('POST','',{college:'College A',request_id:key}));assert.equal(response.status,200);assert.match(response.headers.get('content-disposition'),/\.xlsx/);assert.equal(response.headers.get('x-newly-published'),'100');assert.ok(Buffer.from(await response.arrayBuffer()).equals(one.workbook));
  assert.equal((await route.GET(request('GET','?batch_id='+key,null,false))).status,401);
  assert.equal((await route.POST(request('POST','',{college:'College A',request_id:randomUUID(),unexpected:true}))).status,400);
  const out=process.env.PUBLICATION_TEST_OUTPUT||'/private/tmp/rts-publication-tests';fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'first-100.xlsx'),one.workbook);fs.writeFileSync(path.join(out,'next-100.xlsx'),two.workbook);fs.writeFileSync(path.join(out,'overall.xlsx'),all.workbook);fs.writeFileSync(path.join(out,'empty.xlsx'),empty.workbook);
  console.log('PASS first 100 + next 100; cumulative/new tabs; old timestamps/IDs; college/course/selected scopes; concurrent admins and retries; immutable downloads/history; atomic export failure rollback; signed-route authorization/CSRF; formula-like strings and empty export.');
  console.log('Saved XLSX fixtures:',out);
 }finally{await pool.end();await owner.query(`DROP SCHEMA ${schema} CASCADE`);await owner.end();}
})().catch(e=>{console.error(e);process.exitCode=1;});
