// Reads a PDF's text in the browser (#44), so only the text is sent to the server,
// not a file that may be tens of MB. Uses the same PDF.js (through unpdf) as the
// server, and builds each page's text the same way unpdf does there (each text
// piece, with a line break where PDF.js says a line ends), so a PDF reads the same
// either way.

import { MAX_PDF_PAGES } from '@/lib/pdf-pages';

export type PdfReadFailure = 'reader-unavailable' | 'password' | 'too-many-pages' | 'unreadable';

export class PdfReadError extends Error {
  constructor(
    readonly reason: PdfReadFailure,
    message: string,
    readonly pageCount?: number
  ) {
    super(message);
  }
}

// Yield between batches so the browser can repaint. Message tasks avoid the delay
// browsers add to timers in hidden tabs (#132).
const REPAINT_EVERY = 4;
const yieldToBrowser = () => new Promise<void>((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    port2.close();
    resolve();
  };
  port2.postMessage(null);
});

export async function readPdfPages(
  file: Blob, onProgress?: (done: number, total: number) => void, signal?: AbortSignal,
): Promise<string[]> {
  signal?.throwIfAborted();
  const { getDocumentProxy } = await import('unpdf').catch(() => {
    throw new PdfReadError('reader-unavailable', 'The PDF reader could not be loaded.');
  });
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal?.throwIfAborted();
    pdf = await getDocumentProxy(bytes);
  } catch (err) {
    signal?.throwIfAborted();
    const password = err instanceof Error && err.name === 'PasswordException';
    throw new PdfReadError(password ? 'password' : 'unreadable', password ? 'The PDF needs a password.' : 'The PDF could not be opened.');
  }

  let closing: Promise<void> | undefined;
  const destroy = () => (closing ??= pdf.loadingTask.destroy().catch(() => {}));
  const abort = () => { void destroy(); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    signal?.throwIfAborted();
    const total = pdf.numPages;
    if (total > MAX_PDF_PAGES) throw new PdfReadError('too-many-pages', 'The PDF has too many pages.', total);
    const pages: string[] = [];
    onProgress?.(0, total);
    for (let n = 1; n <= total; n++) {
      signal?.throwIfAborted();
      const page = await pdf.getPage(n);
      try {
        signal?.throwIfAborted();
        const content = await page.getTextContent();
        signal?.throwIfAborted();
        pages.push(
          content.items
            .flatMap((item) => ('str' in item && item.str != null ? [item.str + (item.hasEOL ? '\n' : '')] : []))
            .join('')
        );
      } finally {
        page.cleanup();
      }
      onProgress?.(n, total);
      if (n < total && n % REPAINT_EVERY === 0) await yieldToBrowser();
    }
    return pages;
  } catch (err) {
    signal?.throwIfAborted();
    if (err instanceof PdfReadError) throw err;
    throw new PdfReadError('unreadable', 'The PDF could not be read.');
  } finally {
    // Free the PDF's memory, as unpdf does for the documents it opens itself.
    signal?.removeEventListener('abort', abort);
    await destroy();
  }
}
