'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { formatNotificationTime } from '@/lib/student-notifications';
import { BellIcon } from './NotificationBell';

type Notification = {
  id: string;
  actor_id?: string | null;
  actor_name?: string | null;
  class_id?: string;
  class_name?: string;
  student_name?: string | null;
  action: string;
  occurred_at: string;
  read_at: string | null;
};

export default function ActivityNotificationBell({ role }: { role: 'admin' | 'teacher' }) {
  const inboxPath = `/api/${role}/notifications`;
  const heading = role === 'admin' ? 'Admin notifications' : 'Teacher notifications';
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [readError, setReadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const seenIds = useRef<Set<string> | null>(null);
  const requests = useRef({ version: 0, marking: false });
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const headingId = useId();

  const refresh = useCallback(async () => {
    const request = requests.current;
    if (request.marking) return;
    const version = ++request.version;
    try {
      const res = await apiFetch(inboxPath);
      if (version !== request.version) return;
      if (res.status === 401 || res.status === 403) {
        seenIds.current = null;
        setNotifications([]);
        setAnnouncement('');
      }
      if (!res.ok || !Array.isArray(res.data.notifications)) throw new Error('Could not load notifications');
      const next = res.data.notifications as Notification[];
      const previous = seenIds.current;
      seenIds.current = new Set(next.map((item) => item.id));
      const arrived = previous ? next.filter((item) => !item.read_at && !previous.has(item.id)).length : 0;
      if (arrived > 0) setAnnouncement(`${arrived} new ${role} notification${arrived === 1 ? '' : 's'}`);
      setNotifications(next);
      setLoadError(false);
    } catch {
      if (version === request.version) setLoadError(true);
    }
  }, [inboxPath, role]);

  useEffect(() => {
    const request = requests.current;
    const refreshVisible = () => { if (!document.hidden) void refresh(); };
    const first = setTimeout(refreshVisible, 0);
    const interval = setInterval(refreshVisible, 30_000);
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      ++request.version;
      clearTimeout(first);
      clearInterval(interval);
      window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!button.current?.contains(target) && !panel.current?.contains(target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const markRead = async (ids: string[]) => {
    const request = requests.current;
    if (request.marking) return;
    request.marking = true;
    const version = ++request.version;
    setSaving(true);
    setReadError(false);
    try {
      const res = await apiFetch(inboxPath, { method: 'POST', body: { ids } });
      if (version !== request.version) return;
      if (!res.ok) throw new Error('Could not mark notifications as read');
      const readAt = new Date().toISOString();
      const marked = new Set(ids);
      setNotifications((current) => current?.map((item) => marked.has(item.id) ? { ...item, read_at: readAt } : item) ?? null);
    } catch {
      if (version === request.version) setReadError(true);
    } finally {
      request.marking = false;
      if (version === request.version) {
        setSaving(false);
        void refresh();
      }
    }
  };

  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    const place = () => {
      el.style.transform = '';
      const margin = 16;
      const box = el.getBoundingClientRect();
      const shift =
        box.right > window.innerWidth - margin
          ? window.innerWidth - margin - box.right
          : box.left < margin
            ? margin - box.left
            : 0;
      if (shift) el.style.transform = `translateX(${Math.round(shift)}px)`;
    };
    place();
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
      el.style.transform = '';
    };
  }, [open]);

  const unread = notifications?.filter((item) => !item.read_at) ?? [];
  return (
    <div className="inline-flex items-center sm:relative">
      <span className="sr-only" role="status">{announcement}</span>
      <button
        ref={button}
        type="button"
        title={heading}
        aria-label={unread.length ? `${heading} (${unread.length} unread)` : heading}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          setOpen(!open);
          if (!open) void refresh();
        }}
        className={`${open ? 'brass' : 'brass-ring'} inline-flex min-h-9 min-w-9 items-center justify-center rounded-md px-2.5`}
      >
        <BellIcon ringing={unread.length > 0} />
        {unread.length > 0 && (
          <span aria-hidden="true" className="ml-1.5 rounded-full bg-pencil px-1.5 py-0.5 font-sans text-[11px] font-bold leading-none text-[#fbf7ee]">
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>

      {open && (
        <div ref={panel} id={panelId} role="region" aria-labelledby={headingId} className="paper paper-shadow absolute inset-x-0 top-[calc(100%+6px)] z-50 rounded-lg border border-ink/15 p-3.5 text-ink sm:inset-x-auto sm:left-0 sm:top-[calc(100%+10px)] sm:w-96 sm:max-w-[calc(100vw-2rem)]">
          <div className="flex items-center justify-between gap-2 border-b border-ink/15 pb-2">
            <h2 id={headingId} className="font-serif text-base font-semibold">{heading}</h2>
            {unread.length > 0 && (
              <button type="button" disabled={saving} onClick={() => void markRead(unread.map((item) => item.id))} className="min-h-9 rounded-md px-2 text-xs font-semibold text-brass-ink hover:underline disabled:opacity-50">
                Mark all as read
              </button>
            )}
          </div>
          {loadError && (
            <p role="status" className="my-3 text-sm text-muted">
              Could not refresh notifications. <button type="button" onClick={() => void refresh()} className="font-semibold underline">Try again</button>
            </p>
          )}
          {readError && <p role="status" className="my-3 text-sm text-muted">Could not mark notifications as read. Try again.</p>}
          {!loadError && notifications === null && <p className="py-4 text-sm text-muted">Loading notifications…</p>}
          {!loadError && notifications?.length === 0 && <p className="py-4 text-sm text-muted">No notifications yet.</p>}
          {!!notifications?.length && (
            <ul className="mt-2 max-h-80 divide-y divide-ink/10 overflow-y-auto">
              {notifications.map((item) => (
                <li key={item.id} className={`flex items-start justify-between gap-2 rounded px-2 py-2.5 ${item.read_at ? '' : 'bg-brass/12'}`}>
                  <div className="min-w-0">
                    <p className="break-words font-serif text-sm font-semibold">{item.action}</p>
                    <time dateTime={item.occurred_at} className="block text-xs text-muted">{formatNotificationTime(item.occurred_at)}</time>
                    {item.actor_name
                      ? <p className="break-words text-xs text-muted">{item.actor_name}</p>
                      : item.actor_id && <p className="break-all text-xs text-muted">Account ID {item.actor_id}</p>}
                    {item.class_id && (
                      <p className="break-words text-xs text-muted">
                        {item.student_name && <>{item.student_name} · </>}
                        <Link href={`/teacher/classes/${item.class_id}`} onClick={() => setOpen(false)} className="font-semibold text-brass-ink hover:underline">
                          {item.class_name || 'Open class'}
                        </Link>
                      </p>
                    )}
                  </div>
                  {!item.read_at && (
                    <button type="button" disabled={saving} onClick={() => void markRead([item.id])} aria-label={`Mark as read: ${item.action}${item.actor_name ? `, ${item.actor_name}` : ''}`} className="shrink-0 rounded px-1 py-2 text-xs font-semibold text-brass-ink hover:underline disabled:opacity-50">
                      Mark read
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Link href={role === 'admin' ? '/admin/users' : '/teacher'} onClick={() => setOpen(false)} className="mt-3 inline-flex text-xs font-semibold text-brass-ink hover:underline">
            {role === 'admin' ? 'Manage users' : 'My classes'}
          </Link>
        </div>
      )}
    </div>
  );
}
