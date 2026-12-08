'use client';

import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { reportGenerationOutcome } from '@/components/make/GenerationOutcome';
import ModalDialog from '@/components/ModalDialog';
import type { GenerationRequest } from '@/lib/generation-request';

interface Intent {
  go: () => void;
  opener: HTMLElement | null;
}

interface HistoryNavigation extends EventTarget {
  traverseTo: (key: string) => { finished: Promise<unknown> };
}

interface Traversal extends Event {
  navigationType: string;
  canIntercept: boolean;
  destination: { key: string; url: string; sameDocument: boolean };
  hashChange: boolean;
}

const REQUEST_LEAVE = 'flashforge:request-generator-leave';

export function navigateFromGenerator(go: () => void) {
  if (window.dispatchEvent(new CustomEvent(REQUEST_LEAVE, { cancelable: true, detail: go }))) go();
}

export function useGenerationLeave(runRef: RefObject<GenerationRequest | null>, active: boolean, reset: () => void) {
  const [intent, setIntent] = useState<Intent | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirming = useRef(false);
  const titleId = useId();
  const descriptionId = useId();

  const requestLeave = useCallback((go: () => void, opener?: HTMLElement) => {
    const focus = opener ?? document.activeElement;
    setIntent((pending) => pending ?? { go, opener: focus instanceof HTMLElement ? focus : null });
  }, []);

  useEffect(() => {
    const click = (event: MouseEvent) => {
      if (!runRef.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      event.preventDefault();
      event.stopPropagation();
      // Replay the original Link so its options and click handlers still apply.
      const target = anchor.href;
      requestLeave(() => {
        if (anchor.isConnected && anchor.href === target) anchor.click();
        else window.location.assign(target);
      }, anchor);
    };
    const routed = (event: Event) => {
      if (!runRef.current) return;
      event.preventDefault();
      requestLeave((event as CustomEvent<Intent['go']>).detail);
    };
    const navigation = (window as Window & { navigation?: HistoryNavigation }).navigation;
    const traverse = (event: Event) => {
      const { destination, canIntercept, navigationType, hashChange } = event as Traversal;
      if (!runRef.current || navigationType !== 'traverse' || hashChange
          || !event.cancelable || !canIntercept || !destination.sameDocument) return;
      event.preventDefault();
      requestLeave(() => {
        void navigation?.traverseTo(destination.key).finished.catch(() => {});
      });
    };
    document.addEventListener('click', click, true);
    window.addEventListener(REQUEST_LEAVE, routed);
    navigation?.addEventListener('navigate', traverse);
    return () => {
      document.removeEventListener('click', click, true);
      window.removeEventListener(REQUEST_LEAVE, routed);
      navigation?.removeEventListener('navigate', traverse);
      const leaving = runRef.current;
      runRef.current = null;
      void leaving?.cancel(true).catch(() => {});
    };
  }, [runRef, requestLeave]);

  useEffect(() => {
    if (!active) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!runRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const pageHide = () => {
      const leaving = runRef.current;
      if (!leaving) return;
      runRef.current = null;
      void leaving.cancel(true).catch(() => {});
      confirming.current = false;
      setCancelling(false);
      setFailed(false);
      setIntent(null);
      reset();
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('pagehide', pageHide);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('pagehide', pageHide);
    };
  }, [active, reset, runRef]);

  const stay = () => {
    if (confirming.current) return;
    if (failed) {
      runRef.current = null;
      setFailed(false);
      reset();
    }
    setIntent(null);
  };

  const cancel = async () => {
    const current = runRef.current;
    if (!intent || !current || confirming.current) return;
    confirming.current = true;
    setCancelling(true);
    setFailed(false);
    try {
      const outcome = await current.cancel();
      if (runRef.current === current) reportGenerationOutcome(outcome);
    } catch {
      if (runRef.current === current) {
        setFailed(true);
        setCancelling(false);
        confirming.current = false;
      }
      return;
    }
    if (runRef.current !== current) return;
    runRef.current = null;
    confirming.current = false;
    setCancelling(false);
    setIntent(null);
    reset();
    intent.go();
  };

  const dialog = intent ? (
    <ModalDialog
      titleId={titleId}
      descriptionId={descriptionId}
      onDismiss={stay}
      returnFocusTo={intent.opener}
      className="sheet paper-shadow max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md space-y-4 overflow-y-auto rounded-lg p-6"
    >
      <h2 id={titleId} className="text-lg font-semibold">Leave Generator?</h2>
      <p id={descriptionId} className="text-sm text-muted">
        Your flashcards are still being processed. Leaving this page will cancel the generation process, and any unsaved progress will be lost.
      </p>
      {failed && <p role="alert" className="text-sm text-pencil">Could not confirm cancellation. The server may still finish and save this guide. Retry, stay here, or leave without confirmation. If your session expired, sign in again.</p>}
      {cancelling && <p role="status" className="text-sm text-muted">Cancelling generation…</p>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" data-initial-focus className="btn btn-secondary flex-1" onClick={stay} disabled={cancelling}>
          Stay on page
        </button>
        <button type="button" className="btn btn-primary flex-1" onClick={cancel} aria-disabled={cancelling}>
          {failed ? 'Retry cancellation' : 'Cancel generation and leave'}
        </button>
        {failed && <button type="button" className="btn btn-secondary" onClick={() => {
          stay();
          intent.go();
        }}>Leave without confirmation</button>}
      </div>
    </ModalDialog>
  ) : null;

  return { dialog, requestLeave, complete: () => setIntent(null) };
}
