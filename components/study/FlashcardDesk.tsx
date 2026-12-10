'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import PaperCard from '@/components/desk/PaperCard';
import Pencil from '@/components/desk/Pencil';
import { deckSpot, MAX_LAYERS, middleSpot, pileSpot, spotTransform, useDeskLayout, type Spot } from '@/components/desk/useDeskLayout';
import { checkTypedAnswer } from '@/lib/answer-check';
import { speak, stopSpeaking, useAutoRead, useCanSpeak } from '@/lib/speech';
import { matchRounds, type FlashcardMode, type StudyMode } from '@/lib/study-types';
import { cardSpeech, isCorrect, reportAnswer, sameTerm, type CardAnswer, type FlashcardMark, type Interaction, type StudyItem, type StudyResult } from './logic';
import MatchBoard from './MatchBoard';
import PileModal from './PileModal';
import SourceNote from './SourceNote';
import StudyHelp from './StudyHelp';
import StudyTools from './StudyTools';
import TypedForm from './TypedForm';
import { DeskHeader, PreviousCardButton, TypedVerdictLine } from './parts';
import { clueSize, termSize } from './sizes';

type Pile = FlashcardMark;

// The deck as it lies on the desk.
interface DeckState {
  // This time through, in study order (positions in `cards`).
  order: number[];
  // How many cards of `order` are done.
  pos: number;
  // The pile each finished card lies on.
  pile: Record<number, Pile>;
  // Finished cards in the order they landed, so each pile stacks up in order.
  landed: number[];
  // Going through the Missed it pile again: practice, so it isn't reported.
  practice: boolean;
}

const freshDeck = (count: number): DeckState => ({
  order: Array.from({ length: count }, (_, i) => i),
  pos: 0,
  pile: {},
  landed: [],
  practice: false,
});

export interface FlashcardDeskProps {
  title: string;
  cards: StudyItem[];
  allowBack?: boolean;
  onFinish?: () => void;
  onExit?: () => void;
  // Shows the pencil, which opens the card editor.
  onEdit?: () => void;
  onComplete?: (result: StudyResult) => void;
  completionSlot?: ReactNode;
  saveSlot?: ReactNode;
  quoteLabel?: string;
  // Fade and rise in on mount (StudyViewer).
  arrive?: boolean;
  // How many cards the deck will have, while the AI is still writing it, so the
  // count can read "4 of 10" and go up as each card is written.
  expected?: number;
}

// Flashcards on the desk (desk redesign, phase 2): the deck on the left, the
// card in the middle and the Got it / Missed it piles on the right (on a phone,
// the deck peeks out above the card and the piles are trays underneath).
// Flip and sort the card by clicking a pile or with ← and →, type the term on
// the card, or match a round of up to five. At the end, the Missed it pile
// deals its cards again for practice.
// Keeps completed and active Match rounds frozen while new cards stream in,
// partitioning only the cards after the locked boundary.
function extendMatchRounds(prev: [number, number][], pos: number, total: number, lockActive: boolean): [number, number][] {
  if (!lockActive) return matchRounds(total);
  const active = prev.find(([start]) => start === pos);
  const lockedEnd = active ? active[1] : pos;
  const kept = prev.filter(([, end]) => end <= lockedEnd);
  const tail = matchRounds(Math.max(0, total - lockedEnd)).map(([a, b]): [number, number] => [lockedEnd + a, lockedEnd + b]);
  return [...kept, ...tail];
}

export default function FlashcardDesk({
  title,
  cards,
  allowBack = true,
  onFinish,
  onExit,
  onEdit,
  onComplete,
  completionSlot,
  saveSlot,
  quoteLabel = 'From the document',
  arrive = false,
  expected,
}: FlashcardDeskProps) {
  const count = cards.length;
  const [mode, setMode] = useState<FlashcardMode>('flip');
  const [deck, setDeck] = useState<DeckState>(() => freshDeck(count));
  const [rounds, setRounds] = useState<[number, number][]>(() => matchRounds(count));
  // Cards can arrive while the student is already studying (the AI is still writing
  // the deck): each new one goes to the back of the deck, so the session just gets
  // longer. Done during render, so the new card is never drawn without its place.
  const [seen, setSeen] = useState(count);
  if (count > seen) {
    setSeen(count);
    setDeck((d) => ({ ...d, order: [...d.order, ...Array.from({ length: count - seen }, (_, k) => seen + k)] }));
    // The deck's new length: the whole set on a first pass, or the Missed it
    // cards plus the new ones in practice.
    setRounds((prev) => extendMatchRounds(prev, deck.pos, deck.order.length + count - seen, mode === 'match'));
  }
  // Answers from the current pass, for review and for scoring the first pass.
  const [answers, setAnswers] = useState<Record<number, CardAnswer>>({});
  // Review changes the card in the middle without moving the answer position.
  const [reviewPos, setReviewPos] = useState<number | null>(null);
  const [reviewFlipped, setReviewFlipped] = useState(false);
  const [flipped, setFlipped] = useState(false);
  // The back of the current card has been shown, so it keeps its words while
  // it turns back over.
  const [backSeen, setBackSeen] = useState(false);
  const [lifted, setLifted] = useState(false);
  // Type mode: the current card's checked answer.
  const [checked, setChecked] = useState<CardAnswer | null>(null);
  const [draft, setDraft] = useState('');
  // The card on its way to a pile keeps its words until it lands.
  const [flying, setFlying] = useState<number | null>(null);
  // Which pile ("got" or "missed") is currently open in the inspection modal.
  const [viewingPile, setViewingPile] = useState<Pile | null>(null);
  // Bumped on every restart and every new pass, so typed cards and Match
  // rounds start fresh.
  const [run, setRun] = useState(0);
  const [focusMatch, setFocusMatch] = useState(false);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const doneRef = useRef<HTMLElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const flipButtonRef = useRef<HTMLButtonElement | null>(null);
  const viewButtonRefs = useRef<Partial<Record<Pile, HTMLButtonElement | null>>>({});
  const doneId = useId();

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((id) => clearTimeout(id));
  }, []);
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  };

  const interaction: Interaction = mode === 'type' ? 'typed' : mode === 'match' ? 'match' : 'flip';
  const studyMode: StudyMode | null = mode === 'flip' ? null : mode;
  const finished = deck.pos >= deck.order.length;
  const roundIndex = mode === 'match' && !finished ? rounds.findIndex(([start]) => start === deck.pos) : -1;
  const round = roundIndex >= 0 ? deck.order.slice(rounds[roundIndex][0], rounds[roundIndex][1]) : [];
  const reviewing = allowBack && reviewPos !== null;
  const modeLocked = !allowBack && deck.pos > 0;
  const shownPos = (allowBack ? reviewPos : null) ?? deck.pos;
  const current = !finished && mode !== 'match' ? deck.order[shownPos] : undefined;
  const shownChecked = mode === 'type' && reviewing && current !== undefined ? answers[current] : checked;
  const shownFlipped = reviewing ? mode === 'type' || reviewFlipped : flipped;
  const gotList = deck.landed.filter((i) => deck.pile[i] === 'got');
  const missedList = deck.landed.filter((i) => deck.pile[i] === 'missed');

  const { stageRef, slot, kind, card: size, slots, settled } = useDeskLayout(`${mode}|${finished}|${roundIndex}|${run}`);

  // Read aloud (#77, one switch since #117). While it's on, each card is read as it appears, and the
  // term when it's turned over. Moving on stops what's being read.
  const speechAvailable = useCanSpeak();
  const [autoRead, setAutoRead] = useAutoRead();
  const speech = finished
    ? ''
    : cardSpeech(interaction, current === undefined ? undefined : cards[current], round.map((i) => ({ card: cards[i] })), shownFlipped, shownChecked ?? undefined);
  useEffect(() => {
    if (autoRead && speech) speak(speech);
    else stopSpeaking();
    // Only when another card or side is shown, not again after each answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRead, finished, shownPos, shownFlipped, mode, run]);
  useEffect(() => stopSpeaking, []);

  // Keyboard focus follows the work: to the finish note when the deck is done,
  // and to Next card once a typed answer is checked.
  useEffect(() => {
    if (finished) doneRef.current?.focus();
  }, [finished, run]);
  useEffect(() => {
    if (!reviewing && checked) nextRef.current?.focus();
  }, [checked, reviewing]);

  const lift = () => {
    setLifted(true);
    later(() => setLifted(false), 280);
  };
  const fly = (i: number) => {
    setFlying(i);
    later(() => setFlying((f) => (f === i ? null : f)), 700);
  };

  const reportedRef = useRef(false);
  const report = (final: Record<number, CardAnswer>) => {
    reportedRef.current = true;
    onComplete?.({
      ...(studyMode ? { mode: studyMode } : {}),
      answers: cards.map((c, i) => reportAnswer(interaction, c, final[i])),
      correct: cards.filter((c, i) => isCorrect(interaction, c, final[i])).length,
      total: count,
    });
  };

  useEffect(() => {
    if (finished && !deck.practice && !reportedRef.current && count > 0 && (expected === undefined || count >= expected)) {
      report(answers);
    }
    // Report once if streaming ends after the student already finished all arrived cards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, expected, count]);

  // Puts cards on their piles and moves on. The first time through, what was
  // done with them counts, and the last card reports the run (#57).
  const land = (results: { index: number; pile: Pile; answer: CardAnswer }[], nextPos: number) => {
    setDeck({
      ...deck,
      pos: nextPos,
      pile: { ...deck.pile, ...Object.fromEntries(results.map((r) => [r.index, r.pile])) },
      landed: [...deck.landed, ...results.map((r) => r.index)],
    });
    setFlipped(false);
    setBackSeen(false);
    setChecked(null);
    setDraft('');
    const nextAnswers = { ...answers, ...Object.fromEntries(results.map((r) => [r.index, r.answer])) };
    setAnswers(nextAnswers);
    if (!deck.practice && !reportedRef.current && nextPos >= deck.order.length && (expected === undefined || count >= expected)) {
      report(nextAnswers);
    }
  };

  const flip = () => {
    if (current === undefined || mode !== 'flip') return;
    if (reviewing) {
      setReviewFlipped(!reviewFlipped);
    } else {
      if (!flipped) setBackSeen(true);
      setFlipped(!flipped);
    }
    lift();
  };

  const previous = () => {
    if (!allowBack || current === undefined || shownPos === 0) return;
    setReviewPos(shownPos - 1);
    setReviewFlipped(false);
  };

  const nextReview = () => {
    setReviewPos(shownPos + 1 < deck.pos ? shownPos + 1 : null);
    setReviewFlipped(false);
  };

  // The Missed it pile, dealt again: the cards go back into the deck and the
  // Got it pile stays where it is.
  const dealMissed = () => {
    if (!finished || missedList.length === 0) return;
    setViewingPile(null);
    setDeck({ order: missedList, pos: 0, pile: Object.fromEntries(gotList.map((i) => [i, 'got' as const])), landed: gotList, practice: true });
    setRounds(matchRounds(missedList.length));
    setAnswers({});
    setFlipped(false);
    setBackSeen(false);
    setChecked(null);
    setDraft('');
    setFocusMatch(mode === 'match');
    setRun((r) => r + 1);
  };

  const sortTo = (pile: Pile) => {
    if (finished) {
      if (pile === 'missed') dealMissed();
      return;
    }
    if (mode !== 'flip' || current === undefined || reviewing) return;
    fly(current);
    land([{ index: current, pile, answer: { result: pile } }], deck.pos + 1);
  };

  // ← and → sort the card while the card or a pile has focus.
  const onDeskKey = (e: React.KeyboardEvent) => {
    if (viewingPile !== null) return;
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    if (reviewing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (!finished && mode !== 'flip') return;
    e.preventDefault();
    sortTo(e.key === 'ArrowRight' ? 'got' : 'missed');
  };

  const checkTyped = (typed: string | null) => {
    if (current === undefined || checked || reviewing) return;
    setChecked(typed === null ? { typed: null, verdict: 'wrong' } : { typed, verdict: checkTypedAnswer(typed, cards[current].answer) });
    setFlipped(true);
    setBackSeen(true);
    lift();
  };

  // A checked card goes to the pile its verdict says (a small typo still
  // counts, as it always has).
  const nextTyped = () => {
    if (current === undefined || !checked || reviewing) return;
    fly(current);
    land([{ index: current, pile: checked.verdict === 'wrong' ? 'missed' : 'got', answer: checked }], deck.pos + 1);
  };

  const finishRound = (firstPicks: Record<number, string>) => {
    if (roundIndex < 0) return;
    land(
      round.map((index) => ({
        index,
        pile: (sameTerm(firstPicks[index], cards[index].answer) ? 'got' : 'missed') as Pile,
        answer: { chosen: firstPicks[index] },
      })),
      rounds[roundIndex][1]
    );
  };

  const restart = () => {
    reportedRef.current = false;
    setViewingPile(null);
    setDeck(freshDeck(count));
    setRounds(matchRounds(count));
    setAnswers({});
    setReviewPos(null);
    setReviewFlipped(false);
    setFlipped(false);
    setBackSeen(false);
    setChecked(null);
    setDraft('');
    setFocusMatch(false);
    setRun((r) => r + 1);
  };

  const changeMode = (next: FlashcardMode) => {
    if (modeLocked) return;
    setMode(next);
    restart();
  };

  // Where each card lies: on a pile, in the middle, out on the desk as a Match
  // slip (hidden), or in the deck.
  const placed = slots ?? {};
  const visibleGot = gotList.filter((index) => index !== current);
  const visibleMissed = missedList.filter((index) => index !== current);
  const topGot = visibleGot.at(-1);
  const topMissed = visibleMissed.at(-1);
  const showPileAnswers = allowBack && kind === 'laptop';
  const place = (i: number): { spot: Spot | null; z: number; shown: boolean; turned: boolean } => {
    if (i === current) return { spot: middleSpot(placed, lifted), z: 300, shown: true, turned: shownFlipped };
    const pile = deck.pile[i];
    if (pile) {
      const list = pile === 'got' ? visibleGot : visibleMissed;
      const j = list.indexOf(i);
      return { spot: pileSpot(kind, placed, size, pile, j), z: 200 + j, shown: list.length - j <= MAX_LAYERS, turned: true };
    }
    if (round.includes(i)) return { spot: deckSpot(kind, placed, size, 0), z: 150, shown: false, turned: false };
    const top = roundIndex >= 0 ? rounds[roundIndex][1] : deck.pos + (current === undefined || reviewing ? 0 : 1);
    const depth = Math.max(0, deck.order.indexOf(i) - top);
    return { spot: deckSpot(kind, placed, size, depth), z: 100 - Math.min(depth, 90), shown: depth < MAX_LAYERS, turned: false };
  };

  const pad = kind === 'phone' ? 'px-5 pb-4 pt-4' : 'px-[34px] pb-[22px] pt-[26px]';
  const cardHead = (label: string, i: number) => (
    <div className="flex items-baseline justify-between gap-3 text-left">
      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-brass-ink">{label}</span>
      <span className="text-[12.5px] tabular-nums text-muted">
        {i + 1}/{count}
      </span>
    </div>
  );

  // The clue side. `full` adds what you use on the card in the middle.
  const front = (i: number, full: boolean) => (
    <div className={`flex h-full flex-col gap-3 ${pad}`}>
      {cardHead('Clue', i)}
      <div className="flex min-h-0 flex-1 overflow-y-auto">
        <p className="my-auto font-serif leading-[1.3] [text-wrap:pretty]" style={{ fontSize: clueSize(cards[i].question, kind) }}>
          {cards[i].question}
        </p>
      </div>
      {full && mode === 'flip' && <p className="text-[13px] text-muted">{kind === 'phone' ? 'Tap the card to flip it' : 'Click the card to flip it'}</p>}
      {full && mode === 'type' && !reviewing && !checked && (
        <TypedForm key={`${run}-${i}`} draft={draft} onDraftChange={setDraft} onCheck={checkTyped} />
      )}
    </div>
  );

  // The term side, with the verdict and the quote once it's been turned over.
  const back = (i: number, full: boolean) => {
    const c = cards[i];
    return (
      <div className={`flex h-full flex-col gap-2.5 text-center ${pad}`}>
        {cardHead('Term', i)}
        <div className="flex min-h-0 flex-1 overflow-y-auto">
          <p
            className="m-auto font-serif font-medium leading-[1.05] tracking-[-0.02em] [overflow-wrap:anywhere]"
            style={{ fontSize: termSize(c.answer, kind, full && (!!c.source || !!shownChecked)) }}
          >
            {c.answer}
          </p>
        </div>
        {full && mode === 'type' && shownChecked && (
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <TypedVerdictLine card={c} answer={shownChecked} className="font-serif text-[17px] italic" />
            {!reviewing && (
              <button ref={nextRef} type="button" onClick={nextTyped} className="btn btn-primary min-h-11 rounded-full px-5">
                {deck.pos + 1 >= deck.order.length ? 'Finish' : 'Next card →'}
              </button>
            )}
          </div>
        )}
        {full && <SourceNote card={c} label={quoteLabel} className="w-full [&>p:last-child]:line-clamp-2" />}
        {full && mode === 'flip' && (
          <p className="text-[13px] text-muted">
            {reviewing ? `Marked ${deck.pile[i] === 'got' ? 'Got it' : 'Missed it'}` : kind === 'phone' ? 'Did you know it? Tap a tray.' : 'Did you know it? Click a pile, or press → or ←.'}
          </p>
        )}
      </div>
    );
  };

  // Top card face rendered on the "Got it" and "Missed it" piles (#149):
  // displays only the answer/definition text with clean typography, padding,
  // and overflow truncation so it stays readable when scaled onto the pile.
  const pileCardFace = (i: number, pile: Pile) => {
    const c = cards[i];
    return (
      <div
        data-testid={`pile-top-card-${pile}`}
        data-pile-top={pile}
        className={`flex h-full items-center justify-center overflow-hidden text-center ${pad}`}
      >
        <p
          className="line-clamp-3 overflow-hidden text-ellipsis font-serif font-semibold leading-[1.15] tracking-[-0.01em] text-ink [overflow-wrap:anywhere]"
          style={{ fontSize: termSize(c.answer, kind, false) }}
        >
          {c.answer}
        </p>
      </div>
    );
  };

  const handleCardClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mode !== 'flip') return;
    const target = e.target as HTMLElement;
    if (target.closest('a, button, input, textarea, select')) return;
    const scrollBox = target.closest('.overflow-y-auto');
    if (scrollBox instanceof HTMLElement && e.clientX - scrollBox.getBoundingClientRect().left > scrollBox.clientWidth) return;
    const selection = window.getSelection?.();
    if (selection && selection.type === 'Range' && selection.toString().length > 0) return;
    // A mouse click shouldn't draw the keyboard focus ring. TypeScript's DOM types
    // don't have focusVisible yet.
    flipButtonRef.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    flip();
  };

  // Every card, drawn where it lies. Only the card in the middle is there for
  // screen readers; the rest are paper on the desk.
  const cardLayer = (
    <div className="pointer-events-none absolute inset-0 z-10">
      {cards.map((_, i) => {
        const { spot, z, shown, turned } = place(i);
        const isCurrent = i === current;
        const isTopGot = i === topGot;
        const isTopMissed = i === topMissed;
        const isTopOfPile = isTopGot || isTopMissed;
        const isFlying = i === flying && !isCurrent;
        return (
          <div
            key={i}
            aria-hidden={isCurrent ? undefined : true}
            onClick={isCurrent && mode === 'flip' ? handleCardClick : undefined}
            className={`desk-card absolute left-0 top-0 ${settled ? 'is-settled' : ''} ${isCurrent ? (lifted ? 'is-lifted' : 'is-up') : ''}`}
            style={{
              width: size.w,
              height: size.h,
              transform: spot ? spotTransform(spot, size) : undefined,
              zIndex: z,
              opacity: spot && shown ? 1 : 0,
              pointerEvents: isCurrent && (mode === 'type' || mode === 'flip') ? 'auto' : 'none',
              cursor: isCurrent && mode === 'flip' ? 'pointer' : undefined,
              willChange: isCurrent || isFlying ? 'transform' : undefined,
            }}
          >
            <PaperCard
              flipped={turned}
              front={isCurrent ? front(i, true) : isFlying && !isTopOfPile ? front(i, false) : null}
              back={
                isCurrent
                  ? reviewing || backSeen
                    ? back(i, true)
                    : null
                  : isTopOfPile
                    ? showPileAnswers ? pileCardFace(i, isTopGot ? 'got' : 'missed') : null
                    : isFlying
                      ? back(i, false)
                      : null
              }
            />
          </div>
        );
      })}
    </div>
  );

  const got = gotList.length;
  const missed = missedList.length;
  const pileWord = (pile: Pile) => (pile === 'got' ? 'Got it' : 'Missed it');
  const cardsWord = (n: number) => `${n} card${n === 1 ? '' : 's'}`;
  const pileLabel = (pile: Pile) => {
    const n = pile === 'got' ? got : missed;
    if (!finished) return mode === 'flip' ? pileWord(pile) : `${pileWord(pile)} pile, ${cardsWord(n)}`;
    if (pile === 'missed' && n > 0) return `Study the ${n} missed card${n === 1 ? '' : 's'} again`;
    return `${pileWord(pile)} pile, ${n === 0 ? 'empty' : cardsWord(n)}`;
  };
  const pileOpen = (pile: Pile) => (finished ? pile === 'missed' && missed > 0 : mode === 'flip' && !reviewing);
  const small = { w: Math.round(size.w * 0.42), h: Math.round(size.h * 0.42) };

  const pileButton = (pile: Pile, extra: ReactNode = null) => (
    <button
      ref={slot(pile)}
      type="button"
      onClick={() => sortTo(pile)}
      onKeyDown={onDeskKey}
      disabled={!pileOpen(pile)}
      aria-label={pileLabel(pile)}
      className={`desk-spot ${kind === 'phone' ? 'flex h-24 w-full items-start px-3 py-2 text-left' : 'block'}`}
      style={kind === 'laptop' ? { width: small.w + 28, height: small.h + 28 } : undefined}
    >
      {extra}
    </button>
  );

  const countClass = (pile: Pile, onDesk: boolean) =>
    `ml-1.5 tabular-nums ${pile === 'got' ? (onDesk ? 'text-[#e2c887]' : 'text-brass-ink') : onDesk ? 'text-[#efb2a8]' : 'text-pencil'}`;

  const piles =
    kind === 'laptop' ? (
      <div role="group" aria-label="Did you know it?" className="flex flex-col items-center gap-7 pt-2">
        {(['got', 'missed'] as const).map((pile, k) => {
          const countInPile = pile === 'got' ? got : missed;
          return (
            <div key={pile} className="flex flex-col items-start">
              {allowBack ? (
                <button
                  ref={(el) => {
                    viewButtonRefs.current[pile] = el;
                  }}
                  type="button"
                  onClick={() => countInPile > 0 && setViewingPile(pile)}
                  disabled={countInPile === 0}
                  aria-label={`View ${pileWord(pile)} pile (${cardsWord(countInPile)})`}
                  data-testid={`view-pile-${pile}`}
                  className={`paper relative z-20 -mb-3 ml-3.5 inline-flex items-center gap-1 rounded px-3.5 py-1 text-[13.5px] font-semibold text-ink shadow-[0_6px_12px_-8px_rgb(0_0_0/0.6)] transition-transform ${
                    countInPile > 0 ? 'cursor-pointer hover:-translate-y-0.5 hover:ring-2 hover:ring-brass' : 'cursor-default'
                  } ${k ? 'rotate-[1.5deg]' : '-rotate-2'}`}
                >
                  <span>{pileWord(pile)}</span>
                  <span className={countClass(pile, false)}>{countInPile}</span>
                  {countInPile > 0 && (
                    <span className="ml-1 text-[11px] font-normal text-brass-ink underline decoration-brass/60 underline-offset-2">
                      View
                    </span>
                  )}
                </button>
              ) : (
                <div
                  aria-hidden="true"
                  className={`paper relative z-20 -mb-3 ml-3.5 rounded px-3.5 py-1 text-[13.5px] font-semibold text-ink shadow-[0_6px_12px_-8px_rgb(0_0_0/0.6)] ${
                    k ? 'rotate-[1.5deg]' : '-rotate-2'
                  }`}
                >
                  {pileWord(pile)}
                  <span className={countClass(pile, false)}>{countInPile}</span>
                </div>
              )}
              {pileButton(pile)}
            </div>
          );
        })}
      </div>
    ) : (
      <div role="group" aria-label="Did you know it?" className="mt-4 grid w-full grid-cols-2 gap-2">
        {(['missed', 'got'] as const).map((pile) => {
          const countInPile = pile === 'got' ? got : missed;
          return (
            <div key={pile}>
              {pileButton(
                pile,
                <span aria-hidden="true" className="text-[13px] font-semibold text-on-desk">
                  {pileWord(pile)}
                  <span className={countClass(pile, true)}>{countInPile}</span>
                </span>
              )}
              {allowBack && (
                <button
                  ref={(el) => {
                    viewButtonRefs.current[pile] = el;
                  }}
                  type="button"
                  onClick={() => countInPile > 0 && setViewingPile(pile)}
                  disabled={countInPile === 0}
                  aria-label={`View ${pileWord(pile)} pile (${cardsWord(countInPile)})`}
                  data-testid={`view-pile-${pile}`}
                  className={`paper relative z-20 ml-2.5 mt-1 inline-flex min-h-6 items-center rounded px-2 text-xs font-semibold text-ink shadow-sm ${
                    countInPile > 0 ? 'cursor-pointer hover:ring-1 hover:ring-brass' : 'invisible'
                  }`}
                >
                  View cards
                </button>
              )}
            </div>
          );
        })}
      </div>
    );

  const typos = Object.values(answers).filter((a) => a.verdict === 'close').length;
  const doneNote = (
    <section ref={doneRef} tabIndex={-1} aria-labelledby={doneId} className="paper paper-shadow w-full max-w-[440px] -rotate-1 rounded-lg px-7 pb-6 pt-7 text-left text-ink">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brass-ink">{deck.practice ? 'Practice round done' : 'Session done'}</p>
      <h2 id={doneId} className="mt-2 text-4xl tabular-nums">
        {got} / {count}
      </h2>
      <p className="mt-1 text-muted">{deck.practice || mode === 'flip' ? 'in Got it' : `${count > 0 ? Math.round((got / count) * 100) : 0}% correct`}</p>
      {!deck.practice && typos > 0 && <p className="text-sm text-muted">{typos} with a small typo</p>}
      <p className="mt-3 text-[15px] text-ink/80">
        {missed > 0
          ? `${kind === 'phone' ? 'Tap the Missed it tray' : 'Click the Missed it pile'} to go through ${missed === 1 ? 'that card' : `those ${missed} cards`} again.`
          : 'Every card ended up in Got it.'}
      </p>
      {deck.practice && onComplete && <p className="mt-1 text-sm text-muted">Your saved score is from the first time through.</p>}
      {completionSlot && <div className="mt-4">{completionSlot}</div>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" onClick={restart} className="btn btn-secondary flex-1">
          {mode === 'flip' ? 'Review Again' : 'Try Again'}
        </button>
        {onFinish && (
          <button type="button" onClick={onFinish} className="btn btn-primary flex-1">
            Done
          </button>
        )}
      </div>
    </section>
  );

  // The card in the middle sits on this slot. In Flip it's the button that
  // turns the card over: it stays put from card to card, so focus is never lost.
  const center = finished ? (
    doneNote
  ) : roundIndex >= 0 ? (
    <MatchBoard
      key={`${run}-${roundIndex}-${round.length}`}
      cards={round.map((index) => ({ card: cards[index], index }))}
      isLastRound={roundIndex === rounds.length - 1}
      onDone={finishRound}
      kind={kind}
      quoteLabel={quoteLabel}
      autoFocus={focusMatch}
    />
  ) : mode === 'flip' ? (
    <button
      ref={(el) => {
        flipButtonRef.current = el;
        slot('card')(el);
      }}
      type="button"
      onClick={flip}
      onKeyDown={onDeskKey}
      aria-label={shownFlipped ? 'Flip back' : 'Flip the card'}
      className="block shrink-0 rounded-[10px]"
      style={{ width: size.w, height: size.h }}
    />
  ) : (
    <div ref={slot('card')} className="shrink-0" style={{ width: size.w, height: size.h }} />
  );

  const navigation = !allowBack || current === undefined ? null : (
    <div role="group" aria-label="Card navigation" className="mt-4 flex items-center justify-center gap-2.5">
      <PreviousCardButton disabled={shownPos === 0} onClick={previous} />
      {reviewing && (
        <button type="button" onClick={nextReview} className="btn btn-primary min-h-11 rounded-full">
          {shownPos + 1 === deck.pos ? 'Resume studying →' : 'Next card →'}
        </button>
      )}
    </div>
  );

  const progress = finished
    ? 'All done'
    : roundIndex >= 0
      ? `Round ${roundIndex + 1} of ${rounds.length}`
      : `${reviewing ? 'Reviewing card' : 'Card'} ${shownPos + 1} of ${Math.max(deck.order.length, expected ?? 0)}`;
  const help = <StudyHelp topic={{ desk: 'flashcards', mode }} kind={kind} allowBack={allowBack} speech={speechAvailable} />;
  const header = <DeskHeader onExit={onExit} progress={progress} tally={`. Got it ${got}, Missed it ${missed}.`} forwardOnly={!allowBack} help={help} />;

  const toGo = deck.order.length - deck.pos;
  const label = (
    <div className="paper paper-shadow -rotate-1 rounded px-4 py-2.5 text-ink">
      <h1 className="text-[19px] leading-tight">{title}</h1>
      <p className="mt-0.5 text-[12.5px] text-muted">{expected !== undefined && expected > count ? `${toGo} to go · ${count} of ${expected} cards written` : finished ? `All done · ${cardsWord(count)}` : `${toGo} to go · ${cardsWord(count)}`}</p>
    </div>
  );
  const notes = saveSlot ? <div className="paper paper-shadow rounded px-4 py-3 text-sm text-ink">{saveSlot}</div> : null;
  const pencil = onEdit ? <Pencil onClick={onEdit} /> : null;
  const tools = finished ? null : (
    <StudyTools mode={mode} onMode={changeMode} modeLocked={modeLocked} speechAvailable={speechAvailable} readAloud={autoRead} onReadAloud={setAutoRead} />
  );
  const closePileModal = (pile: Pile) => {
    setViewingPile(null);
    viewButtonRefs.current[pile]?.focus();
  };
  const pileModal =
    allowBack && viewingPile !== null ? (
      <PileModal
        pile={viewingPile}
        entries={(viewingPile === 'got' ? gotList : missedList).map((index) => ({ index, card: cards[index] }))}
        totalCount={count}
        onClose={() => closePileModal(viewingPile)}
      />
    ) : null;

  if (kind === 'phone') {
    return (
      <main className={`on-desk w-full pb-4${arrive ? ' desk-arrive' : ''}`}>
        <div ref={stageRef} className="relative mx-auto w-full">
          {header}
          <div className="mt-2">{label}</div>
          <div className="mt-4 flex flex-col items-center">
            {/* Where the deck peeks out above the card. */}
            {current !== undefined && <div aria-hidden="true" className="h-9" />}
            {cardLayer}
            {center}
            {navigation}
            {piles}
            {tools && <div className="mt-5">{tools}</div>}
            {(notes || pencil) && (
              <div className="mt-6 flex w-full flex-col items-start gap-3">
                {notes}
                {pencil}
              </div>
            )}
          </div>
        </div>
        {pileModal}
      </main>
    );
  }

  return (
    <main className={`on-desk w-full pb-6${arrive ? ' desk-arrive' : ''}`}>
      <div ref={stageRef} className="relative mx-auto w-full">
        {header}
        <div className="mt-3 grid items-start gap-x-6 gap-y-7" style={{ gridTemplateColumns: `minmax(0, 1fr) ${size.w}px minmax(0, 1fr)` }}>
          <div className="flex flex-col items-center gap-7 pt-7">
            <div ref={slot('deck')} aria-hidden="true" style={{ width: small.w, height: small.h }} />
            <div className="flex w-full max-w-[260px] flex-col items-start gap-4">
              {label}
              {notes}
              {pencil}
            </div>
          </div>
          <div className="flex flex-col items-center">
            {cardLayer}
            {center}
            {navigation}
          </div>
          {piles}
          {tools && <div className="col-start-2">{tools}</div>}
        </div>
      </div>
      {pileModal}
    </main>
  );
}
