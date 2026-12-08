import { randomUUID } from 'node:crypto';
import { hashIp, type Caller } from '@/lib/generation-logs';
import { supabaseAdmin } from '@/lib/supabase-admin';

type Action = 'register' | 'start' | 'attempt' | 'finish' | 'cancel';
type Status = 'ready' | 'started' | 'running' | 'claimed' | 'limited' | 'finished' | 'cancelled' | 'missing' | 'busy' | 'duplicate';

export const RUN_HEADER = 'x-generation-run';

export async function advanceRun(
  id: string,
  caller: Caller,
  action: Action,
  values: { p_study_type?: string; p_model?: string; p_result?: object } = {},
): Promise<{ status: Status; slot: unknown; history_id: string | null; dispatch?: 'committed' | 'prevented' | 'finished'; resets_at?: string; limit?: number }> {
  // The run ID is an unguessable capability. Store only its keyed digest,
  // formatted as a UUID for the database, and also check the caller's identity.
  const digest = hashIp(`generation-run:${id}`);
  const key = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20, 32)}`;
  const { data, error } = await supabaseAdmin.rpc('advance_generation_run', {
    p_id: key,
    p_action: action,
    p_user_id: caller.userId,
    p_ip_hash: caller.ipHash,
    p_role: caller.role,
    ...values,
  });
  if (error || !data) throw error ?? new Error('Missing generation run response');
  return data;
}

export class ProviderBudgetReached extends Error {
  constructor(readonly limit: number, readonly resetsAt: string) {
    super('FlashForge has reached its shared daily AI request limit.');
  }
}

export async function reserveDispatch(runId: string | null, caller: Caller, logId: number, model: string) {
  const attempt = randomUUID();
  let reservation;
  if (runId) {
    const reply = await advanceRun(runId, caller, 'attempt', { p_model: model, p_result: { attempt_id: attempt } });
    if (reply.status === 'cancelled') throw new DOMException('Generation ended', 'AbortError');
    reservation = reply.status === 'claimed' ? reply.slot : reply;
  } else {
    const { data, error } = await supabaseAdmin.rpc('reserve_legacy_provider_attempt', {
      p_log_id: logId, p_model: model, p_attempt_id: attempt,
    });
    if (error) throw error;
    reservation = data;
  }
  const claim = reservation as { status?: string; resets_at?: string; limit?: number } | null;
  const end = Date.parse(claim?.resets_at ?? '');
  if (!Number.isFinite(end)) throw new Error('Unverified provider reservation');
  if (claim?.status === 'limited') throw new ProviderBudgetReached(claim.limit ?? 20, claim.resets_at!);
  // Discard stale grants, including delayed RPC replies at Pacific midnight.
  if (claim?.status !== 'claimed' || Date.now() + 60_000 >= end) {
    throw new Error('Provider reservation is unavailable or expiring');
  }
}
