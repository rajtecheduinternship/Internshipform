/* eslint-disable @typescript-eslint/no-require-imports */
// Real demo DB + HTTP + Chromium downloads. The only interception simulates a lost
// response AFTER the real publication commits, to verify safe download recovery.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto'),pg=require('pg'),JSZip=require('jszip');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
if(!process.env.TEST_DEMO_CONFIG)throw Error('Set TEST_DEMO_CONFIG to the isolated synthetic demo configuration.');
const cfg=JSON.parse(fs.readFileSync(process.env.TEST_DEMO_CONFIG)),base=process.env.BASE_URL||`http://localhost:${cfg.port}`;
if(!['localhost','127.0.0.1','[::1]'].includes(new URL(cfg.databaseUrl).hostname))throw Error('Only a local synthetic demo database may be used.');
const pool=new pg.Pool({connectionString:cfg.databaseUrl}),suffix=randomUUID().slice(0,8),college='DEMO Batch Export '+suffix;
const out=process.env.SCREENSHOT_DIR||'/private/tmp/rts-attendance-publication-e2e';fs.mkdirSync(out,{recursive:true});
let counter=0;const phoneStart=Date.now()%10_000_000;
async function seed(count){for(let i=0;i<count;i++){const n=++counter,course=cfg.courses[n%2].id,phone='903'+String((phoneStart+n)%10_000_000).padStart(7,'0');
 const a=(await pool.query(`INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_roll_number,university_registration_number,contact_number,email_address,course_id,approval_status)
 VALUES($1,'Demo Father','Demo Mother','Female','2003-01-01','Synthetic export test address',$2,$3,$4,$5,$6,$7,'approved') RETURNING *`,['DEMO Export '+suffix+' '+n,college,'EXP-'+suffix+'-'+n,'REG-'+n,phone,'export-'+suffix+'-'+n+'@example.com',course])).rows[0];
 await pool.query(`INSERT INTO profiles(full_name,email,phone,role,college,roll_number,application_id,course_id) VALUES($1,$2,$3,'student',$4,$5,$6,$7)`,[a.student_name,a.email_address,phone,college,a.university_roll_number,a.id,course]);
}}
async function counts(file){const z=await JSZip.loadAsync(fs.readFileSync(file));return Promise.all([1,2].map(async i=>((await z.file(`xl/worksheets/sheet${i}.xml`).async('string')).match(/<row r="/g)||[]).length-4));}
(async()=>{let browser,page;try{
 await seed(2);browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true,extraHTTPHeaders:{'ngrok-skip-browser-warning':'true'}});context.setDefaultTimeout(20000);await context.addInitScript(()=>localStorage.setItem('rts_lang','en'));
 page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(base+'/admin?section=attendance');await page.locator('#admin-pw').fill(cfg.adminPassword);await page.getByRole('button',{name:'Open admin workspace',exact:true}).click();await page.getByLabel('College',{exact:true}).waitFor();
 async function openCollege(){await page.goto(base+'/admin?section=attendance');await page.getByLabel('College',{exact:true}).selectOption(college);await page.getByRole('heading',{name:'College publication',exact:true}).waitFor();}
 async function generate(){await page.getByRole('button',{name:/Generate sheets for students without one/}).click();await page.getByRole('status').filter({hasText:/sheets generated/}).waitFor();}
 async function download(button,name){const event=page.waitForEvent('download');await button.click();const d=await event;assert.equal(await d.failure(),null);const file=path.join(out,name);await d.saveAs(file);return file;}
 await openCollege();await generate();
 const first=await download(page.getByRole('button',{name:/^Publish new & download Excel/}),'first.xlsx');assert.deepEqual(await counts(first),[2,2]);await page.getByRole('status').filter({hasText:/2 new sheets published/}).waitFor();
 const old=(await pool.query('SELECT r.id,r.ref_no,r.published_at FROM attendance_reports r JOIN profiles p ON p.id=r.student_id JOIN internship_applications a ON a.id=p.application_id WHERE a.college_name=$1 ORDER BY r.id',[college])).rows;
 await seed(2);await openCollege();await generate();const second=await download(page.getByRole('button',{name:/^Publish new & download Excel/}),'second.xlsx');assert.deepEqual(await counts(second),[4,2]);await page.getByRole('status').filter({hasText:/2 new sheets published/}).waitFor();
 assert.deepEqual((await pool.query('SELECT id,ref_no,published_at FROM attendance_reports WHERE id=ANY($1::uuid[]) ORDER BY id',[old.map(r=>r.id)])).rows,old);
 await page.screenshot({path:path.join(out,'01-two-batches-desktop.png'),fullPage:true});
 console.log('PASS real browser: first 2 / next 2; automatic Excel tabs 2/2 then 4/2; old publication dates and IDs unchanged.');
 await seed(1);await openCollege();await generate();let loseNext=true,lostBytes,requestId;
 await page.route('**/api/admin/attendance-reports/export',async route=>{if(route.request().method()==='POST'&&loseNext){loseNext=false;requestId=route.request().postDataJSON().request_id;const r=await route.fetch();assert.equal(r.status(),200);lostBytes=await r.body();await route.abort('failed');}else await route.continue();});
 await page.getByRole('button',{name:/^Publish new & download Excel/}).click();const retry=page.getByRole('button',{name:'Retry publish & download',exact:true});await retry.waitFor();
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Retry publish & download'&&!b.disabled));
 const beforeRetry=(await pool.query('SELECT id,new_count,overall_count FROM attendance_publication_exports WHERE id=$1',[requestId])).rows[0];assert.equal(beforeRetry.new_count,1);assert.equal(beforeRetry.overall_count,5);
 const recovered=await download(retry,'recovered.xlsx');assert.ok(fs.readFileSync(recovered).equals(lostBytes));await page.getByRole('status').filter({hasText:/1 new sheets published/}).waitFor();
 assert.equal((await pool.query('SELECT COUNT(*)::int n FROM attendance_publication_exports WHERE college=$1',[college])).rows[0].n,3);
 console.log('PASS real committed response loss: retry downloads byte-identical receipt, without a fourth batch or duplicate publication.');
 const overall=await download(page.getByRole('button',{name:'Download overall Excel',exact:true}),'overall.xlsx');assert.deepEqual(await counts(overall),[5,0]);
 const historical=await download(page.getByRole('button',{name:'Download this batch',exact:true}).first(),'historical.xlsx');assert.ok(fs.readFileSync(historical).equals(lostBytes));
 await page.getByLabel('Show sheets',{exact:true}).selectOption('drafts');await page.getByText('No sheets match this status filter.',{exact:true}).waitFor();await page.getByLabel('Show sheets',{exact:true}).selectOption('published');await page.getByRole('heading',{name:'5 sheets shown',exact:true}).waitFor();
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));await page.screenshot({path:path.join(out,'02-published-mobile.png'),fullPage:true});
 console.log('PASS overall-only download, immutable history download, published/draft filters, and mobile layout.');
 // Leave two new drafts in the demo so the human can try a genuine next-batch download.
 await seed(2);const generated=await context.request.post(base+'/api/admin/attendance-reports',{data:{college,course_id:null,start_date:'2026-11-01',end_date:'2026-11-05',mode:'new'}});assert.equal(generated.status(),201);await openCollege();await page.getByRole('button',{name:/^Publish new & download Excel/}).waitFor();await page.screenshot({path:path.join(out,'03-ready-for-human-test.png'),fullPage:true});
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({base,college,passed:true,published:5,drafts:2},null,2));console.log('Demo ready:',college,'— 5 already published, 2 new drafts.');
}catch(error){if(page){await page.screenshot({path:path.join(out,'failure.png'),fullPage:true});fs.writeFileSync(path.join(out,'failure.txt'),await page.locator('body').innerText());}throw error;}finally{if(browser)await browser.close();await pool.end();}})().catch(e=>{console.error(e);process.exitCode=1;});
