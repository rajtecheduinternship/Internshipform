/* eslint-disable @typescript-eslint/no-require-imports */
// Synthetic browser fixtures; no production records or credentials.
const assert = require('node:assert/strict'); const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://127.0.0.1:3015';
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const colleges = ['Bansopan Ram Bahadur Singh Yadav College, Kanhauli, Patna', 'College of Commerce, Arts and Science, Patna'];
const courses = [{ id:uuid(1), title:'Office skills' },{ id:uuid(2), title:'Digital skills' }];
const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    for (const width of [390,1280]) {
      const page = await browser.newPage({viewport:{width,height:1000}}); const errors=[]; const writes=[]; let fail=false;
      page.on('pageerror',(e)=>errors.push(e.message)); page.on('dialog',(d)=>d.accept());
      await page.addInitScript(()=>localStorage.setItem('rts_lang','en'));
      let items = [colleges[0],colleges[1],null].map((college_name,i)=>({id:uuid(10+i),college_name,course_id:courses[0].id,module_id:null,title:'Shared class title',description:'Practical session',meet_url:'https://meet.google.com/abc-defg-hij',starts_at:new Date(today+'T14:00:00+05:30').toISOString(),ends_at:new Date(today+'T15:00:00+05:30').toISOString(),is_published:true,is_cancelled:false,course_title:courses[0].title,module_title:null}));
      await page.route('**/api/**',async(route)=>{
        const req=route.request(); const p=new URL(req.url()).pathname; let data={};
        if(p==='/api/admin/verify')data={authenticated:true};
        else if(p==='/api/admin/classes' && req.method()==='GET')data={classes:items,colleges};
        else if(p.startsWith('/api/admin/classes') && ['POST','PATCH'].includes(req.method())){
          const body=req.postDataJSON(); writes.push(body);
          if(fail)return route.fulfill({status:409,json:{error:'Please retry this class save.'}});
          const id=p.split('/')[4];
          if(id)items=items.map((x)=>x.id===id?{...x,...body}:x);
          else for (const college_name of body.college_names || [body.college_name]) for (const course of body.scope === 'all' ? courses : courses.filter((course) => course.id === body.course_id)) items.push({...body,college_name,id:uuid(50+items.length),course_id:course.id,course_title:course.title,module_title:null});
          data={success:true};
        } else if(p==='/api/admin/courses')data={courses};
        else if(p==='/api/admin/modules')data={modules:[]};
        else if(p==='/api/admin/submissions')data={submissions:[]};
        else if(p.endsWith('/duplicate-flags'))data={flags:{}};
        else if(p==='/api/admin/analytics')data={recentSessions:[]};
        else if(p==='/api/admin/overview')data={totals:{},courses:[],daily:[]};
        else if(p==='/api/admin/questions')data={questions:[]};
        else if(p==='/api/enquiries')data={enquiries:[]};
        await route.fulfill({json:data});
      });
      await page.goto(base+'/admin?section=classes');
      await page.getByRole('heading',{name:'Class calendar',exact:true}).waitFor();
      assert.equal(await page.locator('article').count(),3,'same-title classes in different colleges must not merge');
      await page.getByRole('button',{name:today+': 3 classes',exact:true}).waitFor();
      const filter=page.getByLabel('College filter',{exact:true});
      await filter.selectOption(colleges[0]); assert.equal(await page.locator('article').count(),1);
      assert((await page.locator('article').innerText()).includes(colleges[0]));
      await page.getByRole('button',{name:today+': 1 classes',exact:true}).waitFor();
      await page.getByRole('button',{name:'Class list',exact:true}).click();
      await filter.selectOption(colleges[1]); assert.equal(await page.locator('article').count(),1);
      assert((await page.locator('article').innerText()).includes(colleges[1]));
      await page.getByRole('button',{name:'Edit / publish',exact:true}).click();
      let dialog=page.getByRole('dialog'); assert.equal(await dialog.getByLabel('College',{exact:true}).inputValue(),colleges[1]);
      await dialog.getByLabel('Description / instructions',{exact:true}).fill('Updated instructions');
      fail=true; await dialog.getByRole('button',{name:'Save class',exact:true}).click();
      await dialog.getByRole('alert').filter({hasText:'Please retry'}).waitFor();
      assert.equal(await dialog.getByLabel('College',{exact:true}).inputValue(),colleges[1]);
      fail=false; await dialog.getByRole('button',{name:'Save class',exact:true}).click(); await dialog.waitFor({state:'hidden'});
      assert.equal(writes.at(-1).college_name,colleges[1]); assert.equal(await filter.inputValue(),colleges[1]);
      await filter.selectOption('__legacy__'); assert.equal(await page.locator('article').count(),1); assert((await page.locator('article').innerText()).includes('Legacy'));
      await filter.selectOption(''); await page.getByRole('button',{name:'Schedule class',exact:true}).click(); dialog=page.getByRole('dialog');
      const college=dialog.getByLabel('College',{exact:true}); assert.equal(await college.inputValue(),''); assert(await college.getAttribute('required')!==null);
      await college.selectOption(colleges[0]);
      await dialog.getByLabel('All courses in selected colleges',{exact:true}).check();
      assert.equal(await dialog.getByLabel('Course',{exact:true}).count(),0);
      await dialog.getByLabel('Class title',{exact:true}).fill('College A all-course class');
      await dialog.getByLabel('Google Meet URL',{exact:true}).fill('https://meet.google.com/abc-defg-hij');
      await dialog.getByLabel('Starts (IST)',{exact:true}).fill(today+'T16:00');
      await dialog.getByLabel('Ends (IST)',{exact:true}).fill(today+'T17:00');
      await dialog.getByLabel('Published to enrolled students in selected colleges',{exact:true}).check();
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'editor fits viewport');
      await dialog.getByRole('button',{name:'Save class',exact:true}).click(); await dialog.waitFor({state:'hidden'});
      assert.equal(writes.at(-1).scope,'all'); assert.equal(writes.at(-1).college_name,colleges[0]);
      await filter.selectOption(colleges[0]); assert.equal(await page.locator('article').count(),2);
      await page.getByRole('button',{name:'Calendar',exact:true}).click(); assert.equal(await page.locator('article').count(),2);
      await page.getByRole('button',{name:today+': 2 classes',exact:true}).waitFor();
      await page.getByRole('button',{name:'Schedule class',exact:true}).click(); dialog=page.getByRole('dialog');
      assert.equal(await dialog.getByLabel('College',{exact:true}).inputValue(),colleges[0],'new schedule inherits the active college');
      await dialog.getByRole('button',{name:'Close',exact:true}).click();
      await page.getByLabel('Course filter',{exact:true}).selectOption(courses[1].id); assert.equal(await page.locator('article').count(),1,'college and course filters include the matching all-course occurrence');
      await page.getByLabel('Course filter',{exact:true}).selectOption('');
      // A second college can save the same slot without being hidden by the first college's filter.
      await page.getByRole('button',{name:'Schedule class',exact:true}).click(); dialog=page.getByRole('dialog');
      await dialog.getByLabel('College',{exact:true}).selectOption(colleges[1]);
      await dialog.getByLabel('Course',{exact:true}).selectOption(courses[0].id);
      await dialog.getByLabel('Class title',{exact:true}).fill('College B simultaneous class');
      await dialog.getByLabel('Google Meet URL',{exact:true}).fill('https://meet.google.com/xyz-abcd-efg?authuser=1');
      await dialog.getByLabel('Starts (IST)',{exact:true}).fill(today+'T16:00');
      await dialog.getByLabel('Ends (IST)',{exact:true}).fill(today+'T17:00');
      await dialog.getByRole('button',{name:'Save class',exact:true}).click(); await dialog.waitFor({state:'hidden'});
      assert.equal(await filter.inputValue(),colleges[1],'save switches to the actual saved college, not the old filter');
      await page.getByRole('heading',{name:'College B simultaneous class',exact:true}).waitFor();
      // Select two colleges once, creating independent same-time classes next month.
      const future=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+45*86400000));
      await page.getByLabel('Class status',{exact:true}).selectOption('published');
      await page.getByRole('button',{name:'Schedule class',exact:true}).click(); dialog=page.getByRole('dialog');
      await dialog.getByRole('checkbox',{name:colleges[0],exact:true}).check();
      await dialog.getByLabel('Course',{exact:true}).selectOption(courses[0].id);
      await dialog.getByLabel('Class title',{exact:true}).fill('Both colleges same-time batch');
      await dialog.getByLabel('Google Meet URL',{exact:true}).fill('https://meet.google.com/abc-defg-hij');
      await dialog.getByLabel('Starts (IST)',{exact:true}).fill(future+'T16:00');
      await dialog.getByLabel('Ends (IST)',{exact:true}).fill(future+'T17:00');
      await dialog.getByRole('button',{name:'Save class',exact:true}).click(); await dialog.waitFor({state:'hidden'});
      assert.deepEqual(writes.at(-1).college_names,[colleges[1],colleges[0]]);
      assert.equal(await filter.inputValue(),'','batch shows all selected colleges');
      assert.equal(await page.getByLabel('Class status',{exact:true}).inputValue(),'all','draft is not hidden by the old published filter');
      assert.equal(await page.getByLabel('Month (India time)',{exact:true}).inputValue(),future.slice(0,7),'calendar focuses the saved month');
      assert.equal(await page.getByRole('heading',{name:'Both colleges same-time batch',exact:true}).count(),2);
      await page.getByRole('button',{name:future+': 2 classes',exact:true}).waitFor();
      for(const college of colleges){await filter.selectOption(college);assert.equal(await page.getByRole('heading',{name:'Both colleges same-time batch',exact:true}).count(),1);}
      await filter.selectOption('');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'calendar fits viewport');
      if(process.env.SCREENSHOT_DIR){fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:`${process.env.SCREENSHOT_DIR}/college-classes-${width}.png`,fullPage:true});}
      assert.deepEqual(errors,[]); await page.close();
      console.log(`PASS college classes UI ${width}px: required college, scoped all-course save, list/calendar counts and grouping, edit/retry/persistence, legacy label, inherited selection, combined filters, simultaneous cross-college saves, atomic batch UI and saved-date focus, no overflow`);
    }
  } finally {await browser.close();}
})().catch((e)=>{console.error(e);process.exitCode=1;});
