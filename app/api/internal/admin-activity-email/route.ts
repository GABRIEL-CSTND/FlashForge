import { createHmac, timingSafeEqual } from 'node:crypto';
import { deliverAdminActivityEmails } from '@/lib/admin-activity-email';
import { notificationEmailConfig } from '@/lib/notification-email-config';

export const runtime = 'nodejs';
export const maxDuration = 60;

function isAuthorized(req: Request, secret: string) {
  const timestamp = req.headers.get('x-flashforge-timestamp');
  const signature = req.headers.get('x-flashforge-signature');
  if (!timestamp || !/^\d{10}$/.test(timestamp) || !signature || !/^[a-f0-9]{64}$/.test(signature)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const expected = createHmac('sha256', secret).update(`admin-activity-email:${timestamp}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

export async function POST(req: Request) {
  const secret = process.env.ADMIN_NOTIFICATIONS_SECRET;
  if (!secret || !isAuthorized(req, secret)) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const config = notificationEmailConfig();
  if (!config) return Response.json({ error: 'Email delivery is not configured' }, { status: 503 });

  try {
    const result = await deliverAdminActivityEmails(config);
    if (result.failed > 0 || result.retry) console.error('[admin-activity-email] Resend did not accept all messages.');
    return Response.json(result, { status: result.retry ? 503 : 200 });
  } catch {
    console.error('[admin-activity-email] Could not process the queue.');
    return Response.json({ error: 'Could not process the queue' }, { status: 500 });
  }
}
