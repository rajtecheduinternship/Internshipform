import JSZip from 'jszip';

/** XLSX data exports use explicit string cells, never formulas from submitted text. */
export type AttendanceExportRow = Record<string, string | number | null>;
const columns: [key: string, label: string, width: number, percent?: boolean][] = [
  ['student_registration_id', 'Student ID', 22], ['ref_no', 'Reference ID', 22],
  ['student_name', 'Student name', 30], ['college', 'College', 35], ['course_title', 'Course', 35],
  ['father_name', "Father's name", 26], ['mother_name', "Mother's name", 26], ['gender', 'Gender', 13],
  ['date_of_birth', 'Date of birth', 17], ['university', 'University', 30],
  ['roll_number', 'University / college roll number', 25], ['registration_number', 'University registration number', 25],
  ['class_roll_no', 'Class roll number', 19], ['honours_subject', 'Honours subject', 26], ['semester', 'Semester', 20],
  ['email', 'Email', 35], ['phone', 'Mobile number', 19], ['whatsapp_number', 'WhatsApp number', 19], ['address', 'Address', 55],
  ['approval_status', 'Admission status', 19], ['registered_at', 'Registered at (IST)', 28],
  ['start_date', 'Internship start date', 21], ['end_date', 'Internship end date', 21], ['total_days', 'Class days', 16],
  ['recorded_present', 'Recorded present days', 23], ['recorded_percent', 'Recorded attendance %', 23, true],
  ['sheet_present', 'Sheet present days', 21], ['sheet_percent', 'Sheet attendance %', 22, true],
  ['unmarked_days', 'Unmarked days', 18], ['topped_up_days', 'Days raised to Present', 24],
  ['published_at', 'Published at (IST)', 28], ['report_id', 'Attendance report ID', 40], ['student_id', 'Student account ID', 40],
];
const xml = (value: unknown) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
function col(index: number) {
  let s = '';
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
  return s;
}
function cell(ref: string, value: unknown, style: number) {
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
}
function sheet(name: string, rows: AttendanceExportRow[], note: string, active: boolean) {
  const lastCol = col(columns.length - 1), end = Math.max(7, rows.length + 6);
  const body = rows.map((row, i) => {
    const height = Math.min(200, Math.max(28, ...columns.map(([key, , width]) =>
      String(row[key] ?? '').split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / (width * 0.85))), 0) * 14 + 6)));
    return `<row r="${i + 7}" ht="${height}" customHeight="1">${columns.map(([key, , , percent], j) =>
      cell(`${col(j)}${i + 7}`, row[key], percent ? (i % 2 ? 5 : 4) : (i % 2 ? 3 : 0))).join('')}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:${lastCol}${end}"/><sheetViews><sheetView workbookViewId="0" tabSelected="${active ? 1 : 0}"><pane xSplit="2" ySplit="6" topLeftCell="C7" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="28"/><cols>${columns.map(([, , width], i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>
<sheetData><row r="2" ht="26" customHeight="1">${cell('A2', name, 1)}</row><row r="3" ht="32" customHeight="1">${cell('A3', note, 6)}</row>
<row r="4">${cell('A4', 'Sheet records', 6)}${cell('B4', rows.length, 0)}${cell('D4', 'One row per published student/course attendance sheet. Snapshot values; IST timestamps.', 6)}</row>
<row r="6" ht="36" customHeight="1">${columns.map(([, label], i) => cell(`${col(i)}6`, label, 2)).join('')}</row>${body}</sheetData>
<autoFilter ref="A6:${lastCol}${end}"/><mergeCells count="3"><mergeCell ref="A2:L2"/><mergeCell ref="A3:L3"/><mergeCell ref="D4:L4"/></mergeCells>
<pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
</worksheet>`;
}
const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>
<fonts count="4"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/><color rgb="FF173D54"/></font><font><b/><sz val="10"/><name val="Arial"/><color rgb="FFFFFFFF"/></font><font><sz val="10"/><name val="Arial"/><color rgb="FF526373"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF173D54"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0F5F7"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7">${[[0,0,0],[0,1,0],[0,2,2],[0,0,3],[164,0,0],[164,0,3],[0,3,0]].map(([numFmtId,fontId,fillId]) => `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyAlignment="1" applyFont="1" applyFill="1" applyNumberFormat="1"><alignment vertical="top" wrapText="1"/></xf>`).join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export async function buildAttendanceWorkbook(overall: AttendanceExportRow[], newlyPublished: AttendanceExportRow[], note: string) {
  const zip = new JSZip(), active = newlyPublished.length ? 1 : 0;
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${[1,2].map(i => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="${active}"/></bookViews><sheets><sheet name="Overall published" sheetId="1" r:id="rId1"/><sheet name="Newly published" sheetId="2" r:id="rId2"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[1,2].map(i => `<Relationship Id="rId${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file('xl/styles.xml', styles);
  zip.file('xl/worksheets/sheet1.xml', sheet('Overall published', overall, note, active === 0));
  zip.file('xl/worksheets/sheet2.xml', sheet('Newly published', newlyPublished, `${note} | Only this publication batch; previously published sheets are excluded.`, active === 1));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
