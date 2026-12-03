import { errorArea, errorType, type BrowserErrorKind } from './error-report';

const reported = new Set<string>();
const MAX_REPORTS_PER_PAGE = 6;

export function reportBrowserError(kind: BrowserErrorKind, error: unknown) {
  if (process.env.NEXT_PUBLIC_ERROR_REPORTING_ENABLED !== 'true' || reported.size >= MAX_REPORTS_PER_PAGE) return;

  const body = JSON.stringify({ kind, area: errorArea(window.location.pathname), errorType: errorType(error) });
  if (reported.has(body)) return;
  reported.add(body);

  // FlashForge relays the allowlisted report so the browser never contacts Sentry.
  void fetch('/api/error-reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    keepalive: true,
  }).catch(() => {});
}
