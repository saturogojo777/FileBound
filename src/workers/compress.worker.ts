/**
 * Ghostscript-WASM compression worker (browser only).
 *
 * Runs the 16 MB engine off the main thread so the UI stays responsive.
 * The wasm binary is imported with Vite's ?url and streamed via
 * locateFile — the pattern proven by jere-mie's pdftools. This file is
 * only loaded (lazily) from the Compress tool in Phase 3; it is never
 * part of the initial bundle.
 */
// @ts-expect-error -- @jspawn/ghostscript-wasm ships no types
import initGhostscript from '@jspawn/ghostscript-wasm/gs.js';
// (Vite ?url import: emits the gs.wasm URL for locateFile to stream.)
import gsWasmUrl from '@jspawn/ghostscript-wasm/gs.wasm?url';
import { compressWithGhostscript } from '../lib/compress';
import type { GsQuality } from '../lib/compress';

interface CompressRequest {
  id: string;
  pdfData: ArrayBuffer;
  quality: GsQuality;
}

interface CompressResponse {
  id: string;
  result?: ArrayBuffer;
  error?: string;
}

self.onmessage = async (event: MessageEvent<CompressRequest>) => {
  const { id, pdfData, quality } = event.data;
  try {
    const out = await compressWithGhostscript(new Uint8Array(pdfData), quality, async () =>
      initGhostscript({
        locateFile: (file: string) => (file === 'gs.wasm' ? gsWasmUrl : file),
        print: () => {},
        printErr: () => {},
      }),
    );
    // slice(0): never transfer the engine's backing buffer directly —
    // `out` may be a view with a byteOffset into a larger HEAP buffer.
    const buffer = out.slice(0).buffer as ArrayBuffer;
    (self as unknown as Worker).postMessage({ id, result: buffer } satisfies CompressResponse, [
      buffer,
    ]);
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id,
      error: err instanceof Error ? err.message : String(err),
    } satisfies CompressResponse);
  }
};
