import { NextResponse } from 'next/server';
import { isUuid } from '@/lib/ids';
import { ADMIN_ROLES } from '@/lib/role-types';
import { requireRole } from '@/lib/roles';
import { errorResponse, readJsonBody } from '@/lib/route-helpers';
import { supabaseAdmin } from '@/lib/supabase-admin';

export async function GET(req: Request) {
  try {
    const { id } = await requireRole(req, ADMIN_ROLES);
    const { data, error } = await supabaseAdmin.rpc('list_admin_activity_inbox', { p_recipient_id: id });
    if (error) throw error;
    return NextResponse.json({ notifications: data }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return errorResponse(err, 'admin/notifications GET');
  }
}

export async function POST(req: Request) {
  try {
    const { id } = await requireRole(req, ADMIN_ROLES);
    const ids = (await readJsonBody(req))?.ids;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || !ids.every(isUuid)) {
      return NextResponse.json({ error: 'Choose up to 100 valid notifications.' }, { status: 400 });
    }
    const { error } = await supabaseAdmin.rpc('mark_admin_activity_read', {
      p_recipient_id: id, p_ids: [...new Set(ids)],
    });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, 'admin/notifications POST');
  }
}
