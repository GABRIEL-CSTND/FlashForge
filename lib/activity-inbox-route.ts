import { NextResponse } from 'next/server';
import { isUuid } from '@/lib/ids';
import { requireRole } from '@/lib/roles';
import { errorResponse, readJsonBody } from '@/lib/route-helpers';
import { supabaseAdmin } from '@/lib/supabase-admin';

export async function listActivityInbox(req: Request, role: 'admin' | 'teacher') {
  try {
    const { id } = await requireRole(req, [role]);
    const { data, error } = await supabaseAdmin.rpc(`list_${role}_activity_inbox`, { p_recipient_id: id });
    if (error) throw error;
    return NextResponse.json({ notifications: data }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return errorResponse(err, `${role}/notifications GET`);
  }
}

export async function markActivityInboxRead(req: Request, role: 'admin' | 'teacher') {
  try {
    const { id } = await requireRole(req, [role]);
    const ids = (await readJsonBody(req))?.ids;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || !ids.every(isUuid)) {
      return NextResponse.json({ error: 'Choose up to 100 valid notifications.' }, { status: 400 });
    }
    const { error } = await supabaseAdmin.rpc(`mark_${role}_activity_read`, {
      p_recipient_id: id, p_ids: [...new Set(ids)],
    });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, `${role}/notifications POST`);
  }
}
