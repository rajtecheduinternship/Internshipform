/* eslint-disable @typescript-eslint/no-require-imports -- Local PDF preview uses the production TypeScript generator. */
// Usage: node scripts/generate-acceptance-letter-sample.cjs [output.pdf]
// Student name/numbers/reference are illustrative; the college comes from the form's list.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { jsPDF } = require('jspdf');

class SamplePDF extends jsPDF {
  constructor(options) {
    super(options);
    const output = this.output;
    this.output = (...args) => {
      this.setFont('times', 'normal');
      this.setFontSize(8);
      this.setTextColor(100, 100, 100);
      this.text('SAMPLE - Illustrative student details. Not an issued acceptance letter.', 105, 289, { align: 'center' });
      return output.apply(this, args);
    };
  }
}

const settingsModule = { exports: {} };
new Function('module', 'exports', ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/acceptance-settings.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText)(settingsModule, settingsModule.exports);
const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/acceptance-letter.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;
const mod = { exports: {} };
new Function('require', 'module', 'exports', compiled)(
  (name) => name === 'jspdf' ? { jsPDF: SamplePDF } : name === '@/lib/acceptance-settings' ? settingsModule.exports : require(name), mod, mod.exports,
);
const application = {
  id: '92e615d0-a5b7-4b3f-a817-36e1c5306b64',
  approval_status: 'approved',
  student_name: 'Aditya Kumar Singh',
  college_name: 'Bansopan Ram Bahadur Singh Yadav College, Kanhauli, Patna',
  university_name: 'Patliputra University',
  university_roll_number: '232130405017',
  university_registration_number: '231410012345',
  reviewed_at: '2026-12-07T09:00:00+05:30',
  acceptance_letter_date: '2026-12-05',
};
const destination = path.resolve(process.argv[2] || 'output/pdf/rts-acceptance-letter-sample.pdf');
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, mod.exports.generateAcceptanceLetterPDF(application, '2026/003/17'));
console.log(`Saved illustrative sample: ${destination}`);
