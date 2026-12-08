/* eslint-disable @typescript-eslint/no-require-imports */
// Real PostgreSQL test in an isolated random schema. Never loads application .env.
// TEST_DATABASE_URL must point to a disposable/test-capable database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const pg = require('pg');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
if (!process.env.TEST_DATABASE_URL) throw new Error('Set TEST_DATABASE_URL to an isolated PostgreSQL test database.');
const schema = 'rts_registration_test_' + randomBytes(6).toString('hex');
const owner = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: '-c search_path=' + schema, max: 12 });
const sql = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\bpublic\b/g, schema);
function load(file, mocks = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)((name) => name in mocks ? mocks[name] : require(name), mod, mod.exports);
  return mod.exports;
}
let count = 0;
async function application({ status = 'pending', college = 'College A', course, created = '2026-01-01', code } = {}) {
  const n = ++count;
  return (await pool.query(`INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_roll_number,contact_number,email_address,course_id,approval_status,created_at${code ? ',reference_code' : ''})
    VALUES($1,'Father','Mother','Male','2000-01-01','Address',$2,$3,$4,$5,$6,$7,$8${code ? ',$9' : ''}) RETURNING *`,
    [`Student ${n}`, college, `roll-${n}`, String(9000000000 + n), `s${n}@test.invalid`, course, status, created, ...(code ? [code] : [])])).rows[0];
}
async function profile(a, course = a.course_id) {
  return (await pool.query(`INSERT INTO profiles(full_name,email,phone,role,college,roll_number,application_id,course_id,password_hash)
    VALUES($1,$2,$3,'student',$4,$5,$6,$7,$8) RETURNING *`,
    [a.student_name,a.email_address,a.contact_number,a.college_name,a.university_roll_number,a.id,course,'x'.repeat(40)])).rows[0];
}
const review = async (id, code = '003', decision = 'approved') => (await pool.query('SELECT * FROM review_internship_application($1,$2,$3,$4,$5)',[id,decision,'','x'.repeat(40),code])).rows[0];
const current = async (id) => (await pool.query('SELECT * FROM internship_applications WHERE id=$1',[id])).rows[0];
const suffix = (id) => BigInt(id.split('/').at(-1));
(async () => {
  await owner.query(`CREATE SCHEMA ${schema}`);
  try {
    await pool.query(sql('schema.sql').split('-- ==================== PERMANENT STUDENT IDS (020)')[0]);
    await pool.query(sql('migrations/023_college_wise_classes.sql'));
    const course = async (title) => (await pool.query('INSERT INTO courses(title,slug,is_published) VALUES($1,$1,true) RETURNING id',[title])).rows[0].id;
    const c1 = await course('one'), c2 = await course('two'), c3 = await course('no-classes');
    const oldest = await application({ status:'approved',course:c1,created:'2025-01-01' });
    const pOldest = await profile(oldest);
    const legacy = await application({ status:'approved',course:c1,created:'2025-02-01' });
    const pLegacy = await profile(legacy);
    const other = await application({ status:'approved',college:'College B',course:c1 });
    const pOther = await profile(other);
    const rejected = await application({status:'rejected',course:c1,created:'2025-03-01'}); await profile(rejected);
    const pending = await application({course:c1,created:'2025-01-02'});
    for (const [p,c,ref,final] of [[pLegacy,c1,'2025/ABC/7',true],[pLegacy,c2,'2025/XYZ/12',false],[pOther,c1,'2026/003/40',false]]) {
      await pool.query(`INSERT INTO attendance_reports(student_id,course_id,ref_no,start_date,end_date,details,ref_final) VALUES($1,$2,$3,'2026-01-01','2026-01-02','{}',$4)`,[p.id,c,ref,final]);
    }
    await pool.query("INSERT INTO attendance_ref_counters(year,code,last_no) VALUES(2026,'003',90)");
    const migration = sql('migrations/020_permanent_student_ids.sql');
    await pool.query(migration);
    assert.equal((await current(legacy.id)).student_registration_id,'2025/ABC/7');
    assert.equal((await current(other.id)).student_registration_id,'2026/003/40');
    assert.equal((await current(oldest.id)).student_registration_id,'2025/003/91');
    assert.equal((await current(rejected.id)).student_registration_id,'2025/003/92');
    assert.equal((await current(pending.id)).student_registration_id,null,'pending forms are not admitted');
    const beforeRerun = (await pool.query('SELECT id,student_registration_id FROM internship_applications ORDER BY id')).rows;
    await pool.query(migration);
    assert.deepEqual((await pool.query('SELECT id,student_registration_id FROM internship_applications ORDER BY id')).rows,beforeRerun,'backfill is idempotent');
    const admitted = await review(pending.id,'RTS');
    assert.match(admitted.student_registration_id,/^\d{4}\/RTS\/93$/);
    const originalId = admitted.student_registration_id;
    assert.equal((await review(pending.id)).student_registration_id,originalId,'retry cannot change reference code or ID');
    await review(pending.id,'003','rejected');
    assert.equal((await review(pending.id,'NEW')).student_registration_id,originalId,'reapproval retains ID');
    await assert.rejects(pool.query('UPDATE internship_applications SET student_registration_id=$2 WHERE id=$1',[pending.id,'2026/003/999']),/permanent/);
    await assert.rejects(pool.query('UPDATE internship_applications SET reference_code=$2 WHERE id=$1',[pending.id,'OTHER']),/permanent/);
    await assert.rejects(review(pending.id,'bad/code'),/Invalid reference code/);
    const imported = await application({status:'approved',course:c2,code:'CSV'}); const pImported = await profile(imported);
    assert.match(imported.student_registration_id,/^\d{4}\/CSV\/94$/,'approved CSV/direct inserts allocate immediately');
    const legacyRpc = await application({course:c1,college:'College C'});
    await pool.query('SELECT * FROM review_internship_application($1,$2,$3,$4)',[legacyRpc.id,'approved','','x'.repeat(40)]);
    assert.ok((await current(legacyRpc.id)).student_registration_id,'old four-argument RPC also allocates');
    const candidates = await Promise.all(Array.from({length:24},()=>application({course:c1,college:'College C'})));
    const allocated = await Promise.all(candidates.map((a,i)=>review(a.id,i%2?'003':'BATCH')));
    assert.equal(new Set(allocated.map((a)=>suffix(a.student_registration_id).toString())).size,24,'concurrent students use global unique sequence');
    const same = await application({course:c1,college:'College C'});
    const competing = await Promise.all([review(same.id,'ONE'),review(same.id,'TWO')]);
    assert.equal(competing[0].student_registration_id,competing[1].student_registration_id,'concurrent admins cannot renumber one student');
    const client = await pool.connect(); let rolledBack;
    try {
      await client.query('BEGIN');
      rolledBack=(await client.query(`INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_roll_number,contact_number,email_address,course_id,approval_status)
        VALUES('Rollback','F','M','Male','2000-01-01','A','College A','rollback','9999999999','rollback@test.invalid',$1,'approved') RETURNING student_registration_id`,[c1])).rows[0].student_registration_id;
      await client.query('ROLLBACK');
    } finally { client.release(); }
    const afterRollback=await application({status:'approved',course:c1,college:'College C'});
    assert.ok(suffix(afterRollback.student_registration_id)>suffix(rolledBack),'rolled-back numbers are not reused');
    const noClass=await application({status:'approved',course:c3}); await profile(noClass);
    for(const [c,date] of [[c1,'2026-01-01'],[c1,'2026-01-02'],[c2,'2026-01-01']]) await pool.query(`INSERT INTO live_classes(course_id,title,meet_url,starts_at,ends_at,is_published) VALUES($1,'Class','https://meet.google.com/abc-defg-hij',$2::date+interval '10 hours',$2::date+interval '11 hours',true)`,[c,date]);
    const errors=load('lib/learning-errors.ts');
    const reports=load('lib/attendance-report.ts',{'@/lib/db':{getPgPool:()=>pool},'@/lib/lms':{isUuid:(x)=>typeof x==='string'&&/^[0-9a-f-]{36}$/i.test(x)},'@/lib/learning-errors':errors});
    assert.deepEqual(await reports.reportColleges(),['College A','College B','College C']);
    assert.equal(await reports.missingCount(c1,'College A'),2);
    const generated=await reports.generateReports(null,'2026-01-01','2026-01-02',undefined,'new','College A');
    assert.equal(generated.generated,3); assert.equal(generated.skipped.length,1,'college-only generation reports courses without classes');
    const aSheets=await reports.listReports(null,'College A');
    assert.equal(aSheets.length,5); // two historical sheets + three newly generated
    assert.ok(aSheets.some((r)=>r.ref_no===originalId));
    assert.ok(aSheets.some((r)=>r.ref_no===imported.student_registration_id));
    assert.equal((await reports.listReports(c1,'College B')).length,1);
    assert.equal((await reports.setReportsPublished(null,undefined,true,'College A')).updated,5);
    assert.equal((await reports.listReports(c1,'College B'))[0].is_published,false,'college-wide publish must not leak into another college');
    const bSheet=(await reports.listReports(c1,'College B'))[0];
    assert.equal((await reports.setReportsPublished(null,[bSheet.id],true,'College A')).updated,0,'explicit foreign IDs still respect college scope');
    await assert.rejects(reports.generateReports(c1,'2026-01-01','2026-01-02',undefined,'drafts','College A'),/no draft/i);
    await reports.setReportsPublished(c1,undefined,false,'College A');
    const beforeRebuild=(await reports.listReports(c1,'College A')).map((r)=>r.ref_no).sort();
    await reports.generateReports(c1,'2026-01-01','2026-01-02','IGNORED','drafts','College A');
    assert.deepEqual((await reports.listReports(c1,'College A')).map((r)=>r.ref_no).sort(),beforeRebuild,'draft rebuild cannot renumber legacy or new IDs');
    // One student moves courses: a second document may use the same permanent ID.
    await pool.query('UPDATE profiles SET course_id=$2 WHERE id=$1',[pOldest.id,c2]);
    await reports.generateReports(c2,'2026-01-01','2026-01-02',undefined,'new','College A');
    assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM attendance_reports WHERE student_id=$1 AND ref_no=$2',[pOldest.id,(await current(oldest.id)).student_registration_id])).rows[0].n,2);
    await pool.query(migration);
    assert.equal((await current(pending.id)).student_registration_id,originalId,'migration rerun after admissions is safe');
    const consumedWithoutRecord=BigInt((await pool.query("SELECT nextval('student_registration_sequence') AS n")).rows[0].n);
    await pool.query(migration);
    const afterRerun=await application({status:'approved',course:c1,college:'College C'});
    assert.ok(suffix(afterRerun.student_registration_id)>consumedWithoutRecord,'migration reruns must not recycle the last rolled-back/deleted number');
    assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM attendance_reports WHERE student_id=$1',[pImported.id])).rows[0].n,1);
    // Verify both DB adapter paths pass the fifth argument without relying on the UI.
    const realUseLocal=process.env.USE_LOCAL_DB;
    process.env.USE_LOCAL_DB='false';
    let rpcArgs;
    const adapter=load('lib/db.ts',{'@supabase/supabase-js':{createClient:()=>({rpc:async(name,args)=>{rpcArgs={name,args};return{data:[admitted]};}})}});
    assert.equal((await adapter.db.reviewApplication(pending.id,'approved','','hash','REF')).student_registration_id,originalId);
    assert.equal(rpcArgs.args.p_reference_code,'REF');
    if(realUseLocal===undefined)delete process.env.USE_LOCAL_DB;else process.env.USE_LOCAL_DB=realUseLocal;
    const freshSchema=schema+'_fresh';
    await owner.query(`CREATE SCHEMA ${freshSchema}`);
    const fresh=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,options:'-c search_path='+freshSchema});
    try {
      await fresh.query(fs.readFileSync(path.join(root,'schema.sql'),'utf8').replace(/\bpublic\b/g,freshSchema));
      assert.ok((await fresh.query("SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name='internship_applications' AND column_name='student_registration_id'",[freshSchema])).rowCount,'fresh schema includes migration');
    } finally {await fresh.end();await owner.query(`DROP SCHEMA ${freshSchema} CASCADE`);}
    console.log('student registration: backfill, reruns, approval RPCs, CSV/direct imports, immutability, 24-way concurrency, rollback gaps, college/course scopes, publication and stable sheet IDs passed');
  } finally {
    await pool.end(); await owner.query(`DROP SCHEMA ${schema} CASCADE`); await owner.end();
  }
})().catch((e)=>{console.error(e);process.exitCode=1;});
