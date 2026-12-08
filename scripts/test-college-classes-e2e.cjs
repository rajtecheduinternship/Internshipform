/* eslint-disable @typescript-eslint/no-require-imports */
// Run against a fresh production build. All application HTTP requests are real.
const assert=require('node:assert/strict'); const fs=require('node:fs'); const path=require('node:path'); const {spawn}=require('node:child_process');
if(!process.env.TEST_DATABASE_URL||!['localhost','127.0.0.1','[::1]'].includes(new URL(process.env.TEST_DATABASE_URL).hostname))throw Error('Set TEST_DATABASE_URL to local PostgreSQL.');
process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
const {setup}=require('./lms-test-harness.cjs'); const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const port=Number(process.env.E2E_PORT||3016); const base=`http://localhost:${port}`; const secret='isolated-college-class-test-secret'; const password='college-test-admin-password';
const delay=(ms)=>new Promise((r)=>setTimeout(r,ms));
(async()=>{
  const h=await setup();let server;let browser;let logs='';
  try{
    const {pool,root,load}=h;const schema=(await pool.query('SELECT current_schema() AS name')).rows[0].name;
    await pool.query(fs.readFileSync(path.join(root,'schema.sql'),'utf8').replace(/\bpublic\b/g,schema));
    process.env.SESSION_SECRET=secret;
    const auth=load('lib/auth.ts',{'@/lib/db':{db:{}}});
    const courses=[];for(const slug of ['college-a','college-b'])courses.push((await pool.query('INSERT INTO courses(title,slug,is_published) VALUES($1,$1,true) RETURNING id',[slug])).rows[0].id);
    const students=[];
    for(let i=0;i<3;i++){
      const college=i===1?'Other College':'Test College';const course=courses[i===2?1:0];const phone=String(9123000000+i);const roll='COLLEGE-ROLL-'+i;const email=`college-e2e-${i}@example.test`;
      const app=(await pool.query("INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_roll_number,contact_number,email_address,course_id,approval_status) VALUES($1,'Father','Mother','Female','2000-01-01','Test',$2,$3,$4,$5,$6,'approved') RETURNING id",['Synthetic Student '+i,college,roll,phone,email,course])).rows[0].id;
      const id=(await pool.query("INSERT INTO profiles(full_name,email,phone,role,application_id,course_id,password_hash,roll_number,college) VALUES($1,$2,$3,'student',$4,$5,$6,$7,'Stale college') RETURNING id",['Synthetic Student '+i,email,phone,app,course,await auth.hashPassword(roll),roll])).rows[0].id;
      students.push({id,app,phone,password:roll});
    }
    const dbUrl=new URL(process.env.TEST_DATABASE_URL);dbUrl.searchParams.set('options','-c search_path='+schema);
    const env={...process.env,DATABASE_URL:dbUrl.toString(),USE_LOCAL_DB:'true',SESSION_SECRET:secret,ADMIN_PASSWORD:password,NODE_ENV:'production'};
    for(const key of Object.keys(env))if(/^(git_token|GH_TOKEN|GITHUB_TOKEN|SUPABASE_DATABASE_URL)$/i.test(key))delete env[key];
    const build=process.env.BUILD_DIR||root;
    assert(fs.existsSync(path.join(build,'.next','BUILD_ID')),'Build the app first with npm run build -- --webpack.');
    server=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'start','--port',String(port),'--hostname','127.0.0.1'],{cwd:build,env,stdio:['ignore','pipe','pipe']});
    for(const stream of [server.stdout,server.stderr])stream.on('data',(v)=>{logs=(logs+v.toString()).slice(-10000);});
    let ready=false;for(let i=0;i<80;i++){try{if((await fetch(base+'/api/admin/verify')).ok){ready=true;break;}}catch{}await delay(250);}assert(ready,'Test server failed to start');
    browser=await chromium.launch({headless:true});const admin=await browser.newContext({viewport:{width:1280,height:1000}});const a=await browser.newContext({viewport:{width:390,height:900}});const b=await browser.newContext();const otherCourse=await browser.newContext();
    for(const ctx of [admin,a,b,otherCourse])await ctx.addInitScript(()=>localStorage.setItem('rts_lang','en'));
    async function json(ctx,url,method='GET',data,status=200){const r=await ctx.request.fetch(base+url,{method,headers:{origin:base},...(data===undefined?{}:{data})});assert.equal(r.status(),status,`${method} ${url}: ${await r.text()}`);return r.json();}
    await json(admin,'/api/admin/verify','POST',{password});
    for(const [ctx,record]of [[a,students[0]],[b,students[1]],[otherCourse,students[2]]])await json(ctx,'/api/portal/login','POST',{phone:record.phone,password:record.password});
    const raw={college_name:'Test College',course_id:courses[0],module_id:null,title:'Real college class',description:'Synthetic test session',meet_url:'https://meet.google.com/abc-defg-hij',starts_at:new Date(Date.now()-60000).toISOString(),ends_at:new Date(Date.now()+3600000).toISOString(),is_published:true};
    await json(admin,'/api/admin/classes','POST',{...raw,college_name:''},400);
    const live=(await json(admin,'/api/admin/classes','POST',raw,201)).class;
    assert.deepEqual((await json(a,'/api/portal/classes')).classes.map((c)=>c.id),[live.id]);
    assert.equal((await json(b,'/api/portal/classes?college_name=Test%20College')).classes.length,0);
    assert.equal((await json(otherCourse,'/api/portal/classes')).classes.length,0);
    await json(b,`/api/portal/classes/${live.id}/join`,'POST',{},404);
    await json(b,`/api/portal/classes/${live.id}/attendance-request`,'POST',{note:'External join'},404);
    assert.equal((await json(b,'/api/portal/attendance')).attendance.length,0);
    const roster=(await json(admin,`/api/admin/classes/${live.id}/attendance`)).students;
    assert.deepEqual(roster.map((r)=>r.student_id),[students[0].id]);
    await json(admin,`/api/admin/classes/${live.id}/attendance`,'PATCH',{student_ids:[students[0].id,students[1].id],status:'present'},403);
    // Real student UI and recorded Join popup; only external Google Meet itself is stubbed.
    await a.route('https://meet.google.com/**',(r)=>r.fulfill({contentType:'text/html',body:'<h1>Synthetic Google Meet</h1>'}));
    const studentPage=await a.newPage();await studentPage.goto(base+'/portal/classes');await studentPage.getByRole('heading',{name:'Class calendar',exact:true}).waitFor();
    const popupPromise=a.waitForEvent('page');await studentPage.getByRole('button',{name:'Join Google Meet',exact:false}).first().click();const popup=await popupPromise;await popup.getByRole('heading',{name:'Synthetic Google Meet'}).waitFor();await popup.close();
    assert.equal((await json(a,'/api/portal/attendance')).attendance.find((r)=>r.class_id===live.id).status,'pending');
    await json(admin,`/api/admin/classes/${live.id}/attendance`,'PATCH',{student_ids:[students[0].id],status:'present'});
    await studentPage.reload();await studentPage.getByText('Present · Approved by admin',{exact:true}).first().waitFor();
    await json(admin,`/api/admin/classes/${live.id}`,'PATCH',{...raw,college_name:'Other College'},409);
    await json(admin,`/api/admin/classes/${live.id}`,'PATCH',{...raw,description:'Corrected instructions'});
    // College changes take effect immediately even if the profile's college is stale.
    await pool.query('UPDATE internship_applications SET college_name=$1 WHERE id=$2',['Other College',students[0].app]);
    assert.equal((await json(a,'/api/portal/classes')).classes.length,0);
    assert.equal((await json(a,'/api/portal/attendance')).attendance.find((r)=>r.class_id===live.id).status,'present');
    await json(a,`/api/portal/classes/${live.id}/join`,'POST',{},404);
    await pool.query('UPDATE internship_applications SET college_name=$1 WHERE id=$2',['Test College',students[0].app]);
    // Real admin form: college is required and all-course creation remains college-scoped.
    const page=await admin.newPage();await page.goto(base+'/admin?section=classes');
    await page.getByRole('heading',{name:'Class calendar',exact:true}).waitFor();await page.getByLabel('College filter',{exact:true}).selectOption('Test College');
    await page.getByRole('button',{name:'Schedule class',exact:true}).click();const dialog=page.getByRole('dialog');assert.equal(await dialog.getByLabel('College',{exact:true}).inputValue(),'Test College');
    await dialog.getByLabel('All courses in selected colleges',{exact:true}).check();await dialog.getByLabel('Class title',{exact:true}).fill('Real all-course college class');
    await dialog.getByLabel('Google Meet URL',{exact:true}).fill(raw.meet_url);
    const inputDate=load('lib/class-calendar.ts').classInput;await dialog.getByLabel('Starts (IST)',{exact:true}).fill(inputDate(raw.starts_at));await dialog.getByLabel('Ends (IST)',{exact:true}).fill(inputDate(raw.ends_at));
    await dialog.getByLabel('Published to enrolled students in selected colleges',{exact:true}).check();
    await dialog.getByRole('button',{name:'Save class',exact:true}).click();await dialog.waitFor({state:'hidden'});
    const persisted=(await pool.query('SELECT * FROM live_classes WHERE title=$1',['Real all-course college class'])).rows;assert.equal(persisted.length,2);assert(persisted.every((c)=>c.college_name==='Test College'));
    assert.equal((await json(b,'/api/portal/classes')).classes.length,0);assert.equal((await json(otherCourse,'/api/portal/classes')).classes.length,1);
    await page.reload();await page.getByLabel('College filter',{exact:true}).selectOption('Test College');await page.getByRole('button',{name:'Class list',exact:true}).click();assert.equal(await page.locator('article').count(),2);
    // The real form can schedule both colleges in the same future time slot in one action.
    const future=load('lib/class-calendar.ts').classDay(new Date(Date.now()+45*86400000));
    await page.getByRole('button',{name:'Calendar',exact:true}).click();
    await page.getByLabel('Class status',{exact:true}).selectOption('draft');
    await page.getByRole('button',{name:'Schedule class',exact:true}).click();
    const batchDialog=page.getByRole('dialog');
    await batchDialog.getByRole('checkbox',{name:'Other College',exact:true}).check();
    await batchDialog.getByLabel('Course',{exact:true}).selectOption(courses[0]);
    await batchDialog.getByLabel('Class title',{exact:true}).fill('Real simultaneous college batch');
    await batchDialog.getByLabel('Google Meet URL',{exact:true}).fill('https://meet.google.com/meet/xyz-abcd-efg?authuser=1');
    await batchDialog.getByLabel('Starts (IST)',{exact:true}).fill(future+'T14:00');
    await batchDialog.getByLabel('Ends (IST)',{exact:true}).fill(future+'T15:00');
    await batchDialog.getByLabel('Published to enrolled students in selected colleges',{exact:true}).check();
    await batchDialog.getByRole('button',{name:'Save class',exact:true}).click();await batchDialog.waitFor({state:'hidden'});
    assert.equal(await page.getByLabel('College filter',{exact:true}).inputValue(),'');
    assert.equal(await page.getByLabel('Class status',{exact:true}).inputValue(),'all');
    assert.equal(await page.getByLabel('Month (India time)',{exact:true}).inputValue(),future.slice(0,7));
    assert.equal(await page.getByRole('heading',{name:'Real simultaneous college batch',exact:true}).count(),2,'two colleges visible as independent same-time classes');
    await page.getByRole('button',{name:future+': 2 classes',exact:true}).waitFor();
    const parallel=(await pool.query('SELECT * FROM live_classes WHERE title=$1',['Real simultaneous college batch'])).rows;
    assert.equal(parallel.length,2);assert.equal(new Set(parallel.map(c=>c.id)).size,2);assert.equal(+parallel[0].starts_at,+parallel[1].starts_at);assert.equal(+parallel[0].ends_at,+parallel[1].ends_at);
    assert(parallel.every(c=>c.meet_url==='https://meet.google.com/xyz-abcd-efg'));
    for(const [ctx,college]of [[a,'Test College'],[b,'Other College']]){
      const visible=(await json(ctx,'/api/portal/classes')).classes.filter(c=>c.title==='Real simultaneous college batch');
      assert.equal(visible.length,1);assert.equal(visible[0].college_name,college);
      await page.getByLabel('College filter',{exact:true}).selectOption(college);assert.equal(await page.getByRole('heading',{name:'Real simultaneous college batch',exact:true}).count(),1);
    }
    await page.reload();await page.getByRole('button',{name:'Class list',exact:true}).click();
    assert.equal(await page.getByRole('heading',{name:'Real simultaneous college batch',exact:true}).count(),2,'both persist after reload');
    const concurrent=await Promise.all(['Test College','Other College'].map((college_name)=>json(admin,'/api/admin/classes','POST',{...raw,college_name,title:'Concurrent HTTP same-time class'},201)));
    assert.notEqual(concurrent[0].class.id,concurrent[1].class.id);
    assert.equal(+new Date(concurrent[0].class.starts_at),+new Date(concurrent[1].class.starts_at));
    assert.equal(+new Date(concurrent[0].class.ends_at),+new Date(concurrent[1].class.ends_at));
    for(const [ctx,college]of [[a,'Test College'],[b,'Other College']]){
      const own=(await json(ctx,'/api/portal/classes')).classes.filter(c=>c.title==='Concurrent HTTP same-time class');assert.equal(own.length,1);assert.equal(own[0].college_name,college);
    }
    console.log('PASS REAL college E2E: production build; signed student/admin logins; required college; live current-application audience; same-course cross-college list/join/request/roster/bulk denials; recorded Join popup; admin approval and student display; history; immutable audience; real admin all-course scheduling form; saved database rows and reload; real two-college same-slot batch with canonical copied Meet URL, filter switching and future-calendar focus; concurrent HTTP saves at identical times. No production data used.');
  }catch(e){console.error('Isolated server diagnostics:',logs.replace(/postgres(?:ql)?:\/\/[^\s]+/g,'[redacted database URL]'));throw e;}
  finally{if(browser)await browser.close();if(server){server.kill('SIGTERM');await new Promise((resolve)=>{if(server.exitCode!==null)return resolve();server.once('exit',resolve);setTimeout(()=>{server.kill('SIGKILL');resolve();},5000).unref();});}await h.cleanup();}
})().catch((e)=>{console.error(e);process.exitCode=1;});
