import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionProfile, publicProfile } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const profile = await getSessionProfile(req);
  if (!profile) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }
  const application = profile.application_id ? await db.getApplicationById(profile.application_id) : null;
  return NextResponse.json({ profile: { ...publicProfile(profile), student_registration_id: application?.student_registration_id ?? null } }, { headers: { 'Cache-Control': 'no-store' } });
}
