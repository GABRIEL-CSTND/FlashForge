import { parseBrowserErrorReport } from '@/lib/error-report';
import { sendErrorReport, sentryDestination } from '@/lib/report-server-error';

const MAX_BODY_BYTES = 512;
const MAX_REPORTS_PER_MINUTE = 30;
let resetAt = 0;
let reportCount = 0;

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (!origin || (fetchSite && fetchSite !== 'same-origin')) return false;

  // Next can use an internal host in request.url behind its server or deployment proxy.
  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host')?.split(',')[0].trim() || request.headers.get('host') || url.host;
  const scheme = request.headers.get('x-forwarded-proto')?.split(',')[0].trim() || url.protocol.slice(0, -1);
  if (scheme !== 'http' && scheme !== 'https') return false;
  try {
    return origin === new URL(`${scheme}://${host}`).origin;
  } catch {
    return false;
  }
}

async function readBody(body: ReadableStream<Uint8Array> | null): Promise<unknown> {
  if (!body) return null;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 });
  if (process.env.NEXT_PUBLIC_ERROR_REPORTING_ENABLED !== 'true') return new Response(null, { status: 204 });
  const destination = sentryDestination();
  if (!destination) return new Response(null, { status: 204 });
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return new Response(null, { status: 415 });
  }

  const report = parseBrowserErrorReport(await readBody(request.body));
  if (!report) return new Response(null, { status: 400 });

  // Limit noise per server instance without reading a visitor's IP or account.
  const now = Date.now();
  if (now >= resetAt) {
    resetAt = now + 60_000;
    reportCount = 0;
  }
  if (reportCount >= MAX_REPORTS_PER_MINUTE) return new Response(null, { status: 429 });
  reportCount += 1;

  await sendErrorReport(report, destination);
  return new Response(null, { status: 204 });
}
