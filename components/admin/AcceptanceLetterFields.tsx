'use client';

import { currentIstDate } from '@/lib/acceptance-settings';
import { useCopy } from '@/components/help/i18n';

export default function AcceptanceLetterFields({ date, code, onDate, onCode, prefix, issuedReference }: {
  date: string; code: string; onDate: (value: string) => void; onCode: (value: string) => void;
  prefix: string; issuedReference?: string | null;
}) {
  const t = useCopy();
  return <fieldset className="mt-4 space-y-3">
    <legend className="ui-label">{t('Acceptance letter details', 'स्वीकृति पत्र की जानकारी')}</legend>
    <div>
      <label htmlFor={`${prefix}-letter-date`} className="ui-label">{t('Letter date', 'पत्र की तारीख़')}</label>
      <input id={`${prefix}-letter-date`} className="ui-field" type="date" min="1900-01-01" max="9999-12-31" required value={date} onChange={(e) => onDate(e.target.value)} />
      <p className="ui-muted mt-1">{t('This date is printed on the letter. The actual approval time is recorded separately.', 'यही तारीख़ पत्र पर छपेगी। मंज़ूरी का वास्तविक समय अलग दर्ज होगा।')}</p>
    </div>
    <div>
      <label htmlFor={`${prefix}-reference-code`} className="ui-label">{t('Reference code', 'संदर्भ कोड')}</label>
      <input id={`${prefix}-reference-code`} className="ui-field" type="text" required maxLength={12} pattern={'[A-Za-z0-9\\-]{1,12}'} value={code} readOnly={!!issuedReference} onChange={(e) => onCode(e.target.value)} aria-describedby={`${prefix}-reference-help`} />
      <p id={`${prefix}-reference-help`} className="ui-muted mt-1">{issuedReference
        ? t(`Issued reference: ${issuedReference}. Existing references cannot be renumbered.`, `जारी संदर्भ: ${issuedReference}। इसे बदला नहीं जा सकता।`)
        : t(`Example: ${currentIstDate().slice(0, 4)}/${code || '003'}/17. Only the middle code is editable; the admission year and sequence are automatic.`, `उदाहरण: ${currentIstDate().slice(0, 4)}/${code || '003'}/17। केवल बीच का कोड बदलें; प्रवेश वर्ष और क्रम संख्या अपने आप आएँगे।`)}</p>
    </div>
  </fieldset>;
}
