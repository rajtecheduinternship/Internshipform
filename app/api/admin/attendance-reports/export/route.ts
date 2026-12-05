import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { LearningError, learningErrorResponse, readLearningJson } from '@/lib/learning-errors';
import { overallAttendanceExport, publicationExport, publicationHistory, publishAttendanceExport, type PublicationExport } from '@/lib/attendance-publication';
export const runtime = 'nodejs';
function file(exported: PublicationExport) {
  return new NextResponse(new Uint8Array(exported.workbook), { headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${exported.filename}"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'X-Newly-Published': String(exported.new_count), 'X-Overall-Published': String(exported.overall_count),
    ...(exported.id ? { 'X-Publication-ID': exported.id } : {}),
  } });
}
export async function GET(req: NextRequest) {
  const denied = requireAdmin(req); if (denied) return denied;
  try {
    const q = req.nextUrl.searchParams;
    if (q.has('batch_id')) return file(await publicationExport(q.get('batch_id')));
    if (q.get('history') === '1') return NextResponse.json({ exports: await publicationHistory(q.get('course_id'), q.get('college')) }, { headers: { 'Cache-Control': 'no-store' } });
    return file(await overallAttendanceExport(q.get('course_id'), q.get('college')));
  } catch (error) { return learningErrorResponse(error); }
}
export async function POST(req: NextRequest) {
  const denied = requireAdmin(req); if (denied) return denied;
  try {
    const data = await readLearningJson(req);
    if (Object.keys(data).some(key => !['course_id', 'college', 'ids', 'request_id'].includes(key))) throw new LearningError('Unexpected publication fields.');
    return file(await publishAttendanceExport(data.course_id, data.college, data.ids, data.request_id));
  } catch (error) { return learningErrorResponse(error); }
}
