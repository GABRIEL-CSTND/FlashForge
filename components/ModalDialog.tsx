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
  titleId, descriptionId, onDismiss, className, children, returnFocusTo, recoverNativeClose = false, dismissible = true,
}: {
  titleId: string;
  descriptionId?: string;
  onDismiss?: () => void;
  className: string;
  children: ReactNode;
  returnFocusTo?: HTMLElement | null;
  recoverNativeClose?: boolean;
  dismissible?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef(returnFocusTo);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const previous = opener.current ?? document.activeElement;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();

    return () => {
      if (typeof dialog.close === 'function') {
        if (dialog.open) dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  function containTab(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const dialog = event.currentTarget;
    // A radio group is one tab stop: once one of its radios is checked, Tab only
    // stops on that one.
    const checked = [...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')];
    const items = [...dialog.querySelectorAll<HTMLElement>(focusable)]
      .filter(isTabStop)
      .filter((item) => !(item instanceof HTMLInputElement && item.type === 'radio' && !item.checked
        && item.name !== '' && checked.some((radio) => radio.name === item.name)));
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
        if (dismissible) onDismiss?.();
      }}
      onClose={(event) => {
        const dialog = event.currentTarget;
        if ((recoverNativeClose || !dismissible) && dialog.isConnected && !dialog.open && typeof dialog.showModal === 'function') {
          dialog.showModal();
        }
      }}
      onKeyDown={(event) => {
        if ((recoverNativeClose || !dismissible) && event.key === 'Escape') {
          event.preventDefault();
          if (dismissible && !event.repeat) onDismiss?.();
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
