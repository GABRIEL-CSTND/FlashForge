import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { PROGRESS_MIME } from '@/lib/generation-progress';
import { POST } from './route';
import { POST as control } from './run/route';

const fx = vi.hoisted(() => ({
  after: [] as (() => Promise<void>)[],
  advance: vi.fn(),
  generate: vi.fn(),
  caller: { userId: null as string | null, role: 'student', ipHash: null },
}));

vi.mock('next/server', async (original) => ({
  ...await original<typeof import('next/server')>(),
  after: (action: () => Promise<void>) => { fx.after.push(action); },
}));
vi.mock('@/lib/generation-logs', () => ({ identifyCaller: async () => fx.caller }));
vi.mock('@/lib/generation-runs', () => ({ advanceRun: fx.advance, reserveDispatch: vi.fn(), RUN_HEADER: 'x-generation-run' }));
vi.mock('@/lib/history', () => ({ addToHistory: vi.fn(), historySourceFile: vi.fn() }));
vi.mock('@/lib/gemini', async (original) => ({
  ...await original<typeof import('@/lib/gemini')>(), generateStudyItems: fx.generate,
}));

beforeEach(() => {
  fx.after = [];
  fx.advance.mockReset();
  fx.generate.mockReset();
});

describe('generation stream lifecycle', () => {
  it.each(['authenticated', 'guest', 'explicit-cancel'] as const)('separates transport from publication for %s', async (kind) => {
    fx.caller.userId = kind === 'guest' ? null : 'student-fixture';
    const items = [{ question: 'What is ATP?', answer: 'Energy carrier' }];
    const model = 'gemini-3.5-flash';
    let entered!: () => void;
    const providerEntered = new Promise<void>(resolve => { entered = resolve; });
    let complete!: () => void;
    const providerDone = new Promise<void>(resolve => { complete = resolve; });
    let published = false;
    let cancelled = false;
    fx.advance.mockImplementation(async (_id, caller, action) => {
      if (action === 'start') return { status: 'started', slot: { id: 123 } };
      if (action === 'cancel') cancelled = true;
      if (action === 'finish' && !cancelled) {
        published = !!caller.userId;
        return { status: 'finished', history_id: published ? 'fixture-history' : null };
      }
      return { status: 'cancelled' };
    });
    fx.generate.mockImplementation(async (_source, _type, options) => {
      await options.beforeRequest(model);
      options.onRequest(model);
      entered();
      await providerDone;
      return { items, model };
    });
    const tcp = new AbortController();
    const form = new FormData();
    form.set('text', 'Synthetic study notes about ATP and energy in cells.');
    const req = new NextRequest('http://localhost/api/generate', {
      method: 'POST', body: form, signal: tcp.signal,
      headers: { Accept: PROGRESS_MIME, 'x-generation-run': '18800000-0000-4000-8000-000000000001' },
    });
    const response = await POST(req);
    await providerEntered;
    await response.body!.cancel();
    tcp.abort();
    if (kind === 'explicit-cancel') {
      const reply = await control(new Request('http://localhost/api/generate/run', {
        method: 'POST', body: JSON.stringify({ id: req.headers.get('x-generation-run'), action: 'cancel' }),
      }));
      expect(reply.status).toBe(200);
    }
    complete();
    await Promise.all(fx.after.map(work => work()));
    expect(published).toBe(kind === 'authenticated');
    expect(fx.generate).toHaveBeenCalledTimes(1);
    expect(fx.advance).toHaveBeenCalledWith(expect.any(String), fx.caller, 'finish',
      { p_result: expect.objectContaining({ success: true, items }) });
    const cancelCalls = fx.advance.mock.calls.filter(([, , action]) => action === 'cancel');
    expect(cancelCalls).toHaveLength(kind === 'explicit-cancel' ? 1 : 0);
  });
});
