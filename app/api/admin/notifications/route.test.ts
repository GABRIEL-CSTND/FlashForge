import { beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from './route';
import { GET as getTeacherInbox, POST as markTeacherInbox } from '@/app/api/teacher/notifications/route';
import { reportHandledServerError } from '@/lib/report-server-error';
import { AuthError, requireRole } from '@/lib/roles';
import { supabaseAdmin } from '@/lib/supabase-admin';

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('@/lib/report-server-error', () => ({ reportHandledServerError: vi.fn() }));
vi.mock('@/lib/roles', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/roles')>(), requireRole: vi.fn(),
}));

const url = 'http://localhost/api/admin/notifications';
const notificationId = '12345678-1234-1234-1234-123456789abc';
const readRequest = (ids: unknown) => new Request(url, { method: 'POST', body: JSON.stringify({ ids }) });
const requireAdmin = vi.mocked(requireRole);
const rpc = vi.mocked(supabaseAdmin.rpc);
const from = vi.mocked(supabaseAdmin.from);
const reportError = vi.mocked(reportHandledServerError);
const answer = (data: unknown) => ({ data, error: null, success: true, count: null, status: 200, statusText: 'OK' }) as never;
const inboxRow = (id: string, actor_id: string | null) => ({
  id, actor_id, action: 'Signed in', occurred_at: '2026-12-10T01:00:00Z', read_at: null,
});

function mockProfiles(result: { data: unknown; error: unknown }) {
  const inFilter = vi.fn().mockResolvedValue(result);
  const select = vi.fn(() => ({ in: inFilter }));
  from.mockReturnValue({ select } as never);
  return { select, inFilter };
}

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

it("adds each person's current name to admin alerts", async () => {
  const ana = '11111111-1111-4111-8111-111111111111';
  const ben = '22222222-2222-4222-8222-222222222222';
  rpc.mockResolvedValue(answer([inboxRow('a', ana), inboxRow('b', ben), inboxRow('c', ana), inboxRow('d', null)]));
  const { select, inFilter } = mockProfiles({
    data: [{ id: ana, display_name: ' Ana Cruz ' }, { id: ben, display_name: '' }], error: null,
  });
  const res = await GET(new Request(url));
  expect(res.status).toBe(200);
  expect(from).toHaveBeenCalledWith('profiles');
  expect(select).toHaveBeenCalledWith('id, display_name');
  expect(inFilter).toHaveBeenCalledWith('id', [ana, ben]);
  const { notifications } = await res.json() as { notifications: { id: string; actor_name: string | null }[] };
  expect(notifications.map((item) => [item.id, item.actor_name])).toEqual([
    ['a', 'Ana Cruz'], ['b', null], ['c', 'Ana Cruz'], ['d', null],
  ]);
});

it('still lists admin alerts with their account IDs when the name lookup fails', async () => {
  const rows = [inboxRow('a', '11111111-1111-4111-8111-111111111111')];
  rpc.mockResolvedValue(answer(rows));
  const lookupError = { message: 'profiles unavailable' };
  mockProfiles({ data: null, error: lookupError });
  const res = await GET(new Request(url));
  expect(res.status).toBe(200);
  expect((await res.json()).notifications).toEqual(rows);
  expect(reportError).toHaveBeenCalledWith('admin', lookupError);
});

it('leaves teacher alerts as the database returns them', async () => {
  requireAdmin.mockResolvedValue({ id: 'current-teacher', email: null, role: 'teacher' });
  const rows = [{
    id: 'quiz', action: 'Student completed a quiz', occurred_at: '2026-12-10T01:00:00Z', read_at: null,
    class_id: 'biology-1', class_name: 'Biology', student_name: 'Sam Student',
  }];
  rpc.mockResolvedValue(answer(rows));
  const res = await getTeacherInbox(new Request('http://localhost/api/teacher/notifications'));
  expect((await res.json()).notifications).toEqual(rows);
  expect(from).not.toHaveBeenCalled();
});
