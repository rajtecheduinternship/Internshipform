import { NextRequest, NextResponse } from 'next/server';
import { getSessionProfile } from '@/lib/auth';
import { db } from '@/lib/db';
import { acceptanceLetterReference, generateAcceptanceLetterPDF } from '@/lib/acceptance-letter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(req: NextRequest) {
  try {
    // The session guard checks live approval/token state, not a cached login flag.
    const student = await getSessionProfile(req);
    if (!student || student.role !== 'student' || !student.application_id) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401, headers: privateHeaders });
    }
    // Never accept an application ID from the client: only serve the session owner.
    const application = await db.getApplicationById(student.application_id);
    if (!application || application.id !== student.application_id || application.approval_status !== 'approved') {
      return NextResponse.json({ error: 'An approved application is required to download this letter.' }, { status: 403, headers: privateHeaders });
    }
    // Preserve a saved sheet reference, or use the permanent ID assigned at admission.
    // Do not increment attendance counters or invent a new reference while downloading.
    const reference = acceptanceLetterReference(application,
      await db.getStudentAttendanceReference(student.id, student.course_id));
    if (!reference) {
      return NextResponse.json({ error: 'Your official reference number has not been assigned yet. Please contact the admin.' }, { status: 409, headers: privateHeaders });
    }
    const pdf = generateAcceptanceLetterPDF(application, reference);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        ...privateHeaders,
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="RTS-Acceptance-Letter.pdf"',
      },
    });
  } catch (error) {
    console.error('Acceptance letter generation failed:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Could not generate your acceptance letter. Please try again or contact our team.' }, { status: 500, headers: privateHeaders });
  }
}
