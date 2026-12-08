import { PROGRESS_MIME } from '@/lib/generation-progress';
import { newId } from '@/lib/ids';

export const RUN_HEADER = 'x-generation-run';

export function createGenerationRequest() {
  const controller = new AbortController();
  const id = newId();
  let tokenHeaders: Record<string, string> = {};
  let submitted = false;
  let cancelling: Promise<void> | undefined;

  const command = async (action: 'register' | 'cancel', keepalive = false) => {
    const response = await fetch('/api/generate/run', {
      method: 'POST',
      headers: { ...tokenHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action }),
      keepalive,
      signal: AbortSignal.timeout(8_000),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error || 'Could not update the generation.');
    return body?.status;
  };

  return {
    signal: controller.signal,
    async send(form: FormData, token?: string) {
      controller.signal.throwIfAborted();
      tokenHeaders = token ? { Authorization: `Bearer ${token}` } : {};
      const status = await command('register');
      if (status === 'ready' && controller.signal.aborted) {
        // The upload never started. Close the unused registration if its reply
        // overtook a local cancellation.
        void command('cancel', true).catch(() => {});
      }
      controller.signal.throwIfAborted();
      if (status !== 'ready') throw new Error('This generation is no longer available.');

      submitted = true;
      return fetch('/api/generate', {
        method: 'POST',
        body: form,
        signal: controller.signal,
        headers: { ...tokenHeaders, Accept: PROGRESS_MIME, [RUN_HEADER]: id },
      });
    },
    cancel(keepalive = false) {
      controller.abort();
      if (!submitted) return Promise.resolve();

      // The control request has its own signal and can survive local upload abort.
      // Retrying an uncertain response reads the same terminal database state.
      cancelling ??= command('cancel', keepalive).then((status) => {
        if (status !== 'cancelled' && status !== 'finished') throw new Error('Cancellation did not finish.');
      }).catch((err) => {
        cancelling = undefined;
        throw err;
      });
      return cancelling;
    },
  };
}

export type GenerationRequest = ReturnType<typeof createGenerationRequest>;
