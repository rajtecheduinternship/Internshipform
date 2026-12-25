'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { useCopy } from '@/components/help/i18n';
import { classTime } from '@/lib/class-calendar';
import type { ReportSummary } from '@/lib/attendance-report';
import type { PublicationSummary } from '@/lib/attendance-publication';
type PublishRequest = { course_id: string | null; college: string; ids?: string[]; request_id: string };
async function downloadWorkbook(url: string, body?: PublishRequest) {
  const response = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  if (!response.ok) { const error = await response.json().catch(() => ({})); throw Object.assign(new Error(error.error || 'Could not download the workbook. Retry or use Recent publication exports.'), { httpStatus: response.status }); }
  if (!response.headers.get('Content-Type')?.includes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) throw new Error('The server did not return an Excel workbook. Refresh and retry, or use Recent publication exports.');
  const blob = await response.blob();
  const href = URL.createObjectURL(blob), anchor = document.createElement('a');
  anchor.href = href; anchor.download = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || 'Attendance.xlsx';
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
  return { newly: Number(response.headers.get('X-Newly-Published') || 0), overall: Number(response.headers.get('X-Overall-Published') || 0) };
}

type Course = { id: string; title: string };
type Range = { first: string | null; last: string | null; days: number };
/** Generate, review and publish each student's attendance sheet for a course, one by one or all at once. */
export default function AttendanceSheets() {
  const t = useCopy();
  const [courses, setCourses] = useState<Course[]>([]); const [courseId, setCourse] = useState('');
  const [reports, setReports] = useState<ReportSummary[]>([]); const [range, setRange] = useState<Range | null>(null);
  const [start, setStart] = useState(''); const [end, setEnd] = useState('');
  const [missing, setMissing] = useState(0);
  const [history, setHistory] = useState<PublicationSummary[]>([]);
  const [pendingPublish, setPendingPublish] = useState<PublishRequest | null>(null);
  const [status, setStatus] = useState<'all' | 'drafts' | 'published'>('all');
  const [loading, setLoading] = useState(false);
  const requestVersion = useRef(0);
  const [colleges, setColleges] = useState<string[]>([]); const [college, setCollege] = useState('');
  const [picked, setPicked] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const [error, setError] = useState(''); const [message, setMessage] = useState('');
  useEffect(() => { void api<{ courses: Course[] }>('/api/admin/courses').then((d) => setCourses(d.courses)).catch((e) => setError(e.message)); }, []);
  useEffect(() => { void api<{ colleges: string[] }>('/api/admin/attendance-reports/colleges').then((d) => setColleges(d.colleges)).catch((e) => setError(e.message)); }, []);
  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    if (!college) { setReports([]); setHistory([]); setRange(null); setPicked([]); setLoading(false); return; }
    setLoading(true);
    try {
      const params = new URLSearchParams({ college, ...(courseId ? { course_id: courseId } : {}) });
    const [d, h] = await Promise.all([
      api<{ reports: ReportSummary[]; range: Range; missing: number }>(`/api/admin/attendance-reports?${params}`),
      api<{ exports: PublicationSummary[] }>(`/api/admin/attendance-reports/export?${params}&history=1`),
    ]);
    if (version !== requestVersion.current) return;
    setHistory(h.exports);
    setReports(d.reports); setRange(d.range); setPicked([]);
    setMissing(d.missing);
    setStart((v) => v || d.range.first || ''); setEnd((v) => v || d.range.last || '');
    } finally { if (version === requestVersion.current) setLoading(false); }
  }, [courseId, college]);
  useEffect(() => { void load().catch((e) => setError(e.message)); }, [load]);
  async function run(fn: () => Promise<string>) {
    setBusy(true); setError(''); setMessage('');
    try { setMessage(await fn()); await load(); } catch (e) { setError((e as Error).message); await load().catch(() => {}); } finally { setBusy(false); }
  }
  const generate = (mode: 'new' | 'drafts') => run(async () => {
    const r = await api<{ generated: number; kept: number; class_days: number; skipped: string[] }>('/api/admin/attendance-reports', 'POST', { course_id: courseId || null, college, start_date: start, end_date: end, mode });

    return `${r.generated} ${t('sheets generated from', 'शीट बनीं,')} ${r.class_days} ${t('class days.', 'कक्षा-दिनों से।')}${r.kept ? ` ${r.kept} ${t('existing sheets were left unchanged.', 'मौजूदा शीट जस की तस रहीं।')}` : ''} ${t('Review, then publish.', 'जाँचें, फिर प्रकाशित करें।')} ${r.skipped.length ? `${t('Skipped courses', 'छोड़े गए कोर्स')}: ${r.skipped.join('; ')}` : ''}`;
  });
  const publishNew = (ids?: string[], retry?: PublishRequest) => run(async () => {
    const request = retry || { course_id: courseId || null, college, ids, request_id: crypto.randomUUID() };
    setPendingPublish(request);
    let result;
    try { result = await downloadWorkbook('/api/admin/attendance-reports/export', request); }
    catch (error) { const status = (error as Error & { httpStatus?: number }).httpStatus; if (status && status >= 400 && status < 500 && ![408, 429].includes(status)) setPendingPublish(null); throw error; }
    setPendingPublish(null);
    return t(`${result.newly} new sheets published. ${result.overall} sheets are now published in this selection. Excel downloaded with Overall published and Newly published tabs.`, `${result.newly} नई शीट प्रकाशित हुईं। इस चयन में कुल ${result.overall} प्रकाशित शीट हैं। दोनों टैब वाली Excel डाउनलोड हुई।`);
  });
  const hide = (ids: string[]) => run(async () => {
    const result = await api<{ updated: number }>('/api/admin/attendance-reports', 'PATCH', { course_id: courseId || null, college, ids, is_published: false });
    return t(`${result.updated} sheets hidden.`, `${result.updated} शीट छिपाई गईं।`);
  });
  const exportOverall = () => run(async () => {
    await downloadWorkbook(`/api/admin/attendance-reports/export?${new URLSearchParams({ college, ...(courseId ? { course_id: courseId } : {}) })}`);
    return t('Overall Excel downloaded. No publication states changed.', 'कुल प्रकाशित शीट की Excel डाउनलोड हुई। किसी छात्र की स्थिति नहीं बदली।');
  });
  const downloadBatch = (id: string) => run(async () => {
    await downloadWorkbook(`/api/admin/attendance-reports/export?batch_id=${id}`);
    if (pendingPublish?.request_id === id) setPendingPublish(null);
    return t('Original publication workbook downloaded again. No students were republished.', 'उसी बैच की Excel फिर डाउनलोड हुई। कोई छात्र दोबारा प्रकाशित नहीं हुआ।');
  });
  const drafts = reports.filter((r) => !r.is_published).length;
  const published = reports.length - drafts;
  const shown = reports.filter(r => status === 'all' || (status === 'published' ? r.is_published : !r.is_published));
  const pickedDrafts = reports.filter(r => picked.includes(r.id) && !r.is_published).length;
  const flagged = reports.filter((r) => r.topped_up_days > 0 || r.missing_registration).length;
  const toggle = (id: string) => setPicked((p) => p.includes(id) ? p.filter((x) => x !== id) : [...p, id]);
  return <div className="max-w-5xl mx-auto p-4 space-y-5">
    {loading && <p role="status">{t('Loading sheets…', 'शीट लोड हो रही हैं…')}</p>}
    {error && <p role="alert" className="ui-card ui-card-pad">{error}</p>}{message && <p role="status">{message}</p>}
    {pendingPublish && <div role="note" className="ui-card ui-card-pad space-y-2"><p>{t(`A publication download for ${pendingPublish.college} may need recovery. Retry safely, or use its saved entry in Recent publication exports.`, `${pendingPublish.college} की डाउनलोड अधूरी हो सकती है। सुरक्षित दोबारा कोशिश करें या पुराने एक्सपोर्ट से डाउनलोड करें।`)}</p><button className="ui-btn" disabled={busy || loading} onClick={() => publishNew(undefined, pendingPublish)}>{t('Retry publish & download', 'प्रकाशित करें और डाउनलोड फिर कोशिश करें')}</button></div>}
    <section className="ui-card ui-card-pad space-y-4">
      <label className="block">{t('College', 'कॉलेज')}<select aria-label={t('College', 'कॉलेज')} className="ui-field" disabled={busy || loading} value={college} onChange={(e) => { setCollege(e.target.value); setCourse(''); setRange(null); setMissing(0); setReports([]); setHistory([]); setPicked([]); setStatus('all'); setStart(''); setEnd(''); setMessage(''); setError(''); }}><option value="">{t('Choose college', 'कॉलेज चुनें')}</option>{colleges.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
      <label className="block">{t('Course', 'कोर्स')}<select aria-label={t('Course', 'कोर्स')} className="ui-field" disabled={busy || loading || !college} value={courseId} onChange={(e) => { setCourse(e.target.value); setReports([]); setHistory([]); setPicked([]); setStatus('all'); setRange(null); setMissing(0); setStart(''); setEnd(''); setMessage(''); setError(''); }}><option value="">{t('All courses in this college', 'इस कॉलेज के सभी कोर्स')}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
      {college && <>
        <p className="ui-muted">{range?.days ? `${t('Class days held so far', 'अब तक की कक्षाएँ')}: ${range.days} (${range.first} → ${range.last}).` : t('No published class has taken place on this course yet.', 'इस कोर्स की कोई प्रकाशित कक्षा अभी तक नहीं हुई।')}</p>
        <div className="grid sm:grid-cols-2 gap-4"><label>{t('Internship start date', 'इंटर्नशिप शुरू होने की तारीख')}<input type="date" className="ui-field" value={start} onChange={(e) => setStart(e.target.value)} /></label><label>{t('Internship end date', 'इंटर्नशिप समाप्त होने की तारीख')}<input type="date" className="ui-field" value={end} onChange={(e) => setEnd(e.target.value)} /></label></div>
        <p className="ui-muted">{t('Sheets use the permanent student ID assigned at approval. Generating or rebuilding a sheet never issues or changes an ID.', 'शीट में मंज़ूरी पर मिली स्थायी छात्र आईडी इस्तेमाल होगी। शीट बनाने से आईडी नहीं बदलती।')}</p>
        <div className="flex flex-wrap gap-2">
          <button className="ui-btn ui-btn-primary" disabled={busy || loading || !start || !end || !range?.days || !missing} onClick={() => generate('new')}>{t('Generate sheets for students without one', 'बिना शीट वाले छात्रों की शीट बनाएँ')} ({missing})</button>
          <button className="ui-btn" disabled={busy || loading || !start || !end || !range?.days || !reports.some((r) => !r.is_published)} onClick={() => window.confirm(t('Rebuild every DRAFT sheet using these dates? Published sheets are not touched.', 'इन तारीखों से सभी ड्राफ्ट शीट दोबारा बनाएँ? प्रकाशित शीट नहीं बदलेंगी।')) && generate('drafts')}>{t('Rebuild draft sheets', 'ड्राफ्ट शीट दोबारा बनाएँ')}</button>
        </div>
        <p className="ui-muted">{t('Published sheets are never changed by generating. To redo one, hide it first, then rebuild drafts. College and course filters apply to generation and publishing. Student IDs never change.', 'प्रकाशित शीट नहीं बदलती। दोबारा बनाने के लिए पहले छिपाएँ। कॉलेज और कोर्स के फ़िल्टर बनाने और प्रकाशित करने दोनों पर लागू हैं। छात्र आईडी नहीं बदलती।')}</p>
      </>}
    </section>
    {college && <section className="space-y-3">
      <div className="ui-card ui-card-pad space-y-4">
        <h2 className="ui-h2">{t('College publication', 'कॉलेज की शीट प्रकाशित करें')}</h2>
        <p className="font-semibold" role="status">{published} {t('already published', 'पहले से प्रकाशित')} · {drafts} {t('drafts waiting', 'ड्राफ्ट बाकी')} · {missing} {t('students without sheets', 'छात्रों की शीट बाकी')}</p>
        <p className="ui-muted">{t('Only new draft sheets are published. Previously published students stay published and are excluded from Newly published. Leave Course on All courses to publish for the entire college. Each Excel has Overall published and Newly published tabs, with student/reference IDs and student details.', 'केवल नए ड्राफ्ट प्रकाशित होंगे। पुराने छात्र प्रकाशित रहेंगे और नए बैच में नहीं आएँगे। पूरे कॉलेज के लिए सभी कोर्स चुनें। Excel में कुल और नए प्रकाशित छात्रों के टैब, आईडी और जानकारी होंगी।')}</p>
        <div className="flex flex-wrap gap-2">
          <button className="ui-btn ui-btn-primary" disabled={busy || loading || !drafts} onClick={() => window.confirm(t(`Publish ${drafts} new draft sheets for ${college}${courseId ? ' in the selected course' : ' across all courses'} and download Excel? ${published} already published sheets will stay unchanged.`, `${college} की ${drafts} नई शीट प्रकाशित करके Excel डाउनलोड करें? पहले से प्रकाशित ${published} शीट नहीं बदलेंगी।`)) && publishNew()}>{t('Publish new & download Excel', 'नई शीट प्रकाशित करें और Excel डाउनलोड करें')} ({drafts})</button>
          <button className="ui-btn" disabled={busy || loading || !pickedDrafts} onClick={() => publishNew(picked)}>{t('Publish selected & download Excel', 'चुनी नई शीट प्रकाशित करें और Excel डाउनलोड करें')} ({pickedDrafts})</button>
          <button className="ui-btn" disabled={busy || loading} onClick={exportOverall}>{t('Download overall Excel', 'कुल प्रकाशित की Excel डाउनलोड करें')}</button>
          <button className="ui-btn" disabled={busy || loading || !picked.length} onClick={() => hide(picked)}>{t('Hide selected', 'चुनी हुई छिपाएँ')}</button>
        </div>
        <label className="block">{t('Show sheets', 'शीट दिखाएँ')}<select aria-label={t('Show sheets', 'शीट दिखाएँ')} className="ui-field" disabled={busy || loading} value={status} onChange={e => { setStatus(e.target.value as typeof status); setPicked([]); }}><option value="all">{t('All sheets', 'सभी शीट')}</option><option value="drafts">{t('New drafts only', 'केवल नए ड्राफ्ट')}</option><option value="published">{t('Already published only', 'केवल पहले से प्रकाशित')}</option></select></label>
      </div>
      {!!history.length && <div className="ui-card ui-card-pad space-y-3"><h3 className="ui-h2">{t('Recent publication exports', 'हाल में प्रकाशित बैच की Excel')}</h3><p className="ui-muted">{t('Original snapshots for this exact college/course selection. Re-downloading never republishes students.', 'इस कॉलेज और कोर्स के मूल बैच। फिर डाउनलोड करने से छात्र दोबारा प्रकाशित नहीं होते।')}</p><ul className="space-y-2">{history.map(batch => <li key={batch.id} className="flex flex-wrap justify-between items-center gap-2"><span>{classTime(String(batch.created_at))} IST · {batch.new_count} {t('new', 'नए')} · {batch.overall_count} {t('overall at that time', 'उस समय कुल')}</span><button className="ui-btn ui-btn-sm" disabled={busy || loading} onClick={() => downloadBatch(batch.id)}>{t('Download this batch', 'इस बैच की Excel डाउनलोड करें')}</button></li>)}</ul></div>}
      <h3 className="ui-h2">{shown.length} {t('sheets shown', 'शीट दिखाई गईं')}</h3>
      {!!flagged && <p className="ui-card ui-card-pad" role="note">{flagged} {t('sheet(s) need a look: either attendance was raised to reach 90% or the course hours, or the student has no registration number on file (that line is left off the sheet).', 'शीट देखने लायक हैं: या तो 90% या कोर्स के घंटे पूरे करने के लिए उपस्थिति बढ़ाई गई, या छात्र का पंजीकरण नंबर दर्ज नहीं है (शीट पर वह पंक्ति नहीं छपेगी)।')}</p>}
      {!shown.length && <p className="ui-muted">{t('No sheets match this status filter.', 'इस स्थिति में कोई शीट नहीं है।')}</p>}
      <ul className="space-y-2">{shown.map((r) => <li key={r.id} className="ui-card ui-card-pad flex flex-wrap gap-3 items-center justify-between">
        <label className="flex gap-3 items-start min-w-0"><input type="checkbox" checked={picked.includes(r.id)} onChange={() => toggle(r.id)} /><span className="min-w-0 break-words"><strong>{r.student_name}</strong> · {r.ref_no}<br /><span className="ui-muted">{t('Recorded', 'दर्ज')} {r.recorded_percent}% → {t('Sheet', 'शीट')} {r.sheet_percent}% · {r.start_date} → {r.end_date} · {r.total_days} {t('days', 'दिन')}{r.unmarked_days ? ` · ${r.unmarked_days} ${t('unmarked', 'अचिह्नित')}` : ''}{r.topped_up_days ? ` · ${r.topped_up_days} ${t('days raised to Present', 'दिन उपस्थित किए गए')}` : ''}{r.missing_registration ? ` · ${t('no registration no.', 'पंजीकरण नंबर नहीं')}` : ''}</span><br /><span>{r.is_published ? `${t('Published', 'प्रकाशित')} · ${r.published_at ? classTime(r.published_at) + ' IST' : ''}` : t('Draft', 'ड्राफ्ट')}</span></span></label>
        <div className="flex flex-wrap gap-2"><a className="ui-btn ui-btn-sm" target="_blank" rel="noopener noreferrer" href={`/api/admin/attendance-reports/${r.id}/pdf`}>{t('Preview PDF', 'PDF देखें')}</a><button className="ui-btn ui-btn-sm" disabled={busy || loading} onClick={() => r.is_published ? hide([r.id]) : publishNew([r.id])}>{r.is_published ? t('Hide', 'छिपाएँ') : t('Publish & download Excel', 'प्रकाशित करें और Excel डाउनलोड करें')}</button></div>
      </li>)}</ul>
    </section>}
  </div>;
}
