'use client';
import { useCallback, useEffect, useState } from 'react';
import EditorDrawer from './EditorDrawer';
import AssessmentSummaryCards from './AssessmentSummaryCards';
import { api } from './api';
import { useCopy } from '@/components/help/i18n';
import { classTime } from '@/lib/class-calendar';
import type { AssessmentSummary } from '@/lib/exams';
import type { PracticeStudentRow } from '@/lib/practice';

type Grade = { correct_count: number; total_questions: number; incorrect_count: number; unanswered_count: number; score_percent: number; pass_percent: number; passed: boolean;
  questions: { id: string; prompt: string; options: string[]; selected_index: number | null; selected_answer: string | null; correct_index: number; correct_answer: string; is_correct: boolean; marks_awarded: number; maximum_marks: number }[] };
type Detail = { full_name: string; practice_title: string; attempts: { id: string; started_at: string; submitted_at: string; grade: Grade }[] };

/** Admin view of one practice set: summary, every student's status, and (on click) their answers. */
export default function PracticeResults({ practiceId, onEdit }: { practiceId: string; onEdit?: () => void }) {
  const t = useCopy();
  const [data, setData] = useState<{ practice: { title: string; pass_percent: number; question_count: number }; summary: AssessmentSummary; students: PracticeStudentRow[] } | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [filter, setFilter] = useState<'all' | 'completed' | 'in_progress' | 'not_started'>('all');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { setData(await api(`/api/admin/practice/${practiceId}/results`)); }, [practiceId]);
  useEffect(() => { setData(null); setError(''); void load().catch((e) => setError(e.message)); }, [load]);
  async function open(studentId: string) {
    setBusy(true); setError('');
    try { setDetail((await api<{ detail: Detail }>(`/api/admin/practice/${practiceId}/results?student_id=${studentId}`)).detail); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const status = { completed: t('Completed', 'पूरा किया'), in_progress: t('In progress', 'जारी'), not_started: t('Not started', 'शुरू नहीं किया') };
  const rows = (data?.students || []).filter((s) => filter === 'all' || s.status === filter);
  return <section className="ui-card ui-card-pad space-y-4" aria-label={t('Practice results', 'अभ्यास परिणाम')}>
    <div className="flex flex-wrap gap-2 items-center justify-between"><h2 className="ui-h2 break-words">{t('Who took this practice exam', 'किसने यह अभ्यास परीक्षा दी')}{data ? ` (${data.practice.question_count} ${t('questions', 'प्रश्न')} · ${t('pass', 'उत्तीर्ण')} ${data.practice.pass_percent}%)` : ''}</h2>
      <div className="flex gap-2"><button className="ui-btn" onClick={() => void load().catch((e) => setError(e.message))}>{t('Refresh results', 'परिणाम फिर लोड करें')}</button>{onEdit && <button className="ui-btn" onClick={onEdit}>{t('Edit practice exam', 'अभ्यास परीक्षा बदलें')}</button>}</div></div>
    <p className="ui-muted">{t('Practice can be retaken, so each student shows their best and latest score. Practice never affects real exam results.', 'अभ्यास दोबारा दिया जा सकता है, इसलिए हर छात्र का सबसे अच्छा और आख़िरी स्कोर दिखता है। अभ्यास का असली परीक्षा परिणाम पर कोई असर नहीं पड़ता।')}</p>
    {error && <p role="alert">{error}</p>}
    {!data ? !error && <p role="status">{t('Loading results…', 'परिणाम लोड हो रहे हैं…')}</p> : <>
      <AssessmentSummaryCards summary={data.summary} />
      <label className="block">{t('Show', 'दिखाएँ')}<select className="ui-field" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
        <option value="all">{t('All students', 'सभी छात्र')}</option><option value="completed">{status.completed}</option><option value="in_progress">{status.in_progress}</option><option value="not_started">{status.not_started}</option></select></label>
      {!rows.length ? <p>{t('No students match.', 'कोई छात्र नहीं मिला।')}</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left"><th className="py-2 pr-3">{t('Student', 'छात्र')}</th><th className="pr-3">{t('Status', 'स्थिति')}</th><th className="pr-3">{t('Attempts', 'प्रयास')}</th><th className="pr-3">{t('Best', 'सर्वश्रेष्ठ')}</th><th className="pr-3">{t('Latest', 'आख़िरी')}</th><th className="pr-3">{t('Result', 'परिणाम')}</th><th /></tr></thead>
        <tbody>{rows.map((s) => <tr key={s.student_id} className="border-t"><td className="py-2 pr-3 font-medium">{s.full_name}{s.phone && <div className="ui-muted font-normal">{s.phone}</div>}</td><td className="pr-3">{status[s.status]}</td><td className="pr-3">{s.attempts}</td>
          <td className="pr-3">{s.best_percent === null ? '—' : `${s.best_percent}%`}</td><td className="pr-3">{s.last_percent === null ? '—' : `${s.last_percent}%`}{s.last_submitted_at && <div className="ui-muted">{classTime(s.last_submitted_at)} IST</div>}</td>
          <td className="pr-3">{s.passed === null ? '—' : s.passed ? t('Passed', 'उत्तीर्ण') : t('Not passed', 'अनुत्तीर्ण')}</td>
          <td>{s.attempts > 0 && <button className="ui-btn ui-btn-sm" disabled={busy} onClick={() => void open(s.student_id)}>{t('View answers', 'उत्तर देखें')}</button>}</td></tr>)}</tbody></table></div>}
    </>}
    {detail && <EditorDrawer title={t('Practice answers', 'अभ्यास के उत्तर')} onClose={() => setDetail(null)}><section className="space-y-4">
      <h3 className="ui-h2 break-words">{detail.full_name} · {detail.practice_title}</h3>
      {detail.attempts.map((a, n) => <details key={a.id} open={n === 0} className="ui-card ui-card-pad"><summary className="cursor-pointer font-semibold">{t('Attempt', 'प्रयास')} {detail.attempts.length - n} · {classTime(a.submitted_at)} IST · {a.grade.correct_count}/{a.grade.total_questions} · {a.grade.score_percent}% · {a.grade.passed ? t('Passed', 'उत्तीर्ण') : t('Not passed', 'अनुत्तीर्ण')}</summary>
        <p className="mt-2">{t('Correct / Incorrect / Unanswered', 'सही / गलत / खाली')}: {a.grade.correct_count} / {a.grade.incorrect_count} / {a.grade.unanswered_count}</p>
        <div className="space-y-3 mt-3">{a.grade.questions.map((q, i) => <article key={q.id} className="border-t pt-2 space-y-1"><h4 className="font-semibold">{i + 1}. {q.prompt}</h4>
          <ol>{q.options.map((v, k) => <li key={k}>{String.fromCharCode(65 + k)}) {v}{k === q.selected_index ? ` · ${t('Student selected', 'छात्र ने चुना')}` : ''}{k === q.correct_index ? ` · ${t('Correct answer', 'सही उत्तर')}` : ''}</li>)}</ol>
          <strong>{q.selected_index === null ? t('Unanswered', 'खाली') : q.is_correct ? t('Correct', 'सही') : t('Incorrect', 'गलत')} · {q.marks_awarded}/{q.maximum_marks}</strong></article>)}</div></details>)}
    </section></EditorDrawer>}
  </section>;
}
