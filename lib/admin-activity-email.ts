import { after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { notificationEmailConfig } from '@/lib/notification-email-config';
import { supabaseAdmin } from '@/lib/supabase-admin';

type RouteActivity = 'Saved a study set' | 'Edited study cards' | 'Chose an account role'
  | 'Left a class' | 'Removed a student from a class';

export function scheduleAdminActivity(actorId: string, action: RouteActivity) {
  try {
    after(async () => {
      try {
        const { error } = await supabaseAdmin.rpc('queue_admin_activity', {
          p_actor_id: actorId, p_action: action,
        });
        if (error) console.error('[admin-activity-email] Could not queue an event.');
      } catch {
        console.error('[admin-activity-email] Could not queue an event.');
      }
    });
  } catch {
    console.error('[admin-activity-email] Could not schedule an event.');
  }
}

type Delivery = {
  id: string;
  lease: string;
  actor_id: string | null;
  action: string;
  occurred_at: string;
  email: string;
  class_id?: string | null;
};
type EmailConfig = NonNullable<ReturnType<typeof notificationEmailConfig>>;

async function sendDelivery(delivery: Delivery, config: EmailConfig) {
  try {
    const classId = delivery.class_id;
    const audience = classId ? 'teacher' : 'admin';
    const link = new URL(classId ? `/teacher/classes/${classId}` : '/admin/users', config.siteUrl);
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `${audience}-activity/${delivery.id}`,
      },
      body: JSON.stringify({
        from: config.from,
        to: [delivery.email],
        subject: `FlashForge ${audience} alert: ${delivery.action}`,
        text: [
          delivery.action,
          `Time: ${new Date(delivery.occurred_at).toISOString()}`,
          ...(!classId && delivery.actor_id ? [`Account ID: ${delivery.actor_id}`] : []),
          `${classId ? 'Open your class' : 'Admin → Users'}: ${link.href}`,
        ].join('\n'),
      }),
      signal: AbortSignal.timeout(4000),
      redirect: 'error',
    });
    await response.body?.cancel();
    if (response.ok) return { status: 'accepted' } as const;
    // Sender configuration can be fixed after a 401 or 403. A 400/422 for
    // one message does not hold up the other recipients.
    if ([400, 422].includes(response.status)) return { status: 'failed' } as const;
    const retryAfter = Number(response.headers.get('retry-after'));
    return { status: 'pending', retrySeconds: Number.isFinite(retryAfter) ? Math.ceil(retryAfter) : 0 } as const;
  } catch {
    return { status: 'pending', retrySeconds: 0 } as const;
  }
}

export async function deliverActivityEmails(config: EmailConfig, client: SupabaseClient = supabaseAdmin) {
  let { data, error } = await client.rpc('claim_activity_emails', { p_include_teacher: true });
  // The existing admin sender remains usable while the teacher migration is pending.
  if (error?.code === 'PGRST202') ({ data, error } = await client.rpc('claim_admin_activity_emails'));
  if (error || !data) throw new Error('Could not claim activity emails.');

  const deadline = Date.now() + 30_000;
  let nextSendAt = 0;
  let accepted = 0;
  let failed = 0;
  for (const delivery of data as Delivery[]) {
    if (Date.now() >= deadline) break;
    const wait = nextSendAt - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    nextSendAt = Date.now() + 550;
    const result = await sendDelivery(delivery, config);
    const { error: finishError } = await client.rpc('finish_admin_activity_email', {
      p_id: delivery.id, p_lease: delivery.lease, p_status: result.status,
      p_retry_seconds: result.status === 'pending' ? Math.max(120, result.retrySeconds) : 60,
    });
    if (finishError) throw new Error('Could not update an activity email.');
    if (result.status === 'accepted') accepted++;
    if (result.status === 'failed') failed++;
    // Remaining claims become available when their lease expires.
    if (result.status === 'pending') return { accepted, failed, retry: true };
  }
  return { accepted, failed, retry: false };
}
