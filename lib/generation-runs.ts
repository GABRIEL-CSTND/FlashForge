import { hashIp, type Caller } from '@/lib/generation-logs';
import { supabaseAdmin } from '@/lib/supabase-admin';

type Action = 'register' | 'start' | 'attempt' | 'finish' | 'cancel';
type Status = 'ready' | 'started' | 'running' | 'claimed' | 'limited' | 'finished' | 'cancelled' | 'missing' | 'busy';

export const RUN_HEADER = 'x-generation-run';

export async function advanceRun(
  id: string,
  caller: Caller,
  action: Action,
  values: { p_study_type?: string; p_model?: string; p_result?: object } = {},
): Promise<{ status: Status; slot: unknown; history_id: string | null }> {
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
