import { jsPDF } from 'jspdf';
import fs from 'node:fs';
import path from 'node:path';
import type { ApplicationRecord } from '@/lib/db';
import { validLetterDate } from '@/lib/acceptance-settings';

interface TextRun { text: string; bold?: boolean }
interface TextLine { runs: TextRun[]; width: number }
interface LetterParagraph { runs: TextRun[]; gapAfter: number }

/** Wrap using each run's actual font metrics, including long unbroken roll numbers. */
function wrapRuns(doc: jsPDF, runs: TextRun[], maxWidth: number): TextLine[] {
  const lines: TextLine[] = [];
  let line: TextLine = { runs: [], width: 0 };
  let space = false;
  const flush = () => {
    if (line.runs.length) lines.push(line);
    line = { runs: [], width: 0 };
  };
  const append = (text: string, bold: boolean, width: number) => {
    const previous = line.runs[line.runs.length - 1];
    if (previous && !!previous.bold === bold) previous.text += text;
    else line.runs.push({ text, bold });
    line.width += width;
  };
  for (const run of runs) {
    const bold = !!run.bold;
    doc.setFont('times', bold ? 'bold' : 'normal');
    for (const token of run.text.split(/(\s+)/).filter(Boolean)) {
      if (/^\s+$/.test(token)) { space = true; continue; }
      const pieces = doc.getTextWidth(token) > maxWidth
        ? doc.splitTextToSize(token, maxWidth) as string[] : [token];
      for (const [index, piece] of pieces.entries()) {
        if (index > 0) flush();
        const width = doc.getTextWidth(piece);
        const spaceWidth = space && line.runs.length ? doc.getTextWidth(' ') : 0;
        if (line.width + spaceWidth + width > maxWidth) flush();
        if (space && line.runs.length) append(' ', bold, doc.getTextWidth(' '));
        append(piece, bold, width);
        space = false;
      }
    }
  }
  flush();
  return lines;
}

/** Same stored year/admin-code/sequence reference used by attendance sheets. */
export function acceptanceLetterReference(application: ApplicationRecord, attendanceReference: string | null): string | null {
  const reference = attendanceReference ?? application.student_registration_id;
  return typeof reference === 'string' && /^[0-9]{4}\/[A-Za-z0-9-]{1,12}\/[0-9]+$/.test(reference)
    ? reference : null;
}

/** The caller must resolve the official reference; an application UUID is never a substitute. */
export function generateAcceptanceLetterPDF(application: ApplicationRecord, referenceNumber: string): Buffer {
  if (application.approval_status !== 'approved' || !application.id) {
    throw new Error('An approved application is required.');
  }
  if (typeof referenceNumber !== 'string' || acceptanceLetterReference(application, referenceNumber) !== referenceNumber) {
    throw new Error('An official student reference is required.');
  }
  const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  const name = clean(application.student_name);
  const college = clean(application.college_name);
  // This is also the legacy university fallback used in the application view.
  const university = clean(application.university_name || '') || 'Patliputra University';
  if (!name || !college) throw new Error('Student name and college are required.');

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setProperties({ title: 'Internship Acceptance Letter', author: 'Rajtech Technological System (P) Ltd' });
  const background = fs.readFileSync(path.join(process.cwd(), 'public', 'acceptance-letterhead.png'));
  const image = new Uint8Array(background);
  const properties = doc.getImageProperties(image);
  const imageHeight = 210 * properties.height / properties.width;
  // The scan is not A4. Use its original aspect ratio for BOTH the header/logo
  // and seal, adding blank paper between them instead of stretching the image.
  const band = (top: number, height: number, imageTop: number) => {
    doc.saveGraphicsState();
    doc.rect(0, top, 210, height, null);
    doc.clip();
    doc.discardPath();
    doc.addImage(image, 'PNG', 0, imageTop, 210, imageHeight, 'acceptance-pad', 'FAST');
    doc.restoreGraphicsState();
  };
  band(0, 80, 0);
  band(238, 59, 297 - imageHeight);

  // Replace only the preprinted Ref/Date dotted row; leave the supplied pad intact.
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 53, 211, 25, 'F');
  doc.setTextColor(0, 0, 0);
  doc.setFont('times', 'bold');
  doc.setFontSize(10);
  doc.text(`Ref: ${referenceNumber}`, 9, 71);
  // Approval date is stable across downloads. Legacy approvals without a timestamp
  // use the date of issue, never the original (pre-approval) submission date.
  const issuedAt = application.reviewed_at ? new Date(application.reviewed_at) : new Date();
  if (Number.isNaN(issuedAt.getTime())) throw new Error('Invalid approval date.');
  if (application.acceptance_letter_date && !validLetterDate(application.acceptance_letter_date)) {
    throw new Error('Invalid acceptance letter date.');
  }
  const date = application.acceptance_letter_date
    ? application.acceptance_letter_date.split('-').reverse().join('/')
    : issuedAt.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' });
  doc.text(`Date: ${date}`, 201, 71, { align: 'right' });

  const registration = clean(application.university_registration_number || '');
  const rollNumber = clean(application.university_roll_number || '');
  const studentNumber = (label: string, value: string): LetterParagraph => ({
    runs: [{ text: label }, { text: value, bold: true }], gapAfter: 2,
  });
  const paragraphs: LetterParagraph[] = [
    { runs: [{ text: 'To' }], gapAfter: 2 },
    { runs: [{ text: name, bold: true }], gapAfter: 2 },
    { runs: [{ text: college, bold: true }], gapAfter: 3 },
    ...(registration ? [studentNumber('University Registration No.: ', registration)] : []),
    ...(rollNumber ? [studentNumber('University Roll No.: ', rollNumber)] : []),
    { runs: [{ text: 'Dear Candidate,' }], gapAfter: 6 },
    { runs: [
      { text: 'We are pleased to ' },
      { text: 'accept your application and offer you internship', bold: true },
      { text: ' at our organization. Our organization satisfies all the requirements as provided in the Internship Guidelines of ' },
      { text: university, bold: true },
      { text: ' for Undergraduate Programmes.' },
    ], gapAfter: 6 },
    { runs: [{ text: 'We appreciate your interest in our organization.' }], gapAfter: 8 },
    { runs: [{ text: 'Thank you.' }], gapAfter: 0 },
  ];
  doc.setFont('times', 'bold');
  doc.setFontSize(14);
  doc.text('INTERNSHIP ACCEPTANCE LETTER', 105, 87, { align: 'center' });

  // Measure bold and regular text together. Reserve the bottom of the page for
  // the supplied stamp/signature; never truncate a student's college or numbers.
  let lines: TextLine[][] = [];
  let fontSize = 12;
  const lineHeight = 6;
  const bodyTop = 101;
  for (; fontSize >= 9; fontSize--) {
    doc.setFontSize(fontSize);
    lines = paragraphs.map(({ runs }) => wrapRuns(doc, runs, 174));
    const height = lines.reduce((sum, paragraph, index) =>
      sum + paragraph.length * lineHeight + paragraphs[index].gapAfter, 0);
    if (bodyTop + height <= 232) break;
  }
  if (fontSize < 9) throw new Error('Application details are too long for the letter.');
  let y = bodyTop;
  for (const [index, paragraph] of lines.entries()) {
    for (const line of paragraph) {
      let x = 18;
      for (const run of line.runs) {
        doc.setFont('times', run.bold ? 'bold' : 'normal');
        doc.text(run.text, x, y);
        x += doc.getTextWidth(run.text);
      }
      y += lineHeight;
    }
    y += paragraphs[index].gapAfter;
  }
  return Buffer.from(doc.output('arraybuffer'));
}
