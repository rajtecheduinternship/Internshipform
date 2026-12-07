import { STUDENT_FIELDS, STUDENT_IMAGE_LIMITS } from '@/lib/student-fields';
import { currentIstDate, validLetterDate } from '@/lib/acceptance-settings';
import { cleanText, isValidEmail } from '@/lib/security';
import { isUuid, type StudentEdit } from '@/lib/lms';

export class StudentEditError extends Error { readonly kind = 'student-edit-validation'; }

/** Validate PATCH data without truncating values or permitting system-field writes. */
export function parseStudentEdit(body: unknown): { edit: StudentEdit; password?: string; resetPassword: boolean; images: Partial<Record<'photo' | 'signature', string | null>> } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new StudentEditError('Invalid request.');
  const data = body as Record<string, unknown>;
  const allowed = new Set<string>([...STUDENT_FIELDS.map((field) => field.key), ...Object.keys(STUDENT_IMAGE_LIMITS), 'password', 'reset_password']);
  if (Object.keys(data).some((key) => !allowed.has(key))) throw new StudentEditError('This request includes a protected or unsupported field.');
  const edit: StudentEdit = {};
  for (const field of STUDENT_FIELDS) {
    if (!(field.key in data)) continue;
    const raw = data[field.key];
    if (raw !== null && typeof raw !== 'string') throw new StudentEditError(`${field.label} must be text.`);
    const value = (raw ?? '').trim();
    if (!value && field.required) throw new StudentEditError(`${field.label} cannot be empty.`);
    if (field.maxLength && value.length > field.maxLength) throw new StudentEditError(`${field.label} must be at most ${field.maxLength} characters.`);
    let normalized: string | null = value || null;
    if (value && field.kind === 'tel') {
      if (!/^[+()\-\s\d]+$/.test(value)) throw new StudentEditError(`${field.label} must contain a valid phone number.`);
      let digits = value.replace(/\D/g, '');
      if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
      if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
      if (digits.length !== 10) throw new StudentEditError(`${field.label} must be 10 digits (an optional +91 prefix is allowed).`);
      normalized = digits;
    } else if (value && field.kind === 'email') {
      if (!isValidEmail(value)) throw new StudentEditError('Invalid email address.');
      normalized = value.toLowerCase();
    } else if (value && field.kind === 'date') {
      if (!validLetterDate(value) || (field.key === 'date_of_birth' && value > currentIstDate())) throw new StudentEditError(`Invalid ${field.label.toLowerCase()}.`);
    } else if (value && field.kind === 'gender') {
      if (!['Male', 'Female', 'Other'].includes(value)) throw new StudentEditError('Choose Male, Female or Other for gender.');
    } else if (value && field.kind === 'course') {
      if (!isUuid(value)) throw new StudentEditError('Invalid internship course.');
    } else if (value) {
      normalized = cleanText(value, field.maxLength ?? 1000);
      if (!normalized) throw new StudentEditError(`${field.label} contains no usable text.`);
    }
    (edit as Record<string, unknown>)[field.key] = normalized;
  }
  const images: Partial<Record<'photo' | 'signature', string | null>> = {};
  for (const key of ['photo', 'signature'] as const) {
    if (!(key in data)) continue;
    const value = data[key];
    if (value !== null && typeof value !== 'string') throw new StudentEditError(`Invalid ${key}.`);
    if (!value) { images[key] = null; continue; }
    const match = value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match || match[2].length % 4 !== 0 || Buffer.from(match[2], 'base64').length > STUDENT_IMAGE_LIMITS[key]) throw new StudentEditError(`${key} must be a PNG, JPEG or WebP image, at most ${STUDENT_IMAGE_LIMITS[key] / 1024} KB.`);
    images[key] = value;
  }
  if ('reset_password' in data && typeof data.reset_password !== 'boolean') throw new StudentEditError('Invalid password reset option.');
  if (data.reset_password && 'password' in data) throw new StudentEditError('Choose a custom password or reset to roll number, not both.');
  let password: string | undefined;
  if ('password' in data) {
    if (typeof data.password !== 'string' || data.password.length < 6 || data.password.length > 100) throw new StudentEditError('Password must be 6 to 100 characters.');
    password = data.password;
  }
  if (!Object.keys(edit).length && !Object.keys(images).length && password === undefined && !data.reset_password) throw new StudentEditError('Nothing to change.');
  return { edit, images, password, resetPassword: data.reset_password === true };
}
