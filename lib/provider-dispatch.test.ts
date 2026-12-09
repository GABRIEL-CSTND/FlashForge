import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateStudyItems } from './gemini';
import { reserveDispatch } from './generation-runs';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc } }));
vi.mock('node:timers/promises', () => ({ setTimeout: async () => {} }));
const provider = vi.fn<typeof fetch>();
const caller = { userId: null, role: null, ipHash: 'fixture' };
const run = '07e997eb-10bc-499e-9305-2869b3489626';
const reset = () => new Date(Date.now() + 86400_000).toISOString();
const committed = () => ({ status: 'claimed', resets_at: reset() });
const denied = () => ({ data: { status: 'limited', limit: 1, resets_at: reset() } });
const cards = Array.from({ length: 10 }, (_, i) => ({ question: 'Clue ' + i, answer: 'Answer ' + i }));
const reply = () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(cards) }] } }] });
const generate = (id: string | null = run) => generateStudyItems('Synthetic notes about cells.', 'flashcard', {
  beforeRequest: model => reserveDispatch(id, caller, 1, model),
});
function barrier() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

beforeEach(() => { vi.stubGlobal('fetch', provider); vi.stubEnv('GEMINI_API_KEY', 'fixture'); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

describe('provider dispatch boundary', () => {
  it('does not fetch when cancellation wins while the reservation is pending', async () => {
    const arrived = barrier(), cancelled = barrier();
    rpc.mockImplementation(async () => {
      arrived.release();
      await cancelled.wait;
      return { data: { status: 'cancelled', dispatch: 'prevented' } };
    });
    const result = generate();
    await arrived.wait;
    expect(provider).toHaveBeenCalledTimes(0);
    cancelled.release();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(provider).toHaveBeenCalledTimes(0);
  });

  it.each([503, 429])('permits only the committed send when cancellation precedes delivery of its grant (HTTP %s)', async status => {
    const committedInDatabase = barrier(), releaseReply = barrier(), inProvider = barrier(), releaseProvider = barrier();
    rpc.mockImplementationOnce(async () => {
      committedInDatabase.release();
      await releaseReply.wait;
      return { data: { status: 'claimed', slot: committed() } };
    }).mockResolvedValue({ data: { status: 'cancelled', dispatch: 'committed' } });
    provider.mockImplementation(async () => { inProvider.release(); await releaseProvider.wait; return new Response('', { status }); });
    const result = generate();
    await committedInDatabase.wait;
    expect(provider).toHaveBeenCalledTimes(0);
    releaseReply.release();
    await inProvider.wait;
    releaseProvider.release();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(provider).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it.each(['database unavailable','invalid response','stale grant','zero left'])('fails closed with zero sends: %s', async failure => {
    if (failure === 'database unavailable') rpc.mockRejectedValue(new Error('offline'));
    else if (failure === 'invalid response') rpc.mockResolvedValue({ data: {} });
    else if (failure === 'stale grant') rpc.mockResolvedValue({ data: { ...committed(), resets_at: new Date(0).toISOString() } });
    else rpc.mockResolvedValue(denied());
    await expect(generate(null)).rejects.toThrow();
    expect(provider).toHaveBeenCalledTimes(0);
    expect(rpc).toHaveBeenCalledTimes(failure === 'zero left' ? 3 : 1);
  });

  it.each([1, 2])('skips %i locally exhausted models without invoking them', async (exhausted) => {
    for (let i = 0; i < exhausted; i++) rpc.mockResolvedValueOnce(denied());
    rpc.mockResolvedValue({ data: committed() });
    provider.mockResolvedValueOnce(reply());
    const result = await generate(null);
    const expected = exhausted === 1 ? 'gemini-3.5-flash-lite' : 'gemma-4-26b-a4b-it';
    expect(result.model).toBe(expected);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(provider.mock.calls[0][0]).toContain('/models/' + expected + ':');
    expect(rpc).toHaveBeenCalledTimes(exhausted + 1);
  });

  it.each(['failure','timeout','fallback'])('charges each legacy %s separately before sending', async failure => {
    rpc.mockImplementation(async () => ({ data: committed() }));
    if (failure === 'timeout') provider.mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'));
    else provider.mockResolvedValueOnce(new Response('', { status: failure === 'fallback' ? 429 : 503 }));
    provider.mockResolvedValueOnce(reply());
    await generate(null);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledTimes(2);
    const [[name, first], [, second]] = rpc.mock.calls;
    expect(name).toBe('reserve_legacy_provider_attempt');
    expect(first.p_attempt_id).not.toBe(second.p_attempt_id);
    if (failure === 'fallback') expect(first.p_model).not.toBe(second.p_model);
  });
});
