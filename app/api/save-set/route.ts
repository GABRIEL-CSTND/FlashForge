import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { validateCards } from '@/lib/card-rules';
import { isStudyType } from '@/lib/study-types';
import { markSaved } from '@/lib/history';
import { errorResponse, readJsonBody } from '@/lib/route-helpers';
import { validateSetTitle } from '@/lib/set-title';
import { scheduleAdminActivityEmail } from '@/lib/admin-activity-email';

// This field also stores the URL for a guide made from a web page.
const MAX_SOURCE_FILENAME_CHARS = 2048;

// The quote and its location come from /api/generate, but this body is whatever
// the caller sent, so keep them to short plain text, or nothing.
const MAX_QUOTE_CHARS = 600;
const MAX_LOCATION_CHARS = 40;
function shortText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  return value.trim().slice(0, max) || null;
}

// Save a freshly generated guide, or one from History (signed-in users only).
// The cards are checked with the same rules as the card editor
// (lib/card-rules.ts), so only sets the study screen can show are saved (#68).
export async function POST(req: NextRequest) {
  try {
    const body = await readJsonBody(req);
    const { title, studyType, sourceFilename, items, historyId } = body ?? {};

    if (!isStudyType(studyType) || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }
    const setTitle = validateSetTitle(title);
    if ('error' in setTitle) {
      return NextResponse.json({ error: setTitle.error }, { status: 400 });
    }
    if (sourceFilename != null && (typeof sourceFilename !== 'string' || sourceFilename.includes('\0'))) {
      return NextResponse.json({ error: 'Enter a valid source filename or link.' }, { status: 400 });
    }
    if (sourceFilename != null && Array.from(sourceFilename).length > MAX_SOURCE_FILENAME_CHARS) {
      return NextResponse.json(
        { error: `Source filenames and links must be ${MAX_SOURCE_FILENAME_CHARS} characters or fewer.` },
        { status: 400 }
      );
    }

    let userId: string | null = null;
    const authHeader = req.headers.get('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length);
      const { data } = await supabaseAdmin.auth.getUser(token);
      userId = data.user?.id ?? null;
    }

    if (!userId) {
      return NextResponse.json(
        { error: 'You must be signed in to save a study guide.' },
        { status: 401 }
      );
    }

    // New cards only: any ids sent along are ignored.
    const candidates = items.map((item: unknown): Record<string, unknown> => ({
      ...(item && typeof item === 'object' ? item : {}),
      id: null,
    }));
    const checked = validateCards(candidates, studyType);
    if (!checked.ok) {
      return NextResponse.json({ error: checked.error }, { status: 400 });
    }

    const { data: newSet, error: setError } = await supabaseAdmin
      .from('flashcard_sets')
      .insert({
        title: setTitle.title,
        source_filename: sourceFilename ?? null,
        study_type: studyType,
        user_id: userId,
      })
      .select()
      .single();

    if (setError || !newSet) {
      throw setError ?? new Error('Creating the set returned no row.');
    }

    // validateCards keeps the cards in order, one for one, but doesn't carry the
    // quote, so each card's quote is read from the item at the same position.
    const rows = checked.cards.map((card, i) => ({
      set_id: newSet.id,
      question: card.question,
      answer: card.answer,
      options: card.options,
      explanation: card.explanation,
      source_excerpt: shortText(candidates[i].source, MAX_QUOTE_CHARS),
      source_location: shortText(candidates[i].sourceLocation, MAX_LOCATION_CHARS),
      position: i,
    }));

    const { error: cardsError } = await supabaseAdmin.from('flashcards').insert(rows);
    if (cardsError) {
      // Don't leave an empty set behind.
      const { error: cleanupError } = await supabaseAdmin.from('flashcard_sets').delete().eq('id', newSet.id);
      if (cleanupError) console.error('[save-set] could not remove the empty set:', cleanupError);
      throw cardsError;
    }

    // History shows the guide as saved, with a link to this set.
    await markSaved(userId, historyId, newSet.id);
    scheduleAdminActivityEmail(userId, 'Saved a study set');

    return NextResponse.json({ id: newSet.id });
  } catch (err) {
    return errorResponse(err, 'save-set');
  }
}
