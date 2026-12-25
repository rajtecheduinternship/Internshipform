import { jsPDF } from 'jspdf';
import { LETTERHEAD, SEAL } from '@/lib/attendance-assets';
import type { SheetReport } from '@/lib/attendance-report';

/** DD/MM/YYYY. Plain 'YYYY-MM-DD' strings are used as-is; timestamps are shown as the date in India. */
const dmy = (value: string | Date) => {
  const iso = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`;
};
/** Daily internship timing printed against every day attended (4 hours 30 minutes). */
const CLASS_TIME = '1:30 PM - 6:00 PM';
const HOURS_PER_DAY = 4.5;

/** The dates that fit in the course hours: the sheet stops at the day attendance reaches them (90 hours = 20 days present). */
export function rowsWithinHours<T extends { status: string }>(rows: T[], hours: number): T[] {
  let left = Math.ceil(hours / HOURS_PER_DAY);
  const end = rows.findIndex((row) => row.status === 'Present' && --left === 0);
  return end < 0 ? rows : rows.slice(0, end + 1);
}
type Word = { text: string; bold: boolean; width: number };

/** Builds the "Internship Attendance Sheet" on the company letterhead. All values come from the stored report snapshot. */
export function generateAttendancePDF(report: SheetReport): Buffer {
  const d = report.details;
  const rows = rowsWithinHours(d.rows, d.hours);
  // If later dates were left off, the completion period ends on the last date listed.
  const endDate = rows.length < d.rows.length ? rows[rows.length - 1].date : report.end_date;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, left = 18, right = 192, rowH = 6.4;
  const female = d.gender.toLowerCase().startsWith('f'), male = d.gender.toLowerCase().startsWith('m');
  const title = female ? 'Ms.' : male ? 'Mr.' : 'Mr./Ms.';
  const poss = female ? 'her' : male ? 'his' : 'his/her';

  // Letterhead: keep its true aspect ratio (it is not A4-shaped) and write Ref / Date over its dotted lines.
  const headH = W * LETTERHEAD.height / LETTERHEAD.width;
  doc.addImage(LETTERHEAD.data, 'JPEG', 0, 0, W, headH);
  doc.setFont('times', 'bold'); doc.setFontSize(12);
  doc.text(report.ref_no, 22, headH - 5.4);
  doc.text(dmy(report.generated_at), 177, headH - 5.4);

  // A number the student never gave is left off the sheet, not printed as "N/A".
  const given = (v: string) => /^(n\.?\/?a\.?|nil|none|-*)$/i.test(v.trim()) ? '' : v.trim();
  const numbers = [['University Registration Number', given(d.registration_number)], ['University Roll Number', given(d.roll_number)]]
    .filter(([, value]) => value).map(([label, value]) => `${label} **${value}**`).join(' , ');
  const text = [
    `This is to formally acknowledge that ${title} **${d.student_name.toUpperCase()}**${numbers ? ` bearing ${numbers}` : ''}`,
    `from **${(d.college || 'N/A').toUpperCase()}** ,${d.university ? ` under **${d.university}**,` : ''} has successfully completed on **${dmy(report.start_date)} to ${dmy(endDate)} , ${d.hours} hours Duration** ${poss} internship program at **Rajtech Technological System (P) Ltd.**`,
  ].join(' ');

  // Justified paragraph with inline bold.
  const fontSize = 13; doc.setFontSize(fontSize);
  const space = (b: boolean) => { doc.setFont('times', b ? 'bold' : 'normal'); return doc.getTextWidth(' '); };
  const words: Word[] = [];
  for (const chunk of text.split(/(\*\*.*?\*\*)/g)) {
    if (!chunk) continue;
    const bold = chunk.startsWith('**'); doc.setFont('times', bold ? 'bold' : 'normal');
    for (const w of (bold ? chunk.slice(2, -2) : chunk).split(/\s+/).filter(Boolean)) words.push({ text: w, bold, width: doc.getTextWidth(w) });
  }
  const lines: Word[][] = []; let cur: Word[] = [], curW = 0; const maxW = right - left;
  for (const w of words) {
    const gap = cur.length ? space(w.bold) : 0;
    if (cur.length && curW + gap + w.width > maxW) { lines.push(cur); cur = []; curW = 0; }
    curW += (cur.length ? space(w.bold) : 0) + w.width; cur.push(w);
  }
  if (cur.length) lines.push(cur);
  let y = headH + 14;
  lines.forEach((line, i) => {
    const last = i === lines.length - 1;
    const natural = line.reduce((n, w) => n + w.width, 0);
    const gap = !last && line.length > 1 ? (maxW - natural) / (line.length - 1) : space(true);
    let x = left;
    for (const w of line) { doc.setFont('times', w.bold ? 'bold' : 'normal'); doc.text(w.text, x, y); x += w.width + gap; }
    y += 8.2;
  });

  // Table with its title row. The sheet is always one page: the student signature and the seal share a band
  // under the table, rows shrink to fit, and long ranges are split into side-by-side columns.
  const sealW = 46, sealH = sealW * SEAL.height / SEAL.width, signH = sealH + 8;
  const bottom = 290, titleH = rowH + 0.6, minRowH = 4.6;
  const top = y + 3, room = bottom - top - titleH - signH; // for the column headings and rows
  const n = rows.length;
  let columns = 1;
  while (columns < 3 && room / (Math.ceil(n / columns) + 1) < minRowH) columns++;
  const perColumn = Math.ceil(n / columns);
  const h = Math.min(rowH, room / (perColumn + 1));
  const gapX = 4, base = [30, 20, 42, 28], baseW = base.reduce((a, b) => a + b, 0);
  const tw = columns === 1 ? 140 : (right - left - gapX * (columns - 1)) / columns;
  const tx = columns === 1 ? (W - tw) / 2 : left;
  const cols = base.map((w) => w * tw / baseW);
  const tableW = columns * tw + gapX * (columns - 1);
  const size = Math.min(11.5, h * 2.1, tw * 0.22);

  doc.setLineWidth(0.25);
  doc.rect(tx, top, tableW, titleH); doc.setFont('times', 'bold'); doc.setFontSize(13);
  doc.text('Internship Attendance Sheet', tx + tableW / 2, top + rowH - 1.5, { align: 'center' });
  const tableRow = (values: string[], x: number, rowTop: number, bold = false) => {
    doc.setFont('times', bold ? 'bold' : 'normal');
    values.forEach((v, i) => {
      doc.setFontSize(size);
      doc.rect(x, rowTop, cols[i], h);
      const width = doc.getTextWidth(v), max = cols[i] - 1.2; // narrow columns: shrink to stay inside the cell
      if (width > max) doc.setFontSize(size * max / width);
      doc.text(v, x + cols[i] / 2, rowTop + h / 2, { align: 'center', baseline: 'middle' });
      x += cols[i];
    });
  };
  for (let c = 0; c < columns; c++) {
    const x = tx + c * (tw + gapX);
    tableRow(['Date', 'Days', 'Time', 'Attendance'], x, top + titleH, true);
    rows.slice(c * perColumn, (c + 1) * perColumn).forEach((row, i) =>
      tableRow([dmy(row.date), `Day-${row.day}`, row.status === 'Present' ? CLASS_TIME : '-', row.status], x, top + titleH + (i + 1) * h));
  }
  const tableEnd = top + titleH + (perColumn + 1) * h;

  // Left: blank line the student signs on the printout. Right: seal + signature label.
  const sy = Math.min(tableEnd + 0.5, bottom - signH + 1), labelY = sy + sealH + 6;
  doc.addImage(SEAL.data, 'JPEG', 140, sy, sealW, sealH);
  doc.setFont('times', 'normal'); doc.setFontSize(13);
  doc.line(left, labelY - 6, left + 58, labelY - 6);
  doc.text("Student's Signature", left + 29, labelY, { align: 'center' });
  doc.text('Signature & Seal', 143, labelY);
  return Buffer.from(doc.output('arraybuffer'));
}
