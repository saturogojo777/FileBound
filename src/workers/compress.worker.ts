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
import { compressToTarget, compressWithGhostscript } from '../lib/compress';
import type { GsModuleLike, GsQuality, TargetAttempt } from '../lib/compress';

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
  engine?: 'original' | 'ghostscript' | 'repack';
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
    const out = await compressWithGhostscript(bytes, quality ?? 'ebook', initGs, {
      onPage: (page) => reply({ id, type: 'page', page, total: totalPages ?? null }),
    });
    const buffer = postTransfer(out);
    reply({ id, type: 'result', result: buffer, reached: true, engine: 'ghostscript' }, [buffer]);
  } catch (err) {
    reply({
      id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
