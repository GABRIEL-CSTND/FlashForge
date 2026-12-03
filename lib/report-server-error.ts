import { errorType, type ErrorArea, type ErrorReport } from './error-report';

// Server only. Use Sentry's envelope endpoint with a single allowlisted error event.
export function sentryDestination(raw: string | undefined = process.env.SENTRY_DSN) {
  if (!raw) return null;
  try {
    const dsn = new URL(raw);
    const project = /^\/(\d+)\/?$/.exec(dsn.pathname)?.[1];
    if (dsn.protocol !== 'https:' || !/^o\d+\.ingest(?:\.[a-z]{2})?\.sentry\.io$/.test(dsn.hostname)
      || dsn.password || dsn.port || dsn.search || dsn.hash || !/^[a-f0-9]{32}$/i.test(dsn.username) || !project) return null;
    return { endpoint: `${dsn.origin}/api/${project}/envelope/`, dsn: dsn.href };
  } catch {
    return null;
  }
}

export async function sendErrorReport(report: ErrorReport, destination = sentryDestination()) {
  if (!destination) return;
  const { kind, area, errorType } = report;

  try {
    const eventId = crypto.randomUUID().replaceAll('-', '');
    const environment = process.env.VERCEL_ENV === 'preview' ? 'preview'
      : process.env.NODE_ENV === 'production' ? 'production'
        : 'development';
    const release = process.env.VERCEL_GIT_COMMIT_SHA ?? '';
    const envelope = [
      { event_id: eventId, dsn: destination.dsn },
      { type: 'event' },
      {
        event_id: eventId,
        timestamp: new Date().toISOString(),
        platform: 'javascript',
        level: 'error',
        environment,
        ...(/^[a-f0-9]{40}$/.test(release) ? { release } : {}),
        message: `FlashForge ${kind} in ${area} (${errorType})`,
        fingerprint: [kind, area, errorType],
        tags: { kind, area, error_type: errorType },
      },
    ].map((part) => JSON.stringify(part)).join('\n');

    const response = await fetch(destination.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope' },
      body: envelope,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(1000),
    });
    await response.body?.cancel();
  } catch {
    // Monitoring must never replace or rethrow the original error.
  }
}

export function reportHandledServerError(area: ErrorArea, error: unknown) {
  return sendErrorReport({ kind: 'server-handled', area, errorType: errorType(error) });
}
