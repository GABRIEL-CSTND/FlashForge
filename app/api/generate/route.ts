import { after, NextRequest, NextResponse } from 'next/server';
import { generateStudyItems, GeminiError, type Attachment } from '@/lib/gemini';
import { isStudyType, parseDifficulty, parseQuestionCount } from '@/lib/study-types';
import {
  FILE_TYPES,
  fileKind,
  fileProblem,
  isPhoto,
  MAX_UPLOAD_BYTES,
  MIN_SOURCE_CHARS,
  pastedTextProblem,
  SCANNED_PDF_TEXT_CHARS,
  titleFromText,
  topicProblem,
} from '@/lib/sources';
import { docxText, pptxText } from '@/lib/office-text';
import { lineUnits, pageUnits, type SourceUnits } from '@/lib/source-quotes';
import { cleanFileName, parsePages } from '@/lib/pdf-pages';
import { fetchWebPage, WebPageError } from '@/lib/web-page';
import { findTopic, TopicError } from '@/lib/topic';
import {
  identifyCaller,
  recordGeneration,
  startGeneration,
  type GenerationLog,
  type GenerationState,
} from '@/lib/generation-logs';
import { limitMessage } from '@/lib/generation-limits';
import {
  encodeEvent,
  PROGRESS_MIME,
  type CardsEvent,
  type ProgressEvent,
  type StepEvent,
} from '@/lib/generation-progress';
import { addToHistory } from '@/lib/history';
import { reportHandledServerError } from '@/lib/report-server-error';

export const runtime = 'nodejs';
// Model retries are capped at 125s for 50 cards. Leave room for upload and parsing.
export const maxDuration = 150;

// `units` says how the text splits into PDF pages or text lines, so a card can say
// where its quote is (lib/source-quotes.ts). Word and PowerPoint files have no
// pages or lines to point at, so they get none.
async function extractText(file: File): Promise<{ text: string; units?: SourceUnits }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  switch (fileKind(file.name, file.type)) {
    case 'pdf': {
      const { extractText: extractPdfText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(bytes);
      const { text: pages } = await extractPdfText(pdf, { mergePages: false });
      return pageUnits(pages);
    }
    // Word and PowerPoint (#71).
    case 'docx':
      return { text: docxText(bytes) };
    case 'pptx':
      return { text: pptxText(bytes) };
    default:
      return lineUnits(Buffer.from(bytes).toString('utf-8'));
  }
}

// Nothing becomes a set until the user explicitly saves it via /api/save-set.
// The only writes are the usage log (#62), the daily limit check (#63) and, for
// a signed-in user, the guide's entry in their History (lib/history.ts).
// `report` is told each step as it starts (see POST below).
async function generate(
  req: NextRequest,
  report: (event: StepEvent | CardsEvent) => void = () => {},
  // Send the first cards as they are written (only when progress is on).
  preview = false
): Promise<NextResponse> {
  const startedAt = Date.now();
  const log: GenerationLog = {
    studyType: 'flashcard',
    model: null,
    success: false,
    errorKind: 'server_error',
    durationMs: 0,
    requests: {},
  };
  const state: GenerationState = { caller: null, reservedId: null, refused: false };
  const done = (res: NextResponse, outcome: Pick<GenerationLog, 'success' | 'errorKind'> & { model?: string }) => {
    Object.assign(log, outcome, { durationMs: Date.now() - startedAt });
    return res;
  };
  // The usage log is written once the response has gone out, so it never slows
  // generation down, and only once the generation itself has finished. With
  // progress on, the response can end first (the student closes the page) while
  // the AI is still working; logging right then would save a failure that
  // doesn't count toward the daily limit (#63), though the AI was used. after()
  // keeps the server running until this has finished.
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  after(async () => {
    await finished;
    await recordGeneration(req, state, log);
  });

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    // Pasted notes (#70) come instead of a file. Forms send each line break as
    // CR LF; count it as one character, like the upload page does.
    const pastedRaw = formData.get('text');
    const pasted = typeof pastedRaw === 'string' ? pastedRaw.replace(/\r\n?/g, '\n') : null;
    // A link to a web page (#74) or a topic to look up (#79) also come instead of a file.
    const link = formData.get('url');
    // The text of a PDF's pages, read in the browser (#44), instead of the file.
    const pagesRaw = formData.get('pages');
    const topic = formData.get('topic');
    const studyTypeRaw = formData.get('studyType');
    const studyType = isStudyType(studyTypeRaw) ? studyTypeRaw : 'flashcard';
    log.studyType = studyType;
    // Use the shared count range and default (#65, #104).
    const count = parseQuestionCount(formData.get('count'));
    // Easy, medium or hard (#79); anything else is medium.
    const difficulty = parseDifficulty(formData.get('difficulty'));

    // Reserve a slot under both daily limits before any AI request.
    state.caller = await identifyCaller(req);
    try {
      const slot = await startGeneration(state.caller, studyType);
      if (!slot.allowed) {
        state.refused = true;
        return done(
          NextResponse.json(
            { error: limitMessage(slot.limit, slot.reason), limit: slot.limit, resetsAt: slot.resetsAt },
            { status: 429 }
          ),
          { success: false, errorKind: 'limit' }
        );
      }
      state.reservedId = slot.id;
    } catch (err) {
      console.error('[generate] daily limit check failed:', err);
      await reportHandledServerError('generation', err);
      return done(
        NextResponse.json(
          { error: "We couldn't check today's generation limit. Please try again in a moment." },
          { status: 503 }
        ),
        { success: false, errorKind: 'server_error' }
      );
    }

    report({ type: 'step', step: 'reading' });
    let text: string;
    let title: string;
    let sourceFilename: string | null;
    let sourceFile: File | { name: string; pages: string[] } | undefined;
    // Photos (#72) go to the AI as they are, with no text taken out first.
    let attachment: Attachment | undefined;
    // Where a link's page or a topic's article came from, to credit it (#79).
    let source: { name: string; url: string } | null = null;
    // A typed topic: what the guide should focus on in its article.
    let focus: string | undefined;
    // Where each page or line of text is, for saying where a card's quote is from.
    let units: SourceUnits | undefined;
    if (pasted !== null) {
      const problem = pastedTextProblem(pasted);
      if (problem) {
        return done(NextResponse.json({ error: problem }, { status: 422 }), { success: false, errorKind: 'unreadable' });
      }
      ({ text, units } = lineUnits(pasted));
      title = titleFromText(pasted);
      sourceFilename = null;
    } else if (typeof link === 'string') {
      // Fetched only after the daily limit check above, with the protections in lib/web-page.ts.
      try {
        const page = await fetchWebPage(link);
        text = page.text;
        title = page.title ? titleFromText(page.title) : new URL(page.url).hostname;
        sourceFilename = page.url;
        source = { name: title, url: page.url };
      } catch (err) {
        if (!(err instanceof WebPageError)) throw err;
        console.error('[generate] web page failed:', err.message);
        return done(NextResponse.json({ error: err.userMessage }, { status: 422 }), { success: false, errorKind: 'unreadable' });
      }
      if (text.trim().length < MIN_SOURCE_CHARS) {
        return done(
          NextResponse.json(
            { error: "We couldn't find enough text on this page. Pages that need signing in can't be read; try pasting the text." },
            { status: 422 }
          ),
          { success: false, errorKind: 'unreadable' }
        );
      }
    } else if (typeof topic === 'string') {
      // Looked up on Wikipedia (lib/topic.ts), only after the daily limit check above.
      const problem = topicProblem(topic);
      if (problem) {
        return done(NextResponse.json({ error: problem }, { status: 422 }), { success: false, errorKind: 'unreadable' });
      }
      try {
        const article = await findTopic(topic.trim());
        text = article.text;
        title = article.title;
        sourceFilename = article.url;
        source = { name: `Wikipedia: ${article.title}`, url: article.url };
        focus = topic.trim();
      } catch (err) {
        if (!(err instanceof TopicError)) throw err;
        console.error('[generate] topic lookup failed:', err.message);
        return done(NextResponse.json({ error: err.userMessage }, { status: 422 }), { success: false, errorKind: 'unreadable' });
      }
    } else if (typeof pagesRaw === 'string') {
      // A PDF the browser read itself (#44): only the text of its pages was sent, in
      // the same form the server's own PDF reading produces, so it goes on from here
      // exactly as a PDF sent whole does. Checked like any other input.
      const parsed = parsePages(pagesRaw);
      if ('error' in parsed) {
        return done(NextResponse.json({ error: parsed.error }, { status: 422 }), { success: false, errorKind: 'unreadable' });
      }
      const name = cleanFileName(formData.get('fileName'));
      ({ text, units } = pageUnits(parsed.pages));
      title = name.replace(/\.[^/.]+$/, '') || name;
      sourceFilename = name;
      // Signed in, the browser also sends the original PDF when it fits (#111),
      // only to keep with the guide in History; the AI reads the pages.
      sourceFile =
        file instanceof File && fileKind(file.name, file.type) === 'pdf' && file.size <= MAX_UPLOAD_BYTES
          ? file
          : { name, pages: parsed.pages };
    } else {
      if (!(file instanceof File)) {
        return done(NextResponse.json({ error: 'Missing file' }, { status: 400 }), { success: false, errorKind: 'no_file' });
      }
      // The upload page checks this too; this covers anything else that calls the API.
      const problem = fileProblem(file.name, file.type, file.size);
      if (problem) {
        return done(NextResponse.json({ error: problem }, { status: 422 }), { success: false, errorKind: 'unreadable' });
      }
      const kind = fileKind(file.name, file.type);
      try {
        if (isPhoto(kind)) {
          attachment = { mimeType: FILE_TYPES[kind].mime, data: Buffer.from(await file.arrayBuffer()).toString('base64') };
          text = '';
        } else {
          ({ text, units } = await extractText(file));
          // A scanned PDF (#73) is pictures of pages with little or no text in
          // it, so the AI reads the PDF itself.
          if (kind === 'pdf' && text.replace(/\s+/g, '').length < SCANNED_PDF_TEXT_CHARS) {
            attachment = { mimeType: FILE_TYPES.pdf.mime, data: Buffer.from(await file.arrayBuffer()).toString('base64') };
            text = '';
            units = undefined;
          }
        }
      } catch (err) {
        console.error('[generate] text extraction failed:', err);
        return done(
          NextResponse.json(
            { error: "We couldn't read this file. Please try a different file, or paste the text." },
            { status: 422 }
          ),
          { success: false, errorKind: 'unreadable' }
        );
      }
      title = file.name.replace(/\.[^/.]+$/, '');
      sourceFilename = file.name;
      sourceFile = file;
    }
    if (!attachment && (!text || text.trim().length < MIN_SOURCE_CHARS)) {
      return done(
        NextResponse.json({ error: 'Could not extract enough readable text from this file.' }, { status: 422 }),
        { success: false, errorKind: 'unreadable' }
      );
    }

    report({ type: 'step', step: 'writing' });
    // Every request after the first is a retry or a switch to the next model.
    let attempts = 0;
    let firstModel = '';
    const { items, model } = await generateStudyItems(text, studyType, {
      count,
      attachment,
      difficulty,
      focus,
      units,
      onCards: preview
        ? (cards) =>
            report({
              type: 'cards',
              title,
              sourceFilename,
              source,
              studyType,
              items: cards as unknown as Record<string, unknown>[],
            })
        : undefined,
      onRequest: (m) => {
        log.requests[m] = (log.requests[m] ?? 0) + 1;
        attempts += 1;
        if (attempts === 1) firstModel = m;
        else report({ type: 'step', step: 'writing', attempt: attempts, backup: m !== firstModel });
      },
    });

    // A signed-in user keeps every guide they make in History, saved or not.
    const historyId = state.caller?.userId
      ? await addToHistory(state.caller.userId, { title, studyType, sourceFilename, source, items, sourceFile })
      : null;

    return done(
      NextResponse.json({
        title,
        sourceFilename,
        // Credit for a web page or Wikipedia article; null for files and pasted notes.
        source,
        studyType,
        items,
        // Which model produced this guide (Gemini, or the Gemma backup).
        model,
        // The guide's entry in History; null when signed out, or if it couldn't be kept.
        historyId,
      }),
      { success: true, errorKind: null, model }
    );
  } catch (err) {
    // Never send raw API errors to the browser; log the details server-side instead.
    console.error('[generate] failed:', err);
    if (err instanceof GeminiError && err.unreadable) {
      return done(NextResponse.json({ error: err.userMessage }, { status: 422 }), {
        success: false,
        errorKind: 'unreadable',
      });
    }
    await reportHandledServerError('generation', err);
    if (err instanceof GeminiError) {
      return done(NextResponse.json({ error: err.userMessage }, { status: err.retryable ? 503 : 502 }), {
        success: false,
        errorKind: err.retryable ? 'ai_busy' : 'ai_failed',
      });
    }
    return done(
      NextResponse.json(
        { error: 'Something went wrong while generating your study guide. Please try again.' },
        { status: 500 }
      ),
      { success: false, errorKind: 'server_error' }
    );
  } finally {
    finish();
  }
}

// Normal requests get the plain JSON answer. The upload page also asks for progress
// (Accept: application/x-ndjson): then each step is sent as it starts, followed by one
// "result" event with the status and body the JSON answer would have had.
export async function POST(req: NextRequest) {
  if (!req.headers.get('accept')?.includes(PROGRESS_MIME)) return generate(req);

  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      // The browser went away; keep generating (the usage log still needs the outcome) but stop writing.
      open = false;
    },
  });
  const send = (event: ProgressEvent) => {
    if (!open) return;
    try {
      controller.enqueue(encoder.encode(encodeEvent(event)));
    } catch {
      open = false;
    }
  };

  // generate() runs up to its first await right here, inside the request, which is
  // where after() (the usage log) has to be called.
  generate(req, send, true)
    .then(async (res) => send({ type: 'result', status: res.status, body: await res.json().catch(() => ({})) }))
    .catch(async (err) => {
      await reportHandledServerError('generation', err);
      send({
        type: 'result',
        status: 500,
        body: { error: 'Something went wrong while generating your study guide. Please try again.' },
      });
    })
    .finally(() => {
      if (!open) return;
      open = false;
      try {
        controller.close();
      } catch {
        // already closed
      }
    });

  return new Response(stream, {
    headers: {
      'Content-Type': `${PROGRESS_MIME}; charset=utf-8`,
      'Cache-Control': 'no-cache, no-transform',
      // Ask proxies not to hold the steps back until the end.
      'X-Accel-Buffering': 'no',
    },
  });
}
