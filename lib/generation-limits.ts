// Per-person (#63) and overall (#133) limits, shared by server and client. Stored
// in app_settings ('generation_limits'); null means no limit. Counted per
// quota day (Pacific time, when the free Gemini quota resets).

const LIMIT_ROLES = ['anonymous', 'student', 'teacher', 'admin'] as const;
export const LIMIT_KEYS = ['overall', ...LIMIT_ROLES] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];
export type GenerationLimits = Record<(typeof LIMIT_ROLES)[number], number | null> & { overall?: number | null };

export const MAX_DAILY_LIMIT = 1000;

export const LIMIT_LABELS: Record<LimitKey, string> = {
  overall: 'Everyone combined',
  anonymous: 'Signed out',
  student: 'Students',
  teacher: 'Teachers',
  admin: 'Admins',
};

// The same rules as public.admin_set_generation_limits(). Older settings and
// clients may omit the shared cap.
export function parseGenerationLimits(raw: unknown): GenerationLimits | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (Object.keys(raw).some((key) => !LIMIT_KEYS.some((allowed) => allowed === key))) return null;
  const limits = {} as GenerationLimits;
  for (const key of LIMIT_KEYS) {
    if (key === 'overall' && !Object.hasOwn(raw, key)) continue;
    const value = (raw as Record<string, unknown>)[key];
    if (value === null) limits[key] = null;
    else if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_DAILY_LIMIT) limits[key] = value;
    else return null;
  }
  return limits;
}

export type LimitReason = 'guides' | 'failures' | 'overall';

export function limitMessage(limit: number, reason: LimitReason = 'guides'): string {
  if (reason === 'overall') return 'FlashForge has reached its shared daily limit for AI study guides.';
  if (reason === 'failures') {
    return "Too many of your study guides couldn't be made today, so new ones are paused to save the AI's daily quota.";
  }
  return `You've reached today's limit of ${limit} study guide${limit === 1 ? '' : 's'}.`;
}

// What the upload page shows when /api/generate fails. Over the daily limit it
// adds when more can be made, in the viewer's own time zone.
export function generateErrorText(status: number, body: { error?: unknown; resetsAt?: unknown }): string {
  const message = typeof body.error === 'string' && body.error ? body.error : 'Failed to generate study guide.';
  if (status !== 429 || typeof body.resetsAt !== 'string' || Number.isNaN(Date.parse(body.resetsAt))) return message;
  const when = new Date(body.resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return `${message} You can make more after ${when}.`;
}

export class ProviderBudgetReached extends Error {
  constructor(readonly limit: number, readonly resetsAt: string) {
    super('FlashForge has reached its daily AI request limits. Please try again after they reset.');
  }
}
