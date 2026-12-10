// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { reportBrowserError } from './report-browser-error';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('captures browser errors without sending exception data or page addresses (#136)', async () => {
  vi.stubEnv('NEXT_PUBLIC_ERROR_REPORTING_ENABLED', 'true');
  const post = vi.fn<typeof fetch>().mockResolvedValue(new Response(null));
  vi.stubGlobal('fetch', post);
  const originalUrl = window.location.href;
  window.history.replaceState({}, '', '/sets/private-id?source=study-notes#private');
  try {
    await import('../instrumentation-client');
    const secret = 'student@example.test and their study notes';
    window.dispatchEvent(new ErrorEvent('error', { message: secret, error: new TypeError(secret) }));
    window.dispatchEvent(new ErrorEvent('error', { message: secret, error: new TypeError(secret) }));
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: { secret } }));
    reportBrowserError('browser-render', new Error(secret));

    expect(post).toHaveBeenCalledTimes(3);
    expect(post.mock.calls.map(([url, init]) => {
      expect(url).toBe('/api/error-reports');
      expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true });
      return JSON.parse(String(init?.body));
    })).toEqual([
      { kind: 'browser-error', area: 'study', errorType: 'TypeError' },
      { kind: 'browser-rejection', area: 'study', errorType: 'Unknown' },
      { kind: 'browser-render', area: 'study', errorType: 'Error' },
    ]);
    vi.stubEnv('NEXT_PUBLIC_ERROR_REPORTING_ENABLED', '');
    reportBrowserError('browser-render', new RangeError(secret));
    expect(post).toHaveBeenCalledTimes(3);
  } finally {
    window.history.replaceState({}, '', originalUrl);
  }
});
