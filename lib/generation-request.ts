import { PROGRESS_MIME } from '@/lib/generation-progress';
import { supabase } from '@/lib/supabase';
import { newId } from '@/lib/ids';

export const RUN_HEADER = 'x-generation-run';

export function createGenerationRequest() {
  const controller = new AbortController();
  const id = newId();
  let tokenHeaders: Record<string, string> = {};
  let ownerId: string | undefined;
  let submitted = false;
  type Outcome = 'prevented' | 'committed' | 'finished' | 'finished-in-history';
  let cancelling: Promise<Outcome> | undefined;

  const command = async (action: 'register' | 'cancel', keepalive = false) => {
    const timeout = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timeout.abort();
        reject(new Error('The generation server did not confirm in time.'));
      }, 8_000);
    });
    const post = () => fetch('/api/generate/run', {
      method: 'POST',
      headers: { ...tokenHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action }),
      keepalive,
      signal: timeout.signal,
    });
    const execute = async () => {
      let response = await post();
      if (response.status === 401 && action === 'cancel' && ownerId && !keepalive) {
        const { data, error } = await supabase.auth.refreshSession();
        timeout.signal.throwIfAborted();
        if (error || !data.session || data.session.user.id !== ownerId) {
          throw new Error('Sign in to the original account to retry cancellation.');
        }
        tokenHeaders = { Authorization: `Bearer ${data.session.access_token}` };
        response = await post();
      }
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error || 'Could not update the generation.');
      return body;
    };
    try {
      return await Promise.race([execute(), deadline]);
    } finally {
      clearTimeout(timer!);
    }
  };

  return {
    signal: controller.signal,
    async send(form: FormData, token?: string, userId?: string) {
      controller.signal.throwIfAborted();
      tokenHeaders = token ? { Authorization: `Bearer ${token}` } : {};
      ownerId = token ? userId : undefined;
      const { status } = await command('register');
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
      if (!submitted) return Promise.resolve<Outcome>('prevented');

      // The control request has its own signal and can survive local upload abort.
      // Retrying an uncertain response reads the same terminal database state.
      cancelling ??= command('cancel', keepalive).then(({ status, dispatch, inHistory }): Outcome => {
        if (status === 'finished') return inHistory === true ? 'finished-in-history' : 'finished';
        if (status === 'cancelled' && (dispatch === 'committed' || dispatch === 'prevented')) return dispatch;
        throw new Error('Cancellation did not finish.');
      }).catch((err) => {
        cancelling = undefined;
        throw err;
      });
      return cancelling;
    },
  };
}

export type GenerationRequest = ReturnType<typeof createGenerationRequest>;
