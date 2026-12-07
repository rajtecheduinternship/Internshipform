'use client';

import { useRef, useState } from 'react';
import { useCopy } from '@/components/help/i18n';
import { useAdminDraft } from './UnsavedChanges';
import { api } from './api';
import { currentIstDate } from '@/lib/acceptance-settings';
import { STUDENT_FIELDS, STUDENT_IMAGE_LIMITS, type StudentEditValues, type StudentEditableProfile, type StudentImageKey } from '@/lib/student-fields';

type Course = { id: string; title: string };
const groups = [
  ['personal', 'Personal details', 'व्यक्तिगत जानकारी'], ['contact', 'Contact details', 'संपर्क की जानकारी'],
  ['academic', 'College, university & course', 'कॉलेज, विश्वविद्यालय और कोर्स'], ['letter', 'Letter & internal notes', 'पत्र और अंदरूनी नोट'],
] as const;

export default function StudentEditor({ id, profile, courses, onSaved }: {
  id: string; profile: StudentEditableProfile; courses: Course[]; onSaved: () => Promise<void>;
}) {
  const t = useCopy();
  const initial = (): StudentEditValues => Object.fromEntries([
    ...STUDENT_FIELDS.map(({ key }) => [key, profile[key] ?? '']),
    ...Object.keys(STUDENT_IMAGE_LIMITS).map((key) => [key, profile[key as StudentImageKey] ?? '']),
  ]) as StudentEditValues;
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<StudentEditValues>(initial);
  const baseline = useRef(initial());
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [readingImage, setReadingImage] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== baseline.current[key as keyof StudentEditValues]));
  const dirty = Object.keys(changed).length > 0;
  const locked = busy || readingImage;
  const canLeave = useAdminDraft(open && (dirty || !!password), locked);
  const set = (key: keyof StudentEditValues, value: string) => {
    setValues((previous) => ({ ...previous, [key]: value })); setMessage(null);
  };

  async function send(body: Record<string, unknown>, text: string, details = false) {
    setBusy(true); setMessage(null);
    try {
      await api(`/api/admin/students/${id}`, 'PATCH', body);
      if (details) baseline.current = { ...values };
      setPassword('');
      await onSaved();
      setMessage({ ok: true, text });
    } catch (error) { setMessage({ ok: false, text: error instanceof Error ? error.message : t('Could not save changes.', 'बदलाव सेव नहीं हुए।') }); }
    finally { setBusy(false); }
  }

  async function readImage(key: StudentImageKey, input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const limit = STUDENT_IMAGE_LIMITS[key];
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > limit) {
      setMessage({ ok: false, text: t(`Choose a PNG, JPEG or WebP image, at most ${limit / 1024} KB.`, `PNG, JPEG या WebP चित्र चुनें, अधिकतम ${limit / 1024} KB।`) }); return;
    }
    setReadingImage(true); setMessage(null);
    try {
      const value = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error(t('Could not read the image.', 'चित्र नहीं पढ़ पाए।')));
        reader.readAsDataURL(file);
      });
      set(key, value);
    } catch (error) { setMessage({ ok: false, text: (error as Error).message }); }
    finally { setReadingImage(false); }
  }

  if (!open) return <button className="ui-btn ui-btn-sm" onClick={() => {
    const start = initial(); baseline.current = start; setValues(start); setPassword(''); setMessage(null); setOpen(true);
  }}>{t('Edit student details & password', 'छात्र की जानकारी और पासवर्ड बदलें')}</button>;

  return <section className="ui-card ui-card-pad space-y-5" aria-label={t('Edit student', 'छात्र की जानकारी बदलें')}>
    <div className="flex items-center justify-between gap-3"><h3 className="ui-h2">{t('Edit student', 'छात्र की जानकारी बदलें')}</h3><button type="button" className="ui-link" disabled={locked} onClick={() => { if (canLeave()) setOpen(false); }}>{t('Hide', 'बंद करें')}</button></div>
    {!profile.application_id && <p className="ui-muted">{t('This student has no linked application. Only account details and course assignment can be edited.', 'इस छात्र का आवेदन जुड़ा नहीं है। केवल खाते की जानकारी और कोर्स बदला जा सकता है।')}</p>}
    <form className="space-y-5" onSubmit={(event) => {
      event.preventDefault();
      if (locked) return;
      if (!dirty) { setMessage({ ok: false, text: t('Nothing has changed.', 'कुछ नहीं बदला है।') }); return; }
      void send(changed, t('Details saved.', 'जानकारी सेव हो गई।'), true);
    }}>
      {groups.map(([group, english, hindi]) => <fieldset key={group} disabled={locked} className="space-y-3">
        <legend className="ui-eyebrow mb-3">{t(english, hindi)}</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {STUDENT_FIELDS.filter((field) => field.group === group).map((field) => {
            const disabled = !profile.application_id && !field.profileColumn;
            const props = {
              id: `edit-${field.key}`, className: 'ui-field', value: values[field.key], disabled,
              required: !!field.required && values[field.key] !== baseline.current[field.key],
              onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(field.key, event.target.value),
            };
            return <div key={field.key} className={field.kind === 'textarea' ? 'sm:col-span-2' : ''}>
              <label className="ui-label" htmlFor={props.id}>{t(field.label, field.hindi)}</label>
              {field.kind === 'textarea' ? <textarea {...props} rows={3} maxLength={field.maxLength} />
                : field.kind === 'gender' ? <select {...props}>
                  {!['Male', 'Female', 'Other'].includes(values.gender) && <option value={values.gender}>{values.gender || t('Choose gender', 'लिंग चुनें')}</option>}
                  {['Male', 'Female', 'Other'].map((gender) => <option key={gender} value={gender}>{gender}</option>)}
                </select>
                : field.kind === 'course' ? <select {...props}>
                  <option value="">{t('No course', 'कोई कोर्स नहीं')}</option>
                  {values.course_id && !courses.some((course) => course.id === values.course_id) && <option value={values.course_id}>{t('Current assigned course', 'वर्तमान कोर्स')}</option>}
                  {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
                </select>
                : <input {...props} type={field.kind || 'text'} maxLength={field.maxLength} min={field.kind === 'date' ? '1900-01-01' : undefined} max={field.key === 'date_of_birth' ? currentIstDate() : field.kind === 'date' ? '9999-12-31' : undefined} />}
            </div>;
          })}
        </div>
      </fieldset>)}
      <fieldset disabled={locked || !profile.application_id} className="space-y-3">
        <legend className="ui-eyebrow">{t('Photo & signature', 'फोटो और हस्ताक्षर')}</legend>
        {(['photo', 'signature'] as const).map((key) => <div key={key} className="space-y-2">
          <label className="ui-label" htmlFor={`edit-${key}`}>{key === 'photo' ? t('Student photo', 'छात्र की फोटो') : t('Signature', 'हस्ताक्षर')} ({STUDENT_IMAGE_LIMITS[key] / 1024} KB {t('maximum', 'अधिकतम')})</label>
          {values[key] && <div>
            {/* eslint-disable-next-line @next/next/no-img-element -- Existing uploads and local FileReader previews must not use the image optimizer. */}
            <img src={values[key]} alt={key === 'photo' ? t('Student photo preview', 'छात्र की फोटो') : t('Signature preview', 'हस्ताक्षर')} className="max-h-28 max-w-full rounded border object-contain" />
          </div>}
          <input id={`edit-${key}`} type="file" accept="image/png,image/jpeg,image/webp" className="ui-field" onChange={(event) => void readImage(key, event.currentTarget)} />
          {values[key] && <button type="button" className="ui-btn ui-btn-sm" onClick={() => set(key, '')}>{key === 'photo' ? t('Remove photo', 'फोटो हटाएँ') : t('Remove signature', 'हस्ताक्षर हटाएँ')}</button>}
        </div>)}
      </fieldset>
      <div className="ui-muted space-y-2">
        <p>{t('Changes update both the account and original application. Optional details can be cleared. Previous course progress is kept.', 'बदलाव खाते और मूल आवेदन दोनों में सेव होंगे। वैकल्पिक जानकारी हटाई जा सकती है। पुरानी कोर्स प्रगति सुरक्षित रहेगी।')}</p>
        <p>{t('Issued student IDs and reference codes cannot be changed here. The actual approval timestamp is never changed by editing the letter date.', 'जारी छात्र आईडी और संदर्भ कोड यहाँ नहीं बदले जा सकते। पत्र की तारीख़ बदलने से मंज़ूरी का वास्तविक समय नहीं बदलता।')}</p>
        <p>{t('Changing a roll number does not change the current password. Use the explicit password controls below if required.', 'रोल नंबर बदलने से वर्तमान पासवर्ड नहीं बदलेगा। आवश्यकता होने पर नीचे पासवर्ड बदलें।')}</p>
      </div>
      <button type="submit" className="ui-btn ui-btn-primary" disabled={locked}>{locked ? t('Saving…', 'सेव हो रहा है…') : t('Save details', 'जानकारी सेव करें')}</button>
    </form>
    <fieldset disabled={locked} className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
      <legend className="ui-eyebrow">{t('Password', 'पासवर्ड')}</legend>
      <label className="ui-label" htmlFor="edit-password">{t('New password', 'नया पासवर्ड')}</label>
      <input id="edit-password" type="password" autoComplete="new-password" minLength={6} maxLength={100} className="ui-field" value={password} onChange={(event) => setPassword(event.target.value)} />
      {dirty && <p className="ui-muted">{t('Save student details before changing or resetting the password.', 'पासवर्ड बदलने या रीसेट करने से पहले छात्र की जानकारी सेव करें।')}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="ui-btn ui-btn-sm" disabled={dirty || password.length < 6} onClick={() => void send({ password }, t('Password changed. The student was signed out everywhere.', 'पासवर्ड बदल गया। छात्र सभी डिवाइस से लॉगआउट हो गया।'))}>{t('Set password', 'पासवर्ड बदलें')}</button>
        <button type="button" className="ui-btn ui-btn-sm" disabled={dirty} onClick={() => {
          if (window.confirm(t('Reset the password back to the student’s roll number?', 'पासवर्ड को छात्र के रोल नंबर पर रीसेट करें?'))) void send({ reset_password: true }, t('Password reset to the roll number.', 'पासवर्ड रोल नंबर पर रीसेट हो गया।'));
        }}>{t('Reset to roll number', 'रोल नंबर पर रीसेट करें')}</button>
      </div>
    </fieldset>
    {message && <p role={message.ok ? 'status' : 'alert'} className="text-sm" style={{ color: message.ok ? 'var(--ok)' : 'var(--bad)' }}>{message.text}</p>}
  </section>;
}
