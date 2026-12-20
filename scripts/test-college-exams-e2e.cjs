/* eslint-disable @typescript-eslint/no-require-imports */
// Real HTTP, signed logins, browser form and disposable LOCAL PostgreSQL schema.
const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path'); const { spawn } = require('node:child_process');
if (!process.env.TEST_DATABASE_URL || !['localhost','127.0.0.1','[::1]'].includes(new URL(process.env.TEST_DATABASE_URL).hostname)) throw Error('Set TEST_DATABASE_URL to local PostgreSQL.');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { setup } = require('./lms-test-harness.cjs'); const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.E2E_PORT || 3019); const base = `http://localhost:${port}`; const secret = 'isolated-college-exam-test-secret'; const password = 'college-exam-admin-password';
const colleges = ['Bansopan Ram Bahadur Singh Yadav College, Kanhauli, Patna', 'College of Commerce, Arts and Science, Patna'];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
(async () => {
  const h = await setup(); let server; let browser; let logs = '';
  try {
    const { pool, root, load } = h; const schema = (await pool.query('SELECT current_schema() AS name')).rows[0].name;
    await pool.query(fs.readFileSync(path.join(root, 'schema.sql'), 'utf8').replace(/\bpublic\b/g, schema));
    process.env.SESSION_SECRET = secret;
    const auth = load('lib/auth.ts', { '@/lib/db': { db: {} } });
    const course = (await pool.query("INSERT INTO courses(title,slug,is_published) VALUES('Office skills','college-exam',true) RETURNING id")).rows[0].id;
    const otherCourse = (await pool.query("INSERT INTO courses(title,slug,is_published) VALUES('Other course','other-exam',true) RETURNING id")).rows[0].id;
    const mod = (await pool.query("INSERT INTO modules(title,is_published) VALUES('Document preparation',true) RETURNING id")).rows[0].id;
    await pool.query('INSERT INTO course_modules(course_id,module_id) VALUES($1,$2),($3,$2)', [course, mod, otherCourse]);
    const students = [];
    for (let i = 0; i < 4; i++) {
      const phone = String(9124000000 + i); const roll = 'EXAM-ROLL-' + i; const email = `college-exam-${i}@example.test`;
      const app = (await pool.query(`INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_roll_number,contact_number,email_address,course_id,approval_status)
        VALUES($1,'Father','Mother','Female','2000-01-01','Test',$2,$3,$4,$5,$6,'approved') RETURNING id`, ['Synthetic Student ' + i, colleges[i === 1 ? 1 : 0], roll, phone, email, i === 2 ? otherCourse : course])).rows[0].id;
      const id = (await pool.query(`INSERT INTO profiles(full_name,email,phone,role,application_id,course_id,password_hash,roll_number,college)
        VALUES($1,$2,$3,'student',$4,$5,$6,$7,'Stale college') RETURNING id`, ['Synthetic Student ' + i, email, phone, app, i === 2 ? otherCourse : course, await auth.hashPassword(roll), roll])).rows[0].id;
      students.push({ id, app, phone, password: roll });
    }
    // Start from the pre-024 table shape, with historical records already present.
    await pool.query('ALTER TABLE exams DROP COLUMN college_name');
    // Legacy rows + attempts survive migration reapplication without guessed audiences.
    const legacy = (await pool.query("INSERT INTO exams(module_id,title,duration_minutes,question_ids,questions,is_published,published_at) VALUES($1,'Unassigned historical exam',10,ARRAY[gen_random_uuid()],'[]',true,NOW()) RETURNING id", [mod])).rows[0].id;
    await pool.query('INSERT INTO exam_courses(exam_id,course_id) VALUES($1,$2)', [legacy,course]);
    const legacyAttempt = (await pool.query("INSERT INTO exam_attempts(exam_id,student_id,questions,started_at,deadline_at,submitted_at,result_published_at) VALUES($1,$2,'[]',NOW(),NOW()+interval '1 hour',NOW(),NOW()) RETURNING *", [legacy,students[0].id])).rows[0];
    const migration = fs.readFileSync(path.join(root,'migrations/024_college_wise_exams.sql'),'utf8'); await pool.query(migration); await pool.query(migration);
    assert.deepEqual((await pool.query('SELECT * FROM exam_attempts WHERE id=$1',[legacyAttempt.id])).rows[0],legacyAttempt);
    assert.equal((await pool.query('SELECT college_name FROM exams WHERE id=$1',[legacy])).rows[0].college_name,null);
    const url = new URL(process.env.TEST_DATABASE_URL); url.searchParams.set('options','-c search_path=' + schema);
    const env = { ...process.env, DATABASE_URL: url.toString(), USE_LOCAL_DB: 'true', SESSION_SECRET: secret, ADMIN_PASSWORD: password, NODE_ENV: 'production' };
    for (const key of Object.keys(env)) if (/^(git_token|GH_TOKEN|GITHUB_TOKEN|SUPABASE?_DATABASE_URL)$/i.test(key)) delete env[key];
    const build = process.env.BUILD_DIR || root; assert(fs.existsSync(path.join(build,'.next','BUILD_ID')), 'Build first with npm run build -- --webpack.');
    server = spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'start','--port',String(port),'--hostname','127.0.0.1'],{cwd:build,env,stdio:['ignore','pipe','pipe']});
    for (const stream of [server.stdout,server.stderr]) stream.on('data', (v) => { logs = (logs + v.toString()).slice(-10000); });
    let ready = false; for (let i=0;i<100;i++) { try { if ((await fetch(base + '/api/admin/verify')).ok) { ready=true; break; } } catch {} await delay(250); } assert(ready,'Test server failed to start');
    browser = await chromium.launch({ headless: true }); const admin = await browser.newContext(); const ctxs = [];
    for (let i=0;i<students.length;i++) ctxs.push(await browser.newContext());
    for (const ctx of [admin,...ctxs]) await ctx.addInitScript(() => localStorage.setItem('rts_lang','en'));
    async function json(ctx, url, method='GET', data, status=200) {
      const res = await ctx.request.fetch(base + url,{ method, headers:{ origin:base }, ...(data === undefined ? {} : {data}) });
      assert.equal(res.status(),status,`${method} ${url}: ${await res.text()}`); return res.json();
    }
    await json(admin,'/api/admin/verify','POST',{password});
    for (let i=0;i<students.length;i++) await json(ctxs[i],'/api/portal/login','POST',{phone:students[i].phone,password:students[i].password});
    await json(ctxs[0],'/api/admin/exams','POST',{},401);
    const bank = (await json(admin,'/api/admin/question-banks','POST',{title:'College exam bank'},201)).bank;
    const q = (await json(admin,'/api/admin/question-bank','POST',{bank_id:bank.id,questions:[{prompt:'Which option is correct?',options:['Right','Wrong'],answer_index:0}]},201)).questions[0];
    const raw = { college_name:colleges[0],course_ids:[course],module_id:mod,title:'College-specific examination',duration_minutes:15,pass_percent:50,requires_module_completion:false,question_ids:[q.id],opens_at:null,closes_at:null };
    for (const college_name of [undefined,null,'','  ',12,'x'.repeat(201),'Unknown College']) await json(admin,'/api/admin/exams','POST',{...raw,college_name},400);
    await json(admin,`/api/admin/exams/${legacy}`,'PATCH',{is_published:true},400);
    assert.deepEqual((await json(ctxs[0],'/api/portal/exams')).exams,[],'legacy historical-result branch must not leak');
    await json(ctxs[0],`/api/portal/exams/${legacy}/attempt`,'GET',undefined,404);
    const exam = (await json(admin,'/api/admin/exams','POST',raw,201)).exam;
    assert.equal(exam.college_name,colleges[0]);
    const edited = (await json(admin,`/api/admin/exams/${exam.id}`,'PATCH',{...raw,college_name:colleges[1]})).exam;
    assert.equal(edited.college_name,colleges[1]);
    await json(admin,`/api/admin/exams/${exam.id}`,'PATCH',raw);
    await json(admin,`/api/admin/exams/${exam.id}`,'PATCH',{is_published:true});
    await json(admin,`/api/admin/exams/${exam.id}`,'PATCH',{...raw,college_name:colleges[1]},409);
    const otherExam = (await json(admin,'/api/admin/exams','POST',{...raw,college_name:colleges[1],title:'Other college examination'},201)).exam;
    await json(admin,`/api/admin/exams/${otherExam.id}`,'PATCH',{is_published:true});
    assert.deepEqual((await json(ctxs[0],'/api/portal/exams')).exams.map((e)=>e.id),[exam.id]);
    assert.deepEqual((await json(ctxs[1],'/api/portal/exams?college_name='+encodeURIComponent(colleges[0]))).exams.map((e)=>e.id),[otherExam.id]);
    assert.deepEqual((await json(ctxs[2],'/api/portal/exams')).exams,[],'same college but wrong course');
    for (const method of ['GET','POST','PATCH','PUT']) await json(ctxs[1],`/api/portal/exams/${exam.id}/attempt`,method,method==='GET'?undefined:{answers:{},college_name:colleges[0]},404);
    const report = await json(admin,`/api/admin/exams/${exam.id}/results`);
    assert.equal(report.summary.eligible,2); assert.deepEqual(report.not_started.map((s)=>s.student_id).sort(),[students[0].id,students[3].id].sort());
    // Use the real student UI to start, save, submit, reload, then release the grade.
    const studentPage = await ctxs[0].newPage(); studentPage.on('dialog',(d)=>d.accept());
    await studentPage.goto(base+'/portal/exams'); await studentPage.getByRole('heading',{name:raw.title,exact:true}).waitFor();
    assert.equal(await studentPage.getByText('Other college examination',{exact:true}).count(),0);
    await studentPage.getByRole('link',{name:'View exam / my attempt',exact:true}).click();
    await studentPage.getByRole('button',{name:'Start examination',exact:true}).click();
    await studentPage.getByRole('radio').first().waitFor();
    const attempt = (await json(ctxs[0],`/api/portal/exams/${exam.id}/attempt`)).attempt;
    assert(!JSON.stringify(attempt).includes('answer_index'));
    const stored = (await pool.query('SELECT questions FROM exam_attempts WHERE id=$1',[attempt.id])).rows[0].questions[0];
    const ack = studentPage.waitForResponse(r => r.url().endsWith('/attempt') && r.request().method() === 'PATCH' && !r.request().postDataJSON().focus_event);
    await studentPage.getByRole('radio').nth(stored.answer_index).check();
    const body = await (await ack).json();
    assert.equal(body.saved.id, attempt.id);
    assert(!('questions' in body.saved) && !('answers' in body.saved));
    // Autosave is verified via the real API, then submit and reload via the student page.
    await studentPage.getByText('All changes saved',{exact:false}).waitFor();
    await studentPage.getByRole('button',{name:'Submit examination',exact:false}).click();
    await studentPage.getByText('Your result is awaiting publication by your teacher.',{exact:false}).waitFor();
    await studentPage.reload(); await studentPage.getByText('Your result is awaiting publication by your teacher.',{exact:false}).waitFor();
    const otherAttempt = (await json(ctxs[1],`/api/portal/exams/${otherExam.id}/attempt`,'POST',{})).attempt;
    await json(ctxs[1],`/api/portal/exams/${otherExam.id}/attempt`,'PUT',{answers:{}});
    const qs = `course_id=${course}&module_id=${mod}&college_name=${encodeURIComponent(colleges[0])}`;
    const scope = (await json(admin,'/api/admin/exam-results?'+qs)).exams;
    assert.deepEqual(scope.map((e)=>e.exam_id),[exam.id]);
    assert.equal((await json(admin,'/api/admin/exam-results','PATCH',{course_id:course,module_id:mod,college_name:colleges[0],is_published:true})).updated,1);
    assert.equal((await pool.query('SELECT result_published_at FROM exam_attempts WHERE id=$1',[otherAttempt.id])).rows[0].result_published_at,null,'bulk release does not cross colleges');
    assert.equal((await json(ctxs[0],'/api/portal/exams')).exams[0].score_percent,100);
    // Current application, not stale profile.college, cached auth or request body, governs every action.
    await pool.query('UPDATE internship_applications SET college_name=$1 WHERE id=$2',[colleges[1],students[0].app]);
    assert(!(await json(ctxs[0],'/api/portal/exams')).exams.some((e)=>e.id===exam.id));
    for (const method of ['GET','POST','PATCH','PUT']) await json(ctxs[0],`/api/portal/exams/${exam.id}/attempt`,method,method==='GET'?undefined:{answers:{}},404);
    await pool.query('UPDATE internship_applications SET college_name=$1 WHERE id=$2',[colleges[0],students[0].app]);
    await json(admin,`/api/admin/exams/${exam.id}`,'PATCH',{is_published:false});
    assert((await json(ctxs[0],'/api/portal/exams')).exams.some((e)=>e.id===exam.id),'own released historical result remains visible');
    assert.equal((await json(ctxs[0],`/api/portal/exams/${exam.id}/attempt`)).attempt.score_percent,100);
    // Required college, module and course on the actual admin form, both mobile and desktop.
    const out='/private/tmp/rts-college-exams'; fs.mkdirSync(out,{recursive:true});
    for (const width of [390,1280]) {
      const page=await admin.newPage();await page.setViewportSize({width,height:1000}); const errors=[];page.on('pageerror',(e)=>errors.push(e.message));page.on('dialog',(d)=>d.accept());
      await page.goto(base+'/admin?section=exams');
      await page.getByRole('button',{name:'Create exam',exact:true}).waitFor();
      await page.getByLabel('College',{exact:true}).selectOption(colleges[0]);
      await page.getByLabel('Course',{exact:true}).selectOption(course);
      await page.getByLabel('Module',{exact:true}).selectOption(mod);
      assert.equal(await page.getByRole('heading',{name:'Other college examination',exact:true}).count(),0);
      await page.getByRole('button',{name:'Create exam',exact:true}).click();
      const dialog=page.getByRole('dialog');assert.equal(await dialog.getByLabel('College for this exam',{exact:true}).inputValue(),colleges[0]);
      await dialog.getByLabel('College for this exam',{exact:true}).selectOption(colleges[1]);
      await dialog.getByLabel('Module',{exact:true}).selectOption(mod);
      await dialog.getByRole('checkbox',{name:'Office skills',exact:true}).check();
      await dialog.getByRole('checkbox',{name:'College exam bank (1)',exact:true}).check();
      await dialog.getByRole('checkbox',{name:q.prompt,exact:true}).check();
      const title='Scheduled from real form '+width;await dialog.getByLabel('Exam title',{exact:true}).fill(title);
      await dialog.getByRole('button',{name:'Save draft exam',exact:true}).click();await dialog.waitFor({state:'hidden'});
      await page.getByRole('heading',{name:title,exact:true}).waitFor();
      assert.equal(await page.getByLabel('College',{exact:true}).inputValue(),colleges[1]);
      await page.reload();await page.getByRole('heading',{name:title,exact:true}).waitFor();
      await page.getByLabel('College',{exact:true}).selectOption(colleges[1]);
      await page.screenshot({path:path.join(out,'admin-exams-'+width+'.png'),fullPage:true});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow');
      assert.deepEqual(errors,[]);await page.close();
    }
    // No audience has a fallback when admission data is absent or revoked.
    await pool.query("UPDATE internship_applications SET approval_status='rejected' WHERE id=$1",[students[3].app]);
    await json(ctxs[3],'/api/portal/exams','GET',undefined,401);
    await pool.query('UPDATE profiles SET application_id=NULL WHERE id=$1',[students[3].id]);
    await json(ctxs[3],'/api/portal/exams','GET',undefined,401);
    console.log('PASS REAL college-exam E2E: migration idempotence/history; required/known colleges; draft edits and immutable published audience; signed login; college/course isolation; direct read/start/save/submit denials; spoofed college ignored; student UI start/save/submit/reload; private/public grades; current application reassignment; scoped roster and bulk results; legacy hidden; real mobile/desktop admin form and filters. Local synthetic data only.');
  } catch(e) { console.error('Isolated server diagnostics:',logs.replace(/postgres(?:ql)?:\/\/[^\s]+/g,'[redacted database URL]')); throw e; }
  finally {
    if(browser)await browser.close();
    if(server){server.kill('SIGTERM');await new Promise((resolve)=>{if(server.exitCode!==null)return resolve();server.once('exit',resolve);setTimeout(()=>{server.kill('SIGKILL');resolve();},5000).unref();});}
    await h.cleanup();
  }
})().catch((e)=>{console.error(e);process.exitCode=1;});
