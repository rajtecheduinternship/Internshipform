'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { useCopy } from '@/components/help/i18n';
import { classDay, classInput, classInstant, classTime } from '@/lib/class-calendar';
import type { LiveClass } from '@/lib/live-classes';
import ClassAttendance from './ClassAttendance';
import EditorDrawer from './EditorDrawer';
import { useAdminDraft } from './UnsavedChanges';
import ClassCalendar from '@/components/classes/ClassCalendar';
import ClassGroupCard, { groupClasses } from '@/components/classes/ClassGroup';
type Course = { id: string; title: string };
type Module = Course & { courses: Course[]; is_mandatory: boolean };
const empty = { college_name: '', additional_colleges: [] as string[], course_id: '', module_id: '', title: '', description: '', meet_url: '', starts_at: '', ends_at: '', is_published: false, is_cancelled: false };
export default function ClassesManager() {
  const t = useCopy();
  const [items, setItems] = useState<LiveClass[]>([]);
  const [colleges, setColleges] = useState<string[]>([]);
  const [collegeFilter, setCollegeFilter] = useState('');
  const [courses, setCourses] = useState<Course[]>([]);
  const [modules, setModules] = useState<Module[]>([]);
  const [draft, setDraft] = useState(empty);
  const [scope, setScope] = useState<'all' | 'course' | 'module'>('course');
  const timing = useRef<{ starts_at: string; ends_at: string } | null>(null);
  const [attendanceId, setAttendanceId] = useState<string | null>(null);
  const [open, setOpen] = useState(false); const baseline = useRef(JSON.stringify(empty));
  const [calendarFocus, setCalendarFocus] = useState<{ day: string; version: number } | null>(null);
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [courseFilter, setCourseFilter] = useState(''); const [statusFilter, setStatusFilter] = useState('all');
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState(''); const [now, setNow] = useState(0);
  const load = useCallback(async () => {
    try {
      const [a, b, c] = await Promise.all([api<{ classes: LiveClass[]; colleges: string[] }>('/api/admin/classes'), api<{ courses: Course[] }>('/api/admin/courses'), api<{ modules: Module[] }>('/api/admin/modules')]);
      setItems(a.classes); setColleges(a.colleges || []); setCourses(b.courses); setModules(c.modules); setLoaded(true); setNow(Date.now());
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const all = !id && scope === 'all';
      const { additional_colleges, ...fields } = draft;
      const colleges = [draft.college_name, ...additional_colleges];
      const startsAt = timing.current && draft.starts_at === classInput(timing.current.starts_at) ? timing.current.starts_at : classInstant(draft.starts_at);
      await api(`/api/admin/classes${id ? `/${id}` : ''}`, id ? 'PATCH' : 'POST', { ...fields, ...(!id && additional_colleges.length ? { college_names: colleges } : {}), ...(all ? { scope: 'all', course_id: '' } : {}), module_id: all || scope === 'course' ? null : draft.module_id || null, starts_at: startsAt, ends_at: timing.current && draft.ends_at === classInput(timing.current.ends_at) ? timing.current.ends_at : classInstant(draft.ends_at) });
      // A saved class must not disappear behind the previous college/course/status/date filters.
      setCollegeFilter(!id && additional_colleges.length ? '' : draft.college_name || '__legacy__');
      setCourseFilter(all ? '' : draft.course_id); setStatusFilter('all');
      setCalendarFocus((previous) => ({ day: classDay(startsAt), version: (previous?.version || 0) + 1 }));
      setId(null); setDraft(empty); setOpen(false); await load(); setMessage(!id && additional_colleges.length ? t(`Classes scheduled for ${colleges.length} colleges.`, `${colleges.length} कॉलेज के लिए कक्षाएँ तय हो गईं।`) : all ? t('Class scheduled for all courses in the selected college.', 'चुने हुए कॉलेज के सभी कोर्स के लिए कक्षा तय हो गई।') : t('Class saved.', 'कक्षा सेव हो गई।'));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  function edit(c: LiveClass) {
    timing.current = { starts_at: c.starts_at, ends_at: c.ends_at }; setScope(c.module_id ? 'module' : 'course'); setId(c.id); const value = { college_name: c.college_name || '', additional_colleges: [] as string[], course_id: c.course_id, module_id: c.module_id || '', title: c.title, description: c.description, meet_url: c.meet_url, starts_at: classInput(c.starts_at), ends_at: classInput(c.ends_at), is_published: c.is_published, is_cancelled: c.is_cancelled }; setDraft(value); baseline.current = JSON.stringify(value); setOpen(true); setError('');
  }
  const canLeave = useAdminDraft(open && JSON.stringify(draft) !== baseline.current, busy);
  const close = () => { if (canLeave()) setOpen(false); };
  const shown = items.filter((c) => (!collegeFilter || (collegeFilter === '__legacy__' ? !c.college_name : c.college_name === collegeFilter)) && (!courseFilter || c.course_id === courseFilter) && (statusFilter === 'all' || (statusFilter === 'draft' ? !c.is_published && !c.is_cancelled : statusFilter === 'cancelled' ? c.is_cancelled : c.is_published && !c.is_cancelled))).sort((a,b) => +new Date(a.starts_at) - +new Date(b.starts_at));
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(timer); }, []);
  return <div className="max-w-5xl mx-auto p-4 space-y-5">
    {error && !open && <p role="alert">{error} <button className="ui-link" onClick={load}>{t('Retry loading', 'फिर लोड करें')}</button></p>}{message && <p role="status">{message}</p>}
    <div className="flex flex-wrap justify-between items-center gap-3"><nav className="admin-view-tabs" aria-label={t('Class views', 'कक्षा दृश्य')}>{(['calendar','list'] as const).map((key) => <button key={key} className={`ui-btn ${view === key ? 'ui-btn-primary' : ''}`} aria-current={view === key ? 'page' : undefined} onClick={() => setView(key)}>{key === 'calendar' ? t('Calendar', 'कैलेंडर') : t('Class list', 'कक्षा सूची')}</button>)}</nav><button className="ui-btn ui-btn-primary" disabled={!loaded || busy} onClick={() => { timing.current = null; setScope('course'); setId(null); const value = { ...empty, college_name: collegeFilter === '__legacy__' ? '' : collegeFilter }; setDraft(value); baseline.current = JSON.stringify(value); setOpen(true); setError(''); }}>{t('Schedule class', 'कक्षा तय करें')}</button></div>
    <div className="ui-card ui-card-pad admin-filter-grid"><label>{t('College filter', 'कॉलेज फ़िल्टर')}<select aria-label={t('College filter', 'कॉलेज फ़िल्टर')} className="ui-field" value={collegeFilter} onChange={(e) => setCollegeFilter(e.target.value)}><option value="">{t('All colleges', 'सभी कॉलेज')}</option>{colleges.map((college) => <option key={college} value={college}>{college}</option>)}<option value="__legacy__">{t('Legacy · all colleges', 'पुरानी · सभी कॉलेज')}</option></select></label><label>{t('Course filter', 'कोर्स फ़िल्टर')}<select aria-label={t('Course filter', 'कोर्स फ़िल्टर')} className="ui-field" value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)}><option value="">{t('All courses', 'सभी कोर्स')}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label><label>{t('Class status', 'कक्षा की स्थिति')}<select aria-label={t('Class status', 'कक्षा की स्थिति')} className="ui-field" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="all">{t('All statuses', 'सभी स्थितियाँ')}</option><option value="draft">{t('Draft', 'ड्राफ्ट')}</option><option value="published">{t('Published', 'प्रकाशित')}</option><option value="cancelled">{t('Cancelled', 'रद्द')}</option></select></label></div>
    <p className="ui-muted">{t('Drafts are visible here for planning, but never to students. All times are IST.', 'योजना के लिए ड्राफ्ट यहाँ दिखते हैं, छात्रों को नहीं। सभी समय IST में हैं।')}</p>
    {!loaded ? <p role="status">{t('Loading classes…', 'कक्षाएँ लोड हो रही हैं…')}</p> : view === 'calendar' ? <ClassCalendar key={calendarFocus?.version || 0} initialDay={calendarFocus?.day} classes={shown} now={now} admin onEdit={edit} onAttendance={(c) => setAttendanceId(c.id)} /> : <><h2 className="ui-h2">{t('Scheduled classes', 'तय कक्षाएँ')}</h2>{!shown.length && <p>{t('No classes match these filters.', 'इन फ़िल्टर में कोई कक्षा नहीं है।')}</p>}{groupClasses(shown).map((g) => g.length > 1 ? <ClassGroupCard key={g[0].id} items={g} now={now} onEdit={edit} onAttendance={(c) => setAttendanceId(c.id)} /> : g.map((c) => <article key={c.id} className="ui-card ui-card-pad space-y-3"><h3 className="ui-h2">{c.title}</h3><p className="font-semibold">{c.college_name || t('Legacy · all colleges', 'पुरानी · सभी कॉलेज')}</p><p>{c.course_title} · {classTime(c.starts_at)} IST</p><p>{c.is_cancelled ? t('Cancelled', 'रद्द') : c.is_published ? t('Published', 'प्रकाशित') : t('Draft', 'ड्राफ्ट')}</p><div className="flex flex-wrap gap-2"><button type="button" className="ui-btn" onClick={() => edit(c)}>{t('Edit / publish', 'बदलें / प्रकाशित करें')}</button><button className="ui-btn ui-btn-primary" onClick={() => setAttendanceId(c.id)}>{t('Attendance', 'उपस्थिति')}</button></div></article>))}</>}
    {attendanceId && <EditorDrawer title={t('Class attendance', 'कक्षा उपस्थिति')} onClose={() => { if (canLeave()) setAttendanceId(null); }}><ClassAttendance classId={attendanceId} /></EditorDrawer>}
    {open && <EditorDrawer title={id ? t('Edit class', 'कक्षा बदलें') : t('Schedule Google Meet', 'Google Meet कक्षा तय करें')} onClose={close} busy={busy}>{error && <p role="alert">{error}</p>}
    <form id="class-form" onSubmit={save} className="ui-card ui-card-pad space-y-4">
      <p>{t('Enter each occurrence separately; any number of classes per day. All times are India time (IST). Save as draft, then publish when ready.', 'हर कक्षा अलग जोड़ें; एक दिन में कितनी भी कक्षाएँ। सभी समय भारतीय समय (IST) में हैं। पहले ड्राफ्ट सेव करें, फिर तैयार होने पर प्रकाशित करें।')}</p>
      <label className="block">{t('College', 'कॉलेज')}<select aria-label={t('College', 'कॉलेज')} required={!id || !!items.find((c) => c.id === id)?.college_name} className="ui-field" value={draft.college_name} onChange={(e) => setDraft({ ...draft, college_name: e.target.value, additional_colleges: draft.additional_colleges.filter((college) => college !== e.target.value) })}><option value="">{t('Choose college', 'कॉलेज चुनें')}</option>{colleges.map((college) => <option key={college} value={college}>{college}</option>)}</select></label>
      {!id && colleges.length > 1 && <fieldset className="space-y-2"><legend className="font-semibold">{t('Additional colleges (optional)', 'अन्य कॉलेज (वैकल्पिक)')}</legend><p className="ui-muted">{t('Choose more colleges to create separate classes at the same time with this Meet link. Attendance stays separate for each college.', 'इसी समय और Meet लिंक से अलग-अलग कक्षाएँ बनाने के लिए अन्य कॉलेज चुनें। हर कॉलेज की उपस्थिति अलग रहेगी।')}</p><div className="max-h-48 overflow-y-auto space-y-2">{colleges.filter((college) => college !== draft.college_name).map((college) => <label key={college} className="flex gap-2 items-start"><input type="checkbox" checked={draft.additional_colleges.includes(college)} disabled={busy || (!draft.additional_colleges.includes(college) && draft.additional_colleges.length >= 49)} onChange={(e) => setDraft({ ...draft, additional_colleges: e.target.checked ? [...draft.additional_colleges, college] : draft.additional_colleges.filter((name) => name !== college) })} /><span className="min-w-0 break-words">{college}</span></label>)}</div></fieldset>}
      {!colleges.length && <p role="status">{t('No colleges available. Add a student application with a college first.', 'पहले कॉलेज सहित छात्र आवेदन जोड़ें।')}</p>}
      {id && !items.find((c) => c.id === id)?.college_name && <p>{t('Legacy schedule shared across colleges. Leave college blank to preserve its audience when editing. Assign a college only before attendance exists; otherwise create a new college-specific class.', 'पुरानी कक्षा सभी कॉलेज के लिए है। कॉलेज खाली रखने से पुराने छात्र जुड़े रहेंगे। उपस्थिति दर्ज होने पर कॉलेज बदलने के बजाय नई कक्षा बनाएँ।')}</p>}
      {!id && <fieldset className="block"><legend>{t('Schedule for', 'किसके लिए तय करें')}</legend>{([['all', t('All courses in selected colleges', 'चुने हुए कॉलेज के सभी कोर्स')], ['course', t('One course (entire course)', 'एक कोर्स (पूरा कोर्स)')], ['module', t('A module within a course', 'कोर्स का एक मॉड्यूल')]] as const).map(([k, label]) => <label key={k} className="flex gap-2"><input type="radio" name="class-scope" checked={scope === k} onChange={() => { setScope(k); setDraft({ ...draft, module_id: '', course_id: k === 'all' ? '' : draft.course_id }); }} />{label}</label>)}</fieldset>}
      {scope !== 'all' && <label className="block">{t('Course', 'कोर्स')}<select aria-label={t('Course', 'कोर्स')} required className="ui-field" value={draft.course_id} onChange={(e) => setDraft({ ...draft, course_id: e.target.value, module_id: '' })}><option value="">{t('Choose course', 'कोर्स चुनें')}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>}
      {scope === 'module' && <label className="block">{t('Module', 'मॉड्यूल')}<select aria-label={t('Module', 'मॉड्यूल')} required className="ui-field" value={draft.module_id} onChange={(e) => setDraft({ ...draft, module_id: e.target.value })}><option value="">{t('Choose module', 'मॉड्यूल चुनें')}</option>{modules.filter((m) => m.is_mandatory || m.courses.some((c) => c.id === draft.course_id)).map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select></label>}
      <label className="block">{t('Class title', 'कक्षा का नाम')}<input required maxLength={200} className="ui-field" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
      <label className="block">{t('Description / instructions', 'विवरण / निर्देश')}<textarea aria-label={t('Description / instructions', 'विवरण / निर्देश')} maxLength={3000} className="ui-field" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
      <label className="block">Google Meet URL<input required type="url" placeholder="https://meet.google.com/abc-defg-hij" className="ui-field" value={draft.meet_url} onChange={(e) => setDraft({ ...draft, meet_url: e.target.value })} /></label>
      <div className="grid sm:grid-cols-2 gap-4">{(['starts_at', 'ends_at'] as const).map((key) => <label key={key}>{key === 'starts_at' ? t('Starts (IST)', 'शुरू (IST)') : t('Ends (IST)', 'समाप्त (IST)')}<input type="datetime-local" required className="ui-field" value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} /></label>)}</div>
      <label className="flex gap-2"><input type="checkbox" checked={draft.is_published} onChange={(e) => setDraft({ ...draft, is_published: e.target.checked })} />{t('Published to enrolled students in selected colleges', 'चुने हुए कॉलेज के नामांकित छात्रों के लिए प्रकाशित')}</label>
      <label className="flex gap-2"><input type="checkbox" checked={draft.is_cancelled} onChange={(e) => setDraft({ ...draft, is_cancelled: e.target.checked })} />{t('Cancelled (show cancellation on calendar)', 'रद्द (कैलेंडर पर रद्द दिखाएँ)')}</label>
      <button className="ui-btn ui-btn-primary" disabled={busy || !loaded}>{busy ? t('Saving…', 'सेव हो रहा है…') : t('Save class', 'कक्षा सेव करें')}</button>{id && <button type="button" className="ui-btn ml-2" onClick={close}>{t('Cancel edit', 'बदलाव छोड़ें')}</button>}
    </form></EditorDrawer>}
  </div>;
}
