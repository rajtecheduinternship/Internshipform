'use client';

import { useState } from 'react';
import { useCopy } from '@/components/help/i18n';
import { Icon } from '@/components/icons';
import { BusyText } from '@/components/LoadingState';

export default function AcceptanceLetterDownload() {
  const t = useCopy();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function download() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/portal/acceptance-letter', { cache: 'no-store' });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || t('Could not download your letter. Please try again.', 'पत्र डाउनलोड नहीं हुआ। फिर कोशिश करें।'));
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'RTS-Acceptance-Letter.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Give browsers time to start consuming the download before releasing it.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Download failed. Please try again.', 'डाउनलोड नहीं हुआ। फिर कोशिश करें।'));
    } finally {
      setBusy(false);
    }
  }

  return <section className="ui-card ui-card-pad my-5" aria-label={t('Acceptance letter', 'स्वीकृति पत्र')}>
    <h2 className="ui-h2">{t('Your internship acceptance letter', 'आपका इंटर्नशिप स्वीकृति पत्र')}</h2>
    <p className="ui-muted mt-2">{t('Download your approved acceptance letter on the official RTS letterhead, with your name, college and official reference number.', 'अपने नाम, कॉलेज और आधिकारिक संदर्भ संख्या वाला स्वीकृति पत्र आधिकारिक RTS लेटरहेड पर डाउनलोड करें।')}</p>
    <button type="button" className="ui-btn ui-btn-primary mt-4" disabled={busy} aria-busy={busy} onClick={download}>
      <Icon name="download" size={18} />
      {busy ? <BusyText>{t('Preparing letter…', 'पत्र तैयार हो रहा है…')}</BusyText> : t('Download acceptance letter (PDF)', 'स्वीकृति पत्र डाउनलोड करें (PDF)')}
    </button>
    {error && <p role="alert" className="mt-3" style={{ color: 'var(--bad)' }}>{error}</p>}
  </section>;
}
