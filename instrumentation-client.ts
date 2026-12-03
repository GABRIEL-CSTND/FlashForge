import { reportBrowserError } from './lib/report-browser-error';

if (process.env.NEXT_PUBLIC_ERROR_REPORTING_ENABLED === 'true') {
  window.addEventListener('error', (event) => reportBrowserError('browser-error', event.error));
  window.addEventListener('unhandledrejection', (event) => reportBrowserError('browser-rejection', event.reason));
}
