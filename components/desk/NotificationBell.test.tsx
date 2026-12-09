// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { StudentClassPostSource } from '@/lib/student-notifications';

type ChannelCallback = (payload?: unknown) => void;

const state = vi.hoisted(() => ({
  user: { id: 'stu-1', email: 'student@example.com' } as { id: string; email: string } | null,
  profile: { role: 'student', roleChosenAt: '2026-10-20', displayName: 'Sam Student' } as {
    role: string;
    roleChosenAt: string;
    displayName: string | null;
  } | null,
  pathname: '/classes',
  classes: [] as StudentClassPostSource[],
  adminInbox: [] as { id: string; actor_id: string; actor_name?: string | null; action: string; occurred_at: string; read_at: string | null }[],
  teacherInbox: [] as { id: string; action: string; occurred_at: string; read_at: string | null; class_id: string; class_name: string; student_name: string }[],
  channelListeners: [] as { event: string; filter: Record<string, unknown>; callback: ChannelCallback }[],
  removeChannelCalls: 0,
}));

vi.mock('next/navigation', () => ({ usePathname: () => state.pathname }));
vi.mock('@/lib/auth', () => ({
  useUser: () => ({ user: state.user, loading: false }),
  signInWithGoogle: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('@/components/ProfileProvider', () => ({
  useProfile: () => ({ profile: state.profile }),
}));
vi.mock('@/lib/api-client', () => ({
  apiFetch: vi.fn(async (path: string, init?: { method: string; body: { ids: string[] } }) => {
    if (path === '/api/student/classes') {
      return { ok: true, status: 200, data: { classes: state.classes } };
    }
    if (path === '/api/admin/notifications') {
      if (init?.method === 'POST') {
        state.adminInbox = state.adminInbox.map((item) => init.body.ids.includes(item.id)
          ? { ...item, read_at: new Date().toISOString() }
          : item);
      }
      return { ok: true, status: 200, data: { notifications: state.adminInbox } };
    }
    if (path === '/api/teacher/notifications') {
      if (init?.method === 'POST') {
        state.teacherInbox = state.teacherInbox.map((item) => init.body.ids.includes(item.id)
          ? { ...item, read_at: new Date().toISOString() }
          : item);
      }
      return { ok: true, status: 200, data: { notifications: state.teacherInbox } };
    }
    return { ok: false, status: 404, data: { error: 'Not found' } };
  }),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    channel: vi.fn(() => {
      const ch = {
        on: (event: string, filter: Record<string, unknown>, callback: ChannelCallback) => {
          state.channelListeners.push({ event, filter, callback });
          return ch;
        },
        subscribe: () => ch,
        unsubscribe: () => {},
      };
      return ch;
    }),
    removeChannel: vi.fn(async () => {
      state.removeChannelCalls += 1;
    }),
  },
}));

import CardBox from '@/components/desk/CardBox';
import NotificationBell from '@/components/desk/NotificationBell';
import { apiFetch } from '@/lib/api-client';
import {
  buildStudentNotifications,
  clearNotificationMemoryForTests,
  formatNotificationTime,
  storageKeyForUser,
  TEACHER_POST_EVENT,
} from '@/lib/student-notifications';

const SAMPLE_CLASSES: StudentClassPostSource[] = [
  {
    id: 'cls-bio',
    name: 'Biology 101',
    teacherName: 'Ms. Reyes',
    assignments: [
      {
        id: 'assign-1',
        setId: 'set-photo',
        setTitle: 'Photosynthesis Deck',
        studyType: 'flashcard',
        category: 'assignment',
        dueAt: '2026-12-01T17:00:00Z',
        createdAt: '2026-11-27T10:00:00Z',
      },
      {
        id: 'quiz-1',
        setId: 'set-cells',
        setTitle: 'Cell Organelles Quiz',
        studyType: 'multiple_choice',
        category: 'quiz',
        dueAt: null,
        createdAt: '2026-11-28T01:30:00Z',
      },
      {
        id: 'mat-1',
        setId: 'set-guide',
        setTitle: 'Mitosis Study Guide',
        studyType: 'flashcard',
        category: 'material',
        dueAt: null,
        createdAt: '2026-11-26T08:00:00Z',
      },
    ],
  },
];

beforeEach(() => {
  state.user = { id: 'stu-1', email: 'student@example.com' };
  state.profile = { role: 'student', roleChosenAt: '2026-10-20', displayName: 'Sam Student' };
  state.pathname = '/classes';
  state.classes = structuredClone(SAMPLE_CLASSES);
  state.adminInbox = [];
  state.teacherInbox = [];
  state.channelListeners = [];
  state.removeChannelCalls = 0;
  localStorage.clear();
  clearNotificationMemoryForTests();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  clearNotificationMemoryForTests();
  vi.clearAllMocks();
});

describe('student notification bell (#110)', () => {
  it('renders in the student navigation bar with cohesive theme classes and accessible ARIA attributes', async () => {
    render(<CardBox />);
    const bell = await screen.findByRole('button', { name: 'Notifications (3 unread)' });
    expect(bell.getAttribute('aria-expanded')).toBe('false');
    // A disclosure button, not a menu button: the list is a region of links
    expect(bell.getAttribute('aria-haspopup')).toBeNull();
    // Uses brass-ring when closed, matching the desk palette
    expect(bell.className).toContain('brass-ring');
    expect(bell.className).toContain('rounded-md');

    const badge = screen.getByTestId('notification-badge');
    expect(badge.textContent).toBe('3');
    expect(badge.className).toContain('bg-pencil');

    // The first load is quiet for screen readers; the bell's label has the count
    const live = document.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe('');

    // Opening switches the button to brass and opens the warm cream paper popover
    fireEvent.click(bell);
    expect(bell.getAttribute('aria-expanded')).toBe('true');
    expect(bell.className).toContain('brass');

    const region = screen.getByRole('region', { name: 'New from your teachers' });
    expect(region.className).toContain('paper');
    expect(region.className).toContain('paper-shadow');
    expect(region.className).toContain('rounded-lg');

    // On a phone the list hangs from the card box's front, as wide as it; from
    // 640px it hangs from the bell and opens to the right
    expect(region.className).toContain('inset-x-0');
    expect(region.className).toContain('sm:left-0');
    const wrapperClasses = region.parentElement?.className.split(' ') ?? [];
    expect(wrapperClasses).toContain('sm:relative');
    expect(wrapperClasses).not.toContain('relative');
  });

  it('hides the notification bell for teachers, admins, and signed-out visitors', () => {
    state.profile = { role: 'teacher', roleChosenAt: '2026-10-20', displayName: 'Ms. Reyes' };
    const { rerender } = render(<NotificationBell />);
    expect(screen.queryByRole('button', { name: /Notifications/i })).toBeNull();

    state.profile = { role: 'admin', roleChosenAt: '2026-10-20', displayName: 'Admin' };
    rerender(<NotificationBell />);
    expect(screen.queryByRole('button', { name: /Notifications/i })).toBeNull();

    state.user = null;
    state.profile = null;
    rerender(<NotificationBell />);
    expect(screen.queryByRole('button', { name: /Notifications/i })).toBeNull();
  });

  it('lists recent teacher posts newest first with titles, timestamps, and unread highlights, and navigates directly on click while marking as read', async () => {
    render(<NotificationBell />);
    const bell = await screen.findByRole('button', { name: 'Notifications (3 unread)' });
    fireEvent.click(bell);

    const list = screen.getByRole('list', { name: 'Recent teacher posts' });
    const links = within(list).getAllByRole('link');
    expect(links).toHaveLength(3);

    // Sorted newest first: Cell Organelles Quiz -> Photosynthesis Deck -> Mitosis Study Guide
    expect(links[0].textContent).toContain('Cell Organelles Quiz');
    expect(links[0].textContent).toContain('Quiz · Multiple choice · Biology 101 (Ms. Reyes)');
    expect(links[0].getAttribute('href')).toBe('/sets/set-cells?assignment=quiz-1');
    expect(links[0].getAttribute('data-unread')).toBe('true');
    expect(links[0].querySelector('time')?.getAttribute('dateTime')).toBe('2026-11-28T01:30:00Z');

    expect(links[1].textContent).toContain('Photosynthesis Deck');
    expect(links[1].getAttribute('href')).toBe('/sets/set-photo?assignment=assign-1');
    expect(links[1].getAttribute('data-unread')).toBe('true');

    expect(links[2].textContent).toContain('Mitosis Study Guide');
    expect(links[2].getAttribute('href')).toBe('/sets/set-guide?material=mat-1');
    expect(links[2].getAttribute('data-unread')).toBe('true');

    // Selecting the first item marks it as read, updates the badge counter, and closes the dropdown
    links[0].addEventListener('click', (e) => e.preventDefault(), { once: true });
    fireEvent.click(links[0]);
    expect(screen.queryByRole('region', { name: 'New from your teachers' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Notifications (2 unread)' })).toBeTruthy();
    expect(screen.getByTestId('notification-badge').textContent).toBe('2');

    // Re-opening shows the clicked item as read (no unread highlight) while others stay unread
    fireEvent.click(screen.getByRole('button', { name: 'Notifications (2 unread)' }));
    const updatedLinks = within(screen.getByRole('list', { name: 'Recent teacher posts' })).getAllByRole('link');
    expect(updatedLinks[0].getAttribute('data-unread')).toBe('false');
    expect(updatedLinks[1].getAttribute('data-unread')).toBe('true');
    expect(updatedLinks[2].getAttribute('data-unread')).toBe('true');
  });

  it('marks all notifications as read and persists read state across sessions in localStorage', async () => {
    const firstSession = render(<NotificationBell />);
    const bell = await screen.findByRole('button', { name: 'Notifications (3 unread)' });
    fireEvent.click(bell);

    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));

    // Unread badge disappears and button label updates to "Notifications"
    await waitFor(() => {
      expect(screen.queryByTestId('notification-badge')).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
    expect(screen.getByText('All caught up')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).toBeNull();

    // Persisted in localStorage under the student's key
    const saved = JSON.parse(localStorage.getItem(storageKeyForUser('stu-1')) ?? '[]');
    expect(saved).toEqual(expect.arrayContaining(['assign-1', 'quiz-1', 'mat-1']));

    // Unmount and mount a fresh session: read state is preserved
    firstSession.unmount();
    render(<NotificationBell />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
    });
    expect(screen.queryByTestId('notification-badge')).toBeNull();
  });

  it('automatically updates the unread badge in real time when a teacher publishes a new deck or activity', async () => {
    render(<NotificationBell />);
    const bell = await screen.findByRole('button', { name: 'Notifications (3 unread)' });
    fireEvent.click(bell);
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.queryByTestId('notification-badge')).toBeNull();

    // Teacher publishes a brand new flashcard activity in Biology 101
    state.classes = [
      {
        ...SAMPLE_CLASSES[0],
        assignments: [
          ...SAMPLE_CLASSES[0].assignments,
          {
            id: 'assign-new',
            setId: 'set-genetics',
            setTitle: 'Genetics & DNA Flashcards',
            studyType: 'flashcard',
            category: 'assignment',
            dueAt: null,
            createdAt: '2026-11-28T02:20:00Z',
          },
        ],
      },
    ];

    // Trigger Supabase Realtime postgres_changes listener for assignments
    const assignmentsListener = state.channelListeners.find(
      (l) => l.event === 'postgres_changes' && l.filter.table === 'assignments'
    );
    expect(assignmentsListener).toBeTruthy();
    await act(async () => {
      assignmentsListener!.callback({ new: { id: 'assign-new' } });
    });

    // Unread badge automatically increments to 1 for the new post
    expect(await screen.findByRole('button', { name: 'Notifications (1 unread)' })).toBeTruthy();
    expect(screen.getByTestId('notification-badge').textContent).toBe('1');
    // Screen readers hear about the new post
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe('1 new post from your teachers');

    // Also responds to same-tab teacher post event
    state.classes[0].assignments.push({
      id: 'quiz-new',
      setId: 'set-evolution',
      setTitle: 'Evolution Pop Quiz',
      studyType: 'true_false',
      category: 'quiz',
      dueAt: null,
      createdAt: '2026-11-28T02:25:00Z',
    });
    await act(async () => {
      window.dispatchEvent(new Event(TEACHER_POST_EVENT));
    });
    expect(await screen.findByRole('button', { name: 'Notifications (2 unread)' })).toBeTruthy();
  });

  it('closes the dropdown on Escape or clicking outside', async () => {
    render(<NotificationBell />);
    const bell = await screen.findByRole('button', { name: 'Notifications (3 unread)' });
    fireEvent.click(bell);
    expect(screen.getByRole('region', { name: 'New from your teachers' })).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'New from your teachers' })).toBeNull();

    fireEvent.click(bell);
    expect(screen.getByRole('region', { name: 'New from your teachers' })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('region', { name: 'New from your teachers' })).toBeNull();
  });
});

it('shows admins an inbox with server-persisted read status and clears it on account change', async () => {
  state.profile = { role: 'admin', roleChosenAt: '2026-10-20', displayName: 'Admin' };
  const registration = {
    id: 'registration', actor_id: 'student-1', action: 'New user registered', occurred_at: new Date().toISOString(), read_at: null,
  };
  state.adminInbox = [{ ...registration, id: 'signin', action: 'Signed in' }, registration];
  const view = render(<CardBox />);
  fireEvent.click(await screen.findByRole('button', { name: 'Admin notifications (2 unread)' }));
  const panel = screen.getByRole('region', { name: 'Admin notifications' });
  expect(within(panel).getByText('New user registered')).toBeTruthy();

  fireEvent.click(within(panel).getByRole('button', { name: 'Mark as read: New user registered' }));
  await screen.findByRole('button', { name: 'Admin notifications (1 unread)' });
  fireEvent.click(within(panel).getByRole('button', { name: 'Mark all as read' }));
  await screen.findByRole('button', { name: 'Admin notifications' });
  expect(state.adminInbox.every((item) => item.read_at)).toBe(true);

  view.unmount();
  const nextView = render(<CardBox />);
  fireEvent.click(screen.getByRole('button', { name: 'Admin notifications' }));
  expect(await screen.findByText('New user registered')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Mark all as read' })).toBeNull();
  state.adminInbox = [{ ...registration, id: 'study', action: 'Completed a study attempt' }, ...state.adminInbox];
  fireEvent.focus(window);
  await screen.findByRole('button', { name: 'Admin notifications (1 unread)' });
  expect(screen.getByText('Completed a study attempt')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Mark as read: New user registered' })).toBeNull();
  state.user = { id: 'another-admin', email: 'another@example.com' };
  state.adminInbox = [];
  nextView.rerender(<CardBox />);
  expect(screen.queryByText('New user registered')).toBeNull();
  expect(screen.getByRole('button', { name: 'Admin notifications' }).getAttribute('aria-expanded')).toBe('false');
});

it("shows the person's name on admin alerts and falls back to the account ID", async () => {
  state.profile = { role: 'admin', roleChosenAt: '2026-10-20', displayName: 'Admin' };
  const occurred_at = new Date().toISOString();
  state.adminInbox = [
    { id: 'named', actor_id: '11111111-1111-4111-8111-111111111111', actor_name: 'Ana Cruz', action: 'Signed in', occurred_at, read_at: null },
    { id: 'unnamed', actor_id: '22222222-2222-4222-8222-222222222222', actor_name: null, action: 'Signed in', occurred_at, read_at: null },
  ];
  render(<CardBox />);
  fireEvent.click(await screen.findByRole('button', { name: 'Admin notifications (2 unread)' }));
  const panel = screen.getByRole('region', { name: 'Admin notifications' });
  expect(within(panel).getByText('Ana Cruz')).toBeTruthy();
  expect(within(panel).queryByText(/11111111-1111/)).toBeNull();
  expect(within(panel).getByText('Account ID 22222222-2222-4222-8222-222222222222')).toBeTruthy();
  expect(within(panel).getByRole('button', { name: 'Mark as read: Signed in, Ana Cruz' })).toBeTruthy();
  expect(within(panel).getByRole('button', { name: 'Mark as read: Signed in' })).toBeTruthy();
});

it('shows a teacher the student activity for their class with an unread badge and class link', async () => {
  state.profile = { role: 'teacher', roleChosenAt: '2026-10-20', displayName: 'Teacher' };
  state.teacherInbox = [{
    id: 'quiz', action: 'Student completed a quiz', occurred_at: new Date().toISOString(), read_at: null,
    class_id: 'biology-1', class_name: 'Biology', student_name: 'Sam Student',
  }];
  render(<CardBox />);
  fireEvent.click(await screen.findByRole('button', { name: 'Teacher notifications (1 unread)' }));
  const panel = screen.getByRole('region', { name: 'Teacher notifications' });
  expect(within(panel).getByText('Student completed a quiz')).toBeTruthy();
  expect(within(panel).getByText(/Sam Student/)).toBeTruthy();
  expect(within(panel).getByRole('link', { name: 'Biology' }).getAttribute('href')).toBe('/teacher/classes/biology-1');
  fireEvent.click(within(panel).getByRole('button', { name: 'Mark all as read' }));
  await screen.findByRole('button', { name: 'Teacher notifications' });
  expect(state.teacherInbox[0].read_at).toBeTruthy();
});

it('clamps NotificationBell within the viewport, shows a retryable error state, and ignores stale responses (#203)', async () => {
  const originalInnerWidth = window.innerWidth;
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 640 });
  let rightEdge = 790;
  const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.getAttribute('role') === 'region') {
      return { x: rightEdge - 384, y: 80, left: rightEdge - 384, top: 80, right: rightEdge, bottom: 280, width: 384, height: 200, toJSON: () => ({}) } as DOMRect;
    }
    return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect;
  });

  try {
    // Both initial mount fetch and click-open fetch fail -> should show error + Try again, not "No teacher posts yet"
    state.classes = [];
    const defaultImpl = vi.mocked(apiFetch).getMockImplementation()!;
    vi.mocked(apiFetch).mockRejectedValue(new Error('offline'));
    const view = render(<NotificationBell />);
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    const panel = screen.getByRole('region', { name: 'New from your teachers' });
    expect(panel.className).toContain('sm:max-w-[calc(100vw-2rem)]');
    expect(panel.style.transform).toBe('translateX(-166px)');

    expect(await within(panel).findByText(/Could not refresh notifications/)).toBeTruthy();
    expect(within(panel).queryByText(/No teacher posts yet/)).toBeNull();

    // Restore implementation and retry
    vi.mocked(apiFetch).mockImplementation(defaultImpl);
    state.classes = [
      {
        id: 'c1',
        name: 'Biology',
        teacherName: 'Ms. Cruz',
        assignments: [
          {
            id: 'a1',
            setId: 's1',
            setTitle: 'Cell Organelles',
            studyType: 'flashcard',
            category: 'assignment',
            createdAt: '2026-12-08T10:00:00Z',
          },
        ],
        files: [],
      },
    ];
    fireEvent.click(within(panel).getByRole('button', { name: 'Try again' }));
    expect(await within(panel).findByText('Cell Organelles')).toBeTruthy();

    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });
    rightEdge = 560;
    fireEvent(window, new Event('resize'));
    expect(panel.style.transform).toBe('');

    // Stale in-flight response for previous user must not overwrite new user's list
    let resolveStale!: (v: { ok: boolean; status: number; data: Record<string, unknown> }) => void;
    vi.mocked(apiFetch).mockImplementationOnce(
      () => new Promise((resolve) => { resolveStale = resolve; })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Notifications (1 unread)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Notifications (1 unread)' }));

    state.user = { id: 'stu-2', email: 'student2@example.com' };
    state.classes = [];
    view.rerender(<NotificationBell />);
    expect(await screen.findByText(/No teacher posts yet/)).toBeTruthy();

    await act(async () => {
      resolveStale({
        ok: true,
        status: 200,
        data: {
          classes: [
            {
              id: 'c-old',
              name: 'Old Class',
              teacherName: null,
              assignments: [
                { id: 'old-1', setId: 's-old', setTitle: 'Stale Quiz', studyType: 'quiz', category: 'quiz', createdAt: '2026-12-08T09:00:00Z' },
              ],
              files: [],
            },
          ],
        },
      });
    });
    expect(screen.queryByText('Stale Quiz')).toBeNull();
  } finally {
    rectSpy.mockRestore();
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth });
  }
});

it('aligns ActivityNotificationBell to the right and clamps horizontally within the viewport (#197)', async () => {
  state.profile = { role: 'admin', roleChosenAt: '2026-10-20', displayName: 'Admin' };
  const originalInnerWidth = window.innerWidth;
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 640 });
  let rightEdge = 780;
  const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.getAttribute('role') === 'region') {
      return { x: rightEdge - 384, y: 80, left: rightEdge - 384, top: 80, right: rightEdge, bottom: 280, width: 384, height: 200, toJSON: () => ({}) } as DOMRect;
    }
    return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect;
  });

  try {
    render(<CardBox />);
    fireEvent.click(await screen.findByRole('button', { name: 'Admin notifications' }));
    const panel = screen.getByRole('region', { name: 'Admin notifications' });
    expect(panel.className).toContain('sm:left-0');
    expect(panel.className).toContain('sm:top-[calc(100%+10px)]');
    expect(panel.className).toContain('sm:max-w-[calc(100vw-2rem)]');
    expect(panel.className).not.toContain('sm:right-0');
    // 640 - 16 - 780 = -156px
    expect(panel.style.transform).toBe('translateX(-156px)');

    // Resize to desktop where panel fits within viewport without shifting.
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });
    rightEdge = 560;
    fireEvent(window, new Event('resize'));
    expect(panel.style.transform).toBe('');
  } finally {
    rectSpy.mockRestore();
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth });
  }
});

describe('student-notifications helpers (#110)', () => {
  it('formats relative and calendar timestamps cleanly', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    expect(formatNotificationTime('2026-11-28T11:59:40Z', now)).toBe('Just now');
    expect(formatNotificationTime('2026-11-28T11:45:00Z', now)).toBe('15m ago');
    expect(formatNotificationTime('2026-11-28T09:00:00Z', now)).toBe('3h ago');
    expect(formatNotificationTime('2026-11-26T12:00:00Z', now)).toBe('2d ago');
    expect(formatNotificationTime('2026-11-01T12:00:00Z', now)).toContain('Nov');
  });

  it('builds notifications for assignments, quizzes, learning materials, and class files', () => {
    const items = buildStudentNotifications([
      {
        id: 'c1',
        name: 'Chemistry',
        teacherName: null,
        assignments: [
          {
            id: 'a1',
            setId: 's1',
            setTitle: 'Acids & Bases',
            studyType: 'flashcard',
            category: 'material',
            createdAt: '2026-11-20T10:00:00Z',
          },
        ],
        files: [
          {
            id: 'f1',
            name: 'Periodic-Table.pdf',
            createdAt: '2026-11-21T10:00:00Z',
          },
        ],
      },
    ]);
    expect(items.map((i) => ({ id: i.id, title: i.title, href: i.href }))).toEqual([
      { id: 'file:f1', title: 'Periodic-Table.pdf', href: '/classes' },
      { id: 'a1', title: 'Acids & Bases', href: '/sets/s1?material=a1' },
    ]);
  });
});
