import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { adminPracticeResults, adminPracticeStudentAttempts } from '@/lib/practice';
import { learningErrorResponse } from '@/lib/learning-errors';
/** Without ?student_id: summary + one row per student. With it: that student's finished attempts and answers. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = requireAdmin(req); if (denied) return denied;
  try {
    const { id } = await ctx.params; const studentId = req.nextUrl.searchParams.get('student_id');
    const body = studentId ? { detail: await adminPracticeStudentAttempts(id, studentId) } : await adminPracticeResults(id);
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return learningErrorResponse(e); }
}
