'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType } from 'react';

export interface SlipOption<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
}

// The slips lie at slightly different angles, like paper pulled from a stack.
const TILTS = ['-2deg', '1.5deg', '-1deg', '2deg', '-1.5deg'];

// A word on a paper card that fans out paper slips to choose from (desk
// redesign, phase 3): "Make me [10] [medium] [flashcards]". The word says what
// is chosen now; its name for screen readers says what it is ("How many: 10").
// Picking a slip, Escape or a click elsewhere closes the slips, and the arrow
// keys move between them.
export default function SlipMenu<T extends string | number>({
  name,
  word,
  options,
  value,
  onChange,
  extra: Extra,
  disabled = false,
}: {
  // The question the slips answer, e.g. "How many".
  name: string;
  // What the word says now, e.g. "10".
  word: string;
  options: SlipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  extra?: ComponentType<{ value: T; onPick: (value: T) => void }>;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [flippedDown, setFlippedDown] = useState(false);
  const wordRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLSpanElement>(null);
  const menuId = useId();

  const closeMenu = () => {
    setOpen(false);
    setFlippedDown(false);
  };

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !wordRef.current?.contains(target)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      closeMenu();
      wordRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    // For a custom value, focus its input when no preset slip is selected.
    const menu = menuRef.current;
    (menu?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? menu?.querySelector('input'))?.focus();
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Keep the slips in reach near the edges of the screen, flipping downward
  // when there is more room below and scrolling cleanly on short viewports.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const word = wordRef.current;
    if (!open || !menu || !word) return;

    const place = () => {
      menu.style.marginLeft = '';
      menu.style.maxHeight = '';
      menu.style.overflowX = '';
      menu.style.overflowY = '';

      const margin = 8;
      const box = menu.getBoundingClientRect();
      const shift = box.left < margin ? margin - box.left : box.right > window.innerWidth - margin ? window.innerWidth - margin - box.right : 0;
      if (shift) menu.style.marginLeft = `${Math.round(shift)}px`;

      const trigger = word.getBoundingClientRect();
      const roomAbove = Math.max(0, trigger.top - 10 - margin);
      const roomBelow = Math.max(0, window.innerHeight - trigger.bottom - 10 - margin);
      const shouldFlip = box.height > roomAbove && roomBelow > roomAbove;

      if (shouldFlip !== flippedDown) {
        setFlippedDown(shouldFlip);
        return;
      }

      const room = shouldFlip ? roomBelow : roomAbove;
      if (box.height > room) {
        menu.style.maxHeight = `${Math.max(0, Math.floor(room))}px`;
        menu.style.overflowX = 'hidden';
        menu.style.overflowY = 'auto';
      }
    };

    place();
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
      menu.style.marginLeft = '';
      menu.style.maxHeight = '';
      menu.style.overflowX = '';
      menu.style.overflowY = '';
    };
  }, [open, flippedDown, options.length]);

  const pick = (next: T) => {
    onChange(next);
    closeMenu();
    wordRef.current?.focus();
  };

  // The slips fan out upward by default (↑ away from the word, ↓ back), and
  // flip to natural top-to-bottom order when opening downward.
  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const slips = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button[aria-pressed]') ?? [])];
    const at = slips.indexOf(document.activeElement as HTMLButtonElement);
    if (at === -1) return;
    e.preventDefault();
    const step = (e.key === 'ArrowUp' ? 1 : -1) * (flippedDown ? -1 : 1);
    const next = Math.max(0, Math.min(slips.length - 1, at + step));
    slips[next]?.focus();
  };

  return (
    <span className="relative inline-block">
      <button
        ref={wordRef}
        type="button"
        onClick={() => (open ? closeMenu() : setOpen(true))}
        disabled={disabled}
        aria-label={`${name}: ${word}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className="slip-word"
      >
        {word}
      </button>
      {open && (
        <span
          ref={menuRef}
          id={menuId}
          role="group"
          aria-label={name}
          onKeyDown={onMenuKey}
          className={`slip-menu absolute left-1/2 z-40 flex w-64 -translate-x-1/2 gap-1.5 px-2 py-1.5 font-sans text-[15px] font-normal leading-snug tracking-normal ${
            flippedDown ? 'top-[calc(100%+10px)] flex-col' : 'bottom-[calc(100%+10px)] flex-col-reverse'
          }`}
        >
          {options.map((option, i) => (
            <button
              key={String(option.value)}
              type="button"
              onClick={() => pick(option.value)}
              aria-pressed={option.value === value}
              className="paper slip flex min-h-11 w-full items-center justify-between gap-2.5 rounded px-3.5 py-2 text-left text-ink"
              style={{ rotate: TILTS[i % TILTS.length] }}
            >
              <span className="flex flex-col">
                <span className="font-semibold">{option.label}</span>
                {option.hint && <span className="text-[12.5px] text-muted">{option.hint}</span>}
              </span>
              {option.value === value && (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-brass-ink">
                  <path d="m5 12 5 5 9-10" />
                </svg>
              )}
            </button>
          ))}
          {Extra && <Extra value={value} onPick={pick} />}
        </span>
      )}
    </span>
  );
}
