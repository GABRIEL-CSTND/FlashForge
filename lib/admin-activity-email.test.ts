import { createHmac } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/internal/admin-activity-email/route';
import { scheduleAdminActivity } from './admin-activity-email';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), after: vi.fn() }));
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc: mocks.rpc } }));
vi.mock('next/server', () => ({ after: mocks.after }));

const secret = 'test-secret';
const path = 'https://flashforge.example.test/api/internal/admin-activity-email';
const delivery = {
  id: 'delivery-1', lease: 'lease-1', actor_id: 'account-1', action: 'New user registered',
  occurred_at: '2026-12-08T08:00:00+00:00', email: 'admin@example.test',
};

function signedRequest(timestamp = Math.floor(Date.now() / 1000)) {
  const signature = createHmac('sha256', secret).update(`admin-activity-email:${timestamp}`).digest('hex');
  return new Request(path, {
    method: 'POST', headers: { 'x-flashforge-timestamp': String(timestamp), 'x-flashforge-signature': signature },
  });
}

function configure() {
  vi.stubEnv('ADMIN_NOTIFICATIONS_SECRET', secret);
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('CLASS_NOTIFICATIONS_FROM', 'FlashForge <sender@example.test>');
  vi.stubEnv('CLASS_NOTIFICATIONS_SITE_URL', 'https://flashforge.example.test');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  mocks.rpc.mockReset();
  mocks.after.mockReset();
});

it('rejects unsigned, stale, and incorrectly signed jobs without claiming work', async () => {
  configure();
  expect((await POST(new Request(path, { method: 'POST' }))).status).toBe(401);
  expect((await POST(signedRequest(Math.floor(Date.now() / 1000) - 301))).status).toBe(401);
  const wrongSignature = signedRequest();
  wrongSignature.headers.set('x-flashforge-signature', 'a'.repeat(64));
  expect((await POST(wrongSignature)).status).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('requires the email configuration before claiming deliveries', async () => {
  configure();
  vi.stubEnv('RESEND_API_KEY', '');
  expect((await POST(signedRequest())).status).toBe(503);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('sends a private alert and uses the same idempotency key when retrying a rate-limited delivery', async () => {
  configure();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.rpc.mockResolvedValueOnce({ data: [delivery] }).mockResolvedValueOnce({ error: null })
    .mockResolvedValueOnce({ data: [{ ...delivery, lease: 'lease-2' }] }).mockResolvedValueOnce({ error: null });
  const send = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '200' } }))
    .mockResolvedValueOnce(new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', send);

  expect((await POST(signedRequest())).status).toBe(503);
  expect(mocks.rpc).toHaveBeenNthCalledWith(2, 'finish_admin_activity_email', {
    p_id: delivery.id, p_lease: 'lease-1', p_status: 'pending', p_retry_seconds: 200,
  });
  expect((await POST(signedRequest())).status).toBe(200);
  expect(mocks.rpc).toHaveBeenNthCalledWith(4, 'finish_admin_activity_email', {
    p_id: delivery.id, p_lease: 'lease-2', p_status: 'accepted', p_retry_seconds: 60,
  });
  expect(send.mock.calls[0][1]?.headers).toEqual(send.mock.calls[1][1]?.headers);
  expect(send.mock.calls[0][1]?.body).toEqual(send.mock.calls[1][1]?.body);
  const [url, options] = send.mock.calls[0];
  expect(url).toBe('https://api.resend.com/emails');
  expect(new Headers(options?.headers).get('idempotency-key')).toBe('admin-activity/delivery-1');
  expect(JSON.parse(String(options?.body))).toEqual({
    from: 'FlashForge <sender@example.test>', to: ['admin@example.test'],
    subject: 'FlashForge admin alert: New user registered',
    text: 'New user registered\nTime: 2026-12-08T08:00:00.000Z\nAccount ID: account-1\nAdmin → Users: https://flashforge.example.test/admin/users',
  });
});

it('queues activity after the response without email configuration and contains queue failures', async () => {
  vi.stubEnv('ADMIN_NOTIFICATIONS_SECRET', '');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.rpc.mockRejectedValueOnce(new Error('temporary failure'));
  scheduleAdminActivity('account-1', 'Edited study cards');
  expect(mocks.rpc).not.toHaveBeenCalled();
  await mocks.after.mock.calls[0][0]();
  expect(mocks.rpc).toHaveBeenCalledWith('queue_admin_activity', {
    p_actor_id: 'account-1', p_action: 'Edited study cards',
  });
  expect(log).toHaveBeenCalled();
});

it('sends teacher emails with a class link and without student identifiers', async () => {
  configure();
  mocks.rpc.mockResolvedValueOnce({ data: [{ ...delivery, class_id: 'class-1', action: 'Student completed a quiz' }] })
    .mockResolvedValueOnce({ error: null });
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', send);

  expect((await POST(signedRequest())).status).toBe(200);
  expect(mocks.rpc).toHaveBeenNthCalledWith(1, 'claim_activity_emails', { p_include_teacher: true });
  const options = send.mock.calls[0][1];
  expect(new Headers(options?.headers).get('idempotency-key')).toBe('teacher-activity/delivery-1');
  expect(JSON.parse(String(options?.body))).toMatchObject({
    to: ['admin@example.test'],
    subject: 'FlashForge teacher alert: Student completed a quiz',
    text: 'Student completed a quiz\nTime: 2026-12-08T08:00:00.000Z\nOpen your class: https://flashforge.example.test/teacher/classes/class-1',
  });
});

it('keeps claiming admin emails before the teacher RPC is deployed', async () => {
  configure();
  mocks.rpc.mockResolvedValueOnce({ error: { code: 'PGRST202' } }).mockResolvedValueOnce({ data: [] });
  expect((await POST(signedRequest())).status).toBe(200);
  expect(mocks.rpc).toHaveBeenNthCalledWith(2, 'claim_admin_activity_emails');
});
