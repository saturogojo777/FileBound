/**
 * Ghostscript-WASM compression worker (browser only).
 *
 * Runs the 16 MB engine off the main thread so the UI stays responsive.
 * The wasm binary is imported with Vite's ?url and streamed via
 * locateFile — the pattern proven by jere-mie's pdftools. The engine
 * module is initialised once and cached: target-size mode reuses it
 * across ladder rungs instead of paying startup per attempt.
 *
 * Protocol:
 *   request  { id, kind: 'preset', pdfData, quality }
 *   request  { id, kind: 'target', pdfData, targetBytes }
 *   response { id, type: 'attempt', label, size }            (target progress)
 *   response { id, type: 'sample', samplePages, total }      (estimation started)
 *   response { id, type: 'page', page, total }               (real page progress)
 *   response { id, type: 'result', result, reached?, engine?, attempts? }
 *   response { id, type: 'error', error }
 */
// @ts-expect-error -- @jspawn/ghostscript-wasm ships no types
import initGhostscript from '@jspawn/ghostscript-wasm/gs.js';
// (Vite ?url import: emits the gs.wasm URL for locateFile to stream.)
import gsWasmUrl from '@jspawn/ghostscript-wasm/gs.wasm?url';
// PDF.js worker for the scanned-document fast path (same ?url pattern
// as the main thread's pdfjs-browser.ts; emitted once into dist).
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { compressPreset, compressToTarget } from '../lib/compress';
import type {
  GsModuleLike,
  GsQuality,
  ImageOnlyRenderer,
  RenderedPageImage,
  SmallerResult,
  TargetAttempt,
} from '../lib/compress';

interface CompressRequest {
  id: string;
  kind?: 'preset' | 'target';
  pdfData: ArrayBuffer;
  quality?: GsQuality;
  targetBytes?: number;
  /** Page count when the caller knows it (for real progress fractions). */
  totalPages?: number | null;
}

interface CompressResponse {
  id: string;
  type?: 'attempt' | 'result' | 'error' | 'page' | 'rung' | 'sample';
  samplePages?: number;
  label?: string;
  size?: number;
  dpi?: number;
  isImageOnly?: boolean;
  scannedWarning?: boolean;
  page?: number;
  total?: number | null;
  index?: number;
  result?: ArrayBuffer;
  error?: string;
  reached?: boolean;
  engine?: SmallerResult['engine'];
  attempts?: TargetAttempt[];
}

let gsPromise: Promise<GsModuleLike> | null = null;
let gsModule: GsModuleLike | null = null;
function initGs(): Promise<GsModuleLike> {
  // The Emscripten glue binds its stdout sink once, at factory call time:
  // `w = console.log.bind(console)`. A `print` init option is therefore
  // ignored (verified against gs.js). Patch console.log BEFORE invoking
  // the factory so the sink is ours: Ghostscript prints one "Page N"
  // line per page (with -dQUIET off, see compress.ts) — that is the real
  // progress signal, forwarded to whichever run set onProgressPage.
  const originalLog = console.log;
  console.log = (...args: unknown[]) => {
    const text = args.map(String).join(' ');
    const m = /^Page (\d+)$/.exec(text.trim());
    if (m) gsModule?.onProgressPage?.(Number(m[1]));
    originalLog.apply(console, args);
  };
  gsPromise ??= (
    initGhostscript({
      locateFile: (file: string) => (file === 'gs.wasm' ? gsWasmUrl : file),
    }) as Promise<GsModuleLike>
  ).then(
    (mod) => {
      gsModule = mod;
      console.log = originalLog;
      return mod;
    },
    (err: unknown) => {
      console.log = originalLog;
      throw err;
    },
  );
  return gsPromise;
}

/* ---------------- scanned-document fast path (PDF.js renderer) ---------------- */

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
 * the caller falls back to Ghostscript.
 */
async function createImageOnlyRenderer(bytes: Uint8Array): Promise<ImageOnlyRenderer> {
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

function postTransfer(out: Uint8Array): ArrayBuffer {
  // slice(0): never transfer the engine's backing buffer directly —
  // `out` may be a view with a byteOffset into a larger HEAP buffer.
  return out.slice(0).buffer as ArrayBuffer;
}

self.onmessage = async (event: MessageEvent<CompressRequest>) => {
  const { id, kind, pdfData, quality, targetBytes, totalPages } = event.data;
  const reply = (msg: CompressResponse, transfer?: Transferable[]) =>
    (self as unknown as Worker).postMessage(msg, transfer ?? []);
  try {
    const bytes = new Uint8Array(pdfData);
    if (kind === 'target') {
      const res = await compressToTarget(bytes, targetBytes ?? 0, initGs, {
        onAttempt: (attempt) =>
          reply({
            id,
            type: 'attempt',
            label: attempt.label,
            size: attempt.size,
            dpi: attempt.dpi,
          }),
        onPage: (page) => reply({ id, type: 'page', page, total: totalPages ?? null }),
        onSample: (info) =>
          reply({
            id,
            type: 'sample',
            samplePages: info.samplePages,
            total: info.totalPages,
          }),
        onRung: (rung) =>
          reply({
            id,
            type: 'rung',
            index: rung.index,
            total: rung.total,
            label: rung.label,
            dpi: rung.dpi,
            isImageOnly: rung.isImageOnly,
            scannedWarning: rung.scannedWarning,
          }),
        imageOnlyRenderer: createImageOnlyRenderer,
      });
      const buffer = postTransfer(res.bytes);
      reply(
        {
          id,
          type: 'result',
          result: buffer,
          reached: res.reached,
          engine: res.engine,
          attempts: res.attempts,
          isImageOnly: res.isImageOnly,
        },
        [buffer],
      );
      return;
    }
    const { bytes: out, engine } = await compressPreset(bytes, quality ?? 'ebook', initGs, {
      onPage: (page) => reply({ id, type: 'page', page, total: totalPages ?? null }),
      imageOnlyRenderer: createImageOnlyRenderer,
    });
    const buffer = postTransfer(out);
    reply({ id, type: 'result', result: buffer, reached: true, engine }, [buffer]);
  } catch (err) {
    reply({
      id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
