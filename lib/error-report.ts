const browserKinds = ['browser-error', 'browser-rejection', 'browser-render'] as const;
const areas = ['generation', 'study', 'classes', 'live-game', 'admin', 'account', 'other'] as const;
const errorTypes = ['TypeError', 'ReferenceError', 'SyntaxError', 'RangeError', 'Error', 'Unknown'] as const;

export type BrowserErrorKind = (typeof browserKinds)[number];
export type ErrorReportKind = BrowserErrorKind | 'server-render' | 'server-route' | 'server-action' | 'server-proxy' | 'server-handled';
export type ErrorArea = (typeof areas)[number];
type ErrorType = (typeof errorTypes)[number];

export interface ErrorReport {
  kind: ErrorReportKind;
  area: ErrorArea;
  errorType: ErrorType;
}

export function errorArea(pathname: string): ErrorArea {
  const [, root, apiRoute] = pathname.split('/', 3);
  switch (root === 'api' ? apiRoute : root) {
    case '': case 'page': case 'generate': return 'generation';
    case 'sets': case 'save-set': case 'my-sets': case 'history': case 'attempts': return 'study';
    case 'classes': case 'teacher': case 'student': return 'classes';
    case 'play': return 'live-game';
    case 'admin': return 'admin';
    case 'privacy': case 'profile': return 'account';
    default: return 'other';
  }
}

export function errorType(error: unknown): ErrorType {
  // Use built-in classes only. Names, messages and stacks can contain study data.
  try {
    if (error instanceof TypeError) return 'TypeError';
    if (error instanceof ReferenceError) return 'ReferenceError';
    if (error instanceof SyntaxError) return 'SyntaxError';
    if (error instanceof RangeError) return 'RangeError';
    return error instanceof Error ? 'Error' : 'Unknown';
  } catch {
    return 'Unknown';
  }
}

function includes<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}

export function parseBrowserErrorReport(value: unknown): ErrorReport | null {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 3) return null;
  const { kind, area, errorType } = value as Record<string, unknown>;
  if (!includes(browserKinds, kind) || !includes(areas, area) || !includes(errorTypes, errorType)) return null;
  return { kind, area, errorType };
}
