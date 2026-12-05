import { afterEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { deliverClassPostEmails, scheduleClassPostEmails } from './class-post-email';

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }));
const background = vi.hoisted(() => ({ after: vi.fn() }));
vi.mock('next/server', () => ({ after: background.after }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  background.after.mockReset();
});

const config = { apiKey: 'test-key', from: 'FlashForge <alerts@example.test>', classesUrl: 'https://app.example.test/classes' };
const post = { classId: 'class-1', postId: 'post-1', category: 'quiz' } as const;

it('sends individual messages without exposing another student or the post content', async () => {
  const rpc = vi.fn().mockResolvedValue({ data: [{ email: 'one@example.test' }, { email: 'two@example.test' }] });
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', send);
  await deliverClassPostEmails('teacher-1', [post], config, { rpc } as unknown as SupabaseClient);
  expect(rpc).toHaveBeenCalledWith('class_post_email_recipients', {
    p_teacher_id: 'teacher-1', p_class_id: 'class-1', p_post_id: 'post-1', p_kind: 'assignment', p_after_email: '',
  });
  const [url, options] = send.mock.calls[0];
  expect(url).toBe('https://api.resend.com/emails/batch');
  expect(JSON.parse(String(options?.body))).toEqual(['one@example.test', 'two@example.test'].map((address) => ({
    from: config.from, to: [address], subject: 'New quiz on FlashForge',
    text: `Your teacher posted a new quiz. Sign in to FlashForge to view it in My Classes.\n\n${config.classesUrl}`,
  })));
});

it('continues through multiple recipient batches and retries with the same key', async () => {
  vi.useFakeTimers();
  const first = Array.from({ length: 100 }, (_, i) => ({ email: `${String(i).padStart(3, '0')}@example.test` }));
  const rpc = vi.fn().mockResolvedValueOnce({ data: first }).mockResolvedValueOnce({ data: [{ email: 'last@example.test' }] });
  const send = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error('network failure'))
    .mockImplementation(async () => new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', send);
  const delivery = deliverClassPostEmails('teacher-1', [{ ...post, category: 'file' }], config, { rpc } as unknown as SupabaseClient);
  await vi.runAllTimersAsync();
  await delivery;
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.calls[0][1]?.headers).toEqual(send.mock.calls[1][1]?.headers);
  expect(send.mock.calls[1][1]?.headers).not.toEqual(send.mock.calls[2][1]?.headers);
  expect(rpc.mock.calls[1][1]).toMatchObject({ p_kind: 'file', p_after_email: first[99].email });
});

it('does not schedule work unless the provider and HTTPS site URL are configured', () => {
  vi.stubEnv('RESEND_API_KEY', '');
  expect(() => scheduleClassPostEmails('teacher-1', [post])).not.toThrow();
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('CLASS_NOTIFICATIONS_FROM', config.from);
  vi.stubEnv('CLASS_NOTIFICATIONS_SITE_URL', 'http://app.example.test');
  expect(() => scheduleClassPostEmails('teacher-1', [post])).not.toThrow();
  expect(background.after).not.toHaveBeenCalled();
});

it('schedules configured delivery and keeps scheduling failures from breaking the post', () => {
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('CLASS_NOTIFICATIONS_FROM', config.from);
  vi.stubEnv('CLASS_NOTIFICATIONS_SITE_URL', 'https://app.example.test');
  scheduleClassPostEmails('teacher-1', [post]);
  expect(background.after).toHaveBeenCalledWith(expect.any(Function));

  vi.spyOn(console, 'error').mockImplementation(() => {});
  background.after.mockImplementationOnce(() => { throw new Error('No request context'); });
  expect(() => scheduleClassPostEmails('teacher-1', [post])).not.toThrow();
});
