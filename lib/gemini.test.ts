import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANSWER_LIMITS, createItemScanner, generateStudyItems as generate, minValidItems, mixedRequest, requestedCount } from '@/lib/gemini';
import { lineUnits, pageUnits } from '@/lib/source-quotes';

// Gemini is never called for real here: fetch is replaced by canned responses.

// This suite replaces the provider transport. Exercise real reservation behavior
// separately against the disposable PostgreSQL database.
function generateStudyItems(text: string, type: Parameters<typeof generate>[1], options: Partial<Parameters<typeof generate>[2]> = {}) {
  return generate(text, type, { beforeRequest: async () => {}, ...options });
}

interface SentRequest {
  model: string;
  prompt: string;
  body: Record<string, unknown>;
}

let sent: SentRequest[];

function reply(items: unknown[]) {
  return new Response(
    JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(items) }] } }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

function mockModel(respond: (req: SentRequest) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      const req = {
        model: url.split('/models/')[1].split(':')[0],
        prompt: body.contents[0].parts[0].text as string,
        body,
      };
      sent.push(req);
      return respond(req);
    })
  );
}

const flashcards = (n: number) => Array.from({ length: n }, (_, i) => ({ question: `Clue number ${i + 1}`, answer: `Term ${i + 1}` }));

beforeEach(() => {
  sent = [];
  vi.stubEnv('GEMINI_API_KEY', 'test-key');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('generation cancellation', () => {
  it('does not dispatch when cancelled during the async attempt claim', async () => {
    const controller = new AbortController();
    mockModel(() => reply(flashcards(10)));
    const beforeRequest = vi.fn(async () => controller.abort());
    await expect(generateStudyItems('Long synthetic study notes.', 'flashcard', {
      beforeRequest, signal: controller.signal,
    })).rejects.toMatchObject({ name: 'AbortError' });
    expect(beforeRequest).toHaveBeenCalledTimes(1);
    expect(sent).toEqual([]);
  });

  it('aborts an active provider call and never retries or falls back', async () => {
    const controller = new AbortController();
    let entered!: () => void;
    const dispatched = new Promise<void>((resolve) => { entered = resolve; });
    const fetchModel = vi.fn((_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
        entered();
      })
    );
    vi.stubGlobal('fetch', fetchModel);
    const pending = generateStudyItems('Long synthetic study notes.', 'flashcard', { signal: controller.signal });
    await dispatched;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchModel).toHaveBeenCalledTimes(1);
  });
});

describe('question count (#65)', () => {
  it('asks for a few spares and the right minimum', () => {
    expect(requestedCount('flashcard', 10)).toBe(12);
    expect(requestedCount('multiple_choice', 10)).toBe(13);
    expect(requestedCount('true_false', 10)).toBe(12);
    expect(requestedCount('flashcard', 30)).toBe(36);
    expect(requestedCount('multiple_choice', 30)).toBe(39);
    expect(requestedCount('multiple_choice', 5)).toBe(7);
    expect(minValidItems(10)).toBe(6);
    expect(minValidItems(5)).toBe(3);
    expect(minValidItems(30)).toBe(18);
  });

  it('asks the AI for the chosen count plus spares, and returns no more than the count', async () => {
    mockModel(() => reply(flashcards(60)));
    const { items, model } = await generateStudyItems('Some notes about cells.', 'flashcard', { count: 50 });
    expect(sent).toHaveLength(1);
    expect(sent[0].prompt).toContain('Produce exactly 60 items.');
    expect(items).toHaveLength(50);
    expect(items[49]).toEqual({ question: 'Clue number 50', answer: 'Term 50' });
    expect(model).toBe('gemini-3.5-flash');
  });

  it('keeps fewer items than asked when enough of them are usable', async () => {
    mockModel(() => reply([...flashcards(3), { question: 'Broken', answer: '<b>html</b>' }]));
    const { items } = await generateStudyItems('Some notes.', 'flashcard', { count: 5 });
    expect(items).toHaveLength(3);
  });

  it('gives a 50-card request more time and tries another model after a timeout', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    mockModel(({ model }) => {
      if (model === 'gemini-3.5-flash') throw new DOMException('Timed out', 'TimeoutError');
      return reply(flashcards(60));
    });

    const { items } = await generateStudyItems('Some notes about cells.', 'flashcard', { count: 50 });

    expect(items).toHaveLength(50);
    expect(timeout).toHaveBeenNthCalledWith(1, 75_000);
    expect(sent.map(({ model }) => model)).toEqual(['gemini-3.5-flash', 'gemini-3.5-flash-lite']);
  });

  it('tries the next model when too few items are usable for the chosen count', async () => {
    // 11 usable items is fine for 10 questions but not for 20 (at least 12).
    mockModel((req) =>
      req.model === 'gemini-3.5-flash'
        ? new Response('quota', { status: 429 })
        : reply(req.model === 'gemini-3.5-flash-lite' ? flashcards(11) : flashcards(22))
    );
    const { items, model } = await generateStudyItems('Some notes.', 'flashcard', { count: 20 });
    // flash: 429 (skips ahead); flash-lite: too few twice; gemma: enough.
    expect(sent.map((r) => r.model)).toEqual([
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
      'gemma-4-26b-a4b-it',
    ]);
    expect(model).toBe('gemma-4-26b-a4b-it');
    expect(items).toHaveLength(20);
  });

  it('defaults to 10 items and reports every request', async () => {
    const onRequest = vi.fn();
    mockModel(() => reply(flashcards(12)));
    const { items } = await generateStudyItems('Some notes.', 'flashcard', { onRequest });
    expect(sent[0].prompt).toContain('Produce exactly 12 items.');
    expect(items).toHaveLength(10);
    expect(onRequest).toHaveBeenCalledWith('gemini-3.5-flash');
  });
});

describe('true or false (#68)', () => {
  const statement = (i: number, answer: unknown, explanation?: unknown) => ({ question: `Statement number ${i} about cells.`, answer, explanation });

  it('asks for statements and keeps them as True/False cards with their corrections', async () => {
    mockModel(() =>
      reply([
        statement(1, 'True', ''),
        statement(2, 'false', 'The corrected fact.'),
        statement(3, 'Maybe'),
        statement(4, true),
        statement(5, 'False', '<b>broken</b>'),
        statement(6, 'False', 'Another correction.'),
      ])
    );
    const { items } = await generateStudyItems('Notes about cells.', 'true_false', { count: 5 });
    expect(sent[0].prompt).toContain('Create true-or-false statements.');
    expect(sent[0].prompt).toContain('Produce exactly 6 items.');
    expect(sent[0].body.generationConfig).toMatchObject({
      responseSchema: { type: 'ARRAY', items: { required: ['question', 'answer', 'explanation', 'source'] } },
    });
    // "Maybe" is dropped; a broken explanation is dropped but the statement kept.
    expect([...items].sort((a, b) => a.question.localeCompare(b.question))).toEqual([
      { question: 'Statement number 1 about cells.', answer: 'True', options: ['True', 'False'] },
      { question: 'Statement number 2 about cells.', answer: 'False', options: ['True', 'False'], explanation: 'The corrected fact.' },
      { question: 'Statement number 4 about cells.', answer: 'True', options: ['True', 'False'] },
      { question: 'Statement number 5 about cells.', answer: 'False', options: ['True', 'False'] },
      { question: 'Statement number 6 about cells.', answer: 'False', options: ['True', 'False'], explanation: 'Another correction.' },
    ]);
  });

  it('tells Gemma the format in the prompt', async () => {
    mockModel((req) =>
      req.model === 'gemma-4-26b-a4b-it'
        ? reply([statement(1, 'True'), statement(2, 'False', 'Fixed.'), statement(3, 'True')])
        : new Response('quota', { status: 429 })
    );
    await generateStudyItems('Notes.', 'true_false', { count: 5 });
    expect(sent.at(-1)!.prompt).toContain('"answer" ("True" or "False")');
  });
});

describe('mixed quiz (#69)', () => {
  const mcItem = (i: number) => ({ type: 'multiple_choice', question: `Clue for choice ${i}`, options: [`Right ${i}`, 'Wrong A', 'Wrong B', 'Wrong C'], answer: `Right ${i}` });
  const tfItem = (i: number) => ({ type: 'true_false', question: `Statement ${i} about cells.`, answer: i % 2 ? 'True' : 'False', explanation: i % 2 ? '' : 'Fixed.' });
  const idItem = (i: number) => ({ type: 'identification', question: `Clue for term ${i}`, answer: `Term ${i}` });
  const kinds = (items: { options?: string[] }[]) =>
    items.map((i) => (!i.options ? 'id' : i.options.length === 2 ? 'tf' : 'mc')).join(',');

  it('asks for each part with spares and keeps each part\'s share, in order', async () => {
    mockModel(() => reply([...[1, 2, 3, 4, 5].map(mcItem), ...[1, 2, 3, 4].map(tfItem), ...[1, 2, 3, 4].map(idItem)]));
    const { items } = await generateStudyItems('Notes.', 'mixed', { count: 10 });
    expect(mixedRequest(10)).toEqual({ multiple_choice: 6, true_false: 4, identification: 4 });
    expect(sent[0].prompt).toContain('Produce exactly 14 items.');
    expect(sent[0].prompt).toContain('Part I: exactly 6 items with "type": "multiple_choice".');
    expect(sent[0].prompt).toContain('Part III: exactly 4 items with "type": "identification".');
    expect(kinds(items)).toBe('mc,mc,mc,mc,tf,tf,tf,id,id,id');
    expect(items.slice(0, 4).map((i) => i.answer)).toEqual(['Right 1', 'Right 2', 'Right 3', 'Right 4']);
    expect(items[9]).toEqual({ question: 'Clue for term 3', answer: 'Term 3' });
  });

  it('fills a short part from the other parts\' spares, and guesses a missing type', async () => {
    const untyped: Record<string, unknown> = { ...idItem(1) };
    delete untyped.type;
    mockModel(() => reply([...[1, 2, 3, 4, 5].map(mcItem), ...[1, 2, 3, 4].map(tfItem), untyped, { ...idItem(2), answer: 'x '.repeat(20) }]));
    const { items } = await generateStudyItems('Notes.', 'mixed', { count: 10 });
    // Identification has 1 usable item, so a spare multiple-choice and true-or-false one fill in.
    expect(kinds(items)).toBe('mc,mc,mc,mc,mc,tf,tf,tf,tf,id');
  });

  it('tries the next model when a whole part is missing', async () => {
    mockModel((req) =>
      reply(
        req.model === 'gemini-3.5-flash'
          ? [...[1, 2, 3, 4, 5, 6].map(mcItem), ...[1, 2, 3, 4, 5].map(tfItem)]
          : [...[1, 2, 3, 4].map(mcItem), ...[1, 2, 3].map(tfItem), ...[1, 2, 3].map(idItem)]
      )
    );
    const { items, model } = await generateStudyItems('Notes.', 'mixed', { count: 10 });
    expect(sent.map((r) => r.model)).toEqual(['gemini-3.5-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite']);
    expect(model).toBe('gemini-3.5-flash-lite');
    expect(kinds(items)).toBe('mc,mc,mc,mc,tf,tf,tf,id,id,id');
  });
});

describe('photos (#72)', () => {
  const photo = { mimeType: 'image/jpeg', data: 'AAAA' };

  it('sends the photo with the prompt instead of text', async () => {
    mockModel(() => reply(flashcards(11)));
    const { items } = await generateStudyItems('', 'flashcard', { attachment: photo });
    expect(items).toHaveLength(10);
    const parts = (sent[0].body.contents as { parts: Record<string, unknown>[] }[])[0].parts;
    expect(parts[1]).toEqual({ inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } });
    expect(sent[0].prompt).toContain('from the attached photo');
    expect(sent[0].prompt).toContain('If the photo has no readable study material, return an empty array []');
    expect(sent[0].prompt).not.toContain('TEXT:');
  });

  it('says so right away when the AI finds nothing to study in the photo', async () => {
    mockModel(() => reply([]));
    await expect(generateStudyItems('', 'flashcard', { attachment: photo })).rejects.toMatchObject({
      unreadable: true,
      retryable: false,
      userMessage: "We couldn't find any notes to study in this file. Try a clearer, brighter photo, or paste the text.",
    });
    expect(sent).toHaveLength(1);
  });
});

describe('scanned PDFs (#73)', () => {
  const scan = { mimeType: 'application/pdf', data: 'JVBERi0=' };

  it('tells the AI the attachment is scanned pages', async () => {
    mockModel(() => reply(flashcards(6)));
    await generateStudyItems('', 'flashcard', { count: 5, attachment: scan });
    expect(sent[0].prompt).toContain('from the attached document (scanned pages)');
    expect(sent[0].prompt).toContain('If the document has no readable study material');
  });

  it('suggests a clearer scan when it finds nothing to study', async () => {
    mockModel(() => reply([]));
    await expect(generateStudyItems('', 'flashcard', { attachment: scan })).rejects.toMatchObject({
      unreadable: true,
      userMessage: "We couldn't find any notes to study in this file. Try a clearer scan, or paste the text.",
    });
  });
});

describe('short answers', () => {
  const mc = (i: number, options: string[], answer = options[0]) => ({ question: `Clue ${i}`, options, answer });
  const words = (s: string) => s.trim().split(/\s+/).length;

  it('allows a little slack over the 1 to 4 words the prompt asks for', () => {
    expect(ANSWER_LIMITS).toEqual({ chars: 60, words: 6 });
  });

  it('drops flashcards with an overly long answer and keeps short ones', async () => {
    mockModel(() =>
      reply([
        { question: 'Clue 1', answer: 'Mitochondria' },
        { question: 'Clue 2', answer: 'Treaty of Paris' },
        { question: 'Clue 3', answer: 'one two three four five six' }, // 6 words: still fine
        { question: 'Clue 4', answer: 'one two three four five six seven' }, // 7 words
        { question: 'Clue 5', answer: 'The process by which plants convert light into chemical energy' },
        { question: 'Clue 6', answer: 'Supercalifragilisticexpialidocious Pneumonoultramicroscopicsilicovolcanoconiosis' }, // 80 chars
      ])
    );
    const { items } = await generateStudyItems('Some notes.', 'flashcard', { count: 5 });
    expect(items.map((i) => i.answer)).toEqual(['Mitochondria', 'Treaty of Paris', 'one two three four five six']);
  });

  it('drops a multiple-choice card when any choice is a long sentence', async () => {
    const colours = ['Red', 'Blue', 'Green', 'Yellow'];
    mockModel(() =>
      reply([
        mc(1, colours),
        mc(2, colours),
        mc(3, colours),
        // a wrong choice is a sentence
        mc(4, ['Red', 'Blue', 'Green', 'The colour that results from mixing blue and yellow pigments together']),
        // the correct answer itself is a sentence
        mc(5, ['The colour that results from mixing blue and yellow pigments together', 'Red', 'Blue', 'Green']),
      ])
    );
    const { items } = await generateStudyItems('Some notes.', 'multiple_choice', { count: 5 });
    expect(items.map((i) => i.question)).toEqual(['Clue 1', 'Clue 2', 'Clue 3']);
    for (const item of items) {
      expect(item.options).toHaveLength(4);
      for (const text of [item.answer, ...(item.options ?? [])]) expect(words(text)).toBeLessThanOrEqual(ANSWER_LIMITS.words);
    }
  });

  it('asks for short choices in the multiple-choice prompt', async () => {
    mockModel(() => reply([mc(1, ['A', 'B', 'C', 'D']), mc(2, ['A', 'B', 'C', 'D']), mc(3, ['A', 'B', 'C', 'D'])]));
    await generateStudyItems('Some notes.', 'multiple_choice', { count: 5 });
    expect(sent[0].prompt).toContain('Every choice is 1 to 4 words');
  });
});

describe('cards that only look broken', () => {
  it('keeps binary numbers and IP addresses, as in a subnetting guide', async () => {
    const cards = [
      { question: 'What is the /26 subnet mask in binary?', answer: '11111111.11111111.11111111.11000000' },
      { question: 'Convert 11111111.11111111.11111111.11100000 to dotted decimal.', answer: '255.255.255.224' },
      { question: 'What is 255 as an 8-bit binary number?', answer: '11111111' },
      { question: 'What is 170 in binary?', answer: '10101010' },
      { question: 'Which address means every host on every network?', answer: '255.255.255.255' },
      { question: 'What is the network address of 192.168.10.70/26?', answer: '192.168.10.64' },
    ];
    mockModel(() => reply(cards));
    const { items } = await generateStudyItems('Subnetting notes.', 'flashcard', { count: 6 });
    expect(items.map((i) => i.answer)).toEqual(cards.map((c) => c.answer));
  });

  it('keeps binary numbers as multiple-choice choices', async () => {
    const options = ['11000000', '11100000', '11111111', '10101010'];
    mockModel(() => reply(Array.from({ length: 5 }, (_, i) => ({ question: `Which byte is mask ${i}?`, options, answer: options[i % 4] }))));
    const { items } = await generateStudyItems('Subnetting notes.', 'multiple_choice', { count: 5 });
    expect(items).toHaveLength(5);
  });

  it('keeps hyphenated terms like state-of-the-art', async () => {
    mockModel(() => reply([
      { question: 'Which phrase means the newest and most advanced?', answer: 'state-of-the-art' },
      { question: 'What is a direct link between two nodes called?', answer: 'point-to-point link' },
      { question: 'Clue 3', answer: 'Term 3' },
    ]));
    const { items } = await generateStudyItems('Notes.', 'flashcard', { count: 3 });
    expect(items.map((i) => i.answer)).toEqual(['state-of-the-art', 'point-to-point link', 'Term 3']);
  });

  it('still drops garbled output', async () => {
    mockModel(() => reply([
      { question: 'Clue 1', answer: 'hahahahaha' },
      { question: 'Clue 2', answer: 'the the the the the' },
      { question: 'Clue 3', answer: 'status-code-404-not-found' },
      { question: 'Clue 4', answer: 'Taxonomy-set-3-A-R-C' },
      { question: 'Clue 5', answer: '<b>Term</b>' },
      { question: 'Clue 6', answer: '--------' },
      { question: 'What is mask 1a1a1a1a?', answer: 'Term 7' },
      ...flashcards(3),
    ]));
    const { items } = await generateStudyItems('Notes.', 'flashcard', { count: 5 });
    expect(items.map((i) => i.answer)).toEqual(['Term 1', 'Term 2', 'Term 3']);
  });
});

describe('difficulty and focus (#79)', () => {
  it('asks for easy or hard questions, and nothing extra for medium', async () => {
    mockModel(() => reply(flashcards(11)));
    await generateStudyItems('Notes.', 'flashcard', { difficulty: 'hard' });
    await generateStudyItems('Notes.', 'flashcard', { difficulty: 'easy' });
    await generateStudyItems('Notes.', 'flashcard', { difficulty: 'medium' });
    expect(sent[0].prompt).toContain('Difficulty: hard. Ask about specific details');
    expect(sent[1].prompt).toContain('Difficulty: easy. Ask about the most important terms');
    expect(sent[2].prompt).not.toContain('Difficulty:');
  });

  it('focuses on a typed topic, without letting it break out of its quotes', async () => {
    mockModel(() => reply(flashcards(11)));
    await generateStudyItems('Article text.', 'flashcard', { focus: 'the "Calvin\ncycle"' });
    expect(sent[0].prompt).toContain('Focus on what the text says about “the Calvin cycle”.');
  });
});

describe('where a card came from', () => {
  const notes =
    'Cells are the basic unit of life.\nThe mitochondria is the organelle that produces most of the cell energy as ATP.\nRibosomes assemble proteins by translating messenger RNA.';
  const quoted = (i: number, source: unknown) => ({ question: `Quote clue ${i}`, answer: `Quote term ${i}`, source });
  // 11 cards, the first few with the given quotes and the rest without any.
  const cardsWith = (first: unknown[]) => [...first, ...flashcards(11).slice(first.length)];

  it('asks for the sentence on a text source, in the prompt and in the schema', async () => {
    mockModel(() => reply(flashcards(11)));
    await generateStudyItems(notes, 'flashcard');
    expect(sent[0].prompt).toContain('"source" field');
    expect(sent[0].body.generationConfig).toMatchObject({
      responseSchema: { type: 'ARRAY', items: { required: ['question', 'answer', 'source'] } },
    });
  });

  it('keeps a quote that is in the text, with the line it is on', async () => {
    const { text, units } = lineUnits(notes);
    mockModel(() => reply(cardsWith([quoted(1, 'Ribosomes assemble proteins by translating messenger RNA.')])));
    const { items } = await generateStudyItems(text, 'flashcard', { units });
    expect(items[0]).toMatchObject({
      question: 'Quote clue 1',
      source: 'Ribosomes assemble proteins by translating messenger RNA.',
      sourceLocation: 'Line 3',
    });
  });

  it('says which page a PDF quote is on', async () => {
    const { text, units } = pageUnits(['An introduction to the cell.', 'Ribosomes assemble proteins by translating messenger RNA.']);
    mockModel(() => reply(cardsWith([quoted(1, 'Ribosomes assemble proteins by translating messenger RNA.')])));
    const { items } = await generateStudyItems(text, 'flashcard', { units });
    expect(items[0].sourceLocation).toBe('Page 2');
  });

  it('keeps the quote without a place when the text has no pages or lines', async () => {
    mockModel(() => reply(cardsWith([quoted(1, 'The mitochondria is the organelle that produces most of the cell energy as ATP.')])));
    const { items } = await generateStudyItems(notes, 'flashcard');
    expect(items[0].source).toBe('The mitochondria is the organelle that produces most of the cell energy as ATP.');
    expect(items[0].sourceLocation).toBeUndefined();
  });

  it('drops a quote that is not in the text, but keeps the card', async () => {
    const { text, units } = lineUnits(notes);
    mockModel(() => reply(cardsWith([quoted(1, 'The nucleus is where the genetic material of the cell is stored.')])));
    const { items } = await generateStudyItems(text, 'flashcard', { units });
    expect(items[0]).toMatchObject({ question: 'Quote clue 1', answer: 'Quote term 1' });
    expect(items[0].source).toBeUndefined();
    expect(items[0].sourceLocation).toBeUndefined();
  });

  it('keeps the longest real part of a table row the PDF text keeps apart', async () => {
    const { text, units } = pageUnits([
      'down away from bad difficult painful de dys dehydrate to remove water dysphagia difficulty swallowing',
    ]);
    mockModel(() => reply(cardsWith([quoted(1, 'Down, away from de- Dehydrate (to remove water)')])));
    const { items } = await generateStudyItems(text, 'flashcard', { units });
    expect(items[0].source).toBe('Dehydrate (to remove water)');
    expect(items[0].sourceLocation).toBe('Page 1');
  });

  it('works for multiple choice too', async () => {
    const { text, units } = lineUnits(notes);
    const choice = (source: string) => ({
      question: 'Which organelle makes most of the cell energy?',
      options: ['Mitochondria', 'Ribosome', 'Nucleus', 'Golgi'],
      answer: 'Mitochondria',
      source,
    });
    mockModel(() => reply(Array.from({ length: 12 }, (_, i) => ({ ...choice('The mitochondria is the organelle that produces most of the cell energy as ATP.'), question: `Which organelle makes energy, version ${i}?` }))));
    const { items } = await generateStudyItems(text, 'multiple_choice', { units });
    expect(items[0]).toMatchObject({ sourceLocation: 'Line 2' });
  });

  it('works for true or false, where the quote is the true fact', async () => {
    const { text, units } = lineUnits(notes);
    const statement = (i: number, answer: string, source: string) => ({ question: `Statement ${i} about cells.`, answer, explanation: answer === 'False' ? 'The corrected fact.' : '', source });
    mockModel(() =>
      reply([
        statement(1, 'False', 'The mitochondria is the organelle that produces most of the cell energy as ATP.'),
        statement(2, 'True', 'Ribosomes assemble proteins by translating messenger RNA.'),
        ...Array.from({ length: 9 }, (_, i) => statement(i + 3, 'True', 'A sentence the notes never say anywhere.')),
      ])
    );
    const { items } = await generateStudyItems(text, 'true_false', { units });
    const byQuestion = Object.fromEntries(items.map((i) => [i.question, i]));
    expect(byQuestion['Statement 1 about cells.']).toMatchObject({ answer: 'False', sourceLocation: 'Line 2' });
    expect(byQuestion['Statement 2 about cells.']).toMatchObject({ answer: 'True', sourceLocation: 'Line 3' });
    expect(byQuestion['Statement 3 about cells.'].source).toBeUndefined();
  });

  it('works for each part of a mixed quiz', async () => {
    const { text, units } = lineUnits(notes);
    const atp = 'The mitochondria is the organelle that produces most of the cell energy as ATP.';
    const rna = 'Ribosomes assemble proteins by translating messenger RNA.';
    mockModel(() =>
      reply([
        ...[1, 2, 3, 4, 5].map((i) => ({ type: 'multiple_choice', question: `Clue for choice ${i}`, options: [`Right ${i}`, 'Wrong A', 'Wrong B', 'Wrong C'], answer: `Right ${i}`, source: atp })),
        ...[1, 2, 3, 4].map((i) => ({ type: 'true_false', question: `Statement ${i} about cells.`, answer: 'True', explanation: '', source: rna })),
        ...[1, 2, 3, 4].map((i) => ({ type: 'identification', question: `Clue for term ${i}`, answer: `Term ${i}`, source: atp })),
      ])
    );
    const { items } = await generateStudyItems(text, 'mixed', { units });
    expect(items).toHaveLength(10);
    for (const item of items) {
      expect(item.sourceLocation).toBe(item.question.startsWith('Statement') ? 'Line 3' : 'Line 2');
    }
  });

  it('does not ask for a quote from a photo, and never returns one', async () => {
    mockModel(() => reply(flashcards(11).map((c) => ({ ...c, source: 'A sentence the AI says it can see in the photo.' }))));
    const { items } = await generateStudyItems('', 'flashcard', { attachment: { mimeType: 'image/png', data: 'AAAA' } });
    expect(sent[0].prompt).not.toContain('"source" field');
    expect(JSON.stringify(sent[0].body)).not.toContain('"source"');
    expect(items.every((i) => i.source === undefined && i.sourceLocation === undefined)).toBe(true);
  });

  it('tells Gemma about the field in the prompt', async () => {
    mockModel((req) => (req.model === 'gemma-4-26b-a4b-it' ? reply(flashcards(11)) : new Response('quota', { status: 429 })));
    await generateStudyItems(notes, 'flashcard');
    expect(sent.at(-1)!.model).toBe('gemma-4-26b-a4b-it');
    expect(sent.at(-1)!.prompt).toContain('Each object also has a string field "source".');
  });

  it('logs how many quotes were kept, never the text itself', async () => {
    const { text, units } = lineUnits(notes);
    mockModel(() =>
      reply(
        cardsWith([
          quoted(1, 'Ribosomes assemble proteins by translating messenger RNA.'),
          quoted(2, 'Something the notes never say anywhere at all.'),
        ])
      )
    );
    await generateStudyItems(text, 'flashcard', { units });
    const logged = vi.mocked(console.log).mock.calls.flat().join(' ');
    expect(logged).toContain('quotes: 1 whole / 0 in pieces / 1 dropped');
    expect(logged).not.toContain('Ribosomes');
    expect(logged).not.toContain('Something the notes');

  });
});

describe('whole document coverage (#38)', () => {
  it('instructs the model to spread questions across the entire text', async () => {
    mockModel(() => reply(flashcards(11)));
    await generateStudyItems('Notes about biology.', 'flashcard');
    expect(sent[0].prompt).toContain('Spread questions across the entire text, covering the beginning, middle, and end.');
  });

  it('leaves that out for a typed topic, whose guide stays on the topic (#79)', async () => {
    mockModel(() => reply(flashcards(11)));
    await generateStudyItems('A Wikipedia article.', 'flashcard', { focus: 'photosynthesis' });
    expect(sent[0].prompt).toContain('Focus on what the text says about “photosynthesis”.');
    expect(sent[0].prompt).not.toContain('Spread questions');
  });

  it('samples a 40+ page PDF and preserves quotes from the beginning and end (#38)', async () => {
    const pages = Array.from({ length: 45 }, (_, i) =>
      i === 0
        ? 'Photosynthesis occurs within plant chloroplasts.'.padEnd(1000, '.')
        : i === 44
        ? 'Ribosomes synthesize cellular proteins from amino acids.'.padEnd(1000, '.')
        : `Page ${i + 1} content. `.padEnd(1000, '.')
    );
    const { text, units } = pageUnits(pages);

    mockModel(() =>
      reply([
        { question: 'What synthesizes proteins?', answer: 'Ribosomes', source: 'Ribosomes synthesize cellular proteins from amino acids.' },
        { question: 'Where does photosynthesis happen?', answer: 'Chloroplasts', source: 'Photosynthesis occurs within plant chloroplasts.' },
        ...flashcards(9),
      ])
    );

    const { items } = await generateStudyItems(text, 'flashcard', { units });
    expect(items[0]).toMatchObject({
      answer: 'Ribosomes',
      sourceLocation: 'Page 45',
    });
    expect(items[1]).toMatchObject({
      answer: 'Chloroplasts',
      sourceLocation: 'Page 1',
    });
  });

  it('checks quotes in a long text file against the same parts the AI read', async () => {
    // About 60,000 characters in 200 paragraphs; the last one is on line 399.
    const last = 'Ribosomes translate messenger RNA into chains of amino acids.';
    const raw = Array.from({ length: 200 }, (_, i) =>
      i === 199 ? last : `Paragraph ${i + 1}. ${'Cells divide and grow. '.repeat(13)}`
    ).join('\n\n');
    const { text, units } = lineUnits(raw);
    mockModel(() => reply([{ question: 'What translates mRNA?', answer: 'Ribosomes', source: last }, ...flashcards(10)]));

    const { items } = await generateStudyItems(text, 'flashcard', { units });
    expect(sent[0].prompt).toContain(text);
    expect(items[0]).toMatchObject({ answer: 'Ribosomes', source: last, sourceLocation: 'Line 399' });
  });
});

describe('first cards while the AI is still writing', () => {
  // A streamed answer: the JSON text cut into chunks, each sent as one event.
  function streamReply(items: unknown[], chunks = 4) {
    const text = JSON.stringify(items);
    const size = Math.ceil(text.length / chunks);
    const events = Array.from({ length: chunks }, (_, i) => text.slice(i * size, (i + 1) * size))
      .filter(Boolean)
      .map((part) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: part }] } }] })}\n\n`);
    return new Response(events.join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }

  it('finds each finished object in a half-written array', () => {
    const found: unknown[] = [];
    const scanner = createItemScanner((item) => found.push(item));
    scanner.push('```json\n[{"question": "A {brace} \\" in text", "answer": "One"}, {"que');
    expect(found).toEqual([{ question: 'A {brace} " in text', answer: 'One' }]);
    scanner.push('stion": "Two?", "options": ["a", "b"], "answer": "Two"}');
    expect(found).toHaveLength(2);
    scanner.push(']');
    expect(found).toHaveLength(2);
  });

  it('sends the cards written so far, growing, and ends with the same cards', async () => {
    mockModel(() => streamReply(flashcards(11), 5));
    const seen: number[] = [];
    const first: unknown[][] = [];
    const { items } = await generateStudyItems('Some notes about cells.', 'flashcard', {
      count: 10,
      onCards: (cards) => {
        seen.push(cards.length);
        first.push(cards);
      },
    });
    expect(sent[0].model).toBe('gemini-3.5-flash');
    expect(seen.length).toBeGreaterThan(1);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(10);
    expect(items).toHaveLength(10);
    // What was shown first is what the finished deck starts with.
    expect(items.slice(0, first[0].length)).toEqual(first[0]);
  });

  it('asks for a stream only when the cards are wanted early', async () => {
    mockModel(() => reply(flashcards(11)));
    const urls: string[] = [];
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      urls.push(url);
      return real(url, init);
    });
    await generateStudyItems('Some notes about cells.', 'flashcard', { count: 10 });
    expect(urls[0]).toContain(':generateContent');
    expect(urls[0]).not.toContain('stream');
  });

  it('does not send true or false cards early: they are shuffled at the end', async () => {
    mockModel(() =>
      reply(Array.from({ length: 11 }, (_, i) => ({ question: `Statement number ${i + 1}`, answer: 'True', explanation: '' })))
    );
    const onCards = vi.fn();
    await generateStudyItems('Some notes about cells.', 'true_false', { count: 10, onCards });
    expect(onCards).not.toHaveBeenCalled();
  });
});
