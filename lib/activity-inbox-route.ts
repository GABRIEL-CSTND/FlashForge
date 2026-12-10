import { NextResponse } from 'next/server';
import { isUuid } from '@/lib/ids';
import { reportHandledServerError } from '@/lib/report-server-error';
import { requireRole } from '@/lib/roles';
import { errorResponse, readJsonBody } from '@/lib/route-helpers';
import { supabaseAdmin } from '@/lib/supabase-admin';

export async function listActivityInbox(req: Request, role: 'admin' | 'teacher') {
  try {
    const { id } = await requireRole(req, [role]);
    const { data, error } = await supabaseAdmin.rpc(`list_${role}_activity_inbox`, { p_recipient_id: id });
    if (error) throw error;
    const notifications = role === 'admin' ? await withActorNames(data ?? []) : data;
    return NextResponse.json({ notifications }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return errorResponse(err, `${role}/notifications GET`);
  }
}

// Admin alerts store only the account ID, so add each person's current display name
// for the bell to show. If the lookup fails, the alerts still load with the IDs.
async function withActorNames<T extends { actor_id: string | null }>(rows: T[]) {
  const ids = [...new Set(rows.flatMap((row) => (row.actor_id ? [row.actor_id] : [])))];
  if (ids.length === 0) return rows;
  const { data, error } = await supabaseAdmin.from('profiles').select('id, display_name').in('id', ids);
  if (error) {
    await reportHandledServerError('admin', error);
    return rows;
  }
  const profiles = (data ?? []) as { id: string; display_name: string | null }[];
  const names = new Map(profiles.map((profile) => [profile.id, profile.display_name?.trim() || null]));
  return rows.map((row) => ({ ...row, actor_name: (row.actor_id && names.get(row.actor_id)) || null }));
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
