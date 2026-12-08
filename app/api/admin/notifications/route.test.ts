import { beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from './route';
import { GET as getTeacherInbox, POST as markTeacherInbox } from '@/app/api/teacher/notifications/route';
import { AuthError, requireRole } from '@/lib/roles';
import { supabaseAdmin } from '@/lib/supabase-admin';

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc: vi.fn() } }));
vi.mock('@/lib/roles', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/roles')>(), requireRole: vi.fn(),
}));

const url = 'http://localhost/api/admin/notifications';
const notificationId = '12345678-1234-1234-1234-123456789abc';
const readRequest = (ids: unknown) => new Request(url, { method: 'POST', body: JSON.stringify({ ids }) });
const requireAdmin = vi.mocked(requireRole);
const rpc = vi.mocked(supabaseAdmin.rpc);

beforeEach(() => {
  vi.resetAllMocks();
  requireAdmin.mockResolvedValue({ id: 'current-admin', email: null, role: 'admin' });
  rpc.mockResolvedValue({ data: [], error: null, success: true, count: null, status: 200, statusText: 'OK' });
});

it.each([401, 403] as const)('blocks unauthorized reads and updates with %s', async (status) => {
  requireAdmin.mockRejectedValue(new AuthError(status, 'No admin access'));
  expect((await GET(new Request(url))).status).toBe(status);
  expect((await POST(readRequest([notificationId]))).status).toBe(status);
  expect(rpc).not.toHaveBeenCalled();
});

it('uses the authenticated account for the inbox and read updates', async () => {
  const get = await GET(new Request(`${url}?recipient=someone-else`));
  expect(get.ok).toBe(true);
  expect(get.headers.get('Cache-Control')).toContain('no-store');
  expect(rpc).toHaveBeenCalledWith('list_admin_activity_inbox', { p_recipient_id: 'current-admin' });
  expect((await POST(readRequest(['bad-id']))).status).toBe(400);
  const post = await POST(new Request(url, {
    method: 'POST', body: JSON.stringify({ recipient: 'someone-else', ids: [notificationId, notificationId] }),
  }));
  expect(post.ok).toBe(true);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc).toHaveBeenLastCalledWith('mark_admin_activity_read', {
    p_recipient_id: 'current-admin', p_ids: [notificationId],
  });
});

it('routes teacher inbox requests through the teacher role and scoped database methods', async () => {
  const request = new Request('http://localhost/api/teacher/notifications');
  requireAdmin.mockResolvedValue({ id: 'current-teacher', email: null, role: 'teacher' });
  expect((await getTeacherInbox(request)).status).toBe(200);
  expect(requireAdmin).toHaveBeenCalledWith(request, ['teacher']);
  expect(rpc).toHaveBeenLastCalledWith('list_teacher_activity_inbox', { p_recipient_id: 'current-teacher' });
  expect((await markTeacherInbox(readRequest([notificationId]))).status).toBe(200);
  expect(rpc).toHaveBeenLastCalledWith('mark_teacher_activity_read', {
    p_recipient_id: 'current-teacher', p_ids: [notificationId],
  });
});
