'use client';

import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

const focusable = 'a[href], button, input, select, textarea, [tabindex]';

function isTabStop(item: HTMLElement) {
  if (item.tabIndex < 0 || item.matches(':disabled, input[type="hidden"]') || item.closest('[hidden], [inert]')) return false;
  if (typeof item.checkVisibility === 'function') {
    return item.checkVisibility({ checkVisibilityCSS: true });
  }
  // A rendered box excludes display:none ancestors on Safari 16.4.
  return item.getClientRects().length > 0 && getComputedStyle(item).visibility === 'visible';
}

export default function ModalDialog({
  titleId, descriptionId, onDismiss, className, children, returnFocusTo, recoverNativeClose = false,
}: {
  titleId: string;
  descriptionId?: string;
  onDismiss: () => void;
  className: string;
  children: ReactNode;
  returnFocusTo?: HTMLElement | null;
  recoverNativeClose?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef(returnFocusTo);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const previous = opener.current ?? document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();

    return () => {
      dialog.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  function containTab(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(focusable)].filter(isTabStop);
    const active = document.activeElement;
    const first = items[0];
    const last = items.at(-1);
    if (!items.includes(active as HTMLElement) || active === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      onClose={(event) => {
        const dialog = event.currentTarget;
        if (recoverNativeClose && dialog.isConnected && !dialog.open) dialog.showModal();
      }}
      onKeyDown={(event) => {
        if (recoverNativeClose && event.key === 'Escape') {
          event.preventDefault();
          if (!event.repeat) onDismiss();
          return;
        }
        containTab(event);
      }}
      className={`m-auto backdrop:bg-black/60 ${className}`}
    >
      {children}
    </dialog>
  );
}
