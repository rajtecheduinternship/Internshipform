/* eslint-disable @typescript-eslint/no-require-imports */
// Production browser test using a deterministic player and synthetic API responses.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://127.0.0.1:3104';
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage();
    const calls = [], saves = [], errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.install({time: new Date('2026-12-01T12:00:00Z')});
    await page.clock.pauseAt(new Date('2026-12-01T12:00:01Z'));
    await page.addInitScript(() => {
      Object.defineProperty(document, 'hidden', {get: () => !!window.testHidden});
      window.YT = {
        PlayerState: {PLAYING:1, PAUSED:2, ENDED:0, BUFFERING:3},
        Player: class {
          constructor(id, {events}) {
            this.events = events;
            window.player = this;
            events.onReady({target:this});
          }
          getDuration() { return 500; }
          getCurrentTime() { return this.start == null ? 0 : (performance.now()-this.start)/1000; }
          play() { this.start=performance.now(); this.events.onStateChange({target:this,data:1}); }
          pauseVideo() { this.events.onStateChange({target:this,data:2}); }
          destroy() {}
        }
      };
    });
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      calls.push(path);
      let json = {
        '/api/portal/me':{profile:{id:'one',full_name:'Synthetic Student',email:'test@example.test'}},
        '/api/courses':{courses:[]}, '/api/portal/classes':{classes:[]},
        '/api/portal/exams':{exams:[]}, '/api/portal/questions':{questions:[]},
        '/api/videos/test':{video:{id:'test',title:'Test',youtube_video_id:'demo'}},
      }[path] || {};
      if (path === '/api/tracking/heartbeat') {
        const body = route.request().postDataJSON();
        saves.push(body.last_watched_position);
        json = {progress:{total_seconds_watched:body.last_watched_position}};
      }
      return route.fulfill({json});
    });
    await page.goto(base+'/portal/videos',{waitUntil:'networkidle'});
    assert.equal(calls.filter(x=>x==='/api/portal/me').length,1);
    assert(!calls.includes('/api/portal/attendance'));
    const before = calls.length;
    await page.evaluate(()=>{window.testHidden=true;});
    await page.clock.runFor(125000);
    assert.equal(calls.length,before);
    await page.evaluate(()=>{
      window.testHidden=false;
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(200);
    assert.equal(calls.filter(x=>x==='/api/portal/classes').length,2);
    assert.equal(calls.filter(x=>x==='/api/portal/exams').length,2);
    await page.goto(base+'/portal/watch/test',{waitUntil:'networkidle'});
    await page.evaluate(()=>window.player.play());
    const advance = async ms => {
      const response = page.waitForResponse(r=>r.url().endsWith('/tracking/heartbeat'), {timeout:5000});
      await page.clock.runFor(ms);
      await (await response).finished();
      await page.waitForTimeout(100);
    };
    await advance(10500);
    await advance(60000);
    await page.clock.runFor(5000);
    await page.evaluate(()=>window.player.pauseVideo());
    await page.waitForTimeout(200);
    assert.deepEqual(saves,[10,70,75]);
    assert.deepEqual(errors,[]);
    console.log('PASS one session read, no empty attendance or hidden polling, coalesced resume, video saves at 10s, 70s and pause');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
