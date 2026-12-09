import { NextResponse } from 'next/server';
import { identifyCaller } from '@/lib/generation-logs';
import { advanceRun } from '@/lib/generation-runs';
import { isUuid } from '@/lib/ids';
import { reportHandledServerError } from '@/lib/report-server-error';

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!isUuid(body?.id) || (body.action !== 'register' && body.action !== 'cancel')) {
    return NextResponse.json({ error: 'Invalid generation run.' }, { status: 400 });
  }
  try {
    const caller = await identifyCaller(req);
    // An expired bearer token must not silently become a different (guest) run.
    if (req.headers.has('authorization') && !caller.userId) {
      return NextResponse.json({ error: 'Your session has expired.' }, { status: 401 });
    }
    const { status, dispatch, history_id } = await advanceRun(body.id, caller, body.action);
    if (status === 'busy') {
      return NextResponse.json({ error: 'Too many recent generation requests. Try again in a moment.' }, { status: 429 });
    }
    return NextResponse.json({ status, dispatch, ...(status === 'finished' && history_id ? { inHistory: true } : {}) }, { status: status === 'missing' ? 404 : 200 });
  } catch (err) {
    await reportHandledServerError('generation', err);
    return NextResponse.json({ error: 'Could not update the generation. Try again in a moment.' }, { status: 503 });
  }
}
