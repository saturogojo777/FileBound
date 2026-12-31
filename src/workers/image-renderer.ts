/**
 * PDF.js-backed ImageOnlyRenderer shared by the compression workers:
 * the dispatcher (compress.worker.ts, sequential fast path) and the
 * chunk workers (compress-chunk.worker.ts, parallel pool). Kept in
 * its own module so both workers reuse exactly one implementation of
 * the memory discipline below.
 */
import type { ImageOnlyRenderer, RenderedPageImage } from '../lib/compress';

// PDF.js worker for the scanned-document fast path (same ?url pattern
// as the main thread's pdfjs-browser.ts; emitted once into dist).
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

/** Hard cap on rasterised pixels per page (~4000×4000): a poster page at
 * 300 dpi would otherwise allocate a 100 MB+ canvas and OOM the WebView. */
const MAX_RENDER_PIXELS = 16_000_000;

/** Minimal structural surface of the legacy PDF.js build we depend on. */
interface PdfJsPageLike {
  getViewport(options: { scale: number }): { width: number; height: number };
  render(params: Record<string, unknown>): { promise: Promise<void> };
  cleanup(): void;
}
interface PdfJsDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfJsPageLike>;
}
interface PdfJsTaskLike {
  promise: Promise<PdfJsDocumentLike>;
  destroy(): Promise<void> | void;
}
interface PdfJsLibLike {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(params: Record<string, unknown>): PdfJsTaskLike;
}

let pdfJsLibPromise: Promise<PdfJsLibLike> | null = null;
function loadPdfJsLib(): Promise<PdfJsLibLike> {
  // Dynamic import: PDF.js (~1 MB) is only parsed when a scanned
  // document actually takes the fast path — text PDFs never pay for it.
  pdfJsLibPromise ??= import('pdfjs-dist/legacy/build/pdf.mjs').then((mod) => {
    const lib = mod as unknown as PdfJsLibLike;
    lib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    return lib;
  });
  return pdfJsLibPromise;
}

/**
 * Create the ImageOnlyRenderer backed by PDF.js painting into ONE
 * reused OffscreenCanvas. Memory discipline (the boring rules that
 * keep 300-page scans from OOMing): resize the single canvas per page,
 * release its pixels (0×0) right after encoding and BEFORE pdf-lib
 * embeds the JPEG, page.cleanup() after every page, cap raster size,
 * and destroy the loading task when done. Any failure here throws and
 * the caller falls back to Ghostscript (or, inside the parallel pool,
 * fails the chunk so the whole job falls through the engine chain).
 */
export async function createImageOnlyRenderer(bytes: Uint8Array): Promise<ImageOnlyRenderer> {
  if (typeof OffscreenCanvas === 'undefined') {
    throw new Error('OffscreenCanvas is not available in this WebView.');
  }
  const lib = await loadPdfJsLib();
  // Slice: PDF.js transfers the buffer to its worker, which would
  // neuter the caller's copy (same reason lib/pdfjs.ts slices).
  // disableFontFace: fast-path documents are proven image-only (the
  // probe rejects any font selection), so font loading is pure waste.
  const task = lib.getDocument({
    data: bytes.slice(0),
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true,
  });
  const doc = await task.promise;
  let canvas!: OffscreenCanvas;
  let ctx!: OffscreenCanvasRenderingContext2D;
  try {
    canvas = new OffscreenCanvas(1, 1);
    const maybeCtx = canvas.getContext('2d');
    if (!maybeCtx || typeof canvas.convertToBlob !== 'function') {
      throw new Error('OffscreenCanvas 2d context is not available.');
    }
    ctx = maybeCtx;
  } catch (err) {
    // A failed setup must not leak the PDF.js loading task (and its
    // nested worker) for the rest of the session.
    try {
      await task.destroy();
    } catch {
      // already destroyed
    }
    throw err;
  }
  let engagedLogged = false;
  const releaseCanvas = () => {
    canvas.width = 0;
    canvas.height = 0;
  };
  return {
    pageCount: doc.numPages,
    async renderPage(index: number, dpi: number, jpegQuality: number): Promise<RenderedPageImage> {
      const page = await doc.getPage(index + 1);
      try {
        const base = page.getViewport({ scale: 1 });
        let scale = dpi / 72;
        const pixels = base.width * base.height * scale * scale;
        if (pixels > MAX_RENDER_PIXELS) {
          scale *= Math.sqrt(MAX_RENDER_PIXELS / pixels);
        }
        const viewport = page.getViewport({ scale });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        // JPEG has no alpha: white backing keeps transparent pages
        // (rare in scans) from encoding black, same as render.ts.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
        const blob = await canvas.convertToBlob({
          type: 'image/jpeg',
          quality: jpegQuality / 100,
        });
        const jpeg = new Uint8Array(await blob.arrayBuffer());
        if (!engagedLogged) {
          engagedLogged = true;
          console.log('[filebound] image-only fast path engaged');
        }
        releaseCanvas();
        return { jpeg, widthPt: base.width, heightPt: base.height };
      } finally {
        releaseCanvas();
        try {
          page.cleanup();
        } catch {
          // already released
        }
      }
    },
    async destroy(): Promise<void> {
      releaseCanvas();
      try {
        await task.destroy();
      } catch {
        // already destroyed
      }
    },
  };
}
