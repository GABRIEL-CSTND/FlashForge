import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, fakeUuid } from '@/test-utils/fake-supabase';

// after() needs a Next.js request scope; collect the callbacks to run them by hand.
const pending = vi.hoisted(() => ({ callbacks: [] as (() => unknown)[] }));
vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return { ...actual, after: (fn: () => unknown) => pending.callbacks.push(fn) };
});
const gemini = vi.hoisted(() => ({ run: null as null | ((onRequest: (m: string) => void) => Promise<unknown>) }));
vi.mock('@/lib/gemini', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/gemini')>();
  return {
    ...actual,
    generateStudyItems: vi.fn(async (_text: string, _type: string, opts: {
      beforeRequest: (model: string) => Promise<void>;
      onRequest: (model: string) => void;
    }) => {
      let dispatched = Promise.resolve();
      try {
        return await gemini.run!(model => {
          dispatched = dispatched.then(async () => {
            await opts.beforeRequest(model);
            opts.onRequest(model);
          });
        });
      } finally {
        await dispatched;
      }
    }),
  };
});
const pdf = vi.hoisted(() => ({ text: '' }));
// The article a topic "finds" (#79); its real lookup is checked in lib/topic.test.ts.
const wiki = vi.hoisted(() => ({ find: null as null | ((topic: string) => Promise<unknown>) }));
vi.mock('@/lib/topic', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/topic')>();
  return { ...actual, findTopic: vi.fn((topic: string) => wiki.find!(topic)) };
});
// The page a link "fetches" (#74); its real checks are in lib/web-page.test.ts.
const web = vi.hoisted(() => ({ fetch: null as null | ((url: string) => Promise<unknown>) }));
vi.mock('@/lib/web-page', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/web-page')>();
  return { ...actual, fetchWebPage: vi.fn((url: string) => web.fetch!(url)) };
});
vi.mock('unpdf', () => ({
  getDocumentProxy: async () => ({ loadingTask: { destroy: async () => {} } }),
  // Like the real one: a list of pages when pages are kept apart, one string when merged.
  extractText: async (_pdf: unknown, options?: { mergePages?: boolean }) => ({
    text: options?.mergePages === false ? [pdf.text] : pdf.text,
    totalPages: 1,
  }),
}));
const fake = vi.hoisted(() => ({ current: null as null | ReturnType<typeof import('@/test-utils/fake-supabase').createFakeSupabase> }));
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (t: string) => fake.current!.client.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.current!.client.rpc(n, a),
    auth: { getUser: (token: string) => fake.current!.client.auth.getUser(token) },
  },
}));

import { NextRequest } from 'next/server';
import { POST } from '@/app/api/generate/route';
import { GeminiError, generateStudyItems } from '@/lib/gemini';

const STUDENT = { id: fakeUuid(), email: 'sam@example.com' };
const ITEMS = [{ question: 'Fluid inside the chloroplast', answer: 'Stroma' }];
const RESETS_AT = '2026-10-24T07:00:00+00:00';

// What start_generation() was asked, and how it answers. Its real counting is
// checked in supabase/tests/generation-limits-check.sql.
// `reason` is why it refuses (#41); an older version of the function sent none.
let limit: { refuse: boolean; fail: boolean; calls: Record<string, unknown>[]; reason?: string };

beforeEach(() => {
  pending.callbacks = [];
  limit = { refuse: false, fail: false, calls: [] };
  fake.current = createFakeSupabase({
    tables: {
      profiles: { unique: [['id']] },
      generation_logs: { unique: [['id']] },
      guide_history: { unique: [['id']], defaults: { id: () => fakeUuid() } },
      guide_source_files: { unique: [['history_id']] },
    },
    users: { sam: STUDENT },
    rpc: {
      reserve_legacy_provider_attempt: (args, db) => {
        const log = db.rows.generation_logs.find(row => row.id === args.p_log_id)!;
        const requests = log.requests as Record<string, number>;
        const model = String(args.p_model);
        requests[model] = (requests[model] ?? 0) + 1;
        return { status: 'claimed', resets_at: new Date(Date.now() + 86_400_000).toISOString() };
      },
      start_generation: (args, db) => {
        limit.calls.push(args);
        if (limit.fail) throw { code: 'XX000', message: 'database down' };
        const row = { user_id: args.p_user_id, role: args.p_role, ip_hash: args.p_ip_hash, study_type: args.p_study_type, duration_ms: 0 };
        if (limit.refuse) {
          db.rows.generation_logs.push({ ...row, id: db.rows.generation_logs.length + 1, success: false, error_kind: 'limit' });
          return { allowed: false, limit: 5, resets_at: RESETS_AT, ...(limit.reason ? { reason: limit.reason } : {}) };
        }
        const id = db.rows.generation_logs.length + 1;
        db.rows.generation_logs.push({ ...row, id, success: null, error_kind: null, model: null, requests: {} });
        return { allowed: true, id, limit: 5 };
      },
    },
  });
  fake.current.db.rows.profiles = [{ id: STUDENT.id, role: 'student' }];
  gemini.run = async (onRequest) => {
    onRequest('gemini-3.5-flash');
    onRequest('gemini-3.5-flash-lite');
    return { items: ITEMS, model: 'gemini-3.5-flash-lite' };
  };
  vi.mocked(generateStudyItems).mockClear();
});

function generate(text: string | null, headers: Record<string, string> = {}, fields: Record<string, string | File> = {}) {
  const form = new FormData();
  if (text !== null) form.append('file', new File([text], 'notes.txt', { type: 'text/plain' }));
  form.append('studyType', 'multiple_choice');
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string') form.set(k, v);
    else form.set(k, v);
  }
  return POST(new NextRequest('http://localhost/api/generate', { method: 'POST', body: form, headers }));
}
const asSam = { authorization: 'Bearer sam' };
const LONG_TEXT = 'Photosynthesis happens in the chloroplast; the stroma holds the Calvin cycle.';
const logged = () => fake.current!.db.rows.generation_logs;
const runAfter = () => Promise.all(pending.callbacks.map((fn) => fn()));

describe('/api/generate usage log (#62) and daily limits (#63)', () => {
  it('reserves a running row first, and fills it in after the response', async () => {
    const res = await generate(LONG_TEXT, asSam);
    expect(res.status).toBe(200);
    expect(limit.calls).toEqual([{ p_user_id: STUDENT.id, p_role: 'student', p_ip_hash: null, p_study_type: 'multiple_choice' }]);
    // While the response is being made, the row is only reserved (still running).
    expect(logged()).toEqual([expect.objectContaining({ id: 1, success: null })]);
    await runAfter();
    expect(logged()).toEqual([
      expect.objectContaining({
        id: 1,
        user_id: STUDENT.id,
        role: 'student',
        model: 'gemini-3.5-flash-lite',
        study_type: 'multiple_choice',
        success: true,
        error_kind: null,
        requests: { 'gemini-3.5-flash': 1, 'gemini-3.5-flash-lite': 1 },
      }),
    ]);
    expect(logged()[0].duration_ms).toEqual(expect.any(Number));
  });

  it("refuses once the daily limit is reached, without calling the AI", async () => {
    limit.refuse = true;
    const res = await generate(LONG_TEXT, asSam);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "You've reached today's limit of 5 study guides.", limit: 5, resetsAt: RESETS_AT });
    expect(generateStudyItems).not.toHaveBeenCalled();
    await runAfter();
    // Only the refusal start_generation() logged; nothing is added after.
    expect(logged().map((r) => r.error_kind)).toEqual(['limit']);
  });

  it('says so when too many failed guides asked the AI today (#41), without calling the AI', async () => {
    limit.refuse = true;
    limit.reason = 'failures';
    const res = await generate(LONG_TEXT, asSam);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: "Too many of your study guides couldn't be made today, so new ones are paused to save the AI's daily quota.",
      limit: 5,
      resetsAt: RESETS_AT,
    });
    expect(generateStudyItems).not.toHaveBeenCalled();
  });

  it('counts signed-out visitors by a hash of their IP, never the IP itself', async () => {
    await generate(LONG_TEXT, { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' });
    await generate(LONG_TEXT, { 'x-forwarded-for': '203.0.113.7' });
    await generate(LONG_TEXT, { 'x-forwarded-for': '198.51.100.2' });
    const [first, again, other] = limit.calls.map((c) => c.p_ip_hash as string);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(again).toBe(first);
    expect(other).not.toBe(first);
    expect(JSON.stringify(limit.calls)).not.toContain('203.0.113.7');
    expect(limit.calls.every((c) => c.p_user_id === null && c.p_role === null)).toBe(true);
  });

  it.each([
    ['all models busy', new GeminiError('429', { retryable: true, status: 429 }), 503, 'ai_busy'],
    ['a bad request to the AI', new GeminiError('400', { retryable: false, status: 400 }), 502, 'ai_failed'],
    ['an unexpected error', new Error('boom'), 500, 'server_error'],
  ])('fills in a failure when %s', async (_label, error, status, kind) => {
    gemini.run = async (onRequest) => {
      onRequest('gemini-3.5-flash');
      throw error;
    };
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await generate(LONG_TEXT)).status).toBe(status);
    await runAfter();
    errorLog.mockRestore();
    expect(logged()).toEqual([
      expect.objectContaining({ user_id: null, model: null, success: false, error_kind: kind, requests: { 'gemini-3.5-flash': 1 } }),
    ]);
  });

  it('fills in files that are missing or unreadable, with no AI requests', async () => {
    expect((await generate('too short')).status).toBe(422);
    expect((await generate(null)).status).toBe(400);
    await runAfter();
    expect(logged().map((r) => [r.error_kind, r.requests, r.success])).toEqual([
      ['unreadable', {}, false],
      ['no_file', {}, false],
    ]);
  });

  it('pauses generation when a slot cannot be reserved, and still logs it', async () => {
    limit.fail = true;
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await generate(LONG_TEXT, asSam);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "We couldn't check today's generation limit. Please try again in a moment." });
    expect(generateStudyItems).not.toHaveBeenCalled();
    await runAfter();
    expect(errorLog).toHaveBeenCalledWith('[generate] daily limit check failed:', expect.anything());
    errorLog.mockRestore();
    expect(logged()).toEqual([
      expect.objectContaining({ user_id: STUDENT.id, role: 'student', success: false, error_kind: 'server_error', requests: {}, ip_hash: null }),
    ]);
  });

  it('never lets a logging failure affect anything', async () => {
    fake.current!.db.failNext('generation_logs', 'update');
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await generate(LONG_TEXT, asSam)).status).toBe(200);
    await expect(runAfter()).resolves.toBeDefined();
    expect(errorLog).toHaveBeenCalledWith('[generation-logs] could not log a generation:', expect.anything());
    errorLog.mockRestore();
  });
});

describe('/api/generate History', () => {
  const history = () => fake.current!.db.rows.guide_history;
  const files = () => fake.current!.db.rows.guide_source_files;

  it('keeps the uploaded file with its History entry', async () => {
    const res = await generate(LONG_TEXT, asSam);
    const { historyId } = await res.json();
    expect(res.status).toBe(200);
    expect(files()).toEqual([
      expect.objectContaining({
        history_id: historyId,
        user_id: STUDENT.id,
        name: 'notes.txt',
        kind: 'txt',
        content_base64: Buffer.from(LONG_TEXT).toString('base64'),
      }),
    ]);
  });

  it('keeps labeled extracted text when the browser sends PDF pages', async () => {
    const res = await generate(null, asSam, { pages: JSON.stringify([LONG_TEXT]), fileName: 'lecture.pdf' });
    const { historyId } = await res.json();
    expect(res.status).toBe(200);
    expect(files()).toEqual([
      expect.objectContaining({
        history_id: historyId,
        name: 'lecture.pdf',
        kind: 'pdf-text',
        content_base64: Buffer.from(`Page 1\n\n${LONG_TEXT}`).toString('base64'),
      }),
    ]);
  });

  it('keeps the original PDF when the browser sends it with the pages, and the AI reads the pages', async () => {
    const original = new File(['%PDF-1.7 the original'], 'lecture.pdf', { type: 'application/pdf' });
    const res = await generate(null, asSam, { pages: JSON.stringify([LONG_TEXT]), fileName: 'lecture.pdf', file: original });
    const { historyId } = await res.json();
    expect(res.status).toBe(200);
    expect(files()).toEqual([
      expect.objectContaining({
        history_id: historyId,
        name: 'lecture.pdf',
        kind: 'pdf',
        content_base64: Buffer.from('%PDF-1.7 the original').toString('base64'),
      }),
    ]);
  });

  it('keeps only the pages when what came with them is not a PDF', async () => {
    const other = new File(['not the lecture'], 'notes.txt', { type: 'text/plain' });
    await generate(null, asSam, { pages: JSON.stringify([LONG_TEXT]), fileName: 'lecture.pdf', file: other });
    expect(files()).toEqual([expect.objectContaining({ name: 'lecture.pdf', kind: 'pdf-text' })]);
  });

  it("keeps a signed-in user's guide in their History, and says which entry it is", async () => {
    const res = await generate(LONG_TEXT, asSam);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.historyId).toEqual(expect.any(String));
    expect(history()).toEqual([
      expect.objectContaining({
        id: body.historyId,
        user_id: STUDENT.id,
        title: 'notes',
        study_type: 'multiple_choice',
        source_filename: 'notes.txt',
        source_credit: null,
        items: ITEMS,
      }),
    ]);
  });

  it('keeps the credit of a Wikipedia article', async () => {
    wiki.find = async () => ({
      title: 'Photosynthesis',
      text: 'Photosynthesis turns light into chemical energy in the chloroplast.',
      url: 'https://en.wikipedia.org/wiki/Photosynthesis',
    });
    expect((await generate(null, asSam, { topic: 'photosynthesis', studyType: 'flashcard' })).status).toBe(200);
    expect(history()).toEqual([
      expect.objectContaining({
        title: 'Photosynthesis',
        study_type: 'flashcard',
        source_filename: 'https://en.wikipedia.org/wiki/Photosynthesis',
        source_credit: { name: 'Wikipedia: Photosynthesis', url: 'https://en.wikipedia.org/wiki/Photosynthesis' },
      }),
    ]);
  });

  it('keeps nothing for a signed-out visitor', async () => {
    const res = await generate(LONG_TEXT);
    expect((await res.json()).historyId).toBeNull();
    expect(history()).toEqual([]);
    expect(files()).toEqual([]);
  });

  it('keeps nothing when the guide fails', async () => {
    gemini.run = async (onRequest) => {
      onRequest('gemini-3.5-flash');
      throw new GeminiError('400', { retryable: false, status: 400 });
    };
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await generate(LONG_TEXT, asSam)).status).toBe(502);
    errorLog.mockRestore();
    expect(history()).toEqual([]);
  });

  it("still gives the user the guide when History can't keep it", async () => {
    fake.current!.db.failNext('guide_history', 'insert');
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await generate(LONG_TEXT, asSam);
    expect(errorLog).toHaveBeenCalledWith('[history] could not add a guide:', expect.anything());
    errorLog.mockRestore();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ items: ITEMS, historyId: null });
    expect(history()).toEqual([]);
  });
});

describe('/api/generate options', () => {
  const sentOptions = () => vi.mocked(generateStudyItems).mock.calls.map(([, type, opts]) => [type, opts?.count]);

  it('passes the chosen question count to the AI (#65)', async () => {
    expect((await generate(LONG_TEXT, asSam, { count: '20' })).status).toBe(200);
    expect(sentOptions()).toEqual([['multiple_choice', 20]]);
  });

  it.each(['31', '50'])('passes a count of %s to the AI, up to 50 (#104)', async (count) => {
    expect((await generate(LONG_TEXT, asSam, { count })).status).toBe(200);
    expect(sentOptions()).toEqual([['multiple_choice', Number(count)]]);
  });

  it.each(['', '3', '51', 'lots'])('uses 10 questions when the count is %j', async (count) => {
    expect((await generate(LONG_TEXT, asSam, { count })).status).toBe(200);
    expect(sentOptions()).toEqual([['multiple_choice', 10]]);
  });

  it('uses flashcards when the study type is unknown', async () => {
    expect((await generate(LONG_TEXT, asSam, { studyType: 'essay' })).status).toBe(200);
    expect(sentOptions()).toEqual([['flashcard', 10]]);
  });
});

describe('/api/generate with pasted notes (#70)', () => {
  const paste = (text: string) => {
    const form = new FormData();
    form.append('text', text);
    form.append('studyType', 'flashcard');
    return POST(new NextRequest('http://localhost/api/generate', { method: 'POST', body: form, headers: asSam }));
  };

  it('makes a guide from the text, titled by its first line', async () => {
    const res = await paste('Photosynthesis basics\nThe stroma holds the Calvin cycle; chlorophyll absorbs light.');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ title: 'Photosynthesis basics', sourceFilename: null, studyType: 'flashcard' });
    expect(vi.mocked(generateStudyItems).mock.calls[0][0]).toBe(
      'Photosynthesis basics\nThe stroma holds the Calvin cycle; chlorophyll absorbs light.'
    );
  });

  it('counts each line break as one character, as the upload page does', async () => {
    const text = 'Photosynthesis line.\n'.repeat(1_428); // 29,988 characters with \n, 31,416 with \r\n
    expect(text.length).toBe(29_988);
    expect((await paste(text)).status).toBe(200);
  });

  it.each([
    ['too short', 'Stroma', 'Paste at least a sentence or two of your notes.'],
    ['too long', 'x'.repeat(30_001), "That's 30,001 characters. Paste up to 30,000, or upload it as a file."],
  ])('refuses text that is %s, without calling the AI', async (_label, text, error) => {
    const res = await paste(text);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error });
    expect(generateStudyItems).not.toHaveBeenCalled();
    await runAfter();
    expect(logged().map((r) => r.error_kind)).toEqual(['unreadable']);
  });
});

describe('/api/generate with Word and PowerPoint files (#71)', () => {
  const upload = (file: File) => {
    const form = new FormData();
    form.append('file', file);
    form.append('studyType', 'flashcard');
    return POST(new NextRequest('http://localhost/api/generate', { method: 'POST', body: form, headers: asSam }));
  };
  const docx = async () => {
    const { strToU8, zipSync } = await import('fflate');
    const xml = '<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>The stroma holds the Calvin cycle and RuBisCO.</w:t></w:r></w:p></w:body></w:document>';
    return new File([zipSync({ 'word/document.xml': strToU8(xml) }) as BlobPart], 'Bio handout.docx');
  };

  it('reads the text of a Word file and titles the guide after it', async () => {
    const res = await upload(await docx());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ title: 'Bio handout', sourceFilename: 'Bio handout.docx' });
    expect(vi.mocked(generateStudyItems).mock.calls[0][0]).toBe('The stroma holds the Calvin cycle and RuBisCO.');
  });

  it.each([
    ['an old .ppt file', new File(['x'], 'lecture.ppt'), "Older PowerPoint (.ppt) files can't be read. Save it as .pptx or PDF first."],
    ['a broken .docx', new File(['not a zip at all'], 'broken.docx'), "We couldn't read this file. Please try a different file, or paste the text."],
  ])('refuses %s without calling the AI', async (_label, file, error) => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await upload(file);
    errorLog.mockRestore();
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error });
    expect(generateStudyItems).not.toHaveBeenCalled();
  });
});

describe('/api/generate with photos (#72)', () => {
  const upload = (file: File) => {
    const form = new FormData();
    form.append('file', file);
    form.append('studyType', 'flashcard');
    return POST(new NextRequest('http://localhost/api/generate', { method: 'POST', body: form, headers: asSam }));
  };
  const photo = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'Whiteboard.jpg', { type: 'image/jpeg' });

  it('sends the photo itself to the AI', async () => {
    const res = await upload(photo());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ title: 'Whiteboard', sourceFilename: 'Whiteboard.jpg' });
    const [text, , opts] = vi.mocked(generateStudyItems).mock.calls[0];
    expect(text).toBe('');
    expect(opts?.attachment).toEqual({ mimeType: 'image/jpeg', data: '/9j/4A==' });
  });

  it('answers 422 when the AI finds nothing to study in it', async () => {
    gemini.run = async (onRequest) => {
      onRequest('gemini-3.5-flash');
      throw new GeminiError('nothing to study in the attachment', {
        retryable: false,
        unreadable: true,
        userMessage: "We couldn't find any notes to study in this file. Try a clearer, brighter photo, or paste the text.",
      });
    };
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await upload(photo());
    errorLog.mockRestore();
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/Try a clearer, brighter photo/);
    await runAfter();
    expect(logged().map((r) => [r.error_kind, r.requests])).toEqual([['unreadable', { 'gemini-3.5-flash': 1 }]]);
  });
});

describe('/api/generate with scanned PDFs (#73)', () => {
  const upload = () => {
    const form = new FormData();
    form.append('file', new File(['%PDF-1.4 scanned pages'], 'Chapter 2.pdf', { type: 'application/pdf' }));
    form.append('studyType', 'flashcard');
    return POST(new NextRequest('http://localhost/api/generate', { method: 'POST', body: form, headers: asSam }));
  };

  it('sends a PDF with (almost) no text in it to the AI as it is', async () => {
    pdf.text = ' 1 \n 2 ';
    expect((await upload()).status).toBe(200);
    const [text, , opts] = vi.mocked(generateStudyItems).mock.calls[0];
    expect(text).toBe('');
    expect(opts?.attachment).toEqual({
      mimeType: 'application/pdf',
      data: Buffer.from('%PDF-1.4 scanned pages').toString('base64'),
    });
  });

  it('keeps reading the text of a PDF that has 100 characters or more', async () => {
    pdf.text = 'x'.repeat(100);
    expect((await upload()).status).toBe(200);
    const [text, , opts] = vi.mocked(generateStudyItems).mock.calls[0];
    expect(text).toBe('x'.repeat(100));
    expect(opts?.attachment).toBeUndefined();
  });
});

describe('/api/generate with a web link (#74)', () => {
  const sendLink = (url: string) => {
    const form = new FormData();
    form.append('url', url);
    form.append('studyType', 'flashcard');
    return POST(new NextRequest('http://localhost/api/generate', { method: 'POST', body: form, headers: asSam }));
  };

  it('makes a guide from the page text, titled after the page', async () => {
    web.fetch = async () => ({
      title: 'Photosynthesis - Biology Online',
      text: 'The stroma holds the Calvin cycle; chlorophyll absorbs light.',
      url: 'https://example.org/photosynthesis',
    });
    const res = await sendLink('https://example.org/photosynthesis');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      title: 'Photosynthesis - Biology Online',
      sourceFilename: 'https://example.org/photosynthesis',
    });
    expect(vi.mocked(generateStudyItems).mock.calls[0][0]).toBe('The stroma holds the Calvin cycle; chlorophyll absorbs light.');
  });

  it("passes on the fetcher's reason, without calling the AI", async () => {
    const { WebPageError } = await import('@/lib/web-page');
    web.fetch = async () => {
      throw new WebPageError('private address 10.0.0.5', "This link points to a private address, so it can't be used.");
    };
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await sendLink('http://intranet.example/');
    errorLog.mockRestore();
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "This link points to a private address, so it can't be used." });
    expect(generateStudyItems).not.toHaveBeenCalled();
  });

  it('checks the daily limit before fetching anything', async () => {
    limit.refuse = true;
    web.fetch = vi.fn();
    expect((await sendLink('https://example.org/')).status).toBe(429);
    expect(web.fetch).not.toHaveBeenCalled();
  });

  it('says so when a page has almost no text', async () => {
    web.fetch = async () => ({ title: '', text: 'Sign in', url: 'https://example.org/private' });
    const res = await sendLink('https://example.org/private');
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/Pages that need signing in can't be read/);
  });
});

describe('/api/generate with a topic and a difficulty (#79)', () => {
  const sendTopic = (topic: string, difficulty?: string) => {
    const form = new FormData();
    form.append('topic', topic);
    form.append('studyType', 'multiple_choice');
    if (difficulty !== undefined) form.append('difficulty', difficulty);
    return POST(new NextRequest('http://localhost/api/generate', { method: 'POST', body: form, headers: asSam }));
  };

  it('makes a guide from the Wikipedia article, focused on the topic, and credits it', async () => {
    wiki.find = async () => ({
      title: 'Photosynthesis',
      text: 'Photosynthesis turns light into chemical energy in the chloroplast.',
      url: 'https://en.wikipedia.org/wiki/Photosynthesis',
    });
    const res = await sendTopic(' photosynthesis ', 'hard');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      title: 'Photosynthesis',
      sourceFilename: 'https://en.wikipedia.org/wiki/Photosynthesis',
      source: { name: 'Wikipedia: Photosynthesis', url: 'https://en.wikipedia.org/wiki/Photosynthesis' },
    });
    const [text, , opts] = vi.mocked(generateStudyItems).mock.calls[0];
    expect(text).toBe('Photosynthesis turns light into chemical energy in the chloroplast.');
    expect(opts).toMatchObject({ difficulty: 'hard', focus: 'photosynthesis' });
  });

  it("passes on the lookup's reason, without calling the AI", async () => {
    const { TopicError } = await import('@/lib/topic');
    wiki.find = async () => {
      throw new TopicError('no results', 'We couldn’t find “zzz” on Wikipedia.');
    };
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await sendTopic('zzz');
    errorLog.mockRestore();
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'We couldn’t find “zzz” on Wikipedia.' });
    expect(generateStudyItems).not.toHaveBeenCalled();
  });

  it('checks the topic itself before looking anything up', async () => {
    wiki.find = vi.fn();
    const res = await sendTopic('x');
    expect(res.status).toBe(422);
    expect(wiki.find).not.toHaveBeenCalled();
  });

  it.each([[undefined], ['impossible']])('uses medium for a difficulty of %j', async (difficulty) => {
    expect((await generate(LONG_TEXT, asSam, difficulty === undefined ? {} : { difficulty })).status).toBe(200);
    expect(vi.mocked(generateStudyItems).mock.calls[0][2]).toMatchObject({ difficulty: 'medium', focus: undefined });
  });
});


describe('/api/generate tells the AI where each part of the text is (quotes)', () => {
  const unitsSent = () => vi.mocked(generateStudyItems).mock.calls[0][2]?.units;
  const post = (fields: Record<string, string | File>) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('studyType', 'flashcard');
    return POST(new NextRequest('http://localhost/api/generate', { method: 'POST', body: form, headers: asSam }));
  };

  it('gives a text file as lines, with Windows line endings made the same', async () => {
    const file = new File(['First line of the notes.\r\nThe stroma holds the Calvin cycle and RuBisCO.'], 'notes.txt', { type: 'text/plain' });
    expect((await post({ file })).status).toBe(200);
    expect(vi.mocked(generateStudyItems).mock.calls[0][0]).toBe('First line of the notes.\nThe stroma holds the Calvin cycle and RuBisCO.');
    expect(unitsSent()).toEqual({
      label: 'Line',
      texts: ['First line of the notes.', 'The stroma holds the Calvin cycle and RuBisCO.'],
      separator: '\n',
    });
  });

  it('gives pasted text as lines', async () => {
    expect((await post({ text: 'Photosynthesis basics\nThe stroma holds the Calvin cycle; chlorophyll absorbs light.' })).status).toBe(200);
    expect(unitsSent()).toMatchObject({ label: 'Line', texts: ['Photosynthesis basics', 'The stroma holds the Calvin cycle; chlorophyll absorbs light.'] });
  });

  it('gives a PDF as pages, read apart rather than merged', async () => {
    // Long enough not to be taken for a scan (see SCANNED_PDF_TEXT_CHARS).
    pdf.text = 'The stroma holds the Calvin cycle and RuBisCO, which fixes carbon dioxide into sugars. '.repeat(2).trim();
    const file = new File(['%PDF-1.4'], 'Chapter 2.pdf', { type: 'application/pdf' });
    expect((await post({ file })).status).toBe(200);
    expect(unitsSent()).toEqual({ label: 'Page', texts: [pdf.text], separator: '\n\n' });
  });

  it('gives none for a Word file, which has no pages or lines to point at', async () => {
    const { strToU8, zipSync } = await import('fflate');
    const xml = '<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>The stroma holds the Calvin cycle and RuBisCO.</w:t></w:r></w:p></w:body></w:document>';
    const file = new File([zipSync({ 'word/document.xml': strToU8(xml) }) as BlobPart], 'Bio handout.docx');
    expect((await post({ file })).status).toBe(200);
    expect(unitsSent()).toBeUndefined();
  });

  it('gives none for a web page', async () => {
    web.fetch = async () => ({ title: 'Photosynthesis', text: 'The stroma holds the Calvin cycle; chlorophyll absorbs light.', url: 'https://example.org/p' });
    expect((await post({ url: 'https://example.org/p' })).status).toBe(200);
    expect(unitsSent()).toBeUndefined();
  });

  it('gives none for a photo or a scanned PDF, which are read by the AI itself', async () => {
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'Whiteboard.jpg', { type: 'image/jpeg' });
    expect((await post({ file: photo })).status).toBe(200);
    expect(unitsSent()).toBeUndefined();

    vi.mocked(generateStudyItems).mockClear();
    pdf.text = ' 1 \n 2 ';
    const scanned = new File(['%PDF-1.4 scanned pages'], 'Chapter 2.pdf', { type: 'application/pdf' });
    expect((await post({ file: scanned })).status).toBe(200);
    expect(vi.mocked(generateStudyItems).mock.calls[0][2]?.attachment).toBeDefined();
    expect(unitsSent()).toBeUndefined();

  });
});
