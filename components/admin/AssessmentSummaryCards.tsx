'use client';
import { useCopy } from '@/components/help/i18n';
import type { AssessmentSummary, AssessmentStudentRef } from '@/lib/exams';

/** The headline numbers for one exam or practice set: who could take it, who did, and how they did. */
export default function AssessmentSummaryCards({ summary, notStarted = [] }: { summary: AssessmentSummary; notStarted?: AssessmentStudentRef[] }) {
  const t = useCopy();
  const cards: [string, string, string | number][] = [
    ['eligible', t('Students assigned', 'सौंपे गए छात्र'), summary.eligible],
    ['appeared', t('Appeared', 'परीक्षा दी'), summary.appeared],
    ['passed', t('Passed', 'उत्तीर्ण'), summary.passed],
    ['failed', t('Not passed', 'अनुत्तीर्ण'), summary.failed],
    ['pending', t('In progress', 'जारी'), summary.in_progress],
    ['notstarted', t('Not started', 'शुरू नहीं किया'), summary.not_started],
    ['avg', t('Average score', 'औसत अंक'), summary.average_percent === null ? '—' : `${summary.average_percent}%`],
  ];
  return <div className="space-y-3">
    <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">{cards.map(([key, label, value]) => <div key={key} className="ui-card ui-card-pad"><dd className="text-2xl font-bold">{value}</dd><dt className="ui-muted text-sm">{label}</dt></div>)}</dl>
    {notStarted.length > 0 && <details><summary className="cursor-pointer ui-link">{t('Who has not started', 'किसने शुरू नहीं किया')} ({notStarted.length})</summary><ul className="mt-2 text-sm columns-1 sm:columns-2">{notStarted.map((s) => <li key={s.student_id}>{s.full_name}{s.phone ? ` · ${s.phone}` : ''}</li>)}</ul></details>}
  </div>;
}
