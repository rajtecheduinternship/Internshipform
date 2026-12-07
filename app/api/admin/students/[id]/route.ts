import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { hashCustomPassword, hashPassword, invalidateProfileCache, requireAdmin } from '@/lib/auth';
import { adminStudentDetail, adminUpdateStudent, isUuid } from '@/lib/lms';
import { parseStudentEdit, StudentEditError } from '@/lib/student-edit-validation';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };
const headers = { 'Cache-Control': 'no-store' };
const MAX_REQUEST_BYTES = 700 * 1024;

export async function GET(req: NextRequest, { params }: Ctx) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const detail = await adminStudentDetail((await params).id);
  if (!detail) return NextResponse.json({ error: 'Not found' }, { status: 404, headers });
  return NextResponse.json(detail, { headers });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid student ID.' }, { status: 400, headers });
  const raw = await req.text();
  if (Buffer.byteLength(raw, 'utf8') > MAX_REQUEST_BYTES) return NextResponse.json({ error: 'Request is too large.' }, { status: 413, headers });
  try {
    const { edit, images, password, resetPassword } = parseStudentEdit(JSON.parse(raw));
    for (const key of ['photo', 'signature'] as const) {
      const image = images[key];
      if (image === undefined) continue;
      if (image === null) { edit[key] = null; continue; }
      const [prefix, encoded] = image.split(',');
      const buffer = Buffer.from(encoded, 'base64');
      try {
        const decoder = sharp(buffer, { limitInputPixels: 16_000_000 });
        const metadata = await decoder.metadata();
        if (prefix !== `data:image/${metadata.format};base64` || !metadata.width || !metadata.height) throw new Error('Invalid image format');
        await decoder.resize(1, 1).toBuffer(); // Decode pixels too: a valid-looking header alone is insufficient.
      } catch { throw new StudentEditError(`Invalid ${key} image. Use a valid PNG, JPEG or WebP image (up to 16 megapixels).`); }
      edit[key] = image;
    }
    if (resetPassword) {
      const roll = edit.roll_number ?? (await adminStudentDetail(id))?.profile.roll_number ?? '';
      if (!roll) throw new StudentEditError('This student has no roll number to reset the password to.');
      edit.password_hash = await hashPassword(roll);
    } else if (password !== undefined) edit.password_hash = await hashCustomPassword(password);
    if (!(await adminUpdateStudent(id, edit))) return NextResponse.json({ error: 'Not found' }, { status: 404, headers });
    invalidateProfileCache(id);
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    if (error instanceof StudentEditError) return NextResponse.json({ error: error.message }, { status: 400, headers });
    if (error instanceof SyntaxError) return NextResponse.json({ error: 'Invalid JSON request.' }, { status: 400, headers });
    const code = (error as { code?: string }).code;
    if (code === '23505') return NextResponse.json({ error: 'Another student already uses this phone, email or roll number.' }, { status: 409, headers });
    if (code === '23503') return NextResponse.json({ error: 'Course not found.' }, { status: 404, headers });
    if (code === '22023') return NextResponse.json({ error: 'This student has no linked application. Application-only details cannot be saved.' }, { status: 409, headers });
    console.error('Student update error:', code || 'unknown');
    return NextResponse.json({ error: 'Could not save changes.' }, { status: 500, headers });
  }
}
