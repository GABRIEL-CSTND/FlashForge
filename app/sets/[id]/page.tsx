'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useUser } from '@/lib/auth';
import StudyViewer, { type StudyResult } from '@/components/StudyViewer';
import OpeningDeck from '@/components/desk/OpeningDeck';
import { isUuid, newId } from '@/lib/ids';
import CardEditor, { type CardPayload, type SaveOptions, type SaveResult } from '@/components/CardEditor';
import { apiFetch, errorMessage } from '@/lib/api-client';
import AssignPanel from '@/components/AssignPanel';
import { useProfile } from '@/components/ProfileProvider';
import { canUseTeacherTools } from '@/lib/role-types';
import type { FlashcardMode, StudyMode, StudyType } from '@/lib/study-types';
import { quoteSourceLabel } from '@/lib/sources';
import { validateSetTitle } from '@/lib/set-title';
import SourceFileViewer from '@/components/SourceFileViewer';

interface FlashcardSet {
  id: string;
  title: string;
  source_filename: string | null;
  study_type: StudyType;
  user_id: string | null;
}

interface AttemptSummary {
  id: string;
  assignmentId: string | null;
  studyType: string;
  mode: StudyMode | null;
  score: number;
  total: number;
  completedAt: string;
}

const FLASHCARD_SCORE_WORDS: Record<FlashcardMode, string> = {
  flip: 'got it',
  type: 'typed',
  match: 'matched',
};

type SaveState =
  | { status: 'idle' }
  | { status: 'signed-out' }
  | { status: 'saving' }
  | { status: 'saved'; forAssignment: boolean }
  | { status: 'error'; message: string };

interface Flashcard {
  id: string;
  question: string;
  answer: string;
  options: string[] | null;
  // True or false (#68): shown after answering.
  explanation: string | null;
  // Where the card came from in the uploaded file (lib/source-quotes.ts).
  source?: string | null;
  sourceLocation?: string | null;
  position: number;
}

interface SetSource {
  name: string | null;
  quotes: { id: string; excerpt: string | null; location: string | null }[];
}

export default function SetPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <Suspense fallback={<OpeningDeck morph={`deck-${id}`} />}>
      <SetLocation id={id} />
    </Suspense>
  );
}

function SetLocation({ id }: { id: string }) {
  const search = useSearchParams();
  const assignment = search.get('assignment');
  const shared = assignment ?? search.get('material');
  const classItemId = isUuid(shared) ? shared : null;
  const { user, loading } = useUser();
  if (loading) return <OpeningDeck morph={`deck-${id}`} />;
  if (shared !== null && !classItemId) {
    return <main className="min-h-screen flex items-center justify-center" role="alert">Open this class item from My Classes.</main>;
  }
  if (classItemId && !user) {
    return <main className="min-h-screen flex items-center justify-center" role="alert">Sign in to open this class item.</main>;
  }
  return (
    <StudySet key={`${id}/${user?.id ?? ''}/${assignment ? 'assessment' : 'practice'}/${classItemId ?? ''}`}
      id={id} userId={user?.id} assignmentId={isUuid(assignment) ? assignment : null} classItemId={classItemId} />
  );
}

function StudySet({ id, userId, assignmentId, classItemId }: {
  id: string; userId?: string; assignmentId: string | null; classItemId: string | null;
}) {
  const router = useRouter();
  const { profile } = useProfile();
  const [set, setSet] = useState<FlashcardSet | null>(null);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [allowBack, setAllowBack] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [titleError, setTitleError] = useState('');
  const [editingCards, setEditingCards] = useState(false);
  // Bumped after saving edited cards so the study view starts over on the new cards.
  const [viewerVersion, setViewerVersion] = useState(0);
  const [assigning, setAssigning] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>({ status: 'idle' });
  const [history, setHistory] = useState<AttemptSummary[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [{ data: setData, error: setError }, classItem] = await Promise.all([
        supabase.from('flashcard_sets').select('id, title, source_filename, study_type, user_id').eq('id', id).single(),
        // RLS limits reads to the class teacher and its members. Match the set and
        // category too, so an unrelated link cannot supply a different setting.
        classItemId ? supabase.from('assignments').select('category, allow_back')
          .eq('id', classItemId).eq('set_id', id).maybeSingle() : null,
      ]);

      if (cancelled) return;
      if (setError || !setData) {
        setLoadError('Set not found.');
        setLoading(false);
        return;
      }
      if (classItem) {
        const item = classItem.data;
        if (classItem.error || (assignmentId && item && typeof item.allow_back !== 'boolean')) {
          setLoadError('Could not load the class item settings. Refresh to try again.');
          setLoading(false);
          return;
        }
        const matchesLink = item && (assignmentId ? item.category !== 'material' : item.category === 'material');
        if (!matchesLink) {
          setLoadError('Class item not found. Open it from My Classes.');
          setLoading(false);
          return;
        }
      }
      const [{ data: cardData }, { data: sourceData }] = await Promise.all([
        supabase.from('flashcards').select('id, question, answer, options, explanation, position')
          .eq('set_id', id).order('position', { ascending: true }),
        supabase.rpc('study_set_source', { p_set_id: id, p_class_item_id: classItemId }),
      ]);
      if (cancelled) return;
      const source = sourceData as SetSource | null;
      const quotes = new Map((source?.quotes ?? []).map((quote) => [quote.id, quote]));
      setSet(setData);
      setAllowBack(!assignmentId || classItem?.data?.allow_back === true);
      setSourceName(source?.name ?? null);
      setCards((cardData ?? []).map((card) => {
        const quote = quotes.get(card.id);
        return { ...card, source: quote?.excerpt ?? null, sourceLocation: quote?.location ?? null };
      }));
      setLoading(false);
    };
    load();
    return () => { cancelled = true; };
  }, [id, assignmentId, classItemId]);

  const handleDelete = async () => {
    if (!set) return;
    const confirmed = window.confirm(
      `Delete "${set.title}"? This can't be undone.`
    );
    if (!confirmed) return;

    setDeleting(true);
    const { error } = await supabase.from('flashcard_sets').delete().eq('id', set.id);
    setDeleting(false);

    if (error) {
      alert('Failed to delete: ' + error.message);
      return;
    }

    router.push('/my-sets');
  };

  const startEditingTitle = () => {
    if (!set) return;
    setTitleDraft(set.title);
    setTitleError('');
    setIsEditingTitle(true);
  };

  const cancelEditingTitle = () => {
    setIsEditingTitle(false);
    setTitleError('');
  };

  const saveTitle = async () => {
    if (!set) return;

    const checked = validateSetTitle(titleDraft);
    if ('error' in checked) {
      setTitleError(checked.error);
      return;
    }
    if (checked.title === set.title) {
      setIsEditingTitle(false);
      return;
    }

    setSavingTitle(true);
    setTitleError('');

    const { error } = await supabase
      .from('flashcard_sets')
      .update({ title: checked.title })
      .eq('id', set.id);

    setSavingTitle(false);

    if (error) {
      setTitleError('Could not rename the study guide. Please try again.');
      return;
    }

    setSet({ ...set, title: checked.title });
    setIsEditingTitle(false);
  };

  const saveCards = async (payload: CardPayload[], options?: SaveOptions): Promise<SaveResult> => {
    if (!set) return { ok: false, error: 'Set not found.', cardIndex: null };
    try {
      const res = await apiFetch(`/api/sets/${set.id}/cards`, { method: 'PUT', body: { cards: payload } });
      if (!res.ok) {
        const cardIndex = typeof res.data.cardIndex === 'number' ? res.data.cardIndex : null;
        return { ok: false, error: errorMessage(res.data), cardIndex };
      }
      // The reply has the cards' text but not where each came from, so carry that
      // over by card id, for cards whose question and answer are unchanged: the
      // database drops the quote of a rewritten card (replace_set_cards).
      const saved = res.data.cards as Flashcard[];
      setCards((before) => {
        const old = new Map(before.map((c) => [c.id, c]));
        return saved.map((c) => {
          const was = old.get(c.id);
          const same = was !== undefined && was.question === c.question && was.answer === c.answer;
          return { ...c, source: same ? was.source ?? null : null, sourceLocation: same ? was.sourceLocation ?? null : null };
        });
      });
      if (!options?.keepOpen) {
        setEditingCards(false);
      }
      setViewerVersion((v) => v + 1);
      return { ok: true, cards: saved };
    } catch {
      return { ok: false, error: 'Could not reach the server. Check your connection and try again.', cardIndex: null };
    }
  };

  // Saves each finished run as an attempt (#57). The id is made once per
  // finish, so a retried request can't create a second attempt.
  const recordAttempt = async (result: StudyResult) => {
    if (!set) return;
    if (!userId) {
      setSaveState({ status: 'signed-out' });
      return;
    }
    setSaveState({ status: 'saving' });
    try {
      const res = await apiFetch('/api/attempts', {
        method: 'POST',
        body: { id: newId(), setId: set.id, assignmentId, mode: result.mode ?? null, answers: result.answers },
      });
      if (!res.ok) {
        setSaveState({ status: 'error', message: errorMessage(res.data, "Couldn't save your score.") });
        return;
      }
      const attempt = res.data.attempt as AttemptSummary;
      setSaveState({ status: 'saved', forAssignment: attempt.assignmentId !== null });
      const recent = await apiFetch(`/api/attempts?setId=${set.id}`);
      if (recent.ok) setHistory(recent.data.attempts as AttemptSummary[]);
    } catch {
      setSaveState({ status: 'error', message: "Couldn't reach the server, so your score wasn't saved." });
    }
  };

  // A deck picked up in My Sets or My Classes morphs into this while it loads.
  if (loading) return <OpeningDeck morph={`deck-${id}`} />;

  if (loadError || !set) {
    return <main className="min-h-screen flex items-center justify-center" role="alert">{loadError || 'Set not found.'}</main>;
  }

  const isOwner = !!userId && set.user_id === userId;

  if (isOwner && editingCards) {
    return (
      <CardEditor
        studyType={set.study_type}
        cards={cards}
        onSave={saveCards}
        onCancel={() => setEditingCards(false)}
      />
    );
  }

  const deleteSlot = isOwner ? (
    <div className="text-center space-y-2">
      {isEditingTitle ? (
        <div className="flex flex-col items-center gap-2">
          <input
            autoFocus
            aria-label="Study guide name"
            aria-invalid={titleError ? true : undefined}
            aria-describedby={titleError ? 'title-rename-error' : undefined}
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveTitle();
              if (e.key === 'Escape') cancelEditingTitle();
            }}
            disabled={savingTitle}
            className="w-full max-w-xs text-center px-3 py-1.5 rounded-lg border text-sm"
            placeholder="Study guide name"
          />
          {titleError && <p id="title-rename-error" role="alert" className="text-xs text-pencil">{titleError}</p>}
          <div className="flex gap-3 text-sm">
            <button
              onClick={saveTitle}
              disabled={savingTitle}
              className="text-link hover:underline disabled:opacity-40"
            >
              {savingTitle ? 'Saving...' : 'Save'}
            </button>
            <button
              onClick={cancelEditingTitle}
              disabled={savingTitle}
              className="text-muted hover:underline disabled:opacity-40"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-2">
          {/* Edit cards is the pencil on the study screen (onEdit below). */}
          <button
            onClick={startEditingTitle}
            className="text-sm text-muted hover:underline"
          >
            Rename this set
          </button>
          {canUseTeacherTools(profile?.role) && (
            <button
              onClick={() => setAssigning(true)}
              className="text-sm text-muted hover:underline"
            >
              Assign to class
            </button>
          )}
        </div>
      )}
      <div>
        <button
          onClick={handleDelete}
          disabled={deleting}
          className="text-sm text-pencil hover:underline disabled:opacity-40"
        >
          {deleting ? 'Deleting...' : 'Delete this set'}
        </button>
      </div>
    </div>
  ) : null;

  // Flashcard scores say how they were made: marked by the student, typed (#66)
  // or matched (#67).
  const scoreLabel = (a: AttemptSummary) =>
    `${a.score} / ${a.total}${a.studyType !== 'flashcard' ? '' : ` ${FLASHCARD_SCORE_WORDS[a.mode ?? 'flip']}`}`;

  const completionSlot =
    saveState.status === 'idle' ? null : (
      <div className="space-y-3 rounded-xl border p-4 text-left text-sm">
        <p
          role={saveState.status === 'error' ? 'alert' : 'status'}
          className={
            saveState.status === 'error' ? 'text-pencil' : saveState.status === 'saved' ? 'text-green-800' : 'text-muted'
          }
        >
          {saveState.status === 'signed-out' && 'Sign in to save your scores.'}
          {saveState.status === 'saving' && 'Saving your score...'}
          {saveState.status === 'saved' &&
            (saveState.forAssignment
              ? '✓ Saved to your scores. Your teacher can see it.'
              : '✓ Saved to your scores. Only you can see this one.')}
          {saveState.status === 'error' && saveState.message}
        </p>
        {history.length > 0 && (
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-wide text-muted">Your recent scores</p>
            <ul className="space-y-1" aria-label="Your recent scores">
              {history.map((a) => (
                <li key={a.id} className="flex justify-between gap-3">
                  <span className="text-muted">{new Date(a.completedAt).toLocaleString()}</span>
                  <span className="font-medium">{scoreLabel(a)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );

  // Anyone who can open the set can host a live game with it (#26).
  const playLive = (
    <Link href={`/play?set=${set.id}`} className="text-sm font-semibold text-brass-ink hover:underline">
      Play live with friends
    </Link>
  );

  return (
    <>
    <StudyViewer
      key={viewerVersion}
      title={set.title}
      studyType={set.study_type}
      cards={cards}
      allowBack={allowBack}
      onFinish={() => router.push('/')}
      onEdit={isOwner ? () => setEditingCards(true) : undefined}
      saveSlot={
        <div className="space-y-2 text-center">
          {sourceName && <SourceFileViewer source={{ name: sourceName, setId: set.id, classItemId }} />}
          <div>{playLive}</div>
          {deleteSlot}
        </div>
      }
      onComplete={recordAttempt}
      completionSlot={completionSlot}
      quoteLabel={quoteSourceLabel(set.source_filename)}
      arrive
    />
    {isOwner && assigning && (
      <AssignPanel setId={set.id} setTitle={set.title} onClose={() => setAssigning(false)} />
    )}
    </>
  );
}
