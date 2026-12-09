import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGenerationRequest } from './generation-request';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { refreshSession: refresh } } }));
const http = vi.fn<typeof fetch>();
const reply = (status: number, body: object) => Response.json(body, { status });
const committed = () => reply(200, { status: 'cancelled', dispatch: 'committed' });

async function submitted() {
  http.mockResolvedValueOnce(reply(200, { status: 'ready' })).mockResolvedValueOnce(reply(200, {}));
  const run = createGenerationRequest();
  await run.send(new FormData(), 'old', 'alice');
  return run;
}

beforeEach(() => { vi.stubGlobal('fetch', http); });
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); vi.useRealTimers(); });

describe('recovering cancellation', () => {
  it('refreshes the original account once and coalesces concurrent cancels', async () => {
    const run = await submitted();
    refresh.mockResolvedValue({ data: { session: { user: { id: 'alice' }, access_token: 'renewed' } } });
    http.mockResolvedValueOnce(reply(401, {})).mockResolvedValueOnce(committed());
    expect(await Promise.all([run.cancel(), run.cancel()])).toEqual(['committed','committed']);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(new Headers(http.mock.calls[3][1]?.headers).get('authorization')).toBe('Bearer renewed');
    expect(http).toHaveBeenCalledTimes(4);
  });
  it.each(['account changed','expired refresh'])('rejects an unusable refresh (%s)', async (reason) => {
    const run = await submitted();
    http.mockResolvedValueOnce(reply(401, {}));
    refresh.mockResolvedValue(reason === 'account changed'
      ? { data: { session: { user: { id: 'bob' }, access_token: 'other' } } }
      : { data: {}, error: new Error('expired') });
    await expect(run.cancel()).rejects.toThrow(/original account/);
    expect(http).toHaveBeenCalledTimes(3);
  });
  it('does not refresh indefinitely on repeated 401', async () => {
    const run = await submitted();
    refresh.mockResolvedValue({ data: { session: { user: { id: 'alice' }, access_token: 'renewed' } } });
    http.mockImplementation(async () => reply(401, {}));
    await expect(run.cancel()).rejects.toThrow();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(http).toHaveBeenCalledTimes(4);
  });
  it.each(['forbidden','offline','unconfirmed'])('allows explicit retry after %s', async (failure) => {
    const run = await submitted();
    if (failure === 'offline') http.mockRejectedValueOnce(new TypeError('offline'));
    else http.mockResolvedValueOnce(failure === 'forbidden' ? reply(403, {}) : reply(200, { status: 'running' }));
    await expect(run.cancel()).rejects.toThrow();
    expect(refresh).not.toHaveBeenCalled();
    http.mockResolvedValueOnce(reply(200, { status: 'finished' }));
    expect(await run.cancel()).toBe('finished');
  });
  it('only advertises History when the server confirms a completed entry', async () => {
    const run = await submitted();
    http.mockResolvedValueOnce(reply(200, { status: 'finished', inHistory: true }));
    expect(await run.cancel()).toBe('finished-in-history');
  });

  it('bounds a stalled refresh and ignores its late result', async () => {
    vi.useFakeTimers();
    const run = await submitted();
    http.mockResolvedValueOnce(reply(401, {}));
    let release!: () => void;
    refresh.mockImplementation(() => new Promise(resolve => { release = () => resolve({ data: { session: {} } }); }));
    const failure = expect(run.cancel()).rejects.toThrow(/in time/);
    await vi.advanceTimersByTimeAsync(8_001);
    await failure;
    release();
    http.mockResolvedValueOnce(committed());
    expect(await run.cancel()).toBe('committed');
    expect(http).toHaveBeenCalledTimes(4);
  });
});
