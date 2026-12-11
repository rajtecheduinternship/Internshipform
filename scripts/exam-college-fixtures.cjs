/* eslint-disable @typescript-eslint/no-require-imports */
// Only used inside randomly named, disposable test schemas.
const fs = require('node:fs'); const path = require('node:path');
async function examCollegeFixtures(pool, root) {
  await pool.query(fs.readFileSync(path.join(root, 'migrations/024_college_wise_exams.sql'), 'utf8'));
  await pool.query("ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS approval_status TEXT DEFAULT 'approved'");
  for (const p of (await pool.query("SELECT * FROM profiles WHERE role='student' AND application_id IS NULL")).rows) {
    const app = (await pool.query(`INSERT INTO internship_applications(student_name,father_name,mother_name,gender,date_of_birth,address,college_name,university_roll_number,contact_number,email_address,approval_status)
      VALUES($1,'Father','Mother','Other','2000-01-01','Test','Test College',$2,$3,$4,'approved') RETURNING id`, [p.full_name, p.id, p.phone, p.email])).rows[0].id;
    await pool.query('UPDATE profiles SET application_id=$1 WHERE id=$2', [app, p.id]);
  }
}
module.exports = { examCollegeFixtures };
