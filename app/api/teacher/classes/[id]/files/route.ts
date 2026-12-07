import { NextRequest, NextResponse } from 'next/server';
import { classFileName, CLASS_FILE_INVALID, CLASS_FILE_ROOM_MB } from '@/lib/class-file-rules';
import { scheduleClassPostEmails } from '@/lib/class-post-email';
import { isUuid } from '@/lib/ids';
import { requireRole } from '@/lib/roles';
import { TEACHER_ROLES } from '@/lib/role-types';
import { errorResponse, notFound } from '@/lib/route-helpers';
import { supabaseAdmin } from '@/lib/supabase-admin';

export const maxDuration = 60;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole(req, TEACHER_ROLES);
    const { id } = await params;
    if (!isUuid(id)) return notFound('Class');
    const { data: cls, error: classError } = await supabaseAdmin.from('classes')
      .select('id').eq('id', id).eq('teacher_id', user.id).maybeSingle();
    if (classError) throw classError;
    if (!cls) return notFound('Class');

    const file = (await req.formData().catch(() => null))?.get('file');
    const name = file instanceof File ? classFileName(file) : null;
    if (!(file instanceof File) || !name) return NextResponse.json({ error: CLASS_FILE_INVALID }, { status: 400 });
    const { data, error } = await supabaseAdmin.from('class_files').insert({
      class_id: id, name, content_base64: Buffer.from(await file.arrayBuffer()).toString('base64'),
    }).select('id, name, size_bytes').single();
    if (error?.code === 'PT413') {
      const message = error.hint === 'everyone'
        ? 'FlashForge has no room for more class files right now. Try again later.'
        : `Your classes' files are full (${CLASS_FILE_ROOM_MB} MB in all). Remove a file to post another.`;
      return NextResponse.json({ error: message }, { status: 413 });
    }
    if (error) throw error;

    scheduleClassPostEmails(user.id, [{ classId: id, postId: data.id, category: 'file' }]);
    return NextResponse.json({ file: data }, { status: 201 });
  } catch (err) {
    return errorResponse(err, 'teacher/classes/[id]/files POST');
  }
}
