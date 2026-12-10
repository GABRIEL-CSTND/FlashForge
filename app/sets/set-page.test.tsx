// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const SET_ID = '00000000-0000-4000-8000-0000000000aa';
const OWNER = '00000000-0000-4000-8000-0000000000bb';
const CARD = '00000000-0000-4000-8000-0000000000cc';
const STUDENT = '00000000-0000-4000-8000-0000000000dd';
const ASSIGNMENT = '00000000-0000-4000-8000-0000000000ee';

type ApiResult = { ok: boolean; status: number; data: Record<string, unknown> };

const state = vi.hoisted(() => ({
  user: null as null | { id: string },
  set: null as null | Record<string, unknown>,
  cards: [] as Record<string, unknown>[],
  assignment: null as null | { id: string; setId: string; category: string; allow_back: boolean },
  assignmentError: false,
  sharedSource: false,
  sourceCalls: [] as { p_set_id: string; p_class_item_id: string | null }[],
  apiCalls: [] as { path: string; init: unknown }[],
  renameCalls: [] as { id: string; title: string }[],
  apiResult: null as null | ApiResult,
  // For tests that make more than one call: answers each call by path.
  respond: null as null | ((path: string, init: unknown) => ApiResult | Promise<ApiResult>),
  role: 'student' as string,
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: '00000000-0000-4000-8000-0000000000aa' }),
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/lib/auth', () => ({ useUser: () => ({ user: state.user, loading: false }) }));
vi.mock('@/components/ProfileProvider', () => ({
  useProfile: () => ({ profile: state.user ? { role: state.role, roleChosenAt: '2026-10-20', displayName: null } : null }),
}));
// The assign dialog has its own tests; here it only needs to open.
vi.mock('@/components/AssignPanel', () => ({ default: ({ setTitle }: { setTitle: string }) => <div role="dialog">Assign {setTitle}</div> }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (_name: string, params: { p_set_id: string; p_class_item_id: string | null }) => {
      state.sourceCalls.push(params);
      const owner = state.user?.id === state.set?.user_id;
      const shared = state.sharedSource && params.p_class_item_id === ASSIGNMENT;
      return { data: owner || shared ? {
        name: shared ? 'bio.pdf' : null,
        quotes: state.cards.filter((card) => card.source_excerpt).map((card) => ({
          id: card.id, excerpt: card.source_excerpt, location: card.source_location,
        })),
      } : null };
    },
    from: (table: string) => ({
      update: ({ title }: { title: string }) => ({
        eq: async (_column: string, id: string) => {
          state.renameCalls.push({ id, title });
          return { error: null };
        },
      }),
      select: () => ({
        eq: (_column: string, id: string) =>
          table === 'flashcard_sets'
            ? { single: async () => ({ data: state.set, error: state.set ? null : { message: 'not found' } }) }
            : table === 'assignments'
              ? { eq: (_column: string, setId: string) => ({ maybeSingle: async () => ({
                data: state.assignment?.id === id && state.assignment.setId === setId ? state.assignment : null,
                error: state.assignmentError ? { message: 'settings unavailable' } : null,
              }) }) }
              : { order: async () => ({ data: state.cards, error: null }) },
      }),
    }),
  },
}));
vi.mock('@/lib/api-client', () => ({
  apiFetch: vi.fn(async (path: string, init: unknown) => {
    state.apiCalls.push({ path, init });
    return state.respond ? state.respond(path, init) : state.apiResult!;
  }),
  errorMessage: (data: { error?: string }) => data.error ?? 'Something went wrong. Please try again.',
}));

import SetPage from '@/app/sets/[id]/page';

beforeEach(() => {
  state.user = { id: OWNER };
  state.set = { id: SET_ID, title: 'Photosynthesis', source_filename: 'bio.pdf', study_type: 'flashcard', user_id: OWNER };
  state.cards = [{ id: CARD, question: 'Pigment that absorbs light', answer: 'Chlorophyll', options: null, position: 0 }];
  state.sharedSource = false;
  state.assignment = { id: ASSIGNMENT, setId: SET_ID, category: 'assignment', allow_back: true };
  state.assignmentError = false;
  state.sourceCalls = [];
  state.apiCalls = [];
  state.renameCalls = [];
  state.apiResult = null;
  state.respond = null;
  state.role = 'student';
  vi.stubGlobal('confirm', vi.fn(() => true));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('study set page', () => {
  it('rejects an overlong name and lets the owner save a corrected name', async () => {
    render(<SetPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rename this set' }));
    const field = screen.getByRole('textbox', { name: 'Study guide name' });
    fireEvent.change(field, { target: { value: 'x'.repeat(257) } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    expect(screen.getByRole('alert').textContent).toBe('Name must be 256 characters or fewer.');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(state.renameCalls).toEqual([]);

    fireEvent.change(field, { target: { value: '  Biology notes  ' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Study guide name' })).toBeNull());
    expect(state.renameCalls).toEqual([{ id: SET_ID, title: 'Biology notes' }]);
  });

  it('lets the owner edit cards and shows the saved cards afterwards', async () => {
    state.apiResult = {
      ok: true,
      status: 200,
      data: { cards: [{ id: CARD, question: 'Green pigment that absorbs light', answer: 'Chlorophyll', options: null, position: 0 }] },
    };
    render(<SetPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit cards' }));
    expect(screen.getByRole('heading', { name: 'Edit cards' })).toBeTruthy();

    fireEvent.change(within(screen.getByRole('listitem', { name: 'Card 1' })).getByLabelText('Question'), {
      target: { value: 'Green pigment that absorbs light' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Green pigment that absorbs light')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Edit cards' })).toBeNull();
    expect(state.apiCalls).toEqual([
      {
        path: `/api/sets/${SET_ID}/cards`,
        init: { method: 'PUT', body: { cards: [{ id: CARD, question: 'Green pigment that absorbs light', answer: 'Chlorophyll' }] } },
      },
    ]);
  });

  it('stays in the editor and shows the error when saving fails', async () => {
    state.apiResult = { ok: false, status: 400, data: { error: 'Card 1: write an answer.', cardIndex: 0 } };
    render(<SetPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit cards' }));
    fireEvent.change(within(screen.getByRole('listitem', { name: 'Card 1' })).getByLabelText('Question'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Card 1: write an answer.');
    expect(screen.getByRole('heading', { name: 'Edit cards' })).toBeTruthy();
  });

  it('stays in the Enter cards tab on the set page across consecutive card saves without switching back to study view, keeping returned card ids (#105)', async () => {
    const NEW_1 = '00000000-0000-4000-8000-000000000099';
    const NEW_2 = '00000000-0000-4000-8000-00000000009a';
    let call = 0;
    state.respond = () => {
      call += 1;
      return {
        ok: true,
        status: 200,
        data: {
          cards:
            call === 1
              ? [
                  { id: CARD, question: 'Pigment that absorbs light', answer: 'Chlorophyll', options: null, position: 0 },
                  { id: NEW_1, question: 'Gas released', answer: 'Oxygen', options: null, position: 1 },
                ]
              : [
                  { id: CARD, question: 'Pigment that absorbs light', answer: 'Chlorophyll', options: null, position: 0 },
                  { id: NEW_1, question: 'Gas released', answer: 'Oxygen', options: null, position: 1 },
                  { id: NEW_2, question: 'Fluid inside chloroplast', answer: 'Stroma', options: null, position: 2 },
                ],
        },
      };
    };
    render(<SetPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit cards' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Enter cards' }));

    fireEvent.change(screen.getByLabelText('Question / Definition'), { target: { value: 'Gas released' } });
    fireEvent.change(screen.getByLabelText('Answer / Term'), { target: { value: 'Oxygen' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));

    expect((await screen.findByTestId('card-saved-badge')).textContent).toContain('Card saved!');
    expect(screen.getByRole('tab', { name: 'Enter cards' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Edit cards' })).toBeTruthy();
    expect(screen.getByTestId('card-counter').textContent).toBe('2 cards');

    fireEvent.change(screen.getByLabelText('Question / Definition'), { target: { value: 'Fluid inside chloroplast' } });
    fireEvent.change(screen.getByLabelText('Answer / Term'), { target: { value: 'Stroma' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));

    await waitFor(() => expect(state.apiCalls).toHaveLength(2));
    expect(state.apiCalls[1]).toEqual({
      path: `/api/sets/${SET_ID}/cards`,
      init: {
        method: 'PUT',
        body: {
          cards: [
            { id: CARD, question: 'Pigment that absorbs light', answer: 'Chlorophyll' },
            { id: NEW_1, question: 'Gas released', answer: 'Oxygen' },
            { question: 'Fluid inside chloroplast', answer: 'Stroma' },
          ],
        },
      },
    });
    expect(screen.getByTestId('card-counter').textContent).toBe('3 cards');
  });

  it.each([['teacher'], ['admin']])('offers a %s who owns the set "Assign to class"', async (role) => {
    state.role = role;
    render(<SetPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Assign to class' }));
    expect(screen.getByRole('dialog').textContent).toBe('Assign Photosynthesis');
  });

  it('does not offer "Assign to class" to a student who owns the set', async () => {
    render(<SetPage />);
    await screen.findByRole('button', { name: 'Edit cards' });
    expect(screen.queryByRole('button', { name: 'Assign to class' })).toBeNull();
  });

  it.each([
    ['another signed-in user', () => (state.user = { id: '00000000-0000-4000-8000-0000000000dd' })],
    ['someone signed out', () => (state.user = null)],
    ['anyone, on a legacy set with no owner', () => (state.set = { ...state.set!, user_id: null })],
  ])('shows no edit controls to %s', async (_label, setup) => {
    setup();
    render(<SetPage />);
    await screen.findByText('Pigment that absorbs light');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit cards' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Rename this set' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Assign to class' })).toBeNull();
  });
});

describe('assignment navigation (#102)', () => {
  beforeEach(() => {
    state.user = { id: STUDENT };
    state.assignment!.allow_back = false;
  });

  it('uses the class setting even when the address asks to allow going back', async () => {
    window.history.replaceState(null, '', `/sets/${SET_ID}?assignment=${ASSIGNMENT}&allowBack=true`);
    state.cards.push({ id: 'second-card', question: 'Plants give off this gas', answer: 'Oxygen', options: null, position: 1 });
    render(<SetPage />);
    expect(await screen.findByText('Forward-only ·')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.getByText('Card 2 of 2')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Previous/ })).toBeNull();
  });

  it.each(['unreadable', 'wrong set', 'wrong category', 'request failed', 'malformed'])(
    'blocks a class exam link when the assignment is %s', async (problem) => {
      const token = problem === 'malformed' ? 'bad-id' : ASSIGNMENT;
      window.history.replaceState(null, '', `/sets/${SET_ID}?assignment=${token}`);
      if (problem === 'unreadable') state.assignment = null;
      if (problem === 'wrong set') state.assignment!.setId = 'another-set';
      if (problem === 'wrong category') state.assignment!.category = 'material';
      if (problem === 'request failed') state.assignmentError = true;
      render(<SetPage />);
      expect(await screen.findByRole('alert')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Flip the card' })).toBeNull();
      expect(state.sourceCalls).toEqual([]);
    }
  );

  it('keeps review available when a former assessment is opened as a learning material', async () => {
    state.assignment!.category = 'material';
    window.history.replaceState(null, '', `/sets/${SET_ID}?material=${ASSIGNMENT}`);
    render(<SetPage />);
    expect(await screen.findByRole('button', { name: '← Previous' })).toBeTruthy();
    expect(screen.queryByText('Forward-only ·')).toBeNull();
  });
});

describe('saving study results (#57)', () => {
  const attempt = (overrides: Record<string, unknown> = {}) => ({
    id: '00000000-0000-4000-8000-000000000111',
    setId: SET_ID,
    assignmentId: ASSIGNMENT,
    studyType: 'flashcard',
    score: 1,
    total: 1,
    completedAt: '2026-10-22T09:30:00Z',
    ...overrides,
  });

  // A student studying a set their teacher assigned.
  beforeEach(() => {
    state.user = { id: STUDENT };
  });

  const finishByMarkingGotIt = async () => {
    fireEvent.click(await screen.findByRole('button', { name: /^Flip the card$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
  };

  it('saves the run to the assignment it was opened from, then lists recent scores', async () => {
    window.history.replaceState(null, '', `/sets/${SET_ID}?assignment=${ASSIGNMENT}`);
    let finishSave: (r: ApiResult) => void = () => {};
    state.respond = (path) =>
      path === '/api/attempts'
        ? new Promise<ApiResult>((resolve) => (finishSave = resolve))
        : { ok: true, status: 200, data: { attempts: [attempt(), attempt({ id: '00000000-0000-4000-8000-000000000222', score: 0 })] } };
    render(<SetPage />);
    await finishByMarkingGotIt();

    expect((await screen.findByRole('status')).textContent).toBe('Saving your score...');
    finishSave({ ok: true, status: 201, data: { attempt: attempt() } });
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('✓ Saved to your scores. Your teacher can see it.'));

    const [save, recent] = state.apiCalls;
    expect(save.path).toBe('/api/attempts');
    expect(save.init).toMatchObject({
      method: 'POST',
      body: { setId: SET_ID, assignmentId: ASSIGNMENT, mode: null, answers: [{ cardId: CARD, result: 'got' }] },
    });
    expect((save.init as { body: { id: string } }).body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(recent.path).toBe(`/api/attempts?setId=${SET_ID}`);
    const scores = await screen.findByRole('list', { name: 'Your recent scores' });
    expect(within(scores).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('1 / 1 got it'),
      expect.stringContaining('0 / 1 got it'),
    ]);
  });

  it('saves a typed run with how it was studied, and labels typed scores (#66)', async () => {
    state.respond = (path) =>
      path === '/api/attempts'
        ? { ok: true, status: 201, data: { attempt: attempt({ mode: 'type' }) } }
        : { ok: true, status: 200, data: { attempts: [attempt({ mode: 'type' }), attempt({ id: '00000000-0000-4000-8000-000000000222', mode: null, score: 0 })] } };
    render(<SetPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Type' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'chlorophyl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));

    const scores = await screen.findByRole('list', { name: 'Your recent scores' });
    expect(state.apiCalls[0].init).toMatchObject({
      method: 'POST',
      body: { setId: SET_ID, mode: 'type', answers: [{ cardId: CARD, typed: 'chlorophyl' }] },
    });
    expect(within(scores).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('1 / 1 typed'),
      expect.stringContaining('0 / 1 got it'),
    ]);
  });

  it('says only the student can see a run that is not for an assignment', async () => {
    state.respond = (path) =>
      path === '/api/attempts'
        ? { ok: true, status: 201, data: { attempt: attempt({ assignmentId: null }) } }
        : { ok: true, status: 200, data: { attempts: [attempt({ assignmentId: null })] } };
    render(<SetPage />);
    await finishByMarkingGotIt();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('✓ Saved to your scores. Only you can see this one.'));
    expect(state.apiCalls[0].init).toMatchObject({ body: { assignmentId: null } });
  });

  it('uses a new attempt id for each finish, so retries are the only duplicates', async () => {
    state.respond = (path) =>
      path === '/api/attempts'
        ? { ok: true, status: 201, data: { attempt: attempt() } }
        : { ok: true, status: 200, data: { attempts: [] } };
    render(<SetPage />);
    await finishByMarkingGotIt();
    await screen.findByText('✓ Saved to your scores. Your teacher can see it.');
    fireEvent.click(screen.getByRole('button', { name: 'Review Again' }));
    await finishByMarkingGotIt();
    await waitFor(() => expect(state.apiCalls.filter((c) => c.path === '/api/attempts')).toHaveLength(2));
    const [first, second] = state.apiCalls
      .filter((c) => c.path === '/api/attempts')
      .map((c) => (c.init as { body: { id: string } }).body.id);
    expect(first).not.toBe(second);
  });

  it('asks a signed-out visitor to sign in instead of saving', async () => {
    state.user = null;
    state.set = { ...state.set!, user_id: null };
    render(<SetPage />);
    await finishByMarkingGotIt();
    expect((await screen.findByRole('status')).textContent).toBe('Sign in to save your scores.');
    expect(state.apiCalls).toEqual([]);
  });

  it("shows the server's reason when the score can't be saved", async () => {
    state.respond = () => ({
      ok: false,
      status: 409,
      data: { error: 'This set changed while you were studying, so the score couldn’t be saved.' },
    });
    render(<SetPage />);
    await finishByMarkingGotIt();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This set changed while you were studying, so the score couldn’t be saved.'
    );
    // No history fetch after a failed save.
    expect(state.apiCalls).toHaveLength(1);
  });

  it('says so when the server is unreachable', async () => {
    state.respond = () => Promise.reject(new TypeError('Failed to fetch'));
    render(<SetPage />);
    await finishByMarkingGotIt();
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't reach the server, so your score wasn't saved.");
  });
});

describe('where a saved card came from', () => {
  const QUOTE = 'Chlorophyll is the pigment that absorbs light.';
  const flipCard = async () => fireEvent.click(await screen.findByRole('button', { name: /^Flip the card$/ }));

  it.each([false, true])('shows source material only when a class share permits it (%s)', async (allowed) => {
    state.user = { id: STUDENT };
    state.sharedSource = allowed;
    state.cards[0].source_excerpt = QUOTE;
    window.history.replaceState(null, '', `/sets/${SET_ID}?assignment=${ASSIGNMENT}`);
    render(<SetPage />);
    await flipCard();
    expect(state.sourceCalls).toEqual([{ p_set_id: SET_ID, p_class_item_id: ASSIGNMENT }]);
    expect(!!screen.queryByRole('button', { name: 'View source file' })).toBe(allowed);
    expect(!!screen.queryByText(/the pigment that absorbs light/)).toBe(allowed);
  });

  it('shows the saved quote and its page once the card is flipped', async () => {
    state.cards = [
      { id: CARD, question: 'Pigment that absorbs light', answer: 'Chlorophyll', options: null, position: 0, source_excerpt: QUOTE, source_location: 'Page 6' },
    ];
    render(<SetPage />);
    await flipCard();
    expect(screen.getByText('From the document · Page 6')).toBeTruthy();
    expect(screen.getByText(new RegExp(QUOTE.replace('.', '\\.')))).toBeTruthy();
  });

  it('shows nothing for a card saved before quotes existed', async () => {
    render(<SetPage />);
    await flipCard();
    expect(screen.queryByText(/From the document/)).toBeNull();
  });

  it('says where a quote is from by the set\'s source, e.g. a Wikipedia article', async () => {
    state.set = { ...state.set!, source_filename: 'https://en.wikipedia.org/wiki/Chlorophyll' };
    state.cards = [
      { id: CARD, question: 'Pigment that absorbs light', answer: 'Chlorophyll', options: null, position: 0, source_excerpt: QUOTE, source_location: null },
    ];
    render(<SetPage />);
    await flipCard();
    expect(screen.getByText('From Wikipedia')).toBeTruthy();
  });

  // The reply to an edit has the cards' text but not where they came from.
  const OTHER = '00000000-0000-4000-8000-0000000000cd';
  const twoCards = () => {
    state.cards = [
      { id: CARD, question: 'Pigment that absorbs light', answer: 'Chlorophyll', options: null, position: 0, source_excerpt: QUOTE, source_location: 'Page 6' },
      { id: OTHER, question: 'Gas plants give off', answer: 'Oxygen', options: null, position: 1 },
    ];
  };
  const saveEdit = async (card: string, question: string, reply: { id: string; question: string; answer: string }[]) => {
    state.apiResult = { ok: true, status: 200, data: { cards: reply.map((c, i) => ({ ...c, options: null, position: i })) } };
    render(<SetPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Edit cards/ }));
    fireEvent.change(within(screen.getByRole('listitem', { name: card })).getByLabelText('Question'), {
      target: { value: question },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  };

  it('keeps the quote of a card the owner did not rewrite', async () => {
    twoCards();
    await saveEdit('Card 2', 'Gas that plants give off', [
      { id: CARD, question: 'Pigment that absorbs light', answer: 'Chlorophyll' },
      { id: OTHER, question: 'Gas that plants give off', answer: 'Oxygen' },
    ]);
    expect(await screen.findByText('Pigment that absorbs light')).toBeTruthy();
    await flipCard();
    expect(screen.getByText('From the document · Page 6')).toBeTruthy();
  });

  it('drops the quote of a card the owner rewrites, as the database does', async () => {
    twoCards();
    await saveEdit('Card 1', 'Green pigment that absorbs light', [
      { id: CARD, question: 'Green pigment that absorbs light', answer: 'Chlorophyll' },
      { id: OTHER, question: 'Gas plants give off', answer: 'Oxygen' },
    ]);
    expect(await screen.findByText('Green pigment that absorbs light')).toBeTruthy();
    await flipCard();
    expect(screen.queryByText(/From the document/)).toBeNull();
  });
});
