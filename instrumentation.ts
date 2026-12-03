import type { Instrumentation } from 'next';
import { errorArea, errorType } from './lib/error-report';
import { sendErrorReport } from './lib/report-server-error';

export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  // Use Next's route template only to pick an area. Request details stay local.
  await sendErrorReport({ kind: `server-${context.routeType}`, area: errorArea(context.routePath), errorType: errorType(error) });
};
