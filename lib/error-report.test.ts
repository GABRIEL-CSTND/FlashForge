import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/error-reports/route';
import { onRequestError } from '@/instrumentation';
import { AuthError } from '@/lib/roles';
import { errorResponse } from '@/lib/route-helpers';
import { sentryDestination } from '@/lib/report-server-error';

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }));

const dsn = 'https://a1234567890abcdefa1234567890abcd@o123.ingest.us.sentry.io/456';
const browserReport = { kind: 'browser-error', area: 'study', errorType: 'TypeError' };
const sensitive = 'secret notes for student@example.test';
const outbound = vi.fn<typeof fetch>();

function submit(body: unknown, origin = 'https://flashforge.example.test') {
  return POST(new Request('https://flashforge.example.test/api/error-reports', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      Cookie: 'session=secret',
      'X-Forwarded-For': '192.0.2.1',
    },
  }));
}

function capturedEvent() {
  const [endpoint, options] = outbound.mock.calls.at(-1)!;
  expect(endpoint).toBe('https://o123.ingest.us.sentry.io/api/456/envelope/');
  expect(options?.headers).toEqual({ 'Content-Type': 'application/x-sentry-envelope' });
  const [header, item, event] = String(options?.body).split('\n').map((line) => JSON.parse(line));
  expect(header).toEqual({ event_id: event.event_id, dsn });
  expect(item).toEqual({ type: 'event' });
  expect(event.event_id).toMatch(/^[a-f0-9]{32}$/);
  expect(Object.keys(event).sort()).toEqual([
    'environment', 'event_id', 'fingerprint', 'level', 'message', 'platform', 'release', 'tags', 'timestamp',
  ]);
  expect(event.release).toBe('a'.repeat(40));
  expect(options?.body).not.toContain('student@example.test');
  expect(options?.body).not.toContain('192.0.2.1');
  expect(options?.body).not.toContain('session=secret');
  return event;
}

beforeEach(() => {
  vi.stubEnv('SENTRY_DSN', dsn);
  vi.stubEnv('NEXT_PUBLIC_ERROR_REPORTING_ENABLED', 'true');
  vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'a'.repeat(40));
  vi.stubGlobal('fetch', outbound);
  outbound.mockReset().mockResolvedValue(new Response(null, { status: 200 }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('error reporting (#136)', () => {
  it('relays only allowlisted metadata and generates a new event ID on the server', async () => {
    expect((await submit(browserReport)).status).toBe(204);
    const first = capturedEvent();
    expect(first.tags).toEqual({ kind: 'browser-error', area: 'study', error_type: 'TypeError' });
    expect((await submit(browserReport)).status).toBe(204);
    expect(capturedEvent().event_id).not.toBe(first.event_id);
  });

  it('rejects other origins, extra fields, invalid labels, and oversized requests', async () => {
    expect((await submit(browserReport, 'https://elsewhere.example.test')).status).toBe(403);
    expect((await submit({ ...browserReport, notes: sensitive })).status).toBe(400);
    expect((await submit({ ...browserReport, area: sensitive })).status).toBe(400);
    expect((await submit({ ...browserReport, kind: 'server-render' })).status).toBe(400);
    expect((await submit('x'.repeat(600))).status).toBe(400);
    expect(outbound).not.toHaveBeenCalled();
  });

  it('checks the public origin when Next uses an internal address', async () => {
    const request = (fetchSite: string) => new Request('http://localhost:3000/api/error-reports', {
      method: 'POST',
      body: JSON.stringify(browserReport),
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://flashforge.example.test',
        'X-Forwarded-Host': 'flashforge.example.test',
        'X-Forwarded-Proto': 'https',
        'Sec-Fetch-Site': fetchSite,
      },
    });
    expect((await POST(request('same-origin'))).status).toBe(204);
    expect((await POST(request('cross-site'))).status).toBe(403);
    expect(outbound).toHaveBeenCalledTimes(1);
  });

  it('stays inactive without configuration and rejects non-Sentry destinations', async () => {
    expect(sentryDestination(dsn.replace('sentry.io', 'sentry.io.example.test'))).toBeNull();
    vi.stubEnv('SENTRY_DSN', '');
    expect((await submit(browserReport)).status).toBe(204);
    await onRequestError(new Error(sensitive), { path: '/', method: 'GET', headers: {} }, {
      routerKind: 'App Router', routePath: '/page', routeType: 'render', revalidateReason: undefined,
    });
    expect(outbound).not.toHaveBeenCalled();
  });

  it('keeps browser reports off when only server reporting is enabled', async () => {
    vi.stubEnv('NEXT_PUBLIC_ERROR_REPORTING_ENABLED', '');
    expect((await submit(browserReport)).status).toBe(204);
    expect(outbound).not.toHaveBeenCalled();
  });

  it('reports uncaught server errors without forwarding the raw exception or request', async () => {
    await onRequestError(new TypeError(sensitive), {
      path: `/sets/private-id?text=${encodeURIComponent(sensitive)}`,
      method: 'GET',
      headers: { cookie: 'session=secret', referer: 'https://private.example.test' },
    }, { routerKind: 'App Router', routePath: '/sets/[id]/page', routeType: 'render', revalidateReason: undefined });

    expect(capturedEvent().tags).toEqual({ kind: 'server-render', area: 'study', error_type: 'TypeError' });
    expect(outbound.mock.calls[0][1]?.body).not.toMatch(/private-id|referer|private\.example/);
  });

  it('preserves handled errors and keeps expected auth failures out of monitoring', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await errorResponse(new AuthError(403, 'Forbidden'), 'admin/users GET')).status).toBe(403);
    expect(outbound).not.toHaveBeenCalled();
    outbound.mockRejectedValueOnce(new Error('Sentry is down'));
    const response = await errorResponse(new Error(sensitive), 'admin/users GET');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Something went wrong. Please try again.' });
    expect(capturedEvent().tags).toEqual({ kind: 'server-handled', area: 'admin', error_type: 'Error' });
  });

  it('caps browser reports for each server instance and resets the limit', async () => {
    const time = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000);
    for (let i = 0; i < 30; i++) expect((await submit(browserReport)).status).toBe(204);
    expect((await submit(browserReport)).status).toBe(429);
    expect(outbound).toHaveBeenCalledTimes(30);
    time.mockReturnValue(Date.now() + 60_000);
    expect((await submit(browserReport)).status).toBe(204);
  });
});
