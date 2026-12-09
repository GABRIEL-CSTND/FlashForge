// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

type Option = { classId: string; className: string; assignmentId: string | null; dueAt: string | null };

const state = vi.hoisted(() => ({
  classes: [] as { classId: string; className: string; assignmentId: string | null; dueAt: string | null }[],
  calls: [] as { method: string; path: string; body?: unknown }[],
  failNext: null as null | { status: number; error: string },
}));

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-client')>();
  return {
    ...actual,
    apiFetch: vi.fn(async (path: string, init: { method?: string; body?: unknown } = {}) => {
      const method = init.method ?? 'GET';
      state.calls.push({ method, path, body: init.body });
      if (state.failNext) {
        const f = state.failNext;
        state.failNext = null;
        return { ok: false, status: f.status, data: { error: f.error } };
      }
      if (method === 'GET') return { ok: true, status: 200, data: { setId: 's1', title: 'Photosynthesis', classes: state.classes } };
      const { classIds, dueAt } = init.body as { classIds: string[]; dueAt: string | null };
      const assigned: string[] = [];
      const alreadyAssigned: string[] = [];
      for (const id of classIds) {
        const c = state.classes.find((x) => x.classId === id)!;
        if (c.assignmentId) alreadyAssigned.push(id);
        else {
          c.assignmentId = `a-${id}`;
          c.dueAt = dueAt;
          assigned.push(id);
        }
      }
      return { ok: true, status: 201, data: { ok: true, assigned, alreadyAssigned } };
    }),
  };
});

import AssignPanel from '@/components/AssignPanel';
import { toLocalInputValue } from '@/lib/due-dates';

beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  Reflect.deleteProperty(HTMLElement.prototype, 'checkVisibility');
});

const onClose = vi.fn();
const panel = () => render(<AssignPanel setId="s1" setTitle="Photosynthesis" onClose={onClose} />);
const checkbox = (name: string) => screen.getByRole('checkbox', { name: new RegExp(name) }) as HTMLInputElement;
const nextWeekLocal = () => toLocalInputValue(new Date(Date.now() + 7 * 86_400_000).toISOString());

beforeEach(() => {
  const options: Option[] = [
    { classId: 'c1', className: 'Bio 101', assignmentId: null, dueAt: null },
    { classId: 'c2', className: 'Bio 102', assignmentId: null, dueAt: null },
    { classId: 'c3', className: 'Chem', assignmentId: 'a-c3', dueAt: '2099-01-15T17:00:00Z' },
  ];
  state.classes = options;
  state.calls = [];
  state.failNext = null;
  onClose.mockReset();
});
afterEach(cleanup);

describe('AssignPanel', () => {
  it('lists the teacher\'s classes and marks ones that already have the set', async () => {
    panel();
    expect(await screen.findByRole('checkbox', { name: /Bio 101/ })).toBeTruthy();
    expect(checkbox('Chem').checked).toBe(true);
    expect(checkbox('Chem').disabled).toBe(true);
    expect(checkbox('Chem').closest('label')!.textContent).toMatch(/Assignment · due /);
    expect(screen.getByRole('button', { name: 'Assign' }).hasAttribute('disabled')).toBe(true);
  });

  it('assigns to the chosen classes with a due date and confirms by name', async () => {
    panel();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Bio 101/ }));
    fireEvent.click(checkbox('Bio 102'));
    const due = nextWeekLocal();
    fireEvent.change(screen.getByLabelText('Due date (optional)'), { target: { value: due } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));

    expect((await screen.findByRole('status')).textContent).toBe('Assigned to Bio 101 and Bio 102.');
    expect(state.calls.find((c) => c.method === 'POST')?.body).toEqual({ classIds: ['c1', 'c2'], category: 'assignment', dueAt: new Date(due).toISOString(), allowSourceMaterial: false, allowBack: true });
    await waitFor(() => expect(checkbox('Bio 101').disabled).toBe(true));
  });

  it('assigns with no due date when the date is left empty', async () => {
    panel();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Bio 101/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await screen.findByRole('status');
    expect(state.calls.find((c) => c.method === 'POST')?.body).toEqual({ classIds: ['c1'], category: 'assignment', dueAt: null, allowSourceMaterial: false, allowBack: true });
  });

  it('can post a quiz with going back disabled', async () => {
    panel();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Bio 101/ }));
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'quiz' } });
    const back = screen.getByRole('checkbox', { name: 'Allow going back' }) as HTMLInputElement;
    expect(back.checked).toBe(true);
    fireEvent.click(back);
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await screen.findByRole('status');
    expect(state.calls.find((c) => c.method === 'POST')?.body).toMatchObject({ category: 'quiz', allowBack: false });
  });

  it('omits the due date when sharing a learning material', async () => {
    panel();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Bio 101/ }));
    fireEvent.change(screen.getByLabelText('Due date (optional)'), { target: { value: nextWeekLocal() } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'material' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Share source material with students/ }));
    expect(screen.queryByLabelText('Due date (optional)')).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Allow going back' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await screen.findByRole('status');
    expect(state.calls.find((c) => c.method === 'POST')?.body).toEqual({ classIds: ['c1'], category: 'material', dueAt: null, allowSourceMaterial: true });
  });

  it('refuses a due date in the past without calling the server', async () => {
    panel();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Bio 101/ }));
    fireEvent.change(screen.getByLabelText('Due date (optional)'), { target: { value: '2020-01-01T09:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That due date has already passed.');
    expect(state.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('shows the server\'s error', async () => {
    panel();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Bio 101/ }));
    state.failNext = { status: 404, error: 'Class not found.' };
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Class not found.');
  });

  it('points to the Teacher dashboard when there are no classes yet', async () => {
    state.classes = [];
    panel();
    const link = await screen.findByRole('link', { name: 'Create one on the Teacher dashboard' });
    expect(link.getAttribute('href')).toBe('/teacher');
    expect(screen.queryByRole('button', { name: 'Assign' })).toBeNull();
  });

  it.each([false, true])('wraps across visible enabled controls (checkVisibility available: %s)', async (native) => {
    // jsdom has no layout. Supply geometry only for the missing API case.
    const layout = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(
      () => [new DOMRect()] as unknown as DOMRectList,
    );
    const visibility = vi.fn(() => true);
    if (native) Object.defineProperty(HTMLElement.prototype, 'checkVisibility', { configurable: true, value: visibility });
    panel();
    const dialog = screen.getByRole('dialog', { name: 'Assign to class' });
    const close = screen.getByRole('button', { name: 'Close' });
    expect(document.activeElement).toBe(close);
    expect(dialog.getAttribute('aria-describedby')).toBe(screen.getByText('Photosynthesis').id);

    await screen.findByRole('checkbox', { name: /Bio 101/ });
    const category = screen.getByLabelText('Category');
    const tail = document.createElement('div');
    tail.innerHTML = '<button hidden>Hidden</button><span inert><button>Inert</button></span><button disabled>Disabled</button><input type="hidden">';
    dialog.append(tail);
    expect(fireEvent.keyDown(close, { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(category);
    expect(fireEvent.keyDown(category, { key: 'Tab', shiftKey: true })).toBe(false);
    expect(document.activeElement).toBe(close);
    if (native) expect(visibility).toHaveBeenCalledWith({ checkVisibilityCSS: true });
    layout.mockRestore();
    Reflect.deleteProperty(HTMLElement.prototype, 'checkVisibility');
  });

  it('restores the opener after dismissing and discards unsubmitted selections', async () => {
    const opener = render(<button>Assign this set</button>).getByRole('button');
    opener.focus();
    const first = panel();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Bio 101/ }));
    first.unmount();
    expect(document.activeElement).toBe(opener);
    expect(state.calls.some((call) => call.method === 'POST')).toBe(false);

    panel();
    expect((await screen.findByRole('checkbox', { name: /Bio 101/ }) as HTMLInputElement).checked).toBe(false);
  });

  it('closes with the Close button or Escape', async () => {
    panel();
    await screen.findByRole('checkbox', { name: /Bio 101/ });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
