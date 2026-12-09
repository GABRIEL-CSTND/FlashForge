// @vitest-environment jsdom
import { createRequire } from 'node:module';
import type * as ReactTypes from 'react';
import type * as ReactDOMTypes from 'react-dom';
import type * as ClientTypes from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Next's App Router uses this vendored renderer and React, independently of
// the stable React packages that the other component tests use.
const requireNext = createRequire(import.meta.url);
const React = requireNext('next/dist/compiled/react') as typeof ReactTypes & {
  ViewTransition: ReactTypes.ComponentType<{ children?: ReactTypes.ReactNode }>;
};
const { flushSync } = requireNext('next/dist/compiled/react-dom') as typeof ReactDOMTypes;
const { createRoot } = requireNext('next/dist/compiled/react-dom/client') as typeof ClientTypes;

afterEach(() => vi.unstubAllGlobals());

describe('Next App Router view transitions (#194)', () => {
  it.each([
    { reason: 'Document hidden', report: false },
    { reason: 'Snapshot capture failed', report: true },
  ])('commits the update when Chrome reports $reason (report: $report)', async ({ reason, report }) => {
    // jsdom lacks CSS.escape. The mock transition only needs a valid CSS identifier.
    vi.stubGlobal('CSS', { escape: () => 'test-deck' });
    const error = new DOMException('Transition was aborted because of invalid state. ' + reason, 'InvalidStateError');
    const target = document.createElement('div');
    document.body.append(target);
    const recoverable = vi.fn();
    const skip = vi.fn((options: { update: () => void | Promise<void> }) => {
      const done = Promise.resolve().then(() => options.update());
      return {
        ready: Promise.reject(error),
        updateCallbackDone: done,
        finished: done,
        types: new Set(),
        skipTransition() {},
      };
    });
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: skip });
    Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loaded' } });
    Object.defineProperty(document.documentElement, 'animate', { configurable: true, value: vi.fn() });
    const root = createRoot(target, { onRecoverableError: recoverable });
    const view = (name: string) => React.createElement(
      React.ViewTransition, { key: name }, React.createElement('div', null, name),
    );
    try {
      flushSync(() => root.render(view('Before')));
      expect(target.textContent).toBe('Before');
      React.startTransition(() => root.render(view('After')));
      await vi.waitFor(() => expect(target.textContent).toBe('After'));
      await Promise.all(skip.mock.results.map(({ value }) => value.finished));
      expect(skip).toHaveBeenCalledTimes(1);
      if (report) {
        expect(recoverable).toHaveBeenCalledTimes(1);
        const reported = recoverable.mock.calls[0][0];
        expect(reported === error ? reported : reported?.cause).toBe(error);
      } else {
        expect(recoverable).not.toHaveBeenCalled();
      }
    } finally {
      root.unmount();
      target.remove();
      Reflect.deleteProperty(document, 'startViewTransition');
      Reflect.deleteProperty(document, 'fonts');
      Reflect.deleteProperty(document.documentElement, 'animate');
    }
  });
});
