'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { DeskKind } from '@/components/desk/useDeskLayout';
import { FLASHCARD_MODE_LABELS, FLASHCARD_MODES, type FlashcardMode, type StudyType } from '@/lib/study-types';

// What the help is about: a flashcard deck in one of its modes, or a quiz.
export type StudyHelpTopic =
  | { desk: 'flashcards'; mode: FlashcardMode }
  | { desk: 'quiz'; studyType: StudyType };

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-6 items-center justify-center rounded border border-ink/25 bg-ink/5 px-1.5 py-0.5 font-sans text-xs font-semibold text-ink">
      {children}
    </kbd>
  );
}

function Section({ title, now, children }: { title: string; now?: boolean; children: ReactNode }) {
  return (
    <section className="mt-3.5">
      <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-brass-ink">
        {title}
        {now && <> <span className="ml-1 font-sans normal-case tracking-normal text-muted">(now)</span></>}
      </h3>
      <div className="mt-1 space-y-1 text-[14px] leading-snug">{children}</div>
    </section>
  );
}

// The "?" beside the progress line above the desk: how to study this deck, and
// the keyboard shortcuts. It's a disclosure rather than a dialog, so the desk
// stays usable while it's open; Escape or a click outside closes it.
export default function StudyHelp({
  topic,
  kind,
  allowBack,
  speech,
}: {
  topic: StudyHelpTopic;
  kind: DeskKind;
  allowBack: boolean;
  speech: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const headingId = useId();

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const phone = kind === 'phone';
  const click = phone ? 'Tap' : 'Click';
  const flashcards = topic.desk === 'flashcards';
  const typedQuiz = topic.desk === 'quiz' && topic.studyType === 'mixed';

  const typing = (
    <p>
      Type the answer on the line and press <Key>Enter</Key> (or <strong>Check</strong>). <strong>I don&apos;t know</strong> shows the
      answer. A small typo still counts.
    </p>
  );

  const ways: Record<FlashcardMode, ReactNode> = {
    flip: (
      <>
        <p>
          {click} the card, or press <Key>Enter</Key> or <Key>Space</Key>, to turn it over.
        </p>
        <p>
          Then {phone ? 'tap a tray' : 'click a pile'}: <strong>Got it</strong> if you knew it, <strong>Missed it</strong> if not
          {phone ? '.' : <>. Or press <Key>→</Key> for Got it and <Key>←</Key> for Missed it.</>}
        </p>
      </>
    ),
    type: (
      <>
        {typing}
        <p>
          <strong>Next card</strong> puts it on its pile.
        </p>
      </>
    ),
    match: (
      <p>
        {click} a clue, then the term that goes with it (or the other way round). {click} a paired card to change it.{' '}
        <strong>Submit Answers</strong> checks the round.
      </p>
    ),
  };

  return (
    <div ref={wrap} className="relative z-30">
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label="How to study"
        title="How to study"
        className="inline-flex h-11 w-11 items-center justify-center rounded-full"
      >
        <span aria-hidden="true" className={`inline-flex h-8 w-8 items-center justify-center rounded-full font-serif text-[17px] font-semibold ${open ? 'brass' : 'brass-ring'}`}>
          ?
        </span>
      </button>

      {open && (
        <div
          id={panelId}
          role="region"
          aria-labelledby={headingId}
          className="paper paper-shadow absolute right-0 top-[calc(100%+4px)] max-h-[min(70vh,560px)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-ink/15 px-4 pb-4 pt-3.5 text-left text-ink"
        >
          <h2 id={headingId} className="font-serif text-lg font-semibold">
            How to study {flashcards ? 'flashcards' : 'a quiz'}
          </h2>

          {flashcards ? (
            <>
              <p className="mt-1 text-[14px] leading-snug text-muted">The brass buttons under the card switch between three ways.</p>
              {FLASHCARD_MODES.map((m) => (
                <Section key={m} title={FLASHCARD_MODE_LABELS[m]} now={topic.mode === m}>
                  {ways[m]}
                </Section>
              ))}
              <Section title="The piles">
                {allowBack && (
                  <p>
                    <strong>{phone ? 'View cards' : 'View'}</strong> on a pile shows every card in it.
                  </p>
                )}
                <p>At the end, {phone ? 'tap the Missed it tray' : 'click the Missed it pile'} to go through those cards again.</p>
              </Section>
            </>
          ) : (
            <>
              <Section title="Answering">
                <p>
                  {click} the answer you think is right. The card says whether it was, and the <strong>Next</strong>{' '}
                  button moves on. Each question lands on the Right or Wrong pile.
                </p>
                {typedQuiz && <p>Part III is typed:</p>}
                {typedQuiz && typing}
                <p>
                  At the end, <strong>Try the wrong ones again</strong> goes over the questions you missed.
                </p>
              </Section>
            </>
          )}

          <Section title="Also">
            {allowBack && (
              <p>
                <strong>← Previous</strong> goes back to look at earlier {flashcards ? 'cards' : 'questions'}.
              </p>
            )}
            {speech && (
              <p>
                <strong>Read aloud</strong> reads each {flashcards ? 'card' : 'question'} to you until you turn it off.
              </p>
            )}
            <p>Where your browser allows it, the square button at the top of the page makes the desk full screen.</p>
          </Section>

          <Section title="Keyboard shortcuts">
            <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1.5">
              <dt>
                <Key>Tab</Key>
              </dt>
              <dd>Move to the next button (<Key>Shift</Key> + <Key>Tab</Key> goes back)</dd>
              <dt>
                <Key>Enter</Key> <Key>Space</Key>
              </dt>
              <dd>{flashcards ? 'Turn the card over, or press the button you are on' : 'Press the button you are on'}</dd>
              {flashcards && (
                <>
                  <dt>
                    <Key>→</Key>
                  </dt>
                  <dd>Got it (in Flip, with the card or a pile selected)</dd>
                  <dt>
                    <Key>←</Key>
                  </dt>
                  <dd>Missed it</dd>
                </>
              )}
              {(flashcards || typedQuiz) && (
                <>
                  <dt>
                    <Key>Enter</Key>
                  </dt>
                  <dd>Check a typed answer</dd>
                </>
              )}
              <dt>
                <Key>Esc</Key>
              </dt>
              <dd>{flashcards && allowBack ? "Close a pile's list, or this help" : 'Close this help'}</dd>
            </dl>
          </Section>
        </div>
      )}
    </div>
  );
}
