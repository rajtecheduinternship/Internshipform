/** Permanent ID: IST admission year / admin reference code / global sequence. */
export const DEFAULT_STUDENT_REFERENCE_CODE = '003';
export function validReferenceCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9-]{1,12}$/.test(value);
}
